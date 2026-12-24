export const NETWORKS = {
  "base-sepolia": {
    id: "eip155:84532",
    chainId: 84532,
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    usdcName: "USDC",
    rpc: "https://sepolia.base.org",
    real: false,
  },
  base: {
    id: "eip155:8453",
    chainId: 8453,
    usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    usdcName: "USD Coin",
    rpc: "https://mainnet.base.org",
    real: true,
  },
} as const;
export type NetworkName = keyof typeof NETWORKS;
