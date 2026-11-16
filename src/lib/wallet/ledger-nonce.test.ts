import { test } from "node:test";
import assert from "node:assert/strict";
import { Transaction } from "ethers";
import { signAndBroadcast } from "./ledger";
import { reserveNonce } from "./nonce";

test("Ledger device rejection releases the reserved nonce", async () => {
  const from = "0x000000000000000000000000000000000000dEaD";
  const provider = { getTransactionCount: async () => 7 } as never;
  const nonce = await reserveNonce(provider, 1, from);
  assert.equal(nonce, 7);
  const tx = Transaction.from({ chainId: 1, nonce, to: from, value: 1n, gasLimit: 21000n, gasPrice: 1n });
  const eth = { signTransaction: async () => { throw new Error("denied by user"); } } as never;
  await assert.rejects(signAndBroadcast(eth, "44'/60'/0'/0/0", tx, provider, from), /denied/);
  assert.equal(await reserveNonce(provider, 1, from), 7);
});
