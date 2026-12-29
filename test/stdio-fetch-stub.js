const originalFetch = globalThis.fetch;

function jsonResponse(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function challengeHeader(url) {
  const challenge = {
    x402Version: 2,
    error: "Payment required",
    resource: { url: String(url), mimeType: "application/json" },
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: "20000",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: "0xd5423e00172cc3f2eb8754d93ffef08c4cab453f",
        maxTimeoutSeconds: 300,
      },
    ],
  };
  return Buffer.from(JSON.stringify(challenge), "utf8").toString("base64");
}

globalThis.fetch = async (url, init = {}) => {
  const href = String(url);
  if (href.includes("pjm-nowcast-production.up.railway.app") && href.includes("/v1/load/summary")) {
    return jsonResponse(200, {
      demandMw: 100000,
      forecastMw: 99000,
      z: -1.1,
      dataLagMinutes: 180,
    });
  }
  if (href.includes("/v1/load/surprise")) {
    if (init.headers?.["PAYMENT-SIGNATURE"]) {
      throw new Error("stdio stub refuses to settle payment");
    }
    return jsonResponse(
      402,
      { error: "payment required" },
      { "PAYMENT-REQUIRED": challengeHeader(href) },
    );
  }
  if (
    href.includes("/v1/demo/") ||
    href.includes("/examples/history") ||
    href.includes("/health") ||
    href.includes("/v1/weather/now") ||
    href.includes("/v1/load/summary")
  ) {
    return jsonResponse(200, { ok: true, asOf: "2026-12-29T18:00:00Z", as_of_et: "2026-12-29T17:00:00" });
  }
  if (originalFetch) return originalFetch(url, init);
  throw new Error(`unexpected fetch ${href}`);
};
