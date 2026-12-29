import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { ipHashSecret, resetIpHashSecretForTests } from "../src/config.js";

function withEnv(vars, fn) {
  const previous = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetIpHashSecretForTests();
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetIpHashSecretForTests();
  }
}

test("non-production missing IP_HASH_SECRET uses a random per-process value", () => {
  withEnv({ NODE_ENV: "test", IP_HASH_SECRET: undefined }, () => {
    const first = ipHashSecret();
    const second = ipHashSecret();
    assert.equal(first, second);
    assert.equal(first.length, 64);
    assert.match(first, /^[0-9a-f]+$/);
    assert.notEqual(first, "fleet-mcp-gateway-local-ip-hash");
  });
});

test("explicit IP_HASH_SECRET is used when set", () => {
  withEnv({ NODE_ENV: "test", IP_HASH_SECRET: "unit-secret" }, () => {
    assert.equal(ipHashSecret(), "unit-secret");
  });
});

test("production missing IP_HASH_SECRET throws a clear error", () => {
  withEnv({ NODE_ENV: "production", IP_HASH_SECRET: undefined }, () => {
    assert.throws(
      () => ipHashSecret(),
      /IP_HASH_SECRET is required when NODE_ENV=production/,
    );
  });
});

test("production refuses to start when IP_HASH_SECRET is missing", () => {
  const result = spawnSync(
    process.execPath,
    ["--max-http-header-size=65536", "src/index.js"],
    {
      cwd: new URL("..", import.meta.url),
      env: { ...process.env, NODE_ENV: "production", IP_HASH_SECRET: "" },
      encoding: "utf8",
      timeout: 5000,
    },
  );
  assert.notEqual(result.status, 0);
  assert.match(
    `${result.stderr}${result.stdout}`,
    /IP_HASH_SECRET is required when NODE_ENV=production/,
  );
});

test("production starts config check when IP_HASH_SECRET is set", () => {
  withEnv({ NODE_ENV: "production", IP_HASH_SECRET: "prod-secret" }, () => {
    assert.equal(ipHashSecret(), "prod-secret");
  });
});
