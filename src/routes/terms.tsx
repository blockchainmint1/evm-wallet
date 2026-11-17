import { createFileRoute, Link } from "@tanstack/react-router";


export const Route = createFileRoute("/terms")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://evm.honest.money/terms" }],
    meta: [
      { title: "Terms — EVM Wallet" },
      { name: "description", content: "Terms of use for EVM Wallet. Experimental self-custody software, provided as-is." },
      { property: "og:title", content: "Terms — EVM Wallet" },
      { property: "og:url", content: "https://evm.honest.money/terms" },
      { property: "og:description", content: "Experimental self-custody software, provided as-is." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">

      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <h1 className="font-mono text-3xl font-bold tracking-tight md:text-5xl">Terms of Use</h1>
        <p className="mt-3 font-mono text-xs uppercase tracking-widest text-muted-foreground">
          Last updated: May 23, 2026
        </p>

        <section className="mt-10 space-y-6 text-sm leading-relaxed text-muted-foreground">
          <p>
            By using EVM Wallet (the "Software") you agree to these terms. If you do not agree, do not use
            the Software.
          </p>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Experimental software, no warranty
            </h2>
            <p>
              The Software is provided "as is", without warranty of any kind, express or implied,
              including but not limited to merchantability, fitness for a particular purpose, and
              non-infringement. Use at your own risk and do not store amounts you cannot afford to lose.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              You are your own custodian
            </h2>
            <p>
              You are solely responsible for: backing up your seed phrase and private keys; choosing and
              remembering your password; verifying every transaction before signing; and the addresses,
              amounts, and contracts you interact with. We cannot reverse a transaction, recover a lost
              password, or restore lost keys.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Not advice
            </h2>
            <p>
              Nothing in the Software or its documentation constitutes financial, investment, legal, or
              tax advice. You are responsible for your own decisions.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Compliance
            </h2>
            <p>
              You are responsible for complying with all laws that apply to you, including sanctions,
              anti-money-laundering, and tax-reporting obligations in your jurisdiction. Do not use the
              Software where prohibited.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Third-party networks
            </h2>
            <p>
              The Software broadcasts transactions to public blockchains (Ethereum, BNB Smart Chain, Base)
              via public RPC providers. We do not operate those networks or providers and are not
              responsible for outages, censorship, reorganizations, or fees.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Limitation of liability
            </h2>
            <p>
              To the maximum extent permitted by law, the authors and contributors shall not be liable for
              any direct, indirect, incidental, special, consequential, or exemplary damages arising from
              your use of the Software, including loss of funds.
            </p>
          </div>

          <div>
            <h2 className="mb-2 font-mono text-base font-semibold uppercase tracking-widest text-foreground">
              Changes
            </h2>
            <p>
              We may update these terms from time to time. Continued use after changes are posted means
              you accept the updated terms.
            </p>
          </div>

          <p>
            EVM Wallet is part of the{" "}
            <a href="https://honest.money" target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">honest.money</a>{" "}
            ecosystem.
          </p>
        </section>
      </main>


    </div>
  );
}
