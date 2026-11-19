import { test } from "node:test";
import assert from "node:assert/strict";
import { releaseUnsentNonces } from "./batch-sweep";
import { releaseNonces, reserveNonces } from "../nonce";

const provider = (n: number) => ({ getTransactionCount: async () => n }) as never;
const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";

test("keeps sent payments and frees the failed and later ones", async () => {
    const a = (await reserveNonces(provider(5), 1, A, 2))[0];
    const b = (await reserveNonces(provider(9), 1, B, 2))[0];
    const sets = new Map([[A, { address: A, first: a, count: 2 }], [B, { address: B, first: b, count: 2 }]]);
    // A#5 sent, A#6 failed; B never sent.
    releaseUnsentNonces(1, [A, A, B, B], sets, 1);
    assert.equal((await reserveNonces(provider(0), 1, A, 1))[0], 6);
    assert.equal((await reserveNonces(provider(9), 1, B, 1))[0], 9);
    releaseNonces(1, A, 6, 1);
    releaseNonces(1, B, 9, 1);
});
