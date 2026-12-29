import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resetCatalogCache } from "./catalog.js";
import {
  GATEWAY_NAME,
  GATEWAY_VERSION,
  RATE_LIMIT_PER_MIN,
  allowedOrigins,
} from "./config.js";
import { llmsTxt, serverCard, serverJson } from "./docs.js";
import { docsHtml, robotsTxt, sitemapXml } from "./public-docs.js";
import {
  fulfillGatewayPaid,
  parseGatewayPaidArgs,
  paymentRequiredHeader,
} from "./gateway-paid.js";
import { GATEWAY_PAID_HTTP_PATH } from "./config.js";
import { x402Discovery, x402Resources } from "./x402-discovery.js";
import {
  classifyClient,
  clientIp,
  fingerprintOf,
  hashArgs,
  hashIp,
  logRequest,
  newRequestId,
  uaFamily,
} from "./logging.js";

import { handleRpc, readClientInfo, requestVersion } from "./protocol.js";

const here = dirname(fileURLToPath(import.meta.url));
const iconPng = readFileSync(join(here, "..", "public", "icon.png"));
const installMd = readFileSync(join(here, "..", "install.md"), "utf8");
const skillMd = readFileSync(join(here, "..", "SKILL.md"), "utf8");

const hits = new Map();

export function resetRateLimit() {
  hits.clear();
  resetCatalogCache();
}

function originAllowed(origin) {
  if (!origin) return true;
  const allowed = allowedOrigins();
  if (allowed.has(origin)) return true;
  try {
    const url = new URL(origin);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return true;
  } catch {
    return false;
  }
  return false;
}

function acceptOk(accept, { legacy }) {
  if (!accept) return true;
  const value = accept.toLowerCase();
  if (value.includes("*/*")) return true;
  if (!value.includes("application/json")) return false;
  if (legacy && !value.includes("text/event-stream") && !value.includes("application/json")) {
    return false;
  }
  return true;
}

function rateLimit(fingerprint) {
  const now = Date.now();
  const windowStart = now - 60_000;
  const arr = (hits.get(fingerprint) || []).filter((t) => t > windowStart);
  if (arr.length >= RATE_LIMIT_PER_MIN) {
    hits.set(fingerprint, arr);
    return false;
  }
  arr.push(now);
  hits.set(fingerprint, arr);
  return true;
}

function send(res, status, body, headers = {}) {
  const payload = body === null || body === undefined ? "" : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const outHeaders = {
    "Cache-Control": "no-store",
    ...headers,
  };
  if (body !== null && body !== undefined && !outHeaders["Content-Type"] && !Buffer.isBuffer(body)) {
    outHeaders["Content-Type"] = typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8";
  }
  res.writeHead(status, outHeaders);
  res.end(payload);
}

async function readBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const err = new Error("payload too large");
      err.code = "TOO_LARGE";
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createHandler({ fetchImpl } = {}) {
  return async function handler(req, res) {
    const started = Date.now();
    const requestId = newRequestId();
    const url = new URL(req.url || "/", "http://gateway.local");
    const ip = clientIp(req);
    const ipHash = hashIp(ip);
    const userAgent = req.headers["user-agent"] || "";

    const logBase = {
      requestId,
      userAgent,
      uaFamily: uaFamily(userAgent),
      ipHash,
    };

    try {
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/docs")) {
        send(res, 200, docsHtml(), { "Content-Type": "text/html; charset=utf-8" });
        return;
      }
      if (req.method === "GET" && url.pathname === "/install") {
        send(res, 200, installMd, { "Content-Type": "text/markdown; charset=utf-8" });
        return;
      }
      if (req.method === "GET" && url.pathname === "/robots.txt") {
        send(res, 200, robotsTxt(), { "Content-Type": "text/plain; charset=utf-8" });
        return;
      }
      if (req.method === "GET" && url.pathname === "/sitemap.xml") {
        send(res, 200, sitemapXml(), { "Content-Type": "application/xml; charset=utf-8" });
        return;
      }
      if (req.method === "GET" && url.pathname === "/health") {
        send(res, 200, { ok: true, service: GATEWAY_NAME, version: GATEWAY_VERSION });
        logRequest({ ...logBase, method: "GET /health", result: "ok", latencyMs: Date.now() - started });
        return;
      }
      if (req.method === "GET" && url.pathname === "/.well-known/mcp/server-card.json") {
        send(res, 200, serverCard());
        return;
      }
      if (req.method === "GET" && url.pathname === "/llms.txt") {
        send(res, 200, llmsTxt(), { "Content-Type": "text/plain; charset=utf-8" });
        return;
      }
      if (req.method === "GET" && url.pathname === "/server.json") {
        send(res, 200, serverJson());
        return;
      }
      if (req.method === "GET" && url.pathname === "/icon.png") {
        send(res, 200, iconPng, { "Content-Type": "image/png" });
        return;
      }
      if (req.method === "GET" && (url.pathname === "/install.md" || url.pathname === "/SKILL.md")) {
        send(res, 200, url.pathname === "/install.md" ? installMd : skillMd, {
          "Content-Type": "text/markdown; charset=utf-8",
        });
        return;
      }
      if (
        req.method === "GET" &&
        (url.pathname === "/.well-known/x402" || url.pathname === "/.well-known/x402.json")
      ) {
        send(res, 200, x402Discovery());
        return;
      }
      if (req.method === "GET" && url.pathname === "/.well-known/x402-resources") {
        send(res, 200, x402Resources());
        return;
      }
      if (url.pathname === GATEWAY_PAID_HTTP_PATH && (req.method === "GET" || req.method === "HEAD")) {
        const args = parseGatewayPaidArgs(Object.fromEntries(url.searchParams.entries()));
        const payment =
          req.headers["payment-signature"] ||
          req.headers["x-payment"] ||
          req.headers["x-payment-signature"] ||
          null;
        const outcome = await fulfillGatewayPaid({
          args,
          payment,
          fetchImpl,
          client: { clientName: "http", clientClass: "sdk" },
        });
        if (outcome.status === 402) {
          send(
            res,
            402,
            {
              error: "payment_required",
              message: "Decode the PAYMENT-REQUIRED header for x402 exact USDC terms.",
              x402Version: 2,
            },
            { "PAYMENT-REQUIRED": paymentRequiredHeader(outcome.challenge) },
          );
          return;
        }
        if (!outcome.ok) {
          send(res, outcome.status || 502, { error: outcome.error || "request_failed" });
          return;
        }
        const headers = {};
        if (outcome.settlement) {
          headers["PAYMENT-RESPONSE"] = Buffer.from(
            JSON.stringify(outcome.settlement),
            "utf8",
          ).toString("base64");
        }
        send(res, 200, outcome.body, headers);
        return;
      }
      if (url.pathname === "/mcp" && req.method === "GET") {
        send(res, 405, { error: "method_not_allowed" }, { Allow: "POST" });
        return;
      }
      if (url.pathname === "/mcp" && req.method !== "POST") {
        send(res, 405, { error: "method_not_allowed" }, { Allow: "POST" });
        return;
      }
      if (url.pathname !== "/mcp") {
        send(res, 404, { error: "not_found" });
        return;
      }

      const origin = req.headers.origin;
      if (origin && !originAllowed(origin)) {
        send(res, 403, { jsonrpc: "2.0", error: { code: -32000, message: "Origin not allowed" } });
        logRequest({ ...logBase, method: "origin_rejected", result: "error", latencyMs: Date.now() - started });
        return;
      }

      let raw;
      try {
        raw = await readBody(req);
      } catch (err) {
        send(res, 413, { error: err.message });
        return;
      }

      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
        return;
      }

      const { clientInfo, clientInfoSource } = readClientInfo(message);
      const clientClass = classifyClient({
        clientName: clientInfo?.name,
        userAgent,
        origin: req.headers.origin,
      });
      const fingerprint = fingerprintOf({
        ipHash,
        userAgent,
        clientName: clientInfo?.name,
        clientVersion: clientInfo?.version,
      });
      req.clientContext = {
        clientName: clientInfo?.name,
        clientVersion: clientInfo?.version,
        clientClass,
      };

      if (!rateLimit(fingerprint)) {
        send(res, 429, {
          jsonrpc: "2.0",
          id: message.id ?? null,
          error: { code: -32000, message: "Rate limit exceeded" },
        });
        return;
      }

      const version = requestVersion(req, message);
      const legacy = version !== "2026-07-28";
      if (!acceptOk(req.headers.accept, { legacy })) {
        send(res, 406, {
          jsonrpc: "2.0",
          id: message.id ?? null,
          error: { code: -32000, message: "Accept must include application/json" },
        });
        return;
      }

      const outcome = await handleRpc({ req, message, fetchImpl });
      const headers = { "Content-Type": "application/json; charset=utf-8" };
      if (outcome.body === null) {
        res.writeHead(202, { "Cache-Control": "no-store" });
        res.end();
      } else {
        send(res, outcome.status, outcome.body, headers);
      }

      const args = message?.params?.arguments;
      const argMeta = hashArgs(args);
      logRequest({
        ...logBase,
        method: message.method,
        tool: outcome.tool || message?.params?.name,
        protocolVersion: outcome.protocolVersion || version,
        clientInfoName: clientInfo?.name,
        clientInfoVersion: clientInfo?.version,
        clientInfoSource,
        clientClass,
        fingerprint,
        result: outcome.resultClass || (outcome.status === 202 ? "notification" : "ok"),
        upstream: outcome.upstream,
        upstreamStatus: outcome.upstreamStatus,
        upstreamError: outcome.upstreamError,
        upstreamErrorClass: outcome.upstreamErrorClass,
        upstreamAttempts: outcome.upstreamAttempts,
        upstreamLatencyMs: outcome.upstreamLatencyMs,
        latencyMs: Date.now() - started,
        priceUsd: outcome.priceUsd,
        payerAddress: outcome.resultClass === "paid_ok" ? outcome.payerAddress : undefined,
        argsHash: args !== undefined ? argMeta.argsHash : undefined,
        argsLength: args !== undefined ? argMeta.argsLength : undefined,
      });
    } catch (err) {
      send(res, 500, { error: "internal_error" });
      logRequest({
        ...logBase,
        method: "error",
        result: "error",
        latencyMs: Date.now() - started,
      });
    }
  };
}
