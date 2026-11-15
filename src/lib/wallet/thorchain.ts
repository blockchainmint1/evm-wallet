/**
 * THORChain routes for Swap and Bridge (browser-safe).
 *
 * Every route is a native THORChain swap: the wallet calls THORChain's pinned
 * router with depositWithExpiry, sending the exact amount to the current vault
 * with a memo naming the payout asset, wallet and after-fee minimum. No
 * aggregator, custodian or affiliate fee is involved.
 *
 * Adapted from HME Wallet's reviewed THORChain catalog.
 */
import { Interface, getAddress, isAddress, ZeroAddress } from "ethers";
import type { ChainId } from "./chains";

export type ThorChainId = Extract<ChainId, "ethereum" | "base" | "bsc">;
export const THOR_CHAINS: ThorChainId[] = ["ethereum", "base", "bsc"];
export const isThorChain = (c: ChainId): c is ThorChainId => (THOR_CHAINS as ChainId[]).includes(c);

export type ThorAssetId = "eth" | "base-eth" | "bsc-bnb" | "usdc-eth" | "usdc-base" | "usdc-bsc" | "usdt-eth" | "usdt-bsc";

export type ThorAsset = {
  id: ThorAssetId;
  thorAsset: string;
  symbol: string;
  chain: ThorChainId;
  thorChain: "ETH" | "BASE" | "BSC";
  kind: "native" | "token";
  decimals: number;
  contract?: string;
};

/** Pinned THORChain routers, verified against live inbound_addresses on 2026-11-15. */
export const THOR_ROUTERS: Record<ThorChainId, string> = {
  ethereum: getAddress("0xD37BbE5744D730a1d98d8DC97c42F0Ca46aD7146"),
  base: getAddress("0x00dc6100103BC402d490aEE3F9a5560cBd91f1d4"),
  bsc: getAddress("0xb30ec53f98ff5947ede720d32ac2da7e52a5f56b"),
};

export const THOR_ASSETS: Record<ThorAssetId, ThorAsset> = {
  eth: { id: "eth", thorAsset: "ETH.ETH", symbol: "ETH", chain: "ethereum", thorChain: "ETH", kind: "native", decimals: 18 },
  "base-eth": { id: "base-eth", thorAsset: "BASE.ETH", symbol: "ETH", chain: "base", thorChain: "BASE", kind: "native", decimals: 18 },
  "bsc-bnb": { id: "bsc-bnb", thorAsset: "BSC.BNB", symbol: "BNB", chain: "bsc", thorChain: "BSC", kind: "native", decimals: 18 },
  "usdc-eth": { id: "usdc-eth", thorAsset: "ETH.USDC-0XA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48", symbol: "USDC", chain: "ethereum", thorChain: "ETH", kind: "token", decimals: 6, contract: getAddress("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48") },
  "usdc-base": { id: "usdc-base", thorAsset: "BASE.USDC-0X833589FCD6EDB6E08F4C7C32D4F71B54BDA02913", symbol: "USDC", chain: "base", thorChain: "BASE", kind: "token", decimals: 6, contract: getAddress("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913") },
  "usdc-bsc": { id: "usdc-bsc", thorAsset: "BSC.USDC-0X8AC76A51CC950D9822D68B83FE1AD97B32CD580D", symbol: "USDC", chain: "bsc", thorChain: "BSC", kind: "token", decimals: 18, contract: getAddress("0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d") },
  "usdt-eth": { id: "usdt-eth", thorAsset: "ETH.USDT-0XDAC17F958D2EE523A2206206994597C13D831EC7", symbol: "USDT", chain: "ethereum", thorChain: "ETH", kind: "token", decimals: 6, contract: getAddress("0xdAC17F958D2ee523a2206206994597C13D831ec7") },
  "usdt-bsc": { id: "usdt-bsc", thorAsset: "BSC.USDT-0X55D398326F99059FF775485246999027B3197955", symbol: "USDT", chain: "bsc", thorChain: "BSC", kind: "token", decimals: 18, contract: getAddress("0x55d398326f99059ff775485246999027b3197955") },
};
export const THOR_ASSET_IDS = Object.keys(THOR_ASSETS) as ThorAssetId[];
export const assetsOnChain = (c: ChainId) => THOR_ASSET_IDS.map((id) => THOR_ASSETS[id]).filter((a) => a.chain === c);

export const thorRouter = new Interface([
  "function depositWithExpiry(address vault, address asset, uint256 amount, string memo, uint256 expiration) payable",
]);
export const erc20Approve = new Interface([
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

/** THORChain tracks every asset in 1e8 units. */
export const THOR_DECIMALS = 8;

/** Chain raw units → THORChain 1e8 units; refuses precision THORChain cannot track. */
export function toThorUnits(raw: bigint, decimals: number): string {
  if (raw <= 0n) throw new Error("Amount must be greater than zero.");
  if (decimals <= THOR_DECIMALS) return (raw * 10n ** BigInt(THOR_DECIMALS - decimals)).toString();
  const factor = 10n ** BigInt(decimals - THOR_DECIMALS);
  if (raw % factor !== 0n) throw new Error("Use at most 8 decimal places for THORChain amounts.");
  return (raw / factor).toString();
}

/** Trim a typed amount to THORChain's 8-decimal precision. */
export function trimThorAmount(amount: string): string {
  const [w, f] = amount.split(".");
  return f === undefined ? amount : `${w}.${f.slice(0, THOR_DECIMALS)}`;
}

const positiveInteger = (v: string) => /^[1-9]\d{0,77}$/.test(v);

/**
 * Check THORNode's memo binds the exact destination asset, wallet and an
 * after-fee minimum, with no affiliate or extra fields. Returns the minimum.
 */
export function validateSwapMemo(memo: string, to: ThorAsset, destination: string, expectedOut: string, toleranceBps: number): string {
  if (!positiveInteger(expectedOut)) throw new Error("Invalid THORChain payout amount.");
  if (!Number.isInteger(toleranceBps) || toleranceBps < 1 || toleranceBps > 2000) throw new Error("Invalid price protection.");
  const parts = memo.split(":");
  const [action, asset, payout, limit] = parts;
  const terse: Record<string, string> = { "ETH.ETH": "e", "BASE.ETH": "f", "BSC.BNB": "s" };
  const accepted = [to.thorAsset, to.thorAsset.split("-")[0], ...(terse[to.thorAsset] ? [terse[to.thorAsset]] : [])];
  const assetOk = accepted.some((a) => a.toUpperCase() === (asset ?? "").toUpperCase());
  if (parts.length !== 4 || !["=", "SWAP", "s"].includes(action ?? "") || !assetOk || (payout ?? "").toLowerCase() !== destination.toLowerCase()) {
    throw new Error("THORChain memo changed the destination, coin, or added a fee recipient.");
  }
  const match = /^([1-9]\d{0,77})\/1\/0$/.exec(limit ?? "");
  if (!match) throw new Error("THORChain memo has an unsupported price limit.");
  const minimum = BigInt(match[1]);
  const expected = BigInt(expectedOut);
  const floor = (expected * BigInt(10_000 - toleranceBps)) / 10_000n;
  if (minimum < floor || minimum > expected) throw new Error("THORChain minimum does not protect the quoted payout.");
  return minimum.toString();
}

/** The memo this wallet signs, rebuilt from validated parts (never THORNode's string). */
export function buildSwapMemo(to: ThorAsset, destination: string, minimumOut: string): string {
  if (!positiveInteger(minimumOut)) throw new Error("Invalid THORChain minimum payout.");
  if (!isAddress(destination)) throw new Error("Enter a valid 0x address.");
  return `=:${to.thorAsset}:${getAddress(destination)}:${minimumOut}/1/0`;
}

/** A validated, frozen quote ready for review and signing. */
export type ThorQuote = {
  from: ThorAssetId;
  to: ThorAssetId;
  rawIn: string;
  amountIn: string;
  sender: string;
  destination: string;
  inbound: string;
  router: string;
  memo: string;
  expiry: number;
  expectedOut: string;
  minimumOut: string;
  feeOut: string;
  feeBps: number;
  seconds: number | null;
  toleranceBps: number;
  quotedAt: number;
};

export function assertQuoteFresh(q: Pick<ThorQuote, "expiry" | "quotedAt">, now = Date.now()) {
  if (!Number.isSafeInteger(q.expiry) || q.expiry * 1000 <= now + 60_000) throw new Error("This quote is expiring. Get a new quote.");
  if (q.quotedAt > now + 5_000 || now - q.quotedAt > 120_000) throw new Error("This quote is stale. Get a new quote.");
}

/** Re-check a quote against the user's request before anything is signed. */
export function assertQuoteMatches(q: ThorQuote, intent: { from: ThorAssetId; to: ThorAssetId; rawIn: string; sender: string; destination: string }) {
  const from = THOR_ASSETS[q.from];
  const fail = (what: string) => { throw new Error(`Unsafe route: ${what} does not match your request. Nothing was signed.`); };
  if (!from || !THOR_ASSETS[q.to]) fail("coin");
  if (q.from !== intent.from || q.to !== intent.to) fail("coins");
  if (q.rawIn !== intent.rawIn || q.amountIn !== toThorUnits(BigInt(intent.rawIn), from.decimals)) fail("amount");
  if (q.sender.toLowerCase() !== intent.sender.toLowerCase() || q.destination.toLowerCase() !== intent.destination.toLowerCase()) fail("wallet or recipient");
  if (q.router.toLowerCase() !== THOR_ROUTERS[from.chain].toLowerCase()) fail("THORChain router");
  if (!isAddress(q.inbound)) fail("THORChain vault");
  if (q.memo !== buildSwapMemo(THOR_ASSETS[q.to], q.destination, q.minimumOut)) fail("swap instruction");
  if (BigInt(q.minimumOut) <= 0n || BigInt(q.minimumOut) > BigInt(q.expectedOut)) fail("minimum received");
}

/** Unsigned deposit rebuilt from a frozen quote. */
export function thorDepositRequest(q: ThorQuote): { to: string; value: bigint; data: string } {
  const from = THOR_ASSETS[q.from];
  assertQuoteFresh(q);
  const asset = from.kind === "native" ? ZeroAddress : from.contract!;
  return {
    to: THOR_ROUTERS[from.chain],
    value: from.kind === "native" ? BigInt(q.rawIn) : 0n,
    data: thorRouter.encodeFunctionData("depositWithExpiry", [q.inbound, asset, BigInt(q.rawIn), q.memo, BigInt(q.expiry)]),
  };
}

/** THORChain 1e8 units → display string. */
export const fromThorUnits = (v: string) => (Number(v) / 1e8).toLocaleString(undefined, { maximumFractionDigits: 8 });
