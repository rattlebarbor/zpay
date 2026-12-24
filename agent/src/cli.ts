#!/usr/bin/env node
import { onchainBalance } from "./balance.ts";
import { RemoteFacilitator, startDemoApi } from "./demo-api.ts";
import { formatUsd, parseUsd } from "./money.ts";
import type { NetworkName } from "./networks.ts";
import { NETWORKS } from "./networks.ts";
import { AgentWallet } from "./pay.ts";
import { spentSince } from "./policy.ts";
import { Store, type Limits } from "./store.ts";
import { liveQuote } from "./topup.ts";

const HELP = `zpay: your agent pays, you stay private

  init [base-sepolia|base]       create a wallet (test network by default)
  status                         address, balance, limits and spending
  limit <name> <dollars>         perCall, perDay, perSellerPerDay, approveAbove
  allow <host> / disallow <host> restrict which sellers can be paid
  approvals                      list payments waiting for you
  approve <id> / deny <id>       decide one
  history                        recent payments
  fetch <url>                    call a URL, paying within your limits
  quote <zec> <zcash-refund-address>   price-only ZEC to USDC quote, moves nothing
  demo-api <0x-address>          paid sample API that settles test USDC on Base Sepolia`;

const [cmd, a, b] = process.argv.slice(2);
const store = new Store();
const need = (v: string | undefined, what: string) => { if (!v) throw new Error(`Missing ${what}. Run zpay with no arguments for help.`); return v; };

async function main() {
  switch (cmd) {
    case "init": {
      const network = (a ?? "base-sepolia") as NetworkName;
      if (!(network in NETWORKS)) throw new Error(`Unknown network "${a}".`);
      console.log(`Wallet ${store.init(network)} on ${network}, saved in ${store.dir}`);
      if (!process.env.ZPAY_PASSPHRASE) console.log("The key is not encrypted. Fine for test money only.");
      return;
    }
    case "status": {
      const { network, limits } = store.config();
      const balance = await onchainBalance(store).catch(() => "unavailable (network unreachable)");
      console.log(`Address  ${store.address()}\nNetwork  ${network}\nBalance  ${balance} USDC\nSpent    ${formatUsd(spentSince(store.state(), Date.now()))} in the last 24 hours\nLimits   ${JSON.stringify(limits, null, 2)}`);
      return;
    }
    case "limit": {
      const names = ["perCall", "perDay", "perSellerPerDay", "approveAbove"] as const;
      const name = names.find((n) => n === a);
      if (!name) throw new Error(`Limit must be one of ${names.join(", ")}.`);
      parseUsd(need(b, "amount"));
      store.setLimits({ ...store.config().limits, [name]: b.replace("$", "") } as Limits);
      return console.log(`${name} is now $${b.replace("$", "")}`);
    }
    case "allow": case "disallow": {
      const host = need(a, "host").toLowerCase(), { limits } = store.config();
      const rest = limits.allowedSellers.filter((h) => h !== host);
      const allowedSellers = cmd === "allow" ? [...rest, host] : rest;
      store.setLimits({ ...limits, allowedSellers });
      return console.log(allowedSellers.length ? `Allowed sellers: ${allowedSellers.join(", ")}` : "No seller list set, so any seller is allowed within your limits.");
    }
    case "approvals": {
      const list = store.state().approvals.filter((x) => x.status === "pending");
      return console.log(list.map((x) => `${x.id}  ${formatUsd(BigInt(x.amount))}  ${x.method} ${x.url}  to ${x.payTo}`).join("\n") || "Nothing is waiting.");
    }
    case "approve": case "deny":
      need(a, "approval id");
      await store.update((s) => {
        const x = s.approvals.find((y) => y.id === a && y.status === "pending");
        if (!x) throw new Error(`No pending approval "${a}".`);
        x.status = cmd === "approve" ? "approved" : "denied";
      });
      return console.log(cmd === "approve" ? "Approved once. The agent can try again." : "Denied.");
    case "history":
      return console.log(store.state().entries.slice(-20).map((e) => `${new Date(e.at).toLocaleString()}  ${e.status.padEnd(8)}  ${formatUsd(BigInt(e.amount))}  ${e.url}  ${e.tx ?? ""}`).join("\n") || "No payments yet.");
    case "fetch": return console.log(JSON.stringify(await new AgentWallet(store).fetch({ url: need(a, "url") }), null, 2));
    case "quote": return console.log(JSON.stringify(await liveQuote(need(a, "ZEC amount"), store.address(), need(b, "Zcash refund address")), null, 2));
    case "demo-api": {
      const payTo = need(a, "your receiving address (usage: demo-api <0x address>)");
      const api = await startDemoApi(new RemoteFacilitator(), payTo, 4021);
      return console.log(`Paid sample API on ${api.url}. Try ${api.url}/weather`);
    }
    default: console.log(HELP);
  }
}
main().catch((e) => { console.error((e as Error).message); process.exitCode = 1; });
