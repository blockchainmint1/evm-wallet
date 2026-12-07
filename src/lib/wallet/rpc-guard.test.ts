import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_RPC_BYTES, readWalletRpcRequest, refusedMethodNames, validateRpcPayload } from "./rpc-guard";
const rpc = (method = "eth_chainId", params: unknown[] = []) => ({ jsonrpc: "2.0", id: 1, method, params });
test("wallet balance reads are accepted", () => {
  const result = validateRpcPayload(rpc("eth_getBalance", ["0x" + "1".repeat(40), "latest"]));
  assert.ok(!Array.isArray(result));
  assert.equal(result.method, "eth_getBalance");
});
for (const method of ["admin_addPeer", "personal_unlockAccount", "debug_traceTransaction", "miner_start", "eth_sendTransaction"]) {
  test(`${method} is rejected`, () => assert.throws(() => validateRpcPayload(rpc(method))));
}
test("batch is capped at four requests", () => assert.throws(() => validateRpcPayload(Array.from({ length: 5 }, () => rpc()))));
test("state overrides are not allowed", () => assert.throws(() => validateRpcPayload(rpc("eth_call", [{ to: "0x" + "1".repeat(40) }, "latest", {}]))));
test("cross-origin requests are blocked", async () => {
  await assert.rejects(readWalletRpcRequest(new Request("https://evm.honest.money/api/public/rpc/eth-mainnet", { method: "POST", headers: { origin: "https://example.com", "content-type": "application/json" }, body: JSON.stringify(rpc()) })), /Cross-site/);
});
test("streamed requests are size bounded even without content-length", async () => {
  await assert.rejects(readWalletRpcRequest(new Request("https://evm.honest.money/api/public/rpc/eth-mainnet", { method: "POST", headers: { "content-type": "application/json" }, body: " ".repeat(MAX_RPC_BYTES + 1) })), /too large/);
});
test("confirmation waits may read a block with its transactions", () => {
  assert.doesNotThrow(() => validateRpcPayload(rpc("eth_getBlockByNumber", ["0x1959041", true])));
  assert.doesNotThrow(() => validateRpcPayload(rpc("eth_getBlockByNumber", ["latest", false])));
  assert.throws(() => validateRpcPayload(rpc("eth_getBlockByNumber", ["latest", "true"])));
  assert.throws(() => validateRpcPayload(rpc("eth_getBlockByNumber", ["latest", true, {}])));
});

test("the refusal record holds method names only", () => {
  const secret = "0x" + "ab".repeat(32);
  assert.equal(refusedMethodNames(rpc("eth_getLogs", [secret])), "eth_getLogs");
  assert.equal(refusedMethodNames([rpc("eth_chainId"), rpc("debug_traceTransaction", [secret])]), "eth_chainId,debug_traceTransaction");
  assert.equal(refusedMethodNames(rpc("evil\nINFO forged line " + secret)), "(malformed)");
  assert.equal(refusedMethodNames(rpc("x".repeat(41))), "(malformed)");
  assert.equal(refusedMethodNames({ method: 7 }), "(malformed)");
  assert.equal(refusedMethodNames(undefined), "(unreadable body)");
  assert.equal(refusedMethodNames(Array.from({ length: 9 }, () => rpc("eth_x"))), "eth_x,eth_x,eth_x,eth_x,eth_x,+4 more");
});
test("a refused request is recorded by name and still answered with the masked message", async () => {
  const lines: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => { lines.push(args.join(" ")); };
  try {
    const secret = "0x" + "cd".repeat(32);
    await assert.rejects(readWalletRpcRequest(new Request("https://evm.honest.money/api/public/rpc/eth-mainnet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(rpc("eth_getLogs", [secret])) })), /Invalid or unsupported wallet RPC request/);
    assert.deepEqual(lines, ["[rpc-guard] refused: eth_getLogs"]);
    assert.ok(!lines.join("").includes(secret));
  } finally { console.warn = original; }
});
