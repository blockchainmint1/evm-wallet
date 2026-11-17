import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Wallet } from "ethers";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { encryptString } from "@/lib/wallet/crypto";
import { isValidMnemonic } from "@/lib/wallet/hd";
import { normalizePrivateKey, serializeSecret } from "@/lib/wallet/secret";
import { saveEncryptedSeed } from "@/lib/wallet/storage";
import { useWalletStore, type Secret } from "@/lib/wallet/store";
import { passwordError } from "@/lib/wallet/password";
import { PasswordFeedback } from "@/components/wallet/password-feedback";


export const Route = createFileRoute("/onboarding/import")({
  head: () => ({ links: [{ rel: "canonical", href: "https://evm.honest.money/onboarding/import" }], meta: [
    { title: "Import wallet — EVM Wallet" },
    { name: "description", content: "Restore an EVM Wallet using a recovery phrase or private key encrypted on your device." },
    { property: "og:title", content: "Import wallet — EVM Wallet" },
    { property: "og:url", content: "https://evm.honest.money/onboarding/import" },
    { property: "og:description", content: "Restore your self-custody EVM wallet on this device." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ImportPage,
});

type Mode = "mnemonic" | "privkey";

function ImportPage() {
  const navigate = useNavigate();
  const unlock = useWalletStore((s) => s.unlock);
  const [mode, setMode] = useState<Mode>("mnemonic");

  const [phrase, setPhrase] = useState("");
  const [pk, setPk] = useState("");

  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const normalized = phrase.trim().toLowerCase().replace(/\s+/g, " ");
  const wordCount = normalized ? normalized.split(" ").length : 0;
  const mnemonicValid = isValidMnemonic(normalized);

  let pkValid = false;
  let pkAddress = "";
  try {
    if (pk.trim()) {
      const norm = normalizePrivateKey(pk);
      pkAddress = new Wallet(norm).address;
      pkValid = true;
    }
  } catch {
    /* invalid */
  }

  const canSubmit = mode === "mnemonic" ? mnemonicValid : pkValid;

  async function finish() {
    setErr(null);
    if (!canSubmit) return setErr("Invalid input");
    const weakPassword = passwordError(password);
    if (weakPassword) return setErr(weakPassword);
    if (password !== password2) return setErr("Passwords don't match");
    setSaving(true);
    try {
      const secret: Secret =
        mode === "mnemonic"
          ? { kind: "mnemonic", value: normalized }
          : { kind: "privkey", value: normalizePrivateKey(pk) };
      const blob = await encryptString(serializeSecret(secret), password);
      saveEncryptedSeed(blob);
      // Clear sensitive inputs from state.
      setPhrase("");
      setPk("");
      unlock(secret);
      navigate({ to: "/wallet" });
    } catch (e) {
      setErr((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
          <Link to="/" className="flex items-center gap-2 font-mono text-sm tracking-widest">
            <span className="inline-block h-2 w-2 bg-primary" />
            ← EVM WALLET
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        <Card className="p-8">
          <h1 className="font-mono text-2xl font-bold">Import wallet</h1>

          {/* Mode toggle */}
          <div className="mt-4 inline-flex rounded border border-border p-1 font-mono text-xs">
            {(["mnemonic", "privkey"] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`rounded px-4 py-1.5 uppercase tracking-widest transition-colors ${
                  mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m === "mnemonic" ? "Mnemonic" : "Private key"}
              </button>
            ))}
          </div>

          {mode === "mnemonic" ? (
            <div className="mt-6">
              <Label htmlFor="seed" className="font-mono text-xs uppercase tracking-widest">Mnemonic (12 or 24 words)</Label>
              <Textarea
                id="seed"
                spellCheck={false}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                rows={4}
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
                className="mt-2 font-mono"
                placeholder="word1 word2 word3 …"
              />
              <div className="mt-2 flex items-center justify-between font-mono text-xs">
                <span className="text-muted-foreground">{wordCount} words</span>
                <span className={mnemonicValid ? "text-primary" : "text-muted-foreground"}>
                  {mnemonicValid ? "✓ valid BIP39" : wordCount > 0 ? "× invalid" : ""}
                </span>
              </div>
            </div>
          ) : (
            <div className="mt-6">
              <Label htmlFor="pk" className="font-mono text-xs uppercase tracking-widest">Ethereum private key</Label>
              <Input
                id="pk"
                type="password"
                value={pk}
                onChange={(e) => setPk(e.target.value)}
                className="mt-2 font-mono"
                placeholder="0x… (64 hex characters)"
                autoComplete="off"
                spellCheck={false}
              />
              <div className="mt-2 flex items-center justify-between font-mono text-xs">
                <span className="text-muted-foreground">{pkValid ? pkAddress : `${pk.replace(/^0x/i, "").length} / 64 hex`}</span>
                <span className={pkValid ? "text-primary" : "text-muted-foreground"}>
                  {pkValid ? "✓ valid key" : pk.trim() ? "× invalid" : ""}
                </span>
              </div>
              <div className="mt-3 rounded border border-destructive/40 bg-destructive/5 p-3 text-xs text-muted-foreground">
                Pasting a private key into a web page is risky. Anything malicious running in this tab could exfiltrate it. Only import small-balance keys here — use a hardware wallet for anything real.
              </div>
            </div>
          )}

          <div className="mt-6 space-y-4">
            <div>
              <Label htmlFor="pw" className="font-mono text-xs uppercase tracking-widest">Password</Label>
              <Input id="pw" type="password" className="mt-2 font-mono" value={password} onChange={(e) => setPassword(e.target.value)} />
              <PasswordFeedback password={password} />
            </div>
            <div>
              <Label htmlFor="pw2" className="font-mono text-xs uppercase tracking-widest">Confirm password</Label>
              <Input id="pw2" type="password" className="mt-2 font-mono" value={password2} onChange={(e) => setPassword2(e.target.value)} />
            </div>
            {err && <p className="text-sm text-destructive">{err}</p>}
          </div>

          <Button onClick={finish} disabled={saving || !canSubmit} className="mt-8 font-mono">
            {saving ? "Encrypting…" : "Import wallet →"}
          </Button>
        </Card>
      </main>


    </div>
  );
}
