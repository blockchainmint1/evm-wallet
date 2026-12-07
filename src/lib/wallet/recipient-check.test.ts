import { test } from "node:test";
import assert from "node:assert/strict";
import { assertNativeBridgeRecipient } from "./recipient-check";

test("native-coin bridge refuses a contract recipient and accepts a regular wallet", () => {
  assert.throws(() => assertNativeBridgeRecipient("0x6080604052", "Base"), /smart contract on Base/);
  assert.throws(() => assertNativeBridgeRecipient("0xef0100" + "11".repeat(20), "Base"), /smart contract/);
  assert.doesNotThrow(() => assertNativeBridgeRecipient("0x", "Base"));
});
