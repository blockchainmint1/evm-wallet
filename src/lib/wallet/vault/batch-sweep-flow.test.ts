import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet, keccak256, toUtf8Bytes } from "ethers";
import { xpubFromMnemonic, derivePrivateKey } from "../hd";
import { vaultAddress } from "./pairing";
import { intentCall } from "./intent";

/**
 * Bun's module mock keeps the fake RPC provider out of production code. The
 * specifier is widened so the project typecheck, which carries no bun types,
 * still passes; the runtime is Bun, which resolves it.
 */
const { mock } = (await import("bun:test" as string)) as {
  mock: { module: (specifier: string, factory: () => unknown) => void };
};

const words = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const xpub = xpubFromMnemonic(words);
const fp = "73c5da0a";
const destination = vaultAddress(xpub, 900).address;
const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
/** fees.ts raises the cap to baseFee×2 + tip, so the live tip here is 40 gwei. */
const PER_GAS = 40_000_000_000n;
const TOKEN_GAS = 72_000n; // 60,000 estimate + 20% headroom
const TOKEN_FEE = TOKEN_GAS * PER_GAS;
const COIN_FEE = 21_000n * PER_GAS;

const balances = new Map<string, bigint>();
const contracts = new Set<string>();
const broadcasts: { hex: string; hash: string }[] = [];
/** Reject the broadcast after this many successes (undefined = never). */
let failNext: number | undefined;

const provider = {
  async getTransactionCount() { return 0; },
  async getBalance(address: string) { return balances.get(address.toLowerCase()) ?? 0n; },
  async getCode(address: string) { return contracts.has(address.toLowerCase()) ? "0x6080604052348015600f57600080fd5b50" : "0x"; },
  async estimateGas() { return 60_000n; },
  async getFeeData() { return { gasPrice: PER_GAS, maxFeePerGas: PER_GAS, maxPriorityFeePerGas: 1_000_000_000n }; },
  async getBlock() { return { baseFeePerGas: 15_000_000_000n }; },
  async broadcastTransaction(hex: string) {
    if (failNext !== undefined && failNext-- === 0) throw new Error("node rejected");
    const hash = keccak256(hex); broadcasts.push({ hex, hash }); return { hash }; },
  async getTransaction() { return null; },
};

mock.module("../rpc", () => ({ getProvider: () => provider }));
const { vaultBatchSweep } = await import("./batch-sweep");
const { useVaultRequest, VaultRequestCancelled } = await import("./send");

type SweepReq = Extract<ReturnType<typeof useVaultRequest.getState>["current"], { mode: "sweep" }>;
const seen: SweepReq[] = [];
let behaviour: "sign" | "cancel" = "sign";

useVaultRequest.subscribe((state) => {
  const req = state.current;
  if (!req || req.mode !== "sweep") return;
  seen.push(req);
  if (behaviour === "cancel") { req.reject(new VaultRequestCancelled("cancelled on the Vault phone")); return; }
  signReply(req).then(req.resolve, req.reject);
});

async function signReply(req: SweepReq) {
  const signed = await Promise.all(req.batch.items.map(async (it) => {
    const wallet = new Wallet(derivePrivateKey(words, Number(it.path.split("/").pop())));
    const call = intentCall({ format: "hm-evm-tx", v: 1, fp, chainId: req.batch.chainId, ...it });
    const tx = {
      ...call, chainId: req.batch.chainId, nonce: it.nonce, gasLimit: BigInt(it.gas),
      ...(it.type === "eip1559"
        ? { maxFeePerGas: BigInt(it.maxFeePerGas!), maxPriorityFeePerGas: BigInt(it.maxPriorityFeePerGas!) }
        : { gasPrice: BigInt(it.gasPrice!) }),
    };
    return btoa((await wallet.signTransaction(tx)).slice(2).replace(/../g, (pair) => String.fromCharCode(parseInt(pair, 16))));
  }));
  return JSON.stringify({ format: "hm-evm-signed-batch", v: 1, intentHash: keccak256(toUtf8Bytes(req.text)), signed });
}

const pairing = { fp, xpub, caps: ["sweep-batch"] as ["sweep-batch"] };
function jobsFor(indexes: number[], raw: bigint) {
  return indexes.flatMap((index) => [
    { index, address: vaultAddress(xpub, index).address, kind: "token" as const, token: { symbol: "USDC", name: "USD Coin", address: usdc, decimals: 6 }, raw },
    { index, address: vaultAddress(xpub, index).address, kind: "native" as const },
  ]);
}

test("one approval sweeps every balance and each payment is broadcast once", async () => {
  seen.length = 0; broadcasts.length = 0; behaviour = "sign";
  const indexes = [1, 2, 3];
  for (const index of indexes) balances.set(vaultAddress(xpub, index).address.toLowerCase(), 2n * 10n ** 18n);
  const jobs = jobsFor(indexes, 100_000_000n);
  const outcomes = await vaultBatchSweep({ pairing, chainId: "ethereum", destination, jobs });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].batch.items.length, 6);
  assert.equal(outcomes.length, 6);
  assert.equal(outcomes.every((o) => typeof o.hash === "string"), true);
  assert.equal(broadcasts.length, 6);
  assert.deepEqual(broadcasts.map((b) => b.hash), outcomes.map((o) => o.hash));
  // Tokens are paid before the coin at each address, on consecutive nonces.
  assert.deepEqual(seen[0].batch.items.map((it) => `${it.path}:${it.kind}:${it.nonce}`), [
    "m/44'/60'/0'/0/1:erc20-transfer:0", "m/44'/60'/0'/0/1:native-transfer:1",
    "m/44'/60'/0'/0/2:erc20-transfer:0", "m/44'/60'/0'/0/2:native-transfer:1",
    "m/44'/60'/0'/0/3:erc20-transfer:0", "m/44'/60'/0'/0/3:native-transfer:1",
  ]);
  // The coin amount is the balance minus the token fee and the coin's own fee.
  assert.equal(seen[0].batch.items[1].value, (2n * 10n ** 18n - TOKEN_FEE - COIN_FEE).toString());
  assert.equal(seen[0].batch.destination, destination);
});

test("26 balances become two batches, each approved and sent separately", async () => {
  seen.length = 0; broadcasts.length = 0; behaviour = "sign";
  const indexes = Array.from({ length: 13 }, (_, n) => 10 + n);
  for (const index of indexes) balances.set(vaultAddress(xpub, index).address.toLowerCase(), 2n * 10n ** 18n);
  const outcomes = await vaultBatchSweep({ pairing, chainId: "ethereum", destination, jobs: jobsFor(indexes, 100_000_000n) });
  assert.equal(seen.length, 2);
  assert.equal(seen[0].batch.items.length, 25);
  assert.equal(seen[1].batch.items.length, 1);
  assert.equal(broadcasts.length, 26);
  assert.equal(outcomes.filter((o) => o.hash).length, 26);
});

test("a cancelled batch sends nothing and hands the reserved nonces back", async () => {
  seen.length = 0; broadcasts.length = 0; behaviour = "cancel";
  const indexes = [30, 31];
  for (const index of indexes) balances.set(vaultAddress(xpub, index).address.toLowerCase(), 2n * 10n ** 18n);
  const jobs = jobsFor(indexes, 100_000_000n);
  const outcomes = await vaultBatchSweep({ pairing, chainId: "ethereum", destination, jobs });
  assert.equal(seen.length, 1);
  assert.equal(broadcasts.length, 0);
  assert.equal(outcomes.every((o) => o.error === "cancelled on the Vault phone"), true);
  // A withdrawn request was never signed, so it can't be on-chain: it is
  // reported as "never signed", never as a payment to go check on the explorer.
  assert.equal(outcomes.every((o) => o.cancelled === true), true);
  behaviour = "sign";
  const again = await vaultBatchSweep({ pairing, chainId: "ethereum", destination, jobs });
  assert.equal(seen.length, 2);
  // The second attempt reuses the freed numbers instead of jumping ahead.
  assert.deepEqual(seen[1].batch.items.map((it) => it.nonce), [0, 1, 0, 1]);
  assert.equal(again.filter((o) => o.hash).length, 4);
});

test("an address that isn't the paired Vault's stops the whole sweep before signing", async () => {
  seen.length = 0; broadcasts.length = 0; behaviour = "sign";
  const jobs = [{ index: 1, address: vaultAddress(xpub, 2).address, kind: "native" as const }];
  await assert.rejects(() => vaultBatchSweep({ pairing, chainId: "ethereum", destination, jobs }), /doesn't belong to this Vault/);
  assert.equal(seen.length, 0);
  assert.equal(broadcasts.length, 0);
});

test("a smart-contract destination drops the coin payment and keeps the token payment", async () => {
  seen.length = 0; broadcasts.length = 0; behaviour = "sign";
  const index = 40;
  balances.set(vaultAddress(xpub, index).address.toLowerCase(), 2n * 10n ** 18n);
  contracts.add(destination.toLowerCase());
  const outcomes = await vaultBatchSweep({ pairing, chainId: "ethereum", destination, jobs: jobsFor([index], 100_000_000n) });
  contracts.delete(destination.toLowerCase());
  assert.equal(seen.length, 1);
  assert.equal(seen[0].batch.items.length, 1);
  assert.equal(seen[0].batch.items[0].kind, "erc20-transfer");
  assert.equal(typeof outcomes[0].hash, "string");
  assert.match(outcomes[1].error ?? "", /smart contract/i);
  assert.equal(broadcasts.length, 1);
});

test("cancelling the first batch stops the sweep and marks every balance never signed", async () => {
  seen.length = 0; broadcasts.length = 0; behaviour = "cancel";
  const indexes = Array.from({ length: 13 }, (_, n) => 50 + n);
  for (const index of indexes) balances.set(vaultAddress(xpub, index).address.toLowerCase(), 2n * 10n ** 18n);
  const outcomes = await vaultBatchSweep({ pairing, chainId: "ethereum", destination, jobs: jobsFor(indexes, 100_000_000n) });
  // Only the first QR ever appeared; the second batch was never requested.
  assert.equal(seen.length, 1);
  assert.equal(seen[0].batch.items.length, 25);
  assert.equal(broadcasts.length, 0);
  assert.equal(outcomes.length, 26);
  assert.equal(outcomes.every((o) => o.cancelled === true && o.hash === undefined), true);
  behaviour = "sign";
});

test("a broadcast rejected mid-batch keeps sent payments, labels the rest, and frees their numbers", async () => {
  seen.length = 0; broadcasts.length = 0; behaviour = "sign";
  const indexes = [70, 71, 72];
  for (const index of indexes) balances.set(vaultAddress(xpub, index).address.toLowerCase(), 2n * 10n ** 18n);
  failNext = 2; // third of six broadcasts is rejected and not found on the node
  const outcomes = await vaultBatchSweep({ pairing, chainId: "ethereum", destination, jobs: jobsFor(indexes, 100_000_000n) });
  failNext = undefined;
  assert.equal(broadcasts.length, 2);
  assert.equal(typeof outcomes[0].hash, "string");
  assert.equal(typeof outcomes[1].hash, "string");
  assert.match(outcomes[2].error ?? "", /explorer/);
  for (const o of outcomes.slice(3)) assert.match(o.error ?? "", /^Not sent: an earlier payment/);
  // Re-running the unsent addresses reuses their freed payment numbers.
  const again = await vaultBatchSweep({ pairing, chainId: "ethereum", destination, jobs: jobsFor([71, 72], 100_000_000n) });
  assert.deepEqual(seen[1].batch.items.map((it) => it.nonce), [0, 1, 0, 1]);
  assert.equal(again.filter((o) => o.hash).length, 4);
});
