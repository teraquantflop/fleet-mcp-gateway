import {
  CHALLENGE_CACHE_TTL_MS,
  CIRCUIT_FAILURES,
  CIRCUIT_OPEN_MS,
  FREE_CACHE_TTL_MS,
  GATEWAY_VERSION,
  UPSTREAM_TIMEOUT_MS,
  loadAllowlist,
  upstreamEnabled,
} from "./config.js";

const allowlist = loadAllowlist();
const TOOL_ROUTE = new Map(
  allowlist.tools.filter((t) => !t.native).map((t) => [t.name, t]),
);

const freeCache = new Map();
const challengeCache = new Map();
const circuits = new Map();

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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  let response;
  try {
    response = await fetchImpl(url, {
      method: route.method,
      headers,
      body,
      signal: controller.signal,
      redirect: "error",
    });
  } catch (err) {
    circuit.failures += 1;
    if (circuit.failures >= CIRCUIT_FAILURES) {
      circuit.openUntil = Date.now() + CIRCUIT_OPEN_MS;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  const result = {
    status: response.status,
    json,
    text,
    paymentRequired: headerValue(response.headers, "payment-required"),
    paymentResponse:
      headerValue(response.headers, "payment-response") ||
      headerValue(response.headers, "x-payment-response"),
    cached: false,
  };

  if (response.status >= 500) {
    circuit.failures += 1;
    if (circuit.failures >= CIRCUIT_FAILURES) {
      circuit.openUntil = Date.now() + CIRCUIT_OPEN_MS;
    }
  } else {
    circuit.failures = 0;
  }

  if (cache && !paymentHeader && !route.paid && response.status === 200) {
    cacheSet(freeCache, cacheKey, result, FREE_CACHE_TTL_MS);
  }
  if (cache && !paymentHeader && route.paid && response.status === 402) {
    cacheSet(challengeCache, route.name, result, CHALLENGE_CACHE_TTL_MS);
  }
  return result;
}

export function allowedHosts() {
  return Object.values(allowlist.services).map((s) => s.host);
}

export { allowlist };
