import { type SigningKeySource } from "@/lib/wallet/signing-key";
import { useEffect, useMemo, useRef, useState } from "react";
import { Contract, Wallet as EthWallet, formatUnits, parseUnits } from "ethers";
import { ArrowDown, CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { showTxSuccess } from "@/components/wallet/tx-success-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CHAINS, type ChainId, type TokenInfo } from "@/lib/wallet/chains";
import { getProvider, getNativeBalance, getTokenBalance, sendWalletTransaction } from "@/lib/wallet/rpc";
import { validateQuoteCalldata, type QuoteIntent, isQuoteStale } from "@/lib/wallet/quote-safety";
import { useRouteReview } from "./lifi-route-review-dialog";
import {
  getBridgeQuote,
  getBridgeStatus,
  NATIVE_TOKEN_ADDRESS,
  type BridgeQuote,
  type BridgeStatus,
} from "@/lib/wallet/swap.functions";
import { connectLedger, ledgerSendRaw } from "@/lib/wallet/ledger";
import { safeExplorerTransactionLink } from "@/lib/wallet/explorer-link";
import { assertNativeBridgeRecipient } from "@/lib/wallet/recipient-check";

type BridgeChain = "ethereum" | "base" | "bsc" | "polygon";
const BRIDGE_CHAINS: BridgeChain[] = ["ethereum", "base", "bsc", "polygon"];

type Asset = { kind: "native" } | { kind: "erc20"; token: TokenInfo };

const key = (a: Asset) => (a.kind === "native" ? "native" : a.token.address.toLowerCase());
const sym = (a: Asset, c: ChainId) => (a.kind === "native" ? CHAINS[c].symbol : a.token.symbol);
const dec = (a: Asset) => (a.kind === "native" ? 18 : a.token.decimals);
const addr = (a: Asset) => (a.kind === "native" ? NATIVE_TOKEN_ADDRESS : a.token.address);
const assetsFor = (c: ChainId): Asset[] => [
  { kind: "native" },
  ...CHAINS[c].tokens.map((t) => ({ kind: "erc20" as const, token: t })),
];

const ERC20_APPROVE_ABI = [
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
];

export function LifiBridgePanel({
  chainId,
  getSigningKey,
  from,
  ledgerIndex,
  ledgerAccountIndex,
}: {
  chainId: ChainId;
  getSigningKey: SigningKeySource;
  from: string;
  ledgerIndex: number | null;
  ledgerAccountIndex: number;
}) {
  const supported = BRIDGE_CHAINS.includes(chainId as BridgeChain);
  const fromChain = chainId as BridgeChain;
  const isLedger = ledgerIndex !== null;

  const [toChain, setToChain] = useState<BridgeChain>(fromChain === "ethereum" ? "base" : "ethereum");
  const [fromKey, setFromKey] = useState("native");
  const [toKey, setToKey] = useState("native");
  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState(from);
  const [quote, setQuote] = useState<BridgeQuote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [tracked, setTracked] = useState<{ hash: string; state: BridgeStatus | null } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { requestReview, dialog } = useRouteReview();
  const destinationTxLink = safeExplorerTransactionLink(tracked?.state?.receiving?.txLink, toChain);

  const fromAssets = useMemo(() => assetsFor(fromChain), [fromChain]);
  const toAssets = useMemo(() => assetsFor(toChain), [toChain]);
  const fromAsset = fromAssets.find((a) => key(a) === fromKey) ?? fromAssets[0];
  const toAsset = toAssets.find((a) => key(a) === toKey) ?? toAssets[0];

  useEffect(() => {
    setToChain(fromChain === "ethereum" ? "base" : "ethereum");
    setFromKey("native");
    setToKey("native");
    setAmount("");
    setQuote(null);
    setQuoteErr(null);
  }, [fromChain]);

  useEffect(() => { setRecipient(from); }, [from]);

  useEffect(() => {
    if (!toAssets.some((a) => key(a) === toKey)) setToKey("native");
  }, [toAssets, toKey]);

  // Source-chain balances.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!supported) return;
      const chain = CHAINS[fromChain];
      const [n, ...tb] = await Promise.all([
        getNativeBalance(fromChain, from).catch(() => ({ formatted: "0" })),
        ...chain.tokens.map((t) => getTokenBalance(fromChain, t, from).catch(() => ({ formatted: "0" }))),
      ]);
      if (cancelled) return;
      const next: Record<string, string> = { native: n.formatted };
      chain.tokens.forEach((t, i) => { next[t.address.toLowerCase()] = tb[i].formatted; });
      setBalances(next);
    })();
    return () => { cancelled = true; };
  }, [fromChain, from, supported]);

  const rawAmount = useMemo(() => {
    if (!amount || Number(amount) <= 0) return null;
    try { return parseUnits(amount, dec(fromAsset)); } catch { return null; }
  }, [amount, fromAsset]);

  const validRecipient = /^0x[0-9a-fA-F]{40}$/.test(recipient.trim());

  useEffect(() => {
    if (!supported || !rawAmount || !validRecipient || fromChain === toChain) {
      setQuote(null); setQuoteErr(null); return;
    }
    let cancelled = false;
    const id = setTimeout(async () => {
      setQuoteBusy(true);
      setQuoteErr(null);
      try {
        const q = await getBridgeQuote({
          data: {
            fromChain, toChain,
            fromToken: addr(fromAsset),
            toToken: addr(toAsset),
            fromAmount: rawAmount.toString(),
            fromAddress: from,
            toAddress: recipient.trim(),
            fromDecimals: dec(fromAsset), toDecimals: dec(toAsset),
          },
        });
        if (!cancelled) setQuote(q);
      } catch (e) {
        if (!cancelled) { setQuote(null); setQuoteErr((e as Error).message); }
      } finally {
        if (!cancelled) setQuoteBusy(false);
      }
    }, 400);
    return () => { cancelled = true; clearTimeout(id); };
  }, [supported, fromChain, toChain, fromAsset, toAsset, rawAmount, from, recipient, validRecipient]);

  // Poll bridge status after broadcast.
  useEffect(() => {
    if (!tracked) return;
    const hash = tracked.hash;
    const tick = async () => {
      try {
        const s = await getBridgeStatus({ data: { txHash: hash, fromChain, toChain } });
        setTracked((t) => (t && t.hash === hash ? { ...t, state: s } : t));
        if (s.status === "DONE" || s.status === "FAILED") {
          if (pollRef.current) clearInterval(pollRef.current);
        }
      } catch { /* keep polling */ }
    };
    void tick();
    pollRef.current = setInterval(tick, 12000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [tracked?.hash, fromChain, toChain]);

  const receiveDisplay = quote ? formatUnits(BigInt(quote.estimate.toAmount), dec(toAsset)) : "";
  const fromBal = balances[key(fromAsset)];
  const insufficient = rawAmount != null && fromBal != null && Number(amount) > Number(fromBal);

  async function doBridge() {
    if (!quote || !rawAmount || busy) return;

    setBusy(true);
    setStatus("");
    try {
      // LI.FI bridge quotes (esp. Polymer routes) expire quickly — re-quote at
      // send time so we never sign a stale calldata payload that reverts on-chain.
      if (toAsset.kind === "native") {
        setStatus("Checking recipient…");
        assertNativeBridgeRecipient(await getProvider(toChain).getCode(recipient.trim()), CHAINS[toChain].name);
      }
      setStatus("Refreshing route…");
      const fetchRoute = () => getBridgeQuote({
        data: {
          fromChain, toChain,
          fromToken: addr(fromAsset),
          toToken: addr(toAsset),
          fromAmount: rawAmount.toString(),
          fromAddress: from,
          toAddress: recipient.trim(),
          fromDecimals: dec(fromAsset), toDecimals: dec(toAsset),
        },
      });
      const freshQuote = await fetchRoute();
      let fetchedAt = Date.now();
      setQuote(freshQuote);
      setStatus("");

      const provider = getProvider(fromChain);
      const intent: QuoteIntent = { fromChainId: CHAINS[fromChain].chainId, toChainId: CHAINS[toChain].chainId, fromToken: addr(fromAsset), toToken: addr(toAsset), fromDecimals: dec(fromAsset), toDecimals: dec(toAsset), fromAmount: rawAmount.toString(), fromAddress: from, toAddress: recipient.trim() };
      await validateQuoteCalldata(freshQuote, intent, provider);
      const reviewDetails = { source: CHAINS[fromChain].name, destination: CHAINS[toChain].name, send: `${amount} ${sym(fromAsset, fromChain)}`, receiveSymbol: sym(toAsset, toChain), receiveDecimals: dec(toAsset), nativeSymbol: CHAINS[fromChain].symbol, recipient: recipient.trim(), ledger: isLedger };
      if (!await requestReview({ quote: freshQuote, ...reviewDetails })) return;
      // Sign only the exact object reviewed. If it aged out (slow approvals),
      // fetch again, re-check and ask for a new review — never silently.
      const reviewedForSigning = async () => {
        let active = freshQuote;
        while (isQuoteStale(fetchedAt, Date.now())) {
          setStatus("Route got old — refreshing and checking again…");
          active = await fetchRoute();
          fetchedAt = Date.now();
          await validateQuoteCalldata(active, intent, provider);
          setQuote(active);
          setStatus("");
          if (!await requestReview({ quote: active, ...reviewDetails, refreshed: true })) return null;
        }
        return active;
      };
      let hash: string;

      if (ledgerIndex !== null) {
        if (fromAsset.kind === "erc20") {
          const c = new Contract(fromAsset.token.address, ERC20_APPROVE_ABI, provider);
          const current: bigint = await c.allowance(from, freshQuote.estimate.approvalAddress);
          const required = BigInt(freshQuote.estimate.fromAmount);
          if (current < required) {
            setStatus("Connecting to Ledger for approval…");
            const { eth } = await connectLedger();
            if (current > 0n) {
              // USDT-style tokens revert unless allowance is cleared first.
              setStatus("Reset allowance on device…");
              const zeroTx = await ledgerSendRaw({
                eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId: fromChain,
                to: fromAsset.token.address, value: 0n,
                data: c.interface.encodeFunctionData("approve", [freshQuote.estimate.approvalAddress, 0n]),
              });
              setStatus("Waiting for reset to confirm…");
              await zeroTx.wait();
            }
            const data = c.interface.encodeFunctionData("approve", [freshQuote.estimate.approvalAddress, required]);
            setStatus("Approve on device…");
            const approveTx = await ledgerSendRaw({
              eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId: fromChain,
              to: fromAsset.token.address, value: 0n, data,
            });
            setStatus("Waiting for approval to confirm…");
            await approveTx.wait();
          }

        }
        const finalQuote = await reviewedForSigning();
        if (!finalQuote) return;
        const value = BigInt(finalQuote.transactionRequest.value);
        setStatus("Connecting to Ledger for bridge…");
        const { eth } = await connectLedger();
        setStatus("Confirm bridge on device…");
        const tx = await ledgerSendRaw({
          eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId: fromChain,
          to: finalQuote.transactionRequest.to,
          value,
          data: finalQuote.transactionRequest.data,
        });
        hash = tx.hash;
      } else {
        const sendReviewedTransaction = (request: Parameters<typeof sendWalletTransaction>[2]) =>
          sendWalletTransaction(fromChain, new EthWallet(getSigningKey(), provider), request);
        if (fromAsset.kind === "erc20") {
          const c = new Contract(fromAsset.token.address, ERC20_APPROVE_ABI, provider);
          const current: bigint = await c.allowance(from, freshQuote.estimate.approvalAddress);
          const required = BigInt(freshQuote.estimate.fromAmount);
          if (current < required) {
            if (current > 0n) {
              setStatus("Resetting existing allowance…");
              const zeroTx = await sendReviewedTransaction( await c.approve.populateTransaction(freshQuote.estimate.approvalAddress, 0n));
              await zeroTx.wait();
            }
            setStatus("Sending approval…");
            const approveTx = await sendReviewedTransaction( await c.approve.populateTransaction(freshQuote.estimate.approvalAddress, required));
            await approveTx.wait();
          }

        }
        const finalQuote = await reviewedForSigning();
        if (!finalQuote) return;
        const value = BigInt(finalQuote.transactionRequest.value);
        setStatus("Broadcasting bridge transaction…");
        const tx = await sendReviewedTransaction( {
          to: finalQuote.transactionRequest.to,
          data: finalQuote.transactionRequest.data,
          value,
        });
        hash = tx.hash;
      }

      toast.success("Bridge started: " + hash.slice(0, 12) + "…");
      showTxSuccess({ hash, chainId: fromChain, title: "Bridge broadcast" });
      setTracked({ hash, state: null });
      setAmount("");
      setQuote(null);
    } catch (e) {
      const err = e as Error & { code?: string };
      const msg =
        err.code === "CALL_EXCEPTION"
          ? "This bridge route could not be checked or was rejected before bridging. An earlier approval may already have confirmed. Check the explorer before trying again."
          : err.message;
      toast.error(msg);
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  if (!supported) {
    return (
      <Card className="mt-4 p-6">
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Bridge unavailable</div>
        <p className="mt-3 text-sm text-muted-foreground">
          Bridging is supported between Ethereum, Base, BNB Smart Chain, and Polygon. {CHAINS[chainId].name} isn't
          covered by the LI.FI aggregator.
        </p>
      </Card>
    );
  }

  const minutes = quote ? Math.max(1, Math.round((quote.estimate.executionDuration ?? 0) / 60)) : null;

  return (
    <Card className="mt-4 space-y-4 p-6">
      {dialog}
      <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
        Bridge from {CHAINS[fromChain].name}
      </div>

      {/* From */}
      <div>
        <div className="flex items-center justify-between font-mono text-xs uppercase tracking-widest text-muted-foreground">
          <span>Send</span>
          <button type="button" className="underline hover:text-foreground" onClick={() => { if (fromBal) setAmount(fromBal); }}>
            Balance: {fromBal ?? "…"}
          </button>
        </div>
        <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
          <Input
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(",", "."))}
            placeholder="0.0"
            inputMode="decimal"
            className="font-mono"
          />
          <Select value={fromKey} onValueChange={setFromKey}>
            <SelectTrigger className="w-32 font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {fromAssets.map((a) => (
                <SelectItem key={key(a)} value={key(a)}>{sym(a, fromChain)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="mt-1 font-mono text-[10px] text-muted-foreground">
          Switch the source chain with the network selector above.
        </p>
      </div>

      <div className="flex justify-center">
        <div className="rounded-full border border-border bg-card p-2"><ArrowDown className="h-4 w-4" /></div>
      </div>

      {/* To */}
      <div>
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Receive on</div>
        <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
          <Select value={toChain} onValueChange={(v) => setToChain(v as BridgeChain)}>
            <SelectTrigger className="font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {BRIDGE_CHAINS.filter((c) => c !== fromChain).map((c) => (
                <SelectItem key={c} value={c}>{CHAINS[c].name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={toKey} onValueChange={setToKey}>
            <SelectTrigger className="w-32 font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {toAssets.map((a) => (
                <SelectItem key={key(a)} value={key(a)}>{sym(a, toChain)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Input
          value={receiveDisplay ? Number(receiveDisplay).toLocaleString(undefined, { maximumFractionDigits: 8 }) : ""}
          readOnly
          placeholder={quoteBusy ? "…" : "0.0"}
          className="mt-2 bg-muted/30 font-mono"
        />
      </div>

      {/* Recipient */}
      <div>
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Recipient</div>
        <Input
          value={recipient}
          onChange={(e) => setRecipient(e.target.value)}
          spellCheck={false}
          className="mt-2 break-all font-mono text-xs"
        />
        {!validRecipient && <p className="mt-1 text-xs text-destructive">Enter a valid 0x address.</p>}
        {validRecipient && recipient.trim().toLowerCase() !== from.toLowerCase() && (
          <p className="mt-1 text-xs text-amber-500">Funds will land at a different address than this wallet.</p>
        )}
      </div>

      {insufficient && <p className="text-xs text-destructive">Not enough {sym(fromAsset, fromChain)}.</p>}
      {quoteErr && <p className="text-xs text-destructive">{quoteErr}</p>}

      {quote && !insufficient && (
        <div className="space-y-1 rounded border border-border bg-muted/20 px-3 py-2 font-mono text-xs text-muted-foreground">
          <div className="flex justify-between">
            <span>Bridge</span>
            <span className="text-foreground">{quote.toolDetails?.name ?? quote.tool}</span>
          </div>
          <div className="flex justify-between">
            <span>Minimum received</span>
            <span className="text-foreground">
              {Number(formatUnits(BigInt(quote.estimate.toAmountMin), dec(toAsset))).toLocaleString(undefined, { maximumFractionDigits: 6 })}{" "}
              {sym(toAsset, toChain)}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Est. time</span>
            <span className="text-foreground">~{minutes} min</span>
          </div>
          <div className="flex justify-between">
            <span>Gas (est.)</span>
            <span className="text-foreground">~${quote.estimate.gasCosts?.[0]?.amountUSD ?? "—"}</span>
          </div>
        </div>
      )}

      {status && <p className="font-mono text-xs text-muted-foreground">{status}</p>}

      <Button
        onClick={doBridge}
        disabled={!quote || insufficient || busy || quoteBusy || !validRecipient}
        className="w-full font-mono"
        size="lg"
      >
        {(busy || quoteBusy) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {busy ? "Bridging…" : "Review & bridge"}
      </Button>

      {tracked && (
        <div className="space-y-1 rounded border border-border bg-muted/20 px-3 py-2 font-mono text-xs">
          <div className="flex items-center gap-2">
            {tracked.state?.status === "DONE" ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            )}
            <span className="text-foreground">
              {tracked.state?.status === "DONE"
                ? "Funds delivered on " + CHAINS[toChain].name
                : tracked.state?.status === "FAILED"
                  ? "Bridge failed"
                  : "In transit — this can take a few minutes"}
            </span>
          </div>
          {tracked.state?.substatusMessage && (
            <p className="text-muted-foreground">{tracked.state.substatusMessage}</p>
          )}
          <a
            href={`${CHAINS[fromChain].explorer}/tx/${tracked.hash}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 underline hover:text-foreground"
          >
            Source tx <ExternalLink className="h-3 w-3" />
          </a>
          {destinationTxLink && (
            <a
              href={destinationTxLink}
              target="_blank"
              rel="noreferrer"
              className="ml-3 inline-flex items-center gap-1 underline hover:text-foreground"
            >
              Destination tx <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      <p className="text-[10px] text-muted-foreground">
        Routing powered by LI.FI. Gas is paid in {CHAINS[fromChain].symbol}. Transactions are signed on
        this device; bridged funds arrive on the destination chain once relayers confirm.
      </p>
    </Card>
  );
}
