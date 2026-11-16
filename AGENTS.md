# Architecture rules

- Ledger operations must receive both selected account and receiving-address indices and verify the device address against the selected address before signing; this prevents displayed and signing accounts from diverging.
- Payment paths sign once and recover uncertain broadcasts only by the original signed hash; never increment a nonce to retry a payment because it may already have been accepted.
- RPC relays share bounded JSON-RPC validation and same-origin browser restrictions; reject administrative methods and never expose upstream credential-bearing errors.
- Swap and bridge route only through THORChain: pinned routers, a vault confirmed by two THORNode servers, wallet-rebuilt memos with an after-fee minimum, exact approvals, and re-review if a quote expires; a changed router or disagreeing vault fails closed because a wrong memo or vault is unrecoverable.
- Version encrypted wallet wrappers and retain legacy decryption; migrate only after successful decryption and payload parsing, preserving existing passwords to prevent lockout.
- Mount session expiry at the shared root and unmount unlocked wallet panels when locked; this prevents conditional-hook failures and removes panel-held keys from the mounted tree.
- Apply document security headers centrally to success and branded error responses; keep preview framing and hardware permissions available, and do not claim script-injection protection until hydration and hosted scripts share a per-request nonce.
- Bulk multicall scans execute in browser event handlers through the existing protected RPC relay; this removes server-side loopback URLs without exposing provider credentials.
- Payment QR parsing validates network intent before filling recipient fields, and bridge transaction links must match the configured destination explorer; external data must not silently redirect payment intent.
- Sweep stablecoin estimates match curated chain contracts and decimals, never a custom token's display symbol; matching names are not evidence of dollar value.
- Signing-panel props carry on-demand key callbacks containing only session identity and public address/index, never a derived private key or secret closure; obtain software keys per signature and reject stale sessions before signing.
- HME Vault sessions keep only the Vault's EVM fingerprint and account xpub in memory, send only `hm-evm-tx` native/ERC-20 transfer intents, and broadcast a reply only after it matches the intent field for field and recovers to the paired address; Vault refuses contract calls, so Vault-unsupported flows stay disabled rather than blind-forwarded.
- A waiting Vault request belongs to the session that created it: locking, auto-locking or re-pairing cancels it and releases its reserved payment number, and a signed reply is broadcast only while that session is still current, so a stale QR can never move funds from a session that no longer exists.
- Every wallet transaction routed through the shared send helper supplies its own chain fee fields and meets the chain's fee floor, so no payment path can sign with a missing or below-floor fee.
