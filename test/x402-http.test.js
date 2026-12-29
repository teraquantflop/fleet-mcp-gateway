import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { withServer, mockFetch, jsonResponse } from "./helpers.js";
import { decodePaymentRequired } from "../src/payment.js";

const LOAD_BODY = {
  asOf: "2026-12-28T05:00:00+00:00",
  dataLagMinutes: 2400,
  preliminary: true,
  revised: false,
  window: { start: "2026-12-27T05", end: "2026-12-28T05", days: 1 },
  hours: [
    {
      t: "2026-12-28T05:00:00+00:00",
      period: "2026-12-28T05",
      hourEnding: 24,
      mw: {
        DOM: 12, AE: 1, BC: 1, DPL: 1, JC: 1, PE: 1, PEP: 1, PS: 1, RECO: 1,
        AEP: 1, AP: 1, ATSI: 1, CE: 1, DAY: 1, DEOK: 1, DUQ: 1, EKPC: 1, PN: 1,
      },
    },
  ],
  credit: "EIA",
  disclaimer: "demo",
};

function facilitatorMock({ valid = true } = {}) {
  return mockFetch(async (url) => {
    const href = String(url);
    if (href.includes("/verify")) {
      return jsonResponse(200, valid ? { isValid: true } : { isValid: false, invalidReason: "bad" });
    }
    if (href.includes("/settle")) {
      return jsonResponse(200, { success: true, transaction: "0xabc", payer: "0xpayer" });
    }
    if (href.includes("/v1/load/subregion-demand")) {
      return jsonResponse(200, LOAD_BODY);
    }
    return jsonResponse(500, { error: `unexpected ${href}` });
  });
}

test("health reports version 0.2.0", async () => {
  await withServer(async (base) => {
    const body = await (await fetch(`${base}/health`)).json();
    assert.equal(body.version, "0.2.0");
  });
});

test("x402 discovery lists only the gateway-native paid resource", async () => {
  await withServer(async (base) => {
    for (const path of ["/.well-known/x402", "/.well-known/x402.json", "/.well-known/x402-resources"]) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.x402Version, 2);
      assert.equal(body.resources.length, 1);
      assert.equal(body.resources[0].mcpTool, "pjm_load_hourly_history");
      assert.match(body.resources[0].url, /\/v1\/load\/hourly-history$/);
      assert.equal(
        body.resources.some((row) => String(row.url).includes("pjm-nowcast") || String(row.mcpTool) === "gpu_price_history"),
        false,
      );
    }
  });
});

test("HTTP unpaid probe returns 402 with PAYMENT-REQUIRED", async () => {
  let loadFetches = 0;
  const fetchImpl = mockFetch(async (url) => {
    if (String(url).includes("/v1/load/subregion-demand")) loadFetches += 1;
    return jsonResponse(500, { error: "no" });
  });
  await withServer(
    async (base) => {
      const res = await fetch(`${base}/v1/load/hourly-history?group=total&days=1`);
      assert.equal(res.status, 402);
      const challenge = decodePaymentRequired(res.headers.get("payment-required"));
      assert.equal(challenge.accepts.length, 2);
      assert.equal(challenge.accepts[0].price, "0.02");
      assert.equal(challenge.accepts[0].payTo, "0xd5423e00172cc3f2eb8754d93ffef08c4cab453f");
      assert.equal(loadFetches, 0);
    },
    { fetchImpl },
  );
});

test("HTTP invalid payment is rejected", async () => {
  await withServer(
    async (base) => {
      const res = await fetch(`${base}/v1/load/hourly-history?days=1`, {
        headers: {
          "PAYMENT-SIGNATURE": Buffer.from(
            JSON.stringify({ network: "eip155:8453", payload: { signature: "bad" } }),
          ).toString("base64"),
        },
      });
      assert.equal(res.status, 402);
    },
    { fetchImpl: facilitatorMock({ valid: false }) },
  );
});

test("Base settlement uses CDP when CDP keys are present", async () => {
  const { privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const previous = {
    id: process.env.CDP_API_KEY_ID,
    secret: process.env.CDP_API_KEY_SECRET,
  };
  process.env.CDP_API_KEY_ID = "test-cdp-key";
  process.env.CDP_API_KEY_SECRET = pem;
  const seen = [];
  const fetchImpl = mockFetch(async (url) => {
    const href = String(url);
    seen.push(href);
    if (href.includes("api.cdp.coinbase.com") && href.includes("/verify")) {
      return jsonResponse(200, { isValid: true });
    }
    if (href.includes("api.cdp.coinbase.com") && href.includes("/settle")) {
      return jsonResponse(200, { success: true, payer: "0xpayer" });
    }
    if (href.includes("/v1/load/subregion-demand")) return jsonResponse(200, LOAD_BODY);
    return jsonResponse(500, { error: href });
  });
  try {
    await withServer(
      async (base) => {
        const res = await fetch(`${base}/v1/load/hourly-history?group=total&days=1`, {
          headers: {
            "PAYMENT-SIGNATURE": Buffer.from(
              JSON.stringify({ network: "eip155:8453", payload: { signature: "cdp-ok" } }),
            ).toString("base64"),
          },
        });
        assert.equal(res.status, 200);
        assert.ok(seen.some((href) => href.includes("api.cdp.coinbase.com/platform/v2/x402/verify")));
      },
      { fetchImpl },
    );
  } finally {
    if (previous.id === undefined) delete process.env.CDP_API_KEY_ID;
    else process.env.CDP_API_KEY_ID = previous.id;
    if (previous.secret === undefined) delete process.env.CDP_API_KEY_SECRET;
    else process.env.CDP_API_KEY_SECRET = previous.secret;
  }
});

test("HTTP valid payment returns data and rejects replay", async () => {
  const payment = Buffer.from(
    JSON.stringify({ network: "eip155:8453", payload: { signature: "http-ok" } }),
  ).toString("base64");
  await withServer(
    async (base) => {
      const first = await fetch(`${base}/v1/load/hourly-history?group=total&days=1`, {
        headers: { "PAYMENT-SIGNATURE": payment },
      });
      assert.equal(first.status, 200);
      const body = await first.json();
      assert.equal(body.hours[0].mw.TOTAL, 29);
      const second = await fetch(`${base}/v1/load/hourly-history?group=total&days=1`, {
        headers: { "PAYMENT-SIGNATURE": payment },
      });
      assert.equal(second.status, 402);
    },
    { fetchImpl: facilitatorMock() },
  );
});
