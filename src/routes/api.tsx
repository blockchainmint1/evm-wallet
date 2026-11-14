import { createFileRoute, Link } from "@tanstack/react-router";

import { CHAIN_LIST } from "@/lib/wallet/chains";

export const Route = createFileRoute("/api")({
  head: () => ({
    meta: [
      { title: "API — EVM Wallet" },
      { name: "description", content: "There is no hosted API. EVM Wallet is a browser-only client that talks directly to public EVM RPCs." },
      { property: "og:title", content: "API — EVM Wallet" },
      { property: "og:description", content: "Browser-only client, no backend. Talks directly to public EVM RPCs." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ApiPage,
});

const DISPERSE_ADDRESS = "0xD152f549545093347A162Dce210e7293f1452150";

function ApiPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">

      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <h1 className="font-mono text-3xl font-bold tracking-tight md:text-5xl">API</h1>
        <p className="mt-3 font-mono text-xs uppercase tracking-widest text-muted-foreground">
          Architecture & endpoints
        </p>

        <section className="mt-10 space-y-6 text-sm leading-relaxed text-muted-foreground">
          <div className="rounded border border-border bg-muted/30 p-4 font-mono text-foreground">
            There is no backend API.
          </div>
          <p>
            EVM Wallet is a fully client-side application. There is no server holding accounts, balances,
            or keys. Your browser talks directly to public EVM RPC endpoints to read balances and
            broadcast signed transactions.
          </p>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Public RPC endpoints
            </h2>
            <p className="mb-3">
              Each chain has a primary RPC and several fallbacks. If one fails, the client retries
              against the next.
            </p>
            <div className="space-y-4">
              {CHAIN_LIST.map((c) => (
                <div key={c.id} className="rounded border border-border p-4">
                  <div className="flex items-center justify-between">
                    <div className="font-mono text-sm font-semibold text-foreground">{c.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">chainId {c.chainId} · {c.symbol}</div>
                  </div>
                  <ul className="mt-3 space-y-1 font-mono text-xs">
                    {c.rpcs.map((url) => (
                      <li key={url} className="break-all">· {url}</li>
                    ))}
                  </ul>
                  <div className="mt-3 font-mono text-xs">
                    Explorer:{" "}
                    <a href={c.explorer} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">
                      {c.explorer}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Disperse contract
            </h2>
            <p>
              Bulk gas-funding uses the canonical{" "}
              <a href="https://disperse.app" target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">
                disperse.app
              </a>{" "}
              contract, deployed at the same address on Ethereum, BSC, and Base:
            </p>
            <pre className="mt-2 overflow-x-auto rounded border border-border bg-muted/30 p-3 font-mono text-xs text-foreground">{DISPERSE_ADDRESS}</pre>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Self-hosting
            </h2>
            <p>
              Want your own deployment with private RPC endpoints? The client is open source — fork it,
              swap the RPC URLs in <span className="font-mono text-foreground">src/lib/wallet/chains.ts</span>,
              and deploy as a static site.
            </p>
          </div>

          <p>
            Part of the{" "}
            <a href="https://honest.money" target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">honest.money</a>{" "}
            ecosystem.
          </p>
        </section>
      </main>


    </div>
  );
}
