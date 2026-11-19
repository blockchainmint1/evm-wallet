import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet, keccak256, toUtf8Bytes } from "ethers";
import { xpubFromMnemonic, derivePrivateKey } from "../hd";
import { parseVaultPairing, encodeVaultSecret, decodeVaultSecret, vaultAddress } from "./pairing";
import { reserveNonces, releaseNonces } from "../nonce";
import { intentCall } from "./intent";
import {
  supportsVaultSweepBatch,
  buildVaultSweepItem,
  buildVaultSweepBatch,
  validateVaultSweepBatch,
  parseVaultSignedBatch,
  SWEEP_MAX_ITEMS,
  SWEEP_FEE_CEILING_WEI,
  type VaultSweepBatch,
  type VaultSweepItem,
} from "./batch-sweep";

const words = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const xpub = xpubFromMnemonic(words);
const fp = "73c5da0a";
const destination = vaultAddress(xpub, 900).address;
const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const fees = { type: 2 as const, maxFeePerGas: 30_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n };

function item(index: number, nonce: number, what: { native?: bigint; token?: { address: string; amount: bigint } }) {
  return buildVaultSweepItem({
    fp, index, chainId: 1, from: vaultAddress(xpub, index).address, to: destination, nonce,
    gas: what.token ? 60_000n : 21_000n, fees, native: what.native, token: what.token,
  });
}

function batch(items: VaultSweepItem[]): VaultSweepBatch {
  return buildVaultSweepBatch({ fp, chainId: 1, destination, items });
}

const hexToBase64 = (hex: string) => btoa(hex.slice(2).replace(/../g, (pair) => String.fromCharCode(parseInt(pair, 16))));

async function signedReply(b: VaultSweepBatch, text: string, override?: (signed: string[]) => string[]) {
  const signed = await Promise.all(b.items.map(async (it) => {
    const wallet = new Wallet(derivePrivateKey(words, Number(it.path.split("/").pop())));
    const call = intentCall({ format: "hm-evm-tx", v: 1, fp, chainId: b.chainId, ...it });
    const tx = {
      ...call, chainId: b.chainId, nonce: it.nonce, gasLimit: BigInt(it.gas),
      ...(it.type === "eip1559"
        ? { maxFeePerGas: BigInt(it.maxFeePerGas!), maxPriorityFeePerGas: BigInt(it.maxPriorityFeePerGas!) }
        : { gasPrice: BigInt(it.gasPrice!) }),
    };
    return hexToBase64(await wallet.signTransaction(tx));
  }));
  return JSON.stringify({
    format: "hm-evm-signed-batch", v: 1,
    intentHash: keccak256(toUtf8Bytes(text)),
    signed: override ? override(signed) : signed,
  });
}

test("pairing keeps both known capabilities and drops everything else", () => {
  const p = parseVaultPairing(JSON.stringify({ hmvault: 1, fp, evm: { xpub }, caps: ["sweep-batch", "native-disperse", "arbitrary-call", "sweep-batch"] }));
  assert.deepEqual(p.caps, ["native-disperse", "sweep-batch"]);
  assert.deepEqual(decodeVaultSecret(encodeVaultSecret(p)), p);
});

test("batch sweep is offered only to Vaults that advertise it, on its four networks", () => {
  const withCap = { fp, xpub, caps: ["sweep-batch"] as const };
  for (const chain of ["ethereum", "bsc", "base", "zerochill"] as const) {
    assert.equal(supportsVaultSweepBatch({ ...withCap, caps: ["sweep-batch"] }, chain), true, chain);
    assert.equal(supportsVaultSweepBatch({ fp, xpub }, chain), false, chain);
  }
  assert.equal(supportsVaultSweepBatch({ fp, xpub, caps: ["sweep-batch"] }, "polygon"), false);
});

test("a batch item is an ordinary payment without the envelope fields the Vault rejects", () => {
  const it = item(1, 0, { native: 10n ** 15n });
  assert.equal("format" in it, false);
  assert.equal("v" in it, false);
  assert.equal("fp" in it, false);
  assert.equal("chainId" in it, false);
  assert.equal(it.path, "m/44'/60'/0'/0/1");
  assert.equal(it.to, destination);
  assert.equal(it.gas, "21000");
});

test("a batch of 25 payments is accepted and 26 is refused before anything is shown", () => {
  const many = Array.from({ length: 25 }, (_, n) => item(n + 1, 0, { native: 10n ** 14n }));
  assert.equal(batch(many).items.length, 25);
  assert.throws(() => batch([...many, item(26, 0, { native: 10n ** 14n })]), /1–25 payments/);
});

test("every payment must pay the batch destination and the destination must be checksummed", () => {
  const other = vaultAddress(xpub, 30).address;
  assert.throws(() => batch([item(1, 0, { native: 1n }), { ...item(2, 0, { native: 1n }), to: other }]), /different address/);
  assert.throws(() => buildVaultSweepBatch({ fp, chainId: 1, destination: destination.toLowerCase(), items: [item(1, 0, { native: 1n })] }), /checksummed/);
  const lower = [...destination].findIndex((c) => /[a-f]/.test(c));
  assert.ok(lower > 0);
  const broken = destination.slice(0, lower) + destination[lower].toUpperCase() + destination.slice(lower + 1);
  assert.throws(() => buildVaultSweepBatch({ fp, chainId: 1, destination: broken, items: [item(1, 0, { native: 1n })] }), /checksummed/);
  assert.throws(() => buildVaultSweepBatch({ fp, chainId: 1, destination: "0x" + "0".repeat(40), items: [item(1, 0, { native: 1n })] }), /zero address/);
});

test("coin gas is fixed at 21,000 and token gas stays inside Vault's 30,000–200,000", () => {
  const native = item(1, 0, { native: 1n });
  assert.throws(() => batch([{ ...native, gas: "21001" }]), /coin gas must be 21,000/);
  const token = item(1, 0, { token: { address: usdc, amount: 1000n } });
  assert.throws(() => batch([{ ...token, gas: "29999" }]), /token gas/);
  assert.throws(() => batch([{ ...token, gas: "200001" }]), /token gas/);
});

test("one address's payments use consecutive nonces, tokens first and the coin last", () => {
  const token = item(1, 0, { token: { address: usdc, amount: 1000n } });
  const coin = item(1, 0, { native: 10n ** 15n });
  assert.equal(batch([token, { ...coin, nonce: 1 }]).items.length, 2);
  assert.throws(() => batch([token, { ...coin, nonce: 5 }]), /consecutive nonces/);
  assert.throws(() => batch([coin, { ...token, nonce: 1 }]), /after its token payments/);
  assert.throws(() => batch([token, { ...token, nonce: 1 }]), /same asset twice/);
});

test("the batch total fee is capped at five times the network's single-payment limit", () => {
  assert.equal(SWEEP_FEE_CEILING_WEI[1], 20_000_000_000_000_000n);
  // 25 token payments at Vault's 200,000 gas ceiling cost more than the 0.1 ETH batch limit.
  const many = Array.from({ length: 25 }, (_, n) => ({ ...item(n + 1, 0, { token: { address: usdc, amount: 1000n } }), gas: "200000" }));
  assert.throws(() => batch(many), /total maximum fee/);
});

test("a matching signed batch returns every payment in the order it was approved", async () => {
  const b = batch([
    item(1, 0, { token: { address: usdc, amount: 1000n } }),
    item(1, 1, { native: 10n ** 15n }),
    item(2, 0, { native: 10n ** 14n }),
  ]);
  const text = JSON.stringify(b);
  const hexes = parseVaultSignedBatch(await signedReply(b, text), b, text);
  assert.equal(hexes.length, 3);
  assert.equal(hexes[0].slice(0, 2), "0x");
});

test("a reply for a different request, a swapped payment or a duplicate is refused", async () => {
  const b = batch([item(1, 0, { native: 10n ** 15n }), item(2, 0, { native: 10n ** 14n })]);
  const text = JSON.stringify(b);
  const reply = await signedReply(b, text);
  assert.throws(() => parseVaultSignedBatch(reply, b, text + " "), /doesn't match the request/);
  const swapped = await signedReply(b, text, (signed) => [signed[1], signed[0]]);
  assert.throws(() => parseVaultSignedBatch(swapped, b, text), /doesn't match the request/);
  const repeated = await signedReply(b, text, (signed) => [signed[0], signed[0]]);
  assert.throws(() => parseVaultSignedBatch(repeated, b, text), /repeats a payment/);
  const short = await signedReply(b, text, (signed) => [signed[0]]);
  assert.throws(() => parseVaultSignedBatch(short, b, text), /answers 2 payments with 1/);
  assert.throws(() => parseVaultSignedBatch("not json", b, text), /isn't a signed batch/);
});

test("a run of reserved nonces is consecutive and can be handed back as a run", async () => {
  const provider = { getTransactionCount: async () => 7 } as never;
  const address = vaultAddress(xpub, 77).address;
  assert.deepEqual(await reserveNonces(provider, 1, address, 3), [7, 8, 9]);
  releaseNonces(1, address, 7, 3);
  assert.deepEqual(await reserveNonces(provider, 1, address, 3), [7, 8, 9]);
});

test("an unknown field in the envelope or an item is refused", () => {
  const b = batch([item(1, 0, { native: 1n })]);
  assert.throws(() => validateVaultSweepBatch({ ...b, extra: true } as never), /Unexpected batch sweep field/);
  assert.throws(() => validateVaultSweepBatch({ ...b, items: [{ ...b.items[0], data: "0x" } as never] }), /unexpected field/);
});
