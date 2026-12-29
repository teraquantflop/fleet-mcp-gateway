#!/usr/bin/env node
import { readFileSync } from "node:fs";

const allowlist = JSON.parse(
  readFileSync(new URL("../src/allowlist.json", import.meta.url), "utf8"),
);
const UA = "fleet-mcp-audit/1.0";

function fail(msg) {
  console.error(msg);
  process.exitCode = 1;
}

for (const tool of allowlist.tools) {
  if (tool.native) continue;
  if (!tool.path || tool.path.toLowerCase().includes("desk")) {
    fail(`Allowlist path contains desk or is missing: ${tool.name} ${tool.path}`);
  }
}

const discoveries = {};
for (const [name, service] of Object.entries(allowlist.services)) {
  const res = await fetch(service.discovery, { headers: { "User-Agent": UA } });
  if (!res.ok) {
    fail(`Discovery fetch failed for ${name}: HTTP ${res.status}`);
    continue;
  }
  discoveries[name] = await res.json();
}

function publicPaths(discovery) {
  const paths = new Set();
  for (const resource of discovery.resources || []) {
    const url = resource.url || resource.path;
    if (!url) continue;
    try {
      paths.add(new URL(url, "https://example.invalid").pathname);
    } catch {
      if (String(url).startsWith("/")) paths.add(url);
    }
  }
  for (const free of discovery.free || []) {
    try {
      paths.add(new URL(free).pathname);
    } catch {
      if (String(free).startsWith("/")) paths.add(free);
    }
  }
  return paths;
}

for (const tool of allowlist.tools) {
  if (tool.native) continue;
  const discovery = discoveries[tool.service];
  if (!discovery) {
    fail(`No discovery document for ${tool.service}`);
    continue;
  }
  const paths = publicPaths(discovery);
  if (![...paths].some((p) => p === tool.path)) {
    fail(`Table path not in live public discovery: ${tool.name} ${tool.path}`);
  }
  if ([...paths].some((p) => String(p).toLowerCase().includes("desk"))) {
    fail(`Discovery unexpectedly lists a desk path on ${tool.service}`);
  }
}

if (process.exitCode) process.exit(process.exitCode);
console.log("Allowlist live discovery check passed.");
