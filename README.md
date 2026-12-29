# fleet-mcp-gateway

Stateless, keyless MCP front door for the teraquantflop x402 fleet.

Free starter tools answer simple questions. Paid tools wrap existing public x402 routes. The upstream service verifies and settles payment. This repository holds routing, guards, logging, and tests only.

## Run

```bash
npm start
```

`POST /mcp` speaks Streamable HTTP with JSON responses. `GET /mcp` returns 405.

## Tools

Four free tools and seven paid tools. See `llms.txt` and `GET /.well-known/mcp/server-card.json`.

## Guards

- Deny-by-default allowlist in `src/allowlist.json`. Any change needs an explicit owner reference in the PR.
- Outbound client refuses any path containing `/desk/`.
- No desk key and no `DESK_*` variable.
- Banned-word CI guard over tool text and listing drafts.

## Checks

```bash
npm test
npm run check:banned
npm run check:secrets
npm run check:identity
npm run check:allowlist
```

Live unpaid integration uses `User-Agent: fleet-mcp-audit/1.0`. Paid settlement is out of scope for this build.

## Listing drafts

`server.json`, the server card, `llms.txt`, and `glama.json` are drafts. Publishing them needs a separate owner approval. The repo stays private until the scrub checklist passes and the owner approves publication.
