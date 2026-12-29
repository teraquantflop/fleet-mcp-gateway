import test from "node:test";
import assert from "node:assert/strict";
import { classifyClient, hashIp } from "../src/logging.js";
import { withServer, rpc, mockFetch, jsonResponse, challengeHeader } from "./helpers.js";

test("audit UA is classified as own", () => {
  assert.equal(
    classifyClient({ clientName: "probe", userAgent: "fleet-mcp-audit/1.0" }),
    "own",
  );
});

test("ip hash does not contain the raw address", () => {
  const hashed = hashIp("203.0.113.9");
  assert.equal(hashed.includes("203.0.113.9"), false);
  assert.equal(hashed.length, 32);
});

test("logs omit payment payloads and raw arguments", async () => {
  const lines = [];
  const original = process.stdout.write;
  process.stdout.write = (chunk, enc, cb) => {
    lines.push(String(chunk));
    return original.call(process.stdout, chunk, enc, cb);
  };
  const fetchImpl = mockFetch(async (url) =>
    jsonResponse(402, { error: "pay" }, { "PAYMENT-REQUIRED": challengeHeader(url) }),
  );
  try {
    await withServer(
      async (base) => {
        await rpc(base, {
          jsonrpc: "2.0",
          id: 1,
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
      },
      { fetchImpl },
    );
  } finally {
    process.stdout.write = original;
  }
  const joined = lines.join("");
  assert.equal(joined.includes("super-secret-signature-value"), false);
  assert.equal(joined.includes('"spot":100'), false);
  assert.match(joined, /"argsHash"/);
});

test("Grok user-agent and clientInfo name are classified as host", () => {
  assert.equal(classifyClient({ userAgent: "GrokBot/1.0" }), "host");
  assert.equal(classifyClient({ userAgent: "grok-bot/1.0" }), "host");
  assert.equal(classifyClient({ clientName: "Grok" }), "host");
  assert.equal(
    classifyClient({ clientName: "Grok", userAgent: "crawler/1.0" }),
    "host",
  );
  assert.equal(classifyClient({ userAgent: "generic-bot/1.0" }), "crawler");
  assert.equal(
    classifyClient({ clientName: "Grok", userAgent: "fleet-mcp-audit/1.0" }),
    "own",
  );
});

test("Glama inspector and crawler traffic is classified as glama", () => {
  assert.equal(classifyClient({ userAgent: "Glama/1.0 (+https://glama.ai/bot)" }), "glama");
  assert.equal(classifyClient({ clientName: "glama" }), "glama");
  assert.equal(
    classifyClient({ userAgent: "Mozilla/5.0", origin: "https://glama.ai" }),
    "glama",
  );
  assert.equal(classifyClient({ clientName: "Glama Inspector" }), "glama");
  assert.equal(classifyClient({ userAgent: "generic-bot/1.0" }), "crawler");
});

test("additional client hosts are classified as host", () => {
  for (const name of ["grok", "xai", "windsurf", "zed", "cline", "gemini"]) {
    assert.equal(classifyClient({ clientName: name }), "host", name);
    assert.equal(classifyClient({ userAgent: name.toUpperCase() + "/1.0" }), "host", name);
  }
});
