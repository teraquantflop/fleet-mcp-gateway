#!/usr/bin/env node
import { createServer } from "node:http";
import { createHandler } from "../src/app.js";

const UA = "fleet-mcp-audit/1.0";

function rpc(base, body, headers = {}) {
  return fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": UA,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

const server = createServer(createHandler());
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;
const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

try {
  const health = await fetch(`${base}/health`, { headers: { "User-Agent": UA } });
  record("health", health.status === 200, `HTTP ${health.status}`);

  const getMcp = await fetch(`${base}/mcp`, { headers: { "User-Agent": UA } });
  record("GET /mcp 405", getMcp.status === 405 && getMcp.headers.get("allow") === "POST");

  const init = await rpc(base, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "fleet-mcp-audit", version: "1.0" },
    },
  });
  const initJson = await init.json();
  record(
    "G1 legacy initialize",
    init.status === 200 && initJson.result.protocolVersion === "2025-11-25" && !init.headers.get("mcp-session-id"),
  );

  const discover = await rpc(
    base,
    {
      jsonrpc: "2.0",
      id: 2,
      method: "server/discover",
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "fleet-mcp-audit", version: "1.0" },
        },
      },
    },
    { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "server/discover" },
  );
  const discoverJson = await discover.json();
  record("G1 modern discover", discover.status === 200 && discoverJson.result.resultType === "complete");

  const listed = await rpc(base, { jsonrpc: "2.0", id: 3, method: "tools/list" });
  const listedText = await listed.text();
  const listedJson = JSON.parse(listedText);
  const tools = listedJson.result.tools;
  const toolsOk =
    tools.length === 13 &&
    tools.every((t) => t.title && t.annotations?.readOnlyHint && t.description.includes("Example:"));
  record("G2 tools/list", toolsOk, `${tools.length} tools, ${listedText.length} bytes`);

  const freeCalls = [
    ["pjm_load_regime", {}],
    ["pjm_weather_now", {}],
    ["pjm_weather_load_sensitivity", {}],
    ["fleet_catalog", {}],
  ];
  let freeOk = true;
  for (const [name, args] of freeCalls) {
    const res = await rpc(base, {
      jsonrpc: "2.0",
      id: name,
      method: "tools/call",
      params: { name, arguments: args },
    });
    const json = await res.json();
    const ok = res.status === 200 && json.result && !json.result.isError && json.result.structuredContent;
    if (!ok) freeOk = false;
    if (name === "pjm_load_regime" && ok) {
      freeOk = Boolean(json.result.structuredContent.regimeState);
    }
  }
  record("G3 free tools live data", freeOk);

  const paidCalls = [
    ["pjm_load_surprise", {}],
    ["pjm_load_weather_fit", {}],
    ["pjm_load_outlook_card", {}],
    [
      "pjm_weather_hourly",
      { zone: "RTO", start: "2026-12-28T00:00:00", end: "2026-12-28T06:00:00" },
    ],
    ["gpu_rental_spot", { gpu: "H100-SXM" }],
    ["gpu_price_history", { gpu: "H100-SXM" }],
    ["pjm_load_hourly_history", { group: "total", days: 7 }],
    [
      "option_price",
      {
        spot: 100,
        strike: 100,
        timeToExpiry: 0.25,
        rate: 0.04,
        volatility: 0.2,
        optionType: "call",
      },
    ],
    [
      "option_implied_vol",
      {
        underlying: 100,
        strike: 100,
        timeToExpiry: 1,
        rate: 0.05,
        optionType: "call",
        premium: 10.45,
      },
    ],
  ];
  let paidOk = true;
  for (const [name, args] of paidCalls) {
    const res = await rpc(base, {
      jsonrpc: "2.0",
      id: name,
      method: "tools/call",
      params: { name, arguments: args },
    });
    const json = await res.json();
    const terms = json.result?.structuredContent;
    const ok =
      res.status === 200 &&
      json.result?.isError === true &&
      terms?.accepts?.length > 0 &&
      json.result.content?.[0]?.text === JSON.stringify(terms);
    if (!ok) {
      paidOk = false;
      console.log("  unpaid fail", name, res.status, JSON.stringify(json).slice(0, 300));
    }
  }
  record("G4 unpaid paid-tool challenges", paidOk);

  let negOk = true;
  for (const name of ["desk_load_tails", "unknown_tool"]) {
    const res = await rpc(base, {
      jsonrpc: "2.0",
      id: name,
      method: "tools/call",
      params: { name, arguments: {} },
    });
    const json = await res.json();
    if (json.error?.code !== -32602) negOk = false;
  }
  record("G5 N6/N7 negatives", negOk);

  const card = await fetch(`${base}/.well-known/mcp/server-card.json`);
  const serverJson = await fetch(`${base}/server.json`);
  const llms = await fetch(`${base}/llms.txt`);
  record(
    "listing drafts served",
    card.status === 200 && serverJson.status === 200 && llms.status === 200,
  );
} finally {
  await new Promise((resolve) => server.close(resolve));
}

if (results.some((r) => !r.ok)) process.exit(1);
