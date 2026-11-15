// Browser AES-GCM encryption with PBKDF2-derived key.

const LEGACY_ITERATIONS = 250_000;
export const CURRENT_ITERATIONS = 600_000;

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromB64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

type BlobFields = {
  ciphertext: string;
  iv: string;
  salt: string;
};
export type EncryptedBlob = BlobFields & ({ v: 1 } | { v: 2; iterations: number });

export function validateEncryptedBlob(input: unknown): EncryptedBlob {
  if (!input || typeof input !== "object") throw new Error("Saved wallet is damaged. Restore from your backup.");
  const b = input as Record<string, unknown>;
  if (b.v !== 1 && b.v !== 2) throw new Error("Saved wallet version is unsupported. Do not overwrite it.");
  if (b.v === 2 && b.iterations !== CURRENT_ITERATIONS) throw new Error("Saved wallet encryption settings are unsupported.");
  for (const field of ["ciphertext", "salt", "iv"]) {
    if (typeof b[field] !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(b[field] as string)) throw new Error("Saved wallet is damaged. Restore from your backup.");
  }
  const blob = input as EncryptedBlob;
  if (fromB64(blob.salt).length !== 16 || fromB64(blob.iv).length !== 12 || fromB64(blob.ciphertext).length < 16) throw new Error("Saved wallet is damaged. Restore from your backup.");
  return blob;
}

export async function encryptString(plaintext: string, password: string): Promise<EncryptedBlob> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, CURRENT_ITERATIONS);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plaintext),
  );
  return { v: 2, iterations: CURRENT_ITERATIONS, ciphertext: toB64(ct), iv: toB64(iv), salt: toB64(salt) };
}

export async function decryptString(blob: EncryptedBlob, password: string): Promise<string> {
  validateEncryptedBlob(blob);
  const salt = fromB64(blob.salt);
  const iv = fromB64(blob.iv);
  const ct = fromB64(blob.ciphertext);
  const key = await deriveKey(password, salt, blob.v === 1 ? LEGACY_ITERATIONS : blob.iterations);
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    ct as BufferSource,
  );
  return new TextDecoder().decode(pt);
}
