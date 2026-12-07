/**
 * A native-coin bridge delivers the wrapped token, not the coin, when the
 * recipient is a contract (Across), and a contract may be unable to use it.
 * Refuse such recipients for native-coin routes, as the Vault paths do.
 */
export function assertNativeBridgeRecipient(code: string, chainName: string) {
  if (code && code !== "0x") {
    throw new Error(`That recipient is a smart contract on ${chainName}. A bridged coin would arrive there as the wrapped token, which the contract may not be able to use. Use a regular wallet address, or bridge a token instead. Nothing was sent.`);
  }
}
