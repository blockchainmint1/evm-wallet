import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { decryptString, encryptString } from "@/lib/wallet/crypto";
import { deserializeSecret } from "@/lib/wallet/secret";
import { loadEncryptedSeed, saveEncryptedSeed } from "@/lib/wallet/storage";
import { useWalletStore } from "@/lib/wallet/store";

export const Route = createFileRoute("/")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://evm.honest.money/" }],
    meta: [
      { title: "EVM Wallet — Honest Money Ecosystem" },
      { name: "description", content: "Self-custody browser wallet for Ethereum, BSC, Base, and Zero Chill. Reveal your xpub, derive addresses, view balances, send tokens." },
      { property: "og:title", content: "EVM Wallet — Honest Money Ecosystem" },
      { property: "og:url", content: "https://evm.honest.money/" },
      { property: "og:description", content: "Self-custody browser wallet for Ethereum, BSC, Base, and Zero Chill." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Home,
});

function Home() {
  const navigate = useNavigate();
  const unlock = useWalletStore((s) => s.unlock);
  const [hasWallet, setHasWallet] = useState(false);
  const [password, setPassword] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setHasWallet(loadEncryptedSeed() !== null);
  }, []);

  async function doUnlock(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setUnlocking(true);
    try {
      const blob = loadEncryptedSeed();
      if (!blob) throw new Error("No wallet found");
      const plaintext = await decryptString(blob, password);
      const secret = deserializeSecret(plaintext);
      // Persist the stronger wrapper before exposing the unlocked wallet.
      if (blob.v === 1) saveEncryptedSeed(await encryptString(plaintext, password));
      setPassword("");
      unlock(secret);
      navigate({ to: "/wallet" });
    } catch (error) {
      setErr(error instanceof DOMException && error.name === "OperationError"
        ? "Password incorrect, or saved wallet data has been altered."
        : error instanceof Error ? error.message : "Could not unlock this wallet.");
    } finally {
      setUnlocking(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-16">
        <h1 className="font-mono text-4xl font-bold tracking-tight md:text-6xl">
          A self-custody wallet that lives in your browser.
        </h1>
        <p className="mt-6 max-w-2xl text-muted-foreground">
          BIP39 seed, BIP44 derivation (m/44'/60'/0'), reveal your account xpub, derive addresses, send native and ERC-20 tokens on Ethereum, BSC, Base, and Zero Chill. Encrypted with your password. Keys never leave this device.
        </p>

        <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {hasWallet ? (
            <Card className="border-primary p-6 md:col-span-2 lg:col-span-4">
              <form onSubmit={doUnlock} className="flex flex-col gap-4 md:flex-row md:items-end">
                <div className="flex-1">
                  <Label htmlFor="pw" className="font-mono text-xs uppercase tracking-widest">Unlock existing wallet</Label>
                  <Input
                    id="pw"
                    type="password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-2 font-mono"
                    autoFocus
                  />
                  {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
                </div>
                <Button type="submit" disabled={unlocking || !password} className="font-mono">
                  {unlocking ? "Decrypting…" : "Unlock →"}
                </Button>
              </form>
            </Card>
          ) : null}

          <Link to="/onboarding/create">
            <Card className="h-full cursor-pointer p-6 transition-colors hover:border-primary">
              <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">01</div>
              <h2 className="mt-3 text-xl font-semibold">Create new wallet</h2>
              <p className="mt-2 text-sm text-muted-foreground">Generate a fresh 12-word seed in your browser. You'll back it up.</p>
            </Card>
          </Link>

          <Link to="/onboarding/import">
            <Card className="h-full cursor-pointer p-6 transition-colors hover:border-primary">
              <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">02</div>
              <h2 className="mt-3 text-xl font-semibold">Import seed or key</h2>
              <p className="mt-2 text-sm text-muted-foreground">Restore from a BIP39 mnemonic or a raw Ethereum private key.</p>
            </Card>
          </Link>

          <Link to="/ledger">
            <Card className="h-full cursor-pointer border-primary/40 p-6 transition-colors hover:border-primary">
              <div className="font-mono text-xs uppercase tracking-widest text-primary">03</div>
              <h2 className="mt-3 text-xl font-semibold">Connect Ledger</h2>
              <p className="mt-2 text-sm text-muted-foreground">Read xpub and sign on-device via WebHID. Your seed never leaves the hardware.</p>
            </Card>
          </Link>

          <Link to="/vault">
            <Card className="h-full cursor-pointer p-6 transition-colors hover:border-primary">
              <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">04</div>
              <h2 className="mt-3 text-xl font-semibold">Pair HME Vault</h2>
              <p className="mt-2 text-sm text-muted-foreground">Scan your offline Vault's pairing QR, then sign payments on the Vault phone by QR.</p>
            </Card>
          </Link>
        </div>

        <div className="mt-16 rounded border border-destructive/40 bg-destructive/5 p-5 text-sm">
          <div className="font-mono text-xs uppercase tracking-widest text-destructive">Warning</div>
          <p className="mt-2 text-muted-foreground">
            This is an experimental self-custody wallet. If you lose your password or clear browser storage without your seed backed up, your funds are unrecoverable. Don't use it for large amounts.
          </p>
        </div>
      </main>


    </div>
  );
}
