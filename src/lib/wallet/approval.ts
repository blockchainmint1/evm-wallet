export function exactBatchApproval(total: bigint): bigint {
  if (total <= 0n) throw new Error("Nothing to approve");
  return total;
}