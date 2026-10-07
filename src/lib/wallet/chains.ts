export type ChainId = "ethereum" | "bsc" | "base" | "polygon" | "zerochill";

export type ChainInfo = {
  id: ChainId;
  name: string;
  chainId: number;
  symbol: string;
  rpc: string;
  rpcs: string[];
  explorer: string;
  tokens: TokenInfo[];
};

export type TokenInfo = {
  symbol: string;
  name: string;
  address: string;
  decimals: number;
};

export const CHAINS: Record<ChainId, ChainInfo> = {
  ethereum: {
    id: "ethereum",
    name: "Ethereum",
    chainId: 1,
    symbol: "ETH",
    rpc: "/api/public/rpc/eth-mainnet",
    rpcs: ["/api/public/rpc/eth-mainnet"],
    explorer: "https://etherscan.io",
    tokens: [
      { symbol: "USDC", name: "USD Coin", address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 },
      { symbol: "PYUSD", name: "PayPal USD", address: "0x6c3ea9036406852006290770BEdFcAbA0e23A0e8", decimals: 6 },
      { symbol: "USDT", name: "Tether", address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6 },
      { symbol: "DAI", name: "Dai", address: "0x6B175474E89094C44Da98b954EedeAC495271d0F", decimals: 18 },
      { symbol: "WETH", name: "Wrapped Ether", address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", decimals: 18 },
    ],
  },
  bsc: {
    id: "bsc",
    name: "BNB Smart Chain",
    chainId: 56,
    symbol: "BNB",
    rpc: "/api/public/rpc/bnb-mainnet",
    rpcs: ["/api/public/rpc/bnb-mainnet"],
    explorer: "https://bscscan.com",
    tokens: [
      { symbol: "USDC", name: "USD Coin", address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", decimals: 18 },
      { symbol: "USDT", name: "Tether", address: "0x55d398326f99059fF775485246999027B3197955", decimals: 18 },
      { symbol: "BUSD", name: "Binance USD", address: "0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56", decimals: 18 },
      { symbol: "WBNB", name: "Wrapped BNB", address: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c", decimals: 18 },
    ],
  },
  base: {
    id: "base",
    name: "Base",
    chainId: 8453,
    symbol: "ETH",
    rpc: "/api/public/rpc/base-mainnet",
    rpcs: ["/api/public/rpc/base-mainnet"],
    explorer: "https://basescan.org",
    tokens: [
      { symbol: "USDC", name: "USD Coin", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 },
      { symbol: "DAI", name: "Dai", address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", decimals: 18 },
      { symbol: "WETH", name: "Wrapped Ether", address: "0x4200000000000000000000000000000000000006", decimals: 18 },
    ],
  },
  polygon: {
    id: "polygon",
    name: "Polygon",
    chainId: 137,
    symbol: "POL",
    rpc: "/api/public/rpc/polygon-mainnet",
    rpcs: ["/api/public/rpc/polygon-mainnet"],
    explorer: "https://polygonscan.com",
    tokens: [
      { symbol: "USDC", name: "USD Coin (native)", address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", decimals: 6 },
      { symbol: "USDC.e", name: "USD Coin (bridged)", address: "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174", decimals: 6 },
      { symbol: "USDT", name: "Tether", address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", decimals: 6 },
      { symbol: "DAI", name: "Dai", address: "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063", decimals: 18 },
      { symbol: "WETH", name: "Wrapped Ether", address: "0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619", decimals: 18 },
      { symbol: "WPOL", name: "Wrapped POL", address: "0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270", decimals: 18 },
    ],
  },
  zerochill: {
    id: "zerochill",
    name: "Zero Chill",
    chainId: 90031273,
    symbol: "ZCU",
    rpc: "/api/public/zerochill-rpc",
    rpcs: ["/api/public/zerochill-rpc"],
    explorer: "https://mempool.zerochill.com",
    tokens: [],
  },
};

export const CHAIN_LIST: ChainInfo[] = [CHAINS.ethereum, CHAINS.bsc, CHAINS.base, CHAINS.polygon, CHAINS.zerochill];
