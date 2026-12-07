import { startAutoLock } from "./auto-lock";

/**
 * Pasted private keys follow the wallet's own locks: forgotten after the idle
 * interval, after the hidden-tab interval, on page exit, and whenever the
 * wallet session locks. `onWalletLock` subscribes to the wallet locking and
 * returns its unsubscribe.
 */
export function watchKeyExpiry(
  target: Window,
  doc: Document,
  onWalletLock: (forget: () => void) => () => void,
  forget: () => void,
) {
  const stopTimers = startAutoLock(target, doc, forget);
  const stopLock = onWalletLock(forget);
  return () => { stopTimers(); stopLock(); };
}
