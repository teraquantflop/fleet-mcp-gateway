import {
  CHALLENGE_CACHE_TTL_MS,
  CIRCUIT_FAILURES,
  CIRCUIT_OPEN_MS,
  FREE_CACHE_TTL_MS,
  GATEWAY_VERSION,
  UPSTREAM_RETRY_BACKOFF_CAP_MS,
  loadAllowlist,
  upstreamAttemptTimeoutMs,
  upstreamEnabled,
  upstreamRetryBackoffMs,
  upstreamRetryCapMs,
  upstreamTimeoutMs,
} from "./config.js";

const allowlist = loadAllowlist();
const TOOL_ROUTE = new Map(
  allowlist.tools.filter((t) => !t.native).map((t) => [t.name, t]),
);

const freeCache = new Map();
const challengeCache = new Map();
const circuits = new Map();

const RETRYABLE_STATUS = new Set([408, 429, 502, 503, 504]);
const RETRYABLE_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ECONNABORTED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT",
  "ABORT_ERR",
]);

export function resetUpstreamState() {
  freeCache.clear();
  challengeCache.clear();
  circuits.clear();
}

export function routeForTool(name) {
  return TOOL_ROUTE.get(name) || null;
}

export function assertSafePath(path) {
  if (typeof path !== "string" || !path.startsWith("/")) {
    throw Object.assign(new Error("invalid upstream path"), { code: "ALLOWLIST" });
  }
  if (path.toLowerCase().includes("/desk/") || path.toLowerCase().includes("desk")) {
    throw Object.assign(new Error("desk path refused"), { code: "DESK_GUARD" });
  }
}

export function buildUpstreamUrl(route, args = {}) {
  const service = allowlist.services[route.service];
  if (!service) {
    throw Object.assign(new Error("unknown service"), { code: "ALLOWLIST" });
  }
  assertSafePath(route.path);
  const url = new URL(route.path, `${service.origin}/`);
  if (url.host !== service.host) {
    throw Object.assign(new Error("host mismatch"), { code: "ALLOWLIST" });
  }
  if (url.pathname !== route.path) {
    throw Object.assign(new Error("path mismatch"), { code: "ALLOWLIST" });
  }
  if (route.method === "GET" && route.name === "gpu_rental_spot") {
    if (args.gpu) url.searchParams.set("gpu", String(args.gpu));
    if (args.pricing) url.searchParams.set("pricing", String(args.pricing));
  }
  if (route.method === "GET" && route.name === "gpu_price_history") {
    if (args.gpu) url.searchParams.set("gpu", String(args.gpu));
    if (args.tenor) url.searchParams.set("tenor", String(args.tenor));
    if (args.from) url.searchParams.set("from", String(args.from));
    if (args.to) url.searchParams.set("to", String(args.to));
  }
  if (route.method === "GET" && route.name === "pjm_load_hourly_history") {
    const days = args.start ? null : args.days || 7;
    if (days) url.searchParams.set("days", String(days));
    if (args.start) url.searchParams.set("start", String(args.start));
    if (args.end) url.searchParams.set("end", String(args.end));
  }
  return url;
}

function circuitFor(service) {
  if (!circuits.has(service)) {
    circuits.set(service, { failures: 0, openUntil: 0 });
  }
  return circuits.get(service);
}

function cacheGet(map, key) {
  const hit = map.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) {
    map.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(map, key, value, ttl) {
  map.set(key, { value, expires: Date.now() + ttl });
}

export function gatewayUserAgent({ clientName, clientVersion, clientClass }) {
  const name = clientName || "unknown";
  const ver = clientVersion || "0";
  const cls = clientClass || "sdk";
  return `${"fleet-mcp-gateway"}/${GATEWAY_VERSION} (client=${name}/${ver}; class=${cls})`;
}

function headerValue(headers, name) {
  if (!headers) return undefined;
  if (typeof headers.get === "function") return headers.get(name) || headers.get(name.toLowerCase());
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function errorChain(err) {
  const chain = [];
  const seen = new Set();
  let current = err;
  while (current && !seen.has(current)) {
    seen.add(current);
    chain.push(current);
    current = current.cause;
  }
  return chain;
}

export function classifyUpstreamError(err) {
  if (!err) {
    return { errorClass: "unknown", errorText: "unknown upstream error" };
  }
  const chain = errorChain(err);
  const abort = chain.find(
    (item) =>
      item?.name === "AbortError" ||
      item?.code === "ABORT_ERR" ||
      /aborted/i.test(String(item?.message || "")),
  );
  if (abort) {
    return {
      errorClass: "abort",
      errorText: String(abort.message || err.message || "This operation was aborted"),
    };
  }
  for (const item of chain) {
    if (item?.code && RETRYABLE_CODES.has(String(item.code))) {
      return {
        errorClass: String(item.code),
        errorText: String(item.message || err.message || item.code),
      };
    }
  }
  for (const item of chain) {
    if (item?.code) {
      return {
        errorClass: String(item.code),
        errorText: String(item.message || err.message || item.code),
      };
    }
  }
  const leaf = chain[chain.length - 1] || err;
  return {
    errorClass: String(leaf.name || err.name || "error"),
    errorText: String(leaf.message || err.message || "upstream error"),
  };
}

export function canRetryUpstream(route, paymentHeader) {
  if (paymentHeader) return false;
  if (!route || route.paid) return false;
  return route.method === "GET";
}

function isRetryableThrow(err) {
  if (!err) return false;
  if (["ALLOWLIST", "DESK_GUARD", "UPSTREAM_DISABLED", "CIRCUIT_OPEN"].includes(err.code)) {
    return false;
  }
  const classified = classifyUpstreamError(err);
  if (classified.errorClass === "abort") return true;
  if (RETRYABLE_CODES.has(classified.errorClass)) return true;
  const chain = errorChain(err);
  return chain.some(
    (item) =>
      item?.name === "TypeError" && /fetch failed|network|connect/i.test(String(item.message || "")),
  );
}

function parseRetryAfterMs(value) {
  if (value === undefined || value === null || value === "") return null;
  const raw = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(raw)) {
    return Math.max(0, Math.ceil(Number(raw) * 1000));
  }
  const when = Date.parse(raw);
  if (Number.isNaN(when)) return null;
  return Math.max(0, when - Date.now());
}

function backoffDelayMs(attempt) {
  const base = Math.min(
    UPSTREAM_RETRY_BACKOFF_CAP_MS,
    upstreamRetryBackoffMs() * 2 ** Math.max(0, attempt - 1),
  );
  const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(base / 2)));
  return base + jitter;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function noteCircuitFailure(circuit) {
  circuit.failures += 1;
  if (circuit.failures >= CIRCUIT_FAILURES) {
    circuit.openUntil = Date.now() + CIRCUIT_OPEN_MS;
  }
}

async function fetchOnce({ url, route, headers, body, fetchImpl, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      method: route.method,
      headers,
      body,
      signal: controller.signal,
      redirect: "error",
    });
  } finally {
    clearTimeout(timer);
  }
}

async function readResult(response) {
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  const status = response.status;
  return {
    status,
    json,
    text,
    paymentRequired: headerValue(response.headers, "payment-required"),
    paymentResponse:
      headerValue(response.headers, "payment-response") ||
      headerValue(response.headers, "x-payment-response"),
    retryAfter: headerValue(response.headers, "retry-after"),
    cached: false,
    errorClass: status >= 400 ? `HTTP_${status}` : undefined,
    errorText: status >= 400 ? `HTTP ${status}` : undefined,
  };
}

export async function callUpstream({
  route,
  args,
  paymentHeader,
  client,
  fetchImpl = fetch,
  cache = true,
}) {
  if (!upstreamEnabled(route.service)) {
    const err = new Error(`upstream ${route.service} disabled`);
    err.code = "UPSTREAM_DISABLED";
    throw err;
  }
  const circuit = circuitFor(route.service);
  if (Date.now() < circuit.openUntil) {
    const err = new Error(`upstream ${route.service} circuit open`);
    err.code = "CIRCUIT_OPEN";
    throw err;
  }

  const url = buildUpstreamUrl(route, args);
  const cacheKey = `${route.method} ${url.toString()}`;
  if (cache && !paymentHeader && !route.paid) {
    const hit = cacheGet(freeCache, cacheKey);
    if (hit) return { ...hit, cached: true };
  }
  if (cache && !paymentHeader && route.paid) {
    const hit = cacheGet(challengeCache, route.name);
    if (hit) return { ...hit, cached: true };
  }

  const headers = {
    Accept: "application/json",
    "User-Agent": gatewayUserAgent(client || {}),
  };
  let body;
  if (route.method === "POST") {
    headers["Content-Type"] = "application/json";
    const payload = { ...(args || {}) };
    body = JSON.stringify(payload);
  }
  if (paymentHeader) {
    headers["PAYMENT-SIGNATURE"] = paymentHeader;
  }

  const retryable = canRetryUpstream(route, paymentHeader);
  const capMs = retryable ? upstreamRetryCapMs() : upstreamTimeoutMs();
  const attemptTimeoutMs = retryable ? upstreamAttemptTimeoutMs() : upstreamTimeoutMs();
  const started = Date.now();
  let attempts = 0;
  let lastError = null;
  let lastResult = null;

  while (true) {
    const remaining = capMs - (Date.now() - started);
    if (remaining <= 0) break;
    attempts += 1;
    const timeoutMs = Math.max(1, Math.min(attemptTimeoutMs, remaining));
    try {
      const response = await fetchOnce({
        url,
        route,
        headers,
        body,
        fetchImpl,
        timeoutMs,
      });
      lastResult = await readResult(response);
      lastError = null;
    } catch (err) {
      lastError = err;
      lastResult = null;
    }

    if (lastResult?.status === 402) break;
    if (!retryable) break;
    if (lastError && !isRetryableThrow(lastError)) break;
    if (lastResult && !RETRYABLE_STATUS.has(lastResult.status)) break;

    const elapsed = Date.now() - started;
    const remainingAfter = capMs - elapsed;
    if (remainingAfter <= 0) break;

    let delay = backoffDelayMs(attempts);
    if (lastResult?.status === 429) {
      const retryAfterMs = parseRetryAfterMs(lastResult.retryAfter);
      if (retryAfterMs !== null) delay = retryAfterMs;
    }
    if (delay >= remainingAfter) break;
    await sleep(delay);
  }

  const latencyMs = Date.now() - started;

  if (lastError) {
    noteCircuitFailure(circuit);
    const classified = classifyUpstreamError(lastError);
    lastError.upstreamError = classified.errorText;
    lastError.upstreamErrorClass = classified.errorClass;
    lastError.upstreamAttempts = attempts;
    lastError.upstreamLatencyMs = latencyMs;
    throw lastError;
  }

  if (!lastResult) {
    const err = new Error("upstream retry cap exceeded");
    err.code = "UPSTREAM_RETRY_CAP";
    err.upstreamError = err.message;
    err.upstreamErrorClass = "retry_cap";
    err.upstreamAttempts = attempts;
    err.upstreamLatencyMs = latencyMs;
    noteCircuitFailure(circuit);
    throw err;
  }

  lastResult.attempts = attempts;
  lastResult.latencyMs = latencyMs;

  if (lastResult.status >= 500) {
    noteCircuitFailure(circuit);
  } else {
    circuit.failures = 0;
  }

  if (cache && !paymentHeader && !route.paid && lastResult.status === 200) {
    cacheSet(freeCache, cacheKey, lastResult, FREE_CACHE_TTL_MS);
  }
  if (cache && !paymentHeader && route.paid && lastResult.status === 402) {
    cacheSet(challengeCache, route.name, lastResult, CHALLENGE_CACHE_TTL_MS);
  }
  return lastResult;
}

export function allowedHosts() {
  return Object.values(allowlist.services).map((s) => s.host);
}

export { allowlist };
