/**
 * Vault payments: build the unsigned request, hand it to the on-screen QR
 * exchange, verify the signed reply against the request, broadcast once.
 */
import { create } from "zustand";
import { parseUnits } from "ethers";
import { CHAINS, type ChainId, type TokenInfo } from "../chains";
import { getProvider } from "../rpc";
import { getFeeFields } from "../fees";
import { releaseNonce, reserveNonce } from "../nonce";
import { broadcastSignedTransaction } from "../broadcast";
import { buildVaultIntent, intentCall, verifyVaultSigned, type VaultIntent } from "./intent";
import { vaultAddress, type VaultEvmPairing } from "./pairing";

export type VaultRequest = { intent: VaultIntent; summary: string; resolve: (hex: string) => void; reject: (e: Error) => void };

export const useVaultRequest = create<{ current: VaultRequest | null; set: (r: VaultRequest | null) => void }>((set) => ({ current: null, set: (current) => set({ current }) }));

function askVault(intent: VaultIntent, summary: string) {
  return new Promise<string>((resolve, reject) => {
    useVaultRequest.getState().current?.reject(new Error("Replaced by a newer Vault request."));
    useVaultRequest.getState().set({ intent, summary, resolve, reject });
  }).finally(() => useVaultRequest.getState().set(null));
}

export async function vaultSend(opts: {
  pairing: VaultEvmPairing; index: number; from: string; chainId: ChainId; to: string;
  native?: string; token?: { info: TokenInfo; amount: string };
  /** Batch context shown above the payment details in the signing dialog. */
  summary?: string;
}) {
  const chain = CHAINS[opts.chainId];
  const derived = vaultAddress(opts.pairing.xpub, opts.index);
  if (derived.address.toLowerCase() !== opts.from.toLowerCase()) throw new Error("Selected address doesn't belong to this Vault. Nothing was sent.");
  const provider = getProvider(opts.chainId);
  const native = opts.native !== undefined ? parseUnits(opts.native, 18) : undefined;
  const token = opts.token ? { address: opts.token.info.address, amount: parseUnits(opts.token.amount, opts.token.info.decimals) } : undefined;
  const nonce = await reserveNonce(provider, chain.chainId, derived.address);
  let signed: string;
  let intent: VaultIntent;
  try {
    const fee = await getFeeFields(opts.chainId, provider);
    const fees = fee.type === 0
      ? { type: 0 as const, gasPrice: fee.gasPrice }
      : (() => { if (!fee.maxFeePerGas || !fee.maxPriorityFeePerGas) throw new Error("Network fees couldn't be read. Try again."); return { type: 2 as const, maxFeePerGas: fee.maxFeePerGas, maxPriorityFeePerGas: fee.maxPriorityFeePerGas }; })();
    const draft = buildVaultIntent({ fp: opts.pairing.fp, index: opts.index, chainId: chain.chainId, from: derived.address, to: opts.to, nonce, gas: 21_000n, fees, native, token });
    const call = intentCall(draft);
    // Plain coin sends are 21,000 gas; tokens are estimated by the network.
    const est = token ? await provider.estimateGas({ from: derived.address, ...call }) : 21_000n;
    const gas = token ? (est * 12n) / 10n : est; // small token headroom
    intent = buildVaultIntent({ fp: opts.pairing.fp, index: opts.index, chainId: chain.chainId, from: derived.address, to: opts.to, nonce, gas: gas < 21_000n ? 21_000n : gas, fees, native, token });
    const what = token ? `${opts.token!.amount} ${opts.token!.info.symbol}` : `${opts.native} ${chain.symbol}`;
    const summary = `Send ${what} on ${chain.name} from Vault #${opts.index} to ${opts.to}`;
    signed = await askVault(intent, opts.summary ? `${opts.summary} · ${summary}` : summary);
    verifyVaultSigned(signed, intent);
  } catch (e) {
    releaseNonce(chain.chainId, derived.address, nonce);
    throw e;
  }
  return broadcastSignedTransaction(provider, signed);
}

