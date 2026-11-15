import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { encryptString, decryptString, validateEncryptedBlob } from './crypto';

async function legacyBlob() {
  const salt = new Uint8Array(16).fill(1), iv = new Uint8Array(12).fill(2);
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode('old-pass'), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({name:'PBKDF2', hash:'SHA-256', iterations:250_000, salt}, base, {name:'AES-GCM',length:256}, false, ['encrypt']);
  const ct = await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, new TextEncoder().encode('legacy-secret'));
  const b64 = (v: Uint8Array) => btoa(String.fromCharCode(...v));
  return {v:1 as const,salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(ct))};
}

describe('versioned wallet encryption', () => {
  test('new wrappers use version 2 and exactly 600000 iterations', async () => {
    const blob = await encryptString('secret', 'test-password');
    assert.equal(blob.v, 2);
    assert.ok('iterations' in blob);
    assert.equal(blob.iterations, 600_000);
    assert.equal(await decryptString(blob, 'test-password'), 'secret');
  });
  test('legacy 250000-iteration wallets still decrypt with their original short password', async () => {
    const old = await legacyBlob();
    assert.equal(await decryptString(old, 'old-pass'), 'legacy-secret');
    const upgraded = await encryptString(await decryptString(old, 'old-pass'), 'old-pass');
    assert.equal(upgraded.v, 2);
    assert.equal(await decryptString(upgraded, 'old-pass'), 'legacy-secret');
  });
  test('wrong passwords cannot decrypt a wallet', async () => {
    await assert.rejects(decryptString(await encryptString('secret','correct'), 'incorrect'));
  });
  test('unsupported future versions fail before decryption', () => {
    assert.throws(() => validateEncryptedBlob({v:3}), /unsupported/);
  });
  test('malformed wallet salt is rejected', () => {
    assert.throws(() => validateEncryptedBlob({v:1,salt:'AAAA',iv:'AAAA',ciphertext:'AAAA'}), /damaged/);
  });
  test('untrusted iteration counts are never executed', () => {
    assert.throws(() => validateEncryptedBlob({v:2,iterations:10_000_000_000}), /unsupported/);
  });
  test('every encryption gets a distinct salt and IV', async () => {
    const a = await encryptString('secret','password'), b = await encryptString('secret','password');
    assert.notEqual(a.salt,b.salt); assert.notEqual(a.iv,b.iv);
  });
});
