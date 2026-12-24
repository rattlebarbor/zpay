import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { formatUsd, parseUsd } from "../src/money.ts";
import { check } from "../src/policy.ts";
import { DEFAULT_LIMITS, type State } from "../src/store.ts";
import { liveQuote, parseZec, simulateTopup } from "../src/topup.ts";
import { tempStore } from "./helpers.ts";

test("money round-trips without floats", () => {
  assert.equal(parseUsd("$0.29"), 290_000n);
  assert.equal(formatUsd(1_000_001n), "$1.000001");
  assert.equal(formatUsd(2_500_000n), "$2.50");
  for (const bad of ["", "-1", "1e3", "0.0000001", "NaN"]) assert.throws(() => parseUsd(bad));
});

test("limits cover seller, day window and allow list", () => {
  const now = Date.now();
  const state = (at: number, amount: string): State => ({ approvals: [], entries: [{ id: "1", at, seller: "a.test", url: "", payTo: "", amount, status: "paid" }] });
  assert.equal(check(DEFAULT_LIMITS, state(now, "1950000"), "a.test", 100_000n, now).ok, false);
  assert.equal(check(DEFAULT_LIMITS, state(now, "1950000"), "b.test", 100_000n, now).ok, true);
  assert.equal(check(DEFAULT_LIMITS, state(now - 25 * 3600_000, "5000000"), "a.test", 100_000n, now).ok, true);
  assert.equal(check({ ...DEFAULT_LIMITS, allowedSellers: ["b.test"] }, { entries: [], approvals: [] }, "a.test", 1n, now).ok, false);
});

test("encrypted wallets hide the key and need the passphrase", (t) => {
  const s = tempStore(t), address = s.init("base", "correct horse");
  assert.doesNotMatch(readFileSync(join(s.dir, "wallet.json"), "utf8"), /"key"/);
  assert.equal(s.account("correct horse").address, address);
  assert.throws(() => s.account("wrong"), /Wrong passphrase/);
});

test("real-money wallets refuse to be created unencrypted", (t) => {
  assert.throws(() => tempStore(t).init("base", ""), /PASSPHRASE/);
});

test("simulated top-up maths", () => {
  assert.equal(parseZec("0.00000001"), 1n);
  assert.throws(() => parseZec("0"));
  assert.equal(simulateTopup("0.01", parseUsd("500")).units, 4_975_000n);
});

test("live quote is always a dry run (service mocked)", async () => {
  let sent: Record<string, unknown> = {};
  const fake = (async (url: string, init?: RequestInit) => {
    if (url.endsWith("/tokens")) return Response.json([{ assetId: "z", blockchain: "zec", symbol: "ZEC", decimals: 8 }, { assetId: "u", blockchain: "base", symbol: "USDC", decimals: 6 }]);
    sent = JSON.parse(init!.body as string);
    return Response.json({ quote: { amountOutFormatted: "4.9", minAmountOut: "4850000", timeEstimate: 90 } });
  }) as typeof fetch;
  const q = await liveQuote("0.01", "0xabc", "u1refund", fake);
  assert.equal(sent.dry, true);
  assert.equal(sent.amount, "1000000");
  assert.equal(q.minUsdc, "4.850000");
});
