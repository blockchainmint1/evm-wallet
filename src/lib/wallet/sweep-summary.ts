/**
 * One honest line about a sweep that finished, stopped, or hit trouble.
 * A withdrawn Vault request was never signed, so it must not be reported as
 * something to go check on the explorer.
 */
export function sweepSummary(ok: number, total: number, failed: number, stopped: number) {
  if (failed === 0 && stopped === 0) return `Finished: ${ok} of ${total} balances broadcast.`;
  if (failed === 0) return `Stopped: ${ok} of ${total} sent. The other ${stopped} were never signed, so nothing was sent for them.`;
  const review = `Finished: ${ok} broadcast, ${failed} need review. Check the errors and explorer before retrying anything.`;
  return stopped > 0 ? `${review} ${stopped} were never signed.` : review;
}
