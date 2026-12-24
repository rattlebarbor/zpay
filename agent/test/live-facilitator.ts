/** Optional network check: does the public x402 test facilitator accept our payment format? Uses an empty throwaway key. */
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { RemoteFacilitator } from "../src/demo-api.ts";
import { NETWORKS } from "../src/networks.ts";
const net = NETWORKS["base-sepolia"];
const want = { scheme: "exact", network: net.id, asset: net.usdc, amount: "10000", payTo: privateKeyToAccount(generatePrivateKey()).address, maxTimeoutSeconds: 60, extra: { name: net.usdcName, version: "2" } };
const client = new x402Client().register(net.id, new ExactEvmScheme(privateKeyToAccount(generatePrivateKey())));
const payload = await client.createPaymentPayload({ x402Version: 2, resource: { url: "https://example.com/" }, accepts: [want] });
console.log(await new RemoteFacilitator().call("verify", payload, want));
