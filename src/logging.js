import { createHmac, randomUUID } from "node:crypto";
import { GATEWAY_VERSION, ipHashSecret, loggingEnabled } from "./config.js";

const HOST_NAMES = [
  "claude",
  "chatgpt",
  "openai",
  "cursor",
  "vscode",
  "goose",
  "mcp inspector",
  "mcp-inspector",
  "inspector",
  "grok",
  "xai",
  "windsurf",
  "zed",
  "cline",
  "gemini",
];
const SDK_NAMES = ["mcp", "mcp-client", "node", "python-httpx", "python", "httpx"];
const CRAWLER_TERMS = [
  "bot",
  "crawler",
  "spider",
  "scan",
  "curl",
  "wget",
  "python-requests",
  "go-http-client",
  "scrapy",
  "registry",
  "mcp.so",
  "pulsemcp",
  "smithery",
];
const OWN_TERMS = [
  "fleet-mcp-audit",
  "esc-collector",
  "x402-test-client",
  "ua-deploy-verify",
  "fleet-mcp-gateway",
];

export function newRequestId() {
  return randomUUID();
}

export function uaFamily(ua) {
  const s = String(ua || "").toLowerCase();
  if (!s) return "unknown";
  if (s.startsWith("fleet-mcp-audit")) return "fleet-mcp-audit";
  if (s.startsWith("fleet-mcp-gateway")) return "fleet-mcp-gateway";
  if (s.includes("mozilla")) return "browser";
  const token = s.split(/[ /]/)[0];
  return token || "unknown";
}

const GLAMA_TERMS = [
  "glama",
  "glama.ai",
  "try in browser",
  "try-in-browser",
];

export function classifyClient({ clientName, userAgent, origin }) {
  const name = String(clientName || "").toLowerCase();
  const ua = String(userAgent || "").toLowerCase();
  const originText = String(origin || "").toLowerCase();
  const blob = `${name} ${ua} ${originText}`;
  if (OWN_TERMS.some((t) => blob.includes(t))) return "own";
  if (GLAMA_TERMS.some((t) => blob.includes(t))) return "glama";
  if (HOST_NAMES.some((t) => name.includes(t) || ua.includes(t))) return "host";
  if (CRAWLER_TERMS.some((t) => blob.includes(t))) return "crawler";
  if (SDK_NAMES.some((t) => name === t || name.startsWith(`${t}/`))) return "sdk";
  if (!name && !ua) return "sdk";
  return "sdk";
}

function dayStamp(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function hashIp(ip, now = new Date()) {
  const key = `${ipHashSecret()}:${dayStamp(now)}`;
  return createHmac("sha256", key).update(String(ip || "")).digest("hex").slice(0, 32);
}

export function fingerprintOf({ ipHash, userAgent, clientName, clientVersion }) {
  return createHmac("sha256", ipHashSecret())
    .update([ipHash, userAgent || "", clientName || "", clientVersion || ""].join("|"))
    .digest("hex")
    .slice(0, 32);
}

export function hashArgs(args) {
  const text = args === undefined ? "" : JSON.stringify(args);
  return {
    argsHash: createHmac("sha256", "args").update(text).digest("hex").slice(0, 16),
    argsLength: text.length,
  };
}

const REDACT_KEYS = [
  "x402/payment",
  "payment",
  "authorization",
  "PAYMENT-SIGNATURE",
  "PAYMENT-REQUIRED",
  "PAYMENT-RESPONSE",
  "paymentHeader",
  "wallet",
  "privateKey",
  "secret",
];

let logStream = process.stdout;

export function setLogStream(stream) {
  logStream = stream || process.stdout;
}

export function logRequest(fields) {
  if (!loggingEnabled()) return;
  try {
    const line = {
      ts: new Date().toISOString(),
      gatewayVersion: GATEWAY_VERSION,
      ...fields,
    };
    for (const key of REDACT_KEYS) {
      if (key in line) delete line[key];
    }
    logStream.write(`${JSON.stringify(line)}\n`);
  } catch {
    // Logging must never fail a request.
  }
}

export function clientIp(req) {
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.trim()) return xf.split(",")[0].trim();
  return req.socket?.remoteAddress || "";
}
