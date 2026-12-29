import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { listTools } from "../src/tools.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const stubPath = join(root, "test", "stdio-fetch-stub.js");

function startStdio({ stub = false } = {}) {
  const args = ["--max-http-header-size=65536"];
  if (stub) args.push("--import", pathToFileURL(stubPath).href);
  args.push("src/stdio.js");
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "test",
      LOG_REQUESTS: "1",
      IP_HASH_SECRET: "stdio-test",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  return {
    child,
    write(message) {
      const line = typeof message === "string" ? message : JSON.stringify(message);
      child.stdin.write(`${line}\n`);
    },
    async finish({ timeoutMs = 8000 } = {}) {
      child.stdin.end();
      const exitCode = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          reject(new Error(`stdio process timed out\nstdout:\n${stdout}\nstderr:\n${stderr}`));
        }, timeoutMs);
        child.on("close", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });
      return { stdout, stderr, exitCode };
    },
  };
}

function parseStdoutLines(stdout) {
  const lines = stdout.split("\n").filter((line) => line.length > 0);
  return lines.map((line) => {
    const parsed = JSON.parse(line);
    assert.equal(typeof parsed, "object");
    assert.notEqual(parsed, null);
    return parsed;
  });
}

test("stdio initialize, tools/list, free call, paid terms, unknown method, notification", async () => {
  const proc = startStdio({ stub: true });
  proc.write({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "stdio-test", version: "1.0.0" },
    },
  });
  proc.write({ jsonrpc: "2.0", method: "notifications/initialized" });
  proc.write({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  proc.write({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "fleet_catalog", arguments: {} },
  });
  proc.write({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "pjm_load_regime", arguments: {} },
  });
  proc.write({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "pjm_load_surprise", arguments: {} },
  });
  proc.write({ jsonrpc: "2.0", id: 6, method: "not/a-real-method" });

  const { stdout, stderr, exitCode } = await proc.finish();
  assert.equal(exitCode, 0);

  const replies = parseStdoutLines(stdout);
  assert.equal(replies.length, 6);

  assert.equal(replies[0].id, 1);
  assert.equal(replies[0].result.protocolVersion, "2025-06-18");
  assert.equal(replies[0].result.serverInfo.name, "fleet-mcp-gateway");

  assert.equal(replies[1].id, 2);
  assert.equal(replies[1].result.tools.length, 11);
  assert.deepEqual(
    replies[1].result.tools.map((tool) => tool.name),
    listTools().map((tool) => tool.name),
  );

  assert.equal(replies[2].id, 3);
  assert.equal(replies[2].result.structuredContent.tools.length, 11);

  assert.equal(replies[3].id, 4);
  assert.equal(replies[3].result.structuredContent.z, -1.1);
  assert.equal(replies[3].result.structuredContent.regimeState.label, "elevated");

  assert.equal(replies[4].id, 5);
  assert.equal(replies[4].result.isError, true);
  assert.equal(replies[4].result.structuredContent.x402Version, 2);
  assert.ok(replies[4].result.structuredContent.accepts.length >= 1);
  assert.equal(
    replies[4].result.content[0].text,
    JSON.stringify(replies[4].result.structuredContent),
  );

  assert.equal(replies[5].id, 6);
  assert.equal(replies[5].error.code, -32601);

  for (const line of stdout.split("\n").filter(Boolean)) {
    JSON.parse(line);
  }
  assert.equal(stdout.includes("gatewayVersion"), false);
  assert.match(stderr, /"transport":"stdio"/);
  assert.match(stderr, /"clientInfoSource":"initialize"/);
});

test("stdio stdout stays valid JSON lines when a notification is sent alone", async () => {
  const proc = startStdio();
  proc.write({ jsonrpc: "2.0", method: "notifications/initialized" });
  proc.write({ jsonrpc: "2.0", id: 1, method: "ping" });
  const { stdout, exitCode } = await proc.finish();
  assert.equal(exitCode, 0);
  const replies = parseStdoutLines(stdout);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].id, 1);
  assert.deepEqual(replies[0].result, {});
});

test("stdio batch arrays match the HTTP invalid-request path", async () => {
  const proc = startStdio();
  proc.write([
    { jsonrpc: "2.0", id: 1, method: "ping" },
    { jsonrpc: "2.0", id: 2, method: "ping" },
  ]);
  const { stdout, exitCode } = await proc.finish();
  assert.equal(exitCode, 0);
  const replies = parseStdoutLines(stdout);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].error.code, -32600);
});
