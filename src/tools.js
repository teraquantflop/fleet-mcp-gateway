const ANNOTATIONS = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: true,
};

const NOTE_SCHEMA = {
  type: "object",
  properties: {
    note: {
      type: "string",
      description: "Optional caller label. Ignored and not stored.",
      example: "latest hour",
    },
  },
  additionalProperties: true,
};

function paidBlurb(price) {
  return `Costs $${price} USDC (x402). Unpaid calls return isError with live accepts; retry with _meta["x402/payment"].`;
}

export const TOOLS = [
  {
    name: "pjm_load_regime",
    title: "PJM load regime view",
    description:
      'Use this when you need a PJM RTO load regime view versus the day-ahead forecast. Returns demand MW, forecast MW, surprise z, and regime state. Data is delayed about 3 hours. For the newest hour use pjm_load_surprise. Example: call with no arguments; z = -1.1 is regime state elevated, below the day-ahead forecast.',
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      description: "Load summary plus regimeState from z.",
      properties: {
        demandMw: { type: ["number", "null"] },
        forecastMw: { type: ["number", "null"] },
        z: { type: ["number", "null"] },
        regimeState: { type: "object" },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_weather_now",
    title: "PJM weather now",
    description:
      'Use this when you need current load-weighted temperature, HDD, and CDD for PJM zones. Not for an hourly series (use pjm_weather_hourly). Example: call with no arguments.',
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      description: "Copied from the pjm-weather OpenAPI WeatherNowResponse.",
      required: ["schema_version", "zones", "disclaimer"],
      properties: {
        schema_version: { type: "string" },
        zones: { type: "object" },
        disclaimer: { type: "string" },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_weather_load_sensitivity",
    title: "PJM weather load sensitivity",
    description:
      'Use this when you need zone temperature, degree days, load slope, and the residual band in MW. Pair with pjm_load_regime. Example: call with no arguments.',
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      description: "Copied from the pjm-nowcast OpenAPI weather-summary response.",
      properties: {
        seasonBucket: { type: "string" },
        zones: { type: "object" },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "fleet_catalog",
    title: "Fleet tool catalog",
    description:
      'Use this when you need the tool list, free versus paid, listed cost, sample calls, and upstream links. Example: call with no arguments.',
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      required: ["tools", "gateway"],
      properties: {
        gateway: { type: "object" },
        tools: { type: "array" },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_load_surprise",
    title: "PJM load surprise",
    description: `Use this when you need the newest PJM RTO load hour and surprise in sigma. ${paidBlurb("0.02")} Example: {}.`,
    inputSchema: NOTE_SCHEMA,
    outputSchema: {
      type: "object",
      description: "Copied from the pjm-nowcast OpenAPI load/surprise schema.",
      properties: {
        demandMw: { type: ["number", "null"] },
        z: { type: ["number", "null"] },
        latestHour: { type: ["string", "null"] },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_load_weather_fit",
    title: "PJM load weather fit",
    description: `Use this when you need expected PJM load in MW and the 90% residual band. ${paidBlurb("0.10")} Example: {}.`,
    inputSchema: NOTE_SCHEMA,
    outputSchema: {
      type: "object",
      description: "Copied from the pjm-nowcast OpenAPI load/weather-fit schema.",
      properties: {
        expectedMw: { type: ["number", "null"] },
        bandLowMw: { type: ["number", "null"] },
        bandHighMw: { type: ["number", "null"] },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_load_outlook_card",
    title: "PJM load outlook card",
    description: `Use this when you need the PJM load outlook card: surprise tails, outages, fuel-mix stress, and STEO. ${paidBlurb("0.25")} Example: {}.`,
    inputSchema: NOTE_SCHEMA,
    outputSchema: {
      type: "object",
      description: "Copied from the pjm-nowcast OpenAPI load/outlook-card schema.",
      properties: {
        counts: { type: "object" },
        outage: { type: "object" },
        steo: { type: ["object", "null"] },
      },
      additionalProperties: true,
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "pjm_weather_hourly",
    title: "PJM weather hourly",
    description: `Use this when you need hourly temperature, HDD, and CDD for one PJM zone. ${paidBlurb("0.05")} Example: {"zone":"RTO","start":"2026-12-28T00:00:00","end":"2026-12-28T06:00:00"}.`,
    inputSchema: {
      type: "object",
      required: ["zone", "start", "end"],
      additionalProperties: false,
      properties: {
        zone: {
          type: "string",
          enum: ["BGE", "PEPCO", "DOM", "PSEG", "JCPL", "RTO"],
          example: "RTO",
        },
        start: { type: "string", example: "2026-12-28T00:00:00" },
        end: { type: "string", example: "2026-12-28T06:00:00" },
      },
    },
    outputSchema: {
      type: "object",
      description: "Copied from the pjm-weather OpenAPI HourlyResponse.",
      required: ["schema_version", "zone", "hours", "disclaimer"],
      properties: {
        zone: { type: "string" },
        hours: { type: "array" },
        disclaimer: { type: "string" },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "gpu_rental_spot",
    title: "GPU rental spot mark",
    description: `Use this when you need the current GPU rental mark in USD per GPU-hour. ${paidBlurb("0.01")} Example: {"gpu":"H100-SXM","pricing":"on_demand"}.`,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        gpu: { type: "string", example: "H100-SXM" },
        pricing: {
          type: "string",
          enum: ["on_demand", "spot"],
          default: "on_demand",
          example: "on_demand",
        },
      },
    },
    outputSchema: {
      type: "object",
      description: "Copied from the ai-compute OpenAPI compute/spot schema.",
      properties: {
        unit: { type: "string" },
        marks: { type: "array" },
        confidence: { type: "object" },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "option_price",
    title: "Option fair value and Greeks",
    description: `Use this when you have spot, strike, rate, and volatility and need fair value with Greeks. Not for inverting a premium (use option_implied_vol). ${paidBlurb("0.01")} Example: {"spot":100,"strike":100,"timeToExpiry":0.25,"rate":0.04,"volatility":0.2,"optionType":"call"}.`,
    inputSchema: {
      type: "object",
      additionalProperties: true,
      required: ["spot", "strike", "rate", "volatility", "optionType"],
      properties: {
        spot: { type: "number", exclusiveMinimum: 0, example: 100 },
        strike: { type: "number", exclusiveMinimum: 0, example: 100 },
        timeToExpiry: { type: "number", minimum: 0, example: 0.25 },
        rate: { type: "number", example: 0.04 },
        volatility: { type: "number", exclusiveMinimum: 0, example: 0.2 },
        optionType: { type: "string", enum: ["call", "put"], example: "call" },
        dividendYield: { type: "number", minimum: 0, default: 0 },
        optionStyle: { type: "string", enum: ["european", "american"] },
        expiration: { type: "string" },
        model: { type: "string", enum: ["bsm", "black76"] },
        greekConvention: { type: "string", enum: ["raw", "trading"] },
        forward: { type: "number", exclusiveMinimum: 0 },
      },
    },
    outputSchema: {
      type: "object",
      description: "Copied from the derivatives-pricer OpenAPI option/price schema.",
      properties: {
        price: { type: "number" },
        greeks: { type: "object" },
      },
    },
    annotations: ANNOTATIONS,
  },
  {
    name: "option_implied_vol",
    title: "Option implied volatility",
    description: `Use this when you have one market premium and need implied volatility plus Greeks. ${paidBlurb("0.03")} Example: {"underlying":100,"strike":100,"timeToExpiry":1,"rate":0.05,"optionType":"call","premium":10.45}.`,
    inputSchema: {
      type: "object",
      additionalProperties: true,
      required: ["underlying", "strike", "rate", "optionType", "premium"],
      properties: {
        underlying: { type: "number", exclusiveMinimum: 0, example: 100 },
        strike: { type: "number", exclusiveMinimum: 0, example: 100 },
        timeToExpiry: { type: "number", minimum: 0, example: 1 },
        rate: { type: "number", example: 0.05 },
        optionType: { type: "string", enum: ["call", "put"], example: "call" },
        premium: { type: "number", minimum: 0, example: 10.45 },
        expiration: { type: "string" },
        optionStyle: { type: "string", enum: ["european", "american"] },
      },
    },
    outputSchema: {
      type: "object",
      description: "Copied from the derivatives-pricer OpenAPI implied-vol schema.",
      properties: {
        impliedVol: { type: "number" },
        greeks: { type: "object" },
        converged: { type: "boolean" },
      },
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
