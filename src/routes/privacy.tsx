import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteHeader } from "@/components/site-header";


export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy — EVM Wallet" },
      { name: "description", content: "How EVM Wallet handles your data. Self-custody, browser-only, no accounts, no tracking." },
      { property: "og:title", content: "Privacy — EVM Wallet" },
      { property: "og:description", content: "Self-custody, browser-only, no accounts, no tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">

      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <h1 className="font-mono text-3xl font-bold tracking-tight md:text-5xl">Privacy</h1>
        <p className="mt-3 font-mono text-xs uppercase tracking-widest text-muted-foreground">
          Last updated: May 23, 2026
        </p>

        <section className="mt-10 space-y-6 text-sm leading-relaxed text-muted-foreground">
          <p>
            EVM Wallet is a self-custody wallet that runs entirely in your browser. There is no account to
            sign up for, no server that knows who you are, and no analytics or tracking pixels on this site.
          </p>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              What stays on your device
            </h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>Your seed phrase or imported private key, encrypted with your password and stored in browser <span className="font-mono">localStorage</span>.</li>
              <li>Derived public addresses and the chain you last selected.</li>
              <li>Any custom token contracts you add.</li>
            </ul>
            <p className="mt-2">None of this is ever transmitted to us. We don't run a backend.</p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              What leaves your browser
            </h2>
            <p>
              To show balances and broadcast transactions, your browser talks directly to public RPC
              endpoints for Ethereum, BNB Smart Chain, and Base (e.g. publicnode.com, llamarpc.com,
              cloudflare-eth.com, ankr.com, binance.org, base.org). Those providers can see your IP
              address and the addresses you query. They cannot see your seed or private key.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Ledger hardware
            </h2>
            <p>
              When you connect a Ledger, communication happens over WebHID directly between your browser
              and the USB device. The seed never leaves the Ledger. We only see the public account xpub
              you explicitly approve on-device.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Cookies & tracking
            </h2>
            <p>None. No cookies, no analytics, no third-party scripts beyond the public RPC calls above.</p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Data loss
            </h2>
            <p>
              If you clear browser storage, lose your password, or uninstall your browser without backing
              up your seed phrase, your funds are unrecoverable. We cannot help — we have no copy of
              anything.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Contact
            </h2>
            <p>
              Questions? Reach the team via{" "}
              <a href="https://honest.money" target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">honest.money</a>.
            </p>
          </div>
        </section>
      </main>


    </div>
  );
}
