import { useEffect, useRef, useState } from "react";
import { formatUnits } from "ethers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SafeQuote } from "@/lib/wallet/quote-safety";

export type RouteReview = { quote: SafeQuote; source: string; destination: string; send: string; receiveSymbol: string; receiveDecimals: number; nativeSymbol: string; recipient: string; ledger?: boolean; refreshed?: boolean };

export function useRouteReview() {
  const [review, setReview] = useState<RouteReview | null>(null);
  const resolve = useRef<((ok: boolean) => void) | null>(null);
  const finish = (ok: boolean) => { resolve.current?.(ok); resolve.current = null; setReview(null); };
  useEffect(() => () => { resolve.current?.(false); }, []);
  return {
    requestReview: (next: RouteReview) => new Promise<boolean>((done) => { resolve.current?.(false); resolve.current = done; setReview(next); }),
    dialog: <Dialog open={review !== null} onOpenChange={(open) => { if (!open) finish(false); }}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto">
        <DialogHeader><DialogTitle>Review transaction</DialogTitle><DialogDescription>{review?.source} → {review?.destination}</DialogDescription></DialogHeader>
        {review && <dl className="space-y-3 text-sm">
          {review.refreshed && <p className="rounded-md border border-destructive/50 p-2 text-xs text-destructive">The route you reviewed got too old while approvals were confirming, so it was refreshed and re-checked. Amounts may have changed—please review again. Any approval already confirmed stays in place if you cancel.</p>}
          <div><dt className="text-muted-foreground">Provider</dt><dd>LI.FI built this transaction. It runs through LI.FI's contract, a third-party contract that LI.FI can upgrade.</dd></div>
          <div><dt className="text-muted-foreground">Send</dt><dd>{review.send}</dd></div>
          <div><dt className="text-muted-foreground">Expected to receive</dt><dd>{formatUnits(review.quote.estimate.toAmount, review.receiveDecimals)} {review.receiveSymbol}</dd></div>
          <div><dt className="text-muted-foreground">Minimum received</dt><dd>{formatUnits(review.quote.estimate.toAmountMin, review.receiveDecimals)} {review.receiveSymbol}</dd></div>
          <div><dt className="text-muted-foreground">Receiving wallet</dt><dd className="break-all font-mono text-xs">{review.recipient}</dd></div>
          <div><dt className="text-muted-foreground">Destination contract</dt><dd className="break-all font-mono text-xs">{review.quote.transactionRequest.to}</dd></div>
          <div><dt className="text-muted-foreground">Approved spender</dt><dd className="break-all font-mono text-xs">{review.quote.estimate.approvalAddress}</dd></div>
          <div><dt className="text-muted-foreground">Native currency sent (including route fees)</dt><dd>{formatUnits(review.quote.transactionRequest.value, 18)} {review.nativeSymbol}</dd></div>
          <div><dt className="text-muted-foreground">Network fee estimate</dt><dd>{review.quote.estimate.gasCosts?.map((g) => g.amountUSD ? `$${g.amountUSD}` : "Unavailable").join(" + ") || "Unavailable"}</dd></div>
          <div><dt className="text-muted-foreground">Route</dt><dd>{review.quote.toolDetails?.name ?? review.quote.tool}</dd></div>
          {review.ledger && <p className="rounded-md border border-destructive/50 p-2 text-xs text-destructive">Your Ledger may show raw transaction data instead of the route details. Check the recipient, amounts and contracts here carefully—this screen is your verification.</p>}
          <p className="text-xs text-muted-foreground">Token approvals may require separate network fees. Final fees can change before confirmation.</p>
        </dl>}
        <DialogFooter><Button variant="outline" onClick={() => finish(false)}>Cancel</Button><Button onClick={() => finish(true)}>Confirm transaction</Button></DialogFooter>
      </DialogContent>
    </Dialog>,
  };
}