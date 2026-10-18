import { getAddress } from "ethers";

export function ledgerAddressPath(accountIndex: number, addressIndex: number) {
  for (const index of [accountIndex, addressIndex]) {
    if (!Number.isInteger(index) || index < 0 || index >= 0x80000000) {
      throw new Error("Invalid Ledger account or address index");
    }
  }
  return `44'/60'/${accountIndex}'/0/${addressIndex}`;
}

export function assertLedgerAddress(actual: string, expected: string) {
  if (getAddress(actual) !== getAddress(expected)) {
    throw new Error(`Ledger returned ${actual}, but you selected ${expected}. Reconnect the correct Ledger and select your account again. Nothing was sent.`);
  }
}