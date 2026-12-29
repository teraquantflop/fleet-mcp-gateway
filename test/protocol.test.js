import test from "node:test";
import assert from "node:assert/strict";
import { withServer, rpc } from "./helpers.js";

test("GET /mcp returns 405 with Allow POST", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/mcp`);
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "POST");
  });
});

test("GET /health returns 200", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
  });
});

test("legacy initialize negotiates requested version and issues no session", async () => {
  await withServer(async (base) => {
    const { res, json } = await rpc(base, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      },
    });
    assert.equal(res.status, 200);
    assert.equal(json.result.protocolVersion, "2025-06-18");
    assert.equal(res.headers.get("mcp-session-id"), null);
    assert.equal(json.result.serverInfo.name, "fleet-mcp-gateway");
  });
});

test("notifications/initialized returns 202 with no body", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    assert.equal(res.status, 202);
    assert.equal(await res.text(), "");
  });
});

test("legacy ping works", async () => {
  await withServer(async (base) => {
    const { json } = await rpc(
      base,
      { jsonrpc: "2.0", id: 2, method: "ping" },
      { "MCP-Protocol-Version": "2025-11-25" },
    );
    assert.deepEqual(json.result, {});
  });
});

test("modern server/discover returns supported versions", async () => {
  await withServer(async (base) => {
    const { res, json } = await rpc(
      base,
      {
        jsonrpc: "2.0",
        id: "discover-1",
        method: "server/discover",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "modern", version: "1" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      },
      {
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "server/discover",
      },
    );
    assert.equal(res.status, 200);
    assert.equal(json.result.resultType, "complete");
    assert.ok(json.result.supportedVersions.includes("2026-07-28"));
    assert.ok(json.result.supportedVersions.includes("2024-11-05"));
    assert.equal(json.result.cacheScope, "public");
  });
});

test("modern tools/list carries resultType, ttlMs, cacheScope", async () => {
  await withServer(async (base) => {
    const { json } = await rpc(
      base,
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/list",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "modern", version: "1" },
          },
        },
      },
      {
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "tools/list",
      },
    );
    assert.equal(json.result.resultType, "complete");
    assert.equal(json.result.cacheScope, "public");
    assert.equal(typeof json.result.ttlMs, "number");
    assert.equal(json.result.tools.length, 11);
  });
});

test("unsupported modern version returns UnsupportedProtocolVersionError", async () => {
  await withServer(async (base) => {
    const { res, json } = await rpc(
      base,
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/list",
        params: {
          _meta: { "io.modelcontextprotocol/protocolVersion": "2099-01-01" },
        },
      },
      {
        "MCP-Protocol-Version": "2099-01-01",
        "Mcp-Method": "tools/list",
      },
    );
    assert.equal(res.status, 400);
    assert.equal(json.error.code, -32022);
    assert.ok(json.error.data.supported.includes("2026-07-28"));
  });
});

test("invalid Origin is 403", async () => {
  await withServer(async (base) => {
    const { res } = await rpc(
      base,
      { jsonrpc: "2.0", id: 5, method: "ping" },
      { Origin: "https://evil.example" },
    );
    assert.equal(res.status, 403);
  });
});

test("tools/list stays under 40 KB after TDQS metadata", async () => {
  await withServer(async (base) => {
    const { text } = await rpc(base, { jsonrpc: "2.0", id: 6, method: "tools/list" });
    assert.ok(text.length < 40_000, `tools/list is ${text.length} bytes`);
  });
});
