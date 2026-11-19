import { test } from "node:test";
import assert from "node:assert/strict";
import { checkVaultBulkFeeCeiling } from "./bulk";

// Vault limit: per-payment ceiling + per-recipient allowance (HME Vault evm.ts).
test("50-recipient Ethereum top-up: 0.045 ETH passes, one wei more is refused before the QR", () => {
  const limit = 20_000_000_000_000_000n + 500_000_000_000_000n * 50n;
  assert.equal(limit, 45_000_000_000_000_000n);
  checkVaultBulkFeeCeiling(1, 50, limit, "ETH");
  assert.throws(() => checkVaultBulkFeeCeiling(1, 50, limit + 1n, "ETH"), /above HME Vault's limit of 0.045 ETH/);
});

test("Base allowance is 0.002 ETH + 0.00005 ETH per recipient", () => {
  checkVaultBulkFeeCeiling(8453, 10, 2_500_000_000_000_000n, "ETH");
  assert.throws(() => checkVaultBulkFeeCeiling(8453, 10, 2_500_000_000_000_001n, "ETH"));
});
