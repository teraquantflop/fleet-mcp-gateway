#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { llmsTxt, serverCard, serverJson } from "../src/docs.js";

writeFileSync(new URL("../server.json", import.meta.url), `${JSON.stringify(serverJson(), null, 2)}\n`);
writeFileSync(new URL("../llms.txt", import.meta.url), llmsTxt());
writeFileSync(
  new URL("../server-card.json", import.meta.url),
  `${JSON.stringify(serverCard(), null, 2)}\n`,
);
console.log("Wrote listing drafts.");
