import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/manifesto")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://evm.honest.money/manifesto" }],
    meta: [
      { title: "Manifesto — EVM Wallet" },
      {
        name: "description",
        content:
          "Why we build self-custody tools: keys in your hands, no servers, no permission, no compromise.",
      },
      { property: "og:title", content: "Manifesto — EVM Wallet" },
      { property: "og:url", content: "https://evm.honest.money/manifesto" },
      { property: "og:description", content: "The principles behind Honest Money's self-custody wallet tools." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ManifestoPage,
});

function ManifestoPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-16">
      <h1 className="font-mono text-3xl tracking-tight sm:text-4xl">Manifesto</h1>
      <p className="mt-4 font-mono text-xs uppercase tracking-widest text-muted-foreground">
        Honest money. Honest tools.
      </p>

      <div className="prose prose-invert mt-8 max-w-none space-y-5 text-sm leading-relaxed text-muted-foreground sm:text-base">
        <p>
          A wallet is not an account. It is a key. The key is yours, or it
          isn't. There is no middle.
        </p>
        <p>
          We build tools that respect that line. Keys are generated on your
          device, encrypted with a password you choose, and never sent
          anywhere. No tracking, no log-ins, no recovery service that
          quietly holds the seed for you. If you lose your backup, no one
          can give it back — and that is exactly the point.
        </p>
        <p>
          Open standards beat private APIs. BIP39 seeds, BIP44 derivation,
          plain EVM RPCs, hardware wallets with on-device confirmation. If a
          better client comes along tomorrow, your seed works there too.
        </p>
        <p>
          Software should disappear into the user's intent. Send. Receive.
          Sweep. Verify. Nothing more polished than necessary, nothing less
          honest than the chain itself.
        </p>
        <p>
          Part of the{" "}
          <a
            href="https://honest.money"
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            honest.money
          </a>{" "}
          ecosystem. Learn how to build on TEXITcoin and the Omni layer 2 at{" "}
          <a
            href="https://texitcoin.org/build"
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            texitcoin.org/build
          </a>
          .
        </p>
      </div>
    </main>
  );
}
