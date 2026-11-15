import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwordError, passwordAssessment } from './password';

test('new passwords must have at least 12 characters', () => {
  assert.match(passwordError('short') ?? '', /12/);
});
test('long predictable passwords fail strength gate', () => {
  assert.equal(passwordAssessment('passwordpassword').acceptable, false);
});
test('unrelated-word password with strength at least 3 is accepted', () => {
  const value = 'cobalt umbrella glacier violin 482';
  assert.ok(passwordAssessment(value).score >= 3);
  assert.equal(passwordError(value), null);
});
test('new passwords over 128 characters are rejected', () => {
  assert.match(passwordError('x'.repeat(129)) ?? '', /128/);
});
