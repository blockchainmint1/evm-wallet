import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface, ZeroAddress, type ContractRunner } from "ethers";
import { LIFI_DIAMOND, validateQuote, validateQuoteCalldata, type QuoteIntent } from "./quote-safety";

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