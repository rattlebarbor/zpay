import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { AgentWallet, pickRequirement } from "../src/pay.ts";
import { spentSince } from "../src/policy.ts";
import { setup } from "./helpers.ts";

test("pays a small price and records it", async (t) => {
  const { wallet, api, bank, address, store } = await setup(t);
  const r = await wallet.fetch({ url: `${api.url}/weather` });
  assert.equal(r.kind, "ok");
  assert.equal(r.kind === "ok" && r.paid, "$0.01");
  assert.equal(bank.balances.get(address.toLowerCase()), 9_990_000n);
  assert.equal(store.state().entries[0].status, "paid");
});

test("free URLs cost nothing", async (t) => {
  const { wallet, api, store } = await setup(t);
  const r = await wallet.fetch({ url: api.url });
  assert.equal(r.kind === "ok" && r.paid, null);
  assert.equal(store.state().entries.length, 0);
});

test("larger payments wait for approval, which works once", async (t) => {
  const { wallet, api, store } = await setup(t);
  const url = `${api.url}/research`;
  const r = await wallet.fetch({ url });
  assert.equal(r.kind, "approval");
  assert.equal((await wallet.fetch({ url })).kind, "approval");
  assert.equal(store.state().approvals.length, 1, "asking twice reuses the request");
  await store.update((s) => { s.approvals[0].status = "approved"; });
  assert.equal((await wallet.fetch({ url })).kind, "ok");
  assert.equal((await wallet.fetch({ url })).kind, "approval");
});

test("a denied payment stays denied", async (t) => {
  const { wallet, api, store } = await setup(t);
  const url = `${api.url}/research`;
  await wallet.fetch({ url });
  await store.update((s) => { s.approvals[0].status = "denied"; });
  assert.equal((await wallet.fetch({ url })).kind, "refused");
});

test("approval cannot lift the hard per-call limit", async (t) => {
  const { wallet, api, store } = await setup(t);
  assert.equal((await wallet.fetch({ url: `${api.url}/dataset` })).kind, "refused");
  assert.equal(store.state().approvals.length, 0);
});

test("parallel calls from two wallets cannot pass the daily limit", async (t) => {
  const { wallet, api, store } = await setup(t);
  store.setLimits({ ...store.config().limits, perDay: "0.03" });
  const other = new AgentWallet(store);
  const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? wallet : other).fetch({ url: `${api.url}/weather` })));
  assert.equal(rs.filter((r) => r.kind === "ok").length, 3);
  assert.equal(spentSince(store.state(), Date.now()), 30_000n);
});

test("a failed settlement still counts against the budget", async (t) => {
  const { wallet, api, store } = await setup(t, { settle: async () => ({ success: false, transaction: "", errorReason: "nope" }) });
  const r = await wallet.fetch({ url: `${api.url}/weather` });
  assert.equal(r.kind, "unconfirmed");
  assert.equal(store.state().entries[0].status, "sent");
  assert.equal(spentSince(store.state(), Date.now()), 10_000n);
});

test("a redirect never receives a signature", async (t) => {
  const { wallet, api } = await setup(t);
  const seen: unknown[] = [];
  const s = createServer((q, r) => { seen.push(q.headers["payment-signature"]); r.writeHead(302, { location: `${api.url}/weather` }).end(); });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => { s.close(); s.closeAllConnections(); });
  assert.equal((await wallet.fetch({ url: `http://127.0.0.1:${(s.address() as AddressInfo).port}` })).kind, "refused");
  assert.deepEqual(seen, [undefined]);
});

test("plain http and embedded credentials are refused", async (t) => {
  const { wallet } = await setup(t);
  await assert.rejects(wallet.fetch({ url: "http://example.com/x" }), /https/);
  await assert.rejects(wallet.fetch({ url: "https://a:b@example.com" }), /credentials/);
});

test("other tokens, networks and long-lived signatures are ignored", () => {
  const good = { scheme: "exact", network: "eip155:84532" as const, asset: "0x036CbD53842c5426634e7929541eC2318f3dCF7e", amount: "10", payTo: "0x000000000000000000000000000000000000dEaD", maxTimeoutSeconds: 60, extra: {} };
  const pick = (o: object) => pickRequirement({ x402Version: 2, resource: { url: "https://x.test" }, accepts: [{ ...good, ...o }] }, "base-sepolia");
  assert.ok(pick({}));
  for (const bad of [{ asset: good.payTo }, { network: "eip155:8453" }, { scheme: "upto" }, { maxTimeoutSeconds: 86400 }, { amount: "-1" }, { extra: { assetTransferMethod: "permit2" } }]) assert.equal(pick(bad), null, JSON.stringify(bad));
});
