// Demand feed connectors: weather, roads, flights, events.
// Sample/stub by default; live pulls when optional keys or public endpoints are enabled.
import { readSecret } from "../secrets.js";

export const OPEN_METEO_ENABLED = "OPEN_METEO_ENABLED"; // "1" to allow keyless Open-Meteo
export const OPENWEATHER_API_KEY = "OPENWEATHER_API_KEY";
export const CDOT_COTRIP_API_KEY = "CDOT_COTRIP_API_KEY";
export const AVIATIONSTACK_API_KEY = "AVIATIONSTACK_API_KEY";
export const FLIGHTAWARE_API_KEY = "FLIGHTAWARE_API_KEY";
export const TICKETMASTER_API_KEY = "TICKETMASTER_API_KEY";

const BRECK_LAT = 39.4817;
const BRECK_LON = -106.0384;

function openMeteoAllowed(env) {
  const flag = readSecret(env, OPEN_METEO_ENABLED);
  return flag === "1" || flag === "true" || flag === "yes";
}

async function fetchOpenMeteo({ fetchImpl, start, end }) {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(BRECK_LAT));
  url.searchParams.set("longitude", String(BRECK_LON));
  url.searchParams.set("daily", "weathercode,precipitation_sum,snowfall_sum,windspeed_10m_max");
  url.searchParams.set("timezone", "America/Denver");
  if (start) url.searchParams.set("start_date", start);
  if (end) url.searchParams.set("end_date", end);
  const response = await fetchImpl(url.toString(), { method: "GET", headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`Open-Meteo HTTP ${response.status}`);
  return response.json();
}

function hazardsFromOpenMeteo(payload) {
  const daily = payload?.daily;
  if (!daily?.time?.length) return { hazards: [], items: [] };
  const hazards = [];
  const items = [];
  for (let i = 0; i < daily.time.length; i += 1) {
    const night = daily.time[i];
    const snow = Number(daily.snowfall_sum?.[i] ?? 0);
    const wind = Number(daily.windspeed_10m_max?.[i] ?? 0);
    const precip = Number(daily.precipitation_sum?.[i] ?? 0);
    items.push({ night, snow_cm: snow, wind_kmh: wind, precip_mm: precip });
    if (snow >= 15 || wind >= 60 || precip >= 25) {
      hazards.push({
        id: `ometeo-${night}`,
        code: snow >= 15 ? "heavy_snow" : wind >= 60 ? "high_wind" : "heavy_precip",
        label: snow >= 15 ? `Heavy snow ${night}` : wind >= 60 ? `High wind ${night}` : `Heavy precip ${night}`,
        detail: `Open-Meteo: snow ${snow} cm, wind ${wind} km/h, precip ${precip} mm.`,
        severity: snow >= 25 || wind >= 80 ? "high" : "medium",
        nights: [night],
        recommendation: "min_stay",
      });
    }
  }
  return { hazards, items };
}

/**
 * Assemble demand feeds for the week. Never writes calendars or prices.
 */
export async function loadDemandFeeds({
  env = {},
  week = [],
  fetchImpl = globalThis.fetch,
  allowLive = false,
} = {}) {
  const start = week[0] ?? null;
  const end = week[week.length - 1] ?? null;
  const feeds = {
    events: {
      connected: false,
      provider: readSecret(env, TICKETMASTER_API_KEY) ? "ticketmaster" : "sample_gobreck",
      items: [],
      message: readSecret(env, TICKETMASTER_API_KEY)
        ? "Ticketmaster key stored — live Discovery pull not wired in this pass; sample GoBreck events still drive the week."
        : "Using bundled GoBreck sample events. Store TICKETMASTER_API_KEY to unlock Discovery API events.",
    },
    weather: {
      connected: false,
      provider: "open_meteo",
      summary: "Weather feed idle. Set OPEN_METEO_ENABLED=1 (keyless) or OPENWEATHER_API_KEY.",
      hazards: [],
      items: [],
    },
    roads: {
      connected: false,
      provider: "cdot_cotrip",
      summary: readSecret(env, CDOT_COTRIP_API_KEY)
        ? "CDOT key stored — live COtrip pull not fully wired; treat road advice as manual until enabled."
        : "No CDOT_COTRIP_API_KEY. Road closures stay manual / sample.",
      closures: [],
      items: [],
    },
    flights: {
      connected: false,
      provider: readSecret(env, FLIGHTAWARE_API_KEY)
        ? "flightaware"
        : (readSecret(env, AVIATIONSTACK_API_KEY) ? "aviationstack" : "flight_trends"),
      summary: (readSecret(env, FLIGHTAWARE_API_KEY) || readSecret(env, AVIATIONSTACK_API_KEY))
        ? "Flight API key stored — inbound DEN/ASE trend pull not fully wired; no auto trend yet."
        : "Store AVIATIONSTACK_API_KEY or FLIGHTAWARE_API_KEY for DEN/ASE booking trends.",
      trend: null,
      items: [],
    },
  };

  if (!allowLive) return feeds;

  if (openMeteoAllowed(env) || readSecret(env, OPENWEATHER_API_KEY)) {
    try {
      if (openMeteoAllowed(env)) {
        const payload = await fetchOpenMeteo({ fetchImpl, start, end });
        const parsed = hazardsFromOpenMeteo(payload);
        feeds.weather = {
          connected: true,
          provider: "open_meteo",
          summary: parsed.hazards.length
            ? `${parsed.hazards.length} weather hazard${parsed.hazards.length === 1 ? "" : "s"} in window`
            : "Open-Meteo connected — no hazard thresholds hit",
          hazards: parsed.hazards,
          items: parsed.items,
        };
      } else {
        feeds.weather.summary = "OPENWEATHER_API_KEY stored — prefer OPEN_METEO_ENABLED=1 for keyless mountain forecast in this build.";
      }
    } catch (error) {
      feeds.weather = {
        connected: false,
        provider: "open_meteo",
        summary: `Weather pull failed: ${String(error?.message || error).slice(0, 120)}`,
        hazards: [],
        items: [],
      };
    }
  }

  return feeds;
}

export function demandFeedCredentialStatus(env = {}) {
  return [
    {
      name: OPEN_METEO_ENABLED,
      configured: openMeteoAllowed(env),
      unlocks: "Keyless Open-Meteo daily forecast + hazard flags for Summit County",
    },
    {
      name: OPENWEATHER_API_KEY,
      configured: Boolean(readSecret(env, OPENWEATHER_API_KEY)),
      unlocks: "Alternate commercial weather API (optional if Open-Meteo enabled)",
    },
    {
      name: CDOT_COTRIP_API_KEY,
      configured: Boolean(readSecret(env, CDOT_COTRIP_API_KEY)),
      unlocks: "Colorado road closures / mountain pass status (COtrip)",
    },
    {
      name: AVIATIONSTACK_API_KEY,
      configured: Boolean(readSecret(env, AVIATIONSTACK_API_KEY)),
      unlocks: "DEN/ASE flight schedule & booking-volume trends",
    },
    {
      name: FLIGHTAWARE_API_KEY,
      configured: Boolean(readSecret(env, FLIGHTAWARE_API_KEY)),
      unlocks: "FlightAware aeroapi inbound demand trends (alt to Aviationstack)",
    },
    {
      name: TICKETMASTER_API_KEY,
      configured: Boolean(readSecret(env, TICKETMASTER_API_KEY)),
      unlocks: "Ticketmaster Discovery events beyond bundled GoBreck samples",
    },
  ];
}
