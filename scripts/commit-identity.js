#!/usr/bin/env node
import { execSync } from "node:child_process";

const ALLOWED_NAMES = new Set(["teraquantflop", "GitHub"]);
const ALLOWED_EMAIL = [
  /@users\.noreply\.github\.com$/i,
  /^noreply@github\.com$/i,
];

const log = execSync("git log --format='%an|%ae|%cn|%ce'", { encoding: "utf8" })
  .trim()
  .split("\n")
  .filter(Boolean);

const bad = [];
for (const line of log) {
  const [an, ae, cn, ce] = line.split("|");
  const nameOk = ALLOWED_NAMES.has(an) && ALLOWED_NAMES.has(cn);
  const emailOk =
    ALLOWED_EMAIL.some((re) => re.test(ae)) && ALLOWED_EMAIL.some((re) => re.test(ce));
  if (!nameOk || !emailOk) bad.push(line);
}

if (bad.length) {
  console.error("Commit identity check failed:");
  for (const line of bad) console.error(`  ${line}`);
  process.exit(1);
}
console.log("Commit identity check passed.");
