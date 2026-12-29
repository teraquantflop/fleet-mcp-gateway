import test from "node:test";
import assert from "node:assert/strict";
import { withServer, rpc, mockFetch, jsonResponse, challengeHeader } from "./helpers.js";
import { regimeStateFromZ } from "../src/regime.js";
import { listTools } from "../src/tools.js";

test("every tool has title, annotations, schemas, and an example in the description", () => {
  const tools = listTools();
  assert.equal(tools.length, 13);
  for (const tool of tools) {
    assert.ok(tool.title);
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.annotations.destructiveHint, false);
    assert.equal(tool.annotations.idempotentHint, true);
    assert.equal(tool.annotations.openWorldHint, true);
    assert.ok(tool.inputSchema);
    assert.ok(tool.outputSchema);
    assert.match(tool.description, /Example:/);
  }
});

test("regime buckets follow the draft thresholds", () => {
  assert.equal(regimeStateFromZ(0.2).label, "normal");
  assert.equal(regimeStateFromZ(-1.1).label, "elevated");
  assert.equal(regimeStateFromZ(-1.1).direction, "below the day-ahead forecast");
  assert.equal(regimeStateFromZ(2.5).label, "tail (2 sigma)");
  assert.equal(regimeStateFromZ(3.1).label, "tail (3 sigma)");
  assert.equal(regimeStateFromZ(4).label, "extreme (4 sigma)");
  assert.equal(regimeStateFromZ(1.2).direction, "above the day-ahead forecast");
});

test("unknown and desk_* tool names return -32602", async () => {
  await withServer(async (base) => {
    for (const name of ["desk_load_tails", "not_a_tool", "desk_weather"]) {
      const { json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: {} },
      });
      assert.equal(json.error.code, -32602);
    }
  });
});

test("bad paid-tool input returns -32602 and does not fetch upstream", async () => {
  let fetches = 0;
  const fetchImpl = mockFetch(async () => {
    fetches += 1;
    return jsonResponse(500, { error: "should not be called" });
  });
  await withServer(
    async (base) => {
      const { json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "option_price", arguments: { spot: 100 } },
      });
      assert.equal(json.error.code, -32602);
      assert.match(json.error.message, /required|Example/i);
      assert.equal(fetches, 0);
    },
    { fetchImpl },
  );
});

test("free tool passes through live-shaped body and adds regimeState", async () => {
  const fetchImpl = mockFetch(async (url) => {
    assert.match(url, /\/v1\/load\/summary$/);
    return jsonResponse(200, {
      demandMw: 100000,
      forecastMw: 99000,
      z: -1.1,
      dataLagMinutes: 180,
    });
  });
  await withServer(
    async (base) => {
      const { json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "pjm_load_regime", arguments: {} },
      });
      assert.equal(json.result.structuredContent.z, -1.1);
      assert.equal(json.result.structuredContent.regimeState.label, "elevated");
      assert.equal(json.result.isError, undefined);
    },
    { fetchImpl },
  );
});

test("unpaid paid tool returns HTTP 200 with identical inline terms", async () => {
  const fetchImpl = mockFetch(async (url, init) => {
    assert.equal(init.headers["PAYMENT-SIGNATURE"], undefined);
    assert.match(init.headers["User-Agent"], /^fleet-mcp-gateway\//);
    return jsonResponse(
      402,
      { error: "payment required" },
      { "PAYMENT-REQUIRED": challengeHeader(url) },
    );
  });
  await withServer(
    async (base) => {
      const { res, json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "pjm_load_surprise", arguments: {} },
      });
      assert.equal(res.status, 200);
      assert.equal(json.result.isError, true);
      assert.equal(json.result.structuredContent.x402Version, 2);
      assert.equal(
        json.result.content[0].text,
        JSON.stringify(json.result.structuredContent),
      );
      assert.ok(json.result.structuredContent.accepts.length >= 1);
    },
    { fetchImpl },
  );
});

test("paid retry relays PAYMENT-SIGNATURE and settlement meta", async () => {
  const fetchImpl = mockFetch(async (url, init) => {
    assert.ok(init.headers["PAYMENT-SIGNATURE"]);
    return jsonResponse(
      200,
      { z: 0.2, demandMw: 1 },
      {
        "PAYMENT-RESPONSE": Buffer.from(
          JSON.stringify({ success: true, transaction: "0xabc", payer: "0xpayer" }),
        ).toString("base64"),
      },
    );
  });
  await withServer(
    async (base) => {
      const { res, json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "pjm_load_surprise",
          arguments: {},
          _meta: { "x402/payment": { x402Version: 2, payload: { signature: "dry" } } },
        },
      });
      assert.equal(res.status, 200);
      assert.equal(json.result.structuredContent.z, 0.2);
      assert.equal(json.result._meta["x402/payment-response"].success, true);
    },
    { fetchImpl },
  );
});

test("fleet_catalog lists 13 tools with prices", async () => {
  const fetchImpl = mockFetch(async () => jsonResponse(200, { asOf: "2026-12-29T18:00:00Z" }));
  await withServer(
    async (base) => {
      const { json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "fleet_catalog", arguments: {} },
      });
      assert.equal(json.result.structuredContent.tools.length, 13);
      assert.ok(json.result.structuredContent.zones.includes("RTO"));
      assert.ok(json.result.structuredContent.gpus.includes("H100-SXM"));
    },
    { fetchImpl },
  );
});
