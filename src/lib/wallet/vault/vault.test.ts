import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { derivePrivateKey, xpubFromMnemonic } from "../hd";
import { parseVaultPairing, vaultAddress } from "./pairing";
import { buildVaultIntent, intentCall, verifyVaultSigned } from "./intent";
import { PartCollector, toParts } from "./qr-parts";

const m = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const xpub = xpubFromMnemonic(m);
const addr0 = "0x9858EfFD232B4033E47d90003D41EC34EcaEda94";
const other = "0x1111111111111111111111111111111111111111";
const full = { hmvault: 1, fp: "73c5da0a", txc: { "84": "xpubIgnored" }, btc: {}, evm: { address: addr0, path: "m/44'/60'/0'/0/0", xpub } };

test("pairing keeps only the EVM key and derives the Vault's address #0", () => {
  const p = parseVaultPairing(JSON.stringify(full));
  assert.deepEqual(Object.keys(p).sort(), ["fp", "xpub"]);
  assert.equal(vaultAddress(p.xpub, 0).address, addr0);
});
test("pairing refuses an address that doesn't match the key", () => {
  assert.throws(() => parseVaultPairing(JSON.stringify({ ...full, evm: { ...full.evm, address: other } })));
});
test("pairing refuses a code without the EVM account key", () => {
  assert.throws(() => parseVaultPairing(JSON.stringify({ hmvault: 1, fp: "73c5da0a", evm: { address: addr0, path: "m/44'/60'/0'/0/0" } })));
});

const fees = { type: 2 as const, maxFeePerGas: 30_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n };
async function signedFor(i: ReturnType<typeof buildVaultIntent>, index: number, over: Record<string, unknown> = {}) {
  const w = new Wallet(derivePrivateKey(m, index));
  return w.signTransaction({ ...intentCall(i), chainId: i.chainId, nonce: i.nonce, gasLimit: BigInt(i.gas), type: 2, maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas, ...over });
}

test("a signed reply matching the request from address #3 is accepted", async () => {
  const from = vaultAddress(xpub, 3).address;
  const i = buildVaultIntent({ fp: "73c5da0a", index: 3, chainId: 1, from, to: other, nonce: 5, gas: 60_000n, fees, token: { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", amount: 1_000_000n } });
  assert.equal(i.path, "m/44'/60'/0'/0/3");
  const hex = await signedFor(i, 3);
  assert.doesNotThrow(() => verifyVaultSigned(hex, i));
});
test("a reply signed by another address, or changed amount/recipient/nonce, is refused", async () => {
  const from = vaultAddress(xpub, 1).address;
  const i = buildVaultIntent({ fp: "73c5da0a", index: 1, chainId: 8453, from, to: other, nonce: 0, gas: 21_000n, fees, native: 10n ** 15n });
  await assert.rejects(async () => verifyVaultSigned(await signedFor(i, 2), i));
  await assert.rejects(async () => verifyVaultSigned(await signedFor(i, 1, { value: 2n * 10n ** 15n }), i));
  await assert.rejects(async () => verifyVaultSigned(await signedFor(i, 1, { to: addr0 }), i));
  await assert.rejects(async () => verifyVaultSigned(await signedFor(i, 1, { nonce: 1 }), i));
  await assert.rejects(async () => verifyVaultSigned(await signedFor(i, 1, { chainId: 1 }), i));
});
test("QR collection reports the exact captured parts for progress dots", () => {
  const parts = toParts("x".repeat(1000), 240);
  const collector = new PartCollector();
  collector.add(parts[3]);
  collector.add(parts[0]);
  assert.deepEqual(collector.progress, { have: 2, total: 5 });
  assert.deepEqual(collector.receivedParts, [1, 4]);
});

test("multi-part QR round trip reassembles exactly", () => {
  const text = "x".repeat(1000);
  const c = new PartCollector();
  let out: string | null = null;
  for (const p of toParts(text, 240).reverse()) out = c.add(p);
  assert.equal(out, text);
});
