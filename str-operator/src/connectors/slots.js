import { readSecret } from "../secrets.js";
import { HOSPITABLE_SECRET } from "./hospitable.js";

export const CONNECTORS = [
  {
    vendor: "hospitable",
    secret: HOSPITABLE_SECRET,
    instructions:
      "Read-only Hospitable calendar connector. Store your own HOSPITABLE_API_KEY, then use Sync calendar or refresh the weekly plan. This tool pulls open and booked nights only. It does not send guest messages, change rates, or write the calendar.",
  },
  {
    vendor: "pricelabs",
    secret: "PRICELABS_API_KEY",
    instructions:
      "PriceLabs is the comp slot. It stays empty in this pass. No live call is made, even if a key is already stored. Pricing suggestions are read-only later, and this tool never sets a rate.",
  },
  {
    vendor: "touchstay",
    secret: "TOUCHSTAY_API_KEY",
    instructions:
      "Touchstay stays empty in this pass. Guidebook content is not pulled. You will connect your own key later.",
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

export function priceLabsComps() {
  return {
    source: "pricelabs",
    connected: false,
    live: false,
    comps: [],
    message: "PriceLabs comp slot is empty. No live connector is built.",
  };
}
