import { requireStartupConfig } from "./config.js";
import {
  classifyClient,
  fingerprintOf,
  hashArgs,
  hashIp,
  logRequest,
  newRequestId,
  setLogStream,
  uaFamily,
} from "./logging.js";
import { handleRpc, readClientInfo, requestVersion } from "./protocol.js";

const rpcStdoutWrite = process.stdout.write.bind(process.stdout);

function redirectStdoutToStderr() {
  process.stdout.write = (chunk, encoding, cb) =>
    process.stderr.write(chunk, encoding, cb);
  for (const method of ["log", "info", "debug", "dir"]) {
    console[method] = (...args) => {
      process.stderr.write(`${args.map(String).join(" ")}\n`);
    };
  }
}

redirectStdoutToStderr();
setLogStream(process.stderr);

try {
  requireStartupConfig();
} catch (err) {
  process.stderr.write(`${err.message}\n`);
  process.exit(1);
}

const session = {
  protocolVersion: null,
  clientName: undefined,
  clientVersion: undefined,
  clientClass: "sdk",
};

const ipHash = hashIp("stdio");
const userAgent = "fleet-mcp-gateway-stdio";

let buffer = "";
let chain = Promise.resolve();
let exiting = false;

function writeRpc(body) {
  rpcStdoutWrite(`${JSON.stringify(body)}\n`);
}

function stdioRequest(message) {
  const headers = {
    "user-agent": userAgent,
  };
  const metaVersion = message?.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  let version = null;
  if (message?.method === "initialize") {
    version = message?.params?.protocolVersion || null;
  } else {
    version = metaVersion || session.protocolVersion || null;
  }
  if (version) headers["mcp-protocol-version"] = version;
  if (message?.method) headers["mcp-method"] = message.method;
  if (message?.params?.name) headers["mcp-name"] = message.params.name;
  return {
    headers,
    socket: { remoteAddress: "stdio" },
    clientContext: {
      clientName: session.clientName,
      clientVersion: session.clientVersion,
      clientClass: session.clientClass,
    },
  };
}

function rememberInitialize(message, outcome) {
  if (message?.method !== "initialize" || !outcome?.body?.result) return;
  session.protocolVersion = outcome.protocolVersion || outcome.body.result.protocolVersion;
  const info = message?.params?.clientInfo || {};
  session.clientName = info.name;
  session.clientVersion = info.version;
  session.clientClass = classifyClient({
    clientName: session.clientName,
    userAgent,
  });
}

async function dispatchMessage(message) {
  const started = Date.now();
  const requestId = newRequestId();
  const { clientInfo, clientInfoSource } = readClientInfo(message);
  const clientName = clientInfo?.name || session.clientName;
  const clientVersion = clientInfo?.version || session.clientVersion;
  const clientClass = classifyClient({ clientName, userAgent });
  const fingerprint = fingerprintOf({
    ipHash,
    userAgent,
    clientName,
    clientVersion,
  });

  const req = stdioRequest(message);
  req.clientContext = {
    clientName,
    clientVersion,
    clientClass,
  };

  const version = requestVersion(req, message);
  let outcome;
  try {
    outcome = await handleRpc({ req, message });
  } catch (err) {
    process.stderr.write(`${err?.stack || err}\n`);
    writeRpc({
      jsonrpc: "2.0",
      id: message?.id ?? null,
      error: { code: -32603, message: "Internal error" },
    });
    logRequest({
      requestId,
      transport: "stdio",
      userAgent,
      uaFamily: uaFamily(userAgent),
      ipHash,
      method: "error",
      result: "error",
      latencyMs: Date.now() - started,
    });
    return;
  }

  rememberInitialize(message, outcome);

  if (outcome.body !== null && outcome.body !== undefined) {
    writeRpc(outcome.body);
  }

  const args = message?.params?.arguments;
  const argMeta = hashArgs(args);
  logRequest({
    requestId,
    transport: "stdio",
    userAgent,
    uaFamily: uaFamily(userAgent),
    ipHash,
    method: message?.method,
    tool: outcome.tool || message?.params?.name,
    protocolVersion: outcome.protocolVersion || version,
    clientInfoName: clientName,
    clientInfoVersion: clientVersion,
    clientInfoSource,
    clientClass,
    fingerprint,
    result: outcome.resultClass || (outcome.body === null ? "notification" : "ok"),
    upstream: outcome.upstream,
    upstreamStatus: outcome.upstreamStatus,
    upstreamError: outcome.upstreamError,
    upstreamErrorClass: outcome.upstreamErrorClass,
    upstreamAttempts: outcome.upstreamAttempts,
    upstreamLatencyMs: outcome.upstreamLatencyMs,
    latencyMs: Date.now() - started,
    priceUsd: outcome.priceUsd,
    payerAddress: outcome.resultClass === "paid_ok" ? outcome.payerAddress : undefined,
    argsHash: args !== undefined ? argMeta.argsHash : undefined,
    argsLength: args !== undefined ? argMeta.argsLength : undefined,
  });
}

async function handleLine(line) {
  if (line.length > 1_000_000) {
    writeRpc({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
    return;
  }

  let message;
  try {
    message = JSON.parse(line);
  } catch {
    writeRpc({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
    return;
  }

  // HTTP parses one JSON value per POST and hands it to handleRpc as-is.
  // A batch array has no method, so the shared protocol path returns Invalid Request.
  await dispatchMessage(message);
}

function enqueue(line) {
  chain = chain.then(() => handleLine(line)).catch((err) => {
    process.stderr.write(`${err?.stack || err}\n`);
  });
}

function consumeBuffer({ flush }) {
  let idx;
  while ((idx = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, idx).replace(/\r$/, "");
    buffer = buffer.slice(idx + 1);
    if (line.trim()) enqueue(line);
  }
  if (flush && buffer.trim()) {
    enqueue(buffer.replace(/\r$/, ""));
    buffer = "";
  }
}

function shutdown() {
  if (exiting) return;
  exiting = true;
  process.stdin.pause();
  chain.finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 14_000).unref();
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  if (exiting) return;
  buffer += chunk;
  consumeBuffer({ flush: false });
});
process.stdin.on("end", () => {
  consumeBuffer({ flush: true });
  chain.finally(() => {
    if (!exiting) process.exit(0);
  });
});
process.stdin.on("error", (err) => {
  process.stderr.write(`${err?.stack || err}\n`);
  shutdown();
});

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

if (process.stdin.isTTY) {
  process.stderr.write(
    `${JSON.stringify({ ts: new Date().toISOString(), msg: "stdio ready", transport: "stdio" })}\n`,
  );
}
