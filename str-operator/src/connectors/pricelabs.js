import { readSecret } from "../secrets.js";
import { SAMPLE_WEEK_START, addDays, formatDate, formatDollarsCompact, weekDates } from "../engine/dates.js";

export const PRICELABS_SECRET = "PRICELABS_API_KEY";
export const PRICELABS_API_ORIGIN = "https://api.pricelabs.co";
export const PRICELABS_DEFAULT_LISTING_ID = "1419246";
export const PRICELABS_DEFAULT_PMS = "smartbnb";
export const PRICELABS_DEFAULT_BEDROOM_CATEGORY = "3";

export function priceLabsListingId(env = {}) {
  const fromEnv = typeof env.PRICELABS_LISTING_ID === "string"
    ? env.PRICELABS_LISTING_ID.trim()
    : "";
  return fromEnv || PRICELABS_DEFAULT_LISTING_ID;
}

export function priceLabsPms(env = {}) {
  const fromEnv = typeof env.PRICELABS_PMS === "string"
    ? env.PRICELABS_PMS.trim()
    : "";
  return fromEnv || PRICELABS_DEFAULT_PMS;
}

export function priceLabsBedroomCategory(env = {}, bedrooms = 3) {
  const fromEnv = typeof env.PRICELABS_BEDROOM_CATEGORY === "string"
    ? env.PRICELABS_BEDROOM_CATEGORY.trim()
    : "";
  if (fromEnv) return fromEnv;
  if (bedrooms != null && Number.isFinite(Number(bedrooms))) {
    return String(Math.round(Number(bedrooms)));
  }
  return PRICELABS_DEFAULT_BEDROOM_CATEGORY;
}

export function neighborhoodUrl({ listingId, pms }) {
  const url = new URL(`${PRICELABS_API_ORIGIN}/v1/neighborhood_data`);
  url.searchParams.set("listing_id", listingId);
  url.searchParams.set("pms", pms);
  return url.toString();
}

export function listingPricesUrl() {
  return `${PRICELABS_API_ORIGIN}/v1/listing_prices`;
}

function toCents(value) {
  if (value == null || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

function toPct(value) {
  if (value == null || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 10) / 10;
}

function unwrapSeries(series) {
  if (!Array.isArray(series)) return [];
  if (series.length === 1 && Array.isArray(series[0])) return series[0];
  return series;
}

function pickCategory(categoryMap, preferred) {
  if (!categoryMap || typeof categoryMap !== "object") return null;
  if (categoryMap[preferred]) return categoryMap[preferred];
  const keys = Object.keys(categoryMap);
  if (!keys.length) return null;
  return categoryMap[keys[0]];
}

function labelIndex(labels, matcher) {
  if (!Array.isArray(labels)) return -1;
  return labels.findIndex((label) => matcher.test(String(label ?? "")));
}

export function parseNeighborhoodData(raw, { start, end, bedroomCategory = "3" } = {}) {
  const root = raw?.data?.data ?? raw?.data ?? raw;
  if (!root || typeof root !== "object") return { nights: [], listings_used: null, neighborhood_source: null };

  const fpp = root["Future Percentile Prices"];
  const occ = root["Future Occ/New/Canc"];
  const fppCat = pickCategory(fpp?.Category, bedroomCategory);
  const occCat = pickCategory(occ?.Category, bedroomCategory);

  const listingsUsed = Number.isFinite(Number(fppCat?.["Listings Used"]))
    ? Number(fppCat["Listings Used"])
    : (Number.isFinite(Number(root["Listings Used"])) ? Number(root["Listings Used"]) : null);
  const neighborhoodSource = typeof root["Neighborhood Data Source"] === "string"
    ? root["Neighborhood Data Source"]
    : (typeof root.source === "string" ? root.source : null);

  const byDate = new Map();

  if (fppCat && Array.isArray(fppCat.X_values) && Array.isArray(fppCat.Y_values)) {
    const labels = fpp?.Labels ?? [];
    const i25 = labelIndex(labels, /25th/i);
    const i50 = labelIndex(labels, /50th/i);
    const i75 = labelIndex(labels, /75th/i);
    const i90 = labelIndex(labels, /90th/i);
    const iMed = labelIndex(labels, /median\s+booked/i);
    const s25 = i25 >= 0 ? unwrapSeries(fppCat.Y_values[i25]) : [];
    const s50 = i50 >= 0 ? unwrapSeries(fppCat.Y_values[i50]) : [];
    const s75 = i75 >= 0 ? unwrapSeries(fppCat.Y_values[i75]) : [];
    const s90 = i90 >= 0 ? unwrapSeries(fppCat.Y_values[i90]) : [];
    const sMed = iMed >= 0 ? unwrapSeries(fppCat.Y_values[iMed]) : [];

    for (let idx = 0; idx < fppCat.X_values.length; idx += 1) {
      const date = String(fppCat.X_values[idx] ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (start && date < start) continue;
      if (end && date > end) continue;
      byDate.set(date, {
        night: date,
        p25_cents: toCents(s25[idx]),
        p50_cents: toCents(s50[idx]),
        p75_cents: toCents(s75[idx]),
        p90_cents: toCents(s90[idx]),
        median_booked_cents: toCents(sMed[idx]),
        occupancy_pct: null,
        stly_occupancy_pct: null,
        new_bookings_pct: null,
      });
    }
  }

  if (occCat && Array.isArray(occCat.X_values) && Array.isArray(occCat.Y_values)) {
    const labels = occ?.Labels ?? [];
    const iOcc = labelIndex(labels, /^occupancy$/i);
    const iStly = labelIndex(labels, /^occupancy_stly$/i);
    const iNew = labelIndex(labels, /^new bookings$/i);
    const sOcc = iOcc >= 0 ? unwrapSeries(occCat.Y_values[iOcc]) : [];
    const sStly = iStly >= 0 ? unwrapSeries(occCat.Y_values[iStly]) : [];
    const sNew = iNew >= 0 ? unwrapSeries(occCat.Y_values[iNew]) : [];

    for (let idx = 0; idx < occCat.X_values.length; idx += 1) {
      const date = String(occCat.X_values[idx] ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (start && date < start) continue;
      if (end && date > end) continue;
      const existing = byDate.get(date) ?? {
        night: date,
        p25_cents: null,
        p50_cents: null,
        p75_cents: null,
        p90_cents: null,
        median_booked_cents: null,
        occupancy_pct: null,
        stly_occupancy_pct: null,
        new_bookings_pct: null,
      };
      existing.occupancy_pct = toPct(sOcc[idx]);
      existing.stly_occupancy_pct = toPct(sStly[idx]);
      existing.new_bookings_pct = toPct(sNew[idx]);
      byDate.set(date, existing);
    }
  }

  const nights = [...byDate.values()].sort((a, b) => a.night.localeCompare(b.night));
  return { nights, listings_used: listingsUsed, neighborhood_source: neighborhoodSource };
}

export function parseListingPrices(raw, { start, end } = {}) {
  const entries = Array.isArray(raw) ? raw : (Array.isArray(raw?.data) ? raw.data : []);
  const first = entries[0] ?? raw;
  const rows = Array.isArray(first?.data) ? first.data : (Array.isArray(entries) && entries[0]?.date ? entries : []);
  const byDate = new Map();
  for (const row of rows) {
    const date = String(row?.date ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (start && date < start) continue;
    if (end && date > end) continue;
    byDate.set(date, {
      night: date,
      rec_price_cents: toCents(row?.price),
      user_price_cents: toCents(row?.user_price),
      demand_desc: typeof row?.demand_desc === "string" && row.demand_desc.trim()
        ? row.demand_desc.trim()
        : null,
    });
  }
  return byDate;
}

export async function fetchPriceLabsComps({
  env = {},
  start = SAMPLE_WEEK_START,
  end = addDays(SAMPLE_WEEK_START, 6),
  bedrooms = 3,
  fetchImpl = globalThis.fetch,
} = {}) {
  const apiKey = readSecret(env, PRICELABS_SECRET);
  if (!apiKey) {
    return {
      ok: false,
      code: "key_missing",
      error: "PRICELABS_API_KEY is not stored. PriceLabs comps stay off until a key is stored.",
      live: false,
      key_configured: false,
      read_only: true,
    };
  }

  const listingId = priceLabsListingId(env);
  const pms = priceLabsPms(env);
  const bedroomCategory = priceLabsBedroomCategory(env, bedrooms);

  let nbResponse;
  let nbText;
  try {
    nbResponse = await fetchImpl(neighborhoodUrl({ listingId, pms }), {
      method: "GET",
      headers: {
        "X-API-Key": apiKey,
        accept: "application/json",
      },
    });
    nbText = await nbResponse.text();
  } catch {
    return {
      ok: false,
      code: "upstream_unreachable",
      error: "PriceLabs neighborhood data could not be reached.",
      live: false,
      key_configured: true,
      read_only: true,
      listing_id: listingId,
      pms,
      start,
      end,
    };
  }

  if (!nbResponse.ok) {
    return {
      ok: false,
      code: "upstream_error",
      error: `PriceLabs neighborhood data returned HTTP ${nbResponse.status}.`,
      live: false,
      key_configured: true,
      read_only: true,
      listing_id: listingId,
      pms,
      start,
      end,
      http_status: nbResponse.status,
    };
  }

  let nbJson;
  try {
    nbJson = JSON.parse(nbText);
  } catch {
    return {
      ok: false,
      code: "bad_payload",
      error: "PriceLabs neighborhood response was not JSON.",
      live: false,
      key_configured: true,
      read_only: true,
      listing_id: listingId,
      pms,
      start,
      end,
    };
  }

  const parsedNb = parseNeighborhoodData(nbJson, { start, end, bedroomCategory });

  // Read-only price lookup via PriceLabs batch query endpoint (never modifies rates or overrides).
  let priceByDate = new Map();
  let pricesPulled = false;
  try {
    const lpResponse = await fetchImpl(listingPricesUrl(), {
      method: "POST",
      headers: {
        "X-API-Key": apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        listings: [{ id: listingId, pms, dateFrom: start, dateTo: end }],
      }),
    });
    if (lpResponse.ok) {
      const lpJson = JSON.parse(await lpResponse.text());
      priceByDate = parseListingPrices(lpJson, { start, end });
      pricesPulled = priceByDate.size > 0;
    }
  } catch {
    // Non-fatal: neighborhood percentile benchmarks still stand on their own.
  }

  const syncedAt = new Date().toISOString();
  const allDates = new Set([
    ...parsedNb.nights.map((row) => row.night),
    ...priceByDate.keys(),
  ]);
  const nbByDate = new Map(parsedNb.nights.map((row) => [row.night, row]));
  const snapshots = [...allDates]
    .sort((a, b) => a.localeCompare(b))
    .map((night) => {
      const nb = nbByDate.get(night) ?? {};
      const lp = priceByDate.get(night) ?? {};
      return {
        property_id: "breckhaus-aframe",
        night,
        listing_id: listingId,
        pms,
        p25_cents: nb.p25_cents ?? null,
        p50_cents: nb.p50_cents ?? null,
        p75_cents: nb.p75_cents ?? null,
        p90_cents: nb.p90_cents ?? null,
        median_booked_cents: nb.median_booked_cents ?? null,
        rec_price_cents: lp.rec_price_cents ?? null,
        user_price_cents: lp.user_price_cents ?? null,
        occupancy_pct: nb.occupancy_pct ?? null,
        stly_occupancy_pct: nb.stly_occupancy_pct ?? null,
        new_bookings_pct: nb.new_bookings_pct ?? null,
        demand_desc: lp.demand_desc ?? null,
        listings_used: parsedNb.listings_used,
        neighborhood_source: parsedNb.neighborhood_source,
        synced_at: syncedAt,
      };
    });

  return {
    ok: true,
    code: "ok",
    live: true,
    key_configured: true,
    read_only: true,
    listing_id: listingId,
    pms,
    bedroom_category: bedroomCategory,
    start,
    end,
    listings_used: parsedNb.listings_used,
    neighborhood_source: parsedNb.neighborhood_source,
    prices_pulled: pricesPulled,
    synced_at: syncedAt,
    snapshots,
  };
}

export async function savePriceLabsSnapshots(store, snapshots) {
  let written = 0;
  for (const row of snapshots) {
    await store.run(
      `INSERT INTO pricelabs_snapshots (
         property_id, night, listing_id, pms,
         p25_cents, p50_cents, p75_cents, p90_cents, median_booked_cents,
         rec_price_cents, user_price_cents,
         occupancy_pct, stly_occupancy_pct, new_bookings_pct, demand_desc,
         listings_used, neighborhood_source, synced_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(property_id, night) DO UPDATE SET
         listing_id = excluded.listing_id,
         pms = excluded.pms,
         p25_cents = excluded.p25_cents,
         p50_cents = excluded.p50_cents,
         p75_cents = excluded.p75_cents,
         p90_cents = excluded.p90_cents,
         median_booked_cents = excluded.median_booked_cents,
         rec_price_cents = excluded.rec_price_cents,
         user_price_cents = excluded.user_price_cents,
         occupancy_pct = excluded.occupancy_pct,
         stly_occupancy_pct = excluded.stly_occupancy_pct,
         new_bookings_pct = excluded.new_bookings_pct,
         demand_desc = excluded.demand_desc,
         listings_used = excluded.listings_used,
         neighborhood_source = excluded.neighborhood_source,
         synced_at = excluded.synced_at`,
      [
        row.property_id,
        row.night,
        row.listing_id,
        row.pms,
        row.p25_cents,
        row.p50_cents,
        row.p75_cents,
        row.p90_cents,
        row.median_booked_cents,
        row.rec_price_cents,
        row.user_price_cents,
        row.occupancy_pct,
        row.stly_occupancy_pct,
        row.new_bookings_pct,
        row.demand_desc,
        row.listings_used,
        row.neighborhood_source,
        row.synced_at,
      ],
    );
    written += 1;
  }
  return written;
}

export async function loadPriceLabsSnapshots(
  store,
  { propertyId = "breckhaus-aframe", start = SAMPLE_WEEK_START, end = addDays(SAMPLE_WEEK_START, 6) } = {},
) {
  return store.all(
    `SELECT * FROM pricelabs_snapshots
     WHERE property_id = ? AND night >= ? AND night <= ?
     ORDER BY night`,
    [propertyId, start, end],
  );
}

export function pricePosition(askingCents, row) {
  if (askingCents == null || !row) return "unknown";
  if (row.p25_cents != null && askingCents < row.p25_cents) return "below_p25";
  if (row.p50_cents != null && askingCents <= row.p50_cents) return "p25_to_p50";
  if (row.p75_cents != null && askingCents <= row.p75_cents) return "p50_to_p75";
  if (row.p75_cents != null && askingCents > row.p75_cents) return "above_p75";
  return "unknown";
}

function avg(numbers) {
  const valid = numbers.filter((n) => n != null && Number.isFinite(n));
  if (!valid.length) return null;
  return valid.reduce((sum, n) => sum + n, 0) / valid.length;
}

function signedDollars(cents) {
  if (cents == null) return null;
  const prefix = cents > 0 ? "+" : (cents < 0 ? "-" : "");
  return `${prefix}${formatDollarsCompact(Math.abs(cents))}`;
}

export function buildPriceLabsSummary(snapshots = [], nights = []) {
  if (!snapshots.length) {
    return {
      source: "pricelabs",
      connected: false,
      live: false,
      read_only: true,
      synced_at: null,
      listing_id: null,
      pms: null,
      listings_used: null,
      neighborhood_source: null,
      comps: [],
      by_night: {},
      week_avg: null,
      message: "PriceLabs comp slot has no live sync yet. Store PRICELABS_API_KEY and sync to pull nearby 3BR percentiles and occupancy.",
    };
  }

  const nightByDate = new Map(nights.map((night) => [night.night, night]));
  const comps = snapshots.map((row) => {
    const owner = nightByDate.get(row.night) ?? null;
    const askingCents = owner?.asking_cents ?? null;
    const deltaVsP50 = askingCents != null && row.p50_cents != null ? askingCents - row.p50_cents : null;
    const deltaVsP50Pct = deltaVsP50 != null && row.p50_cents > 0
      ? Math.round((deltaVsP50 / row.p50_cents) * 100)
      : null;
    const deltaVsBooked = askingCents != null && row.median_booked_cents != null
      ? askingCents - row.median_booked_cents
      : null;
    const deltaVsRec = askingCents != null && row.rec_price_cents != null
      ? askingCents - row.rec_price_cents
      : null;
    return {
      night: row.night,
      date_label: formatDate(row.night),
      status: owner?.status ?? "unknown",
      asking_cents: askingCents,
      asking_label: askingCents == null ? null : formatDollarsCompact(askingCents),
      p25_cents: row.p25_cents,
      p50_cents: row.p50_cents,
      p75_cents: row.p75_cents,
      p90_cents: row.p90_cents,
      median_booked_cents: row.median_booked_cents,
      rec_price_cents: row.rec_price_cents,
      user_price_cents: row.user_price_cents,
      occupancy_pct: row.occupancy_pct,
      stly_occupancy_pct: row.stly_occupancy_pct,
      new_bookings_pct: row.new_bookings_pct,
      demand_desc: row.demand_desc,
      delta_vs_p50_cents: deltaVsP50,
      delta_vs_p50_label: signedDollars(deltaVsP50),
      delta_vs_p50_pct: deltaVsP50Pct,
      delta_vs_booked_cents: deltaVsBooked,
      delta_vs_booked_label: signedDollars(deltaVsBooked),
      delta_vs_rec_cents: deltaVsRec,
      delta_vs_rec_label: signedDollars(deltaVsRec),
      position: pricePosition(askingCents, row),
    };
  });

  const openComps = comps.filter((row) => row.status === "open");
  const scope = openComps.length ? openComps : comps;
  const avgAsk = avg(scope.map((row) => row.asking_cents));
  const avgP50 = avg(scope.map((row) => row.p50_cents));
  const avgP75 = avg(scope.map((row) => row.p75_cents));
  const avgBooked = avg(scope.map((row) => row.median_booked_cents));
  const avgRec = avg(scope.map((row) => row.rec_price_cents));
  const avgOcc = avg(scope.map((row) => row.occupancy_pct));
  const avgStly = avg(scope.map((row) => row.stly_occupancy_pct));
  const avgDeltaP50 = avgAsk != null && avgP50 != null ? Math.round(avgAsk - avgP50) : null;
  const avgOccDelta = avgOcc != null && avgStly != null ? Math.round((avgOcc - avgStly) * 10) / 10 : null;

  const first = snapshots[0];
  const weekAvg = {
    scope: openComps.length ? "open_nights" : "all_nights",
    nights: scope.length,
    asking_cents: avgAsk == null ? null : Math.round(avgAsk),
    p50_cents: avgP50 == null ? null : Math.round(avgP50),
    p75_cents: avgP75 == null ? null : Math.round(avgP75),
    median_booked_cents: avgBooked == null ? null : Math.round(avgBooked),
    rec_price_cents: avgRec == null ? null : Math.round(avgRec),
    occupancy_pct: avgOcc == null ? null : Math.round(avgOcc * 10) / 10,
    stly_occupancy_pct: avgStly == null ? null : Math.round(avgStly * 10) / 10,
    occupancy_vs_stly_pts: avgOccDelta,
    delta_vs_p50_cents: avgDeltaP50,
    delta_vs_p50_label: signedDollars(avgDeltaP50),
    open_above_p75: openComps.filter((row) => row.position === "above_p75").length,
    open_below_p25: openComps.filter((row) => row.position === "below_p25").length,
  };

  const parts = [];
  if (first.listings_used != null) parts.push(`${first.listings_used} nearby 3BR comps`);
  if (weekAvg.asking_cents != null && weekAvg.p50_cents != null) {
    parts.push(`open avg ${formatDollarsCompact(weekAvg.asking_cents)} vs ${formatDollarsCompact(weekAvg.p50_cents)} P50 (${weekAvg.delta_vs_p50_label})`);
  } else if (weekAvg.p50_cents != null) {
    parts.push(`P50 avg ${formatDollarsCompact(weekAvg.p50_cents)}`);
  }
  if (weekAvg.occupancy_pct != null) {
    const stlyText = weekAvg.stly_occupancy_pct != null ? ` vs ${Math.round(weekAvg.stly_occupancy_pct)}% STLY` : "";
    parts.push(`${Math.round(weekAvg.occupancy_pct)}% mkt occ${stlyText}`);
  }

  return {
    source: "pricelabs",
    connected: true,
    live: true,
    read_only: true,
    synced_at: first.synced_at,
    listing_id: first.listing_id,
    pms: first.pms,
    listings_used: first.listings_used,
    neighborhood_source: first.neighborhood_source,
    comps,
    by_night: Object.fromEntries(comps.map((row) => [row.night, row])),
    week_avg: weekAvg,
    message: `PriceLabs live read-only (${parts.join(" · ")}).`,
  };
}

export async function syncPriceLabsComps({
  store,
  env = {},
  week = weekDates(),
  bedrooms = 3,
  fetchImpl = globalThis.fetch,
} = {}) {
  const start = week[0];
  const end = week[week.length - 1];
  const pulled = await fetchPriceLabsComps({ env, start, end, bedrooms, fetchImpl });

  if (!pulled.ok) {
    await store.run(
      `INSERT INTO sync_events (
         id, property_id, vendor, week_start, week_end, ok, written,
         open_count, booked_count, transitions_json, summary, created_at
       ) VALUES (?, 'breckhaus-aframe', 'pricelabs', ?, ?, 0, 0, NULL, NULL, '[]', ?, ?)`,
      [
        `sync-pl-${crypto.randomUUID()}`,
        start,
        end,
        pulled.error || "PriceLabs sync failed.",
        new Date().toISOString(),
      ],
    );
    return {
      ...pulled,
      written: 0,
      vendor: "pricelabs",
      status: pulled.key_configured ? "error" : "disconnected",
    };
  }

  const written = await savePriceLabsSnapshots(store, pulled.snapshots);
  await store.run(
    `UPDATE connector_slots
     SET status = ?, instructions = ?
     WHERE vendor = 'pricelabs'`,
    [
      "connected",
      "Read-only PriceLabs comps connector. Uses your PRICELABS_API_KEY to pull nearby 3BR percentiles, market occupancy, and recommended prices. Never pushes rates or overrides.",
    ],
  );
  const summaryText = `Pulled ${written} PriceLabs comp nights (${pulled.listings_used ?? "?"} nearby listings${pulled.prices_pulled ? ", with rec prices" : ""}).`;
  await store.run(
    `INSERT INTO sync_events (
       id, property_id, vendor, week_start, week_end, ok, written,
       open_count, booked_count, transitions_json, summary, created_at
     ) VALUES (?, 'breckhaus-aframe', 'pricelabs', ?, ?, 1, ?, NULL, NULL, '[]', ?, ?)`,
    [
      `sync-pl-${crypto.randomUUID()}`,
      start,
      end,
      written,
      summaryText,
      pulled.synced_at,
    ],
  );

  return {
    ...pulled,
    written,
    vendor: "pricelabs",
    status: "connected",
    summary: summaryText,
  };
}
