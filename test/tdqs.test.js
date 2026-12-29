import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { listTools } from "../src/tools.js";
import { serverCard } from "../src/docs.js";

const allowlist = JSON.parse(readFileSync(new URL("../src/allowlist.json", import.meta.url)));
const PRICE = Object.fromEntries(
  allowlist.tools.map((t) => [t.name, t.paid ? t.priceUsd : "free"]),
);
const SIBLINGS = listTools().map((t) => t.name);

function inputProperties(tool) {
  return Object.entries(tool.inputSchema?.properties || {});
}

test("every tool has a title, annotations, and descriptions on every input property", () => {
  const tools = listTools();
  assert.equal(tools.length, 11);
  for (const tool of tools) {
    assert.ok(tool.title, `${tool.name} is missing a title`);
    assert.equal(typeof tool.annotations?.readOnlyHint, "boolean", tool.name);
    assert.equal(typeof tool.annotations?.destructiveHint, "boolean", tool.name);
    assert.equal(typeof tool.annotations?.idempotentHint, "boolean", tool.name);
    assert.equal(typeof tool.annotations?.openWorldHint, "boolean", tool.name);
    assert.equal(tool.annotations.readOnlyHint, true, tool.name);
    assert.equal(tool.annotations.destructiveHint, false, tool.name);
    assert.equal(tool.annotations.idempotentHint, true, tool.name);
    assert.equal(tool.annotations.openWorldHint, true, tool.name);
    for (const [name, spec] of inputProperties(tool)) {
      assert.equal(typeof spec.description, "string", `${tool.name}.${name}`);
      assert.ok(spec.description.trim().length > 0, `${tool.name}.${name} description is empty`);
    }
  }
});

test("every description has an example and a sibling or when-not clause", () => {
  for (const tool of listTools()) {
    assert.match(tool.description, /Example:/, tool.name);
    const namesSibling = SIBLINGS.some(
      (name) => name !== tool.name && tool.description.includes(name),
    );
    const whenNot = /\bnot for\b|\bnot when\b|\bnot a\b/i.test(tool.description);
    assert.ok(namesSibling || whenNot, `${tool.name} needs a sibling name or when-not clause`);
  }
});

test("paid tools disclose unchanged x402 prices; free tools omit price text", () => {
  for (const tool of listTools()) {
    const price = PRICE[tool.name];
    if (price === "free") {
      assert.equal(tool.description.includes("$"), false, tool.name);
      assert.equal(/USDC/i.test(tool.description), false, tool.name);
      assert.equal(/\$\d/.test(tool.description), false, tool.name);
      assert.match(tool.description, /\bFree\b/, tool.name);
    } else {
      assert.match(tool.description, new RegExp(`Costs \\$${price} USDC`));
      assert.match(tool.description, /_meta\["x402\/payment"\]/);
    }
  }
});

test("every outputSchema description is a field summary", () => {
  for (const tool of listTools()) {
    assert.equal(typeof tool.outputSchema?.description, "string", tool.name);
    assert.ok(tool.outputSchema.description.trim().length > 0, tool.name);
    assert.equal(
      tool.outputSchema.description.startsWith("Copied from"),
      false,
      tool.name,
    );
  }
});

test("committed server-card.json tools equal listTools()", () => {
  const committed = JSON.parse(
    readFileSync(new URL("../server-card.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(committed.tools, listTools());
  assert.deepEqual(serverCard().tools, listTools());
});

test("sensitivity and weather fit name each other; outlook card names surprise", () => {
  const byName = Object.fromEntries(listTools().map((t) => [t.name, t]));
  assert.match(byName.pjm_weather_load_sensitivity.description, /pjm_load_weather_fit/);
  assert.match(byName.pjm_load_weather_fit.description, /pjm_weather_load_sensitivity/);
  assert.match(byName.pjm_load_outlook_card.description, /pjm_load_surprise/);
});
