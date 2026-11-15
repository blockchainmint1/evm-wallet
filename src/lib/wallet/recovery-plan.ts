import type { TokenInfo } from "./chains";

type RecoveryRow = {
  index: number;
  address: string;
  native: { raw: bigint };
  tokens: { token: TokenInfo }[];
};

/** Vault cannot batch contract calls: reserve one network fee per plain payment. */
export function vaultFundingRequirement(total: bigint, perTransferFee: bigint, payments: number): bigint {
  if (total < 0n || perTransferFee < 0n || !Number.isSafeInteger(payments) || payments < 1) {
    throw new Error("Invalid funding plan.");
  }
  return total + perTransferFee * BigInt(payments);
}

/** Gas for every token at one address plus the final native-coin sweep. */
export function recoveryGasCost(tokenSweepCosts: bigint[], nativeSweepCost: bigint): bigint {
  if (nativeSweepCost < 0n || tokenSweepCosts.some((cost) => cost < 0n)) throw new Error("Invalid sweep gas estimate.");
  return tokenSweepCosts.reduce((total, cost) => total + cost, nativeSweepCost);
}

/** Amount still missing for a sweep after its existing balance and planned top-up. */
export function sweepFundingShortfall(currentNative: bigint, topUp: bigint, requiredCost: bigint): bigint {
  if (currentNative < 0n || topUp < 0n || requiredCost < 0n) throw new Error("Invalid gas funding amount.");
  const covered = currentNative + topUp;
  return covered >= requiredCost ? 0n : requiredCost - covered;
}

/** Tokens move before native coins so the gas needed for token transfers is not swept first. */
export function buildSweepPlan<Row extends RecoveryRow>(
  rows: Row[],
  options: {
    destination: string;
    hideNative: boolean;
    includeToken: (token: TokenInfo, row: Row) => boolean;
    fundingSourceIndex?: number;
  },
): { row: Row; asset: "native" | TokenInfo }[] {
  const destination = options.destination.toLowerCase();
  const sourceIndex = options.fundingSourceIndex ?? 0;
  const eligible = rows.filter((row) => row.index !== sourceIndex && row.address.toLowerCase() !== destination);
  const jobs: { row: Row; asset: "native" | TokenInfo }[] = [];
  for (const row of eligible) {
    for (const { token } of row.tokens) if (options.includeToken(token, row)) jobs.push({ row, asset: token });
  }
  if (!options.hideNative) {
    for (const row of eligible) if (row.native.raw > 0n) jobs.push({ row, asset: "native" });
  }
  return jobs;
}
