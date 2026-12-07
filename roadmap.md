# Focused wallet safety release

## LI.FI alongside THORChain
- [x] Restore reviewed LI.FI Swap and Bridge with route/calldata verification and exact approvals.
- [x] Add a provider choice, keep THORChain available, and restore Polygon through LI.FI only.
- [x] Test live quotes and desktop/mobile flows; update disclosures and prepare an auditor handoff.
- [ ] Independent review plus a small funded swap/bridge before publishing (requires auditor and owner's authorized funds/device).

## Vault bulk top-ups
- [x] Apply approved B1–B3 fixes; 122 tests pass, 50-recipient signing and fee-shortfall QR verified; supply complete source and missing v1.13.3 diff.
- [x] Connect capability-gated native Disperse top-ups, preserving legacy and unsupported-chain transfers.
- [x] Test matching signed replies, limits, cancellation and browser flow; provide auditor handoff.
- [x] Independent v1.14.0 wallet and three-network contract review received; B1–B3 addressed in preview.
- [ ] Review v1.14.1 changes and complete funded phone round trip, receipt, re-scan/sweep and revert checks (requires auditor, updated Vault APK and authorized funds).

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

Remaining audit work: strict nonce-based script policy needs coordinated hosting-script compatibility. Signing-panel derived keys are now obtained per action, but the unlocked recovery phrase/imported key remains in the session store and scan-panel secret props; complete memory isolation is not claimed. Published reporting sends messages/stacks to the same-origin hosted event endpoint; downstream handling remains unverified. Replacing credentials requires provider-issued replacements; hardware and funded-signing verification require the user's device or authorized funds.

## Published follow-up
- [x] Confirm v1.11.2 is published on the primary domain.
- [x] Remove cached derived private keys from signing-panel props and reject stale/locked key access.
- [x] Inspect published reporting scripts and correct privacy details where hosting changes behavior.
- [x] Test message signing, locked-session access and regression rules; 75 tests pass, save v1.11.3.

Hardware signing and funded on-chain completion cannot be exercised without the owner's Ledger or an authorized funded test wallet. Browser review checks used a disposable wallet and simulated balances; no funds were sent. Rate limiting is deferred because the platform has no standard primitive.

## THORChain switch (v1.12.0)
- [x] Replace LI.FI Swap and Bridge with native THORChain routes (Ethereum, Base, BNB Smart Chain); remove LI.FI code.
- [x] Pinned routers, two-server vault check, wallet-built memo with 1% after-fee floor, exact approvals; 10 new tests.
- [ ] First real swap with funds and a Ledger confirmation (needs the owner's device and funds).

## HME Vault (v1.13.x)
- [x] Pair Vault by QR (EVM key only), scan/sweep its addresses, sign sends/sweeps/top-ups by QR
- [x] Add animated-QR part dots, direct part selection, and per-part scan progress
- [x] Guide Vault gas funding and sweeping with clear per-address signing progress
- [x] Test and browser-verify the updated Vault flow; save an auditor review packet
- [ ] Real Vault phone round trip with a small amount (needs the owner's device)
- [ ] Vault THORChain swaps (needs memo `/1/1` alignment and approval support in Vault)

## Live site
- [x] Alchemy 502 on live: relay used a redirect setting the host rejects (fix needs publish to confirm)

## Vault audit fixes (v1.13.2)
- [x] Cancel a waiting Vault payment when the session ends; never resurrect it after re-pairing (V1)
- [x] Release the reserved payment number when a broadcast fails or a request is cancelled (V2)
- [x] Supply chain fee fields centrally so swap/bridge cannot sign below the fee floor (V3)
- [x] Refuse a second waiting payment instead of dropping the first (V4)
- [x] Warn that approving on the Vault is final, before and after approval (V6)
- [x] Show token amounts readably with the raw value underneath (V7)
- [x] Re-check sweep amounts against live fees and report the most that fits (V8)
- [x] 95 tests pass, typecheck clean, browser-verified pairing, signing dialog, lock cleanup and fee guard
- [ ] Pairing fingerprint confirmation (V5) — the owner declined this change
- [ ] Real Vault phone round trip with a small amount (needs the owner's device)

## Home page identity
- [x] Home page tab and share titles say EVM Wallet, not Vault
- [x] Home page description and intro line list Zero Chill alongside Ethereum, BSC and Base
- [ ] Publish so evm.honest.money serves the new titles (awaits audit and phone test)

## Vault batch sweep
- [x] Spec v3 written with all auditor corrections (25-item cap, own/external destination label, base64 reply, fingerprint self-check, destination checksum before labelling)
- [x] Auditor signed off v1.14.2 (idle-lock extension, contract-recipient refusal) and approved the spec direction
- [x] v1.13.3 and v1.14.1 diffs delivered to auditor for closeout (in evm-wallet-review-v1.14.1.zip)
- [x] Vault team built `sweep-batch` (APK 0.1.202611171732, 442 tests); the website APK swap still waits on the owner's device checklist
- [x] Wallet-side batch sweep in v1.15.0 preview: capability-gated, older Vaults keep one-at-a-time; 148 tests pass
- [ ] Funded phone round trip with the batch sweep (needs the owner's Vault phone and small balances)
- [x] v1.16.1: reviewer LI.FI packet points P1/P3/P4 fixed and P2 notice added; 184 tests pass. Open: server request limit (P5), funded swap/bridge, auditor code review.

## Pasted-key sweep and v1.16.1 audit (v1.16.2)
- [x] Pasted-key scan and native-coin sweep on the balance scanner (built before v1.16.0; disclosed late, in v1.16.2)
- [x] Forget pasted keys on idle, hidden tab, page exit and wallet lock; import-page warning above the box; review pop-up before sending
- [x] L1 CCTP refund wallet checked on every route; L3 native-coin bridge refuses contract recipients
- [x] Public install script removes the private helper from devDependencies
- [ ] Excluding the scanner page from visitor/error reporting: hosting has no per-page switch; only site-wide settings exist (owner decision)
- [ ] Server request limit (P5), funded LI.FI swap/bridge incl. token approval and an aged route, funded key sweep, auditor sign-off
- [x] Owner decision (2026-12-07): visitor analytics and click tracking turned off site-wide, per auditor recommendation; privacy page updated

## Confirmation-wait error (v1.16.3)
- [x] Request filter accepts the full-block lookup used while waiting for a confirmation
- [x] Server-side record of refused lookup names (auditor follow-up)
- [x] Publish v1.16.3 to the live site (owner asked 2026-12-07)
- [ ] Owner: retry a small token bridge on the live site
