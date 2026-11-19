import type { Provider } from "ethers";

/**
 * Nonce tracking.
 *
 * Two independent transactions sent back-to-back can collide when the RPC node
 * does not count still-pending transactions in its "pending" nonce (several
 * nodes, including some private/sequencer setups, only report the mined count).
 * The second send then reuses the first nonce and the node answers
 * "replacement transaction underpriced" — the user meant a *new* transaction,
 * not a replacement.
 *
 * We therefore remember the last nonce we handed out per chain+address in this
 * browser session and always take max(node pending nonce, lastUsed + 1).
 */
const lastUsed = new Map<string, number>();

const key = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

/** Reserve the next safe nonce for this address, accounting for our own pending sends. */
export async function reserveNonce(
  provider: Provider,
  chainId: number,
  address: string,
): Promise<number> {
  const fromNode = await provider.getTransactionCount(address, "pending");
  const k = key(chainId, address);
  const mine = lastUsed.get(k);
  const nonce = mine != null && mine + 1 > fromNode ? mine + 1 : fromNode;
  lastUsed.set(k, nonce);
  return nonce;
}

/** Manually claim a nonce (e.g. after a successful broadcast at a known nonce). */
export function markNonceUsed(chainId: number, address: string, nonce: number) {
  const k = key(chainId, address);
  const mine = lastUsed.get(k);
  if (mine == null || nonce > mine) lastUsed.set(k, nonce);
}

/** Forget local tracking (e.g. after a failed broadcast) so the node value wins again. */
export function releaseNonce(chainId: number, address: string, nonce: number) {
  const k = key(chainId, address);
  if (lastUsed.get(k) === nonce) {
    if (nonce === 0) lastUsed.delete(k);
    else lastUsed.set(k, nonce - 1);
  }
}

/**
 * Reserve `count` consecutive nonces for one address with a single node read.
 * Batch signing needs a run of nonces that the signer can check are in order.
 */
export async function reserveNonces(
  provider: Provider,
  chainId: number,
  address: string,
  count: number,
): Promise<number[]> {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Invalid nonce count.");
  const fromNode = await provider.getTransactionCount(address, "pending");
  const k = key(chainId, address);
  const mine = lastUsed.get(k);
  const first = mine != null && mine + 1 > fromNode ? mine + 1 : fromNode;
  lastUsed.set(k, first + count - 1);
  return Array.from({ length: count }, (_, i) => first + i);
}

/** Undo a run of reserved nonces, but only while this browser still holds them. */
export function releaseNonces(chainId: number, address: string, first: number, count: number) {
  if (!Number.isSafeInteger(count) || count < 1) return;
  const k = key(chainId, address);
  if (lastUsed.get(k) !== first + count - 1) return;
  if (first === 0) lastUsed.delete(k);
  else lastUsed.set(k, first - 1);
}

/** How many of this address's transactions are still pending on the node. */
export async function getPendingCount(provider: Provider, address: string): Promise<number> {
  const [pending, latest] = await Promise.all([
    provider.getTransactionCount(address, "pending"),
    provider.getTransactionCount(address, "latest"),
  ]);
  return Math.max(0, pending - latest);
}
