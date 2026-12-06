import { createFileRoute, Link } from "@tanstack/react-router";

import { CHAIN_LIST } from "@/lib/wallet/chains";

export const Route = createFileRoute("/api")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://evm.honest.money/api" }],
    meta: [
      { title: "API — EVM Wallet" },
      { name: "description", content: "How EVM Wallet uses restricted hosted RPC relays, LI.FI, and THORChain while keeping signing keys on your device." },
      { property: "og:title", content: "API — EVM Wallet" },
      { property: "og:url", content: "https://evm.honest.money/api" },
      { property: "og:description", content: "Hosted blockchain connections and quote services; local wallet signing." },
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
            Keys stay on-device; blockchain requests use hosted connections.
          </div>
          <p>
            EVM Wallet signs locally in your browser or on your Ledger. Hosted relays forward balance
            reads and already-signed transactions to Alchemy or Zero Chill. Our services do not hold
            your recovery phrase or private key. LI.FI and THORChain prices and progress checks use hosted quote services.
          </p>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Wallet RPC relays
            </h2>
            <p className="mb-3">
              Ethereum, Base, BNB Smart Chain, and Polygon use Alchemy; Zero Chill uses its configured
              connection. No public-node backups are configured. These wallet relays accept only bounded,
              validated blockchain requests and reject administrative commands and cross-site browser requests.
              They are not general-purpose public APIs. Same-origin checks are not user authentication.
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
              Ethereum multi-send uses the configured{" "}
              <a href="https://disperse.app" target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">
                disperse.app
              </a>{" "}
              contract. The Multi-Send tab is disabled on other networks:
            </p>
            <pre className="mt-2 overflow-x-auto rounded border border-border bg-muted/30 p-3 font-mono text-xs text-foreground">{DISPERSE_ADDRESS}</pre>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Self-hosting
            </h2>
            <p>
              A deployment needs the application’s server support as well as its browser pages. Configure
              provider credentials only as server secrets; never put them in browser code. A static-only
              deployment does not provide the RPC relays or quote service.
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
