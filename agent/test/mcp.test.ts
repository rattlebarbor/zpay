import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { setup } from "./helpers.ts";

test("an agent can pay over MCP but cannot change its own limits", async (t) => {
  const { store, api } = await setup(t);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["src/mcp.ts"], env: { ...process.env as Record<string, string>, ZPAY_HOME: store.dir } }));
  t.after(() => client.close());
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((x) => x.name).sort(), ["budget_status", "paid_fetch", "preview_price"]);
  const call = async (name: string, path: string) => {
    const r = await client.callTool({ name, arguments: { url: api.url + path } });
    return JSON.parse((r.content as { text: string }[])[0].text);
  };
  assert.equal((await call("preview_price", "/weather")).amount, "$0.01");
  assert.equal((await call("paid_fetch", "/weather")).kind, "ok");
  assert.equal((await call("paid_fetch", "/research")).kind, "approval");
});
