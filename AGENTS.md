# Architecture rules

- Ledger operations must receive both selected account and receiving-address indices and verify the device address against the selected address before signing; this prevents displayed and signing accounts from diverging.
- Payment paths sign once and recover uncertain broadcasts only by the original signed hash; never increment a nonce to retry a payment because it may already have been accepted.
- RPC relays share bounded JSON-RPC validation and same-origin browser restrictions; reject administrative methods and never expose upstream credential-bearing errors.
- Swap and bridge signing validates quote intent and calldata against independently verified LI.FI implementations and reviews the exact refreshed quote before approval; unsupported implementations and opaque destination calls fail closed.