// Disperse.app contract — same address across most EVM chains.
// Lets us pay many recipients in a single tx.
// Source: https://disperse.app/
import { Contract, Interface, Transaction, Wallet, parseUnits } from "ethers";
import type { ChainId } from "./chains";
import { CHAINS } from "./chains";
import { getProvider, sendWalletTransaction } from "./rpc";
import { getFeeFields } from "./fees";
import { reserveNonce } from "./nonce";

const DISPERSE_ADDRESS = "0xD152f549545093347A162Dce210e7293f1452150";

// Chains where the canonical disperse contract is deployed at the address above.
const DISPERSE_BY_CHAIN: Partial<Record<ChainId, string>> = {
  ethereum: DISPERSE_ADDRESS,
  bsc: DISPERSE_ADDRESS,
  base: DISPERSE_ADDRESS,
};

export const DISPERSE_ABI = [
  "function disperseEther(address[] recipients, uint256[] values) payable",
  "function disperseToken(address token, address[] recipients, uint256[] values)",
  "function disperseTokenSimple(address token, address[] recipients, uint256[] values)",
];

export const ERC20_ALLOWANCE_ABI = [
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
];

export function getDisperseAddress(chainId: ChainId): string | null {
  return DISPERSE_BY_CHAIN[chainId] ?? null;
}

export type DisperseInput = {
  chainId: ChainId;
  from: string;
  recipients: string[];
  values: bigint[];
};

export async function buildDisperseEtherTx(input: DisperseInput): Promise<Transaction> {
  const address = getDisperseAddress(input.chainId);
  if (!address) throw new Error(`Disperse contract not deployed on ${input.chainId}`);
  if (input.recipients.length === 0) throw new Error("No recipients");
  if (input.recipients.length !== input.values.length) {
    throw new Error("recipients/values length mismatch");
  }
  const chain = CHAINS[input.chainId];
  const provider = getProvider(input.chainId);
  const iface = new Interface(DISPERSE_ABI);
  const data = iface.encodeFunctionData("disperseEther", [input.recipients, input.values]);
  const value = input.values.reduce((a, b) => a + b, 0n);

  const [nonce, fee, gasLimit] = await Promise.all([
    reserveNonce(provider, chain.chainId, input.from),
    getFeeFields(input.chainId, provider),
    provider.estimateGas({ from: input.from, to: address, value, data }),
  ]);

  return Transaction.from({
    to: address,
    value,
    data,
    chainId: chain.chainId,
    nonce,
    // Add a 20% buffer so we don't run out under contention.
    gasLimit: (gasLimit * 120n) / 100n,
    ...fee,
  });
}

/** Mnemonic / private-key flow: sign and broadcast directly. */
export async function disperseEtherWithKey(opts: {
  chainId: ChainId;
  privateKey: string;
  recipients: string[];
  values: bigint[];
}) {
  const provider = getProvider(opts.chainId);
  const address = getDisperseAddress(opts.chainId);
  if (!address) throw new Error(`Disperse contract not deployed on ${opts.chainId}`);
  const wallet = new Wallet(opts.privateKey, provider);
  const c = new Contract(address, DISPERSE_ABI, wallet);
  const value = opts.values.reduce((a, b) => a + b, 0n);
  const fee = await getFeeFields(opts.chainId, provider);
  const tx = await sendWalletTransaction(opts.chainId, wallet, { ...await c.disperseEther.populateTransaction(opts.recipients, opts.values), value, ...fee });
  return tx;
}

/** Convert a human ETH amount to wei. */
export function ethToWei(amount: string): bigint {
  return parseUnits(amount, 18);
}

/** Encode disperseEther calldata + summed value for low-level signers (e.g. Ledger). */
export function encodeDisperseEther(recipients: string[], values: bigint[]): { data: string; value: bigint } {
  if (recipients.length === 0) throw new Error("No recipients");
  if (recipients.length !== values.length) throw new Error("recipients/values length mismatch");
  const iface = new Interface(DISPERSE_ABI);
  const data = iface.encodeFunctionData("disperseEther", [recipients, values]);
  const value = values.reduce((a, b) => a + b, 0n);
  return { data, value };
}

// ---------- ERC-20 multisend ----------

/** Encode disperseToken calldata for low-level signers (e.g. Ledger). */
export function encodeDisperseToken(
  tokenAddress: string,
  recipients: string[],
  values: bigint[],
): { data: string; value: bigint } {
  if (recipients.length === 0) throw new Error("No recipients");
  if (recipients.length !== values.length) throw new Error("recipients/values length mismatch");
  const iface = new Interface(DISPERSE_ABI);
  const data = iface.encodeFunctionData("disperseToken", [tokenAddress, recipients, values]);
  return { data, value: 0n };
}

/** Encode an ERC-20 approve() calldata. */
export function encodeApprove(spender: string, amount: bigint): { data: string; value: bigint } {
  const iface = new Interface(ERC20_ALLOWANCE_ABI);
  const data = iface.encodeFunctionData("approve", [spender, amount]);
  return { data, value: 0n };
}

/** Read ERC-20 allowance for (owner → spender). */
export async function getAllowance(
  chainId: ChainId,
  tokenAddress: string,
  owner: string,
  spender: string,
): Promise<bigint> {
  const provider = getProvider(chainId);
  const c = new Contract(tokenAddress, ERC20_ALLOWANCE_ABI, provider);
  return (await c.allowance(owner, spender)) as bigint;
}

/** Mnemonic / private-key flow: approve disperse to spend the token. */
export async function approveDisperseWithKey(opts: {
  chainId: ChainId;
  privateKey: string;
  tokenAddress: string;
  amount: bigint;
}) {
  const provider = getProvider(opts.chainId);
  const spender = getDisperseAddress(opts.chainId);
  if (!spender) throw new Error(`Disperse contract not deployed on ${opts.chainId}`);
  const wallet = new Wallet(opts.privateKey, provider);
  const c = new Contract(opts.tokenAddress, ERC20_ALLOWANCE_ABI, wallet);
  return sendWalletTransaction(opts.chainId, wallet, await c.approve.populateTransaction(spender, opts.amount));
}

/** Mnemonic / private-key flow: multisend ERC-20 tokens via Disperse. */
export async function disperseTokenWithKey(opts: {
  chainId: ChainId;
  privateKey: string;
  tokenAddress: string;
  recipients: string[];
  values: bigint[];
}) {
  const provider = getProvider(opts.chainId);
  const address = getDisperseAddress(opts.chainId);
  if (!address) throw new Error(`Disperse contract not deployed on ${opts.chainId}`);
  const wallet = new Wallet(opts.privateKey, provider);
  const c = new Contract(address, DISPERSE_ABI, wallet);
  const tx = await sendWalletTransaction(opts.chainId, wallet, await c.disperseToken.populateTransaction(opts.tokenAddress, opts.recipients, opts.values));
  return tx;
}

/** Unlimited approval value (uint256 max). */
export const UINT256_MAX = (1n << 256n) - 1n;
