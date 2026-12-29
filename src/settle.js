import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CDP_FACILITATOR_URL,
  GATEWAY_PAID_HTTP_PATH,
  cdpConfigured,
  draftRemoteUrl,
  gatewaySettleEnabled,
  publicOrigin,
} from "./config.js";
import { createCdpJwt } from "./cdp-auth.js";

const here = dirname(fileURLToPath(import.meta.url));
const X402 = JSON.parse(readFileSync(join(here, "x402-config.json"), "utf8"));

const spent = new Map();
const SPENT_TTL_MS = 24 * 60 * 60 * 1000;

export function resetSettleState() {
  spent.clear();
}

export function loadX402Config() {
  return X402;
}

export function gatewayPublicOrigin() {
  const origin = publicOrigin();
  if (origin) return origin.replace(/\/$/, "");
  return draftRemoteUrl().replace(/\/mcp$/, "");
}

export function gatewayPaidResourceUrl() {
  return `${gatewayPublicOrigin()}${GATEWAY_PAID_HTTP_PATH}`;
}

export function encodePaymentRequired(challenge) {
  return Buffer.from(JSON.stringify(challenge), "utf8").toString("base64");
}

export function gatewayPaidChallenge(toolName, description) {
  const resourceUrl = gatewayPaidResourceUrl();
  const accepts = Object.keys(X402.payTo).map((network) => ({
    scheme: "exact",
    network,
    asset: X402.assets[network],
    amount: X402.amountAtomic,
    payTo: X402.payTo[network],
    maxTimeoutSeconds: X402.maxTimeoutSeconds,
    extra: X402.extra[network],
    price: X402.priceUsd,
    maxAmountRequired: X402.amountAtomic,
  }));
  return {
    x402Version: 2,
    error: "Payment required",
    resource: {
      url: resourceUrl,
      mimeType: "application/json",
      serviceName: "fleet-mcp-gateway",
      description: description || toolName,
    },
    accepts,
  };
}

function pruneSpent(now = Date.now()) {
  for (const [key, expires] of spent) {
    if (now > expires) spent.delete(key);
  }
}

export function paymentFingerprint(payment) {
  const encoded =
    typeof payment === "string" ? payment : JSON.stringify(payment ?? null);
  return createHash("sha256").update(encoded).digest("hex");
}

export function isReplay(payment) {
  pruneSpent();
  return spent.has(paymentFingerprint(payment));
}

export function markSpent(payment) {
  pruneSpent();
  spent.set(paymentFingerprint(payment), Date.now() + SPENT_TTL_MS);
}

function decodePayment(payment) {
  if (payment === undefined || payment === null) return null;
  if (typeof payment === "object") return payment;
  if (typeof payment !== "string") return null;
  const raw = payment.trim();
  try {
    if (raw.startsWith("{")) return JSON.parse(raw);
    return JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

function networkOf(payload) {
  return (
    payload?.network ||
    payload?.accepted?.network ||
    payload?.payload?.network ||
    payload?.accepted?.networkId ||
    null
  );
}

export function requirementsForPayment(challenge, payment) {
  const payload = decodePayment(payment);
  if (!payload) return { ok: false, reason: "unreadable payment payload" };
  const network = networkOf(payload);
  const accepts = challenge?.accepts || [];
  const match = network
    ? accepts.find((row) => row.network === network)
    : accepts[0];
  if (!match) return { ok: false, reason: "payment network is not accepted" };
  return { ok: true, payload, requirements: match };
}

function facilitatorForNetwork(network) {
  if (network === "eip155:8453" && cdpConfigured()) {
    return {
      name: "cdp",
      base: CDP_FACILITATOR_URL,
      auth: true,
    };
  }
  return {
    name: "payai",
    base: X402.facilitatorUrl,
    auth: false,
  };
}

async function postFacilitator(path, body, fetchImpl, facilitator) {
  const base = (facilitator?.base || X402.facilitatorUrl).replace(/\/$/, "");
  const url = `${base}${path}`;
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  if (facilitator?.auth) {
    const parsed = new URL(url);
    headers.Authorization = `Bearer ${createCdpJwt({
      method: "POST",
      host: parsed.host,
      path: parsed.pathname,
    })}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: response.status, json };
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyAndSettle({ payment, challenge, fetchImpl } = {}) {
  const doFetch = fetchImpl || fetch;
  if (!gatewaySettleEnabled()) {
    return {
      ok: false,
      reason: "settlement_disabled",
      message:
        "Gateway settlement is disabled. The tool returns a payment challenge and never serves paid data unpaid.",
    };
  }
  if (isReplay(payment)) {
    return { ok: false, reason: "replay", message: "Payment payload was already used." };
  }
  const matched = requirementsForPayment(challenge, payment);
  if (!matched.ok) {
    return { ok: false, reason: "invalid", message: matched.reason };
  }
  const body = {
    x402Version: 2,
    paymentPayload: matched.payload,
    paymentRequirements: matched.requirements,
  };
  const primary = facilitatorForNetwork(matched.requirements.network);
  const fallback =
    primary.name === "cdp"
      ? { name: "payai", base: X402.facilitatorUrl, auth: false }
      : null;

  async function verifyWith(facilitator) {
    return postFacilitator("/verify", body, doFetch, facilitator);
  }
  async function settleWith(facilitator) {
    return postFacilitator("/settle", body, doFetch, facilitator);
  }

  let used = primary;
  let verified;
  try {
    verified = await verifyWith(used);
    if (fallback && (verified.status === 401 || verified.status === 403 || verified.json?.isValid !== true)) {
      used = fallback;
      verified = await verifyWith(used);
    }
  } catch (err) {
    if (!fallback) {
      return {
        ok: false,
        reason: "facilitator",
        message: `Facilitator verify failed: ${err.message}`,
      };
    }
    used = fallback;
    try {
      verified = await verifyWith(used);
    } catch (fallbackErr) {
      return {
        ok: false,
        reason: "facilitator",
        message: `Facilitator verify failed: ${fallbackErr.message}`,
      };
    }
  }
  if (!verified.json || verified.json.isValid !== true) {
    return {
      ok: false,
      reason: "invalid",
      message:
        verified.json?.invalidMessage ||
        verified.json?.invalidReason ||
        "Payment verification failed",
      facilitator: verified.json,
    };
  }
  let settled;
  try {
    settled = await settleWith(used);
    if (fallback && used.name === "cdp" && settled.json?.success !== true) {
      used = fallback;
      settled = await settleWith(used);
    }
  } catch (err) {
    if (!(fallback && used.name === "cdp")) {
      return {
        ok: false,
        reason: "facilitator",
        message: `Facilitator settle failed: ${err.message}`,
      };
    }
    used = fallback;
    try {
      settled = await settleWith(used);
    } catch (fallbackErr) {
      return {
        ok: false,
        reason: "facilitator",
        message: `Facilitator settle failed: ${fallbackErr.message}`,
      };
    }
  }
  if (!settled.json || settled.json.success !== true) {
    return {
      ok: false,
      reason: "invalid",
      message:
        settled.json?.errorMessage ||
        settled.json?.errorReason ||
        "Payment settlement failed",
      facilitator: settled.json,
    };
  }
  markSpent(payment);
  return {
    ok: true,
    settlement: settled.json,
    payer: settled.json.payer,
  };
}
