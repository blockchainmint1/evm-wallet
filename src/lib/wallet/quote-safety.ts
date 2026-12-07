import { Contract, Interface, ZeroAddress, ZeroHash, zeroPadValue, type ContractRunner } from "ethers";
import { z } from "zod";
import { CHAIN_LIST } from "./chains";

export const NATIVE_TOKEN_ADDRESS = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
// LI.FI production deployments, verified 2026-11-14:
// https://github.com/lifinance/contracts/tree/main/deployments
export const LIFI_DIAMOND = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";
const VERIFICATION = "0x4B0eC145d216101844072BcEE574A0e8873770B6";
const SUPPORTED_CHAINS = [1, 56, 8453, 137];
const address = z.string().regex(/^0x[\da-fA-F]{40}$/);
const integer = z.string().regex(/^\d+$/).max(78);
const hex = z.string().regex(/^0x(?:[\da-fA-F]{2})*$/).max(500000);
const value = z.string().regex(/^0x[\da-fA-F]+$/).max(66);
const token = z.object({ address, chainId: z.number().int(), decimals: z.number().int().min(0).max(36) });

export const quoteSchema = z.object({
  action: z.object({
    fromChainId: z.number().int(), toChainId: z.number().int(), fromToken: token, toToken: token,
    fromAmount: integer, fromAddress: address, toAddress: address,
  }),
  estimate: z.object({
    fromAmount: integer, toAmount: integer, toAmountMin: integer, approvalAddress: address,
    executionDuration: z.number().nonnegative(),
    feeCosts: z.array(z.object({ name: z.string().max(200), amount: integer.optional(), amountUSD: z.string().max(100).optional(), included: z.boolean().optional(), token: token.optional() })).max(30).optional(),
    gasCosts: z.array(z.object({ amountUSD: z.string().max(100).optional(), estimate: integer.optional() })).max(30).optional(),
  }),
  transactionRequest: z.object({ to: address, data: hex.min(10), value, chainId: z.number().int(), gasLimit: value.optional(), gasPrice: value.optional() }),
  tool: z.string().max(100), toolDetails: z.object({ name: z.string().max(200), logoURI: z.string().max(2000).optional() }).optional(),
});
export type SafeQuote = z.infer<typeof quoteSchema>;
export type QuoteIntent = {
  fromChainId: number; toChainId: number; fromToken: string; toToken: string;
  fromDecimals: number; toDecimals: number; fromAmount: string; fromAddress: string; toAddress: string;
};
const equalAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const normalizedToken = (a: string) => equalAddress(a, NATIVE_TOKEN_ADDRESS) ? ZeroAddress : a;
export const isNativeToken = (a: string) => equalAddress(normalizedToken(a), ZeroAddress);

function ensure(ok: boolean, field: string): asserts ok {
  if (!ok) throw new Error(`Unsafe route: ${field} does not match your request. Nothing was signed.`);
}

/** Bound response metadata and native fees independently of the upstream API. */
export function validateQuote(raw: unknown, intent: QuoteIntent): SafeQuote {
  const q = quoteSchema.parse(raw);
  const a = q.action;
  ensure(SUPPORTED_CHAINS.includes(intent.fromChainId) && SUPPORTED_CHAINS.includes(intent.toChainId), "network");
  ensure(q.transactionRequest.chainId === intent.fromChainId && a.fromChainId === intent.fromChainId && a.toChainId === intent.toChainId, "network");
  ensure(a.fromToken.chainId === intent.fromChainId && a.toToken.chainId === intent.toChainId, "token network");
  ensure(equalAddress(normalizedToken(a.fromToken.address), normalizedToken(intent.fromToken)) && equalAddress(normalizedToken(a.toToken.address), normalizedToken(intent.toToken)), "tokens");
  ensure(a.fromToken.decimals === intent.fromDecimals && a.toToken.decimals === intent.toDecimals, "token units");
  ensure(equalAddress(a.fromAddress, intent.fromAddress) && equalAddress(a.toAddress, intent.toAddress), "wallet or recipient");
  ensure(BigInt(a.fromAmount) === BigInt(intent.fromAmount) && BigInt(q.estimate.fromAmount) === BigInt(intent.fromAmount) && BigInt(intent.fromAmount) > 0n, "spending amount");
  ensure(equalAddress(q.transactionRequest.to, LIFI_DIAMOND) && equalAddress(q.estimate.approvalAddress, LIFI_DIAMOND), "destination contract or spender");
  ensure(BigInt(q.estimate.toAmountMin) > 0n && BigInt(q.estimate.toAmountMin) <= BigInt(q.estimate.toAmount), "minimum received");
  const principal = isNativeToken(intent.fromToken) ? BigInt(intent.fromAmount) : 0n;
  const nativeFees = (q.estimate.feeCosts ?? []).filter((fee) => fee.included === false && fee.token && isNativeToken(fee.token.address) && fee.token.chainId === intent.fromChainId);
  ensure(nativeFees.every((fee) => fee.amount !== undefined), "native fee");
  const extra = nativeFees.reduce((sum, fee) => sum + BigInt(fee.amount ?? "0"), 0n);
  ensure(BigInt(q.transactionRequest.value) === principal + extra, "native amount and disclosed fees");
  return q;
}

const swapTuple = "(address callTo,address approveTo,address sendingAssetId,address receivingAssetId,uint256 fromAmount,bytes callData,bool requiresDeposit)";
const swapInterface = new Interface([
  ...["ERC20ToERC20", "ERC20ToNative", "NativeToERC20"].flatMap((suffix) => [
    `function swapTokensSingleV3${suffix}(bytes32,string,string,address,uint256,${swapTuple})`,
    `function swapTokensMultipleV3${suffix}(bytes32,string,string,address,uint256,${swapTuple}[])`,
  ]),
  `function swapTokensGeneric(bytes32,string,string,address,uint256,${swapTuple}[])`,
]);
const extractionAbi = [
  "function extractGenericSwapParameters(bytes data) pure returns (address sendingAssetId,uint256 amount,address receiver,address receivingAssetId,uint256 receivingAmount)",
  "function extractMainParameters(bytes data) pure returns (string bridge,address sendingAssetId,address receiver,uint256 amount,uint256 destinationChainId,bool hasSourceSwaps,bool hasDestinationCall)",
  "function extractBridgeData(bytes data) pure returns ((bytes32 transactionId,string bridge,string integrator,address referrer,address sendingAssetId,address receiver,uint256 minAmount,uint256 destinationChainId,bool hasSourceSwaps,bool hasDestinationCall))",
];
const SWAP_FACET = "0x02Db8a1c2170AEE6cd17715EcD1c567C9B296E2c";
const POLYMER_FACET = "0x5E79e8C67CC7FEd03b283E84A5e16500f094B6b5";
const ACROSS_FACET = "0xAd3f1634a917924cBb54A0F76e43ca035D2B6BCd";
const bridgeFacets: Record<number, string[]> = {
  1: [POLYMER_FACET, ACROSS_FACET],
  8453: [POLYMER_FACET, ACROSS_FACET],
  56: [ACROSS_FACET],
  137: [POLYMER_FACET, ACROSS_FACET],
};
const bridgeTuple = "(bytes32,string,string,address,address,address,uint256,uint256,bool,bool)";
const polymerTuple = "(uint256 polymerTokenFee,uint256 maxCCTPFee,bytes32 nonEVMReceiver,bytes32 solanaReceiverATA,uint32 minFinalityThreshold,address refundRecipient,bytes hookData)";
const acrossTuple = "(bytes32 receiverAddress,bytes32 refundAddress,bytes32 sendingAssetId,bytes32 receivingAssetId,uint256 outputAmount,uint128 outputAmountMultiplier,bytes32 exclusiveRelayer,uint32 quoteTimestamp,uint32 fillDeadline,uint32 exclusivityParameter,bytes message)";
const bridgeInterface = new Interface([
  `function startBridgeTokensViaPolymerCCTP(${bridgeTuple},${polymerTuple})`,
  `function swapAndStartBridgeTokensViaPolymerCCTP(${bridgeTuple},${swapTuple}[],${polymerTuple})`,
  `function startBridgeTokensViaAcrossV4(${bridgeTuple},${acrossTuple})`,
  `function swapAndStartBridgeTokensViaAcrossV4(${bridgeTuple},${swapTuple}[],${acrossTuple})`,
]);
function canonicalAsset(chainId: number, asset: string) {
  const chain = CHAIN_LIST.find((c) => c.chainId === chainId);
  if (!chain) return null;
  if (isNativeToken(asset)) return chain.symbol;
  // Only trusted built-in contract addresses, never upstream/custom symbols.
  const match = chain.tokens.find((t) => equalAddress(t.address, asset));
  return match && ["USDC", "USDT", "DAI", "WETH"].includes(match.symbol) ? match.symbol : null;
}

// Wrapped native-coin contracts, pinned by chain id and address (never by symbol).
export const WRAPPED_NATIVE: Readonly<Record<number, string>> = {
  1: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", // WETH on Ethereum
  56: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c", // WBNB on BNB Smart Chain
  8453: "0x4200000000000000000000000000000000000006", // WETH on Base
  137: "0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270", // WPOL on Polygon
};

/** Across represents native coins with their pinned wrapped contracts. */
function acrossAsset(chainId: number, requestedAsset: string): string | null {
  if (!isNativeToken(requestedAsset)) return normalizedToken(requestedAsset);
  return WRAPPED_NATIVE[chainId] ?? null;
}

/**
 * A reviewed LI.FI route may be signed only while it is this fresh. Approvals
 * can take minutes; an older route is re-fetched, re-checked and re-reviewed.
 */
export const LIFI_QUOTE_MAX_AGE_MS = 3 * 60 * 1000;
export function isQuoteStale(fetchedAtMs: number, nowMs: number): boolean {
  return !(nowMs >= fetchedAtMs) || nowMs - fetchedAtMs > LIFI_QUOTE_MAX_AGE_MS;
}

/**
 * Read swap calldata inside the wallet from LI.FI's public ABI, without asking
 * any contract. Mirrors the on-chain inspector so the two can be compared.
 */
export function decodeSwapLocally(data: string) {
  const decoded = swapInterface.parseTransaction({ data });
  if (!decoded) return null;
  const swaps: Array<{ sendingAssetId: string; receivingAssetId: string; fromAmount: bigint }> =
    decoded.name.includes("Single") ? [decoded.args[5]] : Array.from(decoded.args[5]);
  const first = swaps[0];
  const last = swaps[swaps.length - 1];
  if (!first || !last) return null;
  return {
    receiver: decoded.args[3] as string,
    minAmount: decoded.args[4] as bigint,
    sendingAssetId: first.sendingAssetId,
    amount: first.fromAmount,
    receivingAssetId: last.receivingAssetId,
  };
}

/** Inspect actual calldata twice: LI.FI's pinned pure inspector and the wallet's own decode must agree. */
export async function validateQuoteCalldata(q: SafeQuote, intent: QuoteIntent, provider: ContractRunner) {
  validateQuote(q, intent);
  const inspector = new Contract(VERIFICATION, extractionAbi, provider);
  const diamond = new Contract(LIFI_DIAMOND, ["function facetAddress(bytes4) view returns (address)"], provider);
  const facet: string = await diamond.facetAddress(q.transactionRequest.data.slice(0, 10));
  if (intent.fromChainId === intent.toChainId) {
    ensure(equalAddress(facet, SWAP_FACET), "verified swap implementation");
    const local = decodeSwapLocally(q.transactionRequest.data);
    ensure(local !== null, "supported swap function");
    const data = await inspector.extractGenericSwapParameters(q.transactionRequest.data);
    ensure(equalAddress(data.sendingAssetId, normalizedToken(intent.fromToken)) && equalAddress(data.receivingAssetId, normalizedToken(intent.toToken)), "signed swap tokens");
    ensure(data.amount === BigInt(intent.fromAmount) && data.receivingAmount >= BigInt(q.estimate.toAmountMin), "signed swap amounts");
    ensure(equalAddress(data.receiver, intent.toAddress), "signed recipient");
    // Second, independent reading: the wallet's own decode must say the same.
    ensure(equalAddress(local.receiver, intent.toAddress), "locally decoded recipient");
    ensure(equalAddress(local.sendingAssetId, normalizedToken(intent.fromToken)) && equalAddress(local.receivingAssetId, normalizedToken(intent.toToken)), "locally decoded swap tokens");
    ensure(local.amount === BigInt(intent.fromAmount) && local.minAmount >= BigInt(q.estimate.toAmountMin), "locally decoded swap amounts");
    ensure(local.minAmount === data.receivingAmount, "calldata checker agreement");
  } else {
    ensure((bridgeFacets[intent.fromChainId] ?? []).some((known) => equalAddress(known, facet)), "verified bridge implementation");
    // Fail closed for routes that perform opaque destination calls.
    const data = await inspector.extractMainParameters(q.transactionRequest.data);
    ensure(equalAddress(data.sendingAssetId, normalizedToken(intent.fromToken)), "signed bridge token");
    ensure(data.amount === BigInt(intent.fromAmount), "signed bridge amount");
    ensure(equalAddress(data.receiver, intent.toAddress) && data.destinationChainId === BigInt(intent.toChainId), "signed bridge recipient or network");
    ensure(data.hasDestinationCall === false, "unsupported destination call");
    const bridgeData = await inspector.extractBridgeData(q.transactionRequest.data);
    const bridgeAsset = canonicalAsset(intent.fromChainId, bridgeData.sendingAssetId);
    const decoded = bridgeInterface.parseTransaction({ data: q.transactionRequest.data });
    ensure(decoded !== null, "supported bridge function");
    const details = decoded.args[decoded.args.length - 1];
    // Second, independent reading of the bridge instructions inside the wallet.
    const localBridge = decoded.args[0];
    const localHasSwaps = localBridge[8] as boolean;
    ensure(localHasSwaps === decoded.name.startsWith("swapAndStart"), "locally decoded source swap flag");
    const firstSwap = localHasSwaps ? decoded.args[1][0] : null;
    ensure(!localHasSwaps || Boolean(firstSwap), "locally decoded source swap");
    const localAsset: string = firstSwap ? firstSwap.sendingAssetId : localBridge[4];
    const localAmount: bigint = firstSwap ? firstSwap.fromAmount : localBridge[6];
    ensure(equalAddress(localAsset, normalizedToken(intent.fromToken)) && localAmount === BigInt(intent.fromAmount), "locally decoded bridge token or amount");
    ensure(equalAddress(localBridge[5], intent.toAddress) && localBridge[7] === BigInt(intent.toChainId), "locally decoded bridge recipient or network");
    ensure(localBridge[9] === false, "locally decoded destination call");
    ensure(equalAddress(localBridge[4], bridgeData.sendingAssetId) && localBridge[6] === bridgeData.minAmount && localHasSwaps === bridgeData.hasSourceSwaps && equalAddress(localBridge[5], bridgeData.receiver), "calldata checker agreement");
    if (equalAddress(facet, POLYMER_FACET)) {
      ensure(decoded.name.endsWith("PolymerCCTP") && bridgeAsset === "USDC" && canonicalAsset(intent.toChainId, intent.toToken) === "USDC", "CCTP receiving token");
      ensure(details.nonEVMReceiver === ZeroHash && details.solanaReceiverATA === ZeroHash && details.hookData === "0x", "unexpected bridge hook");
      // A failed CCTP transfer refunds here, so it must be the sender on every route.
      ensure(equalAddress(details.refundRecipient, intent.fromAddress), "bridge refund wallet");
      const guaranteed = BigInt(bridgeData.minAmount) - BigInt(details.polymerTokenFee) - BigInt(details.maxCCTPFee);
      ensure(guaranteed > 0n, "signed bridge minimum");
      // CCTP quotes estimate actual fees; review the conservative maximum-fee floor.
      if (guaranteed < BigInt(q.estimate.toAmountMin)) q.estimate.toAmountMin = guaranteed.toString();
    } else {
      ensure(decoded.name.endsWith("AcrossV4"), "Across bridge function");
      ensure(details.receiverAddress.toLowerCase() === zeroPadValue(intent.toAddress, 32).toLowerCase() && details.refundAddress.toLowerCase() === zeroPadValue(intent.fromAddress, 32).toLowerCase(), "bridge recipient or refund wallet");
      const receivingAsset = acrossAsset(intent.toChainId, intent.toToken);
      const sendingAsset = acrossAsset(intent.fromChainId, bridgeData.sendingAssetId);
      ensure(receivingAsset !== null && details.receivingAssetId.toLowerCase() === zeroPadValue(receivingAsset, 32).toLowerCase(), "signed destination token");
      ensure(sendingAsset !== null && details.sendingAssetId.toLowerCase() === zeroPadValue(sendingAsset, 32).toLowerCase(), "bridge sending token");
      ensure(details.message === "0x", "bridge destination message");
      const minimum = bridgeData.hasSourceSwaps ? BigInt(bridgeData.minAmount) * BigInt(details.outputAmountMultiplier) / 1000000000000000000n : BigInt(details.outputAmount);
      ensure(minimum >= BigInt(q.estimate.toAmountMin), "signed bridge minimum");
    }
  }
}