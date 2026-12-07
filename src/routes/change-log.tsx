import { createFileRoute, Link } from "@tanstack/react-router";

import { SiteHeader } from "@/components/site-header";
import { Card, CardContent } from "@/components/ui/card";
import { CURRENT_VERSION } from "@/lib/version";

type ChangelogEntry = {
  version: string;
  date: string;
  changes: string[];
};

const ENTRIES: ChangelogEntry[] = [
  {
    version: "v1.16.3",
    date: "2026-12-07",
    changes: [
      "Fixed a \"server response 400 … Invalid or unsupported wallet RPC request\" error that could appear while waiting for an approval or payment to confirm. The wallet's request filter was refusing one read-only block lookup that the confirmation wait sometimes needs",
      "The filter change only widens one read-only lookup (a block with its transactions); signing, sending, fees and the list of allowed request types are otherwise unchanged",
      "If you saw this error during a swap or bridge, your approval may already have confirmed: check the explorer, then press Review again",
      "When the request filter refuses a lookup, the server now records the name of that lookup (never its contents, addresses or payments) so a refusal can be diagnosed quickly",
    ],
  },
  {
    version: "v1.16.2",
    date: "2026-12-07",
    changes: [
      "Disclosure: since v1.16.0 the bulk balance scanner has a private-key box and a sweep. Pasted keys are turned into addresses in the browser, held only in page memory, and can send each address's coin balance (minus its fee) to one destination. This was missing from the v1.16.0 and v1.16.1 notes",
      "Pasted keys are now forgotten after 5 minutes without activity, 2 minutes with the tab hidden, on leaving the page, and whenever the wallet locks",
      "The private-key box now carries the same risk warning as the import page",
      "The pasted-key sweep now asks for confirmation in a review pop-up showing the destination, the total per network and the number of payments",
      "LI.FI bridges check the refund address on every CCTP route, not only routes that swap first",
      "LI.FI bridges of a native coin refuse a smart-contract recipient, which would receive the wrapped token instead of the coin",
      "The public install script now removes the private build helper from the right section of the package list",
      "Preview only: no funded swap, bridge or key sweep was sent, and independent audit remains required before publishing",
    ],
  },
  {
    version: "v1.16.1",
    date: "2026-12-06",
    changes: [
      "LI.FI swaps and bridges are now read twice before review: by LI.FI's pinned checker and by the wallet's own decode, and refused if the two disagree",
      "If a reviewed LI.FI route is more than 3 minutes old when it is about to be signed (for example after slow approvals), it is refreshed, re-checked and shown for review again",
      "The LI.FI review screen now names the provider and says the transaction runs through a third-party contract that LI.FI can upgrade",
      "Wrapped native-coin contracts for Across bridges are pinned by network and address",
      "Preview only: no funded swap or bridge was sent, and independent audit remains required before publishing",
    ],
  },
  {
    version: "v1.16.0",
    date: "2026-12-06",
    changes: [
      "LI.FI is back as a provider choice for Swap and Bridge, alongside THORChain; LI.FI is selected by default",
      "LI.FI restores swaps and bridging on Polygon and supports the wallet's curated tokens on Ethereum, Base, BNB Smart Chain, and Polygon",
      "Every LI.FI route is refreshed and checked before review, including its contracts, coins, amounts, recipient and actual transaction instructions",
      "Native-coin Across bridges accept only the curated wrapped-coin contracts; substitute tokens and unexpected bridge calls are refused",
      "Preview only: no funded swap or bridge was sent, and independent audit remains required before publishing",
    ],
  },
  {
    version: "v1.15.2",
    date: "2026-11-19",
    changes: [
      "Vault bulk top-ups now check HME Vault's network-fee limit before showing the QR, so a top-up the phone would refuse is stopped first with the limit named",
      "Added a full test of a batch sweep where one payment is rejected partway through",
    ],
  },
  {
    version: "v1.15.1",
    date: "2026-11-19",
    changes: [
      "Batch sweeps refuse a token payment that needs more gas than HME Vault allows, instead of signing it with too little",
      "If one payment in a batch fails to send, the payments after it are freed up so the next sweep isn't stuck",
      "Coin balances left behind because the destination is a contract are now listed with the reason",
    ],
  },
  {
    version: "v1.15.0",
    date: "2026-11-19",
    changes: [
      "Scan & Sweep now sweeps many balances with one HME Vault approval: up to 25 plain-coin and token payments to one destination, reviewed as a full list on the phone",
      "Token balances are paid before the coin at each address on consecutive payment numbers, so a token transfer is never left without gas",
      "Every signed payment is checked against the reviewed request before any of it is broadcast; a mismatched or partial reply sends nothing",
      "Cancelling a sweep now says plainly that nothing was signed, instead of asking you to check the explorer",
      "Older Vault pairing codes keep the one-balance-at-a-time sweep",
      "Preview only: an updated Vault phone and a funded round trip remain required before publishing",
    ],
  },
  {
    version: "v1.14.2",
    date: "2026-11-17",
    changes: [
      "While an HME Vault request waits on the phone, the idle lock waits up to 15 minutes instead of 5; switching away from the tab still locks after 2 minutes",
      "HME Vault plain-coin payments to a smart-contract address are refused before signing, since they would fail and still cost a fee",
    ],
  },
  {
    version: "v1.14.1",
    date: "2026-11-17",
    changes: [
      "Vault bulk top-ups use live gas estimates plus 10% headroom so fresh-address batches fit the unchanged signer limits",
      "If address #0 can cover the payouts but not the maximum network fee, its funding QR now opens with the exact shortfall",
      "Signed payment data mismatch warnings apply clearly to bulk and token payments alike",
      "Preview only; updated Vault phone and funded recovery tests remain required before publishing",
    ],
  },
  {
    version: "v1.14.0",
    date: "2026-11-17",
    changes: [
      "Updated HME Vault pairing enables one native bulk gas top-up approval for 1–50 addresses on Ethereum, BNB Chain and Base",
      "Every recipient, total and maximum network fee is reviewed; bulk calldata is rebuilt locally and the signed reply must match exactly",
      "Older Vault pairing codes and unsupported networks keep separate plain top-up payments; sweeps still require individual signatures",
      "Preview integration only: independent contract review and an updated Vault phone round trip remain release requirements",
    ],
  },
  {
    version: "v1.13.3",
    date: "2026-11-16",
    changes: [
      "Rejecting a payment on your Ledger (or unplugging it mid-signing) frees its payment number, so your next Ledger send is not left stuck",
      "The Vault pairing page reminds you to compare the fingerprint in the wallet badge with the one on your Vault phone",
    ],
  },
  {
    version: "v1.13.2",
    date: "2026-11-16",
    changes: [
      "A waiting Vault payment is cancelled the moment the wallet locks, auto-locks or pairs a different Vault, so an old QR can never move funds from a session that is gone",
      "A payment that never reaches the network gives its payment number back immediately, so the next send from that address is not left waiting",
      "Swap and Bridge payments now supply their own network fees and refuse to sign below the chain's floor",
      "Starting a second Vault payment while one is already waiting tells you instead of making the first one disappear",
      "The Vault signing dialog warns that approving on the phone is final, and repeats it if you cancel after approving",
      "Token payments show a readable amount like 1.0 USDC, with the exact raw number underneath for comparison",
      "Sweeping all coins re-checks the amount against the fees you are about to pay and tells you the most that fits",
    ],
  },
  {
    version: "v1.13.1",
    date: "2026-11-15",
    changes: [
      "Vault QR transfers show clickable part dots, playback controls, captured-part dots and missing-part numbers",
      "Gas top-ups and sweeps show their batch number in the Vault signing dialog and keep a final progress summary on screen",
      "Vault gas funding no longer requires the Disperse contract; each address receives a separate plain payment signed by the Vault",
      "Smart top-ups estimate each real token sweep and reject an amount that would leave an address short of gas",
      "Funding checks include every Vault payment's network fee; Sweep All moves tokens before native coins and preserves address #0",
    ],
  },
  {
    version: "v1.13.0",
    date: "2026-11-15",
    changes: [
      "Pair an offline HME Vault by QR; only its Ethereum account key is kept, every other coin is ignored",
      "Vault addresses work with Balances, Receive and Scan & Sweep to find funds across address numbers",
      "Send, Sweep, Sweep All and gas top-ups sign on the Vault phone by QR, one payment per signature",
      "Signed Vault replies are checked against the request (sender, network, recipient, amount, nonce, fees) before sending",
      "Swap, Bridge, Multi-Send and message signing are switched off for Vault, which refuses those requests",
    ],
  },
  {
    version: "v1.12.1",
    date: "2026-11-15",
    changes: [
      "Swap and Bridge prices are now confirmed by a second THORChain server; the lower payout is used",
      "Quotes valid for more than 20 minutes are refused",
      "Quotes are refused if THORChain's pause settings can't be checked, including chain-wide halts",
      "Ledger users see a blind-signing warning on the review screen",
    ],
  },
  {
    version: "v1.12.0",
    date: "2026-11-15",
    changes: [
      "Swap and Bridge now route natively through THORChain on Ethereum, Base, and BNB Smart Chain; LI.FI removed",
      "Every route checks THORChain's pinned router, confirms the deposit vault with two independent servers, and honors network pauses",
      "The signed swap instruction is rebuilt by the wallet and bound to your receiving wallet with at least 99% of the quoted payout, otherwise THORChain refunds",
      "Token approvals are for the exact amount only; quotes that expire during approval are refreshed and shown for review again",
      "Polygon swaps and bridging are no longer available because THORChain does not support Polygon",
    ],
  },
  {
    version: "v1.11.3",
    date: "2026-11-15",
    changes: [
      "Signing panels receive on-demand key access rather than cached derived private keys; the selected public address is checked before software signing",
      "Locking or unlocking changes the session identity so older reviewed actions cannot regain software signing access",
      "Swap and bridge software signatures obtain fresh access for each approval or payment rather than keeping a signing wallet through confirmation waits",
      "Verified v1.11.2 on the published primary domain and disclosed hosted error messages, stack reporting, and observed Cloudflare security cookies",
    ],
  },
  {
    version: "v1.11.2",
    date: "2026-11-15",
    changes: [
      "Multi-Send approvals are limited to the exact batch total; removed unlimited approval option",
      "QR payment codes for another network are blocked; unsupported contract-call QR codes are not treated as recipient addresses",
      "Bridge destination links require HTTPS and a transaction URL on the selected network's configured explorer",
      "Ledger reconnects using the last successfully connected USB or Bluetooth transport",
      "Sweep dollar estimates match configured stablecoin contracts and decimals rather than custom token names",
      "Bulk balance scans now use the browser's protected RPC relays directly, including Polygon, without server-side localhost requests",
    ],
  },
  {
    version: "v1.11.1",
    date: "2026-11-14",
    changes: [
      "New wallet encryption uses 600,000 PBKDF2-SHA256 iterations; existing wallets upgrade after a successful unlock without changing their password",
      "New passwords require 12–128 characters and a strong local strength score",
      "Wallet sessions lock after five idle minutes, two hidden minutes, or leaving the page",
      "Corrected privacy and API disclosures for Alchemy, Zero Chill, LI.FI, and hosted visitor analytics",
      "Recovery phrase confirmation fields disable browser text assistance; unlock errors distinguish unsupported saved wallet versions",
      "HTML responses add no-referrer, no-store, transport and plugin restrictions, and limit framing to the app and Lovable preview; camera and Ledger remain permitted",
    ],
  },
  {
    version: "v1.11.0",
    date: "2026-11-14",
    changes: [
      "Payments are signed once; uncertain broadcasts are checked by their original transaction hash instead of automatically repeating the payment",
      "Alchemy and ZCU connections now reject administrative commands, invalid and oversized requests, and cross-site browser requests",
      "Swaps and bridges validate the requested wallet, tokens, amount, network, spending contract, and actual transaction instructions before signing",
      "A refreshed offer is reviewed before approval, including minimum received, receiving wallet, destination contract, native amount, and estimated network fees",
      "Unsupported bridge implementations and destination-call routes are blocked rather than signed without verification",
      "Disabled browser spellcheck, autocorrection, and autocomplete for recovery-phrase entry and signing text",
    ],
  },
  {
    version: "v1.10.9",
    date: "2026-10-18",
    changes: [
      "Fixed Ledger sends using account 0 instead of the selected Ledger Live account; applies to sends, swaps, bridges, batch sends, sweeps, and message signing",
      "Ledger now checks that the device address matches the selected wallet before signing",
      "Fixed Ledger account numbers decoded from extended public keys",
    ],
  },
  {
    version: "v1.10.8",
    date: "2026-09-30",
    changes: [
      "New Blocklist tool (linked in the footer): paste a list of addresses and check each one against the USDC blocklist on Ethereum, Base, Polygon, or BSC before you send",
      "Flags blocked addresses so you can remove them — one blocked recipient makes the whole USDC transfer fail",
    ],
  },
  {
    version: "v1.10.7",
    date: "2026-09-13",
    changes: [
      "Fixed failed bridges (execution reverted on the bridge contract): the route is re-fetched at the moment you sign so stale calldata is never broadcast",
      "If a route still reverts in simulation, the error now explains the quote expired and that no funds moved",
    ],
  },
  {
    version: "v1.10.6",
    date: "2026-09-02",
    changes: [
      "Fixed swap/bridge failures with USDT and similar tokens: an existing non-zero allowance is now cleared to 0 before setting the new one",
      "Applies to both private-key and Ledger signing paths",
    ],
  },
  {

    version: "v1.10.5",
    date: "2026-08-28",
    changes: [
      "Back-to-back sends no longer collide: every transaction reserves its own nonce, tracked locally in case the node under-reports pending transactions",
      "A \"replacement transaction underpriced\" rejection now retries on the next nonce (a new transaction) instead of overwriting the pending one",
      "Applies to private-key sends, Ledger sends, and Multi-Send",
    ],
  },
  {
    version: "v1.10.4",
    date: "2026-08-22",
    changes: [
      "Fixed stuck transactions: EIP-1559 fees never send a zero priority fee again (minimum tip per chain)",
      "Fee cap is now derived from the live block base fee (2x base + tip) instead of trusting the RPC's estimate",
    ],
  },
  {
    version: "v1.10.3",
    date: "2026-08-22",
    changes: [
      "Scan & Sweep: set a minimum USD threshold next to Sweep All (default $1) so tiny token balances are skipped",
      "Minimum applies to known stablecoins; other tokens still show their individual Sweep buttons",
    ],
  },
  {
    version: "v1.10.2",
    date: "2026-08-12",
    changes: [
      "Ledger derivation path now shows the real account index you're on",
      "Reset to Ledger account 0 — one-click return to the default address after using a hunted address",
    ],
  },
  {
    version: "v1.10.1",
    date: "2026-08-12",
    changes: [
      "Ledger address finder — locate any address generated in Ledger Live",
      "Scans across Ledger Live accounts (m/44'/60'/account'/0/index) since the app normally only loads account 0",
      "When found, one-click switch to that account and address index",
    ],
  },
  {
    version: "v1.10.0",
    date: "2026-08-09",
    changes: [
      "New Sign tab: sign plain messages (EIP-191) and EIP-712 typed data",
      "Signature verification with optional expected-address check",
      "Works with imported keys, HD addresses, and Ledger hardware wallets",
    ],
  },
  {
    version: "v1.9.1",
    date: "2026-08-07",
    changes: [
      "Polygon now lists both native USDC and bridged USDC.e out of the box",
      "Bridged USDC.e counted in the bulk scanner stablecoin totals and CSV export",
      "Adding a contract that is already supported now says so instead of doing nothing",
    ],
  },
  {
    version: "v1.9.0",
    date: "2026-08-07",
    changes: [
      "Custom tokens — add any ERC-20 by contract address, per chain",
      "Symbol, name, and decimals read straight from the contract; saved on this device",
      "Custom tokens appear in Balances, Send, Multi-Send, and Scan & Sweep",
      "Remove a custom token any time from the Balances tab",
    ],
  },
  {
    version: "v1.8.1",
    date: "2026-08-07",
    changes: [
      "Bulk balance scanner now scans Polygon alongside Ethereum, BSC, and Base",
      "POL and Polygon stablecoin columns added to the results table, mobile cards, and CSV export",
    ],
  },
  {
    version: "v1.8.0",
    date: "2026-08-07",
    changes: [
      "Polygon (POL) support — balances, send, receive, sweep, and Ledger signing",
      "Polygon USDC, USDT, DAI, WETH, and WPOL included out of the box",
      "Swap and Bridge now cover Polygon via the LI.FI aggregator",
      "Polygon RPC routed through the same-origin Alchemy proxy with a 25+ gwei priority-fee floor",
    ],
  },
  {

    version: "v1.7.1",
    date: "2026-08-02",
    changes: [
      "Ethereum, Base, and BNB Smart Chain now use a dedicated Alchemy RPC through a same-origin proxy",
      "Public endpoints kept as automatic fallbacks — no more free-tier batch limits or CORS failures",
      "JSON-RPC batching disabled to stay compatible with rate-limited public nodes",
      "\"Hide native balances\" now checked by default in Scan & Sweep",
    ],
  },
  {
    version: "v1.7.0",
    date: "2026-08-02",
    changes: [
      "New Bridge tab — move assets across Ethereum, Base, and BNB Smart Chain",
      "Cross-chain routes and quotes via the LI.FI aggregator, with best-route selection",
      "Automatic ERC-20 approval, custom recipient address, and estimated arrival time",
      "Live transfer tracking: in-transit status plus source and destination explorer links",
      "Ledger supported end-to-end for bridge approvals and transfers",
    ],
  },
  {
    version: "v1.6.3",
    date: "2026-06-28",
    changes: [
      "Mobile: wallet tabs now wrap to two rows instead of scrolling horizontally",
      "Mobile: balance scanner shows a stacked card list instead of a wide table",
      "Mobile: Scan & Sweep header stacks the scan-count input and button on small screens",
    ],
  },
  {
    version: "v1.6.2",
    date: "2026-06-28",
    changes: [
      "QR scanner: stable camera lifecycle (no longer torn down on parent re-renders)",
      "Clear error messages for permission denied, no camera, in-use, and non-HTTPS contexts",
      "Note shown when running inside an embedded preview that blocks camera — use the published site",
    ],
  },

  {
    version: "v1.6.0",
    date: "2026-06-06",
    changes: [
      "Added Multi-Send tab to the wallet — pay many recipients in a single tx",
      "Supports native (ETH/BNB) and ERC-20 tokens (USDC, USDT, DAI, WETH, or any custom contract)",
      "Built on the Disperse contract on Ethereum, BSC, and Base",
      "Automatic ERC-20 allowance check with one-click Approve (and optional unlimited approval)",
      "Per-row recipient parsing with inline error highlighting and equal-amount shortcut",
    ],
  },
  {
    version: "v1.4.8",
    date: "2026-06-05",
    changes: [
      "Restored Ledger to the browser Buffer package instead of the incomplete local shim",
      "Added on-page Ledger diagnostics plus browser console logs for WebHID/Web Bluetooth failures",
      "Improved Web Bluetooth disabled and permission-denied error messages",
    ],
  },
  {
    version: "v1.4.6",
    date: "2026-06-05",
    changes: [
      "Replaced the external Buffer dependency in Ledger connection flow with a local browser shim",
      "Added the Buffer methods Ledger uses for WebHID/Web Bluetooth framing and Ethereum APDUs",
    ],
  },
  {
    version: "v1.4.5",
    date: "2026-06-05",
    changes: [
      "Removed the remaining static Buffer import from the Ledger shim",
      "Ledger Buffer setup now uses a fully dynamic browser import before Ledger libraries load",
    ],
  },
  {
    version: "v1.4.4",
    date: "2026-06-05",
    changes: [
      "Removed the Rollup Buffer injection that caused production builds to fail",
      "Moved Ledger Buffer setup into a client-only shim using safe property definition",
    ],
  },
  {
    version: "v1.4.3",
    date: "2026-06-05",
    changes: [
      "Added Vite/Rollup Buffer injection for Ledger browser bundles",
      "Hardened runtime Buffer checks so Ledger only loads after Buffer.alloc is available",
    ],
  },
  {
    version: "v1.4.2",
    date: "2026-06-05",
    changes: [
      "Fixed Ledger 'Cannot read properties of undefined (reading alloc)' error",
      "Buffer polyfill now installed via dynamic import before every Ledger transport load",
    ],
  },
  {
    version: "v1.4.1",
    date: "2025-06-05",
    changes: [
      "Unified site footer across all pages via root layout",
      "Bumped version badge to v1.4.1",
    ],
  },
  {
    version: "v1.4.0",
    date: "2025-06-05",
    changes: [
      "Added public changelog page with full version history",
      "Added version badge to site footer and home page header",
    ],
  },
  {
    version: "v1.3.1",
    date: "2025-06-05",
    changes: [
      "Fixed Ledger connection error: 'Cannot read properties of undefined (reading alloc)'",
      "Added eager Buffer polyfill for @ledgerhq sub-packages",
    ],
  },
  {
    version: "v1.3.0",
    date: "2025-06-04",
    changes: [
      "Added Zero Chill network support (chainId 90031273, symbol ZCU)",
      "Zero Chill RPC: https://rpc.zerochill.com",
      "Zero Chill explorer: https://scan.zerochill.com",
      "Ledger hardware wallet now supports Zero Chill signing",
    ],
  },
  {
    version: "v1.2.1",
    date: "2025-06-04",
    changes: [
      "Bulk scanner switched to user-uploaded address lists",
      "Removed bundled hardcoded address dataset",
      "Added paste and file upload support (.txt, .csv, .json)",
      "Added address validation, deduplication, and invalid-count feedback",
    ],
  },
  {
    version: "v1.2.0",
    date: "2025-06-04",
    changes: [
      "Added bulk EVM balance scanner at /balances",
      "Server-side Multicall3 batch scanning across Ethereum, BSC, and Base",
      "Native + stablecoin balances (USDC, USDT, DAI, BUSD)",
      "CSV export with per-chain native and token columns",
      "Parallel multi-chain scanning with progress tracking",
    ],
  },
  {
    version: "v1.1.0",
    date: "2025-06-03",
    changes: [
      "Added Ledger hardware wallet support",
      "WebHID (USB) transport for Chrome / Edge / Brave / Opera on desktop",
      "Web Bluetooth transport for Android Chrome and desktop Chrome / Edge",
      "Read account xpub directly from device — seed never leaves the Ledger",
      "Sign native and ERC-20 transactions on-device",
    ],
  },
  {
    version: "v1.0.0",
    date: "2025-06-02",
    changes: [
      "Initial release — Vault self-custody browser wallet",
      "BIP39 mnemonic generation and BIP44 HD derivation (m/44'/60'/0')",
      "Import from mnemonic or raw Ethereum private key",
      "Multi-chain support: Ethereum, BNB Smart Chain, Base",
      "Native balance + ERC-20 token send with gas estimation",
      "Custom token support (add any contract address)",
      "Receive with QR code generation",
      "xpub reveal for HD wallets",
      "Scan & Sweep: find and consolidate dust across derived addresses",
      "Disperse.app integration for bulk gas funding",
      "Password-encrypted local storage — keys never leave the device",
    ],
  },
];

export const Route = createFileRoute("/change-log")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://evm.honest.money/change-log" }],
    meta: [
      { title: "Changelog — EVM Wallet" },
      { name: "description", content: "Version history, security fixes and new features for the Honest Money EVM Wallet, release by release." },
      { property: "og:title", content: "Changelog — EVM Wallet" },
      { property: "og:url", content: "https://evm.honest.money/change-log" },
      { property: "og:description", content: "Version history, security fixes and new features for the Honest Money EVM Wallet, release by release." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ChangeLogPage,
});

function ChangeLogPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">

      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <h1 className="font-mono text-3xl font-bold tracking-tight md:text-5xl">Changelog</h1>
        <p className="mt-3 font-mono text-xs uppercase tracking-widest text-muted-foreground">
          Current release: {CURRENT_VERSION}
        </p>

        <div className="mt-10 space-y-6">
          {ENTRIES.map((entry) => (
            <Card key={entry.version}>
              <CardContent className="p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="font-mono text-lg font-semibold tracking-tight">{entry.version}</div>
                  <div className="font-mono text-xs text-muted-foreground">{entry.date}</div>
                </div>
                <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                  {entry.changes.map((change, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-primary">·</span>
                      <span>{change}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      </main>


    </div>
  );
}
