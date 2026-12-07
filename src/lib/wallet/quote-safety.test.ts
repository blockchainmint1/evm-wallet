import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface, ZeroAddress, ZeroHash, zeroPadValue, type ContractRunner } from "ethers";
import { LIFI_DIAMOND, LIFI_QUOTE_MAX_AGE_MS, WRAPPED_NATIVE, decodeSwapLocally, isQuoteStale, validateQuote, validateQuoteCalldata, type QuoteIntent } from "./quote-safety";

const wallet = "0xAD72e04902D5B2B259EeB1337f0474Bd86E6a386";
const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const intent: QuoteIntent = { fromChainId: 1, toChainId: 1, fromToken: ZeroAddress, toToken: usdc, fromDecimals: 18, toDecimals: 6, fromAmount: "10000000000000000", fromAddress: wallet, toAddress: wallet };
const swapTuple = "(address,address,address,address,uint256,bytes,bool)";
const swap = new Interface([`function swapTokensSingleV3NativeToERC20(bytes32,string,string,address,uint256,${swapTuple})`]);
function fixture() {
  return {
    action: { fromChainId: 1, toChainId: 1, fromToken: { address: ZeroAddress, chainId: 1, decimals: 18 }, toToken: { address: usdc, chainId: 1, decimals: 6 }, fromAmount: intent.fromAmount, fromAddress: wallet, toAddress: wallet },
    estimate: { fromAmount: intent.fromAmount, toAmount: "18000000", toAmountMin: "17000000", approvalAddress: LIFI_DIAMOND, executionDuration: 0 },
    transactionRequest: { to: LIFI_DIAMOND, chainId: 1, value: "0x2386f26fc10000", data: swap.encodeFunctionData("swapTokensSingleV3NativeToERC20", ["0x" + "1".repeat(64), "honest-money", "", wallet, 17000000n, [LIFI_DIAMOND, LIFI_DIAMOND, ZeroAddress, usdc, BigInt(intent.fromAmount), "0x1234", true]]) },
    tool: "test",
  };
}
test("accepts the requested 0.01 ETH swap", () => assert.equal(validateQuote(fixture(), intent).estimate.fromAmount, "10000000000000000"));
for (const [rule, mutate] of [
  ["wrong signing network", (q: ReturnType<typeof fixture>) => { q.transactionRequest.chainId = 56; }],
  ["changed spender", (q: ReturnType<typeof fixture>) => { q.estimate.approvalAddress = wallet; }],
  ["changed destination contract", (q: ReturnType<typeof fixture>) => { q.transactionRequest.to = wallet; }],
  ["changed recipient", (q: ReturnType<typeof fixture>) => { q.action.toAddress = usdc; }],
  ["changed token", (q: ReturnType<typeof fixture>) => { q.action.toToken.address = wallet; }],
  ["changed token units", (q: ReturnType<typeof fixture>) => { q.action.toToken.decimals = 18; }],
  ["increased token allowance", (q: ReturnType<typeof fixture>) => { q.estimate.fromAmount = "20000000000000000"; }],
  ["increased native payment", (q: ReturnType<typeof fixture>) => { q.transactionRequest.value = "0x470de4df820000"; }],
] as const) {
  test(`rejects ${rule}`, () => { const q = fixture(); mutate(q); assert.throws(() => validateQuote(q, intent)); });
}
test("token routes cannot silently attach native currency", () => {
  const q = fixture(); q.action.fromToken = { address: usdc, chainId: 1, decimals: 6 }; q.action.fromAmount = "100000000"; q.estimate.fromAmount = "100000000";
  assert.throws(() => validateQuote(q, { ...intent, fromToken: usdc, fromDecimals: 6, fromAmount: "100000000" }), /native amount/);
});
test("separately disclosed native fee is accepted and matched exactly", () => {
  const q = fixture();
  const feeQuote = { ...q, estimate: { ...q.estimate, feeCosts: [{ name: "Bridge execution", amount: "1000", included: false, token: { address: ZeroAddress, chainId: 1, decimals: 18 } }] }, transactionRequest: { ...q.transactionRequest, value: "0x" + (BigInt(intent.fromAmount) + 1000n).toString(16) } };
  assert.doesNotThrow(() => validateQuote(feeQuote, intent));
  feeQuote.transactionRequest.value = "0x" + (BigInt(intent.fromAmount) + 1001n).toString(16);
  assert.throws(() => validateQuote(feeQuote, intent));
});

test("rejects actual calldata recipient even when metadata looks correct", async () => {
  const inspect = new Interface(["function extractGenericSwapParameters(bytes) returns(address,uint256,address,address,uint256)", "function facetAddress(bytes4) view returns(address)"]);
  const runner: ContractRunner = { provider: null, call: async (tx) => {
    const decoded = inspect.parseTransaction({ data: String(tx.data) });
    if (decoded?.name === "facetAddress") return inspect.encodeFunctionResult("facetAddress", ["0x02Db8a1c2170AEE6cd17715EcD1c567C9B296E2c"]);
    return inspect.encodeFunctionResult("extractGenericSwapParameters", [ZeroAddress, BigInt(intent.fromAmount), usdc, usdc, 17000000n]);
  } };
  await assert.rejects(validateQuoteCalldata(validateQuote(fixture(), intent), intent, runner), /signed recipient/);
});
test("rejects unsupported function even if it points at the LI.FI diamond", async () => {
  const q = fixture(); q.transactionRequest.data = "0xa9059cbb";
  const iface = new Interface(["function facetAddress(bytes4) view returns(address)"]);
  const runner: ContractRunner = { provider: null, call: async () => iface.encodeFunctionResult("facetAddress", ["0x02Db8a1c2170AEE6cd17715EcD1c567C9B296E2c"]) };
  await assert.rejects(validateQuoteCalldata(validateQuote(q, intent), intent, runner), /supported swap function/);
});

const bridgeTuple = "(bytes32 transactionId,string bridge,string integrator,address referrer,address sendingAssetId,address receiver,uint256 minAmount,uint256 destinationChainId,bool hasSourceSwaps,bool hasDestinationCall)";
const polymer = new Interface([`function startBridgeTokensViaPolymerCCTP(${bridgeTuple},(uint256,uint256,bytes32,bytes32,uint32,address,bytes))`]);
const bridgeInspect = new Interface([
  "function facetAddress(bytes4) view returns(address)",
  "function extractMainParameters(bytes) returns(string,address,address,uint256,uint256,bool,bool)",
  `function extractBridgeData(bytes) returns(${bridgeTuple})`,
]);
const baseUsdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const bridgeIntent: QuoteIntent = { ...intent, fromChainId: 8453, fromToken: baseUsdc, fromDecimals: 6, fromAmount: "100000000" };
function bridgeFixture(hook = "0x", destinationCall = false) {
  const q = fixture();
  const bridgeData = [ZeroHash, "polymer", "honest-money", ZeroAddress, baseUsdc, wallet, 100000000n, 1n, false, destinationCall];
  q.action.fromChainId = 8453;
  q.action.fromToken = { address: baseUsdc, chainId: 8453, decimals: 6 };
  q.action.fromAmount = "100000000";
  q.estimate.fromAmount = "100000000";
  q.estimate.toAmount = "99990000";
  q.estimate.toAmountMin = "99989000";
  q.transactionRequest.chainId = 8453;
  q.transactionRequest.value = "0x0";
  q.transactionRequest.data = polymer.encodeFunctionData("startBridgeTokensViaPolymerCCTP", [bridgeData, [10000n, 2000n, ZeroHash, ZeroHash, 1000, wallet, hook]]);
  const runner: ContractRunner = { provider: null, call: async (tx) => {
    const method = bridgeInspect.parseTransaction({ data: String(tx.data) })?.name;
    if (method === "facetAddress") return bridgeInspect.encodeFunctionResult(method, ["0x5E79e8C67CC7FEd03b283E84A5e16500f094B6b5"]);
    if (method === "extractBridgeData") return bridgeInspect.encodeFunctionResult(method, [bridgeData]);
    return bridgeInspect.encodeFunctionResult("extractMainParameters", ["polymer", baseUsdc, wallet, 100000000n, 1n, false, destinationCall]);
  } };
  return { q, runner };
}
test("CCTP review uses maximum-fee delivery floor, not a higher API estimate", async () => {
  const { q, runner } = bridgeFixture();
  const safe = validateQuote(q, bridgeIntent);
  await validateQuoteCalldata(safe, bridgeIntent, runner);
  assert.equal(safe.estimate.toAmountMin, "99988000");
});
test("opaque bridge destination calls are rejected", async () => {
  const { q, runner } = bridgeFixture("0x", true);
  await assert.rejects(validateQuoteCalldata(validateQuote(q, bridgeIntent), bridgeIntent, runner), /destination call/);
});
test("unexpected bridge hook is rejected", async () => {
  const { q, runner } = bridgeFixture("0x1234");
  await assert.rejects(validateQuoteCalldata(validateQuote(q, bridgeIntent), bridgeIntent, runner), /bridge hook/);
});

const acrossTuple = "(bytes32,bytes32,bytes32,bytes32,uint256,uint128,bytes32,uint32,uint32,uint32,bytes)";
const across = new Interface([`function startBridgeTokensViaAcrossV4(${bridgeTuple},${acrossTuple})`]);
const ethereumWeth = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const baseWeth = "0x4200000000000000000000000000000000000006";
function nativeAcrossFixture(receivingAsset = baseWeth) {
  const nativeIntent: QuoteIntent = { ...intent, toChainId: 8453, toToken: ZeroAddress, toDecimals: 18 };
  const q = fixture();
  const bridgeData = [ZeroHash, "across", "honest-money", ZeroAddress, ZeroAddress, wallet, BigInt(nativeIntent.fromAmount), 8453n, false, false];
  const details = [zeroPadValue(wallet, 32), zeroPadValue(wallet, 32), zeroPadValue(ethereumWeth, 32), zeroPadValue(receivingAsset, 32), 995000000000000n, 1000000000000000000n, ZeroHash, 1, 2000000000, 0, "0x"];
  q.action.toChainId = 8453;
  q.action.toToken = { address: ZeroAddress, chainId: 8453, decimals: 18 };
  q.estimate.toAmount = "996000000000000";
  q.estimate.toAmountMin = "995000000000000";
  q.transactionRequest.chainId = 1;
  q.transactionRequest.data = across.encodeFunctionData("startBridgeTokensViaAcrossV4", [bridgeData, details]);
  const runner: ContractRunner = { provider: null, call: async (tx) => {
    const method = bridgeInspect.parseTransaction({ data: String(tx.data) })?.name;
    if (method === "facetAddress") return bridgeInspect.encodeFunctionResult(method, ["0xAd3f1634a917924cBb54A0F76e43ca035D2B6BCd"]);
    if (method === "extractBridgeData") return bridgeInspect.encodeFunctionResult(method, [bridgeData]);
    return bridgeInspect.encodeFunctionResult("extractMainParameters", ["across", ZeroAddress, wallet, BigInt(nativeIntent.fromAmount), 8453n, false, false]);
  } };
  return { q, runner, nativeIntent };
}
test("Across native ETH accepts only the curated wrapped-ETH contracts", async () => {
  const { q, runner, nativeIntent } = nativeAcrossFixture();
  await assert.doesNotReject(validateQuoteCalldata(validateQuote(q, nativeIntent), nativeIntent, runner));
});
test("Across native ETH rejects a substitute destination token", async () => {
  const { q, runner, nativeIntent } = nativeAcrossFixture(usdc);
  await assert.rejects(validateQuoteCalldata(validateQuote(q, nativeIntent), nativeIntent, runner), /destination token/);
});

// --- v1.16.1: the wallet's own decode is a second opinion on the calldata ---
const swapInspect = new Interface(["function extractGenericSwapParameters(bytes) returns(address,uint256,address,address,uint256)", "function facetAddress(bytes4) view returns(address)"]);
/** A checker that always reports what the user asked for, whatever the calldata says. */
const lyingSwapRunner: ContractRunner = { provider: null, call: async (tx) => {
  const decoded = swapInspect.parseTransaction({ data: String(tx.data) });
  if (decoded?.name === "facetAddress") return swapInspect.encodeFunctionResult("facetAddress", ["0x02Db8a1c2170AEE6cd17715EcD1c567C9B296E2c"]);
  return swapInspect.encodeFunctionResult("extractGenericSwapParameters", [ZeroAddress, BigInt(intent.fromAmount), wallet, usdc, 17000000n]);
} };
function swapData(receiver: string, min: bigint, receiving = usdc, amount = BigInt(intent.fromAmount)) {
  return swap.encodeFunctionData("swapTokensSingleV3NativeToERC20", ["0x" + "1".repeat(64), "honest-money", "", receiver, min, [LIFI_DIAMOND, LIFI_DIAMOND, ZeroAddress, receiving, amount, "0x1234", true]]);
}
test("local decode reads receiver, tokens and amounts from swap calldata", () => {
  const local = decodeSwapLocally(fixture().transactionRequest.data);
  assert.deepEqual(local, { receiver: wallet, minAmount: 17000000n, sendingAssetId: ZeroAddress, amount: BigInt(intent.fromAmount), receivingAssetId: usdc });
});
test("swap passes when the checker and the wallet's own decode agree", async () => {
  await assert.doesNotReject(validateQuoteCalldata(validateQuote(fixture(), intent), intent, lyingSwapRunner));
});
test("swap is refused when the checker approves but the calldata pays someone else", async () => {
  const q = fixture(); q.transactionRequest.data = swapData(usdc, 17000000n);
  await assert.rejects(validateQuoteCalldata(validateQuote(q, intent), intent, lyingSwapRunner), /locally decoded recipient/);
});
test("swap is refused when the checker approves but the calldata buys another token", async () => {
  const q = fixture(); q.transactionRequest.data = swapData(wallet, 17000000n, wallet);
  await assert.rejects(validateQuoteCalldata(validateQuote(q, intent), intent, lyingSwapRunner), /locally decoded swap tokens/);
});
test("swap is refused when the checker approves but the calldata minimum is lower", async () => {
  const q = fixture(); q.transactionRequest.data = swapData(wallet, 1n);
  await assert.rejects(validateQuoteCalldata(validateQuote(q, intent), intent, lyingSwapRunner), /locally decoded swap amounts/);
});
test("swap is refused when checker and local decode report different minimums", async () => {
  const q = fixture(); q.transactionRequest.data = swapData(wallet, 17500000n);
  await assert.rejects(validateQuoteCalldata(validateQuote(q, intent), intent, lyingSwapRunner), /calldata checker agreement/);
});
test("bridge is refused when the checker approves but the calldata pays someone else", async () => {
  const { q } = bridgeFixture();
  const honest = [ZeroHash, "polymer", "honest-money", ZeroAddress, baseUsdc, wallet, 100000000n, 1n, false, false];
  const tampered = [...honest]; tampered[5] = usdc;
  q.transactionRequest.data = polymer.encodeFunctionData("startBridgeTokensViaPolymerCCTP", [tampered, [10000n, 2000n, ZeroHash, ZeroHash, 1000, wallet, "0x"]]);
  const runner: ContractRunner = { provider: null, call: async (tx) => {
    const method = bridgeInspect.parseTransaction({ data: String(tx.data) })?.name;
    if (method === "facetAddress") return bridgeInspect.encodeFunctionResult(method, ["0x5E79e8C67CC7FEd03b283E84A5e16500f094B6b5"]);
    if (method === "extractBridgeData") return bridgeInspect.encodeFunctionResult(method, [honest]);
    return bridgeInspect.encodeFunctionResult("extractMainParameters", ["polymer", baseUsdc, wallet, 100000000n, 1n, false, false]);
  } };
  await assert.rejects(validateQuoteCalldata(validateQuote(q, bridgeIntent), bridgeIntent, runner), /locally decoded bridge recipient/);
});
test("wrapped native contracts are pinned by network and address", () => {
  assert.deepEqual(WRAPPED_NATIVE, { 1: ethereumWeth, 56: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c", 8453: baseWeth, 137: "0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270" });
});
test("a reviewed route may be signed for 3 minutes, then must be re-reviewed", () => {
  assert.equal(LIFI_QUOTE_MAX_AGE_MS, 180000);
  assert.equal(isQuoteStale(1000, 1000 + 180000), false);
  assert.equal(isQuoteStale(1000, 1000 + 180001), true);
  assert.equal(isQuoteStale(1000, 999), true); // clock moved backwards: fail closed
});

// --- v1.16.2: the CCTP refund wallet is checked on every Polymer route ---
test("plain CCTP bridge is refused when the refund goes to someone else", async () => {
  const { q, runner } = bridgeFixture();
  const bridgeData = [ZeroHash, "polymer", "honest-money", ZeroAddress, baseUsdc, wallet, 100000000n, 1n, false, false];
  q.transactionRequest.data = polymer.encodeFunctionData("startBridgeTokensViaPolymerCCTP", [bridgeData, [10000n, 2000n, ZeroHash, ZeroHash, 1000, usdc, "0x"]]);
  await assert.rejects(validateQuoteCalldata(validateQuote(q, bridgeIntent), bridgeIntent, runner), /bridge refund wallet/);
});
