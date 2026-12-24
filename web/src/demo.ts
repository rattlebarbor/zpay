import { formatUsd, parseUsd } from "../../agent/src/money.ts";
import { check, spentSince } from "../../agent/src/policy.ts";
import type { Limits, State } from "../../agent/src/store.ts";

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const LIMITS = [["perCall", "Most it can pay per call", 1, .05, .5], ["approveAbove", "Ask me above", 1, .05, .2], ["perDay", "Most it can spend in a day", 3, .25, 1]] as const;
const SHOP = [["A weather forecast", "0.01"], ["A research brief", "0.25"], ["A full dataset", "0.90"]] as const;

type Row = { name: string; price: string; kind: "paid" | "refused" | "waiting"; text: string };
let limits: Limits, state: State, rows: Row[];

function ask(name: string, price: string, approved?: Row) {
  const amount = parseUsd(price), now = Date.now();
  const v = check(limits, state, "demo", amount, now, !!approved);
  let row: Row;
  if (v.ok) {
    state.entries.push({ id: "", at: now, seller: "demo", url: "", payTo: "", amount: `${amount}`, status: "paid" });
    row = { name, price, kind: "paid", text: approved ? "Paid with your approval." : "Paid. Inside your limits." };
  } else row = { name, price, kind: v.needsApproval ? "waiting" : "refused", text: v.needsApproval ? "Waiting for you." : v.reason };
  if (approved) rows[rows.indexOf(approved)] = row; else rows.unshift(row);
  render(!approved);
}

function render(isNew = false) {
  const spent = spentSince(state, Date.now()), day = parseUsd(limits.perDay), left = spent > day ? 0n : day - spent;
  $("#left").textContent = formatUsd(left); $("#of").textContent = `left of ${formatUsd(day)} today`;
  $(".meter i").style.transform = `scaleX(${Number(left) / Number(day)})`;
  $("#log").replaceChildren(...(rows.length ? rows.map((r, i) => {
    const li = document.createElement("li"); li.className = r.kind + (isNew && !i ? " new" : "");
    const add = (tag: string, text: string) => { const e = document.createElement(tag); e.textContent = text; li.append(e); return e; };
    add("b", r.name); add("b", formatUsd(parseUsd(r.price))); add("span", r.text);
    if (r.kind === "waiting") {
      const box = add("div", ""); box.className = "choice";
      const button = (label: string, act: () => void) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.onclick = act; box.append(b); };
      button("Approve", () => ask(r.name, r.price, r));
      button("Deny", () => { rows[rows.indexOf(r)] = { ...r, kind: "refused", text: "You said no." }; render(); });
    }
    return li;
  }) : [Object.assign(document.createElement("li"), { textContent: "Nothing bought yet. Pick something the agent wants." })]));
}

function reset() {
  limits = { perCall: "0.5", approveAbove: "0.2", perDay: "1", perSellerPerDay: "1000", allowedSellers: [] };
  state = { entries: [], approvals: [] }; rows = [];
  for (const [key, , , , start] of LIMITS) { const i = $<HTMLInputElement>(`#${key}`); i.value = `${start}`; paint(i); }
  ask(...SHOP[1]); ask(...SHOP[0]);
}
function paint(i: HTMLInputElement) {
  i.style.setProperty("--p", `${((+i.value - +i.min) / (+i.max - +i.min)) * 100}%`);
  const text = formatUsd(parseUsd((+i.value).toFixed(2))); i.setAttribute("aria-valuetext", text);
  i.parentElement!.querySelector("output")!.textContent = text;
}

export function startDemo() {
  for (const [key, label, max, step] of LIMITS) {
    const row = document.createElement("div"); row.className = "limit";
    row.innerHTML = `<label for="${key}">${label}</label><output for="${key}"></output><input type="range" id="${key}" min="${step}" max="${max}" step="${step}">`;
    row.querySelector("input")!.oninput = (e) => { const i = e.target as HTMLInputElement; limits[key] = (+i.value).toFixed(2); paint(i); render(); };
    $("#limits").append(row);
  }
  for (const [name, price] of SHOP) {
    const b = document.createElement("button"); b.type = "button"; b.innerHTML = `${name}<b>${formatUsd(parseUsd(price))}</b>`;
    b.onclick = () => ask(name, price); $("#shop").append(b);
  }
  $("#reset").onclick = reset; reset();
}
