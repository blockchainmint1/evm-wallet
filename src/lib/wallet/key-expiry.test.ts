import { test } from "node:test";
import assert from "node:assert/strict";
import { watchKeyExpiry } from "./key-expiry";
import { IDLE_LOCK_MS, HIDDEN_LOCK_MS } from "./auto-lock";

function harness() {
  const target = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden: false });
  let id = 0, forgets = 0;
  const timers = new Map<number, { cb: () => void; ms: number }>();
  Object.assign(target, {
    setTimeout: (cb: () => void, ms: number) => { timers.set(++id, { cb, ms }); return id; },
    clearTimeout: (n: number) => timers.delete(n),
  });
  let walletLock: (() => void) | null = null;
  const stop = watchKeyExpiry(target as unknown as Window, doc as unknown as Document,
    (cb) => { walletLock = cb; return () => { walletLock = null; }; }, () => forgets++);
  return { target, doc, timers, stop, forgets: () => forgets, lockWallet: () => walletLock?.(), subscribed: () => walletLock !== null };
}

test("pasted keys are forgotten after five idle minutes", () => {
  const h = harness();
  const timer = [...h.timers.values()].find(t => t.ms === IDLE_LOCK_MS);
  assert.equal(IDLE_LOCK_MS, 300_000); assert.ok(timer);
  timer.cb(); assert.equal(h.forgets(), 1); h.stop();
});
test("pasted keys are forgotten after two minutes in a hidden tab", () => {
  const h = harness(); h.doc.hidden = true; h.doc.dispatchEvent(new Event("visibilitychange"));
  const timer = [...h.timers.values()].find(t => t.ms === HIDDEN_LOCK_MS);
  assert.equal(HIDDEN_LOCK_MS, 120_000); assert.ok(timer);
  timer.cb(); assert.equal(h.forgets(), 1); h.stop();
});
test("pasted keys are forgotten on page exit and when the wallet locks", () => {
  const h = harness();
  h.target.dispatchEvent(new Event("pagehide")); assert.equal(h.forgets(), 1);
  h.lockWallet(); assert.equal(h.forgets(), 2);
  h.stop(); assert.equal(h.subscribed(), false); assert.equal(h.timers.size, 0);
});
