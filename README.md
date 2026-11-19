# EVM Wallet — Honest Money Ecosystem

**A self-custody Ethereum wallet with hardware signing, offline Vault pairing, and cross-chain swaps — part of the [Honest Money Ecosystem](https://honest.money).**

**Live app:** https://evm.honest.money · **Also at:** https://evm-wallet.lovable.app

> **Which version is live?** The version number in the app header (and on `/change-log`) is the source of truth. The live site runs the last audited release; this repository and the preview may be ahead of it while changes wait for independent audit.

---

## What is HME?

The **Honest Money Ecosystem** is the umbrella for a family of networks, coins, tools, apps, and services built around one idea: *honest money, honest tools.* Your keys stay in your hands — no servers holding your seed, no log-ins, no permission required.

HME spans:

- **TEXITcoin (TXC)** — a blockchain with the **Omni layer 2**. Learn how to build on it at [texitcoin.org/build](https://texitcoin.org/build).
- **Zero Chill Units (ZCU)** — the Zero Chill network. Learn more at [zerochill.com/build](https://zerochill.com/build).
- **ISK** — like TXC, with its own derivation path.
- **Tools & apps** — including this wallet, the offline **HME Vault** signer, and more services across the ecosystem.

## What this wallet does

- **Self-custody, always.** Keys are generated on your device, encrypted with a password you choose, and never sent anywhere.
- **Hardware signing.** Full Ledger support over USB and Bluetooth, with on-device confirmation for every payment.
- **HME Vault pairing.** Pair an offline phone running the HME Vault app by QR code, scan its addresses for hidden funds, and sign sends, sweeps, and bulk gas top-ups entirely over animated QR codes — the Vault phone never touches the internet.
- **Scan & Sweep.** Derivation-path scanning finds forgotten balances across your accounts, then sweeps them — tokens first, coins after — with smart gas top-ups, including one-signature bulk funding via the pinned Disperse contract.
- **Swaps & bridges.** Native cross-chain swaps and bridges over THORChain on Ethereum, Base, and BNB Smart Chain, with pinned routers, two-server vault confirmation, and review-before-sign on every quote.
- **Four networks.** Ethereum, Base, BNB Smart Chain, and Zero Chill (ZCU).

## Safety first

This is a live, in-production wallet that moves real money, and it's engineered accordingly:

- Payments sign **once** — uncertain broadcasts are recovered by the original signed hash, never retried with a bumped nonce.
- Approvals are limited to the **exact batch amount** — no unlimited token approvals.
- RPC relays are bounded, validated, and same-origin; administrative methods are rejected.
- Swap calldata is validated against pinned routers, and every quote is re-reviewed before signing.
- The wallet auto-locks after five idle minutes, two hidden minutes, or on page exit.
- Independent security audits are part of the release process; audit packets ship alongside each major version.

## Development

Built with [Lovable](https://lovable.dev) on TanStack Start (React 19, Vite, Tailwind CSS v4).

```sh
git clone <this-repository-url>
cd <repository-name>
./scripts/install-public.sh   # one-time: installs from the public npm registry
bun run dev
```

The checked-in lock file points at Lovable's private package store, so a plain
`bun install` only works inside Lovable. The script removes the one
Lovable-only build helper and regenerates the lock file against the public
npm registry; the build configuration automatically falls back to the same
plugin stack assembled from public packages. Requires [bun](https://bun.sh).

Run the safety test suite with:

```sh
bun test
```

## Links

- [honest.money](https://honest.money) — the ecosystem
- [texitcoin.org/build](https://texitcoin.org/build) — build on TEXITcoin & Omni
- [zerochill.com/build](https://zerochill.com/build) — build on Zero Chill
- [Manifesto](https://evm.honest.money/manifesto) · [Terms](https://evm.honest.money/terms) · [Privacy](https://evm.honest.money/privacy)

## Security & license

Report security problems privately to **help@honest.money** — see [SECURITY.md](SECURITY.md).

Released under the [MIT License](LICENSE).
