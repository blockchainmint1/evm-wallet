import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keysToAddresses } from './keys-to-addresses';

test('a private key maps to its single address, with or without 0x', () => {
  const k = '0'.repeat(63) + '1';
  const r = keysToAddresses(`0x${k}\n${k}`);
  assert.deepEqual(r.addresses, ['0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf']);
  assert.equal(r.invalid, 0);
});

test('malformed or zero keys are counted invalid', () => {
  const r = keysToAddresses(`abc 0x${'0'.repeat(64)}`);
  assert.deepEqual(r.addresses, []);
  assert.equal(r.invalid, 2);
});
