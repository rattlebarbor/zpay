/** The whole story in one command. Uses a throwaway wallet and no real money. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalFacilitator, startDemoApi } from "./demo-api.ts";
import { formatUsd, parseUsd } from "./money.ts";
import { AgentWallet, type PayResult } from "./pay.ts";
import { spentSince } from "./policy.ts";
import { Store } from "./store.ts";
import { simulateTopup } from "./topup.ts";

const dir = mkdtempSync(join(tmpdir(), "zpay-demo-"));
const store = new Store(dir), bank = new LocalFacilitator(), api = await startDemoApi(bank);
const say = (r: PayResult) => console.log("  " + (
  r.kind === "ok" ? `paid ${r.paid} -> ${r.body}` : r.kind === "approval" ? `waiting for approval ${r.id}: ${r.reason}` : `${r.kind}: ${r.reason}`));
try {
  const address = store.init("base-sepolia", ""), wallet = new AgentWallet(store);
  console.log(`1. New agent wallet ${address}`);
  const { quote, units } = simulateTopup("0.01", parseUsd("500"));
  bank.credit(address, units);
  console.log(`2. Simulated top-up: ${quote.zec} ZEC at a made-up $500 -> $${quote.usdc} pretend USDC`);
  console.log("3. Agent buys a forecast");
  say(await wallet.fetch({ url: `${api.url}/weather` }));
  console.log("4. Agent wants a pricier report");
  const asked = await wallet.fetch({ url: `${api.url}/research` });
  say(asked);
  if (asked.kind === "approval") {
    await store.update((s) => { s.approvals.find((a) => a.id === asked.id)!.status = "approved"; });
    console.log("5. You approve it, and the agent tries again");
    say(await wallet.fetch({ url: `${api.url}/research` }));
  }
  console.log("6. Agent tries to overspend");
  say(await wallet.fetch({ url: `${api.url}/dataset` }));
  console.log(`\nSpent ${formatUsd(spentSince(store.state(), Date.now()))}, balance ${formatUsd(bank.balances.get(address.toLowerCase())!)}. Nothing here touched a blockchain.`);
} finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
