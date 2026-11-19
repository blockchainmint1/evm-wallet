import { formatUnits } from "ethers";
import { CHAINS, type ChainId } from "../chains";
import { getProvider } from "../rpc";
import { getFeeFields } from "../fees";
import { reserveNonce, releaseNonce } from "../nonce";
import { broadcastSignedTransaction } from "../broadcast";
import { useWalletStore } from "../store";
import { vaultAddress, type VaultEvmPairing } from "./pairing";
import { buildVaultBulkIntent, intentCall, verifyVaultSigned } from "./intent";
import { askVault, useVaultRequest } from "./send";
import { SWEEP_FEE_CEILING_WEI } from "./batch-sweep";

export function supportsVaultBulk(pairing: VaultEvmPairing, chainId: ChainId) {
  return pairing.caps?.includes("native-disperse") === true && [1, 56, 8453].includes(CHAINS[chainId].chainId);
}

/** Round up a 10% reserve; never clamp an estimate to the Vault ceiling. */
export function bufferVaultBulkGas(estimate: bigint) {
  return (estimate * 110n + 99n) / 100n;
}

export class VaultBulkFundingShortfall extends Error {
  constructor(public readonly shortfall: bigint, required: bigint, symbol: string) {
    super(`Address #0 needs ${formatUnits(required, 18)} ${symbol}, including the bulk payment's maximum network fee.`);
    this.name = "VaultBulkFundingShortfall";
  }
}

/** Vault's extra fee allowance per bulk recipient; mirrors HME Vault `DISPERSE_PER_RECIPIENT_FEE_WEI`. */
export const VAULT_BULK_PER_RECIPIENT_FEE_WEI: Readonly<Record<number, bigint>> = Object.freeze({
  1: 500_000_000_000_000n,
  56: 500_000_000_000_000n,
  8453: 50_000_000_000_000n,
});

/** Refuse before the QR is shown when Vault would refuse the bulk payment's maximum fee. */
export function checkVaultBulkFeeCeiling(chainId: number, recipients: number, fee: bigint, symbol: string) {
  const base = SWEEP_FEE_CEILING_WEI[chainId];
  const per = VAULT_BULK_PER_RECIPIENT_FEE_WEI[chainId];
  if (base === undefined || per === undefined) throw new Error("Bulk top-ups aren't available on this network.");
  const limit = base + per * BigInt(recipients);
  if (fee > limit) {
    throw new Error(`Network fees are too high right now: this top-up's maximum fee of ${formatUnits(fee, 18)} ${symbol} is above HME Vault's limit of ${formatUnits(limit, 18)} ${symbol}. Nothing was sent; try again when fees drop or use fewer addresses.`);
  }
}

export function checkVaultBulkBalance(balance: bigint, total: bigint, fee: bigint, symbol: string) {
  const required = total + fee;
  if (balance < required) throw new VaultBulkFundingShortfall(required - balance, required, symbol);
}

/** Prepare once; displayed recipients and fee ceiling are exactly the signed request. */
export async function vaultBulkTopUp(opts: { pairing: VaultEvmPairing; chainId: ChainId; from: string; recipients: string[]; values: bigint[] }) {
  if (!supportsVaultBulk(opts.pairing, opts.chainId)) throw new Error("Pair an updated Vault to use bulk top-ups on this network.");
  const sessionId = useWalletStore.getState().sessionId;
  if (useVaultRequest.getState().current) throw new Error("Another HME Vault payment is still waiting.");
  const from = vaultAddress(opts.pairing.xpub, 0).address;
  if (from.toLowerCase() !== opts.from.toLowerCase()) throw new Error("Funding address doesn't match the paired Vault.");
  const chain = CHAINS[opts.chainId];
  const provider = getProvider(opts.chainId);
  const nonce = await reserveNonce(provider, chain.chainId, from);
  try {
    const fees = await getFeeFields(opts.chainId, provider);
    if (fees.type !== 0 && (fees.maxFeePerGas === undefined || fees.maxPriorityFeePerGas === undefined)) throw new Error("Network fees couldn't be read.");
    const vaultFees = fees.type === 0 ? { type: 0 as const, gasPrice: fees.gasPrice } : { type: 2 as const, maxFeePerGas: fees.maxFeePerGas ?? 0n, maxPriorityFeePerGas: fees.maxPriorityFeePerGas ?? 0n };
    const args = { fp: opts.pairing.fp, index: 0, chainId: chain.chainId, from, to: from, nonce, fees: vaultFees, recipients: opts.recipients, values: opts.values };
    const minimum = 21_000n + 9_000n * BigInt(opts.recipients.length);
    const draft = buildVaultBulkIntent({ ...args, gas: minimum });
    const estimate = await provider.estimateGas({ from, ...intentCall(draft) });
    const buffered = bufferVaultBulkGas(estimate);
    const intent = buildVaultBulkIntent({ ...args, gas: buffered > minimum ? buffered : minimum });
    const fee = BigInt(intent.gas) * (vaultFees.type === 0 ? vaultFees.gasPrice : vaultFees.maxFeePerGas);
    const total = BigInt(intent.value ?? "0");
    checkVaultBulkFeeCeiling(chain.chainId, opts.recipients.length, fee, chain.symbol);
    checkVaultBulkBalance(await provider.getBalance(from), total, fee, chain.symbol);
    if (useWalletStore.getState().sessionId !== sessionId) throw new Error("Vault session changed. Nothing was sent.");
    if (useVaultRequest.getState().current) throw new Error("Another HME Vault payment is still waiting.");
    const signed = await askVault(intent, `Gas top-up for ${opts.recipients.length} addresses · ${formatUnits(total, 18)} ${chain.symbol} on ${chain.name} · one Vault approval`);
    verifyVaultSigned(signed, intent);
    if (useWalletStore.getState().sessionId !== sessionId) throw new Error("Vault session changed. Nothing was sent.");
    return await broadcastSignedTransaction(provider, signed);
  } catch (error) {
    releaseNonce(chain.chainId, from, nonce);
    throw error;
  }
}