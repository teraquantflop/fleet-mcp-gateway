#!/usr/bin/env node
/**
 * Demo agent for fleet-mcp-gateway.
 * Default is dry: free tools plus an unpaid paid-tool challenge. No payment.
 * Pay only with --pay, a funded-wallet env var, and a hard spend cap.
 *
 *   node examples/demo-agent.mjs
 *   DEMO_MAX_SPEND_USD=0.02 DEMO_WALLET_PRIVATE_KEY=... node examples/demo-agent.mjs --pay
 *
 * Recording a GIF of the free path is out of scope for this batch.
 */

const ENDPOINT =
  process.env.GATEWAY_MCP_URL ||
  "https://fleet-mcp-gateway-production.up.railway.app/mcp";
const PAY = process.argv.includes("--pay");
const MAX_SPEND = Number(process.env.DEMO_MAX_SPEND_USD || "0.02");
const WALLET =
  process.env.DEMO_WALLET_PRIVATE_KEY ||
  process.env.X402_WALLET_PRIVATE_KEY ||
  "";

async function rpc(method, params = {}) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": "fleet-mcp-demo-agent/0.1",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: method, method, params }),
  });
  return res.json();
}

function spendOf(challenge) {
  const price = challenge?.accepts?.[0]?.price;
  return price ? Number(price) : 0.02;
}

const listed = await rpc("tools/list");
console.log(
  "tools",
  (listed.result?.tools || []).map((tool) => tool.name).join(", "),
);

const catalog = await rpc("tools/call", { name: "fleet_catalog", arguments: {} });
console.log("catalog tools", catalog.result?.structuredContent?.tools?.length);

const regime = await rpc("tools/call", { name: "pjm_load_regime", arguments: {} });
console.log("pjm_load_regime z", regime.result?.structuredContent?.z);

const unpaid = await rpc("tools/call", {
  name: "gpu_rental_spot",
  arguments: { gpu: "H100-SXM" },
});
const terms = unpaid.result?.structuredContent;
console.log("unpaid gpu_rental_spot isError", unpaid.result?.isError);
console.log("x402 accepts", JSON.stringify(terms?.accepts || [], null, 2));

if (!PAY) {
  console.log("dry run: no payment sent. Re-run with --pay to spend.");
  process.exit(0);
}

if (!WALLET) {
  console.error(" --pay requires DEMO_WALLET_PRIVATE_KEY or X402_WALLET_PRIVATE_KEY");
  process.exit(1);
}

const spend = spendOf(terms);
if (!(MAX_SPEND > 0) || spend > MAX_SPEND) {
  console.error(`spend cap ${MAX_SPEND} is below the tool price ${spend}`);
  process.exit(1);
}

console.error(
  "Paid demo settlement is operator-run only. This script refuses to sign in this environment.",
);
process.exit(1);
