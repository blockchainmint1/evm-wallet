# Architecture rules

- Ledger operations must receive both selected account and receiving-address indices and verify the device address against the selected address before signing; this prevents displayed and signing accounts from diverging.
- Payment paths sign once and recover uncertain broadcasts only by the original signed hash; never increment a nonce to retry a payment because it may already have been accepted.
- RPC relays share bounded JSON-RPC validation and same-origin browser restrictions; reject administrative methods and never expose upstream credential-bearing errors.
- Swap and bridge signing validates quote intent and calldata against independently verified LI.FI implementations and reviews the exact refreshed quote before approval; unsupported implementations and opaque destination calls fail closed.
- Version encrypted wallet wrappers and retain legacy decryption; migrate only after successful decryption and payload parsing, preserving existing passwords to prevent lockout.
- Mount session expiry at the shared root and unmount unlocked wallet panels when locked; this prevents conditional-hook failures and removes panel-held keys from the mounted tree.
- Apply document security headers centrally to success and branded error responses; keep preview framing and hardware permissions available, and do not claim script-injection protection until hydration and hosted scripts share a per-request nonce.
- Bulk multicall scans execute in browser event handlers through the existing protected RPC relay; this removes server-side loopback URLs without exposing provider credentials.
- Payment QR parsing validates network intent before filling recipient fields, and bridge transaction links must match the configured destination explorer; external data must not silently redirect payment intent.
- Sweep stablecoin estimates match curated chain contracts and decimals, never a custom token's display symbol; matching names are not evidence of dollar value.
- Signing-panel props carry on-demand key callbacks containing only session identity and public address/index, never a derived private key or secret closure; obtain software keys per signature and reject stale sessions before signing.