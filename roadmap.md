# Focused wallet safety release

- [x] Prevent automatic duplicate-payment retries and test broadcast uncertainty.
- [x] Restrict both RPC relays to bounded, validated wallet requests without wildcard cross-site access.
- [x] Validate swap/bridge instructions and review the exact refreshed offer before signing.
- [x] Disable browser text assistance for recovery phrases.
- [x] Run 37 regression tests, verify live quote inspection and desktop/mobile review cancellation, update version and changelog, and save changes.
- [ ] Rotate upstream credentials after the protected release is published (requires provider-issued credentials).

## Follow-up safety release
- [x] Upgrade password encryption with backward-compatible migration and local strength feedback.
- [x] Auto-lock after five minutes idle or two minutes hidden, and on page exit.
- [x] Correct privacy and API disclosures against current services and hosted analytics settings.
- [x] Verify password migration and browser unlock/lock flows; update version and save changes.
- [x] Add baseline HTML protections preserving preview framing, camera and Ledger permissions.

## Remaining audit safeguards
- [x] Limit Multi-Send approvals to the exact batch amount.
- [x] Block QR payment requests for another network and unsupported contract calls.
- [x] Restrict bridge status links to the selected destination explorer.
- [x] Preserve Ledger Bluetooth/USB transport when reconnecting.
- [x] Identify sweep stablecoins by configured contract and decimals, not custom-token symbols.
- [x] Fix bulk scans through the browser's protected relay, including Polygon; 69 tests pass and live reads return real balances on all four networks.

Remaining audit work: strict nonce-based script policy needs coordinated hosting-script compatibility, signing-key lifetime needs a separate signing-flow pass, and production error-reporting review remains. These are not claimed complete by v1.11.2. Replacing credentials requires provider-issued replacements; hardware and funded-signing verification require the user's device or authorized funds.

Hardware signing and funded on-chain completion cannot be exercised without Bobby's Ledger or an authorized funded test wallet. Browser review checks used a disposable wallet and simulated balances; no funds were sent. Rate limiting is deferred because the platform has no standard primitive.
