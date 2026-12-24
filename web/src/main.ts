import { startDemo } from "./demo.ts";
import { darkScenes, startWall } from "./wall.ts";

startDemo();

const stage = document.querySelector<HTMLElement>(".stage")!, header = document.querySelector("header")!;
const panels = [...document.querySelectorAll<HTMLElement>(".panel")], bands = [...document.querySelectorAll<HTMLElement>(".band,footer")];
let wall: ReturnType<typeof startWall> | undefined;
// Without WebGL the wall is a flat colour field and everything else still works.
try { wall = startWall(stage, stage.querySelector("canvas")!); } catch (e) { console.warn("Shutter wall unavailable", e); }

let queued = false;
function onScroll() {
  queued = false;
  const mid = innerHeight * .55;
  const i = Math.max(0, panels.filter((p) => p.getBoundingClientRect().top < mid).length - 1);
  wall?.setScene(i); stage.dataset.ground = darkScenes[i] ? "dark" : "light";
  const under = bands.filter((b) => b.getBoundingClientRect().top < 36).pop();
  header.dataset.on = under ? ["black", "white"].find((c) => under.classList.contains(c)) ?? "yellow" : darkScenes[i] ? "black" : "yellow";
  header.classList.toggle("solid", scrollY > 40);
  // Stacked layout: story text fades before it reaches the artwork above it.
  const stacked = innerWidth < 821;
  for (const p of panels) {
    const text = p.firstElementChild as HTMLElement;
    const room = p === panels[0] ? 1.6 - scrollY / (innerHeight * .2) : (text.getBoundingClientRect().top / innerHeight - .38) / .1;
    text.style.opacity = stacked ? `${Math.min(1, Math.max(0, room))}` : "";
  }
}
addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(onScroll); } }, { passive: true });
addEventListener("resize", onScroll); onScroll();

// Privacy bars: readable first, then they shut. The button brings the words back.
const list = document.querySelector<HTMLElement>(".hidden")!, peek = document.createElement("button");
peek.type = "button";
const shut = (on: boolean) => { list.classList.toggle("shut", on); peek.textContent = on ? "Show what's behind the bars" : "Hide it again"; };
list.after(peek); shut(false);
const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); setTimeout(() => shut(true), 1600); } }, { threshold: .8 });
seen.observe(list); peek.onclick = () => shut(!list.classList.contains("shut"));

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* in-app browsers often block the clipboard API */ }
  const area = document.createElement("textarea"); area.value = text; area.readOnly = true; area.style.cssText = "position:fixed;top:0;opacity:0;font-size:16px";
  document.body.append(area); area.select(); area.setSelectionRange(0, text.length);
  try { return document.execCommand("copy"); } catch { return false; } finally { area.remove(); }
}

// Contract address: one flap per character, like a departure board.
const ca = document.querySelector<HTMLElement>(".ca")!, flaps = ca.querySelector<HTMLElement>(".flaps")!, copyCa = ca.querySelector("button")!;
const address = ca.dataset.ca!.trim(), shown = address || "Coming Soon";
const spoken = document.createElement("span"); spoken.className = "sr"; spoken.textContent = shown; flaps.before(spoken);
flaps.ariaHidden = "true"; copyCa.ariaLive = "polite"; flaps.classList.toggle("soon", !address);
flaps.style.cssText = `--cols:${address ? Math.ceil(shown.length / 2) : shown.length};--cols-s:${address ? Math.ceil(shown.length / 3) : shown.length};--step:${address ? 14 : 45}ms`;
flaps.append(...[...shown].map((c, i) => { const f = document.createElement("i"); f.textContent = c; f.style.setProperty("--i", `${i}`); if (c === " ") f.className = "gap"; return f; }));
const flip = () => { flaps.classList.remove("flip"); void flaps.offsetWidth; flaps.classList.add("flip"); };
setTimeout(flip, 500);
let caTimer = 0;
copyCa.onclick = async () => {
  copyCa.textContent = !address ? "Not yet" : await copyText(address) ? "Copied" : "Try again"; flip();
  clearTimeout(caTimer); caTimer = window.setTimeout(() => (copyCa.textContent = "Copy"), 1600);
};

for (const box of document.querySelectorAll(".code")) {
  const b = document.createElement("button"); b.type = "button"; b.textContent = "Copy";
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(box.querySelector("code")!.textContent!); b.textContent = "Copied"; } catch { b.textContent = "Select it"; }
    setTimeout(() => (b.textContent = "Copy"), 1600);
  };
  box.append(b);
}
