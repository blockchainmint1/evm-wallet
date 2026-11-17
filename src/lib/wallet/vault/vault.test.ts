import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { derivePrivateKey, rootFromMnemonic, xpubFromMnemonic } from "../hd";
import { parseVaultPairing, vaultAddress } from "./pairing";
import { buildVaultIntent, intentCall, verifyVaultSigned } from "./intent";
import { PartCollector, toParts } from "./qr-parts";
import { askVault, useVaultRequest } from "./send";
import { useWalletStore } from "../store";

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

// ---------- pairing refusals for keys that aren't the Ethereum account key ----------

const legacyFees = { type: 0 as const, gasPrice: 20_000_000_000n };
async function signedLegacy(i: ReturnType<typeof buildVaultIntent>, index: number, over: Record<string, unknown> = {}) {
  const w = new Wallet(derivePrivateKey(m, index));
  return w.signTransaction({ ...intentCall(i), chainId: i.chainId, nonce: i.nonce, gasLimit: BigInt(i.gas), type: 0, gasPrice: legacyFees.gasPrice, ...over });
}

test("pairing refuses a private key, a deeper account key, and a non-standard account path", () => {
  const account = rootFromMnemonic(m).derive("m/44'/60'/0'");
  assert.throws(() => parseVaultPairing(JSON.stringify({ hmvault: 1, fp: "73c5da0a", evm: { xpub: account.privateExtendedKey } })), /Ethereum account key/);
  const deeper = account.deriveChild(0).publicExtendedKey; // m/44'/60'/0'/0 — depth 4
  assert.throws(() => parseVaultPairing(JSON.stringify({ hmvault: 1, fp: "73c5da0a", evm: { xpub: deeper } })), /m\/44'\/60'\/0'/);
  const unhardened = rootFromMnemonic(m).derive("m/44'/60'/0").publicExtendedKey; // depth 3, index 0
  assert.throws(() => parseVaultPairing(JSON.stringify({ hmvault: 1, fp: "73c5da0a", evm: { xpub: unhardened } })), /m\/44'\/60'\/0'/);
});

// ---------- signed-reply field checks ----------

test("a legacy (type 0) reply on BSC is accepted, and a pre-EIP-155 signature is refused", async () => {
  const from = vaultAddress(xpub, 5).address;
  const i = buildVaultIntent({ fp: "73c5da0a", index: 5, chainId: 56, from, to: other, nonce: 2, gas: 21_000n, fees: legacyFees, native: 10n ** 17n });
  const ok = await signedLegacy(i, 5);
  assert.doesNotThrow(() => verifyVaultSigned(ok, i));
  const w = new Wallet(derivePrivateKey(m, 5));
  const preEip155 = await w.signTransaction({ ...intentCall(i), nonce: 2, gasLimit: 21_000n, type: 0, gasPrice: legacyFees.gasPrice });
  assert.throws(() => verifyVaultSigned(preEip155, i), /network/);
});

test("an EIP-1559 reply to a legacy request, and a legacy reply to an EIP-1559 request, are both refused", async () => {
  const from = vaultAddress(xpub, 5).address;
  const legacyIntent = buildVaultIntent({ fp: "73c5da0a", index: 5, chainId: 56, from, to: other, nonce: 2, gas: 21_000n, fees: legacyFees, native: 10n ** 17n });
  const asEip1559 = await signedFor(legacyIntent, 5);
  assert.throws(() => verifyVaultSigned(asEip1559, legacyIntent), /fees/);
  const eip1559Intent = buildVaultIntent({ fp: "73c5da0a", index: 5, chainId: 1, from, to: other, nonce: 2, gas: 21_000n, fees, native: 10n ** 17n });
  const asLegacy = await signedLegacy(eip1559Intent, 5);
  assert.throws(() => verifyVaultSigned(asLegacy, eip1559Intent), /fees/);
});

test("gas limit and each fee field are checked on their own", async () => {
  const from = vaultAddress(xpub, 6).address;
  const i = buildVaultIntent({ fp: "73c5da0a", index: 6, chainId: 1, from, to: other, nonce: 7, gas: 60_000n, fees, native: 10n ** 16n });
  const wrongGas = await signedFor(i, 6, { gasLimit: 60_001n });
  const wrongMaxFee = await signedFor(i, 6, { maxFeePerGas: 31_000_000_000n });
  const wrongTip = await signedFor(i, 6, { maxPriorityFeePerGas: 2_000_000_000n });
  assert.throws(() => verifyVaultSigned(wrongGas, i), /gas limit/);
  assert.throws(() => verifyVaultSigned(wrongMaxFee, i), /fees/);
  assert.throws(() => verifyVaultSigned(wrongTip, i), /fees/);
  const legacy = buildVaultIntent({ fp: "73c5da0a", index: 6, chainId: 56, from, to: other, nonce: 7, gas: 21_000n, fees: legacyFees, native: 10n ** 16n });
  const wrongGasPrice = await signedLegacy(legacy, 6, { gasPrice: 21_000_000_000n });
  assert.throws(() => verifyVaultSigned(wrongGasPrice, legacy), /fees/);
});

test("a signed transaction carrying an access list is refused", async () => {
  const from = vaultAddress(xpub, 6).address;
  const i = buildVaultIntent({ fp: "73c5da0a", index: 6, chainId: 1, from, to: other, nonce: 7, gas: 21_000n, fees, native: 10n ** 16n });
  const hex = await signedFor(i, 6, { accessList: [{ address: other, storageKeys: [] }] });
  assert.throws(() => verifyVaultSigned(hex, i), /extra data/);
});

test("Zero Chill's chain id 90031273 is accepted", async () => {
  const from = vaultAddress(xpub, 7).address;
  const i = buildVaultIntent({ fp: "73c5da0a", index: 7, chainId: 90_031_273, from, to: other, nonce: 0, gas: 21_000n, fees, native: 10n ** 15n });
  const hex = await signedFor(i, 7);
  assert.doesNotThrow(() => verifyVaultSigned(hex, i));
});

// ---------- QR framing bounds ----------

test("QR parts that are oversized, over the part cap, from another transfer, or conflicting are refused", () => {
  assert.throws(() => new PartCollector().add(`HMQR2:00000000:1/1:${"y".repeat(2001)}`), /Invalid QR part/);
  assert.throws(() => new PartCollector().add("HMQR2:00000000:1/99999999:y"), /Invalid QR part/);
  const mixed = new PartCollector();
  mixed.add("HMQR2:aaaaaaaa:1/2:hello");
  assert.throws(() => mixed.add("HMQR2:bbbbbbbb:2/2:world"), /Different transfer/);
  const dup = new PartCollector();
  dup.add("HMQR2:aaaaaaaa:1/2:hello");
  assert.throws(() => dup.add("HMQR2:aaaaaaaa:1/2:HELLO"), /Conflicting QR part/);
  assert.throws(() => toParts("x".repeat(3 * 1024 * 1024 + 1), 240), /too large/);
  assert.throws(() => toParts("x".repeat(1000), 100), /too large/);
});

// ---------- request lifetime ----------

test("locking the wallet cancels a Vault payment that is still waiting", async () => {
  const intent = buildVaultIntent({ fp: "73c5da0a", index: 0, chainId: 1, from: addr0, to: other, nonce: 0, gas: 21_000n, fees, native: 10n ** 15n });
  const waiting = askVault(intent, "waiting payment");
  assert.equal(useVaultRequest.getState().current?.summary, "waiting payment");
  useWalletStore.getState().unlock({ kind: "vault", value: JSON.stringify({ fp: "73c5da0a", xpub }) });
  await assert.rejects(() => waiting, /session ended/);
  assert.equal(useVaultRequest.getState().current, null);
});

test("a cancelled Vault request can't wipe the request that replaced it", async () => {
  const intentA = buildVaultIntent({ fp: "73c5da0a", index: 0, chainId: 1, from: addr0, to: other, nonce: 1, gas: 21_000n, fees, native: 10n ** 15n });
  const intentB = buildVaultIntent({ fp: "73c5da0a", index: 0, chainId: 1, from: addr0, to: other, nonce: 2, gas: 21_000n, fees, native: 10n ** 15n });
  const first = askVault(intentA, "first payment");
  const firstReject = useVaultRequest.getState().current!.reject;
  const second = askVault(intentB, "second payment");
  firstReject(new Error("session ended"));
  await assert.rejects(() => first, /session ended/);
  assert.equal(useVaultRequest.getState().current?.summary, "second payment");
  useVaultRequest.getState().current!.resolve("0xdead");
  assert.equal(await second, "0xdead");
  assert.equal(useVaultRequest.getState().current, null);
});

import { assertPlainCoinRecipient as _plain } from "./intent";
test("Vault plain-coin send refuses a smart-contract recipient", () => {
  assert.throws(() => _plain("0x6080604052"), /smart contract/);
  assert.doesNotThrow(() => _plain("0x"));
});
