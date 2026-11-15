import { formatUnits, getAddress } from "ethers";

export function parsePaymentQr(raw: string, selectedChainId: number): { address: string; amount?: string } | null {
  const value = raw.trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(value)) return { address: getAddress(value.toLowerCase()) };
  const match = value.match(/^ethereum:(0x[a-fA-F0-9]{40})(?:@(\d+))?(?:\?([^#]*))?$/i);
  if (!match) return null; // Contract calls are not recipient-address QR codes.
  if (match[2] && BigInt(match[2]) !== BigInt(selectedChainId)) {
    throw new Error(`This QR code requests network ${match[2]}, not the selected network ${selectedChainId}. Switch networks before scanning it.`);
  }
  const params = new URLSearchParams(match[3] ?? "");
  if ([...params.keys()].some(key => key !== "value")) throw new Error("This QR payment request has unsupported instructions. Use a plain address QR code.");
  const amounts = params.getAll("value");
  if (amounts.length > 1 || (amounts.length === 1 && !/^\d{1,78}$/.test(amounts[0]))) throw new Error("This QR payment amount is invalid.");
  return { address: getAddress(match[1].toLowerCase()), ...(amounts.length === 1 ? { amount: formatUnits(BigInt(amounts[0]), 18) } : {}) };
}