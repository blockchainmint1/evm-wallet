export const IDLE_LOCK_MS = 5 * 60_000;
export const HIDDEN_LOCK_MS = 2 * 60_000;
/** Longest idle time allowed while an HME Vault request waits on the phone. */
export const PENDING_IDLE_LOCK_MS = 15 * 60_000;

/**
 * `isWaiting` reports a pending Vault request: the idle lock then waits up to
 * PENDING_IDLE_LOCK_MS instead of IDLE_LOCK_MS. Hidden-tab and page-exit locks
 * are never paused.
 */
export function startAutoLock(target: Window, doc: Document, lock: () => void, isWaiting: () => boolean = () => false) {
  let extended = false;
  const fire = () => {
    if (!extended && isWaiting()) {
      extended = true;
      idle = target.setTimeout(fire, PENDING_IDLE_LOCK_MS - IDLE_LOCK_MS);
      return;
    }
    lock();
  };
  let idle = target.setTimeout(fire, IDLE_LOCK_MS);
  let hidden: number | undefined;
  let hiddenAt: number | undefined;
  const activity = () => {
    if (doc.hidden) return;
    target.clearTimeout(idle);
    extended = false;
    idle = target.setTimeout(fire, IDLE_LOCK_MS);
  };
  const visibility = () => {
    if (doc.hidden) {
      hiddenAt = Date.now();
      hidden = target.setTimeout(lock, HIDDEN_LOCK_MS);
    } else {
      if (hiddenAt !== undefined && Date.now() - hiddenAt >= HIDDEN_LOCK_MS) lock();
      target.clearTimeout(hidden);
      hiddenAt = undefined;
    }
  };
  const events = ["pointerdown", "keydown", "scroll", "touchstart"];
  events.forEach(event => target.addEventListener(event, activity, { passive: true }));
  doc.addEventListener("visibilitychange", visibility);
  target.addEventListener("pagehide", lock);
  if (doc.hidden) visibility();
  return () => {
    target.clearTimeout(idle);
    target.clearTimeout(hidden);
    events.forEach(event => target.removeEventListener(event, activity));
    doc.removeEventListener("visibilitychange", visibility);
    target.removeEventListener("pagehide", lock);
  };
}