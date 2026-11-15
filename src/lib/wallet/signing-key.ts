import { Wallet } from "ethers";
import { derivePrivateKey } from "./hd";
import { useWalletStore } from "./store";

export type SigningKeySource = () => string;

/** Contains only the expected public address/index, never a cached private key. */
export function signingKeyForAddress(expectedAddress: string, index: number): SigningKeySource {
  const sessionId = useWalletStore.getState().sessionId;
  return () => {
    const current = useWalletStore.getState().secret;
    if (!current || useWalletStore.getState().sessionId !== sessionId) throw new Error("Wallet session changed or locked. Review this action again.");
    if (current.kind === "ledger") throw new Error("Use your Ledger to sign this action.");
    if (current.kind === "vault") throw new Error("Use your HME Vault to sign this action.");
    const key = current.kind === "mnemonic" ? derivePrivateKey(current.value, index) : current.value;
    if (new Wallet(key).address.toLowerCase() !== expectedAddress.toLowerCase()) throw new Error("Signing address does not match the reviewed wallet.");
    return key;
  };
}