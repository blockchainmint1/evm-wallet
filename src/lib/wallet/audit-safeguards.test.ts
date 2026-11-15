import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePaymentQr } from "./payment-qr";
import { safeExplorerTransactionLink } from "./explorer-link";
import { createLedgerTransportPreference } from "./ledger-transport";
import { exactBatchApproval } from "./approval";
import { stableUsdEstimate } from "./scan";
import { CHAINS } from "./chains";
import { ScanBatchInputSchema } from "./scan-batch";

const address = "0x0000000000000000000000000000000000000001";
const hash = "0x" + "a".repeat(64);
test("batch approval grants exactly 123 USDC, not unlimited", () => {
  assert.equal(exactBatchApproval(123_000_000n), 123_000_000n);
});
test("zero and negative batch amounts cannot be approved", () => {
  assert.throws(() => exactBatchApproval(0n)); assert.throws(() => exactBatchApproval(-1n));
});
test("Base QR code is blocked on Ethereum", () => {
  assert.throws(() => parsePaymentQr(`ethereum:${address}@8453`, 1), /network 8453/);
});
test("matching Base code keeps recipient and exactly 0.001 ETH", () => {
  assert.deepEqual(parsePaymentQr(`ethereum:${address}@8453?value=1000000000000000`,8453),{address,amount:"0.001"});
});
test("plain addresses remain accepted on Zero Chill", () => {
  assert.deepEqual(parsePaymentQr(address,90031273),{address});
});
test("contract-call QR codes never become recipient-address sends", () => {
  assert.equal(parsePaymentQr(`ethereum:${address}@1/transfer?address=${address}&uint256=1`,1),null);
});
test("invalid QR amount fails rather than silently omitting payment intent", () => {
  assert.throws(() => parsePaymentQr(`ethereum:${address}?value=abc`,1));
});
test("only HTTPS transaction links on destination explorer are accepted", () => {
  assert.equal(safeExplorerTransactionLink(`https://etherscan.io/tx/${hash}`,"ethereum"),`https://etherscan.io/tx/${hash}`);
  for (const link of [`javascript:alert(1)`,`https://evil.example/tx/${hash}`,`http://etherscan.io/tx/${hash}`,`https://etherscan.io.evil.example/tx/${hash}`,`https://etherscan.io/tx/${hash}?redirect=evil`,`https://etherscan.io@evil.example/tx/${hash}`]) assert.equal(safeExplorerTransactionLink(link,"ethereum"),null);
  assert.equal(safeExplorerTransactionLink(`https://basescan.org/tx/${hash}`,"ethereum"),null);
});
test("Ledger reconnect retains successful Bluetooth selection", () => {
  const preference=createLedgerTransportPreference();
  assert.equal(preference.select(),"hid"); preference.connected("ble");
  assert.equal(preference.select(),"ble"); assert.equal(preference.select("hid"),"hid");
  assert.equal(preference.select(),"ble"); preference.connected("hid"); assert.equal(preference.select(),"hid");
});
test("custom token named USDC is not given a dollar estimate", () => {
  assert.equal(stableUsdEstimate("ethereum",{symbol:"USDC",name:"Impostor",address,decimals:6},"1000"),null);
});
test("verified USDC contract estimates 1 unit as 1 dollar", () => {
  const token=CHAINS.ethereum.tokens[0];
  assert.equal(stableUsdEstimate("ethereum",token,"1"),1);
  assert.equal(stableUsdEstimate("ethereum",{...token,decimals:18},"1"),null);
});
test("bulk scanner accepts Polygon and bounds each batch to 250 addresses", () => {
  assert.equal(ScanBatchInputSchema.parse({chainId:"polygon",addresses:[address]}).chainId,"polygon");
  assert.throws(() => ScanBatchInputSchema.parse({chainId:"polygon",addresses:Array(251).fill(address)}));
});