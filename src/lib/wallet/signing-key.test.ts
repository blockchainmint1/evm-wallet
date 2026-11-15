import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet, verifyMessage } from "ethers";
import { signingKeyForAddress } from "./signing-key";
import { useWalletStore } from "./store";
import { deriveAddress } from "./hd";

const privateKey = "0x" + "1".repeat(64);
const address = new Wallet(privateKey).address;
test("on-demand private key signs from the expected public address", async () => {
  useWalletStore.getState().unlock({kind:"privkey",value:privateKey});
  const getKey = signingKeyForAddress(address,0);
  assert.equal(verifyMessage("audit-check", await new Wallet(getKey()).signMessage("audit-check")),address);
  useWalletStore.getState().lock();
});
test("locking invalidates a previously created signing callback", () => {
  useWalletStore.getState().unlock({kind:"privkey",value:privateKey});
  const getKey = signingKeyForAddress(address,0);
  useWalletStore.getState().lock();
  assert.throws(getKey,/locked/);
});
test("unlocking the same wallet cannot revive a stale reviewed action", () => {
  const secret = {kind:"privkey" as const,value:privateKey};
  useWalletStore.getState().unlock(secret);
  const getKey = signingKeyForAddress(address,0);
  useWalletStore.getState().lock(); useWalletStore.getState().unlock(secret);
  assert.throws(getKey,/session changed/); useWalletStore.getState().lock();
});
test("unexpected reviewed address is rejected before signing", () => {
  useWalletStore.getState().unlock({kind:"privkey",value:privateKey});
  assert.throws(signingKeyForAddress("0x0000000000000000000000000000000000000001",0),/does not match/);
  useWalletStore.getState().lock();
});
test("mnemonic signing preserves selected receiving index 4", () => {
  const phrase="abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
  useWalletStore.getState().unlock({kind:"mnemonic",value:phrase});
  const expected=deriveAddress(phrase,4).address;
  assert.equal(new Wallet(signingKeyForAddress(expected,4)()).address,expected);
  useWalletStore.getState().lock();
});
test("Ledger session never produces a software signing key", () => {
  useWalletStore.getState().unlock({kind:"ledger",value:"public-xpub"});
  assert.throws(signingKeyForAddress(address,0),/Ledger/); useWalletStore.getState().lock();
});