import { createPublicClient, erc20Abi, http } from "viem";
import { formatUsd } from "./money.ts";
import { NETWORKS } from "./networks.ts";
import type { Store } from "./store.ts";

export async function onchainBalance(store: Store): Promise<string> {
  const net = NETWORKS[store.config().network];
  const client = createPublicClient({ transport: http(net.rpc, { timeout: 10_000, retryCount: 1 }) });
  return formatUsd(await client.readContract({ address: net.usdc, abi: erc20Abi, functionName: "balanceOf", args: [store.address() as `0x${string}`] }));
}
