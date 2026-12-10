// Avalara MyLodgeTax connector — read-only owner tax rates.
// Partner API: GET /v1/locations/{locationid}/ownertaxsummaries|ownertaxdetails
import { normalizeAvalaraTaxPayload } from "../engine/tax.js";
import { readSecret } from "../secrets.js";

export const AVALARA_API_KEY = "AVALARA_MYLODGETAX_API_KEY";
export const AVALARA_LOCATION_ID = "AVALARA_MYLODGETAX_LOCATION_ID";
export const AVALARA_BASE_URL = "https://api.mylodgetax.avalara.com";

export function avalaraConfigured(env) {
  return Boolean(readSecret(env, AVALARA_API_KEY) && readSecret(env, AVALARA_LOCATION_ID));
}

/**
 * Pull owner tax summary for a location. Stubs disconnected when keys are missing.
 * Never files returns or remits.
 */
export async function fetchAvalaraOwnerTax({
  env = {},
  marketplace = "direct",
  fetchImpl = globalThis.fetch,
} = {}) {
  const apiKey = readSecret(env, AVALARA_API_KEY);
  const locationId = readSecret(env, AVALARA_LOCATION_ID);
  if (!apiKey || !locationId) {
    return {
      connected: false,
      location_id: locationId,
      marketplace,
      stack: null,
      message: "Avalara MyLodgeTax not configured. Store AVALARA_MYLODGETAX_API_KEY and AVALARA_MYLODGETAX_LOCATION_ID.",
      code: "not_configured",
    };
  }

  const url = new URL(`${AVALARA_BASE_URL}/v1/locations/${encodeURIComponent(locationId)}/ownertaxsummaries`);
  if (marketplace && marketplace !== "direct") {
    url.searchParams.set("marketplace", marketplace);
  }

  try {
    const response = await fetchImpl(url.toString(), {
      method: "GET",
      headers: {
        authorization: `Bearer ${apiKey}`,
        accept: "application/json",
      },
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      return {
        connected: false,
        location_id: locationId,
        marketplace,
        stack: null,
        message: `Avalara MyLodgeTax HTTP ${response.status}`,
        code: "http_error",
        error: text.slice(0, 200),
      };
    }
    const payload = await response.json();
    const stack = normalizeAvalaraTaxPayload(payload, { locationId });
    if (!stack) {
      return {
        connected: false,
        location_id: locationId,
        marketplace,
        stack: null,
        message: "Avalara response missing tax rate fields",
        code: "parse_error",
      };
    }
    return {
      connected: true,
      location_id: locationId,
      marketplace,
      stack,
      message: `Live Avalara owner tax ${stack.total_rate_label}`,
      code: "ok",
    };
  } catch (error) {
    return {
      connected: false,
      location_id: locationId,
      marketplace,
      stack: null,
      message: "Avalara MyLodgeTax request failed",
      code: "network_error",
      error: String(error?.message || error).slice(0, 200),
    };
  }
}
