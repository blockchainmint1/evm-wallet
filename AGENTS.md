# Architecture rules

- Ledger operations must receive both selected account and receiving-address indices and verify the device address against the selected address before signing; this prevents displayed and signing accounts from diverging.
- Payment paths sign once and recover uncertain broadcasts only by the original signed hash; never increment a nonce to retry a payment because it may already have been accepted.
- RPC relays share bounded JSON-RPC validation and same-origin browser restrictions; reject administrative methods and never expose upstream credential-bearing errors.
- Swap and bridge offer THORChain or LI.FI: THORChain keeps pinned routers, two-server vault confirmation, wallet-rebuilt memos and expiry re-review; LI.FI keeps its pinned diamond, allowlisted facets, independently decoded calldata, curated wrapped-native contracts and exact intent/amount/recipient checks. Both use exact approvals and fail closed on any route change.
- Version encrypted wallet wrappers and retain legacy decryption; migrate only after successful decryption and payload parsing, preserving existing passwords to prevent lockout.
- Mount session expiry at the shared root and unmount unlocked wallet panels when locked; this prevents conditional-hook failures and removes panel-held keys from the mounted tree.
- Apply document security headers centrally to success and branded error responses; keep preview framing and hardware permissions available, and do not claim script-injection protection until hydration and hosted scripts share a per-request nonce.
- Bulk multicall scans execute in browser event handlers through the existing protected RPC relay; this removes server-side loopback URLs without exposing provider credentials.
- Payment QR parsing validates network intent before filling recipient fields, and bridge transaction links must match the configured destination explorer; external data must not silently redirect payment intent.
- Sweep stablecoin estimates match curated chain contracts and decimals, never a custom token's display symbol; matching names are not evidence of dollar value.
- Signing-panel props carry on-demand key callbacks containing only session identity and public address/index, never a derived private key or secret closure; obtain software keys per signature and reject stale sessions before signing.
- HME Vault sessions retain only EVM pairing identity and recognized capabilities; native Disperse top-ups require the advertised capability, pinned contract, chains 1/56/8453, 1–50 validated payouts, locally rebuilt calldata and bounded live gas. Other contract calls remain disabled, and every signed reply must match the intent and paired sender before broadcast; this permits reviewed bulk funding without blind signing.
- A waiting Vault request belongs to the session that created it: locking, auto-locking or re-pairing cancels it and releases its reserved payment number, and a signed reply is broadcast only while that session is still current, so a stale QR can never move funds from a session that no longer exists.
- Every wallet transaction routed through the shared send helper supplies its own chain fee fields and meets the chain's fee floor, so no payment path can sign with a missing or below-floor fee.
- Vault bulk gas uses a rounded-up 10% reserve over live estimates without clamping to signer bounds; typed funding shortfalls carry the actual fee-inclusive deficit to the source funding QR so insufficient balances cannot reach signing.

- Idle auto-lock extends to a fixed longer cap only while a Vault request is pending; hidden-tab and page-exit locks never pause, so long phone reviews survive without leaving an unattended wallet open indefinitely.
- Vault plain-coin intents use fixed 21,000 gas, so the wallet refuses recipients with contract code before reserving a nonce; a reverted transfer would still cost fees.
- Pasted-key sweeps keep keys only in page memory (cleared on Forget or leaving), refuse contract destinations, skip addresses whose max fee is half or more of the balance, and re-check live balance before signing once; dust must not be burned on fees or sent where a plain payment can fail.
