# Focused wallet safety release

- [ ] Prevent automatic duplicate-payment retries and test broadcast uncertainty.
- [ ] Restrict both RPC relays to bounded, validated wallet requests without wildcard cross-site access.
- [ ] Validate swap/bridge instructions and review the exact refreshed offer before signing.
- [ ] Disable browser text assistance for recovery phrases.
- [ ] Run regression tests, verify preview flows, update version and changelog, and save changes.
- [ ] Rotate upstream credentials after the protected release is published (requires provider-issued credentials).

Hardware signing cannot be exercised without Bobby's Ledger. Rate limiting is deferred because the platform has no standard primitive.
