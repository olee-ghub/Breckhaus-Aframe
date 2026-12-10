// Location profiles drive tax + demand jurisdiction detection per property.
// Pure JavaScript: plain JSON in, plain JSON out. Zero DB/HTTP/Node imports.

export const TAX_REGIMES = {
  us_lodging: "us_lodging",
  spain_tourist_iva: "spain_tourist_iva",
  eu_tourist_vat: "eu_tourist_vat",
  unknown: "unknown",
};

/** Seeded profiles for known properties; extend when adding markets. */
export const PROPERTY_LOCATION_PROFILES = {
  "breckhaus-aframe": {
    property_id: "breckhaus-aframe",
    country: "US",
    country_name: "United States",
    region: "CO",
    region_name: "Colorado",
    locality: "Breckenridge",
    county: "Summit County",
    postal_code: "80424",
    currency: "USD",
    tax_regime: TAX_REGIMES.us_lodging,
    lodging_provider: "avalara_mylodgetax",
    address_line: "Breckenridge, Summit County, CO",
    timezone: "America/Denver",
    demand_market: "summit-county-co",
  },
};

/** Example Spain tourist-rental profile for multi-property readiness (not seeded). */
export const SPAIN_TOURIST_PROFILE_TEMPLATE = {
  country: "ES",
  country_name: "Spain",
  region: null,
  locality: null,
  postal_code: null,
  currency: "EUR",
  tax_regime: TAX_REGIMES.spain_tourist_iva,
  lodging_provider: "manual_iva",
  timezone: "Europe/Madrid",
  demand_market: null,
};

export function normalizeCountry(value) {
  const raw = String(value ?? "").trim().toUpperCase();
  if (!raw) return null;
  if (raw === "USA" || raw === "UNITED STATES" || raw === "US") return "US";
  if (raw === "ESP" || raw === "SPAIN" || raw === "ES") return "ES";
  if (raw.length === 2) return raw;
  return raw.slice(0, 2);
}

export function taxRegimeForCountry(country) {
  const code = normalizeCountry(country);
  if (code === "US") return TAX_REGIMES.us_lodging;
  if (code === "ES") return TAX_REGIMES.spain_tourist_iva;
  if (["DE", "FR", "IT", "PT", "NL", "AT", "BE", "IE"].includes(code)) {
    return TAX_REGIMES.eu_tourist_vat;
  }
  return TAX_REGIMES.unknown;
}

export function lodgingProviderForRegime(regime) {
  if (regime === TAX_REGIMES.us_lodging) return "avalara_mylodgetax";
  if (regime === TAX_REGIMES.spain_tourist_iva) return "manual_iva";
  if (regime === TAX_REGIMES.eu_tourist_vat) return "manual_vat";
  return "manual";
}

/**
 * Resolve a location profile from an explicit profile, property row, or seeded map.
 * Adapts tax regime from country when the profile does not already set one.
 */
export function resolveLocationProfile({
  propertyId = "breckhaus-aframe",
  property = null,
  profile = null,
} = {}) {
  const seeded = PROPERTY_LOCATION_PROFILES[propertyId] ?? null;
  const merged = {
    property_id: propertyId,
    country: "US",
    country_name: "United States",
    region: null,
    region_name: null,
    locality: property?.town ?? null,
    county: null,
    postal_code: null,
    currency: "USD",
    tax_regime: TAX_REGIMES.us_lodging,
    lodging_provider: "avalara_mylodgetax",
    address_line: null,
    timezone: "UTC",
    demand_market: null,
    ...(seeded || {}),
    ...(profile && typeof profile === "object" ? profile : {}),
  };

  if (property?.town && !profile?.locality) merged.locality = property.town;
  if (property?.id) merged.property_id = property.id;

  const country = normalizeCountry(merged.country) || "US";
  merged.country = country;
  if (!profile?.tax_regime && !seeded?.tax_regime) {
    merged.tax_regime = taxRegimeForCountry(country);
  }
  if (!profile?.lodging_provider && !seeded?.lodging_provider) {
    merged.lodging_provider = lodgingProviderForRegime(merged.tax_regime);
  }
  if (!merged.address_line) {
    merged.address_line = [merged.locality, merged.county, merged.region, merged.country]
      .filter(Boolean)
      .join(", ");
  }
  return merged;
}

export function isUsLodgingProfile(profile) {
  return resolveLocationProfile({ profile }).tax_regime === TAX_REGIMES.us_lodging;
}

export function isSpainTouristProfile(profile) {
  return resolveLocationProfile({ profile }).tax_regime === TAX_REGIMES.spain_tourist_iva;
}
