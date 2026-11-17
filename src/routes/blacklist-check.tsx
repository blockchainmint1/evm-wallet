import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Contract, getAddress } from "ethers";
import { CHAINS, type ChainId } from "@/lib/wallet/chains";
import { getProvider } from "@/lib/wallet/rpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";

export const Route = createFileRoute("/blacklist-check")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://evm.honest.money/blacklist-check" }],
    meta: [
      { title: "USDC Blocklist Checker" },
      { name: "description", content: "Check whether EVM addresses are on the USDC (Circle) blocklist before sending." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "USDC Blocklist Checker — EVM Wallet" },
      { property: "og:url", content: "https://evm.honest.money/blacklist-check" },
      { property: "og:description", content: "Check EVM addresses against supported USDC blocklists before sending." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BlacklistCheckPage,
});

type CheckChainId = "ethereum" | "base" | "polygon" | "bsc";
const CHAIN_IDS: CheckChainId[] = ["ethereum", "base", "polygon", "bsc"];

const BLACKLIST_ABI = ["function isBlacklisted(address) view returns (bool)"];

type RowStatus = "pending" | "clean" | "blocked" | "unsupported" | "error";

type Row = {
  address: string;
  status: RowStatus;
  note?: string;
};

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

function BlacklistCheckPage() {
  const [chainId, setChainId] = useState<CheckChainId>("ethereum");
  const [input, setInput] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [invalid, setInvalid] = useState(0);

  const chain = CHAINS[chainId];
  const usdc = chain.tokens.find((t) => t.symbol === "USDC");

  async function run() {
    const { addresses, invalid: inv } = parseAddresses(input);
    setInvalid(inv);
    if (!addresses.length || !usdc) return;
    setRunning(true);
    setDone(0);
    const initial: Row[] = addresses.map((address) => ({ address, status: "pending" }));
    setRows(initial);

    const provider = getProvider(chainId);
    const contract = new Contract(usdc.address, BLACKLIST_ABI, provider);

    for (let i = 0; i < addresses.length; i++) {
      const address = addresses[i];
      let status: RowStatus;
      let note: string | undefined;
      try {
        const blocked: boolean = await contract.isBlacklisted(address);
        status = blocked ? "blocked" : "clean";
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/revert|CALL_EXCEPTION|missing revert data/i.test(msg)) {
          status = "unsupported";
          note = "This token contract has no blocklist lookup";
        } else {
          status = "error";
          note = msg.slice(0, 120);
        }
      }
      setRows((prev) => prev.map((r, j) => (j === i ? { address, status, note } : r)));
      setDone(i + 1);
    }
    setRunning(false);
  }

  const blockedCount = rows.filter((r) => r.status === "blocked").length;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-bold tracking-tight">USDC Blocklist Checker</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        USDC refuses transfers to or from addresses on Circle's blocklist. Paste your recipient
        list here to check every address <em>before</em> you sign a send — a blocked address will
        make the whole transaction fail.
      </p>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Check addresses</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Chain</span>
            {CHAIN_IDS.map((id) => (
              <Button
                key={id}
                size="sm"
                variant={id === chainId ? "default" : "outline"}
                onClick={() => setChainId(id)}
                disabled={running}
              >
                {CHAINS[id].name}
              </Button>
            ))}
          </div>

          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={"Paste addresses — one per line, or separated by spaces/commas\n0x...\n0x..."}
            className="min-h-40 font-mono text-xs"
            disabled={running}
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={run} disabled={running || !input.trim() || !usdc}>
              {running ? "Checking…" : "Check blocklist"}
            </Button>
            {invalid > 0 && (
              <span className="text-xs text-muted-foreground">{invalid} invalid entr{invalid === 1 ? "y" : "ies"} skipped</span>
            )}
            {running && (
              <span className="text-xs text-muted-foreground">
                {done}/{rows.length}
              </span>
            )}
          </div>

          {running && <Progress value={(done / Math.max(rows.length, 1)) * 100} />}
        </CardContent>
      </Card>

      {rows.length > 0 && !running && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">
              Results — {blockedCount === 0 ? "all clear" : `${blockedCount} blocked`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={r.address} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="break-all font-mono text-xs">{r.address}</span>
                  <span
                    className={
                      r.status === "blocked"
                        ? "font-mono text-xs font-bold text-destructive"
                        : r.status === "clean"
                          ? "font-mono text-xs text-green-600 dark:text-green-400"
                          : "font-mono text-xs text-muted-foreground"
                    }
                    title={r.note}
                  >
                    {r.status === "blocked"
                      ? "BLOCKED"
                      : r.status === "clean"
                        ? "clean"
                        : r.status === "unsupported"
                          ? "n/a"
                          : "error"}
                  </span>
                </li>
              ))}
            </ul>
            {blockedCount > 0 && (
              <p className="mt-4 text-sm text-muted-foreground">
                Remove the blocked address{blockedCount === 1 ? "" : "es"} from your send list and try again.
                A blocked address cannot send or receive USDC.
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
