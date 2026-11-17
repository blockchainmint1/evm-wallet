/**
 * HME Vault "hm-evm-tx" v1 intents and signed-transaction verification.
 * Vault signs native/ERC-20 transfers and capability-gated native bulk top-ups. Before broadcasting, the
 * signed bytes must match the unsigned request field for field and recover
 * to the paired sender, so a wrong or swapped QR can never be broadcast.
 */
import { Interface, Transaction, getAddress } from "ethers";

const erc20 = new Interface(["function transfer(address to, uint256 value) returns (bool)"]);
const disperse = new Interface(["function disperseEther(address[] recipients, uint256[] values) payable"]);
export const VAULT_DISPERSE_ADDRESS = "0xD152f549545093347A162Dce210e7293f1452150";

export type VaultFees = { type: 2; maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | { type: 0; gasPrice: bigint };

export type VaultIntent = {
  format: "hm-evm-tx"; v: 1; kind: "native-transfer" | "erc20-transfer" | "native-disperse";
  fp: string; path: string; chainId: number; from: string; to: string;
  value?: string; token?: string; amount?: string;
  recipients?: string[]; values?: string[];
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
  if (i.kind === "native-disperse") {
    validateVaultBulkIntent(i);
    return { to: i.to, value: BigInt(i.value ?? "0"), data: disperse.encodeFunctionData("disperseEther", [i.recipients, i.values]) };
  }
  if (i.kind === "erc20-transfer") {
    if (!i.token || !i.amount) throw new Error("Incomplete token intent.");
    return { to: i.token, value: 0n, data: erc20.encodeFunctionData("transfer", [i.to, BigInt(i.amount)]) };
  }
  if (!i.value) throw new Error("Incomplete native intent.");
  return { to: i.to, value: BigInt(i.value), data: "0x" };
}

export function validateVaultBulkIntent(i: VaultIntent) {
  const allowed = new Set(["format", "v", "kind", "fp", "path", "chainId", "from", "to", "nonce", "gas", "type", "gasPrice", "maxFeePerGas", "maxPriorityFeePerGas", "recipients", "values", "value"]);
  if (Object.keys(i).some((key) => !allowed.has(key))) throw new Error("Unexpected bulk intent field.");
  if (i.type === "legacy") {
    if (!i.gasPrice || BigInt(i.gasPrice) <= 0n || i.maxFeePerGas !== undefined || i.maxPriorityFeePerGas !== undefined) throw new Error("Invalid bulk legacy fees.");
  } else if (!i.maxFeePerGas || i.maxPriorityFeePerGas === undefined || i.gasPrice !== undefined || BigInt(i.maxFeePerGas) <= 0n || BigInt(i.maxPriorityFeePerGas) > BigInt(i.maxFeePerGas)) throw new Error("Invalid bulk EIP-1559 fees.");
  if (i.kind !== "native-disperse" || ![1, 56, 8453].includes(i.chainId) || getAddress(i.to) !== VAULT_DISPERSE_ADDRESS) throw new Error("Unsupported Vault bulk contract or network.");
  const { recipients, values } = i;
  if (!recipients || !values || recipients.length < 1 || recipients.length > 50 || recipients.length !== values.length) throw new Error("Bulk payments require 1–50 matching recipients and amounts.");
  const seen = new Set<string>();
  for (const address of recipients) {
    const a = getAddress(address);
    if (/^0x0{40}$/i.test(a) || a === getAddress(i.from) || a === VAULT_DISPERSE_ADDRESS || seen.has(a)) throw new Error("Invalid or duplicate bulk recipient.");
    seen.add(a);
  }
  const max = (1n << 256n) - 1n;
  const amounts = values.map((v) => {
    if (!/^[1-9][0-9]{0,77}$/.test(v) || BigInt(v) > max) throw new Error("Invalid bulk amount.");
    return BigInt(v);
  });
  const total = amounts.reduce((a, b) => a + b, 0n);
  if (total > max || total.toString() !== i.value) throw new Error("Bulk total does not match the amounts.");
  const n = BigInt(recipients.length);
  if (BigInt(i.gas) < 21_000n + 9_000n * n || BigInt(i.gas) > 60_000n + 40_000n * n) throw new Error("Bulk gas limit is outside Vault bounds.");
  if (JSON.stringify(i).length > 8192) throw new Error("Bulk request exceeds the Vault's 8192-character limit.");
}

export function buildVaultBulkIntent(a: Parameters<typeof buildVaultIntent>[0] & { recipients: string[]; values: bigint[] }): VaultIntent {
  const total = a.values.reduce((x, y) => x + y, 0n);
  const i = { ...buildVaultIntent({ ...a, to: VAULT_DISPERSE_ADDRESS, native: total, token: undefined }), kind: "native-disperse" as const, recipients: a.recipients.map(getAddress), values: a.values.map(String) };
  validateVaultBulkIntent(i);
  return i;
}

/** Throws unless the signed hex is exactly the reviewed intent, signed by its sender. */
export function verifyVaultSigned(signedHex: string, i: VaultIntent): Transaction {
  const hex = signedHex.trim();
  if (!/^0x[0-9a-fA-F]+$/.test(hex) || hex.length > 20_000) throw new Error("That isn't a signed transaction from HME Vault.");
  let tx: Transaction;
  try { tx = Transaction.from(hex); } catch { throw new Error("That signed transaction couldn't be read."); }
  const call = intentCall(i);
  const bad = (what: string) => { throw new Error(`Signed transaction doesn't match the request (${what}). Nothing was sent.`); };
  const sender = tx.from;
  if (!tx.signature || !sender) throw new Error("Signed transaction has no signature. Nothing was sent.");
  if (getAddress(sender) !== getAddress(i.from)) bad("signed by a different address");
  if (tx.chainId !== BigInt(i.chainId)) bad("network");
  if (tx.nonce !== i.nonce) bad("nonce");
  if (!tx.to || getAddress(tx.to) !== getAddress(call.to)) bad("recipient");
  if (tx.value !== call.value) bad("amount");
  if (tx.data.toLowerCase() !== call.data.toLowerCase()) bad("payment data");
  if (tx.gasLimit !== BigInt(i.gas)) bad("gas limit");
  if (i.type === "eip1559") {
    if (i.maxFeePerGas === undefined || i.maxPriorityFeePerGas === undefined) throw new Error("Incomplete intent fees.");
    if (tx.type !== 2 || tx.maxFeePerGas !== BigInt(i.maxFeePerGas) || tx.maxPriorityFeePerGas !== BigInt(i.maxPriorityFeePerGas)) bad("fees");
  } else {
    if (i.gasPrice === undefined) throw new Error("Incomplete intent fees.");
    if (tx.type !== 0 || tx.gasPrice !== BigInt(i.gasPrice)) bad("fees");
  }
  if (tx.accessList && tx.accessList.length) bad("extra data");
  return tx;
}

/** Vault plain-coin sends use a fixed 21,000 gas, which a contract recipient can't accept. */
export function assertPlainCoinRecipient(code: string) {
  if (code && code !== "0x") throw new Error("That address is a smart contract. HME Vault plain-coin payments to contracts would fail and still cost a fee, so nothing was sent.");
}
