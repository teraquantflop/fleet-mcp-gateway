#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SKIP_DIRS = new Set([".git", "node_modules"]);
const PATTERNS = [
  { name: "private key", re: /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/ },
  { name: "aws key", re: /AKIA[0-9A-Z]{16}/ },
  { name: "github token", re: /gh[pousr]_[A-Za-z0-9_]{20,}/ },
  { name: "slack token", re: /xox[baprs]-/ },
  { name: "generic api key assignment", re: /(?:api[_-]?key|secret|token)\s*[:=]\s*['\"][A-Za-z0-9_\-]{16,}/i },
];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const path = join(dir, entry);
    const st = statSync(path);
    if (st.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const findings = [];
for (const file of walk(ROOT)) {
  const rel = relative(ROOT, file);
  if (rel === "scripts/secret-scan.js") continue;
  if (rel.endsWith(".png")) continue;
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  if (rel === ".env" || rel.startsWith(".env.")) findings.push(`${rel}: env file`);
  for (const p of PATTERNS) {
    if (p.re.test(text)) findings.push(`${rel}: ${p.name}`);
  }
}

if (findings.length) {
  console.error("Secret scan failed:");
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log("Secret scan passed.");
