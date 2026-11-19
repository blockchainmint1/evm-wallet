import { useEffect, useRef, useState } from "react";
import { formatUnits } from "ethers";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useVaultRequest, VaultRequestCancelled, type VaultRequest } from "@/lib/wallet/vault/send";
import { verifyVaultSigned } from "@/lib/wallet/vault/intent";
import { parseVaultSignedBatch } from "@/lib/wallet/vault/batch-sweep";
import { VaultAnimatedQr, VaultQrReader } from "./vault-qr";

type SingleRequest = Extract<VaultRequest, { mode: "single" }>;
type SweepRequest = Extract<VaultRequest, { mode: "sweep" }>;

/** One payment: show unsigned QR, read signed QR back, verify. */
function SingleDetails({ req }: { req: SingleRequest }) {
  const i = req.intent;
  const fee = BigInt(i.gas) * BigInt(i.maxFeePerGas ?? i.gasPrice ?? "0");
  return (
    <div className="space-y-1 rounded border border-border p-3 font-mono text-[11px] text-muted-foreground">
      <div className="break-all">From: {i.from} ({i.path})</div>
      <div className="break-all">To: {i.to}</div>
      {i.kind === "native-disperse" ? (
        <>
          <div>Total: {formatUnits(i.value ?? "0", 18)} (native) · {i.recipients?.length} recipients</div>
          <ol className="max-h-48 overflow-y-auto space-y-2" aria-label="Bulk top-up recipients">
            {i.recipients?.map((address, index) => <li key={address}>{index + 1}. {address} · {formatUnits(i.values?.[index] ?? "0", 18)} native</li>)}
          </ol>
        </>
      ) : i.kind === "erc20-transfer" ? (
        <>
          {req.tokenDisplay && <div>Amount: {formatUnits(i.amount!, req.tokenDisplay.decimals)} {req.tokenDisplay.symbol}</div>}
          <div className="break-all">Token contract: {i.token} · raw amount {i.amount}</div>
        </>
      ) : <div>Amount: {formatUnits(i.value!, 18)} (native)</div>}
      <div>Network ID {i.chainId} · nonce {i.nonce} · max fee {formatUnits(fee, 18)} native</div>
    </div>
  );
}

/** A whole batch: every payment the one approval will sign. */
function SweepDetails({ req }: { req: SweepRequest }) {
  return (
    <div className="space-y-1 rounded border border-border p-3 font-mono text-[11px] text-muted-foreground">
      <div className="break-all">Destination: {req.batch.destination}</div>
      <div>Network ID {req.batch.chainId} · {req.batch.items.length} payments · max fee {req.feeLabel}</div>
      <ol className="max-h-32 overflow-y-auto space-y-2" aria-label="Batch sweep payments">
        {req.labels.map((label, index) => <li key={index}>{index + 1}. {label}</li>)}
      </ol>
      <p className="text-[10px]">Every payment goes to this one destination. One approval signs them all.</p>
    </div>
  );
}

/** One request at a time: show unsigned QR, read signed QR back, verify. */
export function VaultSignDialog() {
  const req = useVaultRequest((s) => s.current);
  const [step, setStep] = useState<"show" | "scan">("show");
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState("");
  /** Once the request has been shown, the Vault may already hold a signature. */
  const [mayBeSigned, setMayBeSigned] = useState(false);
  useEffect(() => {
    setStep("show");
    setPasted("");
    setError("");
    setMayBeSigned(false);
  }, [req]);
  // On a phone the QR can sit below the dialog's visible area, where the Vault
  // phone can't read it. Bring it fully on screen, but only when it is actually
  // cut off — layouts that already fit (desktop) are left exactly as they are.
  useEffect(() => {
    if (!req || step !== "show") return;
    const id = window.setTimeout(() => {
      const img = document.querySelector('img[alt^="Vault request QR part"]');
      const box = img?.closest("[role=dialog]");
      if (!(img instanceof HTMLElement) || !(box instanceof HTMLElement)) return;
      const ib = img.getBoundingClientRect(), bb = box.getBoundingClientRect();
      const hidden = Math.max(0, ib.bottom - bb.bottom) + Math.max(0, bb.top - ib.top);
      if (hidden > 1) box.scrollTop += ib.bottom - bb.bottom + 12;
    }, 250);
    return () => window.clearTimeout(id);
  }, [req, step]);
  // Closing this dialog (lock, auto-lock, navigation, tab unmount) cancels the
  // waiting request, so its nonce is released instead of lingering for a
  // later session to complete.
  const reqRef = useRef(req);
  reqRef.current = req;
  useEffect(() => () => {
    reqRef.current?.reject(new VaultRequestCancelled("Vault signing window closed. The waiting payment was cancelled and nothing was sent."));
  }, []);
  if (!req) return null;
  const requestText = req.mode === "sweep" ? req.text : JSON.stringify(req.intent);
  const accept = (text: string) => {
    try {
      // Checked here so a bad reply can be rescanned; checked again before broadcasting.
      if (req.mode === "sweep") parseVaultSignedBatch(text, req.batch, req.text);
      else verifyVaultSigned(text, req.intent);
      setError(""); setStep("show"); setPasted(""); req.resolve(text.trim());
    } catch (e) { setError((e as Error).message); }
  };
  const cancel = () => {
    if (mayBeSigned) toast.warning("If you already approved on the Vault, that signed payment is still valid and can be broadcast by anyone holding the code.", { duration: 12000 });
    setStep("show");
    setPasted("");
    setError("");
    req.reject(new VaultRequestCancelled("Vault signing cancelled. Nothing was sent from here."));
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) cancel(); }}>
      <DialogContent className="max-h-[95vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-mono text-xs uppercase tracking-widest">Sign with HME Vault</DialogTitle>
          <DialogDescription className="text-sm">{req.summary}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2 font-mono text-[10px] uppercase tracking-widest" aria-label={`Vault signing step ${step === "show" ? 1 : 2} of 2`}>
          <div className={`rounded border px-3 py-2 ${step === "show" ? "border-primary text-primary" : "border-border text-muted-foreground"}`}>1 · Show request</div>
          <div className={`rounded border px-3 py-2 ${step === "scan" ? "border-primary text-primary" : "border-border text-muted-foreground"}`}>2 · Read signature</div>
        </div>
        {req.mode === "sweep" ? <SweepDetails req={req} /> : <SingleDetails req={req} />}
        {step === "show" ? (
          <>
            <p className="text-sm">1. On the Vault phone open <b>Sign</b> and scan this code. Check the same details on the Vault screen, then approve.</p>
            <p className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              Approving on the Vault is final. Once you approve, the signed payment can't be called back — scan the signed code back here to send it.
            </p>
            <VaultAnimatedQr text={requestText} />
            <Button className="w-full font-mono" onClick={() => { setMayBeSigned(true); setStep("scan"); }}>2. Scan the signed code from Vault →</Button>
          </>
        ) : (
          <>
            <VaultQrReader onText={accept} hint="Point the camera at the signed QR on the Vault screen." />
            <Textarea spellCheck={false} autoComplete="off" placeholder={req.mode === "sweep" ? "…or paste the signed batch from Vault" : "…or paste the signed 0x… transaction"} value={pasted} onChange={(e) => setPasted(e.target.value)} className="font-mono text-xs" />
            <div className="flex gap-2">
              <Button variant="outline" className="font-mono" onClick={() => setStep("show")}>← Back</Button>
              <Button className="flex-1 font-mono" disabled={!pasted.trim()} onClick={() => accept(pasted)}>Use pasted</Button>
            </div>
          </>
        )}
        {error && <p className="font-mono text-xs text-destructive">{error}</p>}
        <Button variant="ghost" className="font-mono text-xs" onClick={cancel}>Cancel</Button>
      </DialogContent>
    </Dialog>
  );
}
