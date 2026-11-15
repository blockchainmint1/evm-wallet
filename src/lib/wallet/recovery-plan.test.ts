import { test } from "node:test";
import assert from "node:assert/strict";
import type { TokenInfo } from "./chains";
import { buildSweepPlan, recoveryGasCost, sweepFundingShortfall, vaultFundingRequirement } from "./recovery-plan";

const usdc = { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", symbol: "USDC" } as TokenInfo;
const usdt = { address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", symbol: "USDT" } as TokenInfo;
const row = (index: number, native: bigint, tokens: TokenInfo[] = []) => ({
  index,
  address: `0x${String(index).padStart(40, "0")}`,
  native: { raw: native },
  tokens: tokens.map((token) => ({ token })),
});

test("three Vault top-ups reserve exactly three network fees in addition to the sent total", () => {
  assert.equal(vaultFundingRequirement(6_000n, 3n, 3), 6_009n);
});

test("two token sweeps costing 3 and 4 plus a 2-unit native sweep need exactly 9 gas units", () => {
  assert.equal(recoveryGasCost([3n, 4n], 2n), 9n);
});

test("an address with 2 gas units and a 3-unit top-up is still 5 units short of a 10-unit token sweep", () => {
  assert.equal(sweepFundingShortfall(2n, 3n, 10n), 5n);
  assert.equal(sweepFundingShortfall(2n, 8n, 10n), 0n);
});

test("sweep plan moves every included token before native coins", () => {
  const jobs = buildSweepPlan([row(1, 100n, [usdc]), row(2, 200n, [usdt])], {
    destination: "0x9999999999999999999999999999999999999999",
    hideNative: false,
    includeToken: () => true,
  });
  assert.deepEqual(jobs.map((job) => [job.row.index, job.asset === "native" ? "native" : job.asset.symbol]), [[1, "USDC"], [2, "USDT"], [1, "native"], [2, "native"]]);
});

test("sweep plan never spends the funding source or sends an address to itself", () => {
  const destination = row(2, 200n, [usdt]);
  const jobs = buildSweepPlan([row(0, 500n, [usdc]), row(1, 100n, [usdc]), destination], {
    destination: destination.address,
    hideNative: false,
    includeToken: () => true,
  });
  assert.deepEqual(jobs.map((job) => job.row.index), [1, 1]);
});

test("hiding native coins leaves token jobs but no native jobs", () => {
  const jobs = buildSweepPlan([row(1, 100n, [usdc]), row(2, 200n)], {
    destination: "0x9999999999999999999999999999999999999999",
    hideNative: true,
    includeToken: () => true,
  });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].asset, usdc);
});
