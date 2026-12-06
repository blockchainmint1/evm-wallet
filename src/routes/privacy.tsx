import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteHeader } from "@/components/site-header";


export const Route = createFileRoute("/privacy")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://evm.honest.money/privacy" }],
    meta: [
      { title: "Privacy — EVM Wallet" },
      { name: "description", content: "How EVM Wallet protects local keys and uses hosted RPC connections, LI.FI, THORChain, and visitor analytics." },
      { property: "og:title", content: "Privacy — EVM Wallet" },
      { property: "og:url", content: "https://evm.honest.money/privacy" },
      { property: "og:description", content: "Local key storage, hosted network connections, swap services, and visitor analytics." },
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
          Last updated: December 6, 2026
        </p>

        <section className="mt-10 space-y-6 text-sm leading-relaxed text-muted-foreground">
          <p>
            EVM Wallet is a self-custody wallet. Recovery phrases and private keys stay on your device;
            hosted connections provide blockchain reads, broadcasts, and swap or bridge offers.
            You do not need an EVM Wallet account. Public blockchain activity is not private.
          </p>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              What stays on your device
            </h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>Your seed phrase or imported private key, encrypted with your password and stored in browser <span className="font-mono">localStorage</span>.</li>
              <li>Your unlocked wallet and selected account remain in browser memory during the session.</li>
              <li>Any custom token contracts you add.</li>
            </ul>
            <p className="mt-2">Recovery phrases and private keys are not sent to our hosted services. Public addresses are sent when you request balances or offers. New wallets use AES-256-GCM with 600,000 PBKDF2-SHA256 iterations; older wallets are upgraded when successfully unlocked. Sessions lock after five idle minutes, two minutes hidden, or page exit. Locking removes the app’s active secret but cannot guarantee erasure of every copy from browser memory.</p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              What leaves your browser
            </h2>
            <p>
              Balance queries and signed transactions pass through our hosted relay to Alchemy for Ethereum,
              Base, BNB Smart Chain, and Polygon, or to Zero Chill’s configured connection for ZCU.
              Hosting infrastructure can process your IP address and request details. Upstream providers
              receive queried public addresses and signed transactions through the relay, not your secret keys.
              The relay does not explicitly forward your browser’s IP address to these providers.
              Swap and bridge requests send public wallet addresses, networks, coins, and amounts through our hosted service
              to public THORChain servers (Liquify, IBS, Rorcual, and THORChain's own) or to LI.FI, depending on your provider selection.
              LI.FI routes may use the third-party exchange or bridge named on the review screen. Signed transactions become visible on public blockchains.
              Provider and hosting log retention is not verified by this policy.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Ledger hardware
            </h2>
            <p>
              When you connect a Ledger, communication happens over WebHID directly between your browser
              and the USB device. The seed never leaves the Ledger. The app reads the public account xpub
              you approve on-device and receives signatures, not the recovery phrase.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Visitor analytics & camera
            </h2>
            <p>The published site has Lovable visitor analytics and click tracking enabled as of this update.
              Analytics records visits, page paths, referring sources, country, browser, device type, timing,
              performance, errors, and clicks. It uses no cookies, stores nothing on your device, does not
              retain visitor IP addresses, and cannot identify returning visitors. Detailed data is kept for
              90 days and daily summaries for one year. The editor preview is not counted.
              The wallet itself saves encrypted wallet data and custom tokens in browser storage.
              The QR scanner uses your camera with permission; camera frames are decoded locally.</p>
            <p className="mt-2">Published error reporting can send an error’s message and stack trace to the hosted event service. Those details can include public transaction information if an error contains it. We have not verified downstream storage or all reporting behavior. Hosting protection may also set a Cloudflare security cookie; the analytics script itself is cookie-free.</p>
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
