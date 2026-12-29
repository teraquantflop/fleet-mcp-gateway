#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const BANNED = [
  { name: "LMP", re: /\bLMP\b/i },
  { name: "congestion price", re: /congestion price/i },
  { name: "basis", re: /\bbasis\b/i },
  { name: "nodal", re: /\bnodal\b/i },
  { name: "locational marginal", re: /locational marginal/i },
];

const SKIP_DIRS = new Set([".git", "node_modules"]);
const SCAN_EXT = new Set([".js", ".json", ".txt", ".md", ".yml", ".yaml"]);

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
  if (rel.startsWith("scripts/banned-words.js")) continue;
  const ext = rel.slice(rel.lastIndexOf("."));
  if (!SCAN_EXT.has(ext) && !rel.endsWith("llms.txt")) continue;
  const text = readFileSync(file, "utf8");
  for (const ban of BANNED) {
    if (ban.re.test(text)) findings.push(`${rel}: ${ban.name}`);
  }
}

if (findings.length) {
  console.error("Banned-word guard failed:");
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log("Banned-word guard passed.");
