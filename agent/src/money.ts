/** USDC amounts are bigint base units (6 decimals) everywhere. Never floats. */
export function parseUsd(text: string): bigint {
  const m = /^\$?(\d{1,12})(?:\.(\d{1,6}))?$/.exec(text.trim());
  if (!m) throw new Error(`Not a valid dollar amount: "${text}"`);
  return BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0"));
}

export function formatUsd(units: bigint): string {
  const whole = units / 1_000_000n;
  const frac = (units % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return `$${whole}.${frac}`;
}
