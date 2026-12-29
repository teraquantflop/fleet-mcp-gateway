import {
  GATEWAY_NAME,
  GATEWAY_PAID_HTTP_PATH,
  GATEWAY_VERSION,
} from "./config.js";
import { TOOL_BY_NAME } from "./tools.js";
import {
  gatewayPaidResourceUrl,
  gatewayPublicOrigin,
  loadX402Config,
} from "./settle.js";

export function x402Discovery() {
  const cfg = loadX402Config();
  const tool = TOOL_BY_NAME.get("pjm_load_hourly_history");
  const origin = gatewayPublicOrigin();
  const resourceUrl = gatewayPaidResourceUrl();
  return {
    x402Version: 2,
    name: GATEWAY_NAME,
    serviceName: GATEWAY_NAME,
    version: GATEWAY_VERSION,
    description:
      "Gateway-native paid PJM hourly load history. Pass-through paid tools stay on their upstream x402 resources.",
    url: origin,
    scheme: "exact",
    asset: "USDC",
    networks: ["solana", "base"],
    facilitator: cfg.facilitatorUrl,
    resources: [
      {
        url: resourceUrl,
        path: GATEWAY_PAID_HTTP_PATH,
        method: "GET",
        price: `$${cfg.priceUsd}`,
        atomicAmount: cfg.amountAtomic,
        mimeType: "application/json",
        serviceName: GATEWAY_NAME,
        mcpTool: tool.name,
        tags: ["pjm", "load", "history", "eia-930"],
        description: tool.description,
        scheme: "exact",
        asset: "USDC",
        networks: ["solana", "base"],
      },
    ],
    free: [
      `${origin}/health`,
      `${origin}/llms.txt`,
      `${origin}/.well-known/x402`,
      `${origin}/.well-known/x402.json`,
      `${origin}/.well-known/x402-resources`,
      `${origin}/mcp`,
    ],
  };
}

export function x402Resources() {
  const discovery = x402Discovery();
  return {
    x402Version: 2,
    url: discovery.url,
    facilitator: discovery.facilitator,
    resources: discovery.resources,
  };
}
