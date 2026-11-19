/**
 * HME Vault batch sweep (`hm-evm-tx` kind `sweep-batch`): up to 25 plain-coin
 * and ERC-20 transfers to ONE destination, approved once on the Vault phone.
 *
 * The request is validated here against the same limits the Vault applies, the
 * signed reply must hash to the exact request bytes, and every payment is
 * checked field by field against the request before any of them is broadcast.
 */
import { Interface, formatUnits, getAddress, keccak256, toUtf8Bytes } from "ethers";
import { CHAINS, type ChainId, type TokenInfo } from "../chains";
import { getProvider } from "../rpc";
import { getFeeFields, type FeeFields } from "../fees";
import { releaseNonces, reserveNonces } from "../nonce";
import { broadcastSignedTransaction } from "../broadcast";
import { useWalletStore } from "../store";
import {
  assertPlainCoinRecipient,
  buildVaultIntent,
  verifyVaultSigned,
  type VaultFees,
  type VaultIntent,
} from "./intent";
import { vaultAddress, type VaultEvmPairing } from "./pairing";
import { useVaultRequest, isVaultRequestCancelled, type VaultRequest } from "./send";

/** One approval signs at most this many payments; larger sweeps run as further batches. */
export const SWEEP_MAX_ITEMS = 25;
/** The Vault only recognises its own first 1,000 addresses when labelling a batch. */
export const SWEEP_MAX_INDEX = 999;
export const SWEEP_MAX_TEXT = 32_768;
/** Whole-batch fee ceiling = 5 × the single-payment ceiling. */
export const SWEEP_TOTAL_FEE_MULTIPLIER = 5n;
const SWEEP_MAX_REPLY_TEXT = 200_000;
const NATIVE_GAS = 21_000n;
const TOKEN_GAS_MIN = 30_000n;
const TOKEN_GAS_MAX = 200_000n;
const ZERO = "0x0000000000000000000000000000000000000000";

/** Networks HME Vault will batch-sweep, and the per-payment fee ceiling it pins. */
export const SWEEP_CHAINS: Readonly<Record<number, { name: string; symbol: string }>> = Object.freeze({
  1: { name: "Ethereum", symbol: "ETH" },
  56: { name: "BNB Smart Chain", symbol: "BNB" },
  8453: { name: "Base", symbol: "ETH" },
  90031273: { name: "Zero Chill", symbol: "ZCU" },
});
/** Mirrors HME Vault's pinned `EVM_FEE_CEILINGS`; a higher fee makes the Vault refuse the batch. */
export const SWEEP_FEE_CEILING_WEI: Readonly<Record<number, bigint>> = Object.freeze({
  1: 20_000_000_000_000_000n,
  56: 20_000_000_000_000_000n,
  8453: 2_000_000_000_000_000n,
  90031273: 20_000_000_000_000_000n,
});

const erc20 = new Interface(["function transfer(address to, uint256 value) returns (bool)"]);
const ENVELOPE_KEYS = ["format", "v", "kind", "fp", "chainId", "destination", "items"];
const ITEM_KEYS = new Set([
  "kind", "path", "from", "to", "nonce", "gas", "type",
  "gasPrice", "maxFeePerGas", "maxPriorityFeePerGas", "value", "token", "amount",
]);
const PATH_RE = /^m\/44'\/60'\/0'\/0\/(0|[1-9][0-9]{0,2})$/;
const UINT_RE = /^(0|[1-9][0-9]{0,77})$/;
const POSITIVE_RE = /^[1-9][0-9]{0,77}$/;

export type VaultSweepItem = {
  kind: "native-transfer" | "erc20-transfer";
  path: string;
  from: string;
  to: string;
  nonce: number;
  gas: string;
  type: "eip1559" | "legacy";
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
  gasPrice?: string;
  value?: string;
  token?: string;
  amount?: string;
};

export type VaultSweepBatch = {
  format: "hm-evm-tx";
  v: 1;
  kind: "sweep-batch";
  fp: string;
  chainId: number;
  destination: string;
  items: VaultSweepItem[];
};

/** A balance to sweep: the coin at an address, or one of its tokens. */
export type VaultSweepJob =
  | { index: number; address: string; kind: "native" }
  | { index: number; address: string; kind: "token"; token: TokenInfo; raw: bigint };

export type VaultSweepOutcome = { hash?: string; error?: string; cancelled?: boolean };

export function supportsVaultSweepBatch(pairing: VaultEvmPairing, chainId: ChainId) {
  return pairing.caps?.includes("sweep-batch") === true
    && Object.prototype.hasOwnProperty.call(SWEEP_CHAINS, CHAINS[chainId].chainId);
}

function checkedAddress(value: string | undefined, what: string): string {
  if (typeof value !== "string" || !value) throw new Error(`${what} is missing.`);
  try {
    return getAddress(value);
  } catch {
    throw new Error(`${what} is not a valid checksummed address.`);
  }
}

function uint(value: string | undefined, what: string): bigint {
  if (typeof value !== "string" || !UINT_RE.test(value)) throw new Error(`${what} is invalid.`);
  return BigInt(value);
}

/** The ordinary single-payment intent behind one batch item, for reply checking. */
function sweepItemIntent(item: VaultSweepItem, fp: string, chainId: number): VaultIntent {
  return { format: "hm-evm-tx", v: 1, fp, chainId, ...item };
}

/** Build one batch item: an ordinary payment minus the fields the envelope carries. */
export function buildVaultSweepItem(a: Parameters<typeof buildVaultIntent>[0]): VaultSweepItem {
  const i = buildVaultIntent(a);
  if (i.kind !== "native-transfer" && i.kind !== "erc20-transfer") {
    throw new Error("Batch sweeps sign only plain-coin and token transfers.");
  }
  const item: VaultSweepItem = {
    kind: i.kind, path: i.path, from: i.from, to: i.to, nonce: i.nonce, gas: i.gas, type: i.type,
  };
  if (i.kind === "native-transfer") item.value = i.value;
  else { item.token = i.token; item.amount = i.amount; }
  if (i.type === "eip1559") { item.maxFeePerGas = i.maxFeePerGas; item.maxPriorityFeePerGas = i.maxPriorityFeePerGas; }
  else item.gasPrice = i.gasPrice;
  return item;
}

/** Throws unless the batch is one the Vault will accept and the wallet will broadcast. */
export function validateVaultSweepBatch(b: VaultSweepBatch) {
  if (!b || typeof b !== "object" || Object.keys(b).some((k) => !ENVELOPE_KEYS.includes(k))) {
    throw new Error("Unexpected batch sweep field.");
  }
  if (b.format !== "hm-evm-tx" || b.v !== 1 || b.kind !== "sweep-batch") throw new Error("Not a v1 batch sweep.");
  if (!/^[0-9a-f]{8}$/.test(b.fp)) throw new Error("Invalid Vault fingerprint.");
  const chain = SWEEP_CHAINS[b.chainId];
  if (!chain) throw new Error("Batch sweep isn't supported on this network.");
  const destination = checkedAddress(b.destination, "Batch sweep destination");
  if (destination === ZERO) throw new Error("Batch sweep destination can't be the zero address.");
  if (b.destination !== destination) throw new Error("Batch sweep destination must use checksummed form.");
  const items = b.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > SWEEP_MAX_ITEMS) {
    throw new Error(`A batch must hold 1–${SWEEP_MAX_ITEMS} payments.`);
  }
  const ceiling = SWEEP_FEE_CEILING_WEI[b.chainId];
  const byFrom = new Map<string, { path: string; assets: Set<string>; lastNonce: number; coinSeen: boolean }>();
  let totalFee = 0n;
  items.forEach((item, n) => {
    const at = `Payment ${n + 1}`;
    if (!item || typeof item !== "object") throw new Error(`${at} is malformed.`);
    if (Object.keys(item).some((k) => !ITEM_KEYS.has(k))) throw new Error(`${at} has an unexpected field.`);
    if (item.kind !== "native-transfer" && item.kind !== "erc20-transfer") {
      throw new Error(`${at} isn't a plain-coin or token transfer.`);
    }
    if (!PATH_RE.test(item.path)) throw new Error(`${at} path must be m/44'/60'/0'/0/0–${SWEEP_MAX_INDEX}.`);
    const from = checkedAddress(item.from, `${at} sender`);
    const to = checkedAddress(item.to, `${at} recipient`);
    if (to !== destination) throw new Error(`${at} pays a different address than the batch destination.`);
    if (from === destination) throw new Error("The destination can't also be a sending address.");
    if (!Number.isSafeInteger(item.nonce) || item.nonce < 0 || item.nonce > 0xffffffff) {
      throw new Error(`${at} nonce is invalid.`);
    }
    const gas = uint(item.gas, `${at} gas limit`);
    if (item.kind === "native-transfer" && gas !== NATIVE_GAS) throw new Error(`${at} coin gas must be 21,000.`);
    let fee: bigint;
    if (item.kind === "erc20-transfer") {
      if (gas < TOKEN_GAS_MIN || gas > TOKEN_GAS_MAX) throw new Error(`${at} token gas must be 30,000–200,000.`);
      const token = checkedAddress(item.token, `${at} token contract`);
      if (token === destination) throw new Error(`${at} token contract is the destination.`);
      if (typeof item.amount !== "string" || !POSITIVE_RE.test(item.amount)) throw new Error(`${at} token amount is invalid.`);
    }
    if (item.kind === "native-transfer") {
      if (typeof item.value !== "string" || !POSITIVE_RE.test(item.value)) throw new Error(`${at} amount is invalid.`);
    }
    if (item.type === "legacy") {
      if (typeof item.gasPrice !== "string" || BigInt(item.gasPrice) <= 0n || item.maxFeePerGas !== undefined || item.maxPriorityFeePerGas !== undefined) {
        throw new Error(`${at} legacy fees are invalid.`);
      }
      fee = gas * BigInt(item.gasPrice);
    } else {
      if (item.type !== "eip1559" || typeof item.maxFeePerGas !== "string" || item.maxPriorityFeePerGas === undefined || item.gasPrice !== undefined || BigInt(item.maxFeePerGas) <= 0n || BigInt(item.maxPriorityFeePerGas) > BigInt(item.maxFeePerGas)) {
        throw new Error(`${at} fees are invalid.`);
      }
      fee = gas * BigInt(item.maxFeePerGas);
    }
    if (fee > ceiling) throw new Error(`${at} maximum fee is above Vault's ${chain.name} payment limit of ${formatUnits(ceiling, 18)} ${chain.symbol}.`);
    totalFee += fee;
    const seen = byFrom.get(from) ?? { path: item.path, assets: new Set<string>(), lastNonce: -1, coinSeen: false };
    if (seen.path !== item.path) throw new Error(`${from} appears with different address paths.`);
    if (seen.coinSeen) throw new Error(`the coin payment from ${from} must come after its token payments.`);
    if (seen.lastNonce >= 0 && item.nonce !== seen.lastNonce + 1) {
      throw new Error(`${from} payments must use consecutive nonces in batch order.`);
    }
    const asset = item.kind === "erc20-transfer" ? checkedAddress(item.token, "token contract") : "native";
    if (seen.assets.has(asset)) throw new Error(`${from} sends the same asset twice.`);
    seen.assets.add(asset);
    seen.lastNonce = item.nonce;
    if (item.kind === "native-transfer") seen.coinSeen = true;
    byFrom.set(from, seen);
  });
  const batchCeiling = ceiling * SWEEP_TOTAL_FEE_MULTIPLIER;
  if (totalFee > batchCeiling) {
    throw new Error(`The batch's total maximum fee exceeds Vault's ${chain.name} limit of ${formatUnits(batchCeiling, 18)} ${chain.symbol}.`);
  }
  if (JSON.stringify(b).length > SWEEP_MAX_TEXT) throw new Error("The batch is too large for HME Vault to read.");
}

export function buildVaultSweepBatch(a: {
  fp: string;
  chainId: number;
  destination: string;
  items: VaultSweepItem[];
}): VaultSweepBatch {
  const batch: VaultSweepBatch = {
    format: "hm-evm-tx", v: 1, kind: "sweep-batch",
    fp: a.fp, chainId: a.chainId, destination: a.destination, items: a.items,
  };
  validateVaultSweepBatch(batch);
  return batch;
}

function base64ToHex(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new Error("A signed payment couldn't be read. Nothing was sent.");
  }
  const binary = atob(value);
  let hex = "0x";
  for (const ch of binary) hex += ch.charCodeAt(0).toString(16).padStart(2, "0");
  return hex;
}

/**
 * Turn the Vault's reply into signed transactions, or throw before anything is
 * broadcast: the hash must bind the reply to the exact reviewed request, the
 * count must match, and every payment must match the item it answers.
 */
export function parseVaultSignedBatch(reply: string, batch: VaultSweepBatch, requestText: string): string[] {
  const text = reply.trim();
  if (text.length > SWEEP_MAX_REPLY_TEXT) throw new Error("That signed batch is too large. Nothing was sent.");
  let o: Record<string, unknown>;
  try { o = JSON.parse(text) as Record<string, unknown>; } catch { throw new Error("That isn't a signed batch from HME Vault."); }
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error("That isn't a signed batch from HME Vault.");
  if (Object.keys(o).some((k) => !["format", "v", "intentHash", "signed"].includes(k))) {
    throw new Error("The signed batch has unexpected fields. Nothing was sent.");
  }
  if (o.format !== "hm-evm-signed-batch" || o.v !== 1) throw new Error("That isn't a v1 signed batch from HME Vault.");
  if (typeof o.intentHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(o.intentHash)) {
    throw new Error("The signed batch has no request fingerprint. Nothing was sent.");
  }
  if (o.intentHash.toLowerCase() !== keccak256(toUtf8Bytes(requestText)).toLowerCase()) {
    throw new Error("The signed batch doesn't match the request you approved. Nothing was sent.");
  }
  if (!Array.isArray(o.signed) || o.signed.length !== batch.items.length) {
    const got = Array.isArray(o.signed) ? o.signed.length : "none";
    throw new Error(`The signed batch answers ${batch.items.length} payments with ${got}. Nothing was sent.`);
  }
  const hexes = o.signed.map((raw) => base64ToHex(raw));
  if (new Set(hexes).size !== hexes.length) throw new Error("The signed batch repeats a payment. Nothing was sent.");
  hexes.forEach((hex, i) => verifyVaultSigned(hex, sweepItemIntent(batch.items[i], batch.fp, batch.chainId)));
  return hexes;
}

/** Show the batch QR and wait for the Vault's signed reply. */
export function askVaultSweep(batch: VaultSweepBatch, text: string, summary: string, labels: string[], feeLabel: string) {
  let req: VaultRequest | undefined;
  return new Promise<string>((resolve, reject) => {
    req = { mode: "sweep", batch, text, summary, labels, feeLabel, resolve, reject };
    useVaultRequest.getState().set(req);
  }).finally(() => {
    // Only clear the screen if this request is still the one on it.
    if (useVaultRequest.getState().current === req) useVaultRequest.getState().set(null);
  });
}

/**
 * After a broadcast failure at `sent` (items before it went out), rewind each
 * address's reserved run back to its first unsent payment number.
 */
export function releaseUnsentNonces(
  chainId: number,
  senders: string[],
  sets: Map<string, { address: string; first: number; count: number }>,
  sent: number,
) {
  for (const [key, set] of sets) {
    const alreadySent = senders.slice(0, sent).filter((a) => a.toLowerCase() === key).length;
    if (alreadySent < set.count) releaseNonces(chainId, set.address, set.first + alreadySent, set.count - alreadySent);
  }
}

/** Token gas with the same 20% headroom single sends use, kept inside Vault's bounds. */
async function estimateTokenGas(provider: ReturnType<typeof getProvider>, from: string, to: string, token: TokenInfo, amount: bigint) {
  if (amount <= 0n) throw new Error("Token amount must be positive.");
  const data = erc20.encodeFunctionData("transfer", [to, amount]);
  const estimate = await provider.estimateGas({ from, to: token.address, data });
  const withHeadroom = (estimate * 12n + 9n) / 10n;
  // Never clamp down: a transfer signed with less gas than it needs reverts,
  // burns the fee and uses up the payment number. Refuse it instead.
  if (withHeadroom > TOKEN_GAS_MAX) throw new Error(`${token.symbol} needs more gas than HME Vault allows in a batch, so it was left in place.`);
  return withHeadroom < TOKEN_GAS_MIN ? TOKEN_GAS_MIN : withHeadroom;
}

function toVaultFees(fee: FeeFields): VaultFees {
  if (fee.type === 0) return { type: 0, gasPrice: fee.gasPrice };
  if (!fee.maxFeePerGas || !fee.maxPriorityFeePerGas) throw new Error("Network fees couldn't be read. Try again.");
  return { type: 2, maxFeePerGas: fee.maxFeePerGas, maxPriorityFeePerGas: fee.maxPriorityFeePerGas };
}

/**
 * Sweep every job with one Vault approval per batch of up to 25 payments.
 * Coin amounts are "balance minus every fee this address still has to pay", so
 * token transfers can't be left without gas. Nothing is broadcast unless the
 * whole signed batch matches the request.
 */
export async function vaultBatchSweep(opts: {
  pairing: VaultEvmPairing;
  chainId: ChainId;
  destination: string;
  jobs: VaultSweepJob[];
  status?: (text: string) => void;
}): Promise<VaultSweepOutcome[]> {
  const outcomes: VaultSweepOutcome[] = opts.jobs.map(() => ({}));
  if (!supportsVaultSweepBatch(opts.pairing, opts.chainId)) {
    throw new Error("Pair an updated Vault to use batch sweeps on this network.");
  }
  if (opts.jobs.length === 0) return outcomes;
  const sessionId = useWalletStore.getState().sessionId;
  if (useVaultRequest.getState().current) throw new Error("Another HME Vault payment is still waiting. Finish or cancel it first.");
  const chain = CHAINS[opts.chainId];
  const provider = getProvider(opts.chainId);
  const destination = checkedAddress(opts.destination.trim(), "Destination address");
  if (destination === ZERO) throw new Error("Destination can't be the zero address.");
  const fees = toVaultFees(await getFeeFields(opts.chainId, provider));
  const perGas = fees.type === 0 ? fees.gasPrice : fees.maxFeePerGas;
  const ceiling = SWEEP_FEE_CEILING_WEI[chain.chainId];
  const batchCeiling = ceiling * SWEEP_TOTAL_FEE_MULTIPLIER;

  // Every sending address must belong to this Vault, at the number it claims.
  for (const job of opts.jobs) {
    const derived = vaultAddress(opts.pairing.xpub, job.index);
    if (derived.address.toLowerCase() !== job.address.toLowerCase()) {
      throw new Error(`Address #${job.index} doesn't belong to this Vault. Nothing was sent.`);
    }
    if (job.address.toLowerCase() === destination.toLowerCase()) {
      throw new Error("The destination is one of the sending addresses. Nothing was sent.");
    }
  }

  // Group by address, coins last, so each address's payments stay in Vault's order.
  const groups = new Map<string, { index: number; address: string; jobs: { job: VaultSweepJob; position: number }[] }>();
  opts.jobs.forEach((job, position) => {
    const key = job.address.toLowerCase();
    const group = groups.get(key) ?? { index: job.index, address: job.address, jobs: [] };
    group.jobs.push({ job, position });
    groups.set(key, group);
  });

  type Planned = { position: number; job: VaultSweepJob; gas: bigint; fee: bigint; label: string; native?: bigint; token?: { address: string; amount: bigint } };
  const planned: Planned[] = [];
  for (const group of groups.values()) {
    const tokenJobs = group.jobs.filter((entry) => entry.job.kind === "token");
    const coinJobs = group.jobs.filter((entry) => entry.job.kind === "native");
    if (coinJobs.length > 1) throw new Error(`Address #${group.index} has more than one coin sweep.`);
    let tokenFees = 0n;
    for (const entry of tokenJobs) {
      const job = entry.job as Extract<VaultSweepJob, { kind: "token" }>;
      try {
        const gas = await estimateTokenGas(provider, group.address, destination, job.token, job.raw);
        const fee = gas * perGas;
        if (fee > ceiling) {
          outcomes[entry.position] = { error: `${job.token.symbol} maximum fee is above Vault's ${chain.name} payment limit.` };
          continue;
        }
        tokenFees += fee;
        planned.push({
          position: entry.position, job, gas, fee,
          label: `#${group.index} · ${formatUnits(job.raw, job.token.decimals)} ${job.token.symbol}`,
          token: { address: job.token.address, amount: job.raw },
        });
      } catch (error) {
        outcomes[entry.position] = { error: (error as Error).message };
      }
    }
    const coin = coinJobs[0];
    if (!coin) continue;
    const nativeFee = NATIVE_GAS * perGas;
    if (nativeFee > ceiling) {
      outcomes[coin.position] = { error: `Coin maximum fee is above Vault's ${chain.name} payment limit.` };
      continue;
    }
    const balance = await provider.getBalance(group.address);
    const sendable = balance > tokenFees + nativeFee ? balance - tokenFees - nativeFee : 0n;
    if (sendable <= 0n) {
      outcomes[coin.position] = { error: `Balance too low to cover gas (need about ${formatUnits(tokenFees + nativeFee, 18)} ${chain.symbol}).` };
      continue;
    }
    planned.push({
      position: coin.position, job: coin.job, gas: NATIVE_GAS, fee: nativeFee,
      label: `#${group.index} · ${formatUnits(sendable, 18)} ${chain.symbol}`, native: sendable,
    });
  }

  // A coin payment to a contract would revert at 21,000 gas and still cost a fee.
  if (planned.some((p) => p.native !== undefined)) {
    try {
      assertPlainCoinRecipient(await provider.getCode(destination));
    } catch (error) {
      const message = (error as Error).message;
      for (const p of planned) {
        if (p.native === undefined) continue;
        outcomes[p.position] = {
          error: `Coin balance left at address #${p.job.index}: the destination is a contract and can't take a plain coin payment. ${message}`,
        };
      }
      const kept = planned.filter((p) => p.native === undefined);
      planned.splice(0, planned.length, ...kept);
    }
  }
  if (planned.length === 0) return outcomes;

  // Split into batches the Vault accepts: at most 25 payments and inside the fee ceiling.
  const batches: Planned[][] = [];
  let current: Planned[] = [];
  let currentFee = 0n;
  for (const p of planned) {
    if (current.length > 0 && (current.length === SWEEP_MAX_ITEMS || currentFee + p.fee > batchCeiling)) {
      batches.push(current);
      current = [];
      currentFee = 0n;
    }
    current.push(p);
    currentFee += p.fee;
  }
  if (current.length) batches.push(current);

  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    const batchLabel = batches.length > 1 ? `Batch ${b + 1} of ${batches.length}` : "Batch sweep";
    const nonceSets = new Map<string, { address: string; first: number; count: number }>();
    for (const p of batch) {
      const key = p.job.address.toLowerCase();
      const set = nonceSets.get(key);
      if (set) set.count++;
      else nonceSets.set(key, { address: p.job.address, first: 0, count: 1 });
    }
    for (const set of nonceSets.values()) {
      set.first = (await reserveNonces(provider, chain.chainId, set.address, set.count))[0];
    }
    let broadcasting = false;
    let sentCount = 0;
    try {
      const used = new Map<string, number>();
      const items = batch.map((p) => {
        const key = p.job.address.toLowerCase();
        const set = nonceSets.get(key)!;
        const offset = used.get(key) ?? 0;
        used.set(key, offset + 1);
        return buildVaultSweepItem({
          fp: opts.pairing.fp, index: p.job.index, chainId: chain.chainId,
          from: p.job.address, to: destination, nonce: set.first + offset, gas: p.gas, fees,
          native: p.native, token: p.token,
        });
      });
      const request = buildVaultSweepBatch({ fp: opts.pairing.fp, chainId: chain.chainId, destination, items });
      const text = JSON.stringify(request);
      const labels = batch.map((p) => p.label);
      const feeLabel = `${formatUnits(batch.reduce((total, p) => total + p.fee, 0n), 18)} ${chain.symbol}`;
      const summary = `${batchLabel}: sweep ${batch.length} balance${batch.length === 1 ? "" : "s"} to ${destination} on ${chain.name} · one Vault approval`;
      opts.status?.(`${batchLabel}: waiting for HME Vault signature…`);
      const reply = await askVaultSweep(request, text, summary, labels, feeLabel);
      const signed = parseVaultSignedBatch(reply, request, text);
      if (useWalletStore.getState().sessionId !== sessionId) throw new Error("Vault session changed or locked. Nothing was sent.");
      broadcasting = true;
      for (let i = 0; i < signed.length; i++) {
        const result = await broadcastSignedTransaction(provider, signed[i]);
        outcomes[batch[i].position] = { hash: result.hash };
        sentCount = i + 1;
        opts.status?.(`${batchLabel}: sent ${i + 1} of ${signed.length}`);
      }
    } catch (error) {
      // Before the first broadcast nothing is on-chain, so the run of nonces is free again.
      if (!broadcasting) {
        for (const set of nonceSets.values()) releaseNonces(chain.chainId, set.address, set.first, set.count);
      } else {
        // Per payment: the one that failed was not found on the node (the
        // broadcast helper already checked its hash), and everything after it
        // was never sent, so those payment numbers are free again. Payments
        // that went out keep theirs.
        releaseUnsentNonces(chain.chainId, batch.map((p) => p.job.address), nonceSets, sentCount);
        for (const p of batch.slice(sentCount + 1)) {
          if (!outcomes[p.position].hash && !outcomes[p.position].error) {
            outcomes[p.position] = { error: "Not sent: an earlier payment in this batch failed. Nothing was broadcast for this one." };
          }
        }
      }
      const message = (error as Error).message;
      const cancelled = isVaultRequestCancelled(error);
      const entry: VaultSweepOutcome = cancelled ? { error: message, cancelled: true } : { error: message };
      const mark = (positions: Planned[]) => {
        for (const p of positions) if (!outcomes[p.position].hash && !outcomes[p.position].error) outcomes[p.position] = entry;
      };
      mark(batch);
      if (cancelled) {
        // The request was withdrawn before signing, so nothing can be on-chain
        // from it, and no further batch should put another QR on screen.
        for (const later of batches.slice(b + 1)) mark(later);
        opts.status?.(message);
        break;
      }
      opts.status?.(`${batchLabel}: ${message}`);
    }
  }
  return outcomes;
}
