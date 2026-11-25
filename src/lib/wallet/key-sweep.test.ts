import { test } from "node:test";
import assert from "node:assert/strict";
import { planNativeSweep } from "./key-sweep";

test("sends balance minus fee at max price", () => {
  assert.deepEqual(planNativeSweep(1_000_000n * 21_000n, 1_000n), { ok: true, send: 999_000n * 21_000n, fee: 21_000_000n });
});
test("skips when fee is half or more of balance", () => {
  assert.equal(planNativeSweep(42_000n, 1n).ok, false);
  assert.equal(planNativeSweep(42_001n, 1n).ok, true);
});
test("skips empty balance and unknown fee", () => {
  assert.equal(planNativeSweep(0n, 1n).ok, false);
  assert.equal(planNativeSweep(10n ** 18n, 0n).ok, false);
});
