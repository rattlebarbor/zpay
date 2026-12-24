import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { verifyTypedData } from "viem";
import { parseUsd } from "./money.ts";
import { NETWORKS } from "./networks.ts";

const NET = NETWORKS["base-sepolia"];

export interface Settlement { success: boolean; transaction: string; errorReason?: string }
export interface Facilitator { settle(p: PaymentPayload, r: PaymentRequirements): Promise<Settlement> }

/** Runs in memory. Signatures and nonces are checked for real; balances and transactions are pretend. */
export class LocalFacilitator implements Facilitator {
  readonly balances = new Map<string, bigint>();
  private used = new Set<string>();
  credit(address: string, units: bigint) {
    const k = address.toLowerCase();
    this.balances.set(k, (this.balances.get(k) ?? 0n) + units);
  }
  async settle(p: PaymentPayload, r: PaymentRequirements): Promise<Settlement> {
    const fail = (errorReason: string): Settlement => ({ success: false, transaction: "", errorReason });
    const { authorization: a, signature } = p.payload as {
      signature: `0x${string}`;
      authorization: { from: `0x${string}`; to: `0x${string}`; value: string; validAfter: string; validBefore: string; nonce: `0x${string}` };
    };
    const now = Math.floor(Date.now() / 1000);
    if (a.to.toLowerCase() !== r.payTo.toLowerCase()) return fail("wrong_recipient");
    if (BigInt(a.value) !== BigInt(r.amount)) return fail("wrong_amount");
    if (Number(a.validAfter) > now || Number(a.validBefore) <= now) return fail("expired");
    const valid = await verifyTypedData({
      address: a.from, signature, primaryType: "TransferWithAuthorization",
      domain: { name: NET.usdcName, version: "2", chainId: NET.chainId, verifyingContract: NET.usdc },
      types: { TransferWithAuthorization: [
        { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
      ] },
      message: { ...a, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore) },
    });
    if (!valid) return fail("bad_signature");
    const from = a.from.toLowerCase(), nonce = `${from}:${a.nonce}`, balance = this.balances.get(from) ?? 0n;
    if (this.used.has(nonce)) return fail("nonce_reused");
    if (balance < BigInt(a.value)) return fail("insufficient_funds");
    this.used.add(nonce);
    this.balances.set(from, balance - BigInt(a.value));
    return { success: true, transaction: `demo-${randomBytes(8).toString("hex")}` };
  }
}

/** Settles test USDC on Base Sepolia through a public facilitator. */
export class RemoteFacilitator implements Facilitator {
  private url: string;
  constructor(url = "https://x402.org/facilitator") { this.url = url; }
  async call(path: "verify" | "settle", p: PaymentPayload, r: PaymentRequirements) {
    const res = await fetch(`${this.url}/${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({ x402Version: p.x402Version, paymentPayload: p, paymentRequirements: r }),
    });
    return await res.json() as Record<string, unknown>;
  }
  async settle(p: PaymentPayload, r: PaymentRequirements) { return await this.call("settle", p, r) as unknown as Settlement; }
}

const PAID: Record<string, { price: string; about: string; data: unknown }> = {
  "/weather": { price: "0.01", about: "Sample forecast", data: { sample: true, city: "Lisbon", tempC: 17, sky: "clear" } },
  "/research": { price: "0.25", about: "Sample research brief", data: { sample: true, title: "Tide tables, summarised", pages: 4 } },
  "/dataset": { price: "0.90", about: "Sample dataset", data: { sample: true, rows: 12000 } },
};

export async function startDemoApi(facilitator: Facilitator, payTo = "0x000000000000000000000000000000000000dEaD", port = 0) {
  const server = createServer(async (req, res) => {
    const json = (status: number, body: unknown, headers = {}) =>
      res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));
    try {
      const path = new URL(req.url ?? "/", "http://x").pathname;
      const item = PAID[path];
      if (!item) return path === "/" ? json(200, { free: true, paid: Object.keys(PAID) }) : json(404, { error: "not found" });
      const want: PaymentRequirements = {
        scheme: "exact", network: NET.id, asset: NET.usdc, amount: parseUsd(item.price).toString(),
        payTo, maxTimeoutSeconds: 60, extra: { name: NET.usdcName, version: "2" },
      };
      const required = { x402Version: 2, resource: { url: `http://${req.headers.host}${path}`, description: item.about, mimeType: "application/json" }, accepts: [want] };
      const signed = req.headers["payment-signature"];
      if (typeof signed !== "string") return json(402, { error: "payment required" }, { "payment-required": encodePaymentRequiredHeader(required) });
      const result = await facilitator.settle(decodePaymentSignatureHeader(signed), want);
      if (!result.success) return json(402, { error: result.errorReason }, { "payment-required": encodePaymentRequiredHeader({ ...required, error: result.errorReason }) });
      json(200, item.data, { "payment-response": encodePaymentResponseHeader({ success: true, transaction: result.transaction, network: NET.id }) });
    } catch (e) { json(400, { error: (e as Error).message }); }
  });
  await new Promise<void>((ok, bad) => { server.once("error", bad); server.listen(port, "127.0.0.1", ok); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); }) };
}
