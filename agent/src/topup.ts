/**
 * ZEC top-ups. `simulateTopup` moves nothing. `liveQuote` asks NEAR Intents for a dry-run
 * price only: with dry:true the service returns no deposit address, so nothing can be sent.
 */
export interface TopupQuote { simulated: boolean; zec: string; usdc: string; minUsdc?: string; seconds?: number }

export function parseZec(text: string): bigint {
  const m = /^(\d{1,8})(?:\.(\d{1,8}))?$/.exec(text.trim());
  const v = m ? BigInt(m[1]) * 100_000_000n + BigInt((m[2] ?? "").padEnd(8, "0")) : 0n;
  if (v <= 0n) throw new Error(`Not a valid ZEC amount: "${text}"`);
  return v;
}

/** @param price whole-dollar-and-cents ZEC price, in USDC base units */
export function simulateTopup(zec: string, price: bigint, feeBps = 50n): { quote: TopupQuote; units: bigint } {
  const gross = (parseZec(zec) * price) / 100_000_000n;
  const units = (gross * (10_000n - feeBps)) / 10_000n;
  return { units, quote: { simulated: true, zec, usdc: (Number(units) / 1e6).toFixed(2), seconds: 90 } };
}

const API = "https://1click.chain-defuse.org";
interface Token { assetId: string; blockchain: string; symbol: string; decimals: number }

export async function liveQuote(zec: string, recipient: string, refundTo: string, f: typeof fetch = fetch): Promise<TopupQuote> {
  const amount = parseZec(zec).toString();
  const call = async (path: string, init?: RequestInit) => {
    const headers = { "content-type": "application/json", ...(process.env.NEAR_INTENTS_KEY && { "x-api-key": process.env.NEAR_INTENTS_KEY }) };
    const r = await f(API + path, { ...init, headers, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`Swap service answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
  };
  const tokens = (await call("/v0/tokens")) as Token[];
  const find = (symbol: string, chain: string) => {
    const t = tokens.find((x) => x.symbol === symbol && x.blockchain === chain);
    if (!t) throw new Error(`The swap service doesn't list ${symbol} on ${chain}.`);
    return t;
  };
  const from = find("ZEC", "zec"), to = find("USDC", "base");
  const { quote } = (await call("/v0/quote", {
    method: "POST",
    body: JSON.stringify({
      dry: true, swapType: "EXACT_INPUT", slippageTolerance: 100, originAsset: from.assetId, depositType: "ORIGIN_CHAIN",
      destinationAsset: to.assetId, amount, refundTo, refundType: "ORIGIN_CHAIN", recipient, recipientType: "DESTINATION_CHAIN",
      deadline: new Date(Date.now() + 30 * 60_000).toISOString(),
    }),
  })) as { quote: { amountOutFormatted: string; minAmountOut?: string; timeEstimate?: number } };
  return {
    simulated: false, zec, usdc: quote.amountOutFormatted, seconds: quote.timeEstimate,
    minUsdc: quote.minAmountOut && (Number(quote.minAmountOut) / 10 ** to.decimals).toFixed(6),
  };
}
