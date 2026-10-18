import { describe, expect, test } from "bun:test";
import { assertLedgerAddress, ledgerAddressPath } from "./ledger-path";

describe("Ledger selected account", () => {
  test("uses Ledger Live account 4 rather than account 0", () => {
    expect(ledgerAddressPath(4, 0)).toBe("44'/60'/4'/0/0");
  });
  test("preserves receiving address index", () => {
    expect(ledgerAddressPath(0, 3)).toBe("44'/60'/0'/0/3");
  });
  test("rejects signed-negative account indices", () => {
    expect(() => ledgerAddressPath(-4294967292, 0)).toThrow("Invalid Ledger");
  });
  test("blocks operations when device address differs from selected address", () => {
    expect(() => assertLedgerAddress("0x0bA3f14aa344bbd0F14Dba75837fA47b205bF693", "0xe061b733cfc13a2509c43b6a8df4c1f7baaa7069")).toThrow("Nothing was sent");
  });
  test("accepts matching addresses regardless of letter case", () => {
    expect(() => assertLedgerAddress("0x0bA3f14aa344bbd0F14Dba75837fA47b205bF693", "0x0ba3f14aa344bbd0f14dba75837fa47b205bf693")).not.toThrow();
  });
});