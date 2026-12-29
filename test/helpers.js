import { createServer } from "node:http";
import { createHandler, resetRateLimit } from "../src/app.js";
import { resetUpstreamState } from "../src/upstream.js";
import { resetSettleState } from "../src/settle.js";

export async function withServer(fn, { fetchImpl } = {}) {
  resetRateLimit();
  resetUpstreamState();
  resetSettleState();
  const server = createServer(createHandler({ fetchImpl }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

export async function rpc(base, body, headers = {}) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": "fleet-mcp-gateway-test/0.1",
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }
  return { res, json, text };
}

export function mockFetch(handler) {
  return async (url, init) => handler(String(url), init);
}

export function jsonResponse(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

export function challengeHeader(url) {
  const challenge = {
    x402Version: 2,
    error: "Payment required",
    resource: { url, mimeType: "application/json" },
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: "20000",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: "0xd5423e00172cc3f2eb8754d93ffef08c4cab453f",
        maxTimeoutSeconds: 300,
      },
    ],
  };
  return Buffer.from(JSON.stringify(challenge), "utf8").toString("base64");
}
