import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatUnits, getAddress } from "ethers";
import { CHAINS, type ChainId } from "@/lib/wallet/chains";
import { getStables, type ScanRow } from "@/lib/wallet/scan";
import { scanBatch } from "@/lib/wallet/scan-batch";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { keysToAddresses } from "@/lib/wallet/keys-to-addresses";
import { Wallet } from "ethers";
import { Input } from "@/components/ui/input";
import { buildSweepPlan, checkDestination, sendSweepLine, type SweepLine } from "@/lib/wallet/key-sweep";
import type { FeeFields } from "@/lib/wallet/fees";
import { watchKeyExpiry } from "@/lib/wallet/key-expiry";
import { useWalletStore } from "@/lib/wallet/store";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";


export const Route = createFileRoute("/balances")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://evm.honest.money/balances" }],
    meta: [
      { title: "Bulk EVM Balance Scanner" },
      { name: "description", content: "Scan thousands of EVM addresses for native and stablecoin balances on Ethereum, BSC, Base, and Polygon." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Bulk EVM Balance Scanner — EVM Wallet" },
      { property: "og:url", content: "https://evm.honest.money/balances" },
      { property: "og:description", content: "Check native and stablecoin balances across a list of EVM addresses." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BalancesPage,
});

type ScanChainId = "ethereum" | "bsc" | "base" | "polygon";
const CHAIN_IDS: ScanChainId[] = ["ethereum", "bsc", "base", "polygon"];
const BATCH_SIZE = 200;
const WORKERS_PER_CHAIN = 2;

function parseAddresses(text: string): { addresses: string[]; invalid: number } {
  const seen = new Set<string>();
  const out: string[] = [];
  let invalid = 0;
  for (const raw of text.split(/[\s,;]+/)) {
    const t = raw.trim();
    if (!t) continue;
    try {
      const a = getAddress(t);
      if (!seen.has(a.toLowerCase())) {
        seen.add(a.toLowerCase());
        out.push(a);
      }
    } catch {
      invalid++;
    }
  }
  return { addresses: out, invalid };
}

type ChainData = {
  rowsByAddr: Map<string, ScanRow>;
  done: number;
  errors: number;
};

type Status = "idle" | "running" | "done";

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function fmtNative(raw: string) {
  if (raw === "0") return "0";
  const n = Number(formatUnits(raw, 18));
  if (n === 0) return "0";
  if (n < 0.0001) return n.toExponential(2);
  return n.toFixed(6).replace(/\.?0+$/, "");
}

function fmtToken(raw: string, decimals: number) {
  if (raw === "0") return "0";
  const n = Number(formatUnits(raw, decimals));
  if (n === 0) return "0";
  if (n < 0.01) return n.toFixed(4);
  return n.toFixed(2);
}

function rowStableUsd(row: ScanRow | undefined, chainId: ChainId): number {
  if (!row) return 0;
  let sum = 0;
  for (const t of getStables(chainId)) {
    const v = row.tokens[t.symbol];
    if (v && v !== "0") sum += Number(formatUnits(v, t.decimals));
  }
  return sum;
}

function BalancesPage() {
  const [status, setStatus] = useState<Status>("idle");
  const [chains, setChains] = useState<Record<ScanChainId, ChainData>>(() => ({
    ethereum: { rowsByAddr: new Map(), done: 0, errors: 0 },
    bsc: { rowsByAddr: new Map(), done: 0, errors: 0 },
    base: { rowsByAddr: new Map(), done: 0, errors: 0 },
    polygon: { rowsByAddr: new Map(), done: 0, errors: 0 },
  }));
  const [showAll, setShowAll] = useState(false);
  const [inputText, setInputText] = useState("");
  const [keyText, setKeyText] = useState("");
  const [keyNote, setKeyNote] = useState("");
  const [addresses, setAddresses] = useState<string[]>([]);
  const cancelRef = useRef(false);
  const keysRef = useRef(new Map<string, string>());
  const [keyCount, setKeyCount] = useState(0);

  const parsed = useMemo(() => parseAddresses(inputText), [inputText]);

  const convertKeys = () => {
    const { addresses, invalid } = keysToAddresses(keyText);
    for (const raw of keyText.split(/[\s,;]+/)) {
      const t = raw.trim();
      if (!t) continue;
      const hex = /^0x/i.test(t) ? `0x${t.slice(2)}` : `0x${t}`;
      if (!/^0x[0-9a-fA-F]{64}$/.test(hex)) continue;
      try { const w = new Wallet(hex); keysRef.current.set(w.address.toLowerCase(), hex); } catch { /* skipped */ }
    }
    setKeyCount(keysRef.current.size);
    setKeyText("");
    if (addresses.length) setInputText((prev) => (prev.trim() ? `${prev.trim()}\n` : "") + addresses.join("\n"));
    setKeyNote(`${addresses.length} address${addresses.length === 1 ? "" : "es"} added${invalid ? ` · ${invalid} invalid key${invalid === 1 ? "" : "s"} skipped` : ""}. Keys cleared from the box and held only in this page's memory for sweeping.`);
  };

  const handleFile = async (file: File) => {
    const text = await file.text();
    setInputText(text);
  };

  const start = useCallback(async () => {
    const list = parsed.addresses;
    if (list.length === 0) return;
    setAddresses(list);
    setStatus("running");
    cancelRef.current = false;
    setChains({
      ethereum: { rowsByAddr: new Map(), done: 0, errors: 0 },
      bsc: { rowsByAddr: new Map(), done: 0, errors: 0 },
      base: { rowsByAddr: new Map(), done: 0, errors: 0 },
      polygon: { rowsByAddr: new Map(), done: 0, errors: 0 },
    });

    const runChain = async (chainId: ScanChainId) => {
      const batches = chunk(list, BATCH_SIZE);
      let cursor = 0;
      const next = () => (cursor < batches.length ? batches[cursor++] : null);

      const worker = async () => {
        while (!cancelRef.current) {
          const b = next();
          if (!b) break;
          let attempt = 0;
          let success = false;
          while (attempt < 3 && !cancelRef.current && !success) {
            try {
              const rows = await scanBatch({ chainId, addresses: b });
              setChains((prev) => {
                const cd = prev[chainId];
                const map = new Map(cd.rowsByAddr);
                for (const r of rows) map.set(r.address.toLowerCase(), r);
                return {
                  ...prev,
                  [chainId]: { ...cd, rowsByAddr: map, done: cd.done + b.length },
                };
              });
              success = true;
            } catch (e) {
              attempt++;
              if (attempt >= 3) {
                setChains((prev) => ({
                  ...prev,
                  [chainId]: { ...prev[chainId], errors: prev[chainId].errors + b.length, done: prev[chainId].done + b.length },
                }));
              } else {
                await new Promise((r) => setTimeout(r, 1000 * attempt));
              }
            }
          }
        }
      };

      await Promise.all(Array.from({ length: WORKERS_PER_CHAIN }, () => worker()));
    };

    await Promise.all(CHAIN_IDS.map(runChain));
    setStatus("done");
  }, [parsed]);

  const stop = () => {
    cancelRef.current = true;
    setStatus("done");
  };

  // Build display rows
  const displayRows = useMemo(() => {
    const out: Array<{
      address: string;
      eth?: ScanRow;
      bsc?: ScanRow;
      base?: ScanRow;
      polygon?: ScanRow;
      totalUsd: number;
    }> = [];
    for (let i = 0; i < addresses.length; i++) {
      const addr = addresses[i];
      const key = addr.toLowerCase();
      const eth = chains.ethereum.rowsByAddr.get(key);
      const bsc = chains.bsc.rowsByAddr.get(key);
      const base = chains.base.rowsByAddr.get(key);
      const polygon = chains.polygon.rowsByAddr.get(key);
      const totalUsd =
        rowStableUsd(eth, "ethereum") +
        rowStableUsd(bsc, "bsc") +
        rowStableUsd(base, "base") +
        rowStableUsd(polygon, "polygon");
      const hasAny =
        totalUsd > 0 ||
        (eth && eth.native !== "0") ||
        (bsc && bsc.native !== "0") ||
        (base && base.native !== "0") ||
        (polygon && polygon.native !== "0");
      if (showAll || hasAny) {
        out.push({ address: addr, eth, bsc, base, polygon, totalUsd });
      }
    }
    out.sort((a, b) => b.totalUsd - a.totalUsd);
    return out;
  }, [chains, showAll, addresses]);

  const total = addresses.length;

  const exportCsv = () => {
    const headers = [
      "address",
      "eth_native",
      ...getStables("ethereum").map((t) => `eth_${t.symbol}`),
      "bsc_native",
      ...getStables("bsc").map((t) => `bsc_${t.symbol}`),
      "base_native",
      ...getStables("base").map((t) => `base_${t.symbol}`),
      "polygon_native",
      ...getStables("polygon").map((t) => `polygon_${t.symbol}`),
      "stable_usd_total",
    ];
    const lines = [headers.join(",")];
    for (const r of displayRows) {
      const cells: string[] = [r.address];
      const push = (row: ScanRow | undefined, chainId: ChainId) => {
        cells.push(row ? fmtNative(row.native) : "");
        for (const t of getStables(chainId)) {
          cells.push(row ? fmtToken(row.tokens[t.symbol] ?? "0", t.decimals) : "");
        }
      };
      push(r.eth, "ethereum");
      push(r.bsc, "bsc");
      push(r.base, "base");
      push(r.polygon, "polygon");
      cells.push(r.totalUsd.toFixed(2));
      lines.push(cells.join(","));
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `balances-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => () => { cancelRef.current = true; keysRef.current.clear(); }, []);
  const forgetKeys = () => { keysRef.current.clear(); setKeyCount(0); };
  // Held keys follow the wallet's locks: idle, hidden tab, page exit, wallet lock.
  useEffect(() => {
    if (keyCount === 0) return;
    const expire = () => {
      keysRef.current.clear(); setKeyCount(0);
      setKeyNote("Keys were forgotten automatically (inactive, tab hidden, or wallet locked). Paste them again to continue.");
    };
    return watchKeyExpiry(window, document,
      (forget) => useWalletStore.subscribe((now, before) => { if (before.secret && !now.secret) forget(); }),
      expire);
  }, [keyCount]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <header className="mb-6">
          <h1 className="font-mono text-2xl font-bold tracking-tight">
            Bulk balance scanner
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Paste or upload a list of EVM addresses to scan against Ethereum, BSC,
            Base, and Polygon. Native + stablecoin balances via Multicall3.
          </p>
        </header>

        <Card className="mb-6">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Private keys (optional)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
              Pasting a private key into a web page is risky. Anything malicious running in this tab could exfiltrate it.
              Only import small-balance keys here — use a hardware wallet for anything real.
            </p>
            <p className="text-xs text-muted-foreground">
              Keys are forgotten after 5 minutes without activity, 2 minutes with this tab hidden, or when the wallet locks.
            </p>
            <p className="text-xs text-muted-foreground">
              Paste one private key per line. Each key's address is worked out right here in your browser;
              keys are never saved or sent anywhere, and are wiped from this box as soon as you press the button.
            </p>
            <Textarea
              value={keyText}
              onChange={(e) => { setKeyText(e.target.value); setKeyNote(""); }}
              placeholder="0x… (64 hex characters)"
              className="min-h-[100px] font-mono text-xs [-webkit-text-security:disc]"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-1p-ignore
              data-lpignore="true"
              disabled={status === "running"}
            />
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <Button size="sm" onClick={convertKeys} disabled={status === "running" || !keyText.trim()}>
                Get addresses from keys
              </Button>
              {keyNote && <span>{keyNote}</span>}
            </div>
          </CardContent>
        </Card>

        {keyCount > 0 && <KeySweepCard keys={keysRef} count={keyCount} onForget={forgetKeys} />}

        <Card className="mb-6">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Addresses</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="0xabc...&#10;0xdef..."
              className="min-h-[140px] font-mono text-xs"
              disabled={status === "running"}
            />
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <label className="cursor-pointer rounded border border-input bg-background px-3 py-1.5 text-foreground hover:bg-accent">
                Upload file
                <input
                  type="file"
                  accept=".txt,.csv,.json,text/plain,text/csv,application/json"
                  className="hidden"
                  disabled={status === "running"}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
              <Button
                variant="ghost"
                size="sm"
                disabled={status === "running" || !inputText}
                onClick={() => setInputText("")}
              >
                Clear
              </Button>
              <span>
                {parsed.addresses.length.toLocaleString()} valid
                {parsed.invalid > 0 && ` · ${parsed.invalid} invalid`}
              </span>
            </div>
          </CardContent>
        </Card>

        <div className="mb-6 flex flex-wrap items-center gap-3">
          {status !== "running" ? (
            <Button onClick={start} disabled={parsed.addresses.length === 0}>
              {status === "idle" ? "Start scan" : "Re-run scan"}
            </Button>
          ) : (
            <Button variant="destructive" onClick={stop}>Stop</Button>
          )}
          <Button variant="outline" onClick={exportCsv} disabled={displayRows.length === 0}>
            Export CSV
          </Button>
          <label className="ml-2 flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(e) => setShowAll(e.target.checked)}
            />
            Show zero-balance rows
          </label>
          {total > 0 && (
            <span className="text-xs text-muted-foreground">
              Scanning {total.toLocaleString()} addresses
            </span>
          )}
        </div>

        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CHAIN_IDS.map((id) => {
            const cd = chains[id];
            const pct = total ? Math.round((cd.done / total) * 100) : 0;
            return (
              <Card key={id}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm uppercase tracking-wider">
                    {CHAINS[id].name}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <Progress value={pct} />
                  <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                    <span>{cd.done.toLocaleString()} / {total.toLocaleString()}</span>
                    <span>
                      {pct}%{cd.errors > 0 && ` · ${cd.errors} failed`}
                    </span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              Results — {displayRows.length.toLocaleString()} {showAll ? "rows" : "non-zero rows"}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {/* Mobile: stacked cards (no horizontal scroll) */}
            <div className="divide-y divide-border sm:hidden">
              {displayRows.slice(0, 2000).map((r) => (
                <div key={r.address} className="space-y-2 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <a
                      href={`https://etherscan.io/address/${r.address}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all font-mono hover:underline"
                    >
                      {r.address}
                    </a>
                    <span className="shrink-0 font-mono font-semibold">${r.totalUsd.toFixed(2)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground">
                    <span>ETH</span><span className="text-right text-foreground">{r.eth ? fmtNative(r.eth.native) : "—"}</span>
                    <span>ETH stables</span><span className="text-right text-foreground">{r.eth ? rowStableUsd(r.eth, "ethereum").toFixed(2) : "—"}</span>
                    <span>BNB</span><span className="text-right text-foreground">{r.bsc ? fmtNative(r.bsc.native) : "—"}</span>
                    <span>BSC stables</span><span className="text-right text-foreground">{r.bsc ? rowStableUsd(r.bsc, "bsc").toFixed(2) : "—"}</span>
                    <span>Base ETH</span><span className="text-right text-foreground">{r.base ? fmtNative(r.base.native) : "—"}</span>
                    <span>Base stables</span><span className="text-right text-foreground">{r.base ? rowStableUsd(r.base, "base").toFixed(2) : "—"}</span>
                    <span>POL</span><span className="text-right text-foreground">{r.polygon ? fmtNative(r.polygon.native) : "—"}</span>
                    <span>Polygon stables</span><span className="text-right text-foreground">{r.polygon ? rowStableUsd(r.polygon, "polygon").toFixed(2) : "—"}</span>
                  </div>
                </div>
              ))}
              {displayRows.length === 0 && (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  {status === "idle"
                    ? "Click Start scan to begin."
                    : status === "running"
                      ? "Scanning… results appear as they arrive."
                      : "No non-zero balances found."}
                </div>
              )}
              {displayRows.length > 2000 && (
                <div className="p-3 text-center text-xs text-muted-foreground">
                  Showing top 2,000 of {displayRows.length.toLocaleString()}. Export CSV for the full set.
                </div>
              )}
            </div>

            {/* Desktop: full table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="sticky top-0 border-b bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="whitespace-nowrap p-2">Address</th>
                    <th className="whitespace-nowrap p-2 text-right">ETH</th>
                    <th className="whitespace-nowrap p-2 text-right">ETH stables</th>
                    <th className="whitespace-nowrap p-2 text-right">BNB</th>
                    <th className="whitespace-nowrap p-2 text-right">BSC stables</th>
                    <th className="whitespace-nowrap p-2 text-right">Base ETH</th>
                    <th className="whitespace-nowrap p-2 text-right">Base stables</th>
                    <th className="whitespace-nowrap p-2 text-right">POL</th>
                    <th className="whitespace-nowrap p-2 text-right">Polygon stables</th>
                    <th className="whitespace-nowrap p-2 text-right">$ total</th>
                  </tr>
                </thead>
                <tbody>
                  {displayRows.slice(0, 2000).map((r) => (
                    <tr key={r.address} className="border-b hover:bg-muted/30">
                      <td className="max-w-[180px] p-2 font-mono text-xs break-all">
                        <a
                          href={`https://etherscan.io/address/${r.address}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:underline"
                        >
                          {r.address}
                        </a>
                      </td>
                      <td className="p-2 text-right font-mono">{r.eth ? fmtNative(r.eth.native) : "—"}</td>
                      <td className="p-2 text-right font-mono">
                        {r.eth ? rowStableUsd(r.eth, "ethereum").toFixed(2) : "—"}
                      </td>
                      <td className="p-2 text-right font-mono">{r.bsc ? fmtNative(r.bsc.native) : "—"}</td>
                      <td className="p-2 text-right font-mono">
                        {r.bsc ? rowStableUsd(r.bsc, "bsc").toFixed(2) : "—"}
                      </td>
                      <td className="p-2 text-right font-mono">{r.base ? fmtNative(r.base.native) : "—"}</td>
                      <td className="p-2 text-right font-mono">
                        {r.base ? rowStableUsd(r.base, "base").toFixed(2) : "—"}
                      </td>
                      <td className="p-2 text-right font-mono">{r.polygon ? fmtNative(r.polygon.native) : "—"}</td>
                      <td className="p-2 text-right font-mono">
                        {r.polygon ? rowStableUsd(r.polygon, "polygon").toFixed(2) : "—"}
                      </td>
                      <td className="p-2 text-right font-mono font-semibold">
                        ${r.totalUsd.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                  {displayRows.length === 0 && (
                    <tr>
                      <td colSpan={10} className="p-6 text-center text-sm text-muted-foreground">
                        {status === "idle"
                          ? "Click Start scan to begin."
                          : status === "running"
                            ? "Scanning… results appear as they arrive."
                            : "No non-zero balances found."}
                      </td>
                    </tr>
                  )}
                  {displayRows.length > 2000 && (
                    <tr>
                      <td colSpan={10} className="p-3 text-center text-xs text-muted-foreground">
                        Showing top 2,000 of {displayRows.length.toLocaleString()}. Export CSV for the full set.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </main>

    </div>
  );
}

const SWEEP_CHAINS: ScanChainId[] = ["ethereum", "bsc", "base", "polygon"];

type PlanState = { to: string; groups: Array<{ chainId: ScanChainId; fee: FeeFields; lines: SweepLine[] }> };
type LineResult = { hash?: string; error?: string };

function KeySweepCard({ keys, count, onForget }: { keys: React.MutableRefObject<Map<string, string>>; count: number; onForget: () => void }) {
  const [dest, setDest] = useState("");
  const [picked, setPicked] = useState<Set<ScanChainId>>(new Set(["ethereum", "bsc", "base"]));
  const [plan, setPlan] = useState<PlanState | null>(null);
  const [busy, setBusy] = useState<"" | "review" | "send">("");
  const [err, setErr] = useState("");
  const [results, setResults] = useState<Record<string, LineResult>>({});
  const [confirming, setConfirming] = useState(false);
  const k = (l: SweepLine) => `${l.chainId}:${l.from}`;

  const review = async () => {
    setErr(""); setPlan(null); setResults({}); setBusy("review");
    try {
      const chains = SWEEP_CHAINS.filter((c) => picked.has(c));
      if (!chains.length) throw new Error("Pick at least one network.");
      const to = await checkDestination(dest, chains);
      const froms = [...keys.current.keys()];
      const groups = await Promise.all(chains.map(async (chainId) => ({ chainId, ...(await buildSweepPlan(chainId, froms, to)) })));
      setPlan({ to, groups });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy("");
  };

  const sendAll = async () => {
    if (!plan) return;
    setBusy("send");
    await Promise.all(plan.groups.map(async (g) => {
      for (const l of g.lines) {
        if (l.skip) continue;
        const key = keys.current.get(l.from.toLowerCase());
        let r: LineResult;
        if (!key) r = { error: "Key no longer in memory" };
        else {
          try { r = { hash: await sendSweepLine(l, g.fee, key, plan.to) }; }
          catch (e) { r = { error: e instanceof Error ? e.message : String(e) }; }
        }
        setResults((prev) => ({ ...prev, [k(l)]: r }));
      }
    }));
    setBusy("");
  };

  const sendable = plan?.groups.flatMap((g) => g.lines.filter((l) => !l.skip)) ?? [];
  const sentDone = Object.keys(results).length > 0;

  return (
    <Card className="mb-6 border-primary/40">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Sweep to one address</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <p className="text-muted-foreground">
          {count} key{count === 1 ? "" : "s"} held in this page only. Each address sends its whole coin balance minus its own fee to the
          address below. Addresses where the fee would take half or more are skipped. Stablecoins aren't moved by this.
        </p>
        <Input value={dest} onChange={(e) => { setDest(e.target.value); setPlan(null); }} placeholder="Destination 0x…" className="font-mono text-xs" disabled={!!busy} />
        <div className="flex flex-wrap gap-3">
          {SWEEP_CHAINS.map((c) => (
            <label key={c} className="flex items-center gap-1.5">
              <input type="checkbox" checked={picked.has(c)} disabled={!!busy} onChange={(e) => {
                const n = new Set(picked); if (e.target.checked) n.add(c); else n.delete(c); setPicked(n); setPlan(null);
              }} />
              {CHAINS[c].name}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={review} disabled={!!busy || !dest.trim()}>{busy === "review" ? "Checking…" : "Review sweep"}</Button>
          {plan && sendable.length > 0 && !sentDone && (
            <Button size="sm" variant="destructive" onClick={() => setConfirming(true)} disabled={!!busy}>
              {busy === "send" ? "Sending…" : `Send ${sendable.length} payment${sendable.length === 1 ? "" : "s"}…`}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onForget} disabled={busy === "send"}>Forget keys</Button>
        </div>
        {err && <p className="text-destructive">{err}</p>}
        <AlertDialog open={confirming && !!plan} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Send {sendable.length} payment{sendable.length === 1 ? "" : "s"}?</AlertDialogTitle>
              <AlertDialogDescription>
                Each payment is signed and sent as soon as you confirm. Sent payments cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {plan && (
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs uppercase tracking-widest text-muted-foreground">Destination</div>
                  <div className="break-all font-mono text-xs" data-testid="key-sweep-destination">{plan.to}</div>
                </div>
                <div className="space-y-1">
                  {plan.groups.map((g) => {
                    const ok = g.lines.filter((l) => !l.skip);
                    if (!ok.length) return null;
                    const total = ok.reduce((a, l) => a + l.send, 0n);
                    const fees = ok.reduce((a, l) => a + l.fee, 0n);
                    const sym = CHAINS[g.chainId].symbol;
                    return (
                      <div key={g.chainId} className="rounded border p-2 text-xs">
                        <div className="font-semibold">{CHAINS[g.chainId].name}: {ok.length} payment{ok.length === 1 ? "" : "s"}</div>
                        <div className="font-mono">{fmtNative(total.toString())} {sym} arrives · fees up to {formatUnits(fees, 18)} {sym}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => { setConfirming(false); void sendAll(); }}>
                Send {sendable.length} payment{sendable.length === 1 ? "" : "s"} — final
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {plan && plan.groups.map((g) => {
          const ok = g.lines.filter((l) => !l.skip);
          const total = ok.reduce((a, l) => a + l.send, 0n);
          const sym = CHAINS[g.chainId].symbol;
          return (
            <div key={g.chainId} className="rounded border p-2">
              <div className="mb-1 font-semibold">
                {CHAINS[g.chainId].name}: {ok.length} to send · {fmtNative(total.toString())} {sym} arrives
              </div>
              <div className="max-h-64 space-y-1 overflow-y-auto font-mono text-[11px]">
                {g.lines.filter((l) => l.balance > 0n).map((l) => {
                  const r = results[k(l)];
                  return (
                    <div key={l.from} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                      <span className="truncate">{l.from}</span>
                      <span className="text-right">
                        {l.skip ? <span className="text-muted-foreground">skip · {l.skip}</span>
                          : <>{fmtNative(l.send.toString())} <span className="text-muted-foreground">(fee ≤ {fmtNative(l.fee.toString())})</span></>}
                        {r?.hash && <a className="ml-2 text-primary underline" href={`${CHAINS[g.chainId].explorer}/tx/${r.hash}`} target="_blank" rel="noopener noreferrer">sent</a>}
                        {r?.error && <span className="ml-2 text-destructive">{r.error}</span>}
                      </span>
                    </div>
                  );
                })}
                {g.lines.every((l) => l.balance === 0n) && <div className="text-muted-foreground">Nothing on this network.</div>}
              </div>
            </div>
          );
        })}
        {plan && <p className="text-muted-foreground">Sending to <span className="font-mono">{plan.to}</span>. Fees shown are the most each payment can cost; usually it's less, and the unused bit stays behind.</p>}
      </CardContent>
    </Card>
  );
}
