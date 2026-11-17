import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { encryptString } from "@/lib/wallet/crypto";
import { serializeSecret } from "@/lib/wallet/secret";
import { newMnemonic } from "@/lib/wallet/hd";
import { saveEncryptedSeed } from "@/lib/wallet/storage";
import { useWalletStore } from "@/lib/wallet/store";
import { passwordError } from "@/lib/wallet/password";
import { PasswordFeedback } from "@/components/wallet/password-feedback";


export const Route = createFileRoute("/onboarding/create")({
  head: () => ({ links: [{ rel: "canonical", href: "https://evm.honest.money/onboarding/create" }], meta: [
    { title: "Create wallet — EVM Wallet" },
    { name: "description", content: "Create a self-custody EVM wallet with a 12- or 24-word recovery phrase." },
    { property: "og:title", content: "Create wallet — EVM Wallet" },
    { property: "og:url", content: "https://evm.honest.money/onboarding/create" },
    { property: "og:description", content: "Generate and back up your EVM wallet recovery phrase." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: CreatePage,
});

type Step = "warning" | "reveal" | "confirm" | "password";

function CreatePage() {
  const navigate = useNavigate();
  const unlock = useWalletStore((s) => s.unlock);
  const [step, setStep] = useState<Step>("warning");
  const [wordCount, setWordCount] = useState<12 | 24>(12);
  const mnemonic = useMemo(
    () => newMnemonic(wordCount === 24 ? 256 : 128),
    [wordCount],
  );
  const words = mnemonic.split(" ");

  // pick 3 random indices to confirm
  const confirmIdxs = useMemo(() => {
    const all = Array.from({ length: wordCount }, (_, i) => i);
    return all.sort(() => Math.random() - 0.5).slice(0, 3).sort((a, b) => a - b);
  }, [wordCount]);
  const [answers, setAnswers] = useState<Record<number, string>>({});

  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function finish() {
    setErr(null);
    const weakPassword = passwordError(password);
    if (weakPassword) return setErr(weakPassword);
    if (password !== password2) return setErr("Passwords don't match");
    setSaving(true);
    try {
      const secret = { kind: "mnemonic" as const, value: mnemonic };
      const blob = await encryptString(serializeSecret(secret), password);
      saveEncryptedSeed(blob);
      unlock(secret);
      navigate({ to: "/wallet" });
    } catch (e) {
      setErr((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        {step === "warning" && (
          <Card className="p-8">
            <h1 className="font-mono text-2xl font-bold">Before you generate a seed</h1>
            <ul className="mt-6 space-y-3 text-sm text-muted-foreground">
              <li>· The {wordCount} words you're about to see ARE your wallet. Anyone with them controls your funds.</li>
              <li>· Write them down on paper. Never store them in plain text, email, or cloud notes.</li>
              <li>· This page never sends your seed anywhere. It exists only in your browser memory.</li>
              <li>· You'll set a password to encrypt the seed locally. The password protects this device only.</li>
            </ul>

            <div className="mt-8">
              <Label className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                Phrase length
              </Label>
              <div className="mt-2 inline-flex rounded border border-border bg-muted/30 p-1 font-mono text-sm">
                <button
                  type="button"
                  onClick={() => setWordCount(12)}
                  className={`rounded px-4 py-1.5 transition ${
                    wordCount === 12 ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  12 words
                </button>
                <button
                  type="button"
                  onClick={() => setWordCount(24)}
                  className={`rounded px-4 py-1.5 transition ${
                    wordCount === 24 ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  24 words
                </button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {wordCount === 12
                  ? "128-bit entropy. Standard and plenty secure."
                  : "256-bit entropy. Matches Ledger's default; import-compatible with hardware wallets later."}
              </p>
            </div>

            <Button onClick={() => setStep("reveal")} className="mt-8 font-mono">I understand, show my seed →</Button>
          </Card>
        )}

        {step === "reveal" && (
          <Card className="p-8">
            <h1 className="font-mono text-2xl font-bold">Your recovery phrase</h1>
            <p className="mt-2 text-sm text-muted-foreground">Write these {wordCount} words down in order.</p>
            <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {words.map((w, i) => (
                <div key={i} className="flex items-center gap-2 rounded border border-border bg-muted/30 px-3 py-2 font-mono text-sm">
                  <span className="text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                  <span>{w}</span>
                </div>
              ))}
            </div>
            <div className="mt-8 flex gap-3">
              <Button variant="outline" onClick={() => setStep("warning")} className="font-mono">← Back</Button>
              <Button onClick={() => setStep("confirm")} className="font-mono">I've written them down →</Button>
            </div>
          </Card>
        )}

        {step === "confirm" && (
          <Card className="p-8">
            <h1 className="font-mono text-2xl font-bold">Confirm your phrase</h1>
            <p className="mt-2 text-sm text-muted-foreground">Type the requested words to confirm you saved them.</p>
            <div className="mt-6 space-y-4">
              {confirmIdxs.map((idx) => (
                <div key={idx}>
                  <Label className="font-mono text-xs uppercase tracking-widest">Word #{idx + 1}</Label>
                  <Input
                    spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
                    className="mt-2 font-mono"
                    value={answers[idx] ?? ""}
                    onChange={(e) => setAnswers({ ...answers, [idx]: e.target.value.trim().toLowerCase() })}
                  />
                </div>
              ))}
            </div>
            <div className="mt-8 flex gap-3">
              <Button variant="outline" onClick={() => setStep("reveal")} className="font-mono">← Back</Button>
              <Button
                disabled={confirmIdxs.some((i) => answers[i] !== words[i])}
                onClick={() => setStep("password")}
                className="font-mono"
              >
                Verify →
              </Button>
            </div>
          </Card>
        )}

        {step === "password" && (
          <Card className="p-8">
            <h1 className="font-mono text-2xl font-bold">Set a password</h1>
            <p className="mt-2 text-sm text-muted-foreground">Used to encrypt your seed in this browser. We can't reset it.</p>
            <div className="mt-6 space-y-4">
              <div>
                <Label htmlFor="pw" className="font-mono text-xs uppercase tracking-widest">Password</Label>
                <Input id="pw" type="password" className="mt-2 font-mono" value={password} onChange={(e) => setPassword(e.target.value)} />
                <PasswordFeedback password={password} />
              </div>
              <div>
                <Label htmlFor="pw2" className="font-mono text-xs uppercase tracking-widest">Confirm</Label>
                <Input id="pw2" type="password" className="mt-2 font-mono" value={password2} onChange={(e) => setPassword2(e.target.value)} />
              </div>
              {err && <p className="text-sm text-destructive">{err}</p>}
            </div>
            <div className="mt-8 flex gap-3">
              <Button variant="outline" onClick={() => setStep("confirm")} className="font-mono">← Back</Button>
              <Button onClick={finish} disabled={saving} className="font-mono">
                {saving ? "Encrypting…" : "Create wallet →"}
              </Button>
            </div>
          </Card>
        )}
      </main>


    </div>
  );
}
