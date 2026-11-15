import { useEffect, useState } from "react";
import { formatUnits } from "ethers";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useVaultRequest } from "@/lib/wallet/vault/send";
import { verifyVaultSigned } from "@/lib/wallet/vault/intent";
import { VaultAnimatedQr, VaultQrReader } from "./vault-qr";

/** One request at a time: show unsigned QR, read signed QR back, verify. */
export function VaultSignDialog() {
  const req = useVaultRequest((s) => s.current);
  const [step, setStep] = useState<"show" | "scan">("show");
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    setStep("show");
    setPasted("");
    setError("");
  }, [req]);
  if (!req) return null;
  const i = req.intent;
  const fee = BigInt(i.gas) * BigInt(i.maxFeePerGas ?? i.gasPrice ?? "0");
  const accept = (hex: string) => {
    try { verifyVaultSigned(hex, i); setError(""); setStep("show"); setPasted(""); req.resolve(hex.trim()); }
    catch (e) { setError((e as Error).message); }
  };
  const cancel = () => { setStep("show"); setPasted(""); setError(""); req.reject(new Error("Vault signing cancelled. Nothing was sent.")); };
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
        <div className="space-y-1 rounded border border-border p-3 font-mono text-[11px] text-muted-foreground break-all">
          <div>From: {i.from} ({i.path})</div>
          <div>To: {i.to}</div>
          {i.kind === "erc20-transfer" ? <div>Token contract: {i.token} · raw amount {i.amount}</div> : <div>Amount: {formatUnits(i.value!, 18)} (native)</div>}
          <div>Network ID {i.chainId} · nonce {i.nonce} · max fee {formatUnits(fee, 18)} native</div>
        </div>
        {step === "show" ? (
          <>
            <p className="text-sm">1. On the Vault phone open <b>Sign</b> and scan this code. Check the same details on the Vault screen, then approve.</p>
            <VaultAnimatedQr text={JSON.stringify(i)} />
            <Button className="w-full font-mono" onClick={() => setStep("scan")}>2. Scan the signed code from Vault →</Button>
          </>
        ) : (
          <>
            <VaultQrReader onText={accept} hint="Point the camera at the signed QR on the Vault screen." />
            <Textarea spellCheck={false} autoComplete="off" placeholder="…or paste the signed 0x… transaction" value={pasted} onChange={(e) => setPasted(e.target.value)} className="font-mono text-xs" />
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
