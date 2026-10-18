import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { HDKey } from "@scure/bip32";
import { getLedgerAccountIndexFromXpub } from "./ledger";
import { assertLedgerAddress, ledgerAddressPath } from "./ledger-path";

describe("Ledger selected account", () => {
  test("decodes hardened account 4 from an xpub without signed overflow", () => {
    const xpub = HDKey.fromMasterSeed(new Uint8Array(32).fill(1)).derive("m/44'/60'/4'").publicExtendedKey;
    assert.equal(getLedgerAccountIndexFromXpub(xpub), 4);
  });
  test("uses Ledger Live account 4 rather than account 0", () => {
    assert.equal(ledgerAddressPath(4, 0), "44'/60'/4'/0/0");
  });
  test("preserves receiving address index", () => {
    assert.equal(ledgerAddressPath(0, 3), "44'/60'/0'/0/3");
  });
  test("rejects signed-negative account indices", () => {
    assert.throws(() => ledgerAddressPath(-4294967292, 0), /Invalid Ledger/);
  });
  test("blocks operations when device address differs from selected address", () => {
    assert.throws(() => assertLedgerAddress("0x0bA3f14aa344bbd0F14Dba75837fA47b205bF693", "0xe061b733cfc13a2509c43b6a8df4c1f7baaa7069"), /Nothing was sent/);
  });
  test("accepts matching addresses regardless of letter case", () => {
    assert.doesNotThrow(() => assertLedgerAddress("0x0bA3f14aa344bbd0F14Dba75837fA47b205bF693", "0x0ba3f14aa344bbd0f14dba75837fa47b205bf693"));
  });
});