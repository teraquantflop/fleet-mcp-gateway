import { paidEnabled } from "./config.js";
import { shapeLoadHistory } from "./history.js";
import {
  encodePaymentRequired,
  gatewayPaidChallenge,
  verifyAndSettle,
} from "./settle.js";
import { TOOL_BY_NAME } from "./tools.js";
import { callUpstream, routeForTool } from "./upstream.js";
import { validateToolArguments } from "./validate.js";

export const GATEWAY_PAID_TOOL = "pjm_load_hourly_history";

export function gatewayPaidRoute() {
  return { ...routeForTool(GATEWAY_PAID_TOOL), name: GATEWAY_PAID_TOOL };
}

export function parseGatewayPaidArgs(input = {}) {
  const args = { ...input };
  if (typeof args.days === "string" && args.days !== "") args.days = Number(args.days);
  if (typeof args.maxPoints === "string" && args.maxPoints !== "") {
    args.maxPoints = Number(args.maxPoints);
  }
  if (typeof args.subregions === "string" && args.subregions !== "all") {
    args.subregions = args.subregions.split(",").map((s) => s.trim()).filter(Boolean);
  }
  return args;
}

export async function fulfillGatewayPaid({
  args,
  payment,
  fetchImpl,
  client,
}) {
  const tool = TOOL_BY_NAME.get(GATEWAY_PAID_TOOL);
  const route = gatewayPaidRoute();
  const checked = validateToolArguments(tool, args);
  if (!checked.ok) {
    return { ok: false, status: 400, error: checked.errors.join("; ") };
  }
  if (route.paid && !paidEnabled()) {
    return { ok: false, status: 503, error: "Paid tools are disabled on this gateway." };
  }
  const challenge = gatewayPaidChallenge(GATEWAY_PAID_TOOL, tool.title);
  if (!payment) {
    return { ok: false, status: 402, challenge, resultClass: "payment_required" };
  }
  const settled = await verifyAndSettle({ payment, challenge, fetchImpl });
  if (!settled.ok) {
    return {
      ok: false,
      status: 402,
      challenge: { ...challenge, error: settled.message || "Payment verification failed" },
      resultClass: "error",
      reason: settled.reason,
    };
  }
  let upstream;
  try {
    upstream = await callUpstream({
      route: { ...route, paid: false },
      args,
      paymentHeader: null,
      client,
      fetchImpl,
      cache: true,
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `Upstream error: ${err.message}`,
      resultClass: "error",
    };
  }
  if (upstream.status !== 200) {
    return {
      ok: false,
      status: 502,
      error: `Upstream returned HTTP ${upstream.status}`,
      body: upstream.json,
      resultClass: "error",
      upstream,
    };
  }
  return {
    ok: true,
    status: 200,
    body: shapeLoadHistory(upstream.json, args),
    settlement: settled.settlement,
    payer: settled.payer,
    upstream,
    priceUsd: route.priceUsd,
  };
}

export function paymentRequiredHeader(challenge) {
  return encodePaymentRequired(challenge);
}
