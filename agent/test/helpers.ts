import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { LocalFacilitator, startDemoApi, type Facilitator } from "../src/demo-api.ts";
import { AgentWallet } from "../src/pay.ts";
import { Store } from "../src/store.ts";

export function tempStore(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "zpay-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return new Store(dir);
}
export async function setup(t: TestContext, facilitator?: Facilitator) {
  const store = tempStore(t), bank = new LocalFacilitator();
  const address = store.init("base-sepolia", "");
  bank.credit(address, 10_000_000n);
  const api = await startDemoApi(facilitator ?? bank);
  t.after(() => api.close());
  return { store, bank, api, address, wallet: new AgentWallet(store) };
}
