export type RememberedLedgerTransport = "hid" | "ble";

export function createLedgerTransportPreference() {
  let remembered: RememberedLedgerTransport = "hid";
  return {
    select: (requested?: RememberedLedgerTransport) => requested ?? remembered,
    connected: (kind: RememberedLedgerTransport) => { remembered = kind; },
  };
}