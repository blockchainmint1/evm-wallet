import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ZeroAddress } from "ethers";
import { assertExpiryWindow, crossCheckPayout } from "./thorchain.server";
import { THOR_ASSETS, THOR_ROUTERS, assertQuoteFresh, assertQuoteMatches, buildSwapMemo, thorDepositRequest, thorRouter, toThorUnits, validateSwapMemo, type ThorQuote } from "./thorchain";

const expect = (v: unknown) => ({ toBe: (e: unknown) => assert.equal(v, e), toThrow: () => assert.throws(v as () => unknown), not: { toThrow: () => assert.doesNotThrow(v as () => unknown) } });
const me = "0x9B727ee6275BCc0Fc927E12336006AC0E15c6436";
const other = "0x1111111111111111111111111111111111111111";
const usdcEth = THOR_ASSETS["usdc-eth"];

function quote(over: Partial<ThorQuote> = {}): ThorQuote {
  const minimumOut = "49301000000";
  return {
    from: "usdc-base", to: "usdc-eth", rawIn: "500000000", amountIn: "50000000000", sender: me, destination: me,
    inbound: "0x2222222222222222222222222222222222222222", router: THOR_ROUTERS.base,
    memo: buildSwapMemo(usdcEth, me, minimumOut), expiry: Math.floor(Date.now() / 1000) + 900,
    expectedOut: "49798892800", minimumOut, feeOut: "131071100", feeBps: 26, seconds: 48, toleranceBps: 100, quotedAt: Date.now(), ...over,
  };
}
const intent = { from: "usdc-base" as const, to: "usdc-eth" as const, rawIn: "500000000", sender: me, destination: me };

describe("THORChain memo checks", () => {
  test("accepts a memo protecting at least 99% of expected payout", () => {
    expect(validateSwapMemo(`=:ETH.USDC:${me}:49301000000/1/0`, usdcEth, me, "49798892800", 100)).toBe("49301000000");
  });
  test("rejects a different payout wallet", () => {
    expect(() => validateSwapMemo(`=:ETH.USDC:${other}:49301000000/1/0`, usdcEth, me, "49798892800", 100)).toThrow();
  });
  test("rejects a minimum below the 1% protection", () => {
    expect(() => validateSwapMemo(`=:ETH.USDC:${me}:49000000000/1/0`, usdcEth, me, "49798892800", 100)).toThrow();
  });
  test("rejects affiliate or extra memo fields", () => {
    expect(() => validateSwapMemo(`=:ETH.USDC:${me}:49301000000/1/0:t:30`, usdcEth, me, "49798892800", 100)).toThrow();
  });
  test("rejects a different coin", () => {
    expect(() => validateSwapMemo(`=:ETH.USDT:${me}:49301000000/1/0`, usdcEth, me, "49798892800", 100)).toThrow();
  });
});

describe("THORChain amounts and signing", () => {
  test("converts 6- and 18-decimal amounts exactly", () => {
    expect(toThorUnits(500_000_000n, 6)).toBe("50000000000");
    expect(toThorUnits(10n ** 18n, 18)).toBe("100000000");
    expect(() => toThorUnits(1n, 18)).toThrow();
  });
  test("deposit goes to the pinned router with the exact amount, vault and memo", () => {
    const q = quote();
    const req = thorDepositRequest(q);
    expect(req.to).toBe(THOR_ROUTERS.base);
    expect(req.value).toBe(0n);
    const args = thorRouter.decodeFunctionData("depositWithExpiry", req.data);
    expect(args[0]).toBe(q.inbound);
    expect(args[1]).toBe(THOR_ASSETS["usdc-base"].contract);
    expect(args[2]).toBe(500_000_000n);
    expect(args[3]).toBe(q.memo);
  });
  test("native deposits send exactly the swapped amount as value", () => {
    const q = quote({ from: "base-eth", rawIn: "10000000000000000", amountIn: "1000000" });
    const req = thorDepositRequest(q);
    expect(req.value).toBe(10n ** 16n);
    expect(thorRouter.decodeFunctionData("depositWithExpiry", req.data)[1]).toBe(ZeroAddress);
  });
  test("refuses stale or expiring quotes", () => {
    expect(() => assertQuoteFresh(quote({ quotedAt: Date.now() - 121_000 }))).toThrow();
    expect(() => assertQuoteFresh(quote({ expiry: Math.floor(Date.now() / 1000) + 30 }))).toThrow();
  });
  test("refuses quotes that change router, recipient, amount or instruction", () => {
    expect(() => assertQuoteMatches(quote(), intent)).not.toThrow();
    expect(() => assertQuoteMatches(quote({ router: other }), intent)).toThrow();
    expect(() => assertQuoteMatches(quote({ destination: other }), intent)).toThrow();
    expect(() => assertQuoteMatches(quote({ rawIn: "600000000", amountIn: "60000000000" }), intent)).toThrow();
    expect(() => assertQuoteMatches(quote({ memo: `=:ETH.USDC:${other}:49301000000/1/0` }), intent)).toThrow();
  });
});

describe("v1.12.1 quote safeguards", () => {
  test("keeps the lower of two close payouts", () => { assert.equal(crossCheckPayout("1000000", "995000"), "995000"); });
  test("refuses payouts more than 1% apart", () => { assert.throws(() => crossCheckPayout("1000000", "980000")); });
  test("refuses a missing second payout", () => { assert.throws(() => crossCheckPayout("1000000", undefined)); });
  test("refuses expiry beyond 20 minutes", () => { const now = 1_000_000_000_000; assert.throws(() => assertExpiryWindow(now / 1000 + 21 * 60, now)); assert.doesNotThrow(() => assertExpiryWindow(now / 1000 + 15 * 60, now)); });
});
