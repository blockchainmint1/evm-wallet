import { Contract, FallbackProvider, JsonRpcProvider, Wallet, formatUnits, parseUnits } from "ethers";
export { formatUnits };
import { CHAINS, type ChainId, type TokenInfo } from "./chains";
import { getEffectiveGasPrice, getFeeFields } from "./fees";
import { releaseNonce, reserveNonce } from "./nonce";
import { broadcastSignedTransaction } from "./broadcast";


const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function transfer(address to, uint256 value) returns (bool)",
];

type AnyProvider = FallbackProvider | JsonRpcProvider;
const providerCache = new Map<ChainId, AnyProvider>();

function absolute(url: string) {
  if (!url.startsWith("/")) return url;
  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8080";
  return origin + url;
}

function makeJsonRpc(url: string, chainId: number) {
  // batchMaxCount: 1 disables JSON-RPC batching — several endpoints reject
  // batches larger than 3. ethers needs an absolute URL for same-origin proxies.
  return new JsonRpcProvider(absolute(url), chainId, { staticNetwork: true, batchMaxCount: 1 });
}

export function getProvider(chainId: ChainId): AnyProvider {
  let p = providerCache.get(chainId);
  if (!p) {
    const chain = CHAINS[chainId];
    const urls = chain.rpcs?.length ? chain.rpcs : [chain.rpc];
    if (urls.length === 1) {
      // Single endpoint: talk to it directly. FallbackProvider with one runner
      // throws "no runners?!" as soon as that runner stalls or errors once.
      p = makeJsonRpc(urls[0], chain.chainId);
    } else {
      const providers = urls.map((url, i) => ({
        provider: makeJsonRpc(url, chain.chainId),
        priority: i + 1,
        stallTimeout: i === 0 ? 10000 : 4000,
        weight: i === 0 ? 2 : 1,
      }));
      p = new FallbackProvider(providers, chain.chainId, { quorum: 1 });
    }
    providerCache.set(chainId, p);
  }
  return p;
}

export async function getNativeBalance(chainId: ChainId, address: string) {
  const p = getProvider(chainId);
  const bal = await p.getBalance(address);
  return { raw: bal, formatted: formatUnits(bal, 18) };
}

export async function getTokenBalance(chainId: ChainId, token: TokenInfo, address: string) {
  const p = getProvider(chainId);
  const c = new Contract(token.address, ERC20_ABI, p);
  const bal: bigint = await c.balanceOf(address);
  return { raw: bal, formatted: formatUnits(bal, token.decimals) };
}

export async function fetchTokenMeta(chainId: ChainId, contractAddress: string): Promise<TokenInfo> {
  const p = getProvider(chainId);
  const c = new Contract(contractAddress, ERC20_ABI, p);
  const [symbol, name, decimals] = await Promise.all([c.symbol(), c.name(), c.decimals()]);
  return { symbol, name, address: contractAddress, decimals: Number(decimals) };
}

export async function sendNative(opts: {
  chainId: ChainId;
  privateKey: string;
  to: string;
  amount: string; // human-readable, e.g. "0.01"
}) {
  const p = getProvider(opts.chainId);
  const wallet = new Wallet(opts.privateKey, p);
  const fee = await getFeeFields(opts.chainId, p);
  return sendWalletTransaction(opts.chainId, wallet, { to: opts.to, value: parseUnits(opts.amount, 18), ...fee });
}

export async function sendToken(opts: {
  chainId: ChainId;
  privateKey: string;
  token: TokenInfo;
  to: string;
  amount: string;
}) {
  const p = getProvider(opts.chainId);
  const wallet = new Wallet(opts.privateKey, p);
  const c = new Contract(opts.token.address, ERC20_ABI, wallet);
  const fee = await getFeeFields(opts.chainId, p);
  const tx = await c.transfer.populateTransaction(opts.to, parseUnits(opts.amount, opts.token.decimals));
  return sendWalletTransaction(opts.chainId, wallet, { ...tx, ...fee });
}

/**
 * Populate and sign once. Fee floors from fees.ts are applied here when the
 * caller didn't supply them, so no path can skip them. A reservation is
 * released whenever the transaction fails to reach the network.
 */
export async function sendWalletTransaction(chainId: ChainId, wallet: Wallet, request: import("ethers").TransactionRequest) {
  const provider = getProvider(chainId);
  const numericChain = CHAINS[chainId].chainId;
  const hasFees = request.gasPrice != null || request.maxFeePerGas != null;
  const fee = hasFees ? {} : await getFeeFields(chainId, provider);
  const nonce = await reserveNonce(provider, numericChain, wallet.address);
  let signed: string;
  try {
    const populated = await wallet.populateTransaction({ ...request, ...fee, nonce, chainId: numericChain });
    signed = await wallet.signTransaction(populated);
  } catch (error) {
    releaseNonce(numericChain, wallet.address, nonce);
    throw error;
  }
  try {
    return await broadcastSignedTransaction(provider, signed);
  } catch (error) {
    // Nothing is on-chain, so the reserved nonce can be reused by the next send.
    releaseNonce(numericChain, wallet.address, nonce);
    throw error;
  }
}


/** Estimate the max native amount that can be swept (balance minus gas cost). */
export async function estimateNativeSweep(chainId: ChainId, from: string) {
  const p = getProvider(chainId);
  const [bal, maxFee] = await Promise.all([p.getBalance(from), getEffectiveGasPrice(chainId, p)]);
  const gasLimit = 21000n;
  const cost = gasLimit * maxFee;
  const sendable = bal > cost ? bal - cost : 0n;
  return {
    balance: bal,
    cost,
    sendable,
    formattedBalance: formatUnits(bal, 18),
    formattedCost: formatUnits(cost, 18),
    formattedSendable: formatUnits(sendable, 18),
  };
}

/** Estimate the gas cost (in wei) of a single 21k native transfer on this chain. */
export async function getNativeSweepCost(chainId: ChainId): Promise<bigint> {
  const p = getProvider(chainId);
  const maxFee = await getEffectiveGasPrice(chainId, p);
  return 21000n * maxFee;
}

/** Network cost for this exact token sweep, with the same 20% gas headroom used at signing. */
export async function estimateTokenSweepCost(chainId: ChainId, token: TokenInfo, from: string, to: string, amount: bigint): Promise<bigint> {
  if (amount <= 0n) throw new Error("Token amount must be positive.");
  const p = getProvider(chainId);
  const contract = new Contract(token.address, ERC20_ABI, p);
  const data = contract.interface.encodeFunctionData("transfer", [to, amount]);
  const [estimatedGas, maxFee] = await Promise.all([
    p.estimateGas({ from, to: token.address, data, value: 0n }),
    getEffectiveGasPrice(chainId, p),
  ]);
  return ((estimatedGas * 12n) / 10n) * maxFee;
}

