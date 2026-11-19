import { signingKeyForAddress, type SigningKeySource } from "@/lib/wallet/signing-key";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Wallet as EthWallet } from "ethers";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { QrCode, Check, ExternalLink, Search } from "lucide-react";

import { toast } from "sonner";
import { showTxSuccess } from "@/components/wallet/tx-success-dialog";
import { Toaster } from "@/components/ui/sonner";

import { CHAIN_LIST, CHAINS, type ChainId, type TokenInfo } from "@/lib/wallet/chains";
import { stableUsdEstimate } from "@/lib/wallet/scan";
import { exactBatchApproval } from "@/lib/wallet/approval";
import { useCustomTokens } from "@/lib/wallet/custom-tokens";
import { deriveAddresses, xpubFromMnemonic } from "@/lib/wallet/hd";
import {
  connectLedger,
  deriveAddressesFromXpub,
  findLedgerAddress,
  getLedgerAccountIndexFromXpub,
  getLedgerAccountXpubAtIndex,
  ledgerSendNative,
  ledgerSendRaw,
  ledgerSendToken,
  type LedgerAddressMatch,
} from "@/lib/wallet/ledger";
import {
  estimateNativeSweep,
  estimateTokenSweepCost,
  fetchTokenMeta,
  formatUnits,
  getNativeBalance,
  getNativeSweepCost,
  getTokenBalance,
  sendNative,
  sendToken,
} from "@/lib/wallet/rpc";
import {
  approveDisperseWithKey,
  disperseEtherWithKey,
  disperseTokenWithKey,
  encodeApprove,
  encodeDisperseEther,
  encodeDisperseToken,
  ethToWei,
  getAllowance,
  getDisperseAddress,
} from "@/lib/wallet/disperse";
import { formatEther, isAddress, parseUnits } from "ethers";


import { useWalletStore, type Secret } from "@/lib/wallet/store";
import { QrScanButton } from "@/components/qr-scan-button";
import { SwapPanel } from "@/components/wallet/swap-panel";
import { BridgePanel } from "@/components/wallet/bridge-panel";
import { SignPanel } from "@/components/wallet/sign-panel";
import { VaultSignDialog } from "@/components/wallet/vault/vault-sign-dialog";
import { decodeVaultSecret, vaultAddresses, type VaultEvmPairing } from "@/lib/wallet/vault/pairing";
import { isVaultRequestCancelled, vaultSend } from "@/lib/wallet/vault/send";
import { supportsVaultBulk, vaultBulkTopUp, VaultBulkFundingShortfall } from "@/lib/wallet/vault/bulk";
import { supportsVaultSweepBatch, vaultBatchSweep, SWEEP_MAX_ITEMS } from "@/lib/wallet/vault/batch-sweep";
import { buildSweepPlan, recoveryGasCost, sweepFundingShortfall, vaultFundingRequirement } from "@/lib/wallet/recovery-plan";
import { sweepSummary } from "@/lib/wallet/sweep-summary";


export const Route = createFileRoute("/wallet")({
  head: () => ({ links: [{ rel: "canonical", href: "https://evm.honest.money/wallet" }], meta: [
    { title: "Wallet — Honest Money EVM Wallet" },
    { name: "description", content: "Manage EVM balances, send tokens, and sign with your selected Ledger account." },
    { property: "og:title", content: "Wallet — Honest Money EVM Wallet" },
    { property: "og:url", content: "https://evm.honest.money/wallet" },
    { property: "og:description", content: "Manage EVM balances, send tokens, and sign with your selected Ledger account." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: WalletPage,
});

function shorten(addr: string) {
  return addr.slice(0, 6) + "…" + addr.slice(-4);
}

function copy(text: string, label = "Copied") {
  navigator.clipboard.writeText(text);
  toast.success(label);
}

function WalletPage() {
  const navigate = useNavigate();
  const secret = useWalletStore(s => s.secret);
  useEffect(() => {
    if (!secret) navigate({ to: "/" });
  }, [secret, navigate]);
  return secret ? <UnlockedWalletPage /> : null;
}

function UnlockedWalletPage() {
  const navigate = useNavigate();
  const { secret, selectedChain, selectedIndex, setChain, setIndex, lock } = useWalletStore();
  const [addressCount, setAddressCount] = useState(5);
  const [finderOpen, setFinderOpen] = useState(false);

  useEffect(() => {
    if (!secret) navigate({ to: "/" });
  }, [secret, navigate]);

  if (!secret) return null;

  const isHd = secret.kind === "mnemonic" || secret.kind === "ledger" || secret.kind === "vault";
  const isLedger = secret.kind === "ledger";
  const vaultPairing = useMemo(() => (secret.kind === "vault" ? decodeVaultSecret(secret.value) : null), [secret]);
  const isVault = vaultPairing !== null;
  const ledgerAccountIndex = isLedger ? getLedgerAccountIndexFromXpub(secret.value) : 0;
  const chain = CHAINS[selectedChain];

  const addresses = useMemo(() => {
    if (secret.kind === "mnemonic") {
      return deriveAddresses(secret.value, addressCount, 0);
    }
    if (secret.kind === "ledger") {
      return deriveAddressesFromXpub(secret.value, addressCount, 0, ledgerAccountIndex);
    }
    if (vaultPairing) return vaultAddresses(vaultPairing.xpub, addressCount, 0);
    const addr = new EthWallet(secret.value).address;
    return [{ index: 0, address: addr, path: "imported" }];
  }, [secret, addressCount]);

  const effectiveIndex = isHd ? selectedIndex : 0;
  const currentAddress = addresses[effectiveIndex]?.address ?? addresses[0].address;

  const getSigningKey = signingKeyForAddress(currentAddress, effectiveIndex);

  const xpub = useMemo(() => {
    if (secret.kind === "mnemonic") return xpubFromMnemonic(secret.value);
    if (secret.kind === "ledger") return secret.value;
    if (vaultPairing) return vaultPairing.xpub;
    return null;
  }, [secret]);

  function doLock() {
    lock();
    navigate({ to: "/" });
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Toaster />
      <div className="border-b border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2 font-mono text-xs uppercase tracking-widest text-muted-foreground">
            <span>Wallet</span>
            {isLedger && <span className="rounded border border-primary px-2 py-0.5 text-[10px] uppercase tracking-widest text-primary">Ledger</span>}
            {vaultPairing && <span className="rounded border border-primary px-2 py-0.5 text-[10px] uppercase tracking-widest text-primary">HME Vault · {vaultPairing.fp}</span>}
            {secret.kind === "privkey" && <span className="rounded border border-border px-2 py-0.5 text-[10px] uppercase tracking-widest text-muted-foreground">Imported key</span>}
          </div>
          <div className="flex items-center gap-2">
            <Select value={selectedChain} onValueChange={(v) => setChain(v as ChainId)}>
              <SelectTrigger className="w-full font-mono sm:w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHAIN_LIST.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" onClick={doLock} className="font-mono">Lock</Button>
          </div>
        </div>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <h1 className="sr-only">Wallet dashboard</h1>
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          {/* Address list sidebar */}
          <Card className="h-fit p-4">
            <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              {isHd ? "Addresses" : "Address"}
            </div>
            <div className="mt-3 space-y-1">
              {addresses.map((a) => (
                <button
                  key={a.index}
                  onClick={() => isHd && setIndex(a.index)}
                  className={`w-full rounded px-3 py-2 text-left font-mono text-xs transition-colors ${
                    a.index === effectiveIndex ? "bg-primary text-primary-foreground" : "hover:bg-muted"
                  }`}
                >
                  <div>{isHd ? `#${a.index} · ` : ""}{shorten(a.address)}</div>
                </button>
              ))}
            </div>
            {isHd && (
              <Button variant="outline" size="sm" onClick={() => setAddressCount((c) => c + 5)} className="mt-3 w-full font-mono text-xs">
                Show 5 more
              </Button>
            )}
            {isLedger && (
              <Button variant="outline" size="sm" onClick={() => setFinderOpen(true)} className="mt-2 w-full font-mono text-xs">
                <Search className="mr-1 h-3 w-3" /> Find Ledger address
              </Button>
            )}
            {isLedger && ledgerAccountIndex !== 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  try {
                    const { eth } = await connectLedger();
                    const xpub = await getLedgerAccountXpubAtIndex(eth, 0);
                    useWalletStore.getState().unlock({ kind: "ledger", value: xpub });
                    setIndex(0);
                    toast.success("Reset to Ledger account 0");
                  } catch (e) {
                    toast.error(String(e));
                  }
                }}
                className="mt-2 w-full font-mono text-xs"
              >
                Reset to account 0
              </Button>
            )}
          </Card>

          {/* Main panel */}
          <div className="space-y-6">
            <Card className="p-6">
              <div className="flex items-center justify-between">
                <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                  {chain.name}{isHd ? ` · Address #${effectiveIndex}` : " · Imported address"}
                </div>
                <span className="font-mono text-xs text-muted-foreground">
                  {isHd ? `m/44'/60'/${ledgerAccountIndex}'/0/${effectiveIndex}` : "raw key"}
                </span>
              </div>
              <div className="mt-3 break-all font-mono text-lg">{currentAddress}</div>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => copy(currentAddress, "Address copied")} className="font-mono">Copy</Button>
                <a
                  href={`${chain.explorer}/address/${currentAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-accent"
                >
                  View on explorer ↗
                </a>
              </div>
            </Card>

            <Tabs defaultValue="balances">
              <TabsList className="grid h-auto w-full grid-cols-3 gap-1 font-mono sm:inline-flex sm:h-9 sm:w-auto sm:grid-cols-none">
                <TabsTrigger value="balances">Balances</TabsTrigger>
                <TabsTrigger value="receive">Receive</TabsTrigger>
                <TabsTrigger value="send">Send</TabsTrigger>
                <TabsTrigger value="swap" disabled={isVault} title={isVault ? "HME Vault signs plain sends only" : undefined}>Swap</TabsTrigger>
                <TabsTrigger value="bridge" disabled={isVault} title={isVault ? "HME Vault signs plain sends only" : undefined}>Bridge</TabsTrigger>

                <TabsTrigger
                  value="multisend"
                  disabled={selectedChain !== "ethereum" || isVault}
                  title={isVault ? "HME Vault signs plain sends only" : selectedChain !== "ethereum" ? "Multi-Send is Ethereum-only" : undefined}
                >
                  Multi-Send
                </TabsTrigger>
                <TabsTrigger value="sign" disabled={isVault} title={isVault ? "HME Vault doesn't sign messages" : undefined}>Sign</TabsTrigger>
                {isHd && <TabsTrigger value="scan">Scan & Sweep</TabsTrigger>}
                <TabsTrigger value="xpub">xpub</TabsTrigger>
              </TabsList>


              <TabsContent value="balances">
                <BalancesPanel chainId={selectedChain} address={currentAddress} />
              </TabsContent>
              <TabsContent value="receive">
                <ReceivePanel address={currentAddress} chainName={chain.name} />
              </TabsContent>
              <TabsContent value="send">
                <SendPanel
                  chainId={selectedChain}
                  vault={vaultPairing ? { pairing: vaultPairing, index: effectiveIndex } : null}
                  getSigningKey={getSigningKey}
                  from={currentAddress}
                  ledgerIndex={isLedger ? effectiveIndex : null}
                  ledgerAccountIndex={ledgerAccountIndex}
                />
              </TabsContent>
              <TabsContent value="swap">
                <SwapPanel
                  chainId={selectedChain}
                  getSigningKey={getSigningKey}
                  from={currentAddress}
                  ledgerIndex={isLedger ? effectiveIndex : null}
                  ledgerAccountIndex={ledgerAccountIndex}
                />
              </TabsContent>
              <TabsContent value="bridge">
                <BridgePanel
                  chainId={selectedChain}
                  getSigningKey={getSigningKey}
                  from={currentAddress}
                  ledgerIndex={isLedger ? effectiveIndex : null}
                  ledgerAccountIndex={ledgerAccountIndex}
                />
              </TabsContent>

              <TabsContent value="multisend">
                <MultiSendPanel
                  chainId={selectedChain}
                  getSigningKey={getSigningKey}
                  from={currentAddress}
                  ledgerIndex={isLedger ? effectiveIndex : null}
                  ledgerAccountIndex={ledgerAccountIndex}
                />
              </TabsContent>
              <TabsContent value="sign">
                <SignPanel
                  getSigningKey={getSigningKey}
                  from={currentAddress}
                  ledgerIndex={isLedger ? effectiveIndex : null}
                  ledgerAccountIndex={ledgerAccountIndex}
                />
              </TabsContent>
              {isHd && (
                <TabsContent value="scan">
                  <ScanPanel
                    chainId={selectedChain}
                    secret={secret}
                    defaultDestination={addresses[0].address}
                  />
                </TabsContent>
              )}
              <TabsContent value="xpub">
                {xpub ? (
                  <XpubPanel xpub={xpub} />
                ) : (
                  <Card className="mt-4 p-6">
                    <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">xpub unavailable</div>
                    <p className="mt-3 text-sm text-muted-foreground">
                      A BIP32 extended public key only exists for HD wallets (mnemonic or hardware). This wallet was imported from a single private key, so there's no parent chain code to extend.
                    </p>
                  </Card>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </main>

      {isVault && <VaultSignDialog />}
      {isLedger && (
        <LedgerAddressFinder
          open={finderOpen}
          onOpenChange={setFinderOpen}
          onFound={(match) => {
            setFinderOpen(false);
            // If the address lives in a different Ledger Live account, swap
            // the stored xpub to that account so the wallet derives correctly.
            if (secret?.kind === "ledger" && secret.value !== match.xpub) {
              useWalletStore.getState().unlock({ kind: "ledger", value: match.xpub });
            }
            setIndex(match.addressIndex);
            toast.success(`Loaded Ledger address at ${match.path}`);
          }}
        />
      )}
    </div>
  );
}

function BalancesPanel({ chainId, address }: { chainId: ChainId; address: string }) {
  const chain = CHAINS[chainId];
  const { custom, tokens: tokenList, add, remove } = useCustomTokens(chainId);
  const [native, setNative] = useState<string>("…");
  const [tokens, setTokens] = useState<{ token: TokenInfo; balance: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [customAddr, setCustomAddr] = useState("");
  const [adding, setAdding] = useState(false);

  const customSet = useMemo(
    () => new Set(custom.map((t) => t.address.toLowerCase())),
    [custom],
  );

  async function refresh() {
    setLoading(true);
    try {
      const list = tokenList;
      const [n, ...bs] = await Promise.all([
        getNativeBalance(chainId, address),
        ...list.map((t) => getTokenBalance(chainId, t, address).catch(() => ({ formatted: "—", raw: 0n }))),
      ]);
      setNative(n.formatted);
      setTokens(list.map((t, i) => ({ token: t, balance: bs[i].formatted })));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainId, address, custom]);

  async function addCustom() {
    if (!/^0x[a-fA-F0-9]{40}$/.test(customAddr.trim())) {
      toast.error("Invalid contract address");
      return;
    }
    const existing = tokenList.find(
      (t) => t.address.toLowerCase() === customAddr.trim().toLowerCase(),
    );
    if (existing) {
      toast.info(`${existing.symbol} is already in your ${chain.name} token list`);
      setCustomAddr("");
      return;
    }
    setAdding(true);
    try {
      const meta = await fetchTokenMeta(chainId, customAddr.trim());
      add(meta);
      setCustomAddr("");
      toast.success(`Added ${meta.symbol} on ${chain.name}`);
    } catch (e) {
      toast.error("Couldn't read token: " + (e as Error).message);
    } finally {
      setAdding(false);
    }
  }

  return (
    <Card className="mt-4 p-6">
      <div className="flex items-center justify-between">
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Balances</div>
        <Button size="sm" variant="outline" onClick={refresh} disabled={loading} className="font-mono">
          {loading ? "…" : "Refresh"}
        </Button>
      </div>
      <div className="mt-4 space-y-2">
        <div className="flex items-center justify-between rounded border border-border bg-muted/30 px-4 py-3">
          <div>
            <div className="font-mono text-sm">{chain.symbol}</div>
            <div className="font-mono text-xs text-muted-foreground">Native</div>
          </div>
          <div className="font-mono text-lg">{native}</div>
        </div>
        {tokens.map(({ token, balance }) => {
          const isCustom = customSet.has(token.address.toLowerCase());
          return (
            <div key={token.address} className="flex items-center justify-between gap-3 rounded border border-border px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-mono text-sm">
                  {token.symbol}
                  {isCustom && (
                    <span className="rounded border border-border px-1 py-0.5 font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
                      custom
                    </span>
                  )}
                </div>
                <div className="truncate font-mono text-xs text-muted-foreground">
                  {isCustom ? token.address : token.name}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="font-mono text-lg">{balance}</div>
                {isCustom && (
                  <button
                    type="button"
                    onClick={() => remove(token.address)}
                    className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground hover:text-destructive"
                  >
                    remove
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-6">
        <Label className="font-mono text-xs uppercase tracking-widest">Add custom token</Label>
        <div className="mt-2 flex gap-2">
          <Input className="font-mono" placeholder="0xContractAddress…" value={customAddr} onChange={(e) => setCustomAddr(e.target.value)} />
          <Button onClick={addCustom} disabled={adding} className="font-mono">{adding ? "…" : "Add"}</Button>
        </div>
        <p className="mt-2 font-mono text-[10px] text-muted-foreground">
          Saved on this device for {chain.name}, and available in Send, Multi-Send and Scan &amp; Sweep.
        </p>
      </div>
    </Card>
  );
}


function ReceivePanel({ address, chainName }: { address: string; chainName: string }) {
  const [dataUrl, setDataUrl] = useState("");
  useEffect(() => {
    QRCode.toDataURL(address, { margin: 1, width: 240 }).then(setDataUrl);
  }, [address]);
  return (
    <Card className="mt-4 p-6">
      <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Receive on {chainName}</div>
      <div className="mt-4 flex flex-col items-center gap-4">
        {dataUrl && <img src={dataUrl} alt="address QR" className="rounded border border-border" />}
        <div className="break-all text-center font-mono text-sm">{address}</div>
        <Button onClick={() => copy(address, "Address copied")} className="font-mono">Copy address</Button>
      </div>
    </Card>
  );
}

function SendPanel({
  chainId,
  vault,
  getSigningKey,
  from,
  ledgerIndex,
  ledgerAccountIndex,
}: {
  chainId: ChainId;
  vault: { pairing: VaultEvmPairing; index: number } | null;
  getSigningKey: SigningKeySource;
  from: string;
  ledgerIndex: number | null;
  ledgerAccountIndex: number;
}) {
  const chain = CHAINS[chainId];
  const { tokens: tokenList } = useCustomTokens(chainId);
  const [assetIdx, setAssetIdx] = useState("native");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>("");
  const isLedger = ledgerIndex !== null;
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [loadingBalances, setLoadingBalances] = useState(false);
  const [maxBusy, setMaxBusy] = useState(false);

  async function refreshBalances() {
    setLoadingBalances(true);
    try {
      const [n, ...tb] = await Promise.all([
        getNativeBalance(chainId, from).catch(() => ({ raw: 0n, formatted: "0" })),
        ...tokenList.map((t) =>
          getTokenBalance(chainId, t, from).catch(() => ({ raw: 0n, formatted: "0" })),
        ),
      ]);
      const next: Record<string, string> = { native: n.formatted };
      tokenList.forEach((t, i) => { next[String(i)] = tb[i].formatted; });
      setBalances(next);
    } finally {
      setLoadingBalances(false);
    }
  }

  useEffect(() => {
    setBalances({});
    void refreshBalances();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainId, from, tokenList.length]);

  async function setMax() {
    setMaxBusy(true);
    try {
      if (assetIdx === "native") {
        const est = await estimateNativeSweep(chainId, from);
        if (est.sendable <= 0n) {
          toast.error(`Balance too low to cover gas (need ~${est.formattedCost} ${chain.symbol})`);
          return;
        }
        setAmount(est.formattedSendable);
      } else {
        const bal = balances[assetIdx];
        if (!bal || Number(bal) <= 0) {
          toast.error("No balance");
          return;
        }
        setAmount(bal);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMaxBusy(false);
    }
  }


  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!/^0x[a-fA-F0-9]{40}$/.test(to.trim())) return toast.error("Invalid recipient");
    if (!amount || Number(amount) <= 0) return toast.error("Enter an amount");
    if (!confirm(`Send ${amount} ${assetIdx === "native" ? chain.symbol : tokenList[Number(assetIdx)].symbol} from ${from} to ${to} on ${chain.name}?`)) return;
    setBusy(true);
    setStatus("");
    try {
      let tx;
      if (vault) {
        setStatus("Waiting for HME Vault signature…");
        tx = assetIdx === "native"
          ? await vaultSend({ pairing: vault.pairing, index: vault.index, from, chainId, to: to.trim(), native: amount })
          : await vaultSend({ pairing: vault.pairing, index: vault.index, from, chainId, to: to.trim(), token: { info: tokenList[Number(assetIdx)], amount } });
      } else if (ledgerIndex !== null) {
        setStatus("Connecting to Ledger…");
        const { eth } = await connectLedger();
        setStatus("Awaiting confirmation on device…");
        tx = assetIdx === "native"
          ? await ledgerSendNative({ eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId, to: to.trim(), amount })
          : await ledgerSendToken({ eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId, token: tokenList[Number(assetIdx)], to: to.trim(), amount });
      } else {
        const privateKey = getSigningKey();
        tx = assetIdx === "native"
          ? await sendNative({ chainId, privateKey, to: to.trim(), amount })
          : await sendToken({ chainId, privateKey, token: tokenList[Number(assetIdx)], to: to.trim(), amount });
      }
      toast.success("Broadcast: " + tx.hash.slice(0, 12) + "…");
      showTxSuccess({ hash: tx.hash, chainId });
      setTo("");
      setAmount("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  return (
    <Card className="mt-4 p-6">
      <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Send on {chain.name}</div>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div>
          <div className="flex items-center justify-between">
            <Label className="font-mono text-xs uppercase tracking-widest">Asset</Label>
            <button
              type="button"
              onClick={refreshBalances}
              disabled={loadingBalances}
              className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              {loadingBalances ? "Loading…" : "↻ Refresh"}
            </button>
          </div>
          <Select value={assetIdx} onValueChange={setAssetIdx}>
            <SelectTrigger className="mt-2 font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="native">
                <span className="flex w-full items-center justify-between gap-4">
                  <span>{chain.symbol} (native)</span>
                  <span className="font-mono text-xs text-muted-foreground">{balances.native ?? "…"}</span>
                </span>
              </SelectItem>
              {tokenList.map((t, i) => (
                <SelectItem key={t.address} value={String(i)}>
                  <span className="flex w-full items-center justify-between gap-4">
                    <span>{t.symbol} — {t.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{balances[String(i)] ?? "…"}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="font-mono text-xs uppercase tracking-widest">To</Label>
          <div className="mt-2 flex gap-2">
            <Input className="font-mono" placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} />
            <QrScanButton
              selectedChainId={chain.chainId}
              onResult={(addr, amt) => {
                setTo(addr);
                if (amt && assetIdx === "native") setAmount(amt);
              }}
            />
          </div>
        </div>
        <div>
          <div className="flex items-center justify-between">
            <Label className="font-mono text-xs uppercase tracking-widest">Amount</Label>
            <span className="font-mono text-[10px] text-muted-foreground">
              Balance: {balances[assetIdx] ?? "…"} {assetIdx === "native" ? chain.symbol : tokenList[Number(assetIdx)]?.symbol}
            </span>
          </div>
          <div className="mt-2 flex gap-2">
            <Input className="font-mono" type="text" inputMode="decimal" placeholder="0.0" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <Button type="button" variant="outline" onClick={setMax} disabled={maxBusy} className="font-mono whitespace-nowrap">
              {maxBusy ? "…" : "Send All"}
            </Button>
          </div>
          {assetIdx === "native" && (
            <p className="mt-1 font-mono text-[10px] text-muted-foreground">"Send All" leaves room for gas (~21k × fee).</p>
          )}
        </div>

        <Button type="submit" disabled={busy} className="font-mono">
          {busy ? (vault ? "Sign on HME Vault…" : isLedger ? "Sign on Ledger…" : "Signing & broadcasting…") : "Review & Send →"}
        </Button>
        {busy && status && <p className="font-mono text-xs text-muted-foreground">{status}</p>}
        {isLedger && !busy && (
          <p className="font-mono text-xs text-muted-foreground">
            Will prompt your Ledger to confirm. Enable "Blind signing" in the Ethereum app for tokens / EIP-1559.
          </p>
        )}
      </form>
    </Card>
  );
}

// ---------- Multi-Send (Disperse) ----------

type ParsedRow = { line: number; address?: string; amount?: string; error?: string };

function parseRecipients(text: string, equalAmount: string): {
  rows: ParsedRow[];
  valid: { address: string; amount: string }[];
  errors: number;
} {
  const rows: ParsedRow[] = [];
  const valid: { address: string; amount: string }[] = [];
  let errors = 0;
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) return;
    const parts = line.split(/[\s,]+/).filter(Boolean);
    const addr = parts[0];
    const amt = parts[1] ?? equalAmount.trim();
    const row: ParsedRow = { line: i + 1, address: addr, amount: amt };
    if (!isAddress(addr)) {
      row.error = "Invalid address";
      errors++;
    } else if (!amt || !/^\d*\.?\d+$/.test(amt) || Number(amt) <= 0) {
      row.error = "Invalid amount";
      errors++;
    } else {
      valid.push({ address: addr, amount: amt });
    }
    rows.push(row);
  });
  return { rows, valid, errors };
}

function MultiSendPanel({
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
  const { tokens: tokenList } = useCustomTokens(chainId);
  const disperseAddr = getDisperseAddress(chainId);
  const isLedger = ledgerIndex !== null;
  const multiSendAllowed = chainId === "ethereum";

  const [assetIdx, setAssetIdx] = useState<string>("native");
  const [customAddr, setCustomAddr] = useState("");
  const [customTok, setCustomTok] = useState<TokenInfo | null>(null);
  const [recipientsText, setRecipientsText] = useState("");
  const [equalAmount, setEqualAmount] = useState("");
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [allowance, setAllowance] = useState<bigint | null>(null);
  const [allowanceLoading, setAllowanceLoading] = useState(false);
  const [busy, setBusy] = useState<null | "approve" | "send">(null);
  const [status, setStatus] = useState("");
  const [lastTx, setLastTx] = useState<{
    hash: string;
    recipientCount: number;
    total: string;
    symbol: string;
  } | null>(null);

  const isNative = assetIdx === "native";
  const selectedToken: TokenInfo | null = useMemo(() => {
    if (isNative) return null;
    if (assetIdx === "custom") return customTok;
    return tokenList[Number(assetIdx)] ?? null;
  }, [assetIdx, customTok, tokenList, isNative]);

  const decimals = isNative ? 18 : selectedToken?.decimals ?? 18;
  const symbol = isNative ? chain.symbol : selectedToken?.symbol ?? "?";

  const parsed = useMemo(
    () => parseRecipients(recipientsText, equalAmount),
    [recipientsText, equalAmount],
  );

  const totalWei: bigint = useMemo(() => {
    try {
      return parsed.valid.reduce((a, r) => a + parseUnits(r.amount, decimals), 0n);
    } catch {
      return 0n;
    }
  }, [parsed.valid, decimals]);

  async function refreshBalances() {
    try {
      const [n, ...tb] = await Promise.all([
        getNativeBalance(chainId, from).catch(() => ({ raw: 0n, formatted: "0" })),
        ...tokenList.map((t) =>
          getTokenBalance(chainId, t, from).catch(() => ({ raw: 0n, formatted: "0" })),
        ),
      ]);
      const next: Record<string, string> = { native: n.formatted };
      tokenList.forEach((t, i) => { next[String(i)] = tb[i].formatted; });
      if (customTok) {
        try {
          const b = await getTokenBalance(chainId, customTok, from);
          next.custom = b.formatted;
        } catch { next.custom = "—"; }
      }
      setBalances(next);
    } catch { /* noop */ }
  }

  async function refreshAllowance() {
    if (isNative || !selectedToken || !disperseAddr) { setAllowance(null); return; }
    setAllowanceLoading(true);
    try {
      const a = await getAllowance(chainId, selectedToken.address, from, disperseAddr);
      setAllowance(a);
    } catch { setAllowance(null); }
    finally { setAllowanceLoading(false); }
  }

  useEffect(() => {
    setBalances({});
    setAllowance(null);
    void refreshBalances();
    void refreshAllowance();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainId, from, assetIdx, customTok?.address, tokenList.length]);

  async function resolveCustom() {
    if (!/^0x[a-fA-F0-9]{40}$/.test(customAddr.trim())) {
      toast.error("Invalid contract address");
      return;
    }
    try {
      const meta = await fetchTokenMeta(chainId, customAddr.trim());
      setCustomTok(meta);
      toast.success(`Loaded ${meta.symbol}`);
    } catch (e) {
      toast.error("Couldn't read token: " + (e as Error).message);
    }
  }

  const needsApproval =
    !isNative && allowance !== null && allowance < totalWei && totalWei > 0n;

  async function doApprove() {
    if (!disperseAddr || !selectedToken) return;
    if (!multiSendAllowed || totalWei <= 0n) { toast.error("Nothing to approve"); return; }
    const amount = exactBatchApproval(totalWei);
    if (!confirm(
      `Approve Disperse to spend ${formatUnits(amount, decimals)} ${symbol} on ${chain.name}?`,
    )) return;
    setBusy("approve");
    setStatus("");
    try {
      let tx;
      if (ledgerIndex !== null) {
        setStatus("Awaiting Ledger approval…");
        const { eth } = await connectLedger();
        const { data, value } = encodeApprove(disperseAddr, amount);
        tx = await ledgerSendRaw({
          eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId,
          to: selectedToken.address, value, data,
        });
      } else {
        const privateKey = getSigningKey();
        setStatus("Signing & broadcasting…");
        tx = await approveDisperseWithKey({
          chainId, privateKey,
          tokenAddress: selectedToken.address, amount,
        });
      }
      toast.success("Approve broadcast: " + tx.hash.slice(0, 12) + "…");
      showTxSuccess({ hash: tx.hash, chainId });
      // Poll allowance to flip Send button on.
      setStatus("Waiting for allowance to update…");
      for (let i = 0; i < 15; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        await refreshAllowance();
        const fresh = await getAllowance(chainId, selectedToken.address, from, disperseAddr).catch(() => null);
        if (fresh !== null && fresh >= totalWei) { setAllowance(fresh); break; }
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      setStatus("");
    }
  }

  async function doSend() {
    if (!disperseAddr) return;
    if (parsed.errors > 0) { toast.error("Fix invalid rows first"); return; }
    if (parsed.valid.length === 0) { toast.error("No recipients"); return; }
    const recipients = parsed.valid.map((r) => r.address);
    const values = parsed.valid.map((r) => parseUnits(r.amount, decimals));
    const total = values.reduce((a, b) => a + b, 0n);

    const totalH = formatUnits(total, decimals);
    if (!confirm(
      `Send ${totalH} ${symbol} to ${recipients.length} address${recipients.length === 1 ? "" : "es"} via Disperse on ${chain.name}?`,
    )) return;

    setBusy("send");
    setStatus("");
    try {
      let tx;
      if (isNative) {
        if (ledgerIndex !== null) {
          setStatus("Awaiting Ledger (Blind Signing required for Disperse)…");
          const { eth } = await connectLedger();
          const { data, value } = encodeDisperseEther(recipients, values);
          tx = await ledgerSendRaw({
            eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId,
            to: disperseAddr, value, data,
          });
        } else {
          const privateKey = getSigningKey();
          setStatus("Signing & broadcasting…");
          tx = await disperseEtherWithKey({ chainId, privateKey, recipients, values });
        }
      } else {
        if (!selectedToken) throw new Error("No token selected");
        if (ledgerIndex !== null) {
          setStatus("Awaiting Ledger (Blind Signing required for Disperse)…");
          const { eth } = await connectLedger();
          const { data, value } = encodeDisperseToken(selectedToken.address, recipients, values);
          tx = await ledgerSendRaw({
            eth, index: ledgerIndex, accountIndex: ledgerAccountIndex, from, chainId,
            to: disperseAddr, value, data,
          });
        } else {
          const privateKey = getSigningKey();
          setStatus("Signing & broadcasting…");
          tx = await disperseTokenWithKey({
            chainId, privateKey,
            tokenAddress: selectedToken.address,
            recipients, values,
          });
        }
      }
      toast.success("Broadcast: " + tx.hash.slice(0, 12) + "…");
      showTxSuccess({ hash: tx.hash, chainId });
      void refreshBalances();
      setLastTx({
        hash: tx.hash,
        recipientCount: recipients.length,
        total: totalH,
        symbol,
      });
      // Clear form so it doesn't look like the send didn't happen
      setRecipientsText("");
      setEqualAmount("");
      setCustomAddr("");
      setCustomTok(null);
      setAssetIdx("native");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      setStatus("");
    }
  }

  function resetForm() {
    setLastTx(null);
    setRecipientsText("");
    setEqualAmount("");
    setCustomAddr("");
    setCustomTok(null);
    setAssetIdx("native");
    setAllowance(null);
  }

  if (!disperseAddr) {
    return (
      <Card className="mt-4 p-6">
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Multi-Send on {chain.name}</div>
        <p className="mt-4 rounded border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          The Disperse contract is not deployed on {chain.name}. Multi-Send is unavailable on this chain.
        </p>
      </Card>
    );
  }

  const balanceForSelected = isNative
    ? balances.native
    : assetIdx === "custom"
      ? balances.custom
      : balances[assetIdx];

  if (!multiSendAllowed) {
    return (
      <Card className="mt-4 p-6">
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
          Multi-Send unavailable
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Multi-Send is only supported on Ethereum. Switch the network selector to Ethereum to
          batch-send to many recipients. {chain.name} is not enabled for this feature.
        </p>
      </Card>
    );
  }

  return (
    <Card className="mt-4 p-6">
      {lastTx && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 font-mono text-sm text-emerald-600">
            <Check className="h-5 w-5" />
            <span className="font-semibold">Multi-Send successful</span>
          </div>
          <div className="rounded border border-border bg-muted/30 p-4 font-mono text-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Tx hash</span>
              <a
                href={`${chain.explorer}/tx/${lastTx.hash}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-foreground hover:underline"
              >
                {shorten(lastTx.hash)} <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Recipients</span>
              <span>{lastTx.recipientCount}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Total sent</span>
              <span>{lastTx.total} {lastTx.symbol}</span>
            </div>
          </div>
          <Button onClick={resetForm} className="font-mono">Send another →</Button>
        </div>
      )}

      {!lastTx && (
        <>
          <div className="flex items-center justify-between">
        <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
          Multi-Send on {chain.name}
        </div>
        <button
          type="button"
          onClick={() => { void refreshBalances(); void refreshAllowance(); }}
          className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground hover:text-foreground"
        >
          ↻ Refresh
        </button>
      </div>
      <p className="mt-1 font-mono text-[10px] text-muted-foreground">
        Send one asset to many recipients in a single tx via the Disperse contract. Signs from this address.
      </p>

      <div className="mt-5 space-y-4">
        {/* Asset */}
        <div>
          <Label className="font-mono text-xs uppercase tracking-widest">Asset</Label>
          <Select value={assetIdx} onValueChange={setAssetIdx}>
            <SelectTrigger className="mt-2 font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="native">
                <span className="flex w-full items-center justify-between gap-4">
                  <span>{chain.symbol} (native)</span>
                  <span className="font-mono text-xs text-muted-foreground">{balances.native ?? "…"}</span>
                </span>
              </SelectItem>
              {tokenList.map((t, i) => (
                <SelectItem key={t.address} value={String(i)}>
                  <span className="flex w-full items-center justify-between gap-4">
                    <span>{t.symbol} — {t.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{balances[String(i)] ?? "…"}</span>
                  </span>
                </SelectItem>
              ))}
              <SelectItem value="custom">Custom token…</SelectItem>
            </SelectContent>
          </Select>
          {assetIdx === "custom" && (
            <div className="mt-2 flex gap-2">
              <Input
                className="font-mono"
                placeholder="0xContractAddress…"
                value={customAddr}
                onChange={(e) => setCustomAddr(e.target.value)}
              />
              <Button type="button" onClick={resolveCustom} variant="outline" className="font-mono">
                Resolve
              </Button>
            </div>
          )}
          {assetIdx === "custom" && customTok && (
            <div className="mt-2 font-mono text-[10px] text-muted-foreground">
              ✓ {customTok.symbol} · {customTok.name} · {customTok.decimals} decimals
            </div>
          )}
        </div>

        {/* Recipients textarea */}
        <div>
          <div className="flex items-center justify-between">
            <Label className="font-mono text-xs uppercase tracking-widest">Recipients</Label>
            <span className="font-mono text-[10px] text-muted-foreground">
              one per line · "address" or "address,amount"
            </span>
          </div>
          <Textarea
            className="mt-2 min-h-[140px] font-mono text-xs"
            placeholder={`0xabc...,12.5\n0xdef...,7\n0x123...   # uses Equal amount below`}
            value={recipientsText}
            onChange={(e) => setRecipientsText(e.target.value)}
          />
        </div>

        {/* Equal amount */}
        <div>
          <Label className="font-mono text-xs uppercase tracking-widest">Equal amount (optional)</Label>
          <Input
            className="mt-2 font-mono"
            type="text"
            inputMode="decimal"
            placeholder={`Applied to rows with no amount (${symbol})`}
            value={equalAmount}
            onChange={(e) => setEqualAmount(e.target.value)}
          />
        </div>

        {/* Summary */}
        <div className="rounded border border-border bg-muted/30 p-3 font-mono text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {parsed.valid.length} valid recipient{parsed.valid.length === 1 ? "" : "s"}
              {parsed.errors > 0 && <span className="text-destructive"> · {parsed.errors} error{parsed.errors === 1 ? "" : "s"}</span>}
            </span>
            <span>
              Total: <span className="text-foreground">{formatUnits(totalWei, decimals)} {symbol}</span>
            </span>
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            Balance: {balanceForSelected ?? "…"} {symbol}
            {!isNative && allowance !== null && (
              <> · Allowance: {formatUnits(allowance, decimals)} {symbol}</>
            )}
          </div>
          {parsed.errors > 0 && (
            <ul className="mt-2 max-h-24 space-y-0.5 overflow-y-auto text-[10px] text-destructive">
              {parsed.rows.filter((r) => r.error).slice(0, 10).map((r, i) => (
                <li key={i}>line {r.line}: {r.error} — {r.address ?? ""}</li>
              ))}
            </ul>
          )}
        </div>

        {/* Approval / Send */}

        <div className="flex flex-wrap gap-2">
          {needsApproval && (
            <Button
              type="button"
              onClick={doApprove}
              disabled={busy !== null || allowanceLoading || totalWei === 0n}
              className="font-mono"
            >
              {busy === "approve" ? "Approving…" : `Approve ${symbol}`}
            </Button>
          )}
          <Button
            type="button"
            onClick={doSend}
            disabled={
              busy !== null ||
              parsed.valid.length === 0 ||
              parsed.errors > 0 ||
              (!isNative && (allowance === null || allowance < totalWei))
            }
            className="font-mono"
          >
            {busy === "send" ? "Sending…" : "Review & Send →"}
          </Button>
        </div>

        {busy && status && <p className="font-mono text-xs text-muted-foreground">{status}</p>}
        {isLedger && (
          <p className="font-mono text-[10px] text-muted-foreground">
            Ledger doesn't clear-sign Disperse — enable Blind Signing in the Ethereum app for the send tx. Approve clear-signs normally.
          </p>
        )}
      </div>
        </>
      )}
    </Card>
  );
}


function XpubPanel({ xpub }: { xpub: string }) {
  const [dataUrl, setDataUrl] = useState("");
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (shown) QRCode.toDataURL(xpub, { margin: 1, width: 240 }).then(setDataUrl);
  }, [shown, xpub]);
  return (
    <Card className="mt-4 p-6">
      <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Account extended public key</div>
      <div className="mt-2 font-mono text-xs text-muted-foreground">Derivation path: m/44'/60'/0'</div>
      <p className="mt-3 text-sm text-muted-foreground">
        Your <code className="font-mono">xpub</code> lets anyone derive your receiving addresses, but cannot spend funds. Share it carefully — it links all addresses under this account together.
      </p>
      {!shown ? (
        <Button onClick={() => setShown(true)} className="mt-4 font-mono">Reveal xpub</Button>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="break-all rounded border border-border bg-muted/30 p-4 font-mono text-xs">{xpub}</div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => copy(xpub, "xpub copied")} className="font-mono">Copy</Button>
            <Button size="sm" variant="outline" onClick={() => setShown(false)} className="font-mono">Hide</Button>
          </div>
          {dataUrl && <img src={dataUrl} alt="xpub QR" className="rounded border border-border" />}
        </div>
      )}
    </Card>
  );
}

type ScanRow = {
  index: number;
  address: string;
  native: { raw: bigint; formatted: string };
  tokens: { token: TokenInfo; raw: bigint; formatted: string }[];
};

function ScanPanel({
  chainId,
  secret,
  defaultDestination,
}: {
  chainId: ChainId;
  secret: Secret;
  defaultDestination: string;
}) {
  const chain = CHAINS[chainId];
  const { tokens: tokenList } = useCustomTokens(chainId);
  const isLedger = secret.kind === "ledger";
  const [scanCount, setScanCount] = useState(20);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [rows, setRows] = useState<ScanRow[]>([]);
  const [destination, setDestination] = useState(defaultDestination);
  const [sweepingKey, setSweepingKey] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [hideNative, setHideNative] = useState(true);
  const [minUsd, setMinUsd] = useState("1");

  const addresses = useMemo(() => {
    if (secret.kind === "mnemonic") return deriveAddresses(secret.value, scanCount, 0);
    if (secret.kind === "ledger") return deriveAddressesFromXpub(secret.value, scanCount, 0, getLedgerAccountIndexFromXpub(secret.value));
    if (secret.kind === "vault") return vaultAddresses(decodeVaultSecret(secret.value).xpub, scanCount, 0);
    return [];
  }, [secret, scanCount]);

  async function scan() {
    setScanning(true);
    setRows([]);
    setProgress(0);
    try {
      const found: ScanRow[] = [];
      // Scan with small concurrency to avoid hammering RPCs
      const concurrency = 4;
      let i = 0;
      async function worker() {
        while (i < addresses.length) {
          const a = addresses[i++];
          try {
            const [n, ...tb] = await Promise.all([
              getNativeBalance(chainId, a.address),
              ...tokenList.map((t) =>
                getTokenBalance(chainId, t, a.address).catch(() => ({ raw: 0n, formatted: "0" })),
              ),
            ]);
            const tokens = tokenList
              .map((t, k) => ({ token: t, raw: tb[k].raw, formatted: tb[k].formatted }))
              .filter((x) => x.raw > 0n);
            if (n.raw > 0n || tokens.length > 0) {
              found.push({ index: a.index, address: a.address, native: n, tokens });
              setRows([...found].sort((x, y) => x.index - y.index));
            }
          } catch {
            /* skip */
          }
          setProgress((p) => p + 1);
        }
      }
      await Promise.all(Array.from({ length: concurrency }, worker));
      if (found.length === 0) toast.info("No balances found in scanned range");
      else toast.success(`Found ${found.length} address${found.length === 1 ? "" : "es"} with balance`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setScanning(false);
    }
  }

  async function executeSweep(row: ScanRow, asset: "native" | TokenInfo, operation?: string): Promise<{ hash: string } | null> {
    let amount: string;
    if (asset === "native") {
      setStatus("Estimating gas…");
      const est = await estimateNativeSweep(chainId, row.address);
      if (est.sendable <= 0n) {
        throw new Error(`Balance too low to cover gas (need ~${est.formattedCost} ${chain.symbol})`);
      }
      amount = est.formattedSendable;
    } else {
      const found = row.tokens.find((t) => t.token.address === asset.address);
      if (!found) throw new Error("Token balance missing");
      amount = found.formatted;
    }

    if (secret.kind === "vault") {
      setStatus("Waiting for HME Vault signature…");
      const pairing = decodeVaultSecret(secret.value);
      return asset === "native"
        ? await vaultSend({ pairing, index: row.index, from: row.address, chainId, to: destination.trim(), native: amount, summary: operation, nativeMax: true })
        : await vaultSend({ pairing, index: row.index, from: row.address, chainId, to: destination.trim(), token: { info: asset, amount }, summary: operation });
    }
    if (secret.kind === "ledger") {
      setStatus("Awaiting Ledger confirmation…");
      const { eth } = await connectLedger();
      return asset === "native"
        ? await ledgerSendNative({ eth, index: row.index, accountIndex: getLedgerAccountIndexFromXpub(secret.value), from: row.address, chainId, to: destination.trim(), amount })
        : await ledgerSendToken({ eth, index: row.index, accountIndex: getLedgerAccountIndexFromXpub(secret.value), from: row.address, chainId, token: asset, to: destination.trim(), amount });
    } else if (secret.kind === "mnemonic") {
      const pk = signingKeyForAddress(row.address, row.index)();
      setStatus("Signing & broadcasting…");
      return asset === "native"
        ? await sendNative({ chainId, privateKey: pk, to: destination.trim(), amount })
        : await sendToken({ chainId, privateKey: pk, token: asset, to: destination.trim(), amount });
    } else {
      throw new Error("Imported single-key wallets cannot sweep multiple addresses");
    }
  }

  async function sweep(row: ScanRow, asset: "native" | TokenInfo) {
    if (!/^0x[a-fA-F0-9]{40}$/.test(destination.trim())) {
      toast.error("Set a valid destination address first");
      return;
    }
    if (destination.trim().toLowerCase() === row.address.toLowerCase()) {
      toast.error("Destination is the same as source");
      return;
    }
    const key = `${row.index}-${asset === "native" ? "native" : asset.address}`;
    setSweepingKey(key);
    setStatus("");
    try {
      // Confirmation prompts
      if (asset === "native") {
        const est = await estimateNativeSweep(chainId, row.address);
        if (est.sendable <= 0n) throw new Error(`Balance too low to cover gas (need ~${est.formattedCost} ${chain.symbol})`);
        if (!confirm(`Sweep ${est.formattedSendable} ${chain.symbol} (after ~${est.formattedCost} gas) from #${row.index} ${row.address} → ${destination}?`)) {
          setSweepingKey(null);
          return;
        }
      } else {
        const found = row.tokens.find((t) => t.token.address === asset.address);
        if (!found) throw new Error("Token balance missing");
        if (!confirm(`Sweep ${found.formatted} ${asset.symbol} from #${row.index} ${row.address} → ${destination}? (gas paid in ${chain.symbol})`)) {
          setSweepingKey(null);
          return;
        }
      }
      const tx = await executeSweep(row, asset);
      if (!tx) return;
      toast.success("Broadcast: " + tx.hash.slice(0, 12) + "…");
      showTxSuccess({ hash: tx.hash, chainId });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSweepingKey(null);
      setStatus("");
    }
  }

  function meetsMinUsd(token: TokenInfo, formatted: string): boolean {
    const threshold = Number(minUsd);
    if (!Number.isFinite(threshold) || threshold <= 0) return true;
    const value = stableUsdEstimate(chainId, token, formatted);
    if (value === null) return true; // unknown price: don't block
    return value >= threshold;
  }

  async function sweepAll() {
    if (!/^0x[a-fA-F0-9]{40}$/.test(destination.trim())) {
      toast.error("Set a valid destination address first");
      return;
    }
    const dest = destination.trim().toLowerCase();
    // Tokens first, native last, so sweeping native cannot remove token gas.
    // Address #0 remains the funding source even when another destination is used.
    const visible = rows.filter((r) => r.tokens.length > 0 || !hideNative);
    const jobs = buildSweepPlan(visible, { destination: dest, hideNative, includeToken: (token, row) => {
      const found = row.tokens.find((t) => t.token.address === token.address);
      return found ? meetsMinUsd(token, found.formatted) : false;
    } });
    const skipped = visible.reduce((acc, row) => {
      if (row.index === 0) return acc;
      if (row.address.toLowerCase() === dest) return acc;
      return acc + row.tokens.filter((t) => !meetsMinUsd(t.token, t.formatted)).length;
    }, 0);
    if (jobs.length === 0) {
      toast.info("Nothing to sweep");
      return;
    }
    const vaultPairing = secret.kind === "vault" ? decodeVaultSecret(secret.value) : null;
    const batchReady = vaultPairing !== null && supportsVaultSweepBatch(vaultPairing, chainId);
    const approvals = Math.ceil(jobs.length / SWEEP_MAX_ITEMS);
    const ledgerNote = isLedger ? `\n\nYou will be prompted on your Ledger for each transaction.` : vaultPairing ? (batchReady ? `\n\nHME Vault signs up to ${SWEEP_MAX_ITEMS} payments in one approval: ${approvals} approval${approvals === 1 ? "" : "s"} in total.` : `\n\nEach balance needs its own HME Vault QR signature (scan out, approve, scan back).`) : "";
    const skipNote = skipped > 0 ? `\n\n${skipped} token balance${skipped === 1 ? "" : "s"} below $${minUsd} will be skipped.` : "";
    if (!confirm(`Sweep ${jobs.length} balance${jobs.length === 1 ? "" : "s"} ≥ $${minUsd} → ${destination}?${ledgerNote}${skipNote}\n\nFailures will be skipped and reported at the end.`)) {
      return;
    }
    if (vaultPairing && batchReady) {
      const batchJobs = jobs.map(({ row, asset }) => asset === "native"
        ? { index: row.index, address: row.address, kind: "native" as const }
        : { index: row.index, address: row.address, kind: "token" as const, token: asset, raw: row.tokens.find((t) => t.token.address === asset.address)?.raw ?? 0n });
      setStatus("");
      try {
        const outcomes = await vaultBatchSweep({ pairing: vaultPairing, chainId, destination: destination.trim(), jobs: batchJobs, status: setStatus });
        let ok = 0;
        let failed = 0;
        let stopped = 0;
        outcomes.forEach((outcome, i) => {
          const { row, asset } = jobs[i];
          const symbol = asset === "native" ? chain.symbol : asset.symbol;
          if (outcome.hash) { ok++; toast.success(`#${row.index} ${symbol}: ${outcome.hash.slice(0, 12)}…`); }
          else if (outcome.cancelled) stopped++;
          else { failed++; toast.error(`#${row.index} ${symbol}: ${outcome.error ?? "not sent"}`); }
        });
        setStatus(sweepSummary(ok, jobs.length, failed, stopped));
        if (failed === 0 && stopped === 0) toast.success(`Swept ${ok}/${jobs.length} balances`);
        else if (failed === 0) toast.info(`Sweep stopped: ${ok} of ${jobs.length} sent, the rest were never signed.`);
        else toast.warning(`Swept ${ok}/${jobs.length} — ${failed} failed`);
      } catch (e) {
        toast.error((e as Error).message);
        setStatus("");
      }
      return;
    }
    let ok = 0;
    let failed = 0;
    let stopped = 0;
    for (let i = 0; i < jobs.length; i++) {
      const { row, asset } = jobs[i];
      const key = `${row.index}-${asset === "native" ? "native" : asset.address}`;
      setSweepingKey(key);
      setStatus(`Sweep ${i + 1} of ${jobs.length} · ${asset === "native" ? chain.symbol : asset.symbol} from #${row.index}`);
      try {
        const tx = await executeSweep(row, asset, `Sweep ${i + 1} of ${jobs.length}`);
        if (tx) {
          ok++;
          toast.success(`#${row.index} ${asset === "native" ? chain.symbol : asset.symbol}: ${tx.hash.slice(0, 12)}…`);
        }
      } catch (e) {
        if (isVaultRequestCancelled(e)) {
          // The QR was withdrawn before signing: nothing can be on-chain from it,
          // and the rest of the sweep shouldn't keep asking for signatures.
          stopped += jobs.length - i;
          break;
        }
        failed++;
        toast.error(`#${row.index} ${asset === "native" ? chain.symbol : asset.symbol}: ${(e as Error).message}`);
      }
    }
    setSweepingKey(null);
    setStatus(sweepSummary(ok, jobs.length, failed, stopped));
    if (failed === 0 && stopped === 0) toast.success(`Swept ${ok}/${jobs.length} balances`);
    else if (failed === 0) toast.info(`Sweep stopped: ${ok} of ${jobs.length} sent, the rest were never signed.`);
    else toast.warning(`Swept ${ok}/${jobs.length} — ${failed} failed`);
  }


  return (
    <Card className="mt-4 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Scan addresses on {chain.name}</div>
          <p className="mt-1 text-xs text-muted-foreground">Checks derived addresses 0…{scanCount - 1} for native & known token balances.</p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={1}
            max={200}
            value={scanCount}
            onChange={(e) => setScanCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
            className="w-20 font-mono"
          />
          <Button onClick={scan} disabled={scanning} className="flex-1 font-mono sm:flex-none">
            {scanning ? `Scanning ${progress}/${addresses.length}…` : "Scan"}
          </Button>
        </div>
      </div>

      <div className="mt-6">
        <Label className="font-mono text-xs uppercase tracking-widest">Sweep destination</Label>
        <div className="mt-2 flex gap-2">
          <Input className="font-mono" placeholder="0x… destination address" value={destination} onChange={(e) => setDestination(e.target.value)} />
          <Button variant="outline" onClick={() => setDestination(defaultDestination)} className="font-mono whitespace-nowrap">Use #0</Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {secret.kind === "vault"
            ? "Each sweep is one HME Vault signature: show the QR to the Vault, approve, scan the signed QR back. Sweep native last — token sweeps need native gas at the source."
            : isLedger
            ? "Each sweep will prompt your Ledger device. Sweep native last — token sweeps need native gas at the source."
            : "Sweep native last — token sweeps need native gas at the source address."}
        </p>
        <label className="mt-2 flex items-center gap-2 font-mono text-xs text-muted-foreground">
          <input type="checkbox" checked={hideNative} onChange={(e) => setHideNative(e.target.checked)} />
          Hide {chain.symbol} balances (we don't sweep them)
        </label>
      </div>

      {secret.kind === "vault" && (
        <div className="mt-5 rounded border border-primary/30 bg-primary/5 p-4">
          <div className="font-mono text-xs uppercase tracking-widest text-primary">Your Vault recovery order</div>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
            <li>Scan the address range.</li>
            <li>Use <b className="text-foreground">Smart top-up</b> below to fund token addresses that lack gas. {supportsVaultBulk(decodeVaultSecret(secret.value), chainId) ? "Approve one bulk payment for up to 50 addresses." : "Sign one payment per address."}</li>
            <li>After those payments confirm, press <b className="text-foreground">Scan</b> again, then use <b className="text-foreground">Sweep All</b>.</li>
          </ol>
          <p className="mt-2 text-xs text-muted-foreground">Tokens are swept before native coins. Turn off “Hide {chain.symbol} balances” to include native coins. Address #0 stays untouched as the funding source.</p>
        </div>
      )}

      <FundGasPanel
        chainId={chainId}
        secret={secret}
        sourceAddress={defaultDestination}
        rows={rows}
        scanCount={scanCount}
        addresses={addresses}
        destination={destination}
      />


      {rows.length > 0 && (
        <div className="mt-6 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              {rows.filter((r) => r.tokens.length > 0 || !hideNative).length} address{rows.filter((r) => r.tokens.length > 0 || !hideNative).length === 1 ? "" : "es"} with balance
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground whitespace-nowrap">Min $</Label>
                <Input
                  type="number"
                  min={0}
                  step={0.1}
                  value={minUsd}
                  onChange={(e) => setMinUsd(e.target.value)}
                  className="w-20 font-mono"
                  title="Known stablecoin balances below this USD amount will be skipped by Sweep All"
                />
              </div>
              <Button
                size="sm"
                onClick={sweepAll}
                disabled={sweepingKey !== null}
                className="font-mono"
              >
                {sweepingKey !== null ? (status || "Sweeping…") : "Sweep All"}
              </Button>
            </div>
          </div>

          {rows.filter((r) => r.tokens.length > 0 || !hideNative).map((row) => (
            <div key={row.index} className="rounded border border-border p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="break-all font-mono text-xs text-muted-foreground">#{row.index} · {row.address}</div>
                <Button size="sm" variant="ghost" onClick={() => copy(row.address, "Address copied")} className="shrink-0 font-mono text-xs">Copy</Button>
              </div>
              <div className="mt-3 space-y-2">
                {row.native.raw > 0n && !hideNative && (
                  <div className="flex items-center justify-between gap-2 rounded bg-muted/30 px-3 py-2">
                    <div>
                      <div className="font-mono text-sm">{row.native.formatted} {chain.symbol}</div>
                      <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Native</div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => sweep(row, "native")}
                      disabled={sweepingKey !== null}
                      className="font-mono"
                    >
                      {sweepingKey === `${row.index}-native` ? "…" : "Sweep"}
                    </Button>
                  </div>
                )}
                {row.tokens.map((t) => (
                  <div key={t.token.address} className="flex items-center justify-between gap-2 rounded border border-border px-3 py-2">
                    <div>
                      <div className="font-mono text-sm">{t.formatted} {t.token.symbol}</div>
                      <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">{t.token.name}</div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => sweep(row, t.token)}
                      disabled={sweepingKey !== null}
                      className="font-mono"
                    >
                      {sweepingKey === `${row.index}-${t.token.address}` ? "…" : "Sweep"}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {status && <p role="status" aria-live="polite" className="mt-3 rounded border border-border bg-muted/30 p-3 font-mono text-xs text-muted-foreground">{status}</p>}
    </Card>
  );
}
// silence unused import warning when ledger isn't used
void formatUnits;

function FundGasPanel({
  chainId,
  secret,
  sourceAddress,
  rows,
  scanCount,
  addresses,
  destination,
}: {
  chainId: ChainId;
  secret: Secret;
  sourceAddress: string;
  rows: ScanRow[];
  scanCount: number;
  addresses: { index: number; address: string }[];
  destination: string;
}) {
  const chain = CHAINS[chainId];
  const disperseAddr = getDisperseAddress(chainId);
  const isLedger = secret.kind === "ledger";
  const isVault = secret.kind === "vault";
  const bulkVault = isVault && supportsVaultBulk(decodeVaultSecret(secret.value), chainId);
  // Vault top-ups are plain native transfers, so they do not need Disperse.
  const canFund = isVault || Boolean(disperseAddr);
  const [equalAmount, setEqualAmount] = useState("");
  const [smartAmount, setSmartAmount] = useState("0.001");
  const [skipZero, setSkipZero] = useState(true);
  const [busy, setBusy] = useState<null | "smart" | "equal">(null);

  const [status, setStatus] = useState("");
  const [sweepCost, setSweepCost] = useState<bigint | null>(null);
  const [sourceBalance, setSourceBalance] = useState<bigint | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrReason, setQrReason] = useState<string | null>(null);
  const [tokenSweepCosts, setTokenSweepCosts] = useState<Record<number, bigint[]>>({});
  const [gasEstimatesPending, setGasEstimatesPending] = useState(false);
  const [gasEstimateFailures, setGasEstimateFailures] = useState(0);

  async function refreshSourceBalance() {
    try {
      const { raw } = await getNativeBalance(chainId, sourceAddress);
      setSourceBalance(raw);
      return raw;
    } catch {
      return null;
    }
  }

  useEffect(() => {
    let cancelled = false;
    getNativeSweepCost(chainId)
      .then((c) => { if (!cancelled) setSweepCost(c); })
      .catch(() => {});
    refreshSourceBalance();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainId, sourceAddress]);

  // Estimate the actual token transfers. A plain 21,000-gas payment is not a
  // sufficient benchmark for an ERC-20 sweep, especially on a busy network.
  const estimateDestination = /^0x[a-fA-F0-9]{40}$/.test(destination.trim()) ? destination.trim() : sourceAddress;
  useEffect(() => {
    let cancelled = false;
    const tokenRows = rows.filter((row) => row.tokens.length > 0 && row.index !== 0);
    setTokenSweepCosts({});
    setGasEstimateFailures(0);
    setGasEstimatesPending(tokenRows.length > 0);
    void Promise.all(tokenRows.map(async (row) => {
      try {
        const costs = await Promise.all(row.tokens.map((t) => estimateTokenSweepCost(chainId, t.token, row.address, estimateDestination, t.raw)));
        return { index: row.index, costs };
      } catch {
        return null;
      }
    })).then((estimates) => {
      if (cancelled) return;
      const next: Record<number, bigint[]> = {};
      let failures = 0;
      for (const estimate of estimates) {
        if (estimate) next[estimate.index] = estimate.costs;
        else failures++;
      }
      setTokenSweepCosts(next);
      setGasEstimateFailures(failures);
      setGasEstimatesPending(false);
    });
    return () => { cancelled = true; };
  }, [chainId, rows, estimateDestination]);

  // Include every token at the address and the final native sweep. The estimates
  // include 20% gas headroom; suggest another 20% for fee movement.
  const suggested = sweepCost ? formatEther((rows.reduce((max, row) => {
    const required = recoveryGasCost(tokenSweepCosts[row.index] ?? [], sweepCost);
    return required > max ? required : max;
  }, sweepCost) * 120n) / 100n) : "";

  // Smart top-up: token holders whose current native balance cannot cover the real sweep estimate.
  const smartTargets = useMemo(() => {
    if (!sweepCost) return [];
    let flat: bigint;
    try { flat = smartAmount && Number(smartAmount) > 0 ? ethToWei(smartAmount) : 0n; }
    catch { flat = 0n; }
    return rows
      .map((r) => ({ row: r, requiredCost: recoveryGasCost(tokenSweepCosts[r.index] ?? [], sweepCost) }))
      .filter(({ row, requiredCost }) => row.tokens.length > 0 && row.index !== 0 && row.native.raw < requiredCost)
      .map(({ row, requiredCost }) => ({ index: row.index, address: row.address, topUp: flat, currentNative: row.native.raw, requiredCost }));
  }, [rows, sweepCost, smartAmount, tokenSweepCosts]);


  const smartTotal = smartTargets.reduce((a, t) => a + t.topUp, 0n);

  async function doFund(recipients: string[], values: bigint[], label: string) {
    if (!canFund) return;
    if (recipients.length === 0) {
      toast.error("No recipients to fund");
      return;
    }
    if (bulkVault && recipients.length > 50) {
      toast.error("Vault bulk top-ups allow up to 50 addresses. Reduce the derived range or fund smaller groups.");
      return;
    }
    const total = values.reduce((a, b) => a + b, 0n);

    // Include every Vault payment's own gas, not just the amounts being sent.
    const perFundingFee = isVault && !bulkVault ? sweepCost : null;
    if (isVault && !bulkVault && perFundingFee === null) {
      toast.error("The network fee isn't available yet. Try funding again in a moment.");
      return;
    }
    const required = perFundingFee === null ? total : vaultFundingRequirement(total, perFundingFee, recipients.length);
    const bal = await refreshSourceBalance();
    if (bal !== null && bal < required) {
      const short = formatEther(required - bal);
      setQrReason(`#0 needs about ${short} more ${chain.symbol}, including the funding payments' network fees. Scan to top it up.`);
      setQrOpen(true);
      toast.error(`Insufficient balance on #0 — need about ${short} more ${chain.symbol}`);
      return;
    }

    const method = bulkVault ? "via Disperse with one HME Vault approval" : isVault ? `as ${recipients.length} separate HME Vault payment${recipients.length === 1 ? "" : "s"}` : "via Disperse";
    if (!confirm(
      `Send ${formatEther(total)} ${chain.symbol} total to ${recipients.length} address${recipients.length === 1 ? "" : "es"} ${method} on ${chain.name}? (${label})${bulkVault ? "\n\nThe exact maximum network fee and every recipient will appear in the signing request. Up to 50 addresses per approval." : isVault ? `\n\nAbout ${formatEther(required - total)} ${chain.symbol} is also needed for network fees. You will sign each top-up separately.` : ""}`,
    )) return;


    setBusy(label === "Smart top-up" ? "smart" : "equal");
    setStatus("");
    let completed = 0;
    try {
      let tx;
      if (secret.kind === "vault") {
        const pairing = decodeVaultSecret(secret.value);
        if (bulkVault) {
          setStatus(`Bulk gas top-up for ${recipients.length} addresses · waiting for one HME Vault approval`);
          tx = await vaultBulkTopUp({ pairing, chainId, from: sourceAddress, recipients, values });
          completed = recipients.length;
        } else {
        for (let k = 0; k < recipients.length; k++) {
          setStatus(`Gas top-up ${k + 1} of ${recipients.length} · waiting for HME Vault`);
          tx = await vaultSend({ pairing, index: 0, from: sourceAddress, chainId, to: recipients[k], native: formatEther(values[k]), summary: `Gas top-up ${k + 1} of ${recipients.length}` });
          completed++;
          toast.success(`Top-up ${k + 1}/${recipients.length}: ${tx.hash.slice(0, 12)}…`);
        }
        }
        if (!tx) return;
      } else if (secret.kind === "ledger") {
        if (!disperseAddr) throw new Error(`Disperse is not available on ${chain.name}.`);
        setStatus("Awaiting Ledger confirmation (Blind Signing required for Disperse)…");
        const { eth } = await connectLedger();
        const { data, value } = encodeDisperseEther(recipients, values);
        tx = await ledgerSendRaw({ eth, index: 0, accountIndex: getLedgerAccountIndexFromXpub(secret.value), from: deriveAddressesFromXpub(secret.value, 1)[0].address, chainId, to: disperseAddr, value, data });
      } else if (secret.kind === "mnemonic") {
        const pk = signingKeyForAddress(sourceAddress, 0)();
        setStatus("Signing & broadcasting…");
        tx = await disperseEtherWithKey({ chainId, privateKey: pk, recipients, values });
      } else {
        throw new Error("Imported single-key wallets cannot use bulk funding");
      }
      toast.success("Broadcast: " + tx.hash.slice(0, 12) + "…");
      showTxSuccess({ hash: tx.hash, chainId });
      refreshSourceBalance();
      setStatus(isVault ? `Finished: ${completed} of ${recipients.length} gas top-ups broadcast. Wait for confirmation, then scan again before sweeping.` : "Funding transaction broadcast.");

    } catch (e) {
      if (e instanceof VaultBulkFundingShortfall) {
        setQrReason(`#0 needs ${formatEther(e.shortfall)} more ${chain.symbol}, including the bulk payment's maximum network fee. Scan to top it up.`);
        setQrOpen(true);
      }
      setStatus(isVault && completed > 0 ? `Stopped after ${completed} of ${recipients.length} top-ups were broadcast. Do not repeat those payments; check the last error and explorer, then scan again.` : "Funding stopped. No further payments were started. Check the last error and explorer before retrying.");
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function fundSmart() {
    if (gasEstimatesPending) { toast.info("Still estimating token gas"); return; }
    if (gasEstimateFailures > 0) { toast.error("Some token gas costs couldn't be estimated. Use Fund all equally or sweep those addresses individually."); return; }
    const short = smartTargets.find((t) => sweepFundingShortfall(t.currentNative, t.topUp, t.requiredCost) > 0n);
    if (short) {
      const missing = sweepFundingShortfall(short.currentNative, short.topUp, short.requiredCost);
      toast.error(`#${short.index} would still be about ${formatEther(missing)} ${chain.symbol} short. Use the suggested amount or enter more.`);
      return;
    }
    const recipients = smartTargets.map((t) => t.address);
    const values = smartTargets.map((t) => t.topUp);
    void doFund(recipients, values, "Smart top-up");
  }

  function fundEqual() {
    if (!equalAmount || Number(equalAmount) <= 0) {
      toast.error("Enter a per-address amount");
      return;
    }
    let value: bigint;
    try { value = ethToWei(equalAmount); }
    catch { toast.error("Invalid amount"); return; }
    const recipients = addresses
      .filter((a) => !(skipZero && a.index === 0))
      .map((a) => a.address);
    const values = recipients.map(() => value);
    void doFund(recipients, values, "Fund all equally");
  }

  return (
    <Card className="mt-6 border-dashed p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Fund gas · from #0</div>
          <p className="mt-1 text-xs text-muted-foreground">
            {bulkVault ? "Bulk top-up · one Vault approval · up to 50 addresses." : isVault ? "One plain payment per address, each signed on your Vault." : "One on-chain transaction funds many addresses via Disperse."} Source: {shorten(sourceAddress)}
            {sourceBalance !== null && (
              <> · <span className="font-mono">{formatEther(sourceBalance)} {chain.symbol}</span></>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => { setQrReason(null); setQrOpen(true); }}
            className="font-mono"
          >
            <QrCode className="mr-1 h-3.5 w-3.5" /> Fund #0
          </Button>
          <div className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            gas/sweep ≈ {sweepCost ? formatEther(sweepCost) : "…"} {chain.symbol}
          </div>
        </div>
      </div>


      {!canFund && (
        <p className="mt-3 rounded border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
          Disperse contract not deployed on {chain.name}.
        </p>
      )}

      {isLedger && disperseAddr && (
        <p className="mt-3 rounded border border-border bg-muted/30 p-2 text-xs text-muted-foreground">
          Ledger doesn't clear‑sign Disperse — enable Blind Signing for this one approval. Subsequent sweeps clear‑sign normally.
        </p>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {/* Smart top-up */}
        <div className="rounded border border-border p-3">
          <div className="font-mono text-xs uppercase tracking-widest">Smart top‑up</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Sends a flat amount to every scanned address that holds tokens but lacks gas.
          </p>
          <div className="mt-3">
            <Label className="font-mono text-[10px] uppercase tracking-widest">Amount per address ({chain.symbol})</Label>
            <Input
              className="mt-1 font-mono"
              type="text"
              inputMode="decimal"
              placeholder="0.001"
              value={smartAmount}
              onChange={(e) => setSmartAmount(e.target.value)}
            />
            {suggested && (
              <button
                type="button"
                className="mt-1 font-mono text-[10px] text-muted-foreground hover:text-foreground"
                onClick={() => setSmartAmount(suggested)}
              >
                Use gas‑only ({suggested})
              </button>
            )}
          </div>
          <div className="mt-3 font-mono text-xs">
            {gasEstimatesPending
              ? <span className="text-muted-foreground">Estimating each token sweep…</span>
              : smartTargets.length === 0
              ? <span className="text-muted-foreground">No targets {rows.length === 0 ? "(scan first)" : "(everyone has enough gas)"}</span>
              : <>
                  {smartTargets.length} address{smartTargets.length === 1 ? "" : "es"} · total {formatEther(smartTotal)} {chain.symbol}
                  <ul className="mt-2 max-h-32 space-y-0.5 overflow-y-auto text-[10px] text-muted-foreground">
                    {smartTargets.slice(0, 10).map((t) => (
                      <li key={t.index}>#{t.index} {shorten(t.address)} ← {formatEther(t.topUp)} · needs ≈{formatEther(t.requiredCost)}</li>
                    ))}
                    {smartTargets.length > 10 && <li>…and {smartTargets.length - 10} more</li>}
                  </ul>
                </>}
          </div>

          <Button
            onClick={fundSmart}
            disabled={!canFund || busy !== null || gasEstimatesPending || gasEstimateFailures > 0 || smartTargets.length === 0 || !smartAmount || Number(smartAmount) <= 0}
            className="mt-3 w-full font-mono"
            size="sm"
          >
            {busy === "smart" ? "Funding…" : "Fund top‑ups"}
          </Button>
          {gasEstimateFailures > 0 && !gasEstimatesPending && (
            <p className="mt-2 text-xs text-destructive">Couldn't estimate gas for {gasEstimateFailures} address{gasEstimateFailures === 1 ? "" : "es"}. Use Fund all equally with a careful amount, or try sweeping individually.</p>
          )}
        </div>

        {/* Equal fund */}
        <div className="rounded border border-border p-3">
          <div className="font-mono text-xs uppercase tracking-widest">Fund all equally</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Sends the same amount to every address in the derived range (0…{scanCount - 1}).
          </p>
          <div className="mt-3 space-y-2">
            <div>
              <Label className="font-mono text-[10px] uppercase tracking-widest">Amount per address ({chain.symbol})</Label>
              <Input
                className="mt-1 font-mono"
                type="text"
                inputMode="decimal"
                placeholder={suggested || "0.0"}
                value={equalAmount}
                onChange={(e) => setEqualAmount(e.target.value)}
              />
              {suggested && (
                <button
                  type="button"
                  className="mt-1 font-mono text-[10px] text-muted-foreground hover:text-foreground"
                  onClick={() => setEqualAmount(suggested)}
                >
                  Use suggested ({suggested})
                </button>
              )}
            </div>
            <label className="flex items-center gap-2 font-mono text-xs">
              <input type="checkbox" checked={skipZero} onChange={(e) => setSkipZero(e.target.checked)} />
              Skip #0 (source address)
            </label>
            <div className="font-mono text-[10px] text-muted-foreground">
              Recipients: {addresses.length - (skipZero ? 1 : 0)} · Total: {equalAmount && Number(equalAmount) > 0
                ? `${(Number(equalAmount) * (addresses.length - (skipZero ? 1 : 0))).toFixed(8)} ${chain.symbol}`
                : "—"}
            </div>
          </div>
          <Button
            onClick={fundEqual}
            disabled={!canFund || busy !== null || !equalAmount}
            className="mt-3 w-full font-mono"
            size="sm"
          >
            {busy === "equal" ? "Funding…" : "Fund all"}
          </Button>
        </div>
      </div>

      {status && <p role="status" aria-live="polite" className="mt-3 rounded border border-border bg-muted/30 p-3 font-mono text-xs text-muted-foreground">{status}</p>}

      <AddressQrDialog
        open={qrOpen}
        onOpenChange={setQrOpen}
        address={sourceAddress}
        chainName={chain.name}
        symbol={chain.symbol}
        title="Fund address #0"
        reason={qrReason}
      />
    </Card>
  );
}

function AddressQrDialog({
  open,
  onOpenChange,
  address,
  chainName,
  symbol,
  title,
  reason,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  address: string;
  chainName: string;
  symbol: string;
  title: string;
  reason?: string | null;
}) {
  const [dataUrl, setDataUrl] = useState("");
  useEffect(() => {
    if (!open) return;
    QRCode.toDataURL(address, { margin: 1, width: 280 }).then(setDataUrl).catch(() => {});
  }, [open, address]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="font-mono">{title}</DialogTitle>
          <DialogDescription>
            Send {symbol} on <span className="font-mono">{chainName}</span> to this address.
          </DialogDescription>
        </DialogHeader>
        {reason && (
          <p className="rounded border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
            {reason}
          </p>
        )}
        <div className="flex flex-col items-center gap-3">
          {dataUrl && <img src={dataUrl} alt="address QR" className="rounded border border-border" />}
          <div className="break-all text-center font-mono text-xs">{address}</div>
          <Button size="sm" variant="outline" onClick={() => copy(address, "Address copied")} className="font-mono">
            Copy address
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LedgerAddressFinder({
  open,
  onOpenChange,
  onFound,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onFound: (match: LedgerAddressMatch) => void;
}) {
  const [target, setTarget] = useState("");
  const [maxAccounts, setMaxAccounts] = useState(5);
  const [maxAddresses, setMaxAddresses] = useState(10);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<LedgerAddressMatch | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setTarget("");
      setResult(null);
      setError(null);
      setScanning(false);
    }
  }, [open]);

  async function scan() {
    if (!isAddress(target.trim())) {
      setError("Enter a valid 0x Ethereum address");
      return;
    }
    setScanning(true);
    setError(null);
    setResult(null);
    try {
      const { eth } = await connectLedger();
      const match = await findLedgerAddress(eth, target.trim(), { maxAccounts, maxAddresses });
      if (match) {
        setResult(match);
      } else {
        setError(`Address not found in first ${maxAccounts} Ledger accounts × ${maxAddresses} addresses each.`);
      }
    } catch (e) {
      setError((e as Error).message || "Ledger connection failed");
    } finally {
      setScanning(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="font-mono">Find Ledger address</DialogTitle>
          <DialogDescription>
            Ledger Live creates accounts under <span className="font-mono">m/44'/60'/account'/0/index</span>. This app normally only shows account 0, so addresses from other Ledger Live accounts can be hidden.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label className="font-mono text-xs uppercase tracking-widest">Address to find</Label>
            <Input
              className="mt-1 font-mono"
              placeholder="0x..."
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              disabled={scanning}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="font-mono text-xs uppercase tracking-widest">Max accounts</Label>
              <Input
                type="number"
                min={1}
                max={20}
                className="mt-1 font-mono"
                value={maxAccounts}
                onChange={(e) => setMaxAccounts(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                disabled={scanning}
              />
            </div>
            <div>
              <Label className="font-mono text-xs uppercase tracking-widest">Max addresses</Label>
              <Input
                type="number"
                min={1}
                max={50}
                className="mt-1 font-mono"
                value={maxAddresses}
                onChange={(e) => setMaxAddresses(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                disabled={scanning}
              />
            </div>
          </div>

          {error && (
            <p className="rounded border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
              {error}
            </p>
          )}

          {result && (
            <div className="rounded border border-primary/40 bg-primary/5 p-3 space-y-1">
              <div className="font-mono text-xs text-muted-foreground">Found at</div>
              <div className="break-all font-mono text-sm">{result.path}</div>
              <div className="font-mono text-xs text-muted-foreground">
                Account {result.accountIndex}, address #{result.addressIndex}
              </div>
            </div>
          )}

          <div className="flex gap-2">
            <Button onClick={scan} disabled={scanning || !target.trim()} className="flex-1 font-mono">
              {scanning ? "Scanning…" : "Scan with Ledger"}
            </Button>
            {result && (
              <Button variant="outline" onClick={() => onFound(result)} className="font-mono">
                Use this
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}



