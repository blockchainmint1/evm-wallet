# Focused wallet safety release

- [x] Prevent automatic duplicate-payment retries and test broadcast uncertainty.
- [x] Restrict both RPC relays to bounded, validated wallet requests without wildcard cross-site access.
- [x] Validate swap/bridge instructions and review the exact refreshed offer before signing.
- [x] Disable browser text assistance for recovery phrases.
- [x] Run 37 regression tests, verify live quote inspection and desktop/mobile review cancellation, update version and changelog, and save changes.
- [ ] Rotate upstream credentials after the protected release is published (requires provider-issued credentials).

Hardware signing and funded on-chain completion cannot be exercised without Bobby's Ledger or an authorized funded test wallet. Browser review checks used a disposable wallet and simulated balances; no funds were sent. Rate limiting is deferred because the platform has no standard primitive.
