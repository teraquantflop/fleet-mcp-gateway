import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export const GATEWAY_NAME = "fleet-mcp-gateway";
export const GATEWAY_VERSION = "0.2.0";
export const GATEWAY_TITLE = "Fleet MCP Gateway";

export const LEGACY_VERSIONS = [
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
  "2025-11-25",
];
export const MODERN_VERSION = "2026-07-28";
export const SUPPORTED_VERSIONS = [...LEGACY_VERSIONS, MODERN_VERSION];
export const DEFAULT_LEGACY_VERSION = "2025-11-25";

export const LIST_TTL_MS = 60_000;
export const FREE_CACHE_TTL_MS = 45_000;
export const CHALLENGE_CACHE_TTL_MS = 5 * 60_000;
export const UPSTREAM_TIMEOUT_MS = 15_000;
export const UPSTREAM_ATTEMPT_TIMEOUT_MS = 5_500;
export const UPSTREAM_RETRY_CAP_MS = 30_000;
export const UPSTREAM_RETRY_BACKOFF_MS = 250;
export const UPSTREAM_RETRY_BACKOFF_CAP_MS = 2_000;
export const RATE_LIMIT_PER_MIN = 30;
export const CIRCUIT_FAILURES = 5;
export const CIRCUIT_OPEN_MS = 30_000;

function envPositiveInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function upstreamTimeoutMs() {
  return envPositiveInt("UPSTREAM_TIMEOUT_MS", UPSTREAM_TIMEOUT_MS);
}

export function upstreamAttemptTimeoutMs() {
  return envPositiveInt("UPSTREAM_ATTEMPT_TIMEOUT_MS", UPSTREAM_ATTEMPT_TIMEOUT_MS);
}

export function upstreamRetryCapMs() {
  return envPositiveInt("UPSTREAM_RETRY_CAP_MS", UPSTREAM_RETRY_CAP_MS);
}

export function upstreamRetryBackoffMs() {
  return envPositiveInt("UPSTREAM_RETRY_BACKOFF_MS", UPSTREAM_RETRY_BACKOFF_MS);
}

export function loadAllowlist() {
  return JSON.parse(readFileSync(join(here, "allowlist.json"), "utf8"));
}

function envFlag(name, defaultOn = true) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultOn;
  return !["0", "false", "off", "no"].includes(String(raw).toLowerCase());
}

export function paidEnabled() {
  return envFlag("PAID_ENABLED", true);
}

export function gatewaySettleEnabled() {
  return envFlag("GATEWAY_SETTLE_ENABLED", true);
}

export function cdpApiKeyId() {
  return String(process.env.CDP_API_KEY_ID || "").trim();
}

export function cdpApiKeySecret() {
  return String(process.env.CDP_API_KEY_SECRET || "").trim();
}

export function cdpConfigured() {
  return Boolean(cdpApiKeyId() && cdpApiKeySecret());
}

export const CDP_FACILITATOR_URL = "https://api.cdp.coinbase.com/platform/v2/x402";
export const GATEWAY_PAID_HTTP_PATH = "/v1/load/hourly-history";

export const CATALOG_FETCH_TIMEOUT_MS = 1500;
export const CATALOG_CACHE_TTL_MS = 45_000;

export function loggingEnabled() {
  return envFlag("LOG_REQUESTS", true);
}

export function enabledTools() {
  const raw = process.env.TOOLS_ENABLED;
  if (!raw || !raw.trim()) return null;
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

const SERVICE_ENV = {
  "pjm-nowcast": "UPSTREAM_PJM_NOWCAST_ENABLED",
  "pjm-weather": "UPSTREAM_PJM_WEATHER_ENABLED",
  "ai-compute": "UPSTREAM_AI_COMPUTE_ENABLED",
  "derivatives-pricer": "UPSTREAM_DERIVATIVES_PRICER_ENABLED",
};

export function upstreamEnabled(service) {
  const key = SERVICE_ENV[service];
  if (!key) return false;
  return envFlag(key, true);
}

export function publicOrigin() {
  return process.env.GATEWAY_PUBLIC_ORIGIN || "";
}

export function allowedOrigins() {
  const extra = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const origins = new Set([
    "http://localhost",
    "http://127.0.0.1",
    "https://localhost",
    ...extra,
  ]);
  const pub = publicOrigin();
  if (pub) origins.add(pub.replace(/\/$/, ""));
  return origins;
}

let processIpHashSecret = null;

export function isProduction() {
  return process.env.NODE_ENV === "production";
}

export function ipHashSecret() {
  const fromEnv = process.env.IP_HASH_SECRET;
  if (typeof fromEnv === "string" && fromEnv.trim()) return fromEnv;
  if (isProduction()) {
    throw new Error(
      "IP_HASH_SECRET is required when NODE_ENV=production. Refusing to start.",
    );
  }
  if (!processIpHashSecret) {
    processIpHashSecret = randomBytes(32).toString("hex");
  }
  return processIpHashSecret;
}

export function requireStartupConfig() {
  ipHashSecret();
}

export function resetIpHashSecretForTests() {
  processIpHashSecret = null;
}

export function listenPort() {
  const raw = process.env.PORT || "8080";
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 8080;
}

export function draftRemoteUrl() {
  const origin = publicOrigin();
  if (origin) return `${origin.replace(/\/$/, "")}/mcp`;
  return "https://fleet-mcp-gateway-production.up.railway.app/mcp";
}
