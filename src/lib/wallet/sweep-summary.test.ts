import { test } from "node:test";
import assert from "node:assert/strict";
import { sweepSummary } from "./sweep-summary";

test("a fully swept batch says every balance was broadcast", () => {
  assert.equal(sweepSummary(6, 6, 0, 0), "Finished: 6 of 6 balances broadcast.");
});

test("a cancelled sweep is reported as never signed, not as something to go check", () => {
  const line = sweepSummary(0, 10, 0, 10);
  assert.match(line, /never signed/);
  assert.equal(/explorer/i.test(line), false);
  assert.equal(/need review/i.test(line), false);
});

test("an unconfirmed payment still tells the user to check the explorer", () => {
  const line = sweepSummary(3, 5, 2, 0);
  assert.match(line, /2 need review/);
  assert.match(line, /explorer/i);
});

test("a stopped sweep with trouble keeps both facts apart", () => {
  const line = sweepSummary(2, 8, 1, 5);
  assert.match(line, /1 need review/);
  assert.match(line, /5 were never signed/);
});
