import { createServer } from "node:http";
import { listenPort } from "./config.js";
import { createHandler } from "./app.js";

const port = listenPort();
const server = createServer(createHandler());
server.listen(port, "0.0.0.0", () => {
  process.stdout.write(
    `${JSON.stringify({ ts: new Date().toISOString(), msg: "listening", port })}\n`,
  );
});
