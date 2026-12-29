import {
  GATEWAY_NAME,
  GATEWAY_TITLE,
  GATEWAY_VERSION,
} from "./config.js";
import { sampleCall } from "./docs.js";
import { TOOLS } from "./tools.js";
import { allowlist } from "./upstream.js";

export const PUBLIC_ORIGIN = "https://fleet-mcp-gateway-production.up.railway.app";
export const MCP_URL = `${PUBLIC_ORIGIN}/mcp`;

const PRICE = Object.fromEntries(
  allowlist.tools.map((t) => [t.name, t.paid ? `$${t.priceUsd}` : "free"]),
);

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function exampleOutput(tool) {
  const props = tool.outputSchema?.properties || {};
  const keys = Object.keys(props);
  if (!keys.length) return { note: tool.outputSchema?.description || "JSON object" };
  return Object.fromEntries(keys.map((key) => [key, props[key].description || key]));
}

export function docsHtml() {
  const title =
    "Fleet MCP Gateway: electricity load, PJM hourly load history, GPU rental price history";
  const description =
    "Public docs for electricity load, PJM hourly load history, power grid demand, weather-driven load, GPU rental price history, and datacenter power. Free starter tools and pay-per-call x402 tools.";
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebAPI",
    name: GATEWAY_TITLE,
    description,
    url: `${PUBLIC_ORIGIN}/docs`,
    documentation: `${PUBLIC_ORIGIN}/docs`,
    provider: { "@type": "Organization", name: GATEWAY_NAME },
    termsOfService: `${PUBLIC_ORIGIN}/docs`,
    applicationCategory: "BusinessApplication",
    softwareVersion: GATEWAY_VERSION,
  };

  const sections = TOOLS.map((tool) => {
    const price = PRICE[tool.name] || "free";
    const input = sampleCall(tool.name);
    const output = exampleOutput(tool);
    return `<section>
  <h2 id="${escapeHtml(tool.name)}">${escapeHtml(tool.name)}</h2>
  <p>${escapeHtml(tool.title)}</p>
  <p>${escapeHtml(tool.description)}</p>
  <p>Price: ${escapeHtml(price)}</p>
  <h3>Example input</h3>
  <pre>${escapeHtml(JSON.stringify(input, null, 2))}</pre>
  <h3>Example output</h3>
  <pre>${escapeHtml(JSON.stringify(output, null, 2))}</pre>
  <h3>Connect</h3>
  <pre>POST ${escapeHtml(MCP_URL)}
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"${escapeHtml(tool.name)}","arguments":${escapeHtml(JSON.stringify(input))}}}</pre>
</section>`;
  }).join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${PUBLIC_ORIGIN}/docs">
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body>
  <h1>${escapeHtml(GATEWAY_TITLE)}</h1>
  <p>${escapeHtml(description)}</p>
  <p>MCP endpoint: <a href="${MCP_URL}">${MCP_URL}</a></p>
  <p>Install notes: <a href="/install">/install</a>. Agent skill: <a href="/SKILL.md">/SKILL.md</a>.</p>
  <p>Tools are generated from the same metadata as MCP tools/list.</p>
  ${sections}
</body>
</html>
`;
}

export function robotsTxt() {
  return `User-agent: *\nAllow: /\nSitemap: ${PUBLIC_ORIGIN}/sitemap.xml\n`;
}

export function sitemapXml() {
  const paths = [
    "/",
    "/docs",
    "/install",
    "/.well-known/mcp/server-card.json",
    "/.well-known/x402",
    "/.well-known/x402.json",
    "/.well-known/x402-resources",
  ];
  const urls = paths
    .map((path) => `  <url><loc>${PUBLIC_ORIGIN}${path === "/" ? "/" : path}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
