export const PROMPTS = [
  {
    name: "which_tool",
    title: "Which tool answers which question",
    description:
      "Maps a PJM load, weather, GPU, or option question to the matching fleet-mcp-gateway tool, including free versus paid.",
    arguments: [
      {
        name: "question",
        description: "The question to route, for example current PJM load versus forecast.",
        required: false,
      },
    ],
  },
  {
    name: "try_free_then_pay",
    title: "Try free tools, then pay",
    description:
      "Walks through fleet_catalog, one free starter tool, and an unpaid paid-tool challenge without spending.",
    arguments: [],
  },
];

const GUIDE = `Which tool answers which question:
- List tools, prices, zones, GPUs, samples, freshness: fleet_catalog (free).
- PJM load versus the day-ahead forecast: pjm_load_regime (free). Newest hour surprise: pjm_load_surprise (paid).
- Past hourly PJM demand by EIA-930 subregion: pjm_load_hourly_history (paid).
- Current weather across zones: pjm_weather_now (free). Hourly series: pjm_weather_hourly (paid).
- Load slope versus temperature: pjm_weather_load_sensitivity (free). Expected load with a 90% band: pjm_load_weather_fit (paid).
- Tails, outages, fuel stress: pjm_load_outlook_card (paid).
- Current GPU rental mark: gpu_rental_spot (paid). Past hourly GPU marks: gpu_price_history (paid).
- Option fair value: option_price (paid). Implied vol from a premium: option_implied_vol (paid).
Paid tools return isError with live x402 accepts until _meta["x402/payment"] is supplied.`;

export function listPrompts() {
  return PROMPTS.map((prompt) => ({
    name: prompt.name,
    title: prompt.title,
    description: prompt.description,
    arguments: prompt.arguments,
  }));
}

export function getPrompt(name, args = {}) {
  const prompt = PROMPTS.find((item) => item.name === name);
  if (!prompt) return null;
  if (name === "which_tool") {
    const question = typeof args.question === "string" ? args.question.trim() : "";
    const text = question ? `${GUIDE}\n\nQuestion: ${question}` : GUIDE;
    return {
      description: prompt.description,
      messages: [{ role: "user", content: { type: "text", text } }],
    };
  }
  return {
    description: prompt.description,
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: "Call fleet_catalog, then pjm_load_regime, then an unpaid gpu_rental_spot call to read the x402 terms. Do not pay unless the operator asked to spend.",
        },
      },
    ],
  };
}
