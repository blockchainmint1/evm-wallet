/**
 * Server-side THORNode access. Quotes are cross-checked against vault records
 * fetched from two different THORNode servers, pinned routers and halt flags.
 * Node list follows TSD Bridge's reviewed failover set (Nine Realms retired).
 */
import { THOR_ASSETS, THOR_ROUTERS, buildSwapMemo, toThorUnits, validateSwapMemo, type ThorAsset, type ThorAssetId, type ThorQuote } from "./thorchain";

export const THOR_NODES = [
  "https://gateway.liquify.com/chain/thorchain_api",
  "https://thorchain.ibs.team/api",
  "https://api-thorchain.rorcual.xyz",
  "https://thornode.thorchain.network",
];

async function getFrom<T>(base: string, path: string): Promise<T> {
  const res = await fetch(`${base}${path}`, { headers: { accept: "application/json", "x-client-id": "evm-wallet" }, signal: AbortSignal.timeout(12_000) });
  const text = await res.text();
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw Object.assign(new Error("unreadable"), { retry: true }); }
  const msg = (json as { message?: string; error?: string } | null)?.message ?? (json as { error?: string } | null)?.error;
  if (!res.ok || (typeof (json as { code?: number })?.code === "number" && msg)) {
    const m = String(msg ?? `status ${res.status}`);
    throw Object.assign(new Error(m), { retry: res.status >= 500 || /stale state|invalid height|timeout|unavailable/i.test(m) });
  }
  return json as T;
}

/** Try each node in order; returns the answer and which node gave it. */
async function nodeGet<T>(path: string, skip?: string): Promise<{ data: T; node: string }> {
  let last: unknown;
  for (const node of THOR_NODES) {
    if (node === skip) continue;
    try { return { data: await getFrom<T>(node, path), node }; } catch (e) {
      last = e;
      if (!(e as { retry?: boolean }).retry && e instanceof Error && e.message !== "unreadable" && !/fetch|abort|timeout|network/i.test(e.message)) {
        throw new Error(`THORChain: ${e.message.slice(0, 200)}`);
      }
    }
  }
  throw new Error(`THORChain is unreachable right now (${last instanceof Error ? last.message.slice(0, 80) : "no server answered"}).`);
}

type Inbound = { chain?: string; address?: string; router?: string; halted?: boolean; global_trading_paused?: boolean; chain_trading_paused?: boolean };
type Pool = { asset?: string; status?: string };
type RawQuote = { inbound_address?: string; router?: string; memo?: string; expected_amount_out?: string; expiry?: number | string; recommended_min_amount_in?: string; total_swap_seconds?: number; fees?: { total?: string; affiliate?: string; total_bps?: number }; error?: string };

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

function checkChain(inbounds: Inbound[], live: Set<string>, mimir: Record<string, number>, a: ThorAsset): Inbound {
  if (mimir.HALTTRADING === 1 || mimir.HALTCHAINGLOBAL === 1) throw new Error("THORChain has paused trading network-wide. Try again later.");
  if (mimir[`HALT${a.thorChain}TRADING`] === 1 || mimir[`SOLVENCYHALT${a.thorChain}CHAIN`] === 1 || mimir[`HALT${a.thorChain}CHAIN`] === 1) throw new Error(`${a.symbol} on ${a.thorChain} is paused on THORChain right now.`);
  if (!live.has(a.thorAsset.toUpperCase())) throw new Error(`The ${a.symbol} (${a.thorChain}) pool isn't available on THORChain right now.`);
  const inbound = inbounds.find((r) => r.chain === a.thorChain);
  if (!inbound?.address || inbound.halted || inbound.global_trading_paused || inbound.chain_trading_paused) throw new Error(`${a.thorChain} deposits are paused on THORChain right now.`);
  if (!same(inbound.router, THOR_ROUTERS[a.chain])) throw new Error("THORChain's router changed. This route is refused until the new router is reviewed.");
  return inbound;
}

/** Expiry must be at least 1 minute and at most 20 minutes away. */
export function assertExpiryWindow(expiry: number, now = Date.now()) {
  if (!Number.isSafeInteger(expiry) || expiry * 1000 <= now + 60_000) throw new Error("THORChain gave an expiring quote. Try again.");
  if (expiry * 1000 > now + MAX_EXPIRY_MS) throw new Error("THORChain gave a quote valid for too long. Try again.");
}
export const MAX_EXPIRY_MS = 20 * 60_000;

/** Two servers' payouts must agree within 1%; returns the lower one. */
export function crossCheckPayout(a?: string, b?: string): string {
  const ok = (v?: string): v is string => !!v && /^[1-9]\d{0,77}$/.test(v);
  if (!ok(a) || !ok(b)) throw new Error("A second THORChain server couldn't confirm the price. Try again in a minute.");
  const x = BigInt(a), y = BigInt(b);
  const lo = x < y ? x : y, hi = x < y ? y : x;
  if ((hi - lo) * 100n > hi) throw new Error("Two THORChain servers quoted different prices. Try again in a minute.");
  return lo.toString();
}

export async function fetchThorQuote(input: { from: ThorAssetId; to: ThorAssetId; rawIn: string; sender: string; destination: string; toleranceBps: number }): Promise<ThorQuote> {
  const from = THOR_ASSETS[input.from];
  const to = THOR_ASSETS[input.to];
  if (from.id === to.id) throw new Error("Choose two different coins.");
  const amountIn = toThorUnits(BigInt(input.rawIn), from.decimals);

  const first = await nodeGet<Inbound[]>("/thorchain/inbound_addresses");
  const [second, pools, mimir] = await Promise.all([
    nodeGet<Inbound[]>("/thorchain/inbound_addresses", first.node),
    nodeGet<Pool[]>("/thorchain/pools"),
    nodeGet<Record<string, number>>("/thorchain/mimir").then((r) => r.data).catch(() => { throw new Error("THORChain's pause settings couldn't be checked, so no quote was given. Try again in a minute."); }),
  ]);
  const live = new Set(pools.data.filter((p) => p.status === "Available").map((p) => (p.asset ?? "").toUpperCase()));
  const inbound = checkChain(first.data, live, mimir, from);
  checkChain(first.data, live, mimir, to);
  // A second, independent server must report the same vault and router.
  const confirm = second.data.find((r) => r.chain === from.thorChain);
  if (!same(confirm?.address, inbound.address) || !same(confirm?.router, inbound.router)) {
    throw new Error("Two THORChain servers disagree on the deposit vault. Try again in a minute.");
  }

  const params = new URLSearchParams({
    from_asset: from.thorAsset, to_asset: to.thorAsset, amount: amountIn, destination: input.destination,
    liquidity_tolerance_bps: String(input.toleranceBps), streaming_interval: "1", streaming_quantity: "0",
  });
  const { data: q, node: quoteNode } = await nodeGet<RawQuote>(`/thorchain/quote/swap?${params}`);
  if (q.error) throw new Error(`THORChain: ${q.error.slice(0, 200)}`);
  if (!q.inbound_address || !q.memo || !q.expected_amount_out || q.expiry == null) throw new Error("THORChain returned an incomplete quote. Try again.");
  if (!same(q.inbound_address, inbound.address)) throw new Error("THORChain's deposit vault changed. Get a new quote.");
  if (!same(q.router, THOR_ROUTERS[from.chain])) throw new Error("THORChain's router changed. This route is refused until it is reviewed.");
  if (q.fees?.affiliate && q.fees.affiliate !== "0") throw new Error("THORChain quote includes an affiliate fee, which this wallet never pays.");
  if (q.recommended_min_amount_in && BigInt(amountIn) < BigInt(q.recommended_min_amount_in)) {
    throw new Error(`Amount is below THORChain's minimum for this route (about ${(Number(q.recommended_min_amount_in) / 1e8).toLocaleString(undefined, { maximumFractionDigits: 6 })} ${from.symbol}).`);
  }
  const expiry = Number(q.expiry);
  assertExpiryWindow(expiry);
  // A second, independent server must quote a similar payout; we keep the lower one.
  const { data: q2 } = await nodeGet<RawQuote>(`/thorchain/quote/swap?${params}`, quoteNode).catch(() => { throw new Error("A second THORChain server couldn't confirm the price. Try again in a minute."); });
  const expectedOut = crossCheckPayout(q.expected_amount_out, q2.expected_amount_out);
  q.expected_amount_out = expectedOut;
  const minimumOut = validateSwapMemo(q.memo, to, input.destination, q.expected_amount_out, input.toleranceBps);

  return {
    from: from.id, to: to.id, rawIn: input.rawIn, amountIn, sender: input.sender, destination: input.destination,
    inbound: inbound.address!, router: THOR_ROUTERS[from.chain],
    memo: buildSwapMemo(to, input.destination, minimumOut),
    expiry, expectedOut: q.expected_amount_out, minimumOut, feeOut: q.fees?.total ?? "0", feeBps: q.fees?.total_bps ?? 0,
    seconds: typeof q.total_swap_seconds === "number" ? q.total_swap_seconds : null,
    toleranceBps: input.toleranceBps, quotedAt: Date.now(),
  };
}

export type ThorStatus = { state: "pending" | "done" | "refunded"; outHash: string | null };

export async function fetchThorStatus(txHash: string): Promise<ThorStatus> {
  type S = { stages?: { swap_finalised?: { completed?: boolean }; outbound_signed?: { completed?: boolean } }; out_txs?: { id?: string; memo?: string }[] };
  const { data } = await nodeGet<S>(`/thorchain/tx/status/${txHash.replace(/^0x/i, "").toUpperCase()}`);
  const out = data.out_txs?.[0];
  const done = data.stages?.swap_finalised?.completed && data.stages?.outbound_signed?.completed !== false && !!out?.id;
  if (!done) return { state: "pending", outHash: null };
  const id = out!.id!;
  const outHash = /^[0-9a-fA-F]{64}$/.test(id) ? `0x${id.toLowerCase()}` : null;
  return { state: /^REFUND/i.test(out!.memo ?? "") ? "refunded" : "done", outHash };
}
