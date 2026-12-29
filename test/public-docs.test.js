import test from "node:test";
import assert from "node:assert/strict";
import { withServer } from "./helpers.js";
import { listTools } from "../src/tools.js";
import { docsHtml } from "../src/public-docs.js";

test("docs page lists every MCP tool from shared metadata", async () => {
  const html = docsHtml();
  for (const tool of listTools()) {
    assert.match(html, new RegExp(`<h2 id="${tool.name}">${tool.name}</h2>`));
    assert.match(html, new RegExp(tool.name));
  }
  await withServer(async (base) => {
    const res = await fetch(`${base}/docs`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /text\/html/);
    const body = await res.text();
    for (const tool of listTools()) {
      assert.match(body, new RegExp(tool.name));
    }
    assert.match(body, /application\/ld\+json/);
    assert.match(body, /https:\/\/fleet-mcp-gateway-production\.up\.railway\.app\/mcp/);
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /PJM hourly load history/);
  });
});

test("robots.txt and sitemap.xml are crawlable", async () => {
  await withServer(async (base) => {
    const robots = await fetch(`${base}/robots.txt`);
    assert.equal(robots.status, 200);
    const robotsText = await robots.text();
    assert.match(robotsText, /Allow: \//);
    assert.match(robotsText, /Sitemap: https:\/\/fleet-mcp-gateway-production\.up\.railway\.app\/sitemap\.xml/);
    const sitemap = await fetch(`${base}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    const xml = await sitemap.text();
    for (const path of ["/", "/docs", "/install", "/.well-known/x402", "/.well-known/mcp/server-card.json"]) {
      assert.match(xml, new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    }
    const install = await fetch(`${base}/install`);
    assert.equal(install.status, 200);
  });
});
