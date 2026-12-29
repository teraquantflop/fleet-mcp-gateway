# Install fleet-mcp-gateway

Agent-readable install notes for the Fleet MCP Gateway.

Endpoint: `https://fleet-mcp-gateway-production.up.railway.app/mcp`

Transport: Streamable HTTP, `POST /mcp`. `GET /mcp` returns 405.

stdio: from a checkout, `npm run start:stdio`.

## Try free, then pay

1. Call `fleet_catalog` to list tools, prices, zones, GPU names, samples, and freshness.
2. Call a free tool such as `pjm_load_regime` or `pjm_weather_now`.
3. Call a paid tool with no payment. The result is `isError` with live x402 `accepts`. Retry with `_meta["x402/payment"]` only when the operator asked to spend.

## Claude Desktop

```json
{
  "mcpServers": {
    "fleet-mcp-gateway": {
      "url": "https://fleet-mcp-gateway-production.up.railway.app/mcp"
    }
  }
}
```

Claude Code:

```bash
claude mcp add --transport http fleet-mcp-gateway https://fleet-mcp-gateway-production.up.railway.app/mcp
```

## Cursor

```json
{
  "mcpServers": {
    "fleet-mcp-gateway": {
      "url": "https://fleet-mcp-gateway-production.up.railway.app/mcp"
    }
  }
}
```

## Grok / xAI

If the host accepts a remote MCP URL, point it at:

`https://fleet-mcp-gateway-production.up.railway.app/mcp`

## Generic Streamable HTTP

`POST` JSON-RPC to `/mcp` with `Accept: application/json, text/event-stream` and `Content-Type: application/json`.

## stdio

```bash
npm run start:stdio
```

See `SKILL.md` for which tool answers which question.
