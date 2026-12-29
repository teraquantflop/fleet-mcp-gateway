import {
  DEFAULT_LEGACY_VERSION,
  GATEWAY_NAME,
  GATEWAY_VERSION,
  LEGACY_VERSIONS,
  LIST_TTL_MS,
  MODERN_VERSION,
  SUPPORTED_VERSIONS,
  enabledTools,
  paidEnabled,
} from "./config.js";
import { fleetCatalog } from "./docs.js";
import { shapeLoadHistory, withGpuHistorySummary } from "./history.js";
import {
  decodePaymentRequired,
  decodeSettlement,
  encodePaymentPayload,
  payerFromSettlement,
  paymentRequiredResult,
} from "./payment.js";
import { getPrompt, listPrompts } from "./prompts.js";
import { withRegimeState } from "./regime.js";
import { gatewayPaidChallenge, verifyAndSettle } from "./settle.js";
import { TOOL_BY_NAME, listTools } from "./tools.js";
import { callUpstream, routeForTool } from "./upstream.js";
import { fixHint, validateToolArguments } from "./validate.js";

const JSONRPC = "2.0";

export function isModernVersion(version) {
  return version === MODERN_VERSION;
}

export function negotiateInitialize(requested) {
  if (LEGACY_VERSIONS.includes(requested)) return requested;
  if (requested === MODERN_VERSION) return MODERN_VERSION;
  return DEFAULT_LEGACY_VERSION;
}

export function readClientInfo(message, sourceHint) {
  const meta = message?.params?._meta || {};
  if (meta["io.modelcontextprotocol/clientInfo"]) {
    return {
      clientInfo: meta["io.modelcontextprotocol/clientInfo"],
      clientInfoSource: "_meta",
    };
  }
  if (message?.method === "initialize" && message?.params?.clientInfo) {
    return {
      clientInfo: message.params.clientInfo,
      clientInfoSource: "initialize",
    };
  }
  return { clientInfo: {}, clientInfoSource: sourceHint || "none" };
}

export function requestVersion(req, message) {
  const header = headerOf(req, "mcp-protocol-version");
  const meta = message?.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  if (message?.method === "initialize") {
    return message?.params?.protocolVersion || header || DEFAULT_LEGACY_VERSION;
  }
  return header || meta || null;
}

function headerOf(req, name) {
  const value = req.headers[name] || req.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function decodeMaybeB64(value) {
  if (!value) return value;
  const m = /^ =\?base64\?(.+)\?=$/.exec(` ${value}`.trim()) || /^\=\?base64\?(.+)\?\=$/.exec(value);
  if (value.startsWith("=?base64?") && value.endsWith("?=")) {
    return Buffer.from(value.slice(9, -2), "base64").toString("utf8");
  }
  return value;
}

export function validateModernHeaders(req, message) {
  const version = headerOf(req, "mcp-protocol-version");
  const metaVersion = message?.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  if (!version) {
    return { ok: false, status: 400, error: headerMismatch("MCP-Protocol-Version is required") };
  }
  if (metaVersion && metaVersion !== version) {
    return {
      ok: false,
      status: 400,
      error: headerMismatch("MCP-Protocol-Version does not match _meta protocolVersion"),
    };
  }
  if (!SUPPORTED_VERSIONS.includes(version)) {
    return {
      ok: false,
      status: 400,
      error: unsupportedVersion(version),
    };
  }
  if (version !== MODERN_VERSION) return { ok: true, version };

  const methodHeader = headerOf(req, "mcp-method");
  if (!methodHeader) {
    return { ok: false, status: 400, error: headerMismatch("Mcp-Method is required") };
  }
  if (methodHeader !== message.method) {
    return {
      ok: false,
      status: 400,
      error: headerMismatch("Mcp-Method does not match the request body"),
    };
  }
  if (message.method === "tools/call") {
    const nameHeader = decodeMaybeB64(headerOf(req, "mcp-name"));
    if (!nameHeader) {
      return { ok: false, status: 400, error: headerMismatch("Mcp-Name is required") };
    }
    if (nameHeader !== message?.params?.name) {
      return {
        ok: false,
        status: 400,
        error: headerMismatch("Mcp-Name does not match the request body"),
      };
    }
  }
  return { ok: true, version };
}

function headerMismatch(message) {
  return { code: -32020, message: `Header mismatch: ${message}` };
}

function unsupportedVersion(requested) {
  return {
    code: -32022,
    message: "Unsupported protocol version",
    data: { supported: SUPPORTED_VERSIONS, requested },
  };
}

function rpcResult(id, result) {
  return { jsonrpc: JSONRPC, id, result };
}

function rpcError(id, error) {
  return { jsonrpc: JSONRPC, id: id ?? null, error };
}

function withModern(result, modern, list = false) {
  if (!modern) return result;
  const out = { ...result, resultType: "complete" };
  if (list) {
    out.ttlMs = LIST_TTL_MS;
    out.cacheScope = "public";
  }
  return out;
}

function toolEnabled(name) {
  const set = enabledTools();
  if (!set) return true;
  return set.has(name);
}

function jsonContent(body) {
  return {
    content: [{ type: "text", text: JSON.stringify(body) }],
    structuredContent: body,
  };
}

export async function handleRpc({ req, message, fetchImpl }) {
  const method = message?.method;
  const id = message?.id;
  const isNotification = id === undefined || id === null;

  if (message?.jsonrpc !== JSONRPC || !method) {
    return {
      status: 400,
      body: rpcError(id, { code: -32600, message: "Invalid Request" }),
    };
  }

  const versionGuess = requestVersion(req, message);
  const modern =
    versionGuess === MODERN_VERSION ||
    Boolean(message?.params?._meta?.["io.modelcontextprotocol/protocolVersion"] === MODERN_VERSION);

  if (modern && method !== "initialize") {
    const check = validateModernHeaders(req, message);
    if (!check.ok) {
      return { status: check.status, body: rpcError(id, check.error) };
    }
  } else if (versionGuess && !SUPPORTED_VERSIONS.includes(versionGuess) && method !== "initialize") {
    return { status: 400, body: rpcError(id, unsupportedVersion(versionGuess)) };
  }

  if (isNotification) {
    return { status: 202, body: null };
  }

  if (method === "initialize") {
    const negotiated = negotiateInitialize(message?.params?.protocolVersion);
    const result = {
      protocolVersion: negotiated,
      capabilities: { tools: {}, prompts: {} },
      serverInfo: { name: GATEWAY_NAME, version: GATEWAY_VERSION },
      instructions:
        'Call fleet_catalog to list tools and prices. Free: pjm_load_regime, pjm_weather_now, pjm_weather_load_sensitivity, fleet_catalog. Paid tools return live x402 terms until payment is supplied in _meta["x402/payment"].',
    };
    return {
      status: 200,
      body: rpcResult(id, negotiated === MODERN_VERSION ? withModern(result, true) : result),
      protocolVersion: negotiated,
    };
  }

  if (method === "server/discover") {
    const result = withModern(
      {
        supportedVersions: SUPPORTED_VERSIONS,
        capabilities: { tools: {}, prompts: {} },
        _meta: {
          "io.modelcontextprotocol/serverInfo": {
            name: GATEWAY_NAME,
            version: GATEWAY_VERSION,
          },
        },
        instructions:
          'Call fleet_catalog to list tools and prices. Free: pjm_load_regime, pjm_weather_now, pjm_weather_load_sensitivity, fleet_catalog. Paid tools return live x402 terms until payment is supplied in _meta["x402/payment"].',
      },
      true,
      true,
    );
    return { status: 200, body: rpcResult(id, result), protocolVersion: MODERN_VERSION };
  }

  if (method === "ping") {
    if (modern) {
      return {
        status: 200,
        body: rpcError(id, { code: -32601, message: "Method not found" }),
      };
    }
    return { status: 200, body: rpcResult(id, {}) };
  }

  if (method === "tools/list") {
    const tools = listTools().filter((t) => toolEnabled(t.name));
    return {
      status: 200,
      body: rpcResult(id, withModern({ tools }, modern, true)),
    };
  }

  if (method === "prompts/list") {
    return {
      status: 200,
      body: rpcResult(id, withModern({ prompts: listPrompts() }, modern, true)),
    };
  }

  if (method === "prompts/get") {
    const name = message?.params?.name;
    const prompt = getPrompt(name, message?.params?.arguments || {});
    if (!prompt) {
      return {
        status: 200,
        body: rpcError(id, { code: -32602, message: `Unknown prompt: ${name}` }),
      };
    }
    return {
      status: 200,
      body: rpcResult(id, withModern(prompt, modern)),
    };
  }

  if (method === "tools/call") {
    return handleToolCall({ req, message, modern, fetchImpl });
  }

  return {
    status: modern ? 404 : 200,
    body: rpcError(id, { code: -32601, message: "Method not found" }),
  };
}

async function handleToolCall({ req, message, modern, fetchImpl }) {
  const id = message.id;
  const name = message?.params?.name;
  const args = message?.params?.arguments ?? {};
  const payment = message?.params?._meta?.["x402/payment"];

  if (!name || typeof name !== "string") {
    return {
      status: 200,
      body: rpcError(id, {
        code: -32602,
        message: "Invalid params: tool name is required",
      }),
    };
  }

  if (name.startsWith("desk_") || !TOOL_BY_NAME.has(name) || !toolEnabled(name)) {
    return {
      status: 200,
      body: rpcError(id, {
        code: -32602,
        message: `Unknown tool: ${name}`,
      }),
      tool: name,
      resultClass: "error",
    };
  }

  const tool = TOOL_BY_NAME.get(name);
  const checked = validateToolArguments(tool, args);
  if (!checked.ok) {
    return {
      status: 200,
      body: rpcError(id, {
        code: -32602,
        message: `Invalid params: ${fixHint(tool, checked.errors)}`,
      }),
      tool: name,
      resultClass: "error",
    };
  }

  if (name === "fleet_catalog") {
    const body = await fleetCatalog({ fetchImpl });
    return {
      status: 200,
      body: rpcResult(id, withModern(jsonContent(body), modern)),
      tool: name,
      resultClass: "free_ok",
    };
  }

  const route = routeForTool(name);
  if (!route) {
    return {
      status: 200,
      body: rpcError(id, { code: -32602, message: `Unknown tool: ${name}` }),
      tool: name,
      resultClass: "error",
    };
  }

  if (route.paid && !paidEnabled()) {
    const body = {
      isError: true,
      content: [{ type: "text", text: "Paid tools are disabled on this gateway." }],
    };
    return {
      status: 200,
      body: rpcResult(id, withModern(body, modern)),
      tool: name,
      resultClass: "error",
      priceUsd: route.priceUsd,
    };
  }

  const client = req.clientContext || {};

  if (route.gatewayPaid) {
    return handleGatewayPaid({
      id,
      name,
      args,
      payment,
      route,
      modern,
      fetchImpl,
      client,
    });
  }

  let upstream;
  try {
    upstream = await callUpstream({
      route: { ...route, name },
      args,
      paymentHeader: payment ? encodePaymentPayload(payment) : null,
      client,
      fetchImpl,
      cache: !payment,
    });
  } catch (err) {
    return {
      status: 200,
      body: rpcResult(
        id,
        withModern(
          {
            isError: true,
            content: [{ type: "text", text: `Upstream error: ${err.message}` }],
          },
          modern,
        ),
      ),
      tool: name,
      resultClass: "error",
      upstream: route.service,
      upstreamError: err.upstreamError || err.message,
      upstreamErrorClass: err.upstreamErrorClass || err.code || err.name || "error",
      upstreamAttempts: err.upstreamAttempts,
      upstreamLatencyMs: err.upstreamLatencyMs,
    };
  }

  if (route.paid && !payment) {
    if (upstream.status !== 402 || !upstream.paymentRequired) {
      return {
        status: 200,
        body: rpcResult(
          id,
          withModern(
            {
              isError: true,
              content: [
                {
                  type: "text",
                  text: `Upstream did not return a payment challenge (HTTP ${upstream.status})`,
                },
              ],
            },
            modern,
          ),
        ),
        tool: name,
        resultClass: "error",
        upstream: route.service,
        upstreamStatus: upstream.status,
        upstreamError: upstream.errorText || `HTTP ${upstream.status}`,
        upstreamErrorClass: upstream.errorClass || `HTTP_${upstream.status}`,
        upstreamAttempts: upstream.attempts,
        upstreamLatencyMs: upstream.latencyMs,
        priceUsd: route.priceUsd,
      };
    }
    const challenge = decodePaymentRequired(upstream.paymentRequired);
    return {
      status: 200,
      body: rpcResult(id, paymentRequiredResult(challenge, name, route.priceUsd, modern)),
      tool: name,
      resultClass: "payment_required",
      upstream: route.service,
      upstreamStatus: upstream.status,
      upstreamAttempts: upstream.attempts,
      upstreamLatencyMs: upstream.latencyMs,
      priceUsd: route.priceUsd,
    };
  }

  if (route.paid && payment && upstream.status === 402) {
    let challenge;
    try {
      challenge = decodePaymentRequired(upstream.paymentRequired);
    } catch {
      challenge = {
        x402Version: 2,
        error: "Payment verification failed",
        accepts: [],
      };
    }
    return {
      status: 200,
      body: rpcResult(id, paymentRequiredResult(challenge, name, route.priceUsd, modern)),
      tool: name,
      resultClass: "error",
      upstream: route.service,
      upstreamStatus: upstream.status,
      upstreamError: upstream.errorText || "HTTP 402",
      upstreamErrorClass: upstream.errorClass || "HTTP_402",
      upstreamAttempts: upstream.attempts,
      upstreamLatencyMs: upstream.latencyMs,
      priceUsd: route.priceUsd,
    };
  }

  if (upstream.status !== 200) {
    return {
      status: 200,
      body: rpcResult(
        id,
        withModern(
          {
            isError: true,
            content: [
              {
                type: "text",
                text: `Upstream returned HTTP ${upstream.status}`,
              },
            ],
            structuredContent: upstream.json,
          },
          modern,
        ),
      ),
      tool: name,
      resultClass: "error",
      upstream: route.service,
      upstreamStatus: upstream.status,
      upstreamError: upstream.errorText || `HTTP ${upstream.status}`,
      upstreamErrorClass: upstream.errorClass || `HTTP_${upstream.status}`,
      upstreamAttempts: upstream.attempts,
      upstreamLatencyMs: upstream.latencyMs,
      priceUsd: route.priceUsd,
    };
  }

  let body = upstream.json;
  if (name === "pjm_load_regime") body = withRegimeState(body);
  if (name === "gpu_price_history") body = withGpuHistorySummary(body, args.maxPoints);

  const result = withModern(jsonContent(body), modern);
  let payerAddress;
  if (route.paid && payment) {
    const settlement = decodeSettlement(upstream.paymentResponse);
    if (settlement) {
      result._meta = { ...(result._meta || {}), "x402/payment-response": settlement };
      payerAddress = payerFromSettlement(settlement);
    }
  }

  return {
    status: 200,
    body: rpcResult(id, result),
    tool: name,
    resultClass: route.paid ? "paid_ok" : "free_ok",
    upstream: route.service,
    upstreamStatus: upstream.status,
    upstreamAttempts: upstream.attempts,
    upstreamLatencyMs: upstream.latencyMs,
    priceUsd: route.priceUsd,
    payerAddress,
  };
}

async function handleGatewayPaid({
  id,
  name,
  args,
  payment,
  route,
  modern,
  fetchImpl,
  client,
}) {
  const challenge = gatewayPaidChallenge(name, TOOL_BY_NAME.get(name)?.title);
  if (!payment) {
    return {
      status: 200,
      body: rpcResult(id, paymentRequiredResult(challenge, name, route.priceUsd, modern)),
      tool: name,
      resultClass: "payment_required",
      priceUsd: route.priceUsd,
    };
  }

  const settled = await verifyAndSettle({ payment, challenge, fetchImpl });
  if (!settled.ok) {
    const failed = {
      ...challenge,
      error: settled.message || "Payment verification failed",
    };
    return {
      status: 200,
      body: rpcResult(id, paymentRequiredResult(failed, name, route.priceUsd, modern)),
      tool: name,
      resultClass: "error",
      priceUsd: route.priceUsd,
      upstreamError: settled.reason,
      upstreamErrorClass: settled.reason,
    };
  }

  let upstream;
  try {
    upstream = await callUpstream({
      route: { ...route, name, paid: false },
      args,
      paymentHeader: null,
      client,
      fetchImpl,
      cache: true,
    });
  } catch (err) {
    return {
      status: 200,
      body: rpcResult(
        id,
        withModern(
          {
            isError: true,
            content: [{ type: "text", text: `Upstream error: ${err.message}` }],
          },
          modern,
        ),
      ),
      tool: name,
      resultClass: "error",
      upstream: route.service,
      upstreamError: err.upstreamError || err.message,
      upstreamErrorClass: err.upstreamErrorClass || err.code || err.name || "error",
      priceUsd: route.priceUsd,
    };
  }

  if (upstream.status !== 200) {
    return {
      status: 200,
      body: rpcResult(
        id,
        withModern(
          {
            isError: true,
            content: [{ type: "text", text: `Upstream returned HTTP ${upstream.status}` }],
            structuredContent: upstream.json,
          },
          modern,
        ),
      ),
      tool: name,
      resultClass: "error",
      upstream: route.service,
      upstreamStatus: upstream.status,
      priceUsd: route.priceUsd,
    };
  }

  const body = shapeLoadHistory(upstream.json, args);
  const result = withModern(jsonContent(body), modern);
  if (settled.settlement) {
    result._meta = { ...(result._meta || {}), "x402/payment-response": settled.settlement };
  }
  return {
    status: 200,
    body: rpcResult(id, result),
    tool: name,
    resultClass: "paid_ok",
    upstream: route.service,
    upstreamStatus: upstream.status,
    upstreamAttempts: upstream.attempts,
    upstreamLatencyMs: upstream.latencyMs,
    priceUsd: route.priceUsd,
    payerAddress: settled.payer,
  };
}
