import { computeAddress } from "ethers";

/** Turn pasted private keys into addresses, entirely in the browser. Keys are never stored or returned. */
export function keysToAddresses(text: string): { addresses: string[]; invalid: number } {
  const out: string[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  for (const raw of text.split(/[\s,;]+/)) {
    const t = raw.trim();
    if (!t) continue;
    const hex = t.startsWith("0x") || t.startsWith("0X") ? `0x${t.slice(2)}` : `0x${t}`;
    if (!/^0x[0-9a-fA-F]{64}$/.test(hex) || /^0x0{64}$/.test(hex)) { invalid++; continue; }
    try {
      const a = computeAddress(hex);
      if (!seen.has(a)) { seen.add(a); out.push(a); }
    } catch { invalid++; }
  }
  return { addresses: out, invalid };
}
