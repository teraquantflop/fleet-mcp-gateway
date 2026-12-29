export function decodePaymentRequired(headerValue) {
  if (!headerValue || typeof headerValue !== "string") {
    throw new Error("missing PAYMENT-REQUIRED header");
  }
  const json = Buffer.from(headerValue.trim(), "base64").toString("utf8");
  const parsed = JSON.parse(json);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("PAYMENT-REQUIRED did not decode to an object");
  }
  return parsed;
}

export function encodePaymentPayload(payment) {
  if (payment === undefined || payment === null) return null;
  if (typeof payment === "string") return payment;
  return Buffer.from(JSON.stringify(payment), "utf8").toString("base64");
}

export function paymentRequiredResult(challenge, toolName, priceUsd, modern) {
  const text = JSON.stringify(challenge);
  const result = {
    isError: true,
    structuredContent: challenge,
    content: [{ type: "text", text }],
    _meta: {
      gateway: {
        tool: toolName,
        priceUsd,
        retry: 'Call again with _meta["x402/payment"]',
      },
    },
  };
  if (modern) result.resultType = "complete";
  return result;
}

export function decodeSettlement(headerValue) {
  if (!headerValue) return null;
  try {
    const raw = headerValue.trim();
    if (raw.startsWith("{")) return JSON.parse(raw);
    return JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
  } catch {
    return { raw: true };
  }
}

export function payerFromSettlement(settlement) {
  if (!settlement || typeof settlement !== "object") return undefined;
  return settlement.payer || settlement.payerAddress || settlement.from || undefined;
}
