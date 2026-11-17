import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface, Wallet } from "ethers";
import { xpubFromMnemonic, derivePrivateKey } from "../hd";
import { parseVaultPairing, encodeVaultSecret, decodeVaultSecret, vaultAddress } from "./pairing";
import { supportsVaultBulk, bufferVaultBulkGas, checkVaultBulkBalance, VaultBulkFundingShortfall } from "./bulk";
import { buildVaultBulkIntent, intentCall, validateVaultBulkIntent, verifyVaultSigned, VAULT_DISPERSE_ADDRESS } from "./intent";

const words = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const xpub = xpubFromMnemonic(words);
const pairing = { fp: "73c5da0a", xpub };
const recipients = Array.from({ length: 10 }, (_, index) => vaultAddress(xpub, index + 1).address);
const fees = { type: 2 as const, maxFeePerGas: 30_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n };
const args = { fp: pairing.fp, index: 0, chainId: 1, from: vaultAddress(xpub, 0).address, to: VAULT_DISPERSE_ADDRESS, nonce: 7, gas: 200_000n, fees, recipients, values: recipients.map(() => 10n ** 15n) };

test("50 fresh recipients fit the unchanged Vault ceiling with 10% headroom", () => {
  const many = Array.from({ length: 50 }, (_, n) => vaultAddress(xpub, n + 1).address);
  const gas = bufferVaultBulkGas(60_000n + 35_600n * 50n);
  assert.equal(gas, 2_024_000n);
  assert.doesNotThrow(() => buildVaultBulkIntent({ ...args, recipients: many, values: many.map(() => 1n), gas }));
});
test("bulk gas reserve rounds upward and oversized live estimates still fail closed", () => {
  assert.equal(bufferVaultBulkGas(101n), 112n);
  assert.throws(() => buildVaultBulkIntent({ ...args, gas: bufferVaultBulkGas(460_000n) }), /bounds/);
});
test("bulk funding includes the maximum fee and exposes the exact QR shortfall", () => {
  assert.throws(() => checkVaultBulkBalance(1000n, 1000n, 200n, "ETH"), (error: unknown) => error instanceof VaultBulkFundingShortfall && error.shortfall === 200n);
  assert.doesNotThrow(() => checkVaultBulkBalance(1200n, 1000n, 200n, "ETH"));
});

test("pairing preserves only recognized bulk capability across session encoding", () => {
  const p = parseVaultPairing(JSON.stringify({ hmvault: 1, ...pairing, evm: { xpub }, caps: ["native-disperse", "arbitrary-call"], btc: "ignored" }));
  assert.deepEqual(p.caps, ["native-disperse"]);
  assert.deepEqual(decodeVaultSecret(encodeVaultSecret(p)), p);
  assert.deepEqual(Object.keys(p).sort(), ["caps", "fp", "xpub"]);
});
for (const chain of ["ethereum", "bsc", "base"] as const) test(`bulk capability enables ${chain} only for updated Vaults`, () => {
  assert.equal(supportsVaultBulk(pairing, chain), false);
  assert.equal(supportsVaultBulk({ ...pairing, caps: ["native-disperse"] }, chain), true);
});
for (const chain of ["polygon", "zerochill"] as const) test(`bulk remains disabled on ${chain}`, () => {
  assert.equal(supportsVaultBulk({ ...pairing, caps: ["native-disperse"] }, chain), false);
});
test("10-address bulk signature matches exact locally rebuilt calldata and sum", async () => {
  const intent = buildVaultBulkIntent(args);
  assert.equal(intent.value, "10000000000000000");
  const call = intentCall(intent);
  assert.equal(call.to, VAULT_DISPERSE_ADDRESS);
  assert.equal(call.data.slice(0, 10), "0xe63d38ed");
  const decoded = new Interface(["function disperseEther(address[],uint256[]) payable"]).decodeFunctionData("disperseEther", call.data);
  assert.deepEqual(Array.from(decoded[0]), recipients);
  assert.deepEqual(Array.from(decoded[1]), args.values);
  const signer = new Wallet(derivePrivateKey(words, 0));
  const tx = { ...call, chainId: 1, nonce: 7, gasLimit: 200_000n, ...fees };
  const hex = await signer.signTransaction(tx);
  assert.doesNotThrow(() => verifyVaultSigned(hex, intent));
});
test("swapped bulk recipient order, amount and contract are rejected in signed replies", async () => {
  const intent = buildVaultBulkIntent(args);
  const signer = new Wallet(derivePrivateKey(words, 0));
  const call = intentCall(intent);
  for (const over of [
    { data: new Interface(["function disperseEther(address[],uint256[]) payable"]).encodeFunctionData("disperseEther", [[...recipients].reverse(), args.values]) },
    { value: call.value + 1n }, { to: recipients[0] }, { nonce: 8 }, { chainId: 56 }, { gasLimit: 200_001n },
  ]) {
    const hex = await signer.signTransaction({ ...call, chainId: 1, nonce: 7, gasLimit: 200_000n, ...fees, ...over });
    assert.throws(() => verifyVaultSigned(hex, intent));
  }
});
for (const [name, over] of [
  ["unsupported ZCU chain", { chainId: 90031273 }],
  ["unsupported Polygon chain", { chainId: 137 }],
  ["duplicate recipient", { recipients: [...recipients.slice(0, 9), recipients[0]] }],
  ["sender recipient", { recipients: [...recipients.slice(0, 9), args.from] }],
  ["zero recipient", { recipients: [...recipients.slice(0, 9), "0x0000000000000000000000000000000000000000"] }],
  ["contract recipient", { recipients: [...recipients.slice(0, 9), VAULT_DISPERSE_ADDRESS] }],
  ["zero amount", { values: [...args.values.slice(0, 9), 0n] }],
  ["mismatched counts", { values: args.values.slice(0, 9) }],
  ["gas below 111000", { gas: 110999n }],
  ["gas above 460000", { gas: 460001n }],
 ] satisfies [string, Partial<typeof args>][]) test(`bulk refuses ${name}`, () => assert.throws(() => buildVaultBulkIntent({ ...args, ...over })));
test("bulk accepts 50 recipients but refuses 51", () => {
  const many = Array.from({ length: 51 }, (_, n) => vaultAddress(xpub, n + 1).address);
  assert.doesNotThrow(() => buildVaultBulkIntent({ ...args, recipients: many.slice(0, 50), values: many.slice(0, 50).map(() => 1n), gas: 1_000_000n }));
  assert.throws(() => buildVaultBulkIntent({ ...args, recipients: many, values: many.map(() => 1n), gas: 1_000_000n }));
});
test("bulk rejects changed total, contract and supplied calldata", () => {
  const i = buildVaultBulkIntent(args);
  assert.throws(() => validateVaultBulkIntent({ ...i, value: "1" }));
  assert.throws(() => validateVaultBulkIntent({ ...i, to: recipients[0] }));
  assert.throws(() => validateVaultBulkIntent(Object.assign({}, i, { data: "0x" })));
});
test("bulk BSC legacy signature matches the exact request", async () => {
  const gasPrice = 1_000_000_000n;
  const i = buildVaultBulkIntent({ ...args, chainId: 56, fees: { type: 0, gasPrice } });
  const hex = await new Wallet(derivePrivateKey(words, 0)).signTransaction({ ...intentCall(i), chainId: 56, nonce: 7, gasLimit: 200_000n, type: 0, gasPrice });
  assert.doesNotThrow(() => verifyVaultSigned(hex, i));
});
test("bulk rejects uint256 total overflow", () => {
  const max = (1n << 256n) - 1n;
  assert.throws(() => buildVaultBulkIntent({ ...args, values: [max, ...args.values.slice(1)] }));
});
test("bulk rejects a request exceeding 8192 characters", () => {
  const i = buildVaultBulkIntent(args);
  assert.throws(() => validateVaultBulkIntent({ ...i, fp: "x".repeat(8193) }), /8192/);
});