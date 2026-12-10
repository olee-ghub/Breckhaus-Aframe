export const SECRET_NAMES = [
  "HOSPITABLE_API_KEY",
  "PRICELABS_API_KEY",
];

// Optional env names (not on the secure form). Jobs stub without them.
const PROVIDER_SECRET = {
  cursor: "STR_CURSOR_API_KEY",
  grokbot: "GROKBOT_API_KEY",
  gemini: "GEMINI_API_KEY",
};

const OPTIONAL_CONNECTOR_SECRETS = [
  "TOUCHSTAY_API_KEY",
  "AVALARA_MYLODGETAX_API_KEY",
  "AVALARA_MYLODGETAX_LOCATION_ID",
  "OPEN_METEO_ENABLED",
  "OPENWEATHER_API_KEY",
  "CDOT_COTRIP_API_KEY",
  "AVIATIONSTACK_API_KEY",
  "FLIGHTAWARE_API_KEY",
  "TICKETMASTER_API_KEY",
];

/** Owner-facing bridge checklist: every credential/MCP gap and what it unlocks. */
export const CREDENTIAL_BRIDGE = [
  {
    name: "HOSPITABLE_API_KEY",
    required: true,
    kind: "api_key",
    unlocks: "Read-only calendar sync (open/booked nights) and self-learning open→booked transitions. Never messages or rate writes.",
  },
  {
    name: "PRICELABS_API_KEY",
    required: true,
    kind: "api_key",
    unlocks: "Read-only 3BR comps, P25/P50/P75, occupancy vs STLY, and recommended prices. Never pushes rates.",
  },
  {
    name: "AVALARA_MYLODGETAX_API_KEY",
    required: false,
    kind: "api_key",
    unlocks: "Live daily Avalara MyLodgeTax owner lodging-tax rates for the property address (US). Pair with location id.",
  },
  {
    name: "AVALARA_MYLODGETAX_LOCATION_ID",
    required: false,
    kind: "config",
    unlocks: "Avalara MyLodgeTax location resource id used by ownertaxsummaries / ownertaxdetails.",
  },
  {
    name: "OPEN_METEO_ENABLED",
    required: false,
    kind: "flag",
    unlocks: "Set to 1 to allow keyless Open-Meteo weather hazards on the demand layer (no API key).",
  },
  {
    name: "OPENWEATHER_API_KEY",
    required: false,
    kind: "api_key",
    unlocks: "Optional commercial weather provider if you prefer not to use Open-Meteo.",
  },
  {
    name: "CDOT_COTRIP_API_KEY",
    required: false,
    kind: "api_key",
    unlocks: "Colorado road closures / I-70 and pass status for Summit County demand drafts.",
  },
  {
    name: "AVIATIONSTACK_API_KEY",
    required: false,
    kind: "api_key",
    unlocks: "DEN/ASE flight booking and schedule trends for inbound demand signals.",
  },
  {
    name: "FLIGHTAWARE_API_KEY",
    required: false,
    kind: "api_key",
    unlocks: "Alternate flight-demand feed (FlightAware). Use instead of or beside Aviationstack.",
  },
  {
    name: "TICKETMASTER_API_KEY",
    required: false,
    kind: "api_key",
    unlocks: "Live Ticketmaster Discovery events beyond the bundled GoBreck sample calendar.",
  },
  {
    name: "TOUCHSTAY_API_KEY",
    required: false,
    kind: "api_key",
    unlocks: "Reserved Touchstay guidebook slot (still empty in this pass).",
  },
  {
    name: "PriceLabs-Cortana MCP",
    required: false,
    kind: "mcp",
    unlocks: "Interactive PriceLabs account research in Cursor chat (listings, neighbourhood, nudges). Separate from PRICELABS_API_KEY used by this Worker.",
  },
  {
    name: "Composio / Keenable (optional)",
    required: false,
    kind: "mcp",
    unlocks: "Ad-hoc public web fetch for town tax page spot-checks during research — not required for the operator runtime.",
  },
];

export function readSecret(env, name) {
  const value = env?.[name];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

export function secretPresent(env, name) {
  return readSecret(env, name) != null;
}

export function providerSecret(provider) {
  return PROVIDER_SECRET[provider] ?? null;
}

export function secretStatus(env) {
  return SECRET_NAMES.map((name) => ({
    name,
    configured: secretPresent(env, name),
  }));
}

export function optionalSecretStatus(env) {
  return OPTIONAL_CONNECTOR_SECRETS.map((name) => ({
    name,
    configured: secretPresent(env, name),
  }));
}

export function credentialBridgeStatus(env) {
  return CREDENTIAL_BRIDGE.map((row) => ({
    ...row,
    configured: row.kind === "mcp"
      ? null
      : secretPresent(env, row.name),
  }));
}

export function redact(env, value) {
  let out = String(value ?? "");
  const names = new Set([
    ...SECRET_NAMES,
    ...OPTIONAL_CONNECTOR_SECRETS,
    ...Object.values(PROVIDER_SECRET),
  ]);
  for (const name of names) {
    const secret = readSecret(env, name);
    if (secret) out = out.split(secret).join("[redacted]");
  }
  return out.replace(/\b(sk-[A-Za-z0-9_-]{8,})\b/g, "[redacted]");
}
