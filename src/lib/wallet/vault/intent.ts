/**
 * HME Vault "hm-evm-tx" v1 intents and signed-transaction verification.
 * Vault signs only native and ERC-20 transfers. Before broadcasting, the
 * signed bytes must match the unsigned request field for field and recover
 * to the paired sender, so a wrong or swapped QR can never be broadcast.
 */
import { Interface, Transaction, getAddress } from "ethers";

const erc20 = new Interface(["function transfer(address to, uint256 value) returns (bool)"]);

export type VaultFees = { type: 2; maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | { type: 0; gasPrice: bigint };

export type VaultIntent = {
  format: "hm-evm-tx"; v: 1; kind: "native-transfer" | "erc20-transfer";
  fp: string; path: string; chainId: number; from: string; to: string;
  value?: string; token?: string; amount?: string;
  nonce: number; gas: string; type: "eip1559" | "legacy";
  maxFeePerGas?: string; maxPriorityFeePerGas?: string; gasPrice?: string;
};

export function buildVaultIntent(a: {
  fp: string; index: number; chainId: number; from: string; to: string;
  nonce: number; gas: bigint; fees: VaultFees;
  native?: bigint; token?: { address: string; amount: bigint };
}): VaultIntent {
  if (!/^[0-9a-f]{8}$/.test(a.fp)) throw new Error("Invalid Vault fingerprint.");
  if (!Number.isSafeInteger(a.index) || a.index < 0 || a.index > 999_999) throw new Error("Address number out of range.");
  if (!Number.isSafeInteger(a.nonce) || a.nonce < 0 || a.nonce > 0xffffffff) throw new Error("Invalid nonce.");
  if (a.gas < 21_000n || a.gas > 100_000_000n) throw new Error("Invalid gas limit.");
  const to = getAddress(a.to);
  if (/^0x0{40}$/i.test(to)) throw new Error("Invalid recipient.");
  const base = { format: "hm-evm-tx" as const, v: 1 as const, fp: a.fp, path: `m/44'/60'/0'/0/${a.index}`, chainId: a.chainId, from: getAddress(a.from), to, nonce: a.nonce, gas: a.gas.toString() };
  const fee = a.fees.type === 2
    ? { type: "eip1559" as const, maxFeePerGas: a.fees.maxFeePerGas.toString(), maxPriorityFeePerGas: a.fees.maxPriorityFeePerGas.toString() }
    : { type: "legacy" as const, gasPrice: a.fees.gasPrice.toString() };
  if (a.token) {
    if (a.token.amount <= 0n) throw new Error("Amount must be positive.");
    return { ...base, kind: "erc20-transfer", token: getAddress(a.token.address), amount: a.token.amount.toString(), ...fee };
  }
  if (!a.native || a.native <= 0n) throw new Error("Amount must be positive.");
  return { ...base, kind: "native-transfer", value: a.native.toString(), ...fee };
}

/** The exact on-chain call the intent describes. */
export function intentCall(i: VaultIntent) {
  return i.kind === "erc20-transfer"
    ? { to: i.token!, value: 0n, data: erc20.encodeFunctionData("transfer", [i.to, BigInt(i.amount!)]) }
    : { to: i.to, value: BigInt(i.value!), data: "0x" };
}

/** Throws unless the signed hex is exactly the reviewed intent, signed by its sender. */
export function verifyVaultSigned(signedHex: string, i: VaultIntent): Transaction {
  const hex = signedHex.trim();
  if (!/^0x[0-9a-fA-F]+$/.test(hex) || hex.length > 20_000) throw new Error("That isn't a signed transaction from HME Vault.");
  let tx: Transaction;
  try { tx = Transaction.from(hex); } catch { throw new Error("That signed transaction couldn't be read."); }
  const call = intentCall(i);
  const bad = (what: string) => { throw new Error(`Signed transaction doesn't match the request (${what}). Nothing was sent.`); };
  if (!tx.signature || !tx.from) bad("no signature");
  if (getAddress(tx.from!) !== getAddress(i.from)) bad("signed by a different address");
  if (tx.chainId !== BigInt(i.chainId)) bad("network");
  if (tx.nonce !== i.nonce) bad("nonce");
  if (!tx.to || getAddress(tx.to) !== getAddress(call.to)) bad("recipient");
  if (tx.value !== call.value) bad("amount");
  if (tx.data.toLowerCase() !== call.data.toLowerCase()) bad("token transfer data");
  if (tx.gasLimit !== BigInt(i.gas)) bad("gas limit");
  if (i.type === "eip1559") {
    if (tx.type !== 2 || tx.maxFeePerGas !== BigInt(i.maxFeePerGas!) || tx.maxPriorityFeePerGas !== BigInt(i.maxPriorityFeePerGas!)) bad("fees");
  } else if ((tx.type !== 0) || tx.gasPrice !== BigInt(i.gasPrice!)) bad("fees");
  if (tx.accessList && tx.accessList.length) bad("extra data");
  return tx;
}
