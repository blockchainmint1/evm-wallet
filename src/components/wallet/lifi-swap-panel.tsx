import { type SigningKeySource } from "@/lib/wallet/signing-key";
import { useEffect, useMemo, useState } from "react";
import { Contract, Wallet as EthWallet, formatUnits, parseUnits } from "ethers";
import { ArrowDown, Loader2 } from "lucide-react";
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
import { getSwapQuote, NATIVE_TOKEN_ADDRESS, type SwapQuote } from "@/lib/wallet/swap.functions";
import { connectLedger, ledgerSendRaw } from "@/lib/wallet/ledger";

const SWAP_CHAINS: ChainId[] = ["ethereum", "base", "bsc", "polygon"];

type Asset = { kind: "native" } | { kind: "erc20"; token: TokenInfo };

function assetKey(a: Asset): string {
  return a.kind === "native" ? "native" : a.token.address.toLowerCase();
}
function assetSymbol(a: Asset, chain: (typeof CHAINS)[ChainId]): string {
  return a.kind === "native" ? chain.symbol : a.token.symbol;
}
function assetDecimals(a: Asset): number {
  return a.kind === "native" ? 18 : a.token.decimals;
}
function assetAddress(a: Asset): string {
  return a.kind === "native" ? NATIVE_TOKEN_ADDRESS : a.token.address;
}

const ERC20_APPROVE_ABI = [
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
];

export function LifiSwapPanel({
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
  const chain = CHAINS[chainId];
  const supported = SWAP_CHAINS.includes(chainId);
  const isLedger = ledgerIndex !== null;

  const allAssets: Asset[] = useMemo(
    () => [{ kind: "native" }, ...chain.tokens.map((t) => ({ kind: "erc20" as const, token: t }))],
    [chain],
  );

  const [fromKey, setFromKey] = useState<string>("native");
  const [toKey, setToKey] = useState<string>(chain.tokens[0] ? chain.tokens[0].address.toLowerCase() : "native");
  const [amount, setAmount] = useState("");
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [balances, setBalances] = useState<Record<string, string>>({});
  const { requestReview, dialog } = useRouteReview();

  const fromAsset = allAssets.find((a) => assetKey(a) === fromKey) ?? allAssets[0];
  const toAsset = allAssets.find((a) => assetKey(a) === toKey) ?? allAssets[0];

  // Reset defaults when chain changes.
  useEffect(() => {
    setFromKey("native");
    setToKey(chain.tokens[0] ? chain.tokens[0].address.toLowerCase() : "native");
    setAmount("");
    setQuote(null);
    setQuoteErr(null);
  }, [chainId, chain]);

  // Load balances for the source-side max button + display.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!supported) return;
      const [n, ...tb] = await Promise.all([
        getNativeBalance(chainId, from).catch(() => ({ formatted: "0" })),
        ...chain.tokens.map((t) =>
          getTokenBalance(chainId, t, from).catch(() => ({ formatted: "0" })),
        ),
      ]);
      if (cancelled) return;
      const next: Record<string, string> = { native: n.formatted };
      chain.tokens.forEach((t, i) => { next[t.address.toLowerCase()] = tb[i].formatted; });
      setBalances(next);
    })();
    return () => { cancelled = true; };
  }, [chainId, from, chain, supported]);

  const rawAmount = useMemo(() => {
    if (!amount || Number(amount) <= 0) return null;
    try { return parseUnits(amount, assetDecimals(fromAsset)); } catch { return null; }
  }, [amount, fromAsset]);

  const sameAsset = assetKey(fromAsset) === assetKey(toAsset);

  // Auto-fetch quote when inputs settle.
  useEffect(() => {
    if (!supported || !rawAmount || sameAsset) { setQuote(null); setQuoteErr(null); return; }
    let cancelled = false;
    const id = setTimeout(async () => {
      setQuoteBusy(true);
      setQuoteErr(null);
      try {
        const q = await getSwapQuote({
          data: {
            chain: chainId as "ethereum" | "base" | "bsc" | "polygon",
            fromToken: assetAddress(fromAsset),
            toToken: assetAddress(toAsset),
            fromAmount: rawAmount.toString(),
            fromAddress: from,
            fromDecimals: assetDecimals(fromAsset),
            toDecimals: assetDecimals(toAsset),
          },
        });
        if (!cancelled) setQuote(q);
      } catch (e) {
        if (!cancelled) { setQuote(null); setQuoteErr((e as Error).message); }
      } finally {
        if (!cancelled) setQuoteBusy(false);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(id); };
  }, [chainId, fromAsset, toAsset, rawAmount, from, sameAsset, supported]);

  const receiveDisplay = useMemo(() => {
    if (!quote) return "";
    return formatUnits(BigInt(quote.estimate.toAmount), assetDecimals(toAsset));
  }, [quote, toAsset]);

  function flip() {
    setFromKey(toKey);
    setToKey(fromKey);
    setAmount("");
    setQuote(null);
    setQuoteErr(null);
  }

  async function doSwap() {
    if (!quote || !rawAmount || busy) return;

    setBusy(true);
    setStatus("");
    try {
      const provider = getProvider(chainId);
      const intent: QuoteIntent = { fromChainId: chain.chainId, toChainId: chain.chainId, fromToken: assetAddress(fromAsset), toToken: assetAddress(toAsset), fromDecimals: assetDecimals(fromAsset), toDecimals: assetDecimals(toAsset), fromAmount: rawAmount.toString(), fromAddress: from, toAddress: from };
      setStatus("Refreshing and checking route…");
      const freshQuote = await getSwapQuote({ data: { chain: chainId as "ethereum" | "base" | "bsc" | "polygon", ...intent } });
      let fetchedAt = Date.now();
      await validateQuoteCalldata(freshQuote, intent, provider);
      setQuote(freshQuote);
      setStatus("");
      const reviewDetails = { source: chain.name, destination: chain.name, send: `${amount} ${assetSymbol(fromAsset, chain)}`, receiveSymbol: assetSymbol(toAsset, chain), receiveDecimals: assetDecimals(toAsset), nativeSymbol: chain.symbol, recipient: from, ledger: isLedger };
      if (!await requestReview({ quote: freshQuote, ...reviewDetails })) return;
      // Sign only the exact object reviewed. If it aged out (slow approvals),
      // fetch again, re-check and ask for a new review — never silently.
      const reviewedForSigning = async () => {
        let active = freshQuote;
        while (isQuoteStale(fetchedAt, Date.now())) {
          setStatus("Route got old — refreshing and checking again…");
          active = await getSwapQuote({ data: { chain: chainId as "ethereum" | "base" | "bsc" | "polygon", ...intent } });
          fetchedAt = Date.now();
          await validateQuoteCalldata(active, intent, provider);
          setQuote(active);
          setStatus("");
          if (!await requestReview({ quote: active, ...reviewDetails, refreshed: true })) return null;
        }
        return active;
      };

      if (ledgerIndex !== null) {
        // Approval on Ledger (if needed).
        if (fromAsset.kind === "erc20") {
          const c = new Contract(fromAsset.token.address, ERC20_APPROVE_ABI, provider);
          const current: bigint = await c.allowance(from, freshQuote.estimate.approvalAddress);
          const required = BigInt(freshQuote.estimate.fromAmount);
          if (current < required) {
            setStatus("Connecting to Ledger for approval…");
            const { eth } = await connectLedger();
            const iface = c.interface;
            // Tokens like USDT revert on approve() when a non-zero allowance
            // is already set — reset to 0 first.
            if (current > 0n) {
              setStatus("Reset allowance on device…");
              const zeroTx = await ledgerSendRaw({
                eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId,
                to: fromAsset.token.address, value: 0n,
                data: iface.encodeFunctionData("approve", [freshQuote.estimate.approvalAddress, 0n]),
              });
              setStatus("Waiting for reset to confirm…");
              await zeroTx.wait();
            }
            const data = iface.encodeFunctionData("approve", [freshQuote.estimate.approvalAddress, required]);
            setStatus("Approve on device…");
            const approveTx = await ledgerSendRaw({
              eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId,
              to: fromAsset.token.address, value: 0n, data,
            });
            setStatus("Waiting for approval to confirm…");
            await approveTx.wait();
          }
        }

        const finalQuote = await reviewedForSigning();
        if (!finalQuote) return;
        const value = BigInt(finalQuote.transactionRequest.value);
        setStatus("Connecting to Ledger for swap…");
        const { eth } = await connectLedger();
        setStatus("Confirm swap on device…");
        const tx = await ledgerSendRaw({
          eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId,
          to: finalQuote.transactionRequest.to,
          value,
          data: finalQuote.transactionRequest.data,
        });
        toast.success("Broadcast: " + tx.hash.slice(0, 12) + "…");
        showTxSuccess({ hash: tx.hash, chainId, title: "Swap broadcast" });
      } else {
        const sendReviewedTransaction = (request: Parameters<typeof sendWalletTransaction>[2]) =>
          sendWalletTransaction(chainId, new EthWallet(getSigningKey(), provider), request);

        if (fromAsset.kind === "erc20") {
          const c = new Contract(fromAsset.token.address, ERC20_APPROVE_ABI, provider);
          const current: bigint = await c.allowance(from, freshQuote.estimate.approvalAddress);
          const required = BigInt(freshQuote.estimate.fromAmount);
          if (current < required) {
            if (current > 0n) {
              // USDT-style tokens revert unless allowance is cleared first.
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
        setStatus("Broadcasting swap…");
        const tx = await sendReviewedTransaction( {
          to: finalQuote.transactionRequest.to,
          data: finalQuote.transactionRequest.data,
          value,
        });
        toast.success("Broadcast: " + tx.hash.slice(0, 12) + "…");
        showTxSuccess({ hash: tx.hash, chainId, title: "Swap broadcast" });
      }

      setAmount("");
      setQuote(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  if (!supported) {
    return (
      <Card className="mt-4 p-6">
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Swap unavailable</div>
        <p className="mt-3 text-sm text-muted-foreground">
          In-app swaps are supported on Ethereum, Base, BNB Smart Chain, and Polygon. {chain.name} isn't
          covered by the LI.FI aggregator.
        </p>
      </Card>
    );
  }

  const fromBal = balances[assetKey(fromAsset)];
  const insufficient = rawAmount != null && fromBal != null && Number(amount) > Number(fromBal);

  return (
    <Card className="mt-4 p-6 space-y-4">
      {dialog}
      <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
        Swap on {chain.name}
      </div>

      {/* From */}
      <div>
        <div className="flex items-center justify-between font-mono text-xs uppercase tracking-widest text-muted-foreground">
          <span>From</span>
          <button
            type="button"
            className="underline hover:text-foreground"
            onClick={() => { if (fromBal) setAmount(fromBal); }}
          >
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
          <Select value={fromKey} onValueChange={(v) => { if (v === toKey) setToKey(fromKey); setFromKey(v); }}>
            <SelectTrigger className="w-32 font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {allAssets.map((a) => (
                <SelectItem key={assetKey(a)} value={assetKey(a)}>{assetSymbol(a, chain)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex justify-center">
        <button
          type="button"
          onClick={flip}
          className="rounded-full border border-border bg-card p-2 hover:bg-muted"
          aria-label="Flip"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
      </div>

      {/* To */}
      <div>
        <div className="flex items-center justify-between font-mono text-xs uppercase tracking-widest text-muted-foreground">
          <span>To (estimated)</span>
          <span>Balance: {balances[assetKey(toAsset)] ?? "…"}</span>
        </div>
        <div className="mt-2 grid grid-cols-[1fr_auto] gap-2">
          <Input
            value={receiveDisplay ? Number(receiveDisplay).toLocaleString(undefined, { maximumFractionDigits: 8 }) : ""}
            readOnly
            placeholder={quoteBusy ? "…" : "0.0"}
            className="bg-muted/30 font-mono"
          />
          <Select value={toKey} onValueChange={(v) => { if (v === fromKey) setFromKey(toKey); setToKey(v); }}>
            <SelectTrigger className="w-32 font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {allAssets.map((a) => (
                <SelectItem key={assetKey(a)} value={assetKey(a)}>{assetSymbol(a, chain)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {sameAsset && <p className="text-xs text-amber-500">Pick two different tokens.</p>}
      {insufficient && <p className="text-xs text-destructive">Not enough {assetSymbol(fromAsset, chain)}.</p>}
      {quoteErr && <p className="text-xs text-destructive">{quoteErr}</p>}

      {quote && !sameAsset && !insufficient && (
        <div className="rounded border border-border bg-muted/20 px-3 py-2 font-mono text-xs text-muted-foreground space-y-1">
          <div className="flex justify-between">
            <span>Route</span>
            <span className="text-foreground">{quote.toolDetails?.name ?? quote.tool}</span>
          </div>
          <div className="flex justify-between">
            <span>Minimum received</span>
            <span className="text-foreground">
              {Number(formatUnits(BigInt(quote.estimate.toAmountMin), assetDecimals(toAsset))).toLocaleString(undefined, { maximumFractionDigits: 6 })}{" "}
              {assetSymbol(toAsset, chain)}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Gas (est.)</span>
            <span className="text-foreground">~${quote.estimate.gasCosts?.[0]?.amountUSD ?? "—"}</span>
          </div>
          <div className="pt-1">A fresh quote is checked before signing.</div>
        </div>
      )}

      {status && <p className="font-mono text-xs text-muted-foreground">{status}</p>}

      <Button
        onClick={doSwap}
        disabled={!quote || sameAsset || insufficient || busy || quoteBusy}
        className="w-full font-mono"
        size="lg"
      >
        {(busy || quoteBusy) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {busy ? (fromAsset.kind === "erc20" ? "Approving & swapping…" : "Swapping…") : "Review & swap"}
      </Button>

      <p className="text-[10px] text-muted-foreground">
        Quotes and routing powered by LI.FI. Gas is paid in {chain.symbol}. Transactions are signed
        on this device.
      </p>
    </Card>
  );
}
