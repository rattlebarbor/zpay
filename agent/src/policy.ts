import { formatUsd, parseUsd } from "./money.ts";
import type { Limits, State } from "./store.ts";

const DAY = 24 * 60 * 60 * 1000;

export type Verdict =
  | { ok: true }
  | { ok: false; reason: string; needsApproval?: boolean };

export function spentSince(state: State, now: number, seller?: string): bigint {
  return state.entries
    .filter((e) => e.status !== "released" && e.at > now - DAY && (!seller || e.seller === seller))
    .reduce((sum, e) => sum + BigInt(e.amount), 0n);
}

/** Pure function. Hard limits first: a human approval never lifts them. */
export function check(limits: Limits, state: State, seller: string, amount: bigint, now: number, approved = false): Verdict {
  const no = (reason: string): Verdict => ({ ok: false, reason });
  if (amount <= 0n) return no("The price must be more than zero.");
  if (limits.allowedSellers.length && !limits.allowedSellers.includes(seller)) return no(`${seller} is not on the allowed seller list.`);
  const cap = (label: string, total: bigint, limit: string) =>
    total > parseUsd(limit) ? `${formatUsd(amount)} would exceed the ${label} limit of ${formatUsd(parseUsd(limit))}.` : null;
  const over =
    cap("per-call", amount, limits.perCall) ??
    cap("24-hour seller", spentSince(state, now, seller) + amount, limits.perSellerPerDay) ??
    cap("24-hour", spentSince(state, now) + amount, limits.perDay);
  if (over) return no(over);
  if (!approved && amount > parseUsd(limits.approveAbove)) {
    return { ok: false, needsApproval: true, reason: `${formatUsd(amount)} needs a person's approval.` };
  }
  return { ok: true };
}
