<p align="center">
  <a href="https://zpay-production.up.railway.app"><img src="brand/zpay-banner-1500x500.png" alt="A smiling robot built from black tiles sends payments to a large Z" width="100%"></a>
</p>

<h1 align="center">Your agent pays. You stay private.</h1>

<p align="center">
  Fund an AI agent with shielded ZEC and let it pay for <a href="https://x402.org">x402</a> APIs from its own wallet, away from yours.
</p>

<p align="center">
  <a href="https://github.com/rattlebarbor/zpay/actions/workflows/test.yml"><img src="https://github.com/rattlebarbor/zpay/actions/workflows/test.yml/badge.svg" alt="Test status"></a>
  <img src="https://img.shields.io/badge/node-24%2B-0e0c08?labelColor=0e0c08&color=f4b728" alt="Node 24 or newer">
  <img src="https://img.shields.io/badge/license-MIT-0e0c08?labelColor=0e0c08&color=f4b728" alt="MIT license">
  <img src="https://img.shields.io/badge/status-test%20money%20only-0e0c08?labelColor=0e0c08&color=f4b728" alt="Status: test money only">
</p>

<p align="center">
  <b><a href="https://zpay-production.up.railway.app">Website</a></b> ·
  <b><a href="#what-stays-private">What stays private</a></b> ·
  <b><a href="#quick-start">Quick start</a></b> ·
  <b><a href="#safety">Safety</a></b>
</p>

> [!WARNING]
> **Use test money only.** ZPAY has not had an independent security review. The ZEC top-up is simulated, and no payment has been settled on a public blockchain with it yet.

## Why it exists

AI agents are starting to pay for things on their own. On most blockchains, one payment lets anyone look up the rest of the wallet it came from: your balance, your history and what your agent is working on.

ZPAY puts a separate wallet between you and your agent's spending, and it's designed to be funded with **shielded ZEC**. Sellers see the agent's wallet, not your Zcash one.

## What stays private

<img src=".github/assets/privacy.svg" alt="Hidden by shielded ZEC: your Zcash address, your Zcash balance and your past ZEC payments. Still public: the size of each top-up, the agent wallet and its balance, and every USDC payment it makes." width="100%">

ZPAY hides who is behind the agent's wallet, not the payments themselves. The swap service can link a top-up to the agent wallet it funds, and matching times or amounts can give clues too. A fresh wallet for each job and round top-up amounts make that harder.

This describes a shielded top-up, and that part is [still simulated](#what-works-today).

## How it works

<img src=".github/assets/flow.svg" alt="Your agent asks ZPAY for something. ZPAY checks your limits and signs the payment. The paid API gets USDC and answers." width="100%">

Some APIs now charge per request instead of asking for an account. They answer with `402 Payment Required` and a price. ZPAY sits between your agent and those APIs: it reads the price, checks it against your rules, and only then signs a USDC payment.

## You stay in control

<img src=".github/assets/limits.svg" alt="With the default limits, $0.01 is paid automatically, $0.25 waits for your approval, and $0.90 is always blocked." width="100%">

These are the defaults for one call. There are also caps of **$2 per seller** and **$5 in total** over any 24 hours, and you can restrict the agent to a list of sellers.

## Quick start

You need [Node 24 or newer](https://nodejs.org).

```sh
git clone https://github.com/rattlebarbor/zpay
cd zpay/agent
npm install
npm run demo
```

The demo makes a throwaway wallet, buys something, asks for approval, and gets blocked for overspending. It all runs on your machine:

```text
1. New agent wallet 0x2230…C988
2. Simulated top-up: 0.01 ZEC at a made-up $500 -> $4.97 pretend USDC
3. Agent buys a forecast
  paid $0.01 -> {"sample":true,"city":"Lisbon","tempC":17,"sky":"clear"}
4. Agent wants a pricier report
  waiting for approval 57c651fe: $0.25 needs a person's approval.
5. You approve it, and the agent tries again
  paid $0.25 -> {"sample":true,"title":"Tide tables, summarised","pages":4}
6. Agent tries to overspend
  refused: $0.90 would exceed the per-call limit of $0.50.
```

### Connect your agent

Make a test wallet, then add the MCP server to your AI app. This example is for Claude Code:

```sh
npm run cli -- init
claude mcp add zpay -- node "/full/path/to/zpay/agent/src/mcp.ts"
```

The agent gets three tools, and none of them can change a limit, approve a payment or export the key:

| Tool | What it does |
|---|---|
| `budget_status` | Shows the balance, limits and last 24 hours of spending |
| `preview_price` | Checks what a URL costs without paying |
| `paid_fetch` | Calls a URL and pays if it's within your limits |

### Stay in charge

You control the wallet from the command line:

```sh
npm run cli -- status                  # balance, limits and spending
npm run cli -- limit perDay 3          # change a limit
npm run cli -- allow api.example.com   # only pay sellers you list
npm run cli -- approvals               # see what's waiting for you
npm run cli -- approve 57c651fe        # say yes, once
npm run cli -- history                 # recent payments
```

## Try it in your browser

<a href="https://zpay-production.up.railway.app/#try"><img src=".github/assets/demo.png" alt="The website demo, with sliders for spending limits and a receipt listing what the agent bought" width="100%"></a>

The website demo runs the same [limit code](agent/src/policy.ts) as the wallet, with pretend money.

## What happens during a payment

```mermaid
sequenceDiagram
    autonumber
    participant A as Your agent
    participant Z as ZPAY
    participant S as Paid API
    participant F as x402 facilitator
    A->>Z: paid_fetch(url)
    Z->>S: Request
    S-->>Z: 402, price in USDC
    Z->>Z: Check limits and reserve the money
    alt Over a hard limit
        Z-->>A: Refused
    else Above your ask-me line
        Z-->>A: Waiting for approval
    else Within limits
        Z->>S: Same request, with signed payment
        S->>F: Settle
        F-->>S: Settled
        S-->>Z: Answer and receipt
        Z-->>A: Answer
    end
```

## Safety

- **Overspending:** money is reserved under a lock before anything is signed, so parallel calls can't slip past a limit.
- **Unclear outcomes:** once signed, a payment counts as spent even if the seller fails or goes silent. It's never retried automatically.
- **Wrong destination:** ZPAY never follows redirects, so a signed payment only goes to the address that was checked.
- **Wrong token:** it signs only for the official USDC contract on the wallet's own network, for 10 minutes at most.
- **Approvals:** your yes works once, for that URL, price and recipient. It never lifts a hard limit.
- **Real-money wallets:** these can't be created without a `ZPAY_PASSPHRASE` to encrypt the key.

> [!IMPORTANT]
> **An agent with access to your files or terminal can get around the limits.** It could edit `~/.zpay` or run the command line itself. If that matters, run ZPAY as a different user or don't give the agent a shell. Test wallets aren't encrypted unless you set `ZPAY_PASSPHRASE`.

## What works today

| Part | Status |
|---|---|
| Wallet, limits and approvals | Working and tested |
| MCP server | Working and tested |
| Payments to the local x402 demo API | Working and tested |
| Payments on Base Sepolia | Built. The public x402 test facilitator accepts the format, but no funded payment has been settled yet |
| ZEC to USDC price quotes | Built, tested only against a mock of [NEAR Intents](https://docs.near-intents.org) |
| ZEC to USDC top-ups | Simulated |
| Independent security review | Not done |

## Project layout

```text
agent/   wallet, limits, command line, MCP server and tests
web/     the website and its shutter wall
brand/   logo and banner
```

Run the tests with `npm test` in `agent`. To work on the website, run `npm install` and `npm run dev` in `web`.

## License

[MIT](LICENSE). ZPAY is an independent project. It isn't affiliated with the Electric Coin Company, the Zcash Foundation or the x402 Foundation, and it isn't related to other projects named ZPAY.
