import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startAutoLock, IDLE_LOCK_MS, HIDDEN_LOCK_MS } from './auto-lock';

function harness() {
  const target = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden: false });
  let id = 0, locks = 0;
  const timers = new Map<number, {cb: () => void; ms: number}>();
  Object.assign(target, {
    setTimeout: (cb: () => void, ms: number) => {timers.set(++id,{cb,ms}); return id;},
    clearTimeout: (n: number) => timers.delete(n),
  });
  const cleanup = startAutoLock(target as unknown as Window, doc as unknown as Document, () => locks++);
  return {target,doc,timers,cleanup, locks: () => locks};
}

test('idle timeout locks at exactly five minutes', () => {
  const h = harness();
  assert.equal(IDLE_LOCK_MS, 300_000);
  const timer = [...h.timers.values()].find(t => t.ms === 300_000);
  assert.ok(timer); timer.cb(); assert.equal(h.locks(),1); h.cleanup();
});
test('real user activity resets the idle timer', () => {
  const h=harness(); const first=[...h.timers.keys()][0];
  h.target.dispatchEvent(new Event('keydown'));
  assert.equal(h.timers.has(first),false); assert.equal(h.timers.size,1); h.cleanup();
});
test('hidden tab locks at exactly two minutes', () => {
  const h=harness(); h.doc.hidden=true; h.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(HIDDEN_LOCK_MS,120_000);
  const timer=[...h.timers.values()].find(t => t.ms===120_000);
  assert.ok(timer); timer.cb(); assert.equal(h.locks(),1); h.cleanup();
});
test('quick return cancels the background lock', () => {
  const h=harness(); h.doc.hidden=true; h.doc.dispatchEvent(new Event('visibilitychange'));
  h.doc.hidden=false; h.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal([...h.timers.values()].some(t=>t.ms===120_000),false); h.cleanup();
});
test('page exit clears the active session immediately', () => {
  const h=harness(); h.target.dispatchEvent(new Event('pagehide')); assert.equal(h.locks(),1); h.cleanup();
});
test('cleanup removes all expiry timers and event listeners', () => {
  const h=harness(); h.cleanup(); h.target.dispatchEvent(new Event('pagehide'));
  h.target.dispatchEvent(new Event('keydown')); assert.equal(h.locks(),0); assert.equal(h.timers.size,0);
});
