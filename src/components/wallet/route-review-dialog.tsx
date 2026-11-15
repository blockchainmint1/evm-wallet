import { useEffect, useRef, useState } from "react";
import { formatUnits } from "ethers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ThorAsset, ThorQuote } from "@/lib/wallet/thorchain";

export type ThorReview = { quote: ThorQuote; fromAsset: ThorAsset; toAsset: ThorAsset; fromNetwork: string; toNetwork: string; nativeSymbol: string; ledger?: boolean };
const units = (v: string) => (Number(v) / 1e8).toLocaleString(undefined, { maximumFractionDigits: 8 });

export function useThorReview() {
  const [review, setReview] = useState<ThorReview | null>(null);
  const resolve = useRef<((ok: boolean) => void) | null>(null);
  const finish = (ok: boolean) => { resolve.current?.(ok); resolve.current = null; setReview(null); };
  useEffect(() => () => { resolve.current?.(false); }, []);
  const q = review?.quote;
  return {
    requestReview: (next: ThorReview) => new Promise<boolean>((done) => { resolve.current?.(false); resolve.current = done; setReview(next); }),
    dialog: <Dialog open={review !== null} onOpenChange={(open) => { if (!open) finish(false); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto">
        <DialogHeader><DialogTitle>Review THORChain transaction</DialogTitle><DialogDescription>{review?.fromNetwork} → {review?.toNetwork}</DialogDescription></DialogHeader>
        {review && q && <dl className="space-y-3 text-sm">
          <div><dt className="text-muted-foreground">Send</dt><dd>{formatUnits(q.rawIn, review.fromAsset.decimals)} {review.fromAsset.symbol}</dd></div>
          <div><dt className="text-muted-foreground">Expected to receive</dt><dd>{units(q.expectedOut)} {review.toAsset.symbol} on {review.toNetwork}</dd></div>
          <div><dt className="text-muted-foreground">Minimum received (otherwise refunded)</dt><dd>{units(q.minimumOut)} {review.toAsset.symbol}</dd></div>
          <div><dt className="text-muted-foreground">THORChain fees (already taken out)</dt><dd>{units(q.feeOut)} {review.toAsset.symbol} ({(q.feeBps / 100).toFixed(2)}%)</dd></div>
          <div><dt className="text-muted-foreground">Receiving wallet</dt><dd className="break-all font-mono text-xs">{q.destination}</dd></div>
          <div><dt className="text-muted-foreground">THORChain router (pinned)</dt><dd className="break-all font-mono text-xs">{q.router}</dd></div>
          <div><dt className="text-muted-foreground">THORChain vault (confirmed by two servers)</dt><dd className="break-all font-mono text-xs">{q.inbound}</dd></div>
          {review.fromAsset.kind === "token" && <div><dt className="text-muted-foreground">Approval</dt><dd>Exactly {formatUnits(q.rawIn, review.fromAsset.decimals)} {review.fromAsset.symbol} for the router</dd></div>}
          <div><dt className="text-muted-foreground">Swap instruction</dt><dd className="break-all font-mono text-xs">{q.memo}</dd></div>
          {review.ledger && <p className="rounded-md border border-destructive/50 p-2 text-xs text-destructive">Your Ledger will likely show this as "blind signing" or raw data and won't display the vault, recipient or swap instruction. Check them here carefully—this screen is your verification.</p>}
          <p className="text-xs text-muted-foreground">Network gas in {review.nativeSymbol} is extra. Token approvals need separate confirmations.</p>
        </dl>}
        <DialogFooter><Button variant="outline" onClick={() => finish(false)}>Cancel</Button><Button onClick={() => finish(true)}>Confirm transaction</Button></DialogFooter>
      </DialogContent>
    </Dialog>,
  };
}
