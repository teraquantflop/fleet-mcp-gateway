export const GPU_NAMES = [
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
];

export const WEATHER_ZONES = ["BGE", "PEPCO", "DOM", "PSEG", "JCPL", "RTO"];

export const EAST_SUBREGIONS = ["AE", "BC", "DPL", "DOM", "JC", "PE", "PEP", "PS", "RECO"];
export const WEST_SUBREGIONS = ["AEP", "AP", "ATSI", "CE", "DAY", "DEOK", "DUQ", "EKPC", "PN"];
export const ALL_SUBREGIONS = [...EAST_SUBREGIONS, ...WEST_SUBREGIONS];

function finiteNumbers(values) {
  return values.filter((v) => typeof v === "number" && Number.isFinite(v));
}

export function seriesSummary(values, { peakAt } = {}) {
  const nums = finiteNumbers(values);
  if (!nums.length) {
    return {
      first: null,
      last: null,
      change: null,
      changePct: null,
      min: null,
      max: null,
      mean: null,
      ...(peakAt !== undefined ? { peakAt: null } : {}),
    };
  }
  const first = nums[0];
  const last = nums[nums.length - 1];
  const change = last - first;
  const changePct = first === 0 ? null : (change / first) * 100;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const out = { first, last, change, changePct, min, max, mean };
  if (peakAt !== undefined) out.peakAt = peakAt;
  return out;
}

export function thinEvenly(points, maxPoints) {
  if (!Array.isArray(points) || !maxPoints || points.length <= maxPoints) return points;
  if (maxPoints === 1) return [points[points.length - 1]];
  const out = [];
  const last = points.length - 1;
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.round((i * last) / (maxPoints - 1));
    if (!out.length || out[out.length - 1] !== points[idx]) out.push(points[idx]);
  }
  return out;
}

export function withGpuHistorySummary(body, maxPoints) {
  const points = Array.isArray(body?.points) ? body.points : [];
  const marks = points.map((p) => p?.mark);
  const summary = {
    points: finiteNumbers(marks).length,
    ...seriesSummary(marks),
  };
  const thinned = maxPoints ? thinEvenly(points, maxPoints) : points;
  return { ...body, summary, points: thinned };
}

function selectedCodes(subregions) {
  if (!subregions || subregions === "all") return ALL_SUBREGIONS;
  if (Array.isArray(subregions)) return subregions;
  return ALL_SUBREGIONS;
}

function sumOrNull(mw, codes) {
  let total = 0;
  for (const code of codes) {
    const value = mw?.[code];
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    total += value;
  }
  return total;
}

function hourValue(hour, group, codes) {
  if (group === "total") return { TOTAL: sumOrNull(hour.mw, ALL_SUBREGIONS) };
  if (group === "east_west") {
    return {
      EAST: sumOrNull(hour.mw, EAST_SUBREGIONS),
      WEST: sumOrNull(hour.mw, WEST_SUBREGIONS),
    };
  }
  const mw = {};
  for (const code of codes) mw[code] = hour.mw?.[code] ?? null;
  return mw;
}

function etDateKey(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function coverageOf(hours, expectedHours) {
  const returnedHours = hours.length;
  return {
    expectedHours,
    returnedHours,
    missingHours: Math.max(0, expectedHours - returnedHours),
  };
}

function summarizeGroups(rows, keys) {
  const summary = {};
  for (const key of keys) {
    const values = rows.map((row) => row.mw?.[key]);
    let peakAt = null;
    let peak = -Infinity;
    for (const row of rows) {
      const v = row.mw?.[key];
      if (typeof v === "number" && v > peak) {
        peak = v;
        peakAt = row.t || row.date || null;
      }
    }
    summary[key] = seriesSummary(values, { peakAt });
  }
  return summary;
}

export function shapeLoadHistory(upstream, args = {}) {
  const group = args.group || "subregion";
  const interval = args.interval || "hour";
  const maxPoints = args.maxPoints || 336;
  const codes = selectedCodes(args.subregions);
  const hours = Array.isArray(upstream?.hours) ? upstream.hours : [];
  const expectedHours = hours.length
    ? Math.max(
        hours.length,
        Math.round(
          (Date.parse(hours[hours.length - 1]?.t) - Date.parse(hours[0]?.t)) / 3_600_000,
        ) + 1,
      )
    : (args.days || 7) * 24;

  let rows = hours.map((hour) => ({
    t: hour.t,
    period: hour.period,
    hourEnding: hour.hourEnding,
    mw: hourValue(hour, group, codes),
  }));

  if (interval === "day") {
    const buckets = new Map();
    for (const row of rows) {
      const key = etDateKey(row.t);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(row);
    }
    rows = [...buckets.entries()].map(([date, items]) => {
      const mw = {};
      const keys = Object.keys(items[0].mw);
      for (const k of keys) {
        const vals = items.map((item) => item.mw[k]).filter((v) => typeof v === "number");
        mw[k] = vals.length
          ? {
              mean: vals.reduce((a, b) => a + b, 0) / vals.length,
              min: Math.min(...vals),
              max: Math.max(...vals),
              mwh: vals.reduce((a, b) => a + b, 0),
            }
          : null;
      }
      return { date, mw };
    });
  }

  const truncated = rows.length > maxPoints;
  const kept = truncated ? rows.slice(rows.length - maxPoints) : rows;
  const summaryKeys =
    group === "total" ? ["TOTAL"] : group === "east_west" ? ["EAST", "WEST"] : codes;
  const summarySource =
    interval === "day"
      ? kept.map((row) => ({
          t: row.date,
          mw: Object.fromEntries(
            Object.entries(row.mw).map(([k, v]) => [k, v && typeof v === "object" ? v.mean : v]),
          ),
        }))
      : kept;

  return {
    unit: "MW",
    asOf: upstream?.asOf ?? null,
    dataLagMinutes: upstream?.dataLagMinutes ?? null,
    preliminary: upstream?.preliminary ?? true,
    revised: upstream?.revised ?? false,
    window: upstream?.window ?? null,
    group,
    interval,
    coverage: coverageOf(hours, expectedHours),
    summary: summarizeGroups(summarySource, summaryKeys),
    hours: kept,
    truncated,
    credit: upstream?.credit,
    disclaimer: upstream?.disclaimer,
  };
}
