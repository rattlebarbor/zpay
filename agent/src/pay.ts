import { randomUUID } from "node:crypto";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import type { PaymentRequired, PaymentRequirements } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { formatUsd } from "./money.ts";
import { NETWORKS, type NetworkName } from "./networks.ts";
import { check } from "./policy.ts";
import type { Store } from "./store.ts";

const MAX_BODY = 1_000_000;
const TIMEOUT = 30_000;

export interface PaidRequest { url: string; method?: string; body?: string; headers?: Record<string, string> }
export type PayResult =
  | { kind: "ok"; status: number; body: string; paid: string | null; tx?: string }
  | { kind: "refused"; reason: string }
  | { kind: "approval"; id: string; reason: string }
  | { kind: "unconfirmed"; status: number; amount: string; reason: string };

function checkUrl(raw: string, network: NetworkName): URL {
  const url = new URL(raw);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.username || url.password) throw new Error("URLs with embedded credentials are not allowed.");
  if (url.protocol === "https:" && !local) return url;
  if (local && !NETWORKS[network].real && /^https?:$/.test(url.protocol)) return url;
  throw new Error("Only https URLs can be paid (localhost is allowed on the test network).");
}

async function readBody(res: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const c of res.body ?? []) {
    size += c.length;
    if (size > MAX_BODY) throw new Error("Response is larger than 1 MB.");
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Only plain USDC, on our network, with a short-lived signature. Everything else is ignored. */
export function pickRequirement(pr: PaymentRequired, network: NetworkName): PaymentRequirements | null {
  const net = NETWORKS[network];
  const usable = pr.accepts.filter((a) =>
    a.scheme === "exact" && a.network === net.id &&
    a.asset.toLowerCase() === net.usdc.toLowerCase() &&
    /^\d{1,18}$/.test(a.amount) && /^0x[0-9a-fA-F]{40}$/.test(a.payTo) &&
    a.maxTimeoutSeconds > 0 && a.maxTimeoutSeconds <= 600 &&
    (a.extra?.assetTransferMethod ?? "eip3009") === "eip3009");
  return usable.sort((a, b) => (BigInt(a.amount) < BigInt(b.amount) ? -1 : 1))[0] ?? null;
}

export class AgentWallet {
  private http?: x402HTTPClient;
  readonly store: Store;
  constructor(store: Store) { this.store = store; }

  private client(): x402HTTPClient {
    if (!this.http) {
      const net = NETWORKS[this.store.config().network];
      // Our own policy runs before anything is signed, and is stricter than the library's.
      const c = new x402Client().register(net.id, new ExactEvmScheme(this.store.account())).setSpendControls(false);
      this.http = new x402HTTPClient(c);
    }
    return this.http;
  }

  private send(url: URL, req: PaidRequest, extra: Record<string, string> = {}) {
    // Never follow redirects: a signed payment must only reach the host that was checked.
    return fetch(url, {
      method: req.method ?? "GET", body: req.body, headers: { ...req.headers, ...extra },
      redirect: "manual", signal: AbortSignal.timeout(TIMEOUT),
    });
  }

  async preview(req: PaidRequest): Promise<{ free: true; status: number } | { free: false; amount: string | null; payTo?: string }> {
    const { network } = this.store.config();
    const res = await this.send(checkUrl(req.url, network), req);
    if (res.status !== 402) { await res.body?.cancel(); return { free: true, status: res.status }; }
    const chosen = pickRequirement(await this.requirements(res), network);
    return { free: false, amount: chosen && formatUsd(BigInt(chosen.amount)), payTo: chosen?.payTo };
  }

  private async requirements(res: Response): Promise<PaymentRequired> {
    const text = await readBody(res);
    let body: unknown;
    try { body = JSON.parse(text); } catch { /* the header is the canonical place */ }
    return this.client().getPaymentRequiredResponse((n) => res.headers.get(n), body);
  }

  async fetch(req: PaidRequest): Promise<PayResult> {
    const { network } = this.store.config();
    const url = checkUrl(req.url, network);
    const method = (req.method ?? "GET").toUpperCase();
    const first = await this.send(url, req);
    if (first.status >= 300 && first.status < 400) {
      await first.body?.cancel();
      return { kind: "refused", reason: `The seller redirected to ${first.headers.get("location")}. Call that URL directly.` };
    }
    if (first.status !== 402) return { kind: "ok", status: first.status, body: await readBody(first), paid: null };

    const pr = await this.requirements(first);
    const chosen = pickRequirement(pr, network);
    if (!chosen) return { kind: "refused", reason: `The seller doesn't accept USDC on ${network}.` };
    const amount = BigInt(chosen.amount);
    const seller = url.host;

    // Check and reserve in one locked step.
    const gate = await this.store.update((s): { id: string } | PayResult => {
      const now = Date.now();
      const same = s.approvals.filter((a) => a.url === url.href && a.method === method &&
        a.amount === chosen.amount && a.payTo.toLowerCase() === chosen.payTo.toLowerCase());
      const approval = same.find((a) => a.status === "approved");
      if (!approval && same.some((a) => a.status === "denied" && a.at > now - 86_400_000)) {
        return { kind: "refused", reason: "The owner denied this payment." };
      }
      const verdict = check(this.store.config().limits, s, seller, amount, now, !!approval);
      if (!verdict.ok) {
        if (!verdict.needsApproval) return { kind: "refused", reason: verdict.reason };
        let pending = same.find((a) => a.status === "pending");
        if (!pending) {
          pending = { id: randomUUID().slice(0, 8), at: now, method, url: url.href, payTo: chosen.payTo, amount: chosen.amount, status: "pending" };
          s.approvals.push(pending);
        }
        return { kind: "approval", id: pending.id, reason: verdict.reason };
      }
      if (approval) approval.status = "used";
      const id = randomUUID();
      s.entries.push({ id, at: now, seller, url: url.href, payTo: chosen.payTo, amount: chosen.amount, status: "reserved" });
      return { id };
    });
    if ("kind" in gate) return gate;
    const mark = (status: "sent" | "paid" | "released", tx?: string) => this.store.update((s) => {
      const e = s.entries.find((x) => x.id === gate.id)!;
      e.status = status;
      if (tx) e.tx = tx;
    });

    let headers: Record<string, string>;
    try {
      const payload = await this.client().createPaymentPayload({ ...pr, accepts: [chosen] });
      headers = this.client().encodePaymentSignatureHeader(payload);
    } catch (e) {
      await mark("released");
      throw e;
    }

    // From here the seller may hold a valid signature, so the money counts as spent
    // unless we learn otherwise. We never retry a signed payment automatically.
    await mark("sent");
    const unconfirmed = (status: number, reason: string): PayResult => ({ kind: "unconfirmed", status, amount: formatUsd(amount), reason });
    let second: Response;
    try { second = await this.send(url, req, headers); }
    catch (e) { return unconfirmed(0, `No answer after paying: ${(e as Error).message}`); }

    let settled: { success: boolean; transaction?: string } | undefined;
    try { settled = this.client().getPaymentSettleResponse((n) => second.headers.get(n)); } catch { /* absent */ }
    if (settled?.success) await mark("paid", settled.transaction);
    let body: string;
    try { body = await readBody(second); }
    catch (e) { return unconfirmed(second.status, `Couldn't read the response: ${(e as Error).message}`); }
    if (!settled?.success) return unconfirmed(second.status, `The seller did not confirm settlement. It said: ${body.slice(0, 300)}`);
    return { kind: "ok", status: second.status, body, paid: formatUsd(amount), tx: settled.transaction };
  }
}
