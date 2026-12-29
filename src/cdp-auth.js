import { createPrivateKey, randomBytes, sign } from "node:crypto";
import { cdpApiKeyId, cdpApiKeySecret } from "./config.js";

function b64url(value) {
  const buf = Buffer.isBuffer(value) ? value : Buffer.from(value);
  return buf.toString("base64url");
}

function normalizeSecret(secret) {
  let s = String(secret || "").trim();
  if (s.includes("-----BEGIN") && s.includes("\\n")) {
    s = s.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n");
  }
  return s.replace(/\r\n/g, "\n");
}

function ed25519KeyFromSecret(secret) {
  const raw = Buffer.from(secret, "base64");
  const seed = raw.length === 64 ? raw.subarray(0, 32) : raw;
  if (seed.length !== 32) {
    throw new Error("CDP API key secret is not a usable Ed25519 key");
  }
  const pkcs8 = Buffer.concat([
    Buffer.from("302e020100300506032b657004220420", "hex"),
    seed,
  ]);
  return createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" });
}

function signingKey(secret) {
  const normalized = normalizeSecret(secret);
  if (normalized.includes("-----BEGIN")) {
    const key = createPrivateKey(normalized);
    const alg = key.asymmetricKeyType === "ed25519" ? "EdDSA" : "ES256";
    return { key, alg };
  }
  return { key: ed25519KeyFromSecret(normalized), alg: "EdDSA" };
}

export function createCdpJwt({ method, host, path }) {
  const kid = cdpApiKeyId();
  const secret = cdpApiKeySecret();
  if (!kid || !secret) throw new Error("CDP credentials missing");
  const { key, alg } = signingKey(secret);
  const now = Math.floor(Date.now() / 1000);
  const header = { alg, kid, nonce: randomBytes(16).toString("hex"), typ: "JWT" };
  const payload = {
    sub: kid,
    iss: "cdp",
    aud: ["cdp_service"],
    nbf: now,
    exp: now + 120,
    uri: `${method} ${host}${path}`,
  };
  const encoded = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature =
    alg === "EdDSA"
      ? sign(null, Buffer.from(encoded), key)
      : sign("sha256", Buffer.from(encoded), { key, dsaEncoding: "ieee-p1363" });
  return `${encoded}.${b64url(signature)}`;
}
