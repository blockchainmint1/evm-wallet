import { keccak256, type Provider, type TransactionResponse } from "ethers";

/** Never create another payment in response to an ambiguous broadcast result. */
export async function broadcastSignedTransaction(
  provider: Pick<Provider, "broadcastTransaction" | "getTransaction">,
  signed: string,
): Promise<TransactionResponse> {
  const hash = keccak256(signed);
  try {
    return await provider.broadcastTransaction(signed);
  } catch {
    // A timeout, already-known response, or low nonce can follow acceptance.
    const existing = await provider.getTransaction(hash).catch(() => null);
    if (existing) return existing;
    throw new Error(`Broadcast outcome is uncertain. Check transaction ${hash} on the explorer before sending again. No automatic repeat payment was attempted.`);
  }
}