import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applySecurityHeaders } from './security-headers';

test('HTML disallows plugins and unrelated framing while preserving preview framing', () => {
  const response=applySecurityHeaders(new Response('<html/>',{headers:{'content-type':'text/html'}}),new Request('https://evm.honest.money'));
  assert.equal(response.headers.get('Referrer-Policy'),'no-referrer');
  assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.match(response.headers.get('Content-Security-Policy') ?? '', /object-src 'none'/);
  assert.match(response.headers.get('Content-Security-Policy') ?? '', /frame-ancestors 'self' https:\/\/lovable.dev/);
  assert.equal(response.headers.get('Permissions-Policy'),'camera=(self), hid=(self), bluetooth=(self), microphone=(), geolocation=()');
});
test('HTTPS gets transport protection without forcing unrelated subdomains', () => {
  const response=applySecurityHeaders(new Response('',{headers:{'content-type':'text/html'}}),new Request('https://evm.honest.money'));
  assert.equal(response.headers.get('Strict-Transport-Security'),'max-age=31536000');
});
test('non-HTML JSON RPC responses are left intact', () => {
  const original=Response.json({result:'0x1'});
  assert.equal(applySecurityHeaders(original,new Request('https://evm.honest.money/api/public/rpc/eth-mainnet')),original);
});