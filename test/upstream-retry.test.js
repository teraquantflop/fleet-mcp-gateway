import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withServer, rpc, mockFetch, jsonResponse, challengeHeader } from "./helpers.js";
import { callUpstream, resetUpstreamState, routeForTool } from "../src/upstream.js";

async function withEnv(vars, fn) {
  const previous = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function namedRoute(name) {
  return { ...routeForTool(name), name };
}

function connectError(code, message) {
  const err = new TypeError("fetch failed");
  err.cause = Object.assign(new Error(message), { code });
  return err;
}

function abortError() {
  const err = new Error("This operation was aborted");
  err.name = "AbortError";
  return err;
}

const FAST_RETRY_ENV = {
  UPSTREAM_ATTEMPT_TIMEOUT_MS: "40",
  UPSTREAM_RETRY_CAP_MS: "180",
  UPSTREAM_RETRY_BACKOFF_MS: "10",
  UPSTREAM_TIMEOUT_MS: "40",
};

test("free read retries a connection failure and then succeeds", async () => {
  await withEnv(FAST_RETRY_ENV, async () => {
    resetUpstreamState();
    let fetches = 0;
    const fetchImpl = mockFetch(async () => {
      fetches += 1;
      if (fetches === 1) throw connectError("ECONNREFUSED", "connect ECONNREFUSED 127.0.0.1:443");
      return jsonResponse(200, { demandMw: 1, forecastMw: 1, z: 0 });
    });
    const result = await callUpstream({
      route: namedRoute("pjm_load_regime"),
      args: {},
      fetchImpl,
      cache: false,
    });
    assert.equal(result.status, 200);
    assert.equal(fetches, 2);
    assert.equal(result.attempts, 2);
  });
});

test("free tool call retries then returns the live body", async () => {
  await withEnv(FAST_RETRY_ENV, async () => {
    let fetches = 0;
    const fetchImpl = mockFetch(async (url) => {
      fetches += 1;
      assert.match(url, /\/v1\/load\/summary$/);
      if (fetches === 1) throw abortError();
      return jsonResponse(200, {
        demandMw: 100000,
        forecastMw: 99000,
        z: -1.1,
      });
    });
    await withServer(
      async (base) => {
        const { json } = await rpc(base, {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "pjm_load_regime", arguments: {} },
        });
        assert.equal(json.result.structuredContent.z, -1.1);
        assert.equal(json.result.isError, undefined);
        assert.equal(fetches, 2);
      },
      { fetchImpl },
    );
  });
});

test("paid tool does not retry a connection failure", async () => {
  await withEnv(FAST_RETRY_ENV, async () => {
    resetUpstreamState();
    let fetches = 0;
    const fetchImpl = mockFetch(async () => {
      fetches += 1;
      throw connectError("UND_ERR_CONNECT_TIMEOUT", "Connect Timeout Error");
    });
    await assert.rejects(
      () =>
        callUpstream({
          route: namedRoute("gpu_rental_spot"),
          args: { gpu: "H100-SXM" },
          fetchImpl,
          cache: false,
        }),
      /fetch failed/,
    );
    assert.equal(fetches, 1);
  });
});

test("paid tool call with a payment header does not retry", async () => {
  await withEnv(FAST_RETRY_ENV, async () => {
    let fetches = 0;
    const fetchImpl = mockFetch(async (_url, init) => {
      fetches += 1;
      assert.ok(init.headers["PAYMENT-SIGNATURE"]);
      throw connectError("ECONNREFUSED", "connect ECONNREFUSED");
    });
    await withServer(
      async (base) => {
        const { json } = await rpc(base, {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "pjm_load_surprise",
            arguments: {},
            _meta: { "x402/payment": { x402Version: 2, payload: { signature: "dry" } } },
          },
        });
        assert.equal(json.result.isError, true);
        assert.equal(fetches, 1);
      },
      { fetchImpl },
    );
  });
});

test("no retry after a 402 challenge", async () => {
  await withEnv(FAST_RETRY_ENV, async () => {
    resetUpstreamState();
    let fetches = 0;
    const fetchImpl = mockFetch(async (url) => {
      fetches += 1;
      return jsonResponse(402, { error: "payment required" }, { "PAYMENT-REQUIRED": challengeHeader(url) });
    });
    const paid = await callUpstream({
      route: namedRoute("pjm_load_surprise"),
      args: {},
      fetchImpl,
      cache: false,
    });
    assert.equal(paid.status, 402);
    assert.equal(fetches, 1);

    fetches = 0;
    const free = await callUpstream({
      route: namedRoute("pjm_load_regime"),
      args: {},
      fetchImpl,
      cache: false,
    });
    assert.equal(free.status, 402);
    assert.equal(fetches, 1);
  });
});

test("free read does not retry HTTP 404", async () => {
  await withEnv(FAST_RETRY_ENV, async () => {
    resetUpstreamState();
    let fetches = 0;
    const fetchImpl = mockFetch(async () => {
      fetches += 1;
      return jsonResponse(404, { error: "missing" });
    });
    const result = await callUpstream({
      route: namedRoute("pjm_weather_now"),
      args: {},
      fetchImpl,
      cache: false,
    });
    assert.equal(result.status, 404);
    assert.equal(fetches, 1);
  });
});

test("retry cap is respected for a hanging free read", async () => {
  await withEnv(FAST_RETRY_ENV, async () => {
    resetUpstreamState();
    let fetches = 0;
    const fetchImpl = mockFetch(async (_url, init) => {
      fetches += 1;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 5_000);
        init.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(abortError());
        });
      });
      return jsonResponse(200, { ok: true });
    });
    const started = Date.now();
    await assert.rejects(
      () =>
        callUpstream({
          route: namedRoute("pjm_load_regime"),
          args: {},
          fetchImpl,
          cache: false,
        }),
      /aborted|retry cap/i,
    );
    const elapsed = Date.now() - started;
    assert.ok(fetches >= 2, `expected retries, got ${fetches} fetches`);
    assert.ok(elapsed < 400, `cap exceeded: ${elapsed}ms`);
    assert.ok(elapsed >= 40, `returned too quickly: ${elapsed}ms`);
  });
});

test("upstream failure logs error text and class without secrets", async () => {
  await withEnv(FAST_RETRY_ENV, async () => {
    const lines = [];
    const original = process.stdout.write;
    process.stdout.write = (chunk, enc, cb) => {
      lines.push(String(chunk));
      return original.call(process.stdout, chunk, enc, cb);
    };
    const fetchImpl = mockFetch(async () => {
      throw connectError("ECONNREFUSED", "connect ECONNREFUSED 203.0.113.10:443");
    });
    try {
      await withServer(
        async (base) => {
          const { json } = await rpc(base, {
            jsonrpc: "2.0",
            id: 3,
            method: "tools/call",
            params: {
              name: "option_price",
              arguments: {
                spot: 100,
                strike: 100,
                timeToExpiry: 0.25,
                rate: 0.04,
                volatility: 0.2,
                optionType: "call",
              },
              _meta: {
                "x402/payment": {
                  payload: { signature: "super-secret-signature-value" },
                },
              },
            },
          });
          assert.equal(json.result.isError, true);
        },
        { fetchImpl },
      );
    } finally {
      process.stdout.write = original;
    }
    const joined = lines.join("");
    assert.match(joined, /ECONNREFUSED/);
    assert.match(joined, /connect ECONNREFUSED 203.0.113.10:443/);
    assert.match(joined, /"upstreamAttempts":1/);
    assert.match(joined, /"upstreamLatencyMs":/);
    assert.equal(joined.includes("super-secret-signature-value"), false);
    assert.equal(joined.includes("PAYMENT-SIGNATURE"), false);
    assert.equal(joined.includes('"spot":100'), false);
    assert.match(joined, /"ipHash"/);
  });
});

test("railway.json healthcheck uses /health with overlap and draining", () => {
  const railway = JSON.parse(readFileSync(new URL("../railway.json", import.meta.url), "utf8"));
  assert.equal(railway.deploy.healthcheckPath, "/health");
  assert.equal(railway.deploy.healthcheckTimeout, 30);
  assert.equal(railway.deploy.overlapSeconds, 20);
  assert.equal(railway.deploy.drainingSeconds, 15);
});
