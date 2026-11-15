import { CHAINS, type ChainId } from "./chains";

export function safeExplorerTransactionLink(value: unknown, chainId: ChainId): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const explorer = new URL(CHAINS[chainId].explorer);
    if (url.protocol !== "https:" || url.origin !== explorer.origin || url.username || url.password) return null;
    if (!/^\/tx\/0x[0-9a-fA-F]{64}\/?$/.test(url.pathname) || url.search || url.hash) return null;
    return url.href;
  } catch { return null; }
}