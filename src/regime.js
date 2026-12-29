export function regimeStateFromZ(z) {
  if (z === null || z === undefined || !Number.isFinite(Number(z))) {
    return {
      label: "unknown",
      direction: "unknown",
      z: z ?? null,
      view: "regime view unavailable until z is defined",
    };
  }
  const value = Number(z);
  const abs = Math.abs(value);
  let label;
  if (abs < 1) label = "normal";
  else if (abs < 2) label = "elevated";
  else if (abs < 3) label = "tail (2 sigma)";
  else if (abs < 4) label = "tail (3 sigma)";
  else label = "extreme (4 sigma)";

  let direction = "at the day-ahead forecast";
  if (value > 0) direction = "above the day-ahead forecast";
  if (value < 0) direction = "below the day-ahead forecast";

  return {
    label,
    direction,
    z: value,
    view: `regime state ${label}, ${direction}`,
  };
}

export function withRegimeState(body) {
  const out = body && typeof body === "object" && !Array.isArray(body) ? { ...body } : { value: body };
  out.regimeState = regimeStateFromZ(out.z);
  return out;
}
