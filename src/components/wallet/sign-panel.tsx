import { useState } from "react";
import { Wallet as EthWallet, verifyMessage, verifyTypedData, getAddress } from "ethers";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { connectLedger, ledgerSignMessage, ledgerSignTypedData, explainLedgerError } from "@/lib/wallet/ledger";

async function copy(text: string, msg: string) {
  await navigator.clipboard.writeText(text);
  toast.success(msg);
}

export function SignPanel({
  privateKey,
  from,
  ledgerIndex,
  ledgerAccountIndex,
}: {
  privateKey: string | null;
  from: string;
  ledgerIndex: number | null;
  ledgerAccountIndex: number;
}) {
  const [message, setMessage] = useState("");
  const [typed, setTyped] = useState("");
  const [signature, setSignature] = useState("");
  const [signedMessage, setSignedMessage] = useState("");
  const [busy, setBusy] = useState(false);

  // Verify tab
  const [vMessage, setVMessage] = useState("");
  const [vSignature, setVSignature] = useState("");
  const [vResult, setVResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [vExpected, setVExpected] = useState("");

  const [trimMessage, setTrimMessage] = useState(true);

  async function signPersonal() {
    const payload = trimMessage ? message.trim() : message;
    if (!payload) return toast.error("Enter a message");
    setBusy(true);
    setSignature("");
    setSignedMessage("");
    try {
      if (ledgerIndex !== null) {
        toast.info("Confirm the message on your Ledger");
        const { eth } = await connectLedger();
        const sig = await ledgerSignMessage({ eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, message: payload });
        setSignature(sig);
        setSignedMessage(payload);
      } else if (privateKey) {
        const sig = await new EthWallet(privateKey).signMessage(payload);
        setSignature(sig);
        setSignedMessage(payload);
      } else {
        toast.error("No signing key available");
      }
    } catch (e) {
      toast.error(ledgerIndex !== null ? explainLedgerError(e) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function signTyped() {
    if (!typed.trim()) return toast.error("Paste EIP-712 JSON");
    setBusy(true);
    setSignature("");
    try {
      if (ledgerIndex !== null) {
        toast.info("Confirm the typed data on your Ledger");
        const { eth } = await connectLedger();
        const sig = await ledgerSignTypedData({ eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, json: typed });
        setSignature(sig);
      } else if (privateKey) {
        const parsed = JSON.parse(typed);
        const types = { ...(parsed.types ?? {}) } as Record<string, unknown>;
        delete types.EIP712Domain;
        const sig = await new EthWallet(privateKey).signTypedData(
          parsed.domain,
          types as never,
          parsed.message,
        );
        setSignature(sig);
      } else {
        toast.error("No signing key available");
      }
    } catch (e) {
      toast.error(ledgerIndex !== null ? explainLedgerError(e) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function verify() {
    try {
      let signer: string;
      const trimmed = vMessage.trim();
      if (trimmed.startsWith("{") && trimmed.includes("\"types\"")) {
        const parsed = JSON.parse(trimmed);
        const types = { ...(parsed.types ?? {}) } as Record<string, unknown>;
        delete types.EIP712Domain;
        signer = verifyTypedData(parsed.domain, types as never, parsed.message, vSignature.trim());
      } else {
        signer = verifyMessage(vMessage, vSignature.trim());
      }
      const expected = vExpected.trim();
      if (expected) {
        const ok = getAddress(expected) === signer;
        setVResult({ ok, text: ok ? `Valid — signed by ${signer}` : `Mismatch — recovered ${signer}` });
      } else {
        setVResult({ ok: true, text: `Recovered signer: ${signer}` });
      }
    } catch (e) {
      setVResult({ ok: false, text: (e as Error).message });
    }
  }

  return (
    <Card className="mt-4 p-6">
      <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Sign & Verify</div>
      <p className="mt-2 text-sm text-muted-foreground">
        Prove ownership of <span className="break-all font-mono">{from}</span> by signing a message off-chain. No gas, no transaction.
      </p>

      <Tabs defaultValue="message" className="mt-5">
        <TabsList className="grid h-auto w-full grid-cols-3 gap-1 font-mono sm:inline-flex sm:h-9 sm:w-auto sm:grid-cols-none">
          <TabsTrigger value="message">Message</TabsTrigger>
          <TabsTrigger value="typed">Typed data</TabsTrigger>
          <TabsTrigger value="verify">Verify</TabsTrigger>
        </TabsList>

        <TabsContent value="message" className="mt-4 space-y-3">
          <div>
            <Label className="font-mono text-xs">Message</Label>
            <Textarea
              value={message}
              spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
              onChange={(e) => setMessage(e.target.value)}
              rows={5}
              placeholder="I control this address."
              className="mt-1 font-mono text-sm"
            />
          </div>
          <label className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
            <input type="checkbox" checked={trimMessage} onChange={(e) => setTrimMessage(e.target.checked)} />
            Trim leading/trailing whitespace before signing (recommended for AOPP)
          </label>
          <Button onClick={signPersonal} disabled={busy} className="font-mono">
            {busy ? "Signing…" : "Sign message →"}
          </Button>
        </TabsContent>

        <TabsContent value="typed" className="mt-4 space-y-3">
          <div>
            <Label className="font-mono text-xs">EIP-712 JSON (domain, types, message)</Label>
            <Textarea
              value={typed}
              spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
              onChange={(e) => setTyped(e.target.value)}
              rows={8}
              placeholder={'{"domain":{...},"types":{...},"primaryType":"...","message":{...}}'}
              className="mt-1 font-mono text-xs"
            />
          </div>
          <Button onClick={signTyped} disabled={busy} className="font-mono">
            {busy ? "Signing…" : "Sign typed data →"}
          </Button>
          {ledgerIndex !== null && (
            <p className="text-xs text-muted-foreground">
              Ledger may require "Blind signing" enabled in the Ethereum app for typed data.
            </p>
          )}
        </TabsContent>

        <TabsContent value="verify" className="mt-4 space-y-3">
          <div>
            <Label className="font-mono text-xs">Message or EIP-712 JSON</Label>
            <Textarea value={vMessage} onChange={(e) => setVMessage(e.target.value)} rows={4} className="mt-1 font-mono text-sm" />
          </div>
          <div>
            <Label className="font-mono text-xs">Signature</Label>
            <Input value={vSignature} onChange={(e) => setVSignature(e.target.value)} placeholder="0x…" className="mt-1 font-mono text-sm" />
          </div>
          <div>
            <Label className="font-mono text-xs">Expected address (optional)</Label>
            <Input value={vExpected} onChange={(e) => setVExpected(e.target.value)} placeholder="0x…" className="mt-1 font-mono text-sm" />
          </div>
          <Button onClick={verify} variant="outline" className="font-mono">Verify</Button>
          {vResult && (
            <p className={`break-all rounded border p-3 font-mono text-xs ${vResult.ok ? "border-primary/40 bg-primary/5" : "border-destructive/40 bg-destructive/5 text-destructive"}`}>
              {vResult.text}
            </p>
          )}
        </TabsContent>
      </Tabs>

      {signature && (
        <div className="mt-6 rounded border bg-muted/20 p-4">
          <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Signature</div>
          <div className="mt-2 break-all font-mono text-xs">{signature}</div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => copy(signature, "Signature copied")} className="font-mono">
              Copy
            </Button>
            {signature.length === 132 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => copy(signature.slice(2), "Copied without 0x")}
                className="font-mono"
              >
                Copy without 0x
              </Button>
            )}
          </div>
          {signedMessage && <SelfCheck signature={signature} message={signedMessage} from={from} />}
        </div>
      )}
    </Card>
  );
}

function SelfCheck({ signature, message, from }: { signature: string; message: string; from: string }) {
  let recovered = "";
  let error = "";
  try {
    recovered = verifyMessage(message, signature);
  } catch (e) {
    error = (e as Error).message;
  }
  const matches = !!recovered && !!from && getAddress(from) === recovered;
  const bytes = (signature.replace(/^0x/, "").length / 2) | 0;
  const v = signature.replace(/^0x/, "").slice(-2);
  const hasWhitespaceEdges = message !== message.trim();

  return (
    <div className="mt-4 space-y-1 rounded border bg-background/50 p-3 font-mono text-xs">
      <div className="uppercase tracking-widest text-muted-foreground">Self-check</div>
      <div>· length: {bytes} bytes {bytes === 65 ? "(standard)" : "(unexpected — verifiers expect 65)"}</div>
      <div>· v byte: 0x{v} {["1b", "1c"].includes(v.toLowerCase()) ? "(27/28 — standard EIP-191)" : "(non-standard; some verifiers want 1b/1c)"}</div>
      <div>· message bytes: {new TextEncoder().encode(message).length}{hasWhitespaceEdges ? " — contains leading/trailing whitespace" : ""}</div>
      <div className="break-all">· signed message: "{message}"</div>
      {error ? (
        <div className="text-destructive">· recovery failed: {error}</div>
      ) : (
        <div className={matches ? "" : "text-destructive"}>
          · recovers to <span className="break-all">{recovered}</span> {matches ? "— matches this wallet ✓" : `— does NOT match ${from}`}
        </div>
      )}
    </div>
  );
}
