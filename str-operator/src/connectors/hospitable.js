import { readSecret } from "../secrets.js";
import { SAMPLE_WEEK_START, addDays, weekDates } from "../engine/dates.js";
import { presentCompetitors } from "../engine/similarity.js";
import {
  loadPriceLabsSnapshots,
  recordHospitableSyncOutcomes,
  updateConnectorSlot,
} from "../repo.js";

// Same Breckhaus property UUID the site worker uses for /api/availability.
export const HOSPITABLE_PROPERTY_UUID = "01932fb5-2252-45bd-af66-6bf5baa6fb1c";
export const HOSPITABLE_CALENDAR_ORIGIN = "https://public.api.hospitable.com";
export const HOSPITABLE_MAX_DAYS = 90;
export const HOSPITABLE_SECRET = "HOSPITABLE_API_KEY";

export function hospitablePropertyId(env = {}) {
  const fromEnv = typeof env.HOSPITABLE_PROPERTY_UUID === "string"
    ? env.HOSPITABLE_PROPERTY_UUID.trim()
    : "";
  return fromEnv || HOSPITABLE_PROPERTY_UUID;
}

export function calendarUrl({ propertyId, start, end }) {
  const url = new URL(
    `${HOSPITABLE_CALENDAR_ORIGIN}/v2/properties/${encodeURIComponent(propertyId)}/calendar`,
  );
  url.searchParams.set("start_date", start);
  url.searchParams.set("end_date", end);
  return url.toString();
}

export function parseYmd(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) {
    return null;
  }
  return date;
}

export function rangeInvalid(start, end) {
  const a = parseYmd(start);
  const b = parseYmd(end);
  if (!a || !b) return "start and end must be YYYY-MM-DD";
  if (b < a) return "end must be on or after start";
  const days = Math.round((b - a) / 86400000) + 1;
  if (days > HOSPITABLE_MAX_DAYS) return `range cannot exceed ${HOSPITABLE_MAX_DAYS} days`;
  return null;
}

export function mapCalendarDays(raw) {
  const days = raw?.data?.days ?? [];
  return days.map((day) => {
    const status = day?.status || {};
    const available = Boolean(status.available);
    return {
      date: day.date,
      available,
      reason: status.reason ?? null,
      source_type: status.source_type ?? null,
      min_stay: day.min_stay == null ? null : day.min_stay,
      closed_for_checkin: Boolean(day.closed_for_checkin),
      closed_for_checkout: Boolean(day.closed_for_checkout),
      night_status: available ? "open" : "booked",
    };
  }).filter((day) => parseYmd(day.date));
}

export function daysToOwnerNights(days, { propertyId = "breckhaus-aframe", checked } = {}) {
  const lastChecked = checked
    ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
  return days.map((day) => ({
    property_id: propertyId,
    night: day.date,
    status: day.night_status,
    asking_cents: null,
    source: "hospitable-calendar",
    last_checked: lastChecked,
    available: day.available,
    reason: day.reason,
    source_type: day.source_type,
  }));
}

export async function fetchPropertyCalendar({
  env,
  propertyId = "breckhaus-aframe",
  start = SAMPLE_WEEK_START,
  end = addDays(SAMPLE_WEEK_START, 6),
  fetchImpl = globalThis.fetch,
} = {}) {
  const bad = rangeInvalid(start, end);
  if (bad) {
    return { ok: false, code: "invalid_range", error: bad, live: false };
  }

  const token = readSecret(env, HOSPITABLE_SECRET);
  if (!token) {
    return {
      ok: false,
      code: "key_missing",
      error: "HOSPITABLE_API_KEY is not stored. Calendar stays on the sample nights.",
      live: false,
      key_configured: false,
    };
  }

  const remotePropertyId = hospitablePropertyId(env);
  const url = calendarUrl({ propertyId: remotePropertyId, start, end });
  let upstream;
  let text;
  try {
    upstream = await fetchImpl(url, {
      method: "GET",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
      },
    });
    text = await upstream.text();
  } catch {
    return {
      ok: false,
      code: "upstream_unreachable",
      error: "Hospitable calendar could not be reached.",
      live: false,
      key_configured: true,
      property_id: remotePropertyId,
      start,
      end,
    };
  }

  if (!upstream.ok) {
    return {
      ok: false,
      code: "upstream_error",
      error: `Hospitable calendar returned HTTP ${upstream.status}.`,
      live: false,
      key_configured: true,
      property_id: remotePropertyId,
      start,
      end,
      http_status: upstream.status,
    };
  }

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return {
      ok: false,
      code: "bad_payload",
      error: "Hospitable calendar response was not JSON.",
      live: false,
      key_configured: true,
      property_id: remotePropertyId,
      start,
      end,
    };
  }

  const days = mapCalendarDays(json);
  return {
    ok: true,
    code: "ok",
    live: true,
    key_configured: true,
    read_only: true,
    property_id: remotePropertyId,
    start,
    end,
    days,
    nights: daysToOwnerNights(days, { propertyId }),
  };
}

export async function applyOwnerNights(store, nights) {
  // HARD RULE: calendar sync updates open/booked status only.
  // asking_cents is intentionally NOT overwritten on conflict — never auto-reprice from Hospitable.
  let written = 0;
  for (const night of nights) {
    await store.run(
      `INSERT INTO nights (property_id, night, status, asking_cents, source)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(property_id, night) DO UPDATE SET
         status = excluded.status,
         source = excluded.source`,
      [night.property_id, night.night, night.status, night.asking_cents, night.source],
    );
    written += 1;
  }
  return written;
}

export async function syncOwnerCalendar({
  store,
  env,
  propertyId = "breckhaus-aframe",
  week = weekDates(),
  fetchImpl = globalThis.fetch,
} = {}) {
  const start = week[0];
  const end = week[week.length - 1];
  const pulled = await fetchPropertyCalendar({ env, propertyId, start, end, fetchImpl });
  if (!pulled.ok) {
    return {
      ...pulled,
      written: 0,
      vendor: "hospitable",
      status: pulled.key_configured ? "error" : "disconnected",
    };
  }

  const previousNights = await store.all(
    "SELECT property_id, night, status, asking_cents, source FROM nights WHERE property_id = ? AND night >= ? AND night <= ? ORDER BY night",
    [propertyId, start, end],
  );
  const plRows = await loadPriceLabsSnapshots(store, { propertyId, start, end });
  const priceLabsByNight = Object.fromEntries(plRows.map((row) => [row.night, row]));
  const propertyRow = await store.get("SELECT * FROM properties WHERE id = ?", [propertyId]);
  let presentedCompetitors = [];
  if (propertyRow) {
    const compRows = await store.all(
      "SELECT * FROM competitors WHERE property_id = ? ORDER BY name",
      [propertyRow.id],
    );
    const competitors = [];
    for (const row of compRows) {
      const signals = await store.all(
        "SELECT * FROM comp_nights WHERE competitor_id = ? ORDER BY night",
        [row.id],
      );
      competitors.push({
        ...row,
        amenities: JSON.parse(row.amenities_json),
        nights: signals,
      });
    }
    const subject = { ...propertyRow, amenities: JSON.parse(propertyRow.amenities_json) };
    presentedCompetitors = presentCompetitors(subject, competitors);
  }

  const written = await applyOwnerNights(store, pulled.nights);
  const learning = await recordHospitableSyncOutcomes({
    store,
    propertyId,
    week,
    previousNights,
    nextNights: pulled.nights,
    competitors: presentedCompetitors,
    priceLabsByNight,
  });

  await updateConnectorSlot(store, {
    vendor: "hospitable",
    status: "connected",
    instructions:
      "Read-only Hospitable calendar connector. Uses your HOSPITABLE_API_KEY. Pulls open and booked nights only and feeds the self-learning loop. No guest messages, no rate writes, no calendar writes.",
  });

  return {
    ...pulled,
    written,
    vendor: "hospitable",
    status: "connected",
    open: pulled.nights.filter((night) => night.status === "open").length,
    booked: pulled.nights.filter((night) => night.status === "booked").length,
    learning,
  };
}
