import test from "node:test";
import assert from "node:assert/strict";
import { withServer, rpc, mockFetch, jsonResponse, challengeHeader } from "./helpers.js";
import { withGpuHistorySummary, shapeLoadHistory } from "../src/history.js";

const HISTORY_BODY = {
  gpuType: "H100-SXM",
  tenor: "spot",
  unit: "USD/GPU-hour",
  points: [
    { t: "2026-10-16T11:00:00+00:00", mark: 3.1 },
    { t: "2026-10-16T12:00:00+00:00", mark: 2.95 },
  ],
};

const LOAD_BODY = {
  asOf: "2026-12-28T05:00:00+00:00",
  dataLagMinutes: 2400,
  preliminary: true,
  revised: false,
  window: { start: "2026-12-27T05", end: "2026-12-28T05", days: 1 },
  hours: [
    {
      t: "2026-12-28T04:00:00+00:00",
      period: "2026-12-28T04",
      hourEnding: 23,
      mw: { DOM: 10, AE: 1, BC: 1, DPL: 1, JC: 1, PE: 1, PEP: 1, PS: 1, RECO: 1, AEP: 1, AP: 1, ATSI: 1, CE: 1, DAY: 1, DEOK: 1, DUQ: 1, EKPC: 1, PN: 1 },
    },
    {
      t: "2026-12-28T05:00:00+00:00",
      period: "2026-12-28T05",
      hourEnding: 24,
      mw: { DOM: 12, AE: 1, BC: 1, DPL: 1, JC: 1, PE: 1, PEP: 1, PS: 1, RECO: 1, AEP: 1, AP: 1, ATSI: 1, CE: 1, DAY: 1, DEOK: 1, DUQ: 1, EKPC: 1, PN: 1 },
    },
  ],
  credit: "EIA",
  disclaimer: "demo",
};

test("gpu history summary uses mark and skips nulls", () => {
  const out = withGpuHistorySummary({
    points: [{ mark: 3 }, { mark: null }, { mark: 2 }],
  });
  assert.equal(out.summary.first, 3);
  assert.equal(out.summary.last, 2);
  assert.equal(out.summary.change, -1);
  assert.equal(out.summary.min, 2);
  assert.equal(out.summary.max, 3);
});

test("load history total group sums subregions", () => {
  const out = shapeLoadHistory(LOAD_BODY, { group: "total", interval: "hour", maxPoints: 336 });
  assert.equal(out.hours[0].mw.TOTAL, 27);
  assert.equal(out.summary.TOTAL.last, 29);
});

test("gpu_price_history unpaid call passes through the upstream challenge", async () => {
  const fetchImpl = mockFetch(async (url) => {
    assert.match(url, /\/v1\/compute\/history/);
    return jsonResponse(402, { error: "pay" }, { "PAYMENT-REQUIRED": challengeHeader(url) });
  });
  await withServer(
    async (base) => {
      const { json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "gpu_price_history", arguments: { gpu: "H100-SXM" } },
      });
      assert.equal(json.result.isError, true);
      assert.ok(json.result.structuredContent.accepts.length >= 1);
    },
    { fetchImpl },
  );
});

test("gpu_price_history paid retry adds summary stats", async () => {
  const fetchImpl = mockFetch(async (url, init) => {
    assert.ok(init.headers["PAYMENT-SIGNATURE"]);
    return jsonResponse(200, HISTORY_BODY, {
      "PAYMENT-RESPONSE": Buffer.from(JSON.stringify({ success: true, payer: "0xpayer" })).toString(
        "base64",
      ),
    });
  });
  await withServer(
    async (base) => {
      const { json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "gpu_price_history",
          arguments: { gpu: "H100-SXM" },
          _meta: { "x402/payment": { x402Version: 2, payload: { signature: "dry" } } },
        },
      });
      assert.equal(json.result.structuredContent.summary.last, 2.95);
      assert.ok(Math.abs(json.result.structuredContent.summary.change - -0.15) < 1e-9);
    },
    { fetchImpl },
  );
});

function facilitatorMock({ valid = true, settle = true } = {}) {
  return mockFetch(async (url, init) => {
    const href = String(url);
    if (href.includes("facilitator.payai.network/verify")) {
      return jsonResponse(200, valid ? { isValid: true } : { isValid: false, invalidReason: "bad" });
    }
    if (href.includes("facilitator.payai.network/settle")) {
      return jsonResponse(
        200,
        settle
          ? { success: true, transaction: "0xabc", payer: "0xpayer", network: "eip155:8453" }
          : { success: false, errorReason: "settle_failed" },
      );
    }
    if (href.includes("/v1/load/subregion-demand")) {
      return jsonResponse(200, LOAD_BODY);
    }
    return jsonResponse(500, { error: `unexpected ${href}` });
  });
}

test("pjm_load_hourly_history unpaid call returns a gateway challenge and does not fetch load", async () => {
  let loadFetches = 0;
  const fetchImpl = mockFetch(async (url) => {
    if (String(url).includes("/v1/load/subregion-demand")) loadFetches += 1;
    return jsonResponse(500, { error: "should not fetch" });
  });
  await withServer(
    async (base) => {
      const { json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "pjm_load_hourly_history", arguments: { days: 1 } },
      });
      assert.equal(json.result.isError, true);
      assert.equal(json.result.structuredContent.accepts.length, 2);
      assert.equal(
        json.result.structuredContent.accepts[0].payTo,
        "0xd5423e00172cc3f2eb8754d93ffef08c4cab453f",
      );
      assert.equal(loadFetches, 0);
    },
    { fetchImpl },
  );
});

test("pjm_load_hourly_history rejects an invalid payment", async () => {
  await withServer(
    async (base) => {
      const { json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "pjm_load_hourly_history",
          arguments: { days: 1 },
          _meta: { "x402/payment": { network: "eip155:8453", payload: { signature: "bad" } } },
        },
      });
      assert.equal(json.result.isError, true);
      assert.match(json.result.structuredContent.error, /bad|verification|failed/i);
    },
    { fetchImpl: facilitatorMock({ valid: false }) },
  );
});

test("pjm_load_hourly_history returns data after a valid payment", async () => {
  await withServer(
    async (base) => {
      const { json } = await rpc(base, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "pjm_load_hourly_history",
          arguments: { group: "total", days: 1 },
          _meta: {
            "x402/payment": { network: "eip155:8453", payload: { signature: "ok-1" } },
          },
        },
      });
      assert.equal(json.result.isError, undefined);
      assert.equal(json.result.structuredContent.hours[1].mw.TOTAL, 29);
      assert.equal(json.result._meta["x402/payment-response"].success, true);
    },
    { fetchImpl: facilitatorMock() },
  );
});

test("pjm_load_hourly_history rejects a replayed payment", async () => {
  const payment = { network: "eip155:8453", payload: { signature: "replay-me" } };
  await withServer(
    async (base) => {
      const first = await rpc(base, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "pjm_load_hourly_history",
          arguments: { group: "total", days: 1 },
          _meta: { "x402/payment": payment },
        },
      });
      assert.equal(first.json.result.isError, undefined);
      const second = await rpc(base, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "pjm_load_hourly_history",
          arguments: { group: "total", days: 1 },
          _meta: { "x402/payment": payment },
        },
      });
      assert.equal(second.json.result.isError, true);
      assert.match(second.json.result.structuredContent.error, /already used|replay/i);
    },
    { fetchImpl: facilitatorMock() },
  );
});

test("prompts/list returns the which-tool guide", async () => {
  await withServer(async (base) => {
    const { json } = await rpc(base, {
      jsonrpc: "2.0",
      id: 8,
      method: "prompts/list",
    });
    assert.ok(json.result.prompts.some((p) => p.name === "which_tool"));
  });
});
