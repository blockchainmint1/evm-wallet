import { useEffect, useMemo, useRef, useState } from "react";
import { Contract, Wallet as EthWallet, parseUnits, formatUnits } from "ethers";
import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { showTxSuccess } from "@/components/wallet/tx-success-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CHAINS, type ChainId } from "@/lib/wallet/chains";
import { getProvider, getNativeBalance, getTokenBalance, sendWalletTransaction } from "@/lib/wallet/rpc";
import { connectLedger, ledgerSendRaw } from "@/lib/wallet/ledger";
import { type SigningKeySource } from "@/lib/wallet/signing-key";
import {
  THOR_ASSETS, THOR_CHAINS, assetsOnChain, assertQuoteFresh, assertQuoteMatches, erc20Approve, isThorChain,
  thorDepositRequest, trimThorAmount, type ThorAsset, type ThorAssetId, type ThorChainId, type ThorQuote,
} from "@/lib/wallet/thorchain";
import { getThorQuote, getThorStatus } from "@/lib/wallet/thorchain.functions";
import { useThorReview } from "./route-review-dialog";

type Props = { chainId: ChainId; getSigningKey: SigningKeySource; from: string; ledgerIndex: number | null; ledgerAccountIndex: number };
type Tracked = { hash: string; toChain: ThorChainId; state: "pending" | "done" | "refunded"; outHash: string | null };

const label = (a: ThorAsset) => a.symbol;

export function ThorPanel({ mode, chainId, getSigningKey, from, ledgerIndex, ledgerAccountIndex }: Props & { mode: "swap" | "bridge" }) {
  const supported = isThorChain(chainId);
  const fromChain = chainId as ThorChainId;
  const [toChain, setToChain] = useState<ThorChainId>(fromChain);
  const fromAssets = useMemo(() => (supported ? assetsOnChain(fromChain) : []), [fromChain, supported]);
  const toAssets = useMemo(() => (supported ? assetsOnChain(toChain) : []), [toChain, supported]);
  const [fromId, setFromId] = useState<ThorAssetId | null>(null);
  const [toId, setToId] = useState<ThorAssetId | null>(null);
  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState(from);
  const [quote, setQuote] = useState<ThorQuote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [tracked, setTracked] = useState<Tracked | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const { requestReview, dialog } = useThorReview();

  // Defaults per network/mode.
  useEffect(() => {
    if (!supported) return;
    const dest = mode === "bridge" ? (fromChain === "ethereum" ? "base" : "ethereum") : fromChain;
    setToChain(dest);
    const src = assetsOnChain(fromChain);
    setFromId(src[0].id);
    const dst = assetsOnChain(dest).filter((a) => a.id !== src[0].id);
    setToId((dst.find((a) => a.symbol === "USDC") ?? dst[0]).id);
    setAmount(""); setQuote(null); setQuoteErr(null);
  }, [fromChain, mode, supported]);
  useEffect(() => { setRecipient(from); }, [from]);
  useEffect(() => {
    if (toId && !toAssets.some((a) => a.id === toId)) setToId((toAssets.find((a) => a.symbol === "USDC") ?? toAssets[0])?.id ?? null);
  }, [toAssets, toId]);

  useEffect(() => {
    let cancelled = false;
    if (!supported) return;
    (async () => {
      const entries = await Promise.all(assetsOnChain(fromChain).map(async (a) => {
        const r = a.kind === "native"
          ? await getNativeBalance(fromChain, from).catch(() => ({ formatted: "0" }))
          : await getTokenBalance(fromChain, { symbol: a.symbol, name: a.symbol, address: a.contract!, decimals: a.decimals }, from).catch(() => ({ formatted: "0" }));
        return [a.id, r.formatted] as const;
      }));
      if (!cancelled) setBalances(Object.fromEntries(entries));
    })();
    return () => { cancelled = true; };
  }, [fromChain, from, supported]);

  const fromAsset = fromId ? THOR_ASSETS[fromId] : null;
  const toAsset = toId ? THOR_ASSETS[toId] : null;
  const destination = mode === "bridge" ? recipient.trim() : from;
  const validRecipient = /^0x[0-9a-fA-F]{40}$/.test(destination);
  const rawAmount = useMemo(() => {
    if (!fromAsset || !amount || Number(amount) <= 0) return null;
    try { return parseUnits(trimThorAmount(amount), fromAsset.decimals); } catch { return null; }
  }, [amount, fromAsset]);
  const sameAsset = !!fromAsset && !!toAsset && fromAsset.id === toAsset.id;
  const fromBal = fromId ? balances[fromId] : undefined;
  const insufficient = rawAmount != null && fromBal != null && Number(amount) > Number(fromBal);
  const intent = fromAsset && toAsset && rawAmount ? { from: fromAsset.id, to: toAsset.id, rawIn: rawAmount.toString(), sender: from, destination } : null;

  useEffect(() => {
    if (!intent || sameAsset || !validRecipient) { setQuote(null); setQuoteErr(null); return; }
    let cancelled = false;
    const id = setTimeout(async () => {
      setQuoteBusy(true); setQuoteErr(null);
      try {
        const q = await getThorQuote({ data: { ...intent, toleranceBps: 100 } });
        assertQuoteMatches(q, intent);
        if (!cancelled) setQuote(q);
      } catch (e) {
        if (!cancelled) { setQuote(null); setQuoteErr((e as Error).message); }
      } finally { if (!cancelled) setQuoteBusy(false); }
    }, 450);
    return () => { cancelled = true; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent?.from, intent?.to, intent?.rawIn, intent?.destination, from, sameAsset, validRecipient]);

  useEffect(() => {
    if (!tracked || tracked.state !== "pending") return;
    const hash = tracked.hash;
    const tick = async () => {
      try {
        const s = await getThorStatus({ data: { txHash: hash } });
        setTracked((t) => (t && t.hash === hash ? { ...t, ...s } : t));
      } catch { /* keep polling */ }
    };
    void tick();
    poll.current = setInterval(tick, 15000);
    return () => { if (poll.current) clearInterval(poll.current); };
  }, [tracked?.hash, tracked?.state]);

  async function reviewFresh(): Promise<ThorQuote | null> {
    if (!intent || !fromAsset || !toAsset) return null;
    setStatus("Refreshing and checking THORChain route…");
    const q = await getThorQuote({ data: { ...intent, toleranceBps: 100 } });
    assertQuoteMatches(q, intent);
    assertQuoteFresh(q);
    setQuote(q);
    setStatus("");
    const ok = await requestReview({ quote: q, fromAsset, toAsset, fromNetwork: CHAINS[fromChain].name, toNetwork: CHAINS[toAsset.chain].name, nativeSymbol: CHAINS[fromChain].symbol, ledger: ledgerIndex !== null });
    return ok ? q : null;
  }

  async function run() {
    if (!intent || !fromAsset || busy) return;
    setBusy(true); setStatus("");
    try {
      let q = await reviewFresh();
      if (!q) return;
      const provider = getProvider(fromChain);
      let eth: Awaited<ReturnType<typeof connectLedger>>["eth"] | null = null;
      const send = async (to: string, value: bigint, data: string) => {
        if (ledgerIndex !== null) {
          if (!eth) { setStatus("Connecting to Ledger…"); eth = (await connectLedger()).eth; }
          setStatus("Confirm on your Ledger…");
          return ledgerSendRaw({ eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId: fromChain, to, value, data });
        }
        return sendWalletTransaction(fromChain, new EthWallet(getSigningKey(), provider), { to, value, data });
      };
      const confirmed = async (tx: { wait: () => Promise<{ status?: number | null } | null> }, what: string) => {
        setStatus(`Waiting for ${what} to confirm…`);
        const r = await tx.wait();
        if (!r || r.status !== 1) throw new Error(`The ${what} did not succeed. Nothing was swapped.`);
      };

      if (fromAsset.kind === "token") {
        const token = new Contract(fromAsset.contract!, erc20Approve, provider);
        const required = BigInt(q.rawIn);
        let current: bigint = await token.allowance(from, q.router);
        if (current < required) {
          if (current > 0n) {
            // USDT-style tokens revert unless the allowance is cleared first.
            await confirmed(await send(fromAsset.contract!, 0n, erc20Approve.encodeFunctionData("approve", [q.router, 0n])), "allowance reset");
          }
          await confirmed(await send(fromAsset.contract!, 0n, erc20Approve.encodeFunctionData("approve", [q.router, required])), "approval");
          current = await token.allowance(from, q.router);
          if (current < required) throw new Error("The approval did not take effect. Nothing was swapped.");
        }
        // Approvals can outlast a quote; never sign an expired route, re-review instead.
        try { assertQuoteFresh(q); } catch {
          q = await reviewFresh();
          if (!q) return;
        }
      }

      const req = thorDepositRequest(q);
      const tx = await send(req.to, req.value, req.data);
      const title = mode === "bridge" ? "Bridge started" : "Swap started";
      toast.success(`${title}: ${tx.hash.slice(0, 12)}…`);
      showTxSuccess({ hash: tx.hash, chainId: fromChain, title });
      setTracked({ hash: tx.hash, toChain: THOR_ASSETS[q.to].chain, state: "pending", outHash: null });
      setAmount(""); setQuote(null);
    } catch (e) {
      const err = e as Error & { code?: string };
      toast.error(err.code === "CALL_EXCEPTION"
        ? "THORChain's router rejected this transaction before it was sent. An earlier approval may have confirmed; check the explorer before retrying."
        : err.message);
    } finally { setBusy(false); setStatus(""); }
  }

  if (!supported) {
    return (
      <Card className="mt-4 p-6">
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">{mode === "bridge" ? "Bridge" : "Swap"} unavailable</div>
        <p className="mt-3 text-sm text-muted-foreground">
          {mode === "bridge" ? "Bridging" : "Swaps"} run on THORChain, which covers Ethereum, Base and BNB Smart Chain. {CHAINS[chainId].name} isn't supported by THORChain.
        </p>
      </Card>
    );
  }

  const receive = quote ? (Number(quote.expectedOut) / 1e8).toLocaleString(undefined, { maximumFractionDigits: 8 }) : "";
  const minutes = quote?.seconds != null ? Math.max(1, Math.round(quote.seconds / 60)) : null;

  return (
    <Card className="mt-4 space-y-4 p-6">
      {dialog}
      <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
        {mode === "bridge" ? `Bridge from ${CHAINS[fromChain].name}` : `Swap on ${CHAINS[fromChain].name}`}
      </div>

      <div>
        <div className="flex items-center justify-between font-mono text-xs uppercase tracking-widest text-muted-foreground">
          <span>{mode === "bridge" ? "Send" : "From"}</span>
          <button type="button" className="underline hover:text-foreground" onClick={() => { if (fromBal) setAmount(trimThorAmount(fromBal)); }}>Balance: {fromBal ?? "…"}</button>
        </div>
        <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
          <Input value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} placeholder="0.0" inputMode="decimal" className="font-mono" />
          <Select value={fromId ?? undefined} onValueChange={(v) => { if (v === toId) setToId(fromId); setFromId(v as ThorAssetId); }}>
            <SelectTrigger className="w-32 font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>{fromAssets.map((a) => <SelectItem key={a.id} value={a.id}>{label(a)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>

      <div>
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">{mode === "bridge" ? "Receive on" : "To (estimated)"}</div>
        <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
          {mode === "bridge" ? (
            <Select value={toChain} onValueChange={(v) => setToChain(v as ThorChainId)}>
              <SelectTrigger className="font-mono"><SelectValue /></SelectTrigger>
              <SelectContent>{THOR_CHAINS.filter((c) => c !== fromChain).map((c) => <SelectItem key={c} value={c}>{CHAINS[c].name}</SelectItem>)}</SelectContent>
            </Select>
          ) : (
            <Input value={receive} readOnly placeholder={quoteBusy ? "…" : "0.0"} className="bg-muted/30 font-mono" />
          )}
          <Select value={toId ?? undefined} onValueChange={(v) => { if (mode === "swap" && v === fromId) setFromId(toId); setToId(v as ThorAssetId); }}>
            <SelectTrigger className="w-32 font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>{toAssets.map((a) => <SelectItem key={a.id} value={a.id}>{label(a)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {mode === "bridge" && <Input value={receive} readOnly placeholder={quoteBusy ? "…" : "0.0"} className="mt-2 bg-muted/30 font-mono" />}
      </div>

      {mode === "bridge" && (
        <div>
          <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Recipient</div>
          <Input value={recipient} onChange={(e) => setRecipient(e.target.value)} spellCheck={false} autoComplete="off" className="mt-2 break-all font-mono text-xs" />
          {!validRecipient && <p className="mt-1 text-xs text-destructive">Enter a valid 0x address.</p>}
          {validRecipient && destination.toLowerCase() !== from.toLowerCase() && <p className="mt-1 text-xs text-amber-500">Funds will land at a different address than this wallet.</p>}
        </div>
      )}

      {sameAsset && <p className="text-xs text-amber-500">Pick two different coins.</p>}
      {insufficient && fromAsset && <p className="text-xs text-destructive">Not enough {fromAsset.symbol}.</p>}
      {quoteErr && <p className="text-xs text-destructive">{quoteErr}</p>}

      {quote && toAsset && !insufficient && (
        <div className="space-y-1 rounded border border-border bg-muted/20 px-3 py-2 font-mono text-xs text-muted-foreground">
          <div className="flex justify-between"><span>Route</span><span className="text-foreground">THORChain</span></div>
          <div className="flex justify-between"><span>Minimum received</span><span className="text-foreground">{(Number(quote.minimumOut) / 1e8).toLocaleString(undefined, { maximumFractionDigits: 6 })} {toAsset.symbol}</span></div>
          <div className="flex justify-between"><span>THORChain fees</span><span className="text-foreground">{(Number(quote.feeOut) / 1e8).toLocaleString(undefined, { maximumFractionDigits: 6 })} {toAsset.symbol} ({(quote.feeBps / 100).toFixed(2)}%)</span></div>
          {minutes && <div className="flex justify-between"><span>Est. time</span><span className="text-foreground">~{minutes} min</span></div>}
        </div>
      )}

      {status && <p className="font-mono text-xs text-muted-foreground">{status}</p>}

      <Button onClick={run} disabled={!quote || sameAsset || insufficient || busy || quoteBusy || !validRecipient} className="w-full font-mono" size="lg">
        {(busy || quoteBusy) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {busy ? "Working…" : mode === "bridge" ? "Review & bridge" : "Review & swap"}
      </Button>

      {tracked && (
        <div className="space-y-1 rounded border border-border bg-muted/20 px-3 py-2 font-mono text-xs">
          <div className="flex items-center gap-2">
            {tracked.state === "pending" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 text-primary" />}
            <span className="text-foreground">
              {tracked.state === "done" ? `Delivered on ${CHAINS[tracked.toChain].name}` : tracked.state === "refunded" ? "THORChain refunded this swap to your wallet (price moved past your minimum)" : "In progress — usually a few minutes"}
            </span>
          </div>
          <a href={`${CHAINS[fromChain].explorer}/tx/${tracked.hash}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline hover:text-foreground">Your transaction <ExternalLink className="h-3 w-3" /></a>
          {tracked.outHash && tracked.state === "done" && (
            <a href={`${CHAINS[tracked.toChain].explorer}/tx/${tracked.outHash}`} target="_blank" rel="noreferrer" className="ml-3 inline-flex items-center gap-1 underline hover:text-foreground">Payout <ExternalLink className="h-3 w-3" /></a>
          )}
        </div>
      )}

      <p className="text-[10px] text-muted-foreground">
        Routed natively through THORChain, with no middleman or extra fees. Gas is paid in {CHAINS[fromChain].symbol}. Transactions are signed on this device. If the price moves past your minimum, THORChain refunds the coins.
      </p>
    </Card>
  );
}
