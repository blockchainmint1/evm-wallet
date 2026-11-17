import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Toaster } from "@/components/ui/sonner";
import { VaultQrReader } from "@/components/wallet/vault/vault-qr";
import { encodeVaultSecret, parseVaultPairing } from "@/lib/wallet/vault/pairing";
import { useWalletStore } from "@/lib/wallet/store";

export const Route = createFileRoute("/vault")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://evm.honest.money/vault" }],
    meta: [
      { title: "Pair HME Vault — Honest Money EVM Wallet" },
      { name: "description", content: "Pair an offline HME Vault by QR, watch its Ethereum addresses and sign payments on the Vault phone." },
      { property: "og:title", content: "Pair HME Vault — Honest Money EVM Wallet" },
      { property: "og:url", content: "https://evm.honest.money/vault" },
      { property: "og:description", content: "Watch HME Vault addresses here and sign payments offline on the Vault phone." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: VaultPage,
});

function VaultPage() {
  const navigate = useNavigate();
  const unlock = useWalletStore((s) => s.unlock);
  const [scanning, setScanning] = useState(false);
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState("");

  function pair(text: string) {
    try {
      const p = parseVaultPairing(text);
      unlock({ kind: "vault", value: encodeVaultSecret(p) });
      toast.success("HME Vault paired");
      navigate({ to: "/wallet" });
    } catch (e) {
      setScanning(false);
      setError((e as Error).message);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Toaster />
      <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-16">
        <h1 className="font-mono text-3xl font-bold tracking-tight md:text-5xl">Pair HME Vault</h1>
        <p className="mt-4 text-muted-foreground">
          On the Vault phone open your seed and show the <b>full wallet pairing QR</b> (or "Pair with Nectar.Pay").
          Only the Ethereum account key is kept; every other coin in the code is ignored. Nothing secret leaves the Vault,
          and nothing is saved here — pair again after locking.
        </p>
        <Card className="mt-8 space-y-4 p-6">
          {scanning ? (
            <VaultQrReader onText={pair} hint="Hold the Vault's pairing QR in view. Multi-part codes collect automatically." />
          ) : (
            <Button className="w-full font-mono" onClick={() => { setError(""); setScanning(true); }}>Scan pairing QR</Button>
          )}
          <Textarea spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" placeholder='…or paste the pairing text {"hmvault":1,…}' value={pasted} onChange={(e) => setPasted(e.target.value)} className="font-mono text-xs" />
          <Button variant="outline" className="w-full font-mono" disabled={!pasted.trim()} onClick={() => pair(pasted)}>Pair from pasted text</Button>
          {error && <p className="font-mono text-xs text-destructive">{error}</p>}
        </Card>
        <p className="mt-6 text-xs text-muted-foreground">
          After pairing, check that the fingerprint in the badge at the top of the wallet matches the one shown on your Vault phone. If it doesn't, lock and pair again.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          The Vault shares account m/44'/60'/0' only. Addresses under other accounts (like Ledger Live's account 4) can't be seen from this key.
        </p>
      </main>
    </div>
  );
}
