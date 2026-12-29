# fleet-mcp-gateway

[![Glama](https://glama.ai/mcp/servers/teraquantflop/fleet-mcp-gateway/badge)](https://glama.ai/mcp/servers/teraquantflop/fleet-mcp-gateway)
[![MCP Registry](https://img.shields.io/badge/MCP%20Registry-io.github.teraquantflop%2Ffleet--mcp--gateway-blue)](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.teraquantflop/fleet-mcp-gateway)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![CI](https://github.com/teraquantflop/fleet-mcp-gateway/actions/workflows/ci.yml/badge.svg)](https://github.com/teraquantflop/fleet-mcp-gateway/actions/workflows/ci.yml)
[![x402](https://img.shields.io/badge/x402-pay--per--call-6f42c1)](https://www.x402.org/)

Pro-grade energy-related analytics. One MCP endpoint gives AI agents power nowcasts, load-regime signals, weather, GPU prices and option models, ready to visualize. Free catalog tools, pay-per-call data via x402. Built with Grok Build agents.

Free starter tools answer simple questions. Paid tools wrap existing public x402 routes, except `pjm_load_hourly_history`, which is paid at the gateway because the upstream series is free. That gateway-native resource is listed at `GET /.well-known/x402` and probed at `GET /v1/load/hourly-history`. Existing paid tools still have the upstream verify and settle payment. This repository holds routing, guards, logging, payment for that one gateway-paid tool, and tests.

## Why this exists

fleet-mcp-gateway puts an analytics toolkit behind a single MCP endpoint so any AI assistant can pull grid, weather, compute and options-related data to turn it into charts, videos, and plain-language answers. Accessible by paying only per call with no subscription or account. Designed, tested and operated with Grok Build agents.

## Connect

Remote Streamable HTTP: `https://fleet-mcp-gateway-production.up.railway.app/mcp`

Agent install notes: [`install.md`](install.md). Which tool answers which question: [`SKILL.md`](SKILL.md). Demo agent (dry by default): `node examples/demo-agent.mjs`. A recorded GIF of the free path is a placeholder for a later recording; this batch does not record one.

### Claude Desktop

```json
{
  "mcpServers": {
    "fleet-mcp-gateway": {
      "url": "https://fleet-mcp-gateway-production.up.railway.app/mcp"
    }
  }
}
```

Claude Code: `claude mcp add --transport http fleet-mcp-gateway https://fleet-mcp-gateway-production.up.railway.app/mcp`

### Cursor

```json
{
  "mcpServers": {
    "fleet-mcp-gateway": {
      "url": "https://fleet-mcp-gateway-production.up.railway.app/mcp"
    }
  }
}
```

### Grok / xAI

If the host accepts a remote MCP URL, use `https://fleet-mcp-gateway-production.up.railway.app/mcp`.

### Generic Streamable HTTP

`POST /mcp` with JSON-RPC, `Content-Type: application/json`, and `Accept: application/json, text/event-stream`.

### stdio

```bash
npm run start:stdio
```

Try free, then pay: call `fleet_catalog`, then a free tool, then an unpaid paid tool to read the x402 terms.

## Run

```bash
npm start
```

`POST /mcp` speaks Streamable HTTP with JSON responses. `GET /mcp` returns 405.

## Local / stdio

```bash
npm run start:stdio
```

The process speaks MCP JSON-RPC over stdin/stdout (newline-delimited). Glama-style directory checks run that entry through `mcp-proxy -- <cmd>`. Request logs go to stderr so stdout stays JSON-RPC only.

## Environment

| Variable | Notes |
|---|---|
| `IP_HASH_SECRET` | HMAC key for daily IP hashes. Required when `NODE_ENV=production`; the process refuses to start if it is missing. Outside production, a random per-process value is generated when the variable is unset. |
| `NODE_ENV` | Set to `production` to require `IP_HASH_SECRET`. |
| `PORT` | Listen port. Default `8080`. |
| `PAID_ENABLED` | Set to `0` to disable paid tools. |
| `GATEWAY_SETTLE_ENABLED` | Set to `0` to keep gateway-paid challenges but refuse settlement and never serve that tool's data. Default on. |
| `CDP_API_KEY_ID` | Optional. With `CDP_API_KEY_SECRET`, Base settlement for the gateway-paid resource uses the CDP facilitator. |
| `CDP_API_KEY_SECRET` | Optional CDP API key secret. If either CDP variable is missing, Base falls back to PayAI. |
| `TOOLS_ENABLED` | Optional comma-separated tool allow list. |
| `UPSTREAM_*_ENABLED` | Per-upstream kill switches. |
| `GATEWAY_PUBLIC_ORIGIN` | Public origin used for listing drafts after a domain exists. |
| `ALLOWED_ORIGINS` | Extra browser origins allowed on `POST /mcp`. |
| `LOG_REQUESTS` | Set to `0` to disable request logs. |
| `UPSTREAM_TIMEOUT_MS` | Single-attempt timeout for paid or non-retryable upstream calls. Default `15000`. |
| `UPSTREAM_ATTEMPT_TIMEOUT_MS` | Per-attempt timeout for free read-only retries. Default `5500`. |
| `UPSTREAM_RETRY_CAP_MS` | Hard overall cap for a free read-only upstream call, including retries. Default `30000`. |
| `UPSTREAM_RETRY_BACKOFF_MS` | Base backoff before jitter for free read-only retries. Default `250`. |

Do not commit `IP_HASH_SECRET` or any other secret.

## Tools

Four free tools and nine paid tools. See `llms.txt` and `GET /.well-known/mcp/server-card.json`.

| Name | Access | Cost | Purpose | Key parameters |
|---|---|---|---|---|
| `pjm_load_regime` | free | free | PJM RTO load versus the day-ahead forecast, delayed about 3 hours | none |
| `pjm_weather_now` | free | free | Current load-weighted temperature, HDD, and CDD for six PJM zones | none |
| `pjm_weather_load_sensitivity` | free | free | Load slope versus temperature and the latest residual; not an expected load level | none |
| `fleet_catalog` | free | free | Tool list, prices, zones, GPUs, samples, freshness | none |
| `pjm_load_surprise` | paid | $0.02 | Newest PJM RTO load hour and surprise in sigma | optional `note` |
| `pjm_load_hourly_history` | paid | $0.02 | Hourly PJM demand by EIA-930 subregion | `subregions`, `group`, `days`, `start`, `end`, `interval`, `maxPoints` |
| `pjm_load_weather_fit` | paid | $0.10 | Expected PJM load in MW with a 90% residual band | optional `note` |
| `pjm_load_outlook_card` | paid | $0.25 | Surprise tails, outages, fuel-mix stress, and STEO together | optional `note` |
| `pjm_weather_hourly` | paid | $0.05 | Hourly temperature, HDD, and CDD for one PJM zone | `zone`, `start`, `end` |
| `gpu_rental_spot` | paid | $0.01 | Current GPU rental mark in USD per GPU-hour | optional `gpu`, `pricing` |
| `gpu_price_history` | paid | $0.02 | Hourly GPU rental mark history for one GPU | `gpu`, optional `tenor`, `from`, `to`, `maxPoints` |
| `option_price` | paid | $0.01 | Option fair value and Greeks when volatility is known | `spot`, `strike`, `rate`, `volatility`, `optionType` |
| `option_implied_vol` | paid | $0.03 | Implied volatility from one market premium | `underlying`, `strike`, `rate`, `optionType`, `premium` |

PJM zones: BGE, PEPCO, DOM, PSEG, JCPL, RTO. GPU names: H100-SXM, H100-PCIe, H200, A100-80GB, A100-40GB, B200, B300, L40S, A10, RTX-4090.

## Paying for a paid tool

An unpaid paid-tool call returns HTTP 200 with `isError` true and live x402 accepts. The client retries with `_meta["x402/payment"]`.

## Which tool answers which question

- Load versus the day-ahead forecast: `pjm_load_regime`. Newest hour surprise: `pjm_load_surprise`. Past hourly subregion demand: `pjm_load_hourly_history`.
- Current weather across zones: `pjm_weather_now`. Hourly series or a past window: `pjm_weather_hourly`.
- How load moves with temperature: `pjm_weather_load_sensitivity`. Expected PJM load in MW with a 90% band: `pjm_load_weather_fit`.
- Tails, outages, and fuel stress together: `pjm_load_outlook_card`. Newest hour only: `pjm_load_surprise`.
- Current GPU mark: `gpu_rental_spot`. Past hourly GPU marks: `gpu_price_history`.
- Fair value when volatility is known: `option_price`. Invert a market premium: `option_implied_vol`.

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

## Listings

`server.json` is published to the official MCP Registry as `io.github.teraquantflop/fleet-mcp-gateway`. The server card, `llms.txt`, and `glama.json` are served or read by directories as-is. Changes to listing metadata are reviewed before they are republished.

## Data sources

- Electricity grid data: Source: U.S. Energy Information Administration. EIA data are public domain; the upstream services use the EIA Open Data API and EIA-930 feeds.
- Weather forecasts: U.S. National Weather Service and NOAA Global Forecast System (public domain). NOAA NCEI also provides historical weather observations.
- Surface weather observations (ASOS): Iowa Environmental Mesonet, Iowa State University, with thanks, and the U.S. National Weather Service.
- Nuclear reactor status: U.S. Nuclear Regulatory Commission.
- GPU compute prices: public GPU rental price aggregator feeds.
  - Source: [GPU Table](https://gputable.dev). Attribute [GPU Table](https://gputable.dev) when republishing those rows. The upstream service returns aggregated price marks and does not relay individual provider links (`source_url`).
- Option pricing and implied volatility: calculated from inputs supplied by the caller.
- The gateway proxies the upstream fleet services, which compute derived results. Data and derived results are provided as is.
