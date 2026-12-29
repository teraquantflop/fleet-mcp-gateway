# Fleet MCP Gateway skill

Use this when an agent needs PJM load, PJM weather, GPU rental marks, or option pricing from one MCP endpoint.

## Which tool answers which question

| Question | Tool | Access |
|---|---|---|
| What tools exist, what do they cost, which zones and GPUs are valid? | `fleet_catalog` | free |
| Is PJM load above or below the day-ahead forecast? | `pjm_load_regime` | free |
| What is the newest PJM load hour and surprise in sigma? | `pjm_load_surprise` | paid $0.02 |
| What was hourly PJM demand by EIA-930 subregion? | `pjm_load_hourly_history` | paid $0.02 |
| What is the weather across PJM zones right now? | `pjm_weather_now` | free |
| What is the hourly weather series for one zone? | `pjm_weather_hourly` | paid $0.05 |
| How does load move with temperature? | `pjm_weather_load_sensitivity` | free |
| What PJM load is expected, with a 90% band? | `pjm_load_weather_fit` | paid $0.10 |
| What are surprise tails, outages, and fuel stress together? | `pjm_load_outlook_card` | paid $0.25 |
| What is the current GPU rental mark? | `gpu_rental_spot` | paid $0.01 |
| What were past hourly GPU rental marks? | `gpu_price_history` | paid $0.02 |
| What is option fair value when volatility is known? | `option_price` | paid $0.01 |
| What volatility does this premium imply? | `option_implied_vol` | paid $0.03 |

## Payment

Paid tools return HTTP 200 with `isError` true and live x402 accepts. Retry with `_meta["x402/payment"]`. No account or API key.

## Freshness

`pjm_load_regime` is delayed about 3 hours. `pjm_load_hourly_history` is preliminary EIA-930 and can lag more than a day; read `asOf` and `coverage.missingHours`. GPU marks are hourly. Check `fleet_catalog.freshness` before treating a print as current.

## Do not

- Do not use weather zones (`BGE`, `PEPCO`, `DOM`, `PSEG`, `JCPL`, `RTO`) as EIA-930 subregion codes.
- Do not treat `gpu_rental_spot` as a forecast or a history series.
- Do not pay unless the operator asked to spend.
