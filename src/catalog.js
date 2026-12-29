import {
  CATALOG_CACHE_TTL_MS,
  CATALOG_FETCH_TIMEOUT_MS,
} from "./config.js";
import { GPU_NAMES, WEATHER_ZONES } from "./history.js";
import { allowlist } from "./upstream.js";

const cache = new Map();

export function resetCatalogCache() {
  cache.clear();
}

const SAMPLE_READS = [
  {
    key: "pjm-nowcast",
    service: "pjm-nowcast",
    path: "/v1/demo/sample",
  },
  {
    key: "pjm-weather",
    service: "pjm-weather",
    path: "/v1/demo/sample",
  },
  {
    key: "ai-compute",
    service: "ai-compute",
    path: "/v1/demo/sample",
  },
  {
    key: "ai-compute-history",
    service: "ai-compute",
    path: "/examples/history",
  },
  {
    key: "derivatives-pricer",
    service: "derivatives-pricer",
    path: "/v1/demo/option-price",
  },
];

const FRESHNESS_READS = [
  {
    key: "pjm-nowcast",
    service: "pjm-nowcast",
    path: "/v1/load/summary",
    pick: (json) => ({
      asOf: json?.asOf ?? null,
      dataLagMinutes: json?.dataLagMinutes ?? null,
      stale: typeof json?.dataLagMinutes === "number" ? json.dataLagMinutes > 240 : null,
    }),
  },
  {
    key: "pjm-nowcast-subregion",
    service: "pjm-nowcast",
    path: "/health",
    pick: (json) => ({
      asOf: json?.eiaSeries?.series?.subregion?.latest ?? null,
      ageSeconds: json?.eiaSeries?.series?.subregion?.ageSeconds ?? null,
      stale: json?.eiaSeries?.series?.subregion?.stale ?? null,
    }),
  },
  {
    key: "pjm-weather",
    service: "pjm-weather",
    path: "/v1/weather/now",
    pick: (json) => ({
      asOf: json?.as_of_et ?? null,
      stale: null,
    }),
  },
  {
    key: "ai-compute",
    service: "ai-compute",
    path: "/health",
    pick: (json) => ({
      asOf: null,
      marks: json?.marks ?? null,
      status: json?.status ?? null,
      stale: json?.status && json.status !== "ok" ? true : false,
    }),
  },
  {
    key: "derivatives-pricer",
    service: "derivatives-pricer",
    path: "/health",
    pick: (json) => ({
      asOf: json?.timestamp ?? null,
      status: json?.status ?? null,
      stale: json?.status && json.status !== "ok" ? true : false,
    }),
  },
];

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  cache.set(key, { value, expires: Date.now() + CATALOG_CACHE_TTL_MS });
}

async function fetchJson(serviceName, path, fetchImpl) {
  const service = allowlist.services[serviceName];
  const url = `${service.origin}${path}`;
  const cacheKey = `GET ${url}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CATALOG_FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "fleet-mcp-gateway/0.1.0 (catalog)",
      },
      signal: controller.signal,
      redirect: "error",
    });
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    const result = {
      ok: response.status === 200 && json && typeof json === "object",
      status: response.status,
      json,
    };
    if (result.ok) cacheSet(cacheKey, result);
    return result;
  } catch (err) {
    return { ok: false, status: 0, json: null, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

export async function catalogExtras({ fetchImpl } = {}) {
  const doFetch = fetchImpl || fetch;
  const samples = {};
  const freshness = {};
  const jobs = [];

  for (const read of SAMPLE_READS) {
    jobs.push(
      fetchJson(read.service, read.path, doFetch).then((result) => {
        samples[read.key] = result.ok
          ? { ok: true, source: `${allowlist.services[read.service].origin}${read.path}`, body: result.json }
          : { ok: false, source: `${allowlist.services[read.service].origin}${read.path}` };
      }),
    );
  }
  for (const read of FRESHNESS_READS) {
    jobs.push(
      fetchJson(read.service, read.path, doFetch).then((result) => {
        freshness[read.key] = result.ok
          ? {
              ok: true,
              source: `${allowlist.services[read.service].origin}${read.path}`,
              ...read.pick(result.json),
            }
          : {
              ok: false,
              source: `${allowlist.services[read.service].origin}${read.path}`,
            };
      }),
    );
  }

  await Promise.allSettled(jobs);
  return {
    zones: WEATHER_ZONES,
    gpus: GPU_NAMES,
    samples,
    freshness,
  };
}
