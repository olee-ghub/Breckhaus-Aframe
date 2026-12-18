// Thin read-only PriceLabs HTTP connector.
// Pure parsing/math lives in src/engine/pricelabs.js; SQL persistence lives in src/repo.js.
import { SAMPLE_WEEK_START, addDays, weekDates } from "../engine/dates.js";
import {
  buildPriceLabsSummary,
  mergePriceLabsFeeds,
  parseListingPrices,
  parseNeighborhoodData,
  pricePosition,
} from "../engine/pricelabs.js";
import {
  insertSyncEvent,
  loadPriceLabsSnapshots,
  savePriceLabsSnapshots,
  updateConnectorSlot,
} from "../repo.js";
import { readSecret } from "../secrets.js";

export {
  buildPriceLabsSummary,
  loadPriceLabsSnapshots,
  parseListingPrices,
  parseNeighborhoodData,
  pricePosition,
  savePriceLabsSnapshots,
};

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

export async function fetchPriceLabsComps({
  env = {},
  propertyId = "breckhaus-aframe",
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
  const snapshots = mergePriceLabsFeeds({
    propertyId,
    listingId,
    pms,
    parsedNeighborhood: parsedNb,
    priceByDate,
    syncedAt,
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

export async function syncPriceLabsComps({
  store,
  env = {},
  propertyId = "breckhaus-aframe",
  week = weekDates(),
  bedrooms = 3,
  fetchImpl = globalThis.fetch,
} = {}) {
  const start = week[0];
  const end = week[week.length - 1];
  const pulled = await fetchPriceLabsComps({
    env,
    propertyId,
    start,
    end,
    bedrooms,
    fetchImpl,
  });

  if (!pulled.ok) {
    await insertSyncEvent(store, {
      id: `sync-pl-${crypto.randomUUID()}`,
      property_id: propertyId,
      vendor: "pricelabs",
      week_start: start,
      week_end: end,
      ok: false,
      written: 0,
      summary: pulled.error || "PriceLabs sync failed.",
      created_at: new Date().toISOString(),
    });
    return {
      ...pulled,
      written: 0,
      vendor: "pricelabs",
      status: pulled.key_configured ? "error" : "disconnected",
    };
  }

  const written = await savePriceLabsSnapshots(store, pulled.snapshots);
  await updateConnectorSlot(store, {
    vendor: "pricelabs",
    status: "connected",
    instructions:
      "Read-only PriceLabs comps connector. Uses your PRICELABS_API_KEY to pull nearby 3BR percentiles, market occupancy, and recommended prices. Never pushes rates or overrides.",
  });
  const summaryText = `Pulled ${written} PriceLabs comp nights (${pulled.listings_used ?? "?"} nearby listings${pulled.prices_pulled ? ", with rec prices" : ""}).`;
  await insertSyncEvent(store, {
    id: `sync-pl-${crypto.randomUUID()}`,
    property_id: propertyId,
    vendor: "pricelabs",
    week_start: start,
    week_end: end,
    ok: true,
    written,
    summary: summaryText,
    created_at: pulled.synced_at,
  });

  return {
    ...pulled,
    written,
    vendor: "pricelabs",
    status: "connected",
    summary: summaryText,
  };
}
