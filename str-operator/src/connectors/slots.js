import { avalaraConfigured } from "./avalara.js";
import { readSecret } from "../secrets.js";

export const CONNECTORS = [
  {
    vendor: "hospitable",
    secret: "HOSPITABLE_API_KEY",
    instructions:
      "Read-only Hospitable calendar connector. Store your own HOSPITABLE_API_KEY, then use Sync calendar or refresh the weekly plan. Pulls open and booked nights only and feeds the self-learning loop. Never sends messages or writes rates.",
  },
  {
    vendor: "pricelabs",
    secret: "PRICELABS_API_KEY",
    instructions:
      "Read-only PriceLabs comps connector. Store PRICELABS_API_KEY, then sync to pull nearby 3BR percentiles (25th/50th/75th/90th), median booked rates, neighborhood occupancy, and recommended prices. Never pushes rates or overrides.",
  },
  {
    vendor: "avalara_mylodgetax",
    secret: "AVALARA_MYLODGETAX_API_KEY",
    instructions:
      "Avalara MyLodgeTax front-runner for US lodging tax. Store AVALARA_MYLODGETAX_API_KEY and AVALARA_MYLODGETAX_LOCATION_ID for daily owner tax rates. Never auto-files or remits — tax drafts stay in the approval queue.",
  },
  {
    vendor: "demand_feeds",
    secret: "OPEN_METEO_ENABLED",
    instructions:
      "Demand layer: set OPEN_METEO_ENABLED=1 for keyless weather; optional CDOT_COTRIP_API_KEY, AVIATIONSTACK_API_KEY / FLIGHTAWARE_API_KEY, TICKETMASTER_API_KEY. Recommendations (min-stay, channel-mix, off-market) require owner Approve.",
  },
  {
    vendor: "touchstay",
    secret: "TOUCHSTAY_API_KEY",
    instructions:
      "Touchstay stays empty in this pass. Guidebook content is not pulled.",
  },
];

export function connectorStatus(env, extras = {}) {
  return CONNECTORS.map((connector) => {
    const keyConfigured = Boolean(readSecret(env, connector.secret));
    if (connector.vendor === "hospitable") {
      const sync = extras.hospitable ?? null;
      const live = Boolean(sync?.ok && sync?.live);
      let status = "disconnected";
      if (keyConfigured && live) status = "connected";
      else if (keyConfigured && sync && !sync.ok) status = "error";
      else if (keyConfigured) status = "ready";
      return {
        vendor: connector.vendor,
        status,
        read_only: true,
        live,
        instructions: connector.instructions,
        key_configured: keyConfigured,
        last_sync: sync
          ? {
              ok: Boolean(sync.ok),
              code: sync.code ?? null,
              start: sync.start ?? null,
              end: sync.end ?? null,
              written: sync.written ?? 0,
              open: sync.open ?? null,
              booked: sync.booked ?? null,
              error: sync.ok ? null : (sync.error ?? null),
            }
          : null,
      };
    }
    if (connector.vendor === "pricelabs") {
      const sync = extras.pricelabs ?? null;
      const live = Boolean((sync?.ok && sync?.live) || sync?.connected);
      let status = "disconnected";
      if (live) status = "connected";
      else if (keyConfigured && sync && sync.ok === false) status = "error";
      else if (keyConfigured) status = "ready";
      return {
        vendor: connector.vendor,
        status,
        read_only: true,
        live,
        instructions: connector.instructions,
        key_configured: keyConfigured,
        last_sync: sync
          ? {
              ok: sync.ok != null ? Boolean(sync.ok) : Boolean(sync.connected),
              code: sync.code ?? (sync.connected ? "ok" : null),
              start: sync.start ?? null,
              end: sync.end ?? null,
              written: sync.written ?? (sync.comps?.length ?? 0),
              listings_used: sync.listings_used ?? null,
              synced_at: sync.synced_at ?? null,
              error: sync.ok === false ? (sync.error ?? null) : null,
            }
          : null,
      };
    }
    if (connector.vendor === "avalara_mylodgetax") {
      const ready = avalaraConfigured(env);
      const sync = extras.avalara ?? null;
      const live = Boolean(sync?.connected);
      let status = "disconnected";
      if (live) status = "connected";
      else if (ready) status = "ready";
      return {
        vendor: connector.vendor,
        status,
        read_only: true,
        live,
        instructions: connector.instructions,
        key_configured: ready,
        last_sync: sync
          ? {
              ok: Boolean(sync.connected),
              code: sync.code ?? null,
              error: sync.connected ? null : (sync.message ?? null),
            }
          : null,
      };
    }
    if (connector.vendor === "demand_feeds") {
      const meteo = Boolean(readSecret(env, "OPEN_METEO_ENABLED"));
      const anyDemandKey = meteo
        || Boolean(readSecret(env, "OPENWEATHER_API_KEY"))
        || Boolean(readSecret(env, "CDOT_COTRIP_API_KEY"))
        || Boolean(readSecret(env, "AVIATIONSTACK_API_KEY"))
        || Boolean(readSecret(env, "FLIGHTAWARE_API_KEY"))
        || Boolean(readSecret(env, "TICKETMASTER_API_KEY"));
      const sync = extras.demand ?? null;
      const live = Boolean(sync?.live);
      let status = "disconnected";
      if (live) status = "connected";
      else if (anyDemandKey) status = "ready";
      return {
        vendor: connector.vendor,
        status,
        read_only: true,
        live,
        instructions: connector.instructions,
        key_configured: anyDemandKey,
        last_sync: null,
      };
    }
    return {
      vendor: connector.vendor,
      status: "disconnected",
      read_only: true,
      live: false,
      instructions: connector.instructions,
      key_configured: keyConfigured,
      last_sync: null,
    };
  });
}

export function priceLabsComps(summary = null) {
  if (summary && summary.connected) return summary;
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
