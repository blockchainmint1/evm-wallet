import { Wallet, getAddress } from "ethers";
import type { ChainId } from "./chains";
import { CHAINS } from "./chains";
import { getFeeFields, type FeeFields } from "./fees";
import { getProvider, sendWalletTransaction } from "./rpc";

export const NATIVE_GAS = 21_000n;

/** Highest per-gas price the transaction may pay. */
export function maxPerGas(fee: FeeFields): bigint {
  return fee.type === 0 ? fee.gasPrice : (fee.maxFeePerGas ?? 0n);
}

/**
 * Decide what one address can send. The fee is reserved at the transaction's
 * maximum price; an address is skipped when the fee would take half or more
 * of its balance, so dust isn't burned on fees.
 */
export function planNativeSweep(balance: bigint, perGas: bigint):
  | { ok: true; send: bigint; fee: bigint }
  | { ok: false; fee: bigint; reason: string } {
  const fee = NATIVE_GAS * perGas;
  if (perGas <= 0n) return { ok: false, fee, reason: "Network fee unavailable" };
  if (balance <= 0n) return { ok: false, fee, reason: "Empty" };
  if (balance <= fee * 2n) return { ok: false, fee, reason: "Fee would take half or more" };
  return { ok: true, send: balance - fee, fee };
}

export type SweepLine = {
  chainId: ChainId;
  from: string;
  balance: bigint;
  send: bigint;
  fee: bigint;
  skip?: string;
};

/** Check the destination: a plain coin payment to a contract can fail and still cost the fee. */
export async function checkDestination(to: string, chains: ChainId[]): Promise<string> {
  const addr = getAddress(to.trim());
  if (/^0x0{40}$/i.test(addr)) throw new Error("Destination can't be the zero address.");
  for (const c of chains) {
    const code = await getProvider(c).getCode(addr);
    if (code && code !== "0x") throw new Error(`Destination is a contract on ${CHAINS[c].name}; plain coin payments may fail there.`);
  }
  return addr;
}

export async function buildSweepPlan(chainId: ChainId, froms: string[], to: string): Promise<{ lines: SweepLine[]; fee: FeeFields }> {
  const p = getProvider(chainId);
  const fee = await getFeeFields(chainId, p);
  const perGas = maxPerGas(fee);
  const lines: SweepLine[] = [];
  for (const from of froms) {
    if (from.toLowerCase() === to.toLowerCase()) continue;
    const balance = await p.getBalance(from);
    const r = planNativeSweep(balance, perGas);
    lines.push(r.ok
      ? { chainId, from, balance, send: r.send, fee: r.fee }
      : { chainId, from, balance, send: 0n, fee: r.fee, skip: r.reason });
  }
  return { lines, fee };
}

/** Sign once and broadcast one sweep payment; re-checks the live balance first. */
export async function sendSweepLine(line: SweepLine, fee: FeeFields, privateKey: string, to: string): Promise<string> {
  const wallet = new Wallet(privateKey, getProvider(line.chainId));
  if (wallet.address.toLowerCase() !== line.from.toLowerCase()) throw new Error("Key does not match this address.");
  const balance = await getProvider(line.chainId).getBalance(line.from);
  const r = planNativeSweep(balance, maxPerGas(fee));
  if (!r.ok) throw new Error(r.reason);
  if (r.send > line.send) throw new Error("Balance changed since review; review again.");
  const tx = await sendWalletTransaction(line.chainId, wallet, { to, value: r.send, gasLimit: NATIVE_GAS, ...fee });
  return tx.hash;
}
