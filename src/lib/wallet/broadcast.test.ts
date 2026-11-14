import { test } from "node:test";
import assert from "node:assert/strict";
import { keccak256, type Provider, type TransactionResponse } from "ethers";
import { broadcastSignedTransaction } from "./broadcast";

for (const message of ["already known", "nonce too low", "replacement transaction underpriced", "network timeout"]) {
  test(`${message} never triggers a second broadcast`, async () => {
    let calls = 0;
    const signed = "0x1234";
    const provider = {
      broadcastTransaction: async () => { calls++; throw new Error(message); },
      getTransaction: async (hash: string) => { assert.equal(hash, keccak256(signed)); return null; },
    } as unknown as Pick<Provider, "broadcastTransaction" | "getTransaction">;
    await assert.rejects(broadcastSignedTransaction(provider, signed), /uncertain/);
    assert.equal(calls, 1);
  });
}
test("returns the original transaction when the node already accepted it", async () => {
  const original = { hash: keccak256("0x1234"), nonce: 121 } as TransactionResponse;
  let calls = 0;
  const provider = {
    broadcastTransaction: async () => { calls++; throw new Error("already known"); },
    getTransaction: async () => original,
  } as unknown as Pick<Provider, "broadcastTransaction" | "getTransaction">;
  assert.equal(await broadcastSignedTransaction(provider, "0x1234"), original);
  assert.equal(calls, 1);
});