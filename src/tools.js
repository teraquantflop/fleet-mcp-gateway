const ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

function noteSchema(example) {
  return {
    type: "object",
    properties: {
      note: {
        type: "string",
        description: `Optional caller label, for example "${example}". Ignored: not stored and does not change the response. Omit it.`,
        example,
      },
    },
    additionalProperties: true,
  };
}

function paidBlurb(price) {
  return `Costs $${price} USDC (x402). Unpaid calls return isError with live accepts; retry with _meta["x402/payment"].`;
}

export const TOOLS = [
  {
    name: "pjm_load_regime",
    title: "PJM load regime view",
    description:
      'Returns the PJM RTO load regime: demand versus the day-ahead forecast for the latest stored hour, as demand MW, forecast MW, surprise z (robust sigma units) and a regimeState label (normal, elevated, tail, extreme) with direction. Free starter tool. The hour is delayed about 3 hours (dataLagMinutes near 180) and preliminary until 48 hours old. Use it for "is PJM load running above or below forecast"; for the newest hour and its stale flag use pjm_load_surprise (paid), and for tails, outages and fuel stress use pjm_load_outlook_card (paid). Takes no arguments. Example: {}.',
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      description:
        "PJM RTO load summary: demandMw, forecastMw, biasMw, surpriseMw, sigmaMw, z, latest hour (asOf, asOfLabel), dataLagMinutes, preliminary, revised, plus regimeState {label, direction, z, view} derived from z.",
      properties: {
        demandMw: {
          type: ["number", "null"],
          description: "EIA-930 demand, MW.",
        },
        forecastMw: {
          type: ["number", "null"],
          description: "EIA day-ahead forecast, MW.",
        },
        z: {
          type: ["number", "null"],
          description: "Robust z of the surprise. Null until sigma is defined.",
        },
        regimeState: {
          type: "object",
          description:
            "Regime label, direction, z, and view derived from z. Labels: normal, elevated, tail, extreme.",
        },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_weather_now",
    title: "PJM weather now",
    description:
      "Returns the latest load-weighted temperature (F), heating and cooling degree days (HDD, CDD), wind, dewpoint and wind chill for all six PJM zones (BGE, PEPCO, DOM, PSEG, JCPL, RTO) at one hour. Free starter tool; freshness depends on the last successful weather poll. Use it for current conditions across zones; not for an hourly series or a past window (use pjm_weather_hourly, paid) and not for load impact (use pjm_weather_load_sensitivity). Takes no arguments. Example: {}.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      description:
        "schema_version, as_of_et, and zones keyed by BGE, PEPCO, DOM, PSEG, JCPL, RTO; each zone has he_et, temp_f, hdd, cdd, wind_mph, dewpoint_f, wind_chill_f, gas_hdd (RTO only), source (observed or forecast). Plus disclaimer.",
      required: ["schema_version", "zones", "disclaimer"],
      properties: {
        schema_version: { type: "string", description: "Always weather.v1." },
        zones: {
          type: "object",
          description:
            "Latest hour keyed by BGE, PEPCO, DOM, PSEG, JCPL, RTO. Each zone has temp_f, hdd, cdd, wind_mph, dewpoint_f, wind_chill_f, and source.",
        },
        disclaimer: { type: "string", description: "Public weather disclaimer." },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_weather_load_sensitivity",
    title: "PJM weather load sensitivity",
    description:
      "Returns the weather-to-load sensitivity for PJM zones: latest temperature, HDD and CDD, the fitted load slope dLoadMwPerF (MW per degree F), the latest load residual residualLoadMw, and its p10/p90 uncertainty band, plus seasonBucket. Free starter tool. It explains how load moves with temperature; it does not give an expected load level. For expected PJM load in MW with a 90% band use pjm_load_weather_fit (paid); to compare load with the day-ahead forecast use pjm_load_regime. Takes no arguments. Example: {}.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      description:
        "seasonBucket (winter, shoulder, summer), asOf, stale_since (null when fresh), timezone America/New_York, and zones keyed by RTO, BGE, PEPCO, DOM, PSEG, JCPL with temp_f, hdd, cdd, dLoadMwPerF, residualLoadMw and uncertaintyBand.loadMw {p10, p90}. Slope and residual are populated for RTO.",
      properties: {
        seasonBucket: {
          type: "string",
          description: "Season from recent temperature: winter, shoulder, or summer.",
        },
        zones: {
          type: "object",
          description:
            "Zone blocks keyed by RTO, BGE, PEPCO, DOM, PSEG, JCPL. Slope dLoadMwPerF and residualLoadMw are populated for RTO.",
        },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "fleet_catalog",
    title: "Fleet tool catalog",
    description:
      "Lists all 13 gateway tools with free or paid status, listed cost, a sample call and the upstream route, plus zones, GPU names, free demo samples and per-upstream freshness. Free. Use it to pick a tool or check a price before calling; not for live series data. For PJM load versus forecast use pjm_load_regime; for current weather use pjm_weather_now. A slow upstream leaves that sample or freshness row empty and still returns the catalog. Takes no arguments. Example: {}.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      description:
        'gateway {name, version, transport, endpoint, payment}, tools[] {name, title, priceUsd ("free" or a USD amount), sampleCall, upstream}, zones[], gpus[], samples {}, and freshness {}.',
      required: ["tools", "gateway"],
      properties: {
        gateway: {
          type: "object",
          description: "Gateway name, version, transport, endpoint, and payment instructions.",
        },
        tools: {
          type: "array",
          description:
            'One row per tool: name, title, priceUsd ("free" or a USD amount), sampleCall, and upstream.',
        },
        zones: {
          type: "array",
          description: "Valid PJM weather zone codes: BGE, PEPCO, DOM, PSEG, JCPL, RTO.",
        },
        gpus: {
          type: "array",
          description:
            "Valid canonical GPU names for gpu_rental_spot and gpu_price_history.",
        },
        samples: {
          type: "object",
          description:
            "Free unpaid demo fixtures from each upstream. Illustrative, not live paid output.",
        },
        freshness: {
          type: "object",
          description:
            "Per-upstream asOf or latest hour, age, and stale flag from free routes. A failed read is marked ok false.",
        },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_load_surprise",
    title: "PJM load surprise",
    description: `Returns the newest PJM RTO load hour: demand MW, day-ahead forecast MW, surprise MW after hour-of-day bias, robust z (surprise in sigma), latestHour, ageSeconds and a stale flag. ${paidBlurb("0.02")} Use it for the latest hour's surprise; for the delayed regime label use the free pjm_load_regime, and for tail counts over 7/30/90 days use pjm_load_outlook_card. The optional note is ignored. Example: {}.`,
    inputSchema: noteSchema("latest hour"),
    outputSchema: {
      type: "object",
      description:
        "Newest PJM RTO load hour from pjm-nowcast /v1/load/surprise: demandMw, forecastMw, biasMw, surpriseMw, surprisePct, sigmaMw, z, latestHour, asOfLabel, ageSeconds, stale, preliminary, revised, sources, disclaimer.",
      properties: {
        demandMw: {
          type: ["number", "null"],
          description: "EIA-930 demand, MW.",
        },
        z: {
          type: ["number", "null"],
          description: "Robust z of the surprise. Null until sigma is defined.",
        },
        latestHour: {
          type: ["string", "null"],
          description: "EIA period of the served hour, YYYY-MM-DDTHH, UTC hour ending.",
        },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_load_weather_fit",
    title: "PJM load weather fit",
    description: `Estimates expected PJM RTO load in MW at the weighted NWS forecast temperature, with bandLowMw and bandHighMw forming the 90% residual band (expectedMw +/- 1.64 residual standard deviations), plus mwPerHdd, mwPerCdd, r2 and n days in the fit. ${paidBlurb("0.10")} Use it for an expected load level; for the slope of load versus temperature and the latest residual use the free pjm_weather_load_sensitivity. The optional note is ignored. Example: {}.`,
    inputSchema: noteSchema("expected load"),
    outputSchema: {
      type: "object",
      description:
        "Expected PJM load fit from pjm-nowcast /v1/load/weather-fit: expectedMw, bandLowMw, bandHighMw, forecastTempF, mwPerHdd, mwPerCdd, r2, residSdMw, n, windowDays, stations, holidayFlag, stale, ageSeconds, disclaimer.",
      properties: {
        expectedMw: {
          type: ["number", "null"],
          description: "Expected PJM RTO load in MW at the weighted NWS forecast temperature.",
        },
        bandLowMw: {
          type: ["number", "null"],
          description: "Low end of the 90% residual band, MW.",
        },
        bandHighMw: {
          type: ["number", "null"],
          description: "High end of the 90% residual band, MW.",
        },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_load_outlook_card",
    title: "PJM load outlook card",
    description: `Builds the PJM RTO load outlook card: surprise tail counts and tail ratios for 7, 30 and 90 days at 2, 3 and 4 sigma, the largest surprise runs, NRC nuclear outage MW versus the same-week median, fuel stress (gas share, net import share) and the latest STEO demand line. ${paidBlurb("0.25")} Use it when the question spans tails, outages or fuel stress together; for only the newest hour's surprise use pjm_load_surprise ($0.02), and for the regime label use the free pjm_load_regime. The optional note is ignored. Example: {}.`,
    inputSchema: noteSchema("outlook card"),
    outputSchema: {
      type: "object",
      description:
        "PJM load outlook card from pjm-nowcast /v1/load/outlook-card: latest-hour demandMw, forecastMw, z; counts and tailRatio by window and band; largest[] runs; outage {offlineMw, sameWeekMedianMw, sampleWeeks}; fuelStress {gasShare, netImportShare}; steo; stale; disclaimer.",
      properties: {
        counts: {
          type: "object",
          description: "Surprise tail counts by window (7, 30, 90 days) and band (2, 3, 4 sigma).",
        },
        outage: {
          type: "object",
          description: "NRC nuclear outage MW versus the same-week median, with sampleWeeks.",
        },
        steo: {
          type: ["object", "null"],
          description: "Latest STEO demand line. Null when unavailable.",
        },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_weather_hourly",
    title: "PJM weather hourly",
    description: `Returns hourly load-weighted temperature (F), HDD, CDD, wind and dewpoint for one PJM zone over an hour-ending Eastern Time window, each hour marked observed or forecast, plus daily HDD/CDD totals. ${paidBlurb("0.05")} Use it for a series or a past or coming window; for the current snapshot of all zones use the free pjm_weather_now. zone, start and end are required; see their schema descriptions for zone codes and time format. Example: {"zone":"RTO","start":"2026-12-28T00:00:00","end":"2026-12-28T06:00:00"}.`,
    inputSchema: {
      type: "object",
      required: ["zone", "start", "end"],
      additionalProperties: false,
      properties: {
        zone: {
          type: "string",
          enum: ["BGE", "PEPCO", "DOM", "PSEG", "JCPL", "RTO"],
          description:
            "PJM zone: BGE, PEPCO, DOM, PSEG, JCPL, or RTO (the PJM-wide load-weighted composite).",
          example: "RTO",
        },
        start: {
          type: "string",
          description:
            "Window start, hour-ending Eastern Time, ISO 8601. Without an offset the time is read as America/New_York, for example 2026-12-28T00:00:00.",
          example: "2026-12-28T00:00:00",
        },
        end: {
          type: "string",
          description:
            "Window end, hour-ending Eastern Time, ISO 8601. Without an offset the time is read as America/New_York. Must not be before start.",
          example: "2026-12-28T06:00:00",
        },
      },
    },
    outputSchema: {
      type: "object",
      description:
        "Hourly PJM weather series from pjm-weather HourlyResponse: schema_version, zone, start_et, end_et, hours[] {he_et, temp_f, hdd, cdd, wind_mph, dewpoint_f, wind_chill_f, gas_hdd, source}, daily[] {date_et, hdd, cdd, gas_hdd}, disclaimer.",
      required: ["schema_version", "zone", "hours", "disclaimer"],
      properties: {
        zone: {
          type: "string",
          description: "PJM zone requested: BGE, PEPCO, DOM, PSEG, JCPL, or RTO.",
        },
        hours: {
          type: "array",
          description:
            "Hourly rows with he_et, temp_f, hdd, cdd, wind_mph, dewpoint_f, wind_chill_f, gas_hdd, and source (observed or forecast).",
        },
        disclaimer: { type: "string", description: "Public weather disclaimer." },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "gpu_rental_spot",
    title: "GPU rental spot mark",
    description: `Returns the current smoothed GPU rental mark in USD per GPU-hour for one GPU, a comma list, or every tracked GPU: marks[] with bid, mid, ask, mark and volume, plus asOf, ageSeconds and confidence (source count). When several GPUs are returned, read marks cheapest first by mark. ${paidBlurb("0.01")} Use it for the current rental price level; it is not a forecast and not a history series (use gpu_price_history). gpu and pricing are optional; see their schema descriptions for names and series. Example: {"gpu":"H100-SXM","pricing":"on_demand"}.`,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        gpu: {
          type: "string",
          description:
            "Optional canonical GPU name, or a comma-separated list. Omit for every tracked GPU. Names: H100-SXM, H100-PCIe, H200, A100-80GB, A100-40GB, B200, B300, L40S, A10, RTX-4090.",
          example: "H100-SXM",
        },
        pricing: {
          type: "string",
          enum: ["on_demand", "spot"],
          default: "on_demand",
          description:
            "Optional pricing series: on_demand (default) or spot (interruptible). The two series are never mixed.",
          example: "on_demand",
        },
      },
    },
    outputSchema: {
      type: "object",
      description:
        "Current GPU rental marks from ai-compute /v1/compute/spot: asOf, unit (USD/GPU-hour), pricing, marks[] {gpuType, tenor, bid, mid, ask, mark, volume}, ageSeconds, confidence {nSources, sources, oldest/newest observation times}, disclaimer.",
      properties: {
        unit: { type: "string", description: "Always USD/GPU-hour." },
        marks: {
          type: "array",
          description:
            "One spot row per returned GPU: gpuType, tenor, bid, mid, ask, mark, and volume. mark is the smoothed USD per GPU-hour figure.",
        },
        confidence: {
          type: "object",
          description:
            "How many public sources back this print, and how old those observations are.",
        },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "option_price",
    title: "Option fair value and Greeks",
    description: `Computes option fair value and Greeks (delta, gamma, vega, theta, rho) from spot, strike, rate, volatility and time to expiry, European by default or American by binomial tree. ${paidBlurb("0.01")} Use it when volatility is known; not for inverting a market premium (use option_implied_vol). Give exactly one of timeToExpiry or expiration. Parameter units, defaults and model choices are in the schema descriptions. Example: {"spot":100,"strike":100,"timeToExpiry":0.25,"rate":0.04,"volatility":0.2,"optionType":"call"}.`,
    inputSchema: {
      type: "object",
      additionalProperties: true,
      required: ["spot", "strike", "rate", "volatility", "optionType"],
      properties: {
        spot: {
          type: "number",
          exclusiveMinimum: 0,
          description:
            "Underlying price S (> 0), in currency per unit. Equity spot, or the forward mark for the option window. Required for model bsm.",
          example: 100,
        },
        strike: {
          type: "number",
          exclusiveMinimum: 0,
          description: "Strike price K (> 0), in the same units as spot.",
          example: 100,
        },
        timeToExpiry: {
          type: "number",
          minimum: 0,
          description:
            "Time to expiry T in years (>= 0), ACT/365.25 day count; 0.25 is about three months. Give exactly one of timeToExpiry or expiration.",
          example: 0.25,
        },
        rate: {
          type: "number",
          description: "Continuously compounded risk-free rate r as a decimal; 0.04 means 4%.",
          example: 0.04,
        },
        volatility: {
          type: "number",
          exclusiveMinimum: 0,
          description: "Annualized volatility sigma as a decimal (> 0); 0.2 means 20%.",
          example: 0.2,
        },
        optionType: {
          type: "string",
          enum: ["call", "put"],
          description: "call or put.",
          example: "call",
        },
        dividendYield: {
          type: "number",
          minimum: 0,
          default: 0,
          description: "Continuous dividend or yield q (>= 0, default 0). Must be 0 for model black76.",
        },
        optionStyle: {
          type: "string",
          enum: ["european", "american"],
          description:
            "Exercise style: european (default) or american. American uses a CRR binomial tree.",
        },
        expiration: {
          type: "string",
          description:
            "ISO 8601 expiration date-time, an alternative to timeToExpiry. Mutually exclusive with timeToExpiry.",
        },
        model: {
          type: "string",
          enum: ["bsm", "black76"],
          description:
            "Pricing model: bsm (default, Black-Scholes-Merton on spot) or black76 (forward or futures).",
        },
        greekConvention: {
          type: "string",
          enum: ["raw", "trading"],
          description:
            "Greek units: raw (default; vega per 1.0 vol, theta per year, rho per 1.0 rate) or trading (vega per 1% vol, theta per day, rho per bp).",
        },
        forward: {
          type: "number",
          exclusiveMinimum: 0,
          description: "Forward mark F (> 0) for model black76. If omitted, spot is used as F.",
        },
      },
    },
    outputSchema: {
      type: "object",
      description:
        "Option fair value from derivatives-pricer /v1/option/price: price, greeks {delta, gamma, vega, theta, rho}, inputs, model, units, optionStyle, greekConvention, greeksQuality, timeline, requestId, computedAt.",
      properties: {
        price: { type: "number", description: "Model option fair value." },
        greeks: {
          type: "object",
          description: "delta, gamma, vega, theta, and rho in the requested greekConvention.",
        },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "option_implied_vol",
    title: "Option implied volatility",
    description: `Solves implied volatility from one observed option premium and returns impliedVol, modelPrice, priceError, converged and Greeks at the solved volatility. ${paidBlurb("0.03")} Use it when you have a market premium and need volatility; not when volatility is already known (use option_price). Give exactly one of timeToExpiry or expiration. Units, defaults and exercise style are in the schema descriptions. Example: {"underlying":100,"strike":100,"timeToExpiry":1,"rate":0.05,"optionType":"call","premium":10.45}.`,
    inputSchema: {
      type: "object",
      additionalProperties: true,
      required: ["underlying", "strike", "rate", "optionType", "premium"],
      properties: {
        underlying: {
          type: "number",
          exclusiveMinimum: 0,
          description: "Underlying price S (> 0); equity spot or forward mark.",
          example: 100,
        },
        strike: {
          type: "number",
          exclusiveMinimum: 0,
          description: "Strike K (> 0), in the same units as underlying.",
          example: 100,
        },
        timeToExpiry: {
          type: "number",
          minimum: 0,
          description:
            "Time to expiry in years (>= 0), ACT/365.25 day count. Give exactly one of timeToExpiry or expiration.",
          example: 1,
        },
        rate: {
          type: "number",
          description: "Continuously compounded risk-free rate r as a decimal; 0.05 means 5%.",
          example: 0.05,
        },
        optionType: {
          type: "string",
          enum: ["call", "put"],
          description: "call or put.",
          example: "call",
        },
        premium: {
          type: "number",
          minimum: 0,
          description:
            "Observed market option premium (>= 0), in the same currency units as underlying.",
          example: 10.45,
        },
        expiration: {
          type: "string",
          description:
            "ISO 8601 expiration date-time, an alternative to timeToExpiry. Mutually exclusive with timeToExpiry.",
        },
        optionStyle: {
          type: "string",
          enum: ["european", "american"],
          description: "Exercise style: european (default) or american.",
        },
      },
    },
    outputSchema: {
      type: "object",
      description:
        "Implied volatility from derivatives-pricer /v1/option/implied-vol: impliedVol, greeks {delta, gamma, vega, theta, rho}, modelPrice, priceError, iterations, converged, reason, optionStyle, model, requestId, computedAt.",
      properties: {
        impliedVol: {
          type: "number",
          description: "Solved annualized volatility as a decimal.",
        },
        greeks: {
          type: "object",
          description: "delta, gamma, vega, theta, and rho at the solved volatility.",
        },
        converged: {
          type: "boolean",
          description: "True when the solver converged on a volatility.",
        },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "gpu_price_history",
    title: "GPU rental mark history",
    description: `Returns past hourly GPU rental marks for one GPU and tenor, plus summary first, last, change, changePct, min, max and mean. ${paidBlurb("0.02")} Use this when you need past hourly GPU rental marks over a window, or its change, low and high. Not for the current mark (use gpu_rental_spot). Empty points with status=warming means the series is not ready, not a zero price. Example: {"gpu":"H100-SXM","tenor":"spot"}.`,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["gpu"],
      properties: {
        gpu: {
          type: "string",
          enum: [
            "H100-SXM",
            "H100-PCIe",
            "H200",
            "A100-80GB",
            "A100-40GB",
            "B200",
            "B300",
            "L40S",
            "A10",
            "RTX-4090",
          ],
          description:
            "One canonical GPU: H100-SXM, H100-PCIe, H200, A100-80GB, A100-40GB, B200, B300, L40S, A10, RTX-4090. Use gpu_rental_spot for the current mark.",
          example: "H100-SXM",
        },
        tenor: {
          type: "string",
          enum: ["spot", "1w", "1m"],
          default: "spot",
          description:
            "Which mark series: spot (default), 1w, or 1m. 1w and 1m are trailing medians unless a source published a reserved price.",
          example: "spot",
        },
        from: {
          type: "string",
          description:
            "Window start, inclusive, ISO-8601. Send with to. Omit both for the trailing 168 hours.",
        },
        to: {
          type: "string",
          description:
            "Window end, exclusive, ISO-8601. A window over 2160 hours is rejected upstream with HTTP 400.",
        },
        maxPoints: {
          type: "integer",
          minimum: 1,
          maximum: 500,
          description:
            "Thin the returned points evenly to at most this many. The summary uses all points.",
        },
      },
    },
    outputSchema: {
      type: "object",
      description:
        "Hourly GPU rental mark history from ai-compute /v1/compute/history, plus a gateway summary {points, first, last, change, changePct, min, max, mean} computed from mark. Fields: gpuType, tenor, unit USD/GPU-hour, from, to, asOf, points[] {t, bid, mid, ask, mark}, cadence, medianIntervalSeconds, ageSeconds, optional status=warming, confidence, disclaimer.",
      properties: {
        gpuType: { type: "string", description: "The requested canonical GPU." },
        summary: {
          type: "object",
          description:
            "first, last, change, changePct, min, max, and mean of mark, skipping nulls. Computed by the gateway from all returned points.",
        },
        points: {
          type: "array",
          description: "Hourly rows with t, bid, mid, ask, and mark. May be thinned by maxPoints.",
        },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_load_hourly_history",
    title: "PJM hourly load history by subregion",
    description: `Returns past hourly PJM demand in MW by EIA-930 subregion, East/West, or the sum of all 18, over up to 120 days, plus summary first, last, change, changePct, min, max and mean. ${paidBlurb("0.02")} Use this when you need a past hourly PJM demand series. Not for the current regime (use pjm_load_regime) or weather (use pjm_weather_hourly). Subregion codes differ from weather zones. Data is preliminary EIA-930 and can lag more than a day; check asOf and coverage.missingHours. Example: {"group":"total","days":7,"interval":"day"}.`,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        subregions: {
          description:
            'EIA-930 subregion codes, or "all" (default). East: AE, BC, DPL, DOM, JC, PE, PEP, PS, RECO. West: AEP, AP, ATSI, CE, DAY, DEOK, DUQ, EKPC, PN. These are not the weather zones BGE, PEPCO, DOM, PSEG, JCPL, RTO.',
          oneOf: [
            { type: "string", enum: ["all"] },
            {
              type: "array",
              items: {
                type: "string",
                enum: [
                  "AE",
                  "BC",
                  "DPL",
                  "DOM",
                  "JC",
                  "PE",
                  "PEP",
                  "PS",
                  "RECO",
                  "AEP",
                  "AP",
                  "ATSI",
                  "CE",
                  "DAY",
                  "DEOK",
                  "DUQ",
                  "EKPC",
                  "PN",
                ],
              },
            },
          ],
        },
        group: {
          type: "string",
          enum: ["subregion", "east_west", "total"],
          default: "subregion",
          description:
            "Return each subregion, East and West sums, or the sum of all 18. A sum is null for an hour if any member is null.",
        },
        days: {
          type: "integer",
          minimum: 1,
          maximum: 120,
          default: 7,
          description:
            "Trailing days ending at the latest stored hour. Ignored when start is set. Capped at 120 because upstream retention is about 130-150 days.",
        },
        start: {
          type: "string",
          description:
            "Inclusive start: YYYY-MM-DDTHH (UTC hour ending), an ISO instant, or YYYY-MM-DD.",
        },
        end: {
          type: "string",
          description: "Inclusive end, same forms as start.",
        },
        interval: {
          type: "string",
          enum: ["hour", "day"],
          default: "hour",
          description:
            "hour returns hourly MW. day returns daily mean, min, max and sum-of-hours (MWh) in America/New_York days.",
        },
        maxPoints: {
          type: "integer",
          minimum: 1,
          maximum: 1000,
          default: 336,
          description:
            "Cap on returned rows, keeping the most recent. The response says when it was truncated.",
        },
      },
    },
    outputSchema: {
      type: "object",
      description:
        "Gateway-shaped PJM hourly load history: unit MW, asOf, dataLagMinutes, preliminary, revised, window, group, interval, coverage {expectedHours, returnedHours, missingHours}, summary per series {first, last, change, changePct, min, max, mean, peakAt}, hours[], truncated, credit, disclaimer.",
      properties: {
        asOf: {
          type: ["string", "null"],
          description: "UTC end of the latest stored hour, ISO-8601.",
        },
        coverage: {
          type: "object",
          description: "expectedHours, returnedHours, and missingHours in the window.",
        },
        summary: {
          type: "object",
          description:
            "Per returned series: first, last, change, changePct, min, max, mean, and peakAt.",
        },
        hours: {
          type: "array",
          description: "Hourly or daily rows after grouping, interval, and maxPoints.",
        },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
];

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export function listTools() {
  return TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    annotations: tool.annotations,
  }));
}
