/**
 * HME Vault watch-only pairing (EVM only). Vault's full pairing QR carries
 * many coins; this wallet keeps only `fp` and `evm.xpub` (account key at
 * m/44'/60'/0'). Every other coin key is discarded on read and never stored.
 */
import { HDKey } from "@scure/bip32";
import { computeAddress, getAddress } from "ethers";

/** Capabilities this wallet understands from a Vault pairing code. */
export type VaultCapability = "native-disperse" | "sweep-batch";
const KNOWN_CAPABILITIES: readonly VaultCapability[] = ["native-disperse", "sweep-batch"];

export type VaultEvmPairing = { fp: string; xpub: string; caps?: VaultCapability[] };

const XPUB_RE = /^xpub[1-9A-HJ-NP-Za-km-z]{100,115}$/;

export function vaultAddress(xpub: string, index: number) {
  if (!Number.isSafeInteger(index) || index < 0 || index > 999_999) throw new Error("Address number out of range.");
  const node = HDKey.fromExtendedKey(xpub).deriveChild(0).deriveChild(index);
  if (!node.publicKey) throw new Error("no pubkey");
  const hex = "0x" + Array.from(node.publicKey, (b) => b.toString(16).padStart(2, "0")).join("");
  return { index, address: getAddress(computeAddress(hex)), path: `m/44'/60'/0'/0/${index}` };
}

export function vaultAddresses(xpub: string, count: number, offset = 0) {
  return Array.from({ length: count }, (_, i) => vaultAddress(xpub, offset + i));
}

/** Parse the Vault's full or Nectar.Pay pairing JSON, keeping only EVM fields. */
export function parseVaultPairing(text: string): VaultEvmPairing {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text.trim()); } catch { throw new Error("That QR code isn't an HME Vault pairing code."); }
  if (!o || typeof o !== "object" || o.hmvault !== 1) throw new Error("That QR code isn't an HME Vault pairing code.");
  const fp = typeof o.fp === "string" ? o.fp.toLowerCase() : "";
  if (!/^[0-9a-f]{8}$/.test(fp)) throw new Error("Pairing code is missing the Vault fingerprint.");
  const evm = o.evm as Record<string, unknown> | undefined;
  const xpub = typeof evm?.xpub === "string" ? evm.xpub : "";
  if (!XPUB_RE.test(xpub)) throw new Error("This pairing code has no Ethereum account key. Update HME Vault and show the full wallet pairing QR.");
  let node: HDKey;
  try { node = HDKey.fromExtendedKey(xpub); } catch { throw new Error("Pairing code has a damaged Ethereum key."); }
  if (node.depth !== 3 || node.index !== 0x80000000) throw new Error("Pairing key is not the Ethereum account key m/44'/60'/0'.");
  // When the Vault also states address #0, it must match what we derive.
  if (typeof evm?.address === "string") {
    if (evm.path !== undefined && evm.path !== "m/44'/60'/0'/0/0") throw new Error("Pairing address path is not m/44'/60'/0'/0/0.");
    if (getAddress(evm.address) !== vaultAddress(xpub, 0).address) throw new Error("Pairing address doesn't match its Ethereum key. Pairing refused.");
  }
  // Keep only capabilities this wallet knows, in a stable order, so the same
  // Vault code and a re-encoded session always produce the same pairing.
  const caps = KNOWN_CAPABILITIES.filter((capability) => Array.isArray(o.caps) && o.caps.includes(capability));
  return { fp, xpub, ...(caps.length ? { caps } : {}) };
}

export function encodeVaultSecret(p: VaultEvmPairing) { return JSON.stringify(p); }
export function decodeVaultSecret(value: string): VaultEvmPairing {
  const o = JSON.parse(value) as { fp?: unknown; xpub?: unknown; caps?: unknown };
  return parseVaultPairing(JSON.stringify({ hmvault: 1, fp: o.fp, caps: o.caps, evm: { xpub: o.xpub } }));
}
