import { createServer } from "node:http";
import { listenPort, requireStartupConfig } from "./config.js";
import { createHandler } from "./app.js";

try {
  requireStartupConfig();
} catch (err) {
  process.stderr.write(`${err.message}\n`);
  process.exit(1);
}

const port = listenPort();
const server = createServer(createHandler());
server.listen(port, "0.0.0.0", () => {
  process.stdout.write(
    `${JSON.stringify({ ts: new Date().toISOString(), msg: "listening", port })}\n`,
  );
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 14_000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
