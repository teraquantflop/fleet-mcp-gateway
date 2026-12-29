import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertSafePath, buildUpstreamUrl, routeForTool } from "../src/upstream.js";
import { serverCard, serverJson, llmsTxt } from "../src/docs.js";
import { listTools } from "../src/tools.js";

test("allowlist has 11 tools and no desk paths", () => {
  const allowlist = JSON.parse(readFileSync(new URL("../src/allowlist.json", import.meta.url)));
  assert.equal(allowlist.tools.length, 11);
  for (const tool of allowlist.tools) {
    if (tool.native) continue;
    assert.equal(tool.path.toLowerCase().includes("desk"), false);
    assert.ok(allowlist.services[tool.service]);
  }
});

test("outbound guard refuses desk paths even if asked", () => {
  assert.throws(() => assertSafePath("/v1/desk/load-tails"), /desk path refused/);
  assert.throws(() => assertSafePath("/v1/desk/load/weather-explained"), /desk path refused/);
});

test("upstream URL is exact host and path from the table", () => {
  const route = { ...routeForTool("pjm_load_surprise"), name: "pjm_load_surprise" };
  const url = buildUpstreamUrl(route, {});
  assert.equal(url.host, "pjm-nowcast-production.up.railway.app");
  assert.equal(url.pathname, "/v1/load/surprise");
});

test("server card tool list matches tools/list", () => {
  const card = serverCard();
  assert.deepEqual(
    card.tools.map((t) => t.name),
    listTools().map((t) => t.name),
  );
});

test("server.json description is at most 100 characters and remote-only", () => {
  const doc = serverJson();
  assert.ok(doc.description.length <= 100);
  assert.equal(doc.name, "io.github.teraquantflop/fleet-mcp-gateway");
  assert.equal(doc.remotes[0].type, "streamable-http");
  assert.equal(doc.packages, undefined);
  assert.equal(doc.repository, undefined);
});

test("llms.txt lists every tool", () => {
  const text = llmsTxt();
  for (const tool of listTools()) {
    assert.match(text, new RegExp(tool.name));
  }
});

test("no DESK_ variables are read by config source", () => {
  const src = readFileSync(new URL("../src/config.js", import.meta.url), "utf8");
  assert.equal(src.includes("DESK_"), false);
});
