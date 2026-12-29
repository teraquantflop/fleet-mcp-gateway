import {
  GATEWAY_NAME,
  GATEWAY_TITLE,
  GATEWAY_VERSION,
  draftRemoteUrl,
} from "./config.js";
import { catalogExtras } from "./catalog.js";
import { TOOLS, listTools } from "./tools.js";
import { allowlist } from "./upstream.js";

const PRICE = Object.fromEntries(
  allowlist.tools.map((t) => [t.name, t.paid ? t.priceUsd : "free"]),
);

export async function fleetCatalog({ fetchImpl } = {}) {
  const extras = await catalogExtras({ fetchImpl });
  return {
    gateway: {
      name: GATEWAY_NAME,
      version: GATEWAY_VERSION,
      transport: "streamable-http",
      endpoint: "/mcp",
      payment:
        'Paid tools return HTTP 200 with isError true and live x402 terms. Retry with _meta["x402/payment"].',
    },
    tools: TOOLS.map((tool) => {
      const route = allowlist.tools.find((t) => t.name === tool.name);
      return {
        name: tool.name,
        title: tool.title,
        priceUsd: PRICE[tool.name],
        sampleCall: sampleCall(tool.name),
        upstream: route?.native
          ? "gateway-native"
          : `${route.method} ${allowlist.services[route.service].origin}${route.path}`,
      };
    }),
    zones: extras.zones,
    gpus: extras.gpus,
    samples: extras.samples,
    freshness: extras.freshness,
    links: Object.values(allowlist.services).map((s) => s.origin),
  };
}

export function sampleCall(name) {
  switch (name) {
    case "pjm_weather_hourly":
      return {
        zone: "RTO",
        start: "2026-12-28T00:00:00",
        end: "2026-12-28T06:00:00",
      };
    case "gpu_rental_spot":
      return { gpu: "H100-SXM", pricing: "on_demand" };
    case "gpu_price_history":
      return { gpu: "H100-SXM", tenor: "spot" };
    case "pjm_load_hourly_history":
      return { group: "total", days: 7, interval: "day" };
    case "option_price":
      return {
        spot: 100,
        strike: 100,
        timeToExpiry: 0.25,
        rate: 0.04,
        volatility: 0.2,
        optionType: "call",
      };
    case "option_implied_vol":
      return {
        underlying: 100,
        strike: 100,
        timeToExpiry: 1,
        rate: 0.05,
        optionType: "call",
        premium: 10.45,
      };
    default:
      return {};
  }
}

export function serverCard() {
  return {
    name: GATEWAY_NAME,
    title: GATEWAY_TITLE,
    version: GATEWAY_VERSION,
    description:
      "Stateless MCP front door for PJM load, weather, GPU rental marks, and option tools.",
    remotes: [{ type: "streamable-http", url: draftRemoteUrl() }],
    tools: listTools(),
  };
}

export function serverJson() {
  const description =
    "Free PJM load and weather starters plus paid x402 tools for zones, GPU marks and option Greeks.";
  if (description.length > 100) {
    throw new Error("server.json description exceeds 100 characters");
  }
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
    name: "io.github.teraquantflop/fleet-mcp-gateway",
    title: GATEWAY_TITLE,
    description,
    version: GATEWAY_VERSION,
    remotes: [{ type: "streamable-http", url: draftRemoteUrl() }],
  };
}

export function llmsTxt() {
  const lines = [
    `# ${GATEWAY_TITLE}`,
    "",
    "Stateless keyless MCP gateway. POST /mcp. Free starter tools answer simple questions and point to deeper paid tools.",
    "",
    "## Tools",
    "",
  ];
  for (const tool of TOOLS) {
    const price = PRICE[tool.name] === "free" ? "free" : `$${PRICE[tool.name]}`;
    lines.push(`- ${tool.name} (${price}): ${tool.title}`);
  }
  lines.push("", "## Zones and GPU names", "");
  lines.push("PJM zones: BGE, PEPCO, DOM, PSEG, JCPL, RTO.");
  lines.push(
    "GPU names: H100-SXM, H100-PCIe, H200, A100-80GB, A100-40GB, B200, B300, L40S, A10, RTX-4090.",
  );
  lines.push(
    "EIA-930 subregions for pjm_load_hourly_history: AE, BC, DPL, DOM, JC, PE, PEP, PS, RECO, AEP, AP, ATSI, CE, DAY, DEOK, DUQ, EKPC, PN.",
  );
  lines.push(
    "pjm_weather_load_sensitivity returns the load slope versus temperature and the latest residual. pjm_load_weather_fit returns expected PJM load in MW with a 90% band.",
  );
  lines.push("", "## Payment", "");
  lines.push(
    'Unpaid paid-tool calls return HTTP 200 with isError true and live x402 terms. Retry with _meta["x402/payment"].',
  );
  lines.push("", "## Links", "");
  for (const service of Object.values(allowlist.services)) {
    lines.push(`- ${service.origin}`);
  }
  lines.push("");
  return lines.join("\n");
}
