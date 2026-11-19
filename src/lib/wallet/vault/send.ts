/**
 * Vault payments: build the unsigned request, hand it to the on-screen QR
 * exchange, verify the signed reply against the request, broadcast once.
 */
import { create } from "zustand";
import { formatUnits, parseUnits } from "ethers";
import { CHAINS, type ChainId, type TokenInfo } from "../chains";
import { getProvider } from "../rpc";
import { getFeeFields } from "../fees";
import { releaseNonce, reserveNonce } from "../nonce";
import { broadcastSignedTransaction } from "../broadcast";
import { assertPlainCoinRecipient, buildVaultIntent, intentCall, verifyVaultSigned, type VaultIntent } from "./intent";
import { vaultAddress, type VaultEvmPairing } from "./pairing";
import { useWalletStore } from "../store";
import type { VaultSweepBatch } from "./batch-sweep";

/**
 * One Vault request on screen at a time. A single payment carries its intent;
 * a batch sweep carries the exact request text the Vault hashes before signing.
 */
export type VaultRequest =
  | {
      mode: "single";
      intent: VaultIntent;
      summary: string;
      /** Token metadata so the dialog can show "1.00 USDC" instead of raw units. */
      tokenDisplay?: { symbol: string; decimals: number };
      resolve: (hex: string) => void;
      reject: (e: Error) => void;
    }
  | {
      mode: "sweep";
      batch: VaultSweepBatch;
      /** Exact string shown in the QR; the signed reply must hash to it. */
      text: string;
      summary: string;
      labels: string[];
      feeLabel: string;
      resolve: (hex: string) => void;
      reject: (e: Error) => void;
    };

export const useVaultRequest = create<{ current: VaultRequest | null; set: (r: VaultRequest | null) => void }>((set) => ({
  current: null,
  set: (current) => set({ current }),
}));

/**
 * A request the user (or a lock) withdrew before it was signed. Nothing can be
 * on-chain from it, so callers report it as "not sent" rather than "needs review".
 */
export class VaultRequestCancelled extends Error {
  readonly cancelled = true;
  constructor(message: string) {
    super(message);
    this.name = "VaultRequestCancelled";
  }
}

export function isVaultRequestCancelled(error: unknown): boolean {
  return error instanceof VaultRequestCancelled
    || (typeof error === "object" && error !== null && (error as { cancelled?: boolean }).cancelled === true);
}

/**
 * A pending request belongs to the session that created it. Locking, auto-lock
 * or re-pairing bumps sessionId, so any request left over from the old session
 * is cancelled here and can never be completed and broadcast later.
 */
useWalletStore.subscribe((state, previous) => {
  if (state.sessionId === previous.sessionId) return;
  const pending = useVaultRequest.getState().current;
  if (!pending) return;
  useVaultRequest.getState().set(null);
  pending.reject(new VaultRequestCancelled("Vault session ended. The waiting payment was cancelled and nothing was sent."));
});

/** Hand an unsigned intent to the on-screen QR exchange and wait for the reply. */
export function askVault(intent: VaultIntent, summary: string, tokenDisplay?: { symbol: string; decimals: number }) {
  let req: VaultRequest | undefined;
  return new Promise<string>((resolve, reject) => {
    req = { mode: "single", intent, summary, tokenDisplay, resolve, reject };
    useVaultRequest.getState().set(req);
  }).finally(() => {
    // Only clear the screen if this request is still the one on it, so a
    // cancelled predecessor can never wipe the request that replaced it.
    if (useVaultRequest.getState().current === req) useVaultRequest.getState().set(null);
  });
}

export async function vaultSend(opts: {
  pairing: VaultEvmPairing;
  index: number;
  from: string;
  chainId: ChainId;
  to: string;
  native?: string;
  token?: { info: TokenInfo; amount: string };
  /** Batch context shown above the payment details in the signing dialog. */
  summary?: string;
  /** "Send everything available": re-check the amount against live fees. */
  nativeMax?: boolean;
}) {
  const chain = CHAINS[opts.chainId];
  const sessionId = useWalletStore.getState().sessionId;
  if (useVaultRequest.getState().current) throw new Error("Another HME Vault payment is still waiting. Finish or cancel it first.");
  const derived = vaultAddress(opts.pairing.xpub, opts.index);
  if (derived.address.toLowerCase() !== opts.from.toLowerCase()) throw new Error("Selected address doesn't belong to this Vault. Nothing was sent.");
  const provider = getProvider(opts.chainId);
  const native = opts.native !== undefined ? parseUnits(opts.native, 18) : undefined;
  const token = opts.token ? { address: opts.token.info.address, amount: parseUnits(opts.token.amount, opts.token.info.decimals) } : undefined;
  if (!token) assertPlainCoinRecipient(await provider.getCode(opts.to));
  const nonce = await reserveNonce(provider, chain.chainId, derived.address);
  let signed: string;
  let intent: VaultIntent;
  try {
    const fee = await getFeeFields(opts.chainId, provider);
    const fees = fee.type === 0
      ? { type: 0 as const, gasPrice: fee.gasPrice }
      : (() => { if (!fee.maxFeePerGas || !fee.maxPriorityFeePerGas) throw new Error("Network fees couldn't be read. Try again."); return { type: 2 as const, maxFeePerGas: fee.maxFeePerGas, maxPriorityFeePerGas: fee.maxPriorityFeePerGas }; })();
    // A sweep amount is estimated before the signing fees are read. If fees
    // rose in between, the old amount no longer fits, so re-check it against
    // the fee this intent will actually use.
    let nativeValue = native;
    if (nativeValue !== undefined) {
      const perGas = fees.type === 0 ? fees.gasPrice : fees.maxFeePerGas;
      const gasCost = 21_000n * perGas;
      const balance = await provider.getBalance(derived.address);
      const sendable = balance > gasCost ? balance - gasCost : 0n;
      if (nativeValue > sendable) {
        if (!opts.nativeMax) throw new Error(`Balance can't cover ${opts.native} ${chain.symbol} plus gas. The most that can be sent right now is about ${formatUnits(sendable, 18)} ${chain.symbol}.`);
        if (sendable <= 0n) throw new Error(`Balance too low to cover gas (need about ${formatUnits(gasCost, 18)} ${chain.symbol}).`);
        nativeValue = sendable;
      }
    }
    const draft = buildVaultIntent({ fp: opts.pairing.fp, index: opts.index, chainId: chain.chainId, from: derived.address, to: opts.to, nonce, gas: 21_000n, fees, native: nativeValue, token });
    const call = intentCall(draft);
    // Plain coin sends are 21,000 gas; tokens are estimated by the network.
    const est = token ? await provider.estimateGas({ from: derived.address, ...call }) : 21_000n;
    const gas = token ? (est * 12n) / 10n : est; // small token headroom
    intent = buildVaultIntent({ fp: opts.pairing.fp, index: opts.index, chainId: chain.chainId, from: derived.address, to: opts.to, nonce, gas: gas < 21_000n ? 21_000n : gas, fees, native: nativeValue, token });
    const what = token ? `${opts.token!.amount} ${opts.token!.info.symbol}` : `${formatUnits(nativeValue!, 18)} ${chain.symbol}`;
    const summary = `Send ${what} on ${chain.name} from Vault #${opts.index} to ${opts.to}`;
    signed = await askVault(intent, opts.summary ? `${opts.summary} · ${summary}` : summary, token ? { symbol: opts.token!.info.symbol, decimals: opts.token!.info.decimals } : undefined);
    verifyVaultSigned(signed, intent);
    if (useWalletStore.getState().sessionId !== sessionId) throw new Error("Vault session changed or locked. Nothing was sent.");
  } catch (e) {
    releaseNonce(chain.chainId, derived.address, nonce);
    throw e;
  }
  try {
    return await broadcastSignedTransaction(provider, signed);
  } catch (e) {
    // The payment never reached the network, so the reserved nonce is free again.
    releaseNonce(chain.chainId, derived.address, nonce);
    throw e;
  }
}
