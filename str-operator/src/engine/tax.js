// Lodging tax engine: location-profile → jurisdiction stack + Action Drafts.
// Avalara MyLodgeTax is the front-runner US provider; sample/public fallbacks when no key.
// Pure JavaScript. Never remits tax or writes external systems.
import { actionDraftId, createActionDraft } from "./actions.js";
import {
  TAX_REGIMES,
  isSpainTouristProfile,
  isUsLodgingProfile,
  resolveLocationProfile,
} from "./locationProfile.js";

export const TAX_PROVIDER_AVALARA = "avalara_mylodgetax";
export const TAX_PROVIDER_SAMPLE = "sample_jurisdiction";
export const TAX_PROVIDER_MANUAL_IVA = "manual_iva";

/** Advisory sample stack for Breckenridge town lodging under 30 days. Spot-check before remitting. */
export const SAMPLE_BRECKENRIDGE_STACK = {
  jurisdiction_id: "us-co-summit-breckenridge",
  label: "Town of Breckenridge lodging (stays under 30 days)",
  currency: "USD",
  total_rate_bps: 12275, // 12.275%
  total_rate_label: "12.275%",
  components: [
    { code: "co_state_sales", label: "Colorado state sales tax", rate_bps: 2900, collector: "colorado_dor" },
    { code: "summit_county_sales", label: "Summit County sales tax", rate_bps: 2000, collector: "colorado_dor" },
    { code: "mass_transit", label: "Mass Transportation System", rate_bps: 750, collector: "colorado_dor" },
    { code: "housing_authority", label: "Multi-Jurisdictional Housing Authority", rate_bps: 725, collector: "colorado_dor" },
    { code: "town_sales", label: "Town of Breckenridge sales tax", rate_bps: 2500, collector: "town_breckenridge" },
    { code: "town_accommodation", label: "Town of Breckenridge accommodation tax", rate_bps: 3400, collector: "town_breckenridge" },
  ],
  sources: [
    "https://townofbreckenridge.com/departments/finance/taxes/sales-tax/tax-rates-and-revenue-distributions",
    "https://tax.colorado.gov/sales-use-tax-topics-rooms-accommodations",
  ],
  last_checked: "2026-12-10",
  confidence: "needs_review",
  marketplace_note: "Airbnb/Vrbo may remit state-administered pieces on marketplace bookings; town accommodation often stays host/direct responsibility — confirm per channel.",
};

/** Spain tourist rental IVA (reduced lodging rate) — advisory template. */
export const SAMPLE_SPAIN_TOURIST_IVA = {
  jurisdiction_id: "es-tourist-iva",
  label: "Spain tourist rental IVA (reduced lodging)",
  currency: "EUR",
  total_rate_bps: 1000, // 10%
  total_rate_label: "10%",
  components: [
    { code: "iva_reduced", label: "IVA reducido alojamiento turístico", rate_bps: 1000, collector: "aeat" },
  ],
  sources: [
    "https://sede.agenciatributaria.gob.es/",
  ],
  last_checked: "2026-12-10",
  confidence: "needs_review",
  marketplace_note: "Confirm whether the stay is taxed as lodging services vs exempt arrendamiento; local tourist taxes (tasa turística) may stack by municipality.",
};

/** rate_bps stores percent × 1000 (12.275% → 12275) for integer-safe local stacks. */
export function bpsToPercentLabel(bps) {
  if (bps == null || Number.isNaN(Number(bps))) return null;
  const fixed = (Number(bps) / 1000).toFixed(3).replace(/\.?0+$/, "");
  return `${fixed}%`;
}

export function detectJurisdiction(profileInput) {
  const profile = resolveLocationProfile({
    propertyId: profileInput?.property_id,
    profile: profileInput,
  });

  if (isUsLodgingProfile(profile)) {
    const inBreck = /breckenridge/i.test(String(profile.locality ?? ""));
    return {
      profile,
      regime: TAX_REGIMES.us_lodging,
      provider_preference: TAX_PROVIDER_AVALARA,
      jurisdiction_hint: inBreck
        ? "us-co-summit-breckenridge"
        : `us-${String(profile.region || "xx").toLowerCase()}-local`,
      detection: {
        country: profile.country,
        region: profile.region,
        county: profile.county,
        locality: profile.locality,
        method: "location_profile",
      },
    };
  }

  if (isSpainTouristProfile(profile)) {
    return {
      profile,
      regime: TAX_REGIMES.spain_tourist_iva,
      provider_preference: TAX_PROVIDER_MANUAL_IVA,
      jurisdiction_hint: "es-tourist-iva",
      detection: {
        country: profile.country,
        region: profile.region,
        locality: profile.locality,
        method: "location_profile",
      },
    };
  }

  return {
    profile,
    regime: profile.tax_regime || TAX_REGIMES.unknown,
    provider_preference: profile.lodging_provider || "manual",
    jurisdiction_hint: null,
    detection: {
      country: profile.country,
      method: "location_profile",
    },
  };
}

function sampleStackForDetection(detection) {
  if (detection.regime === TAX_REGIMES.spain_tourist_iva) return SAMPLE_SPAIN_TOURIST_IVA;
  if (detection.jurisdiction_hint === "us-co-summit-breckenridge") return SAMPLE_BRECKENRIDGE_STACK;
  return {
    jurisdiction_id: detection.jurisdiction_hint || "unknown",
    label: "Unknown lodging jurisdiction — configure location profile",
    currency: detection.profile?.currency || "USD",
    total_rate_bps: null,
    total_rate_label: null,
    components: [],
    sources: [],
    last_checked: null,
    confidence: "needs_review",
    marketplace_note: "No sample stack for this profile. Connect Avalara MyLodgeTax (US) or supply a local rate table.",
  };
}

/**
 * Normalize Avalara MyLodgeTax owner tax summary/detail into our stack shape.
 * Accepts partner API payloads or a thin adapter object.
 */
export function normalizeAvalaraTaxPayload(payload, { locationId = null } = {}) {
  if (!payload || typeof payload !== "object") return null;
  const components = [];
  const lines = Array.isArray(payload.taxes)
    ? payload.taxes
    : (Array.isArray(payload.details) ? payload.details : []);
  for (const line of lines) {
    const rate = Number(line.rate ?? line.taxRate ?? line.percentage ?? NaN);
    if (Number.isNaN(rate)) continue;
    // Avalara may send 0.029 or 2.9 for 2.9%.
    const rateBps = Math.round(rate * (rate <= 1 ? 100000 : 1000));
    components.push({
      code: String(line.code || line.name || line.taxName || "tax").toLowerCase().replace(/\s+/g, "_"),
      label: String(line.name || line.taxName || line.code || "Tax"),
      rate_bps: rateBps,
      collector: String(line.authority || line.jurisdiction || "avalara"),
    });
  }
  const totalFromPayload = Number(payload.totalRate ?? payload.total_rate ?? payload.ownerTaxRate ?? NaN);
  let totalBps = Number.isNaN(totalFromPayload)
    ? components.reduce((sum, row) => sum + row.rate_bps, 0)
    : Math.round(totalFromPayload * (totalFromPayload <= 1 ? 100000 : 1000));
  if (!components.length && Number.isNaN(totalFromPayload)) return null;
  return {
    jurisdiction_id: String(payload.jurisdictionId || locationId || "avalara-location"),
    label: String(payload.label || "Avalara MyLodgeTax owner tax rate"),
    currency: String(payload.currency || "USD"),
    total_rate_bps: totalBps,
    total_rate_label: bpsToPercentLabel(totalBps),
    components,
    sources: ["avalara_mylodgetax"],
    last_checked: String(payload.asOf || payload.as_of || new Date().toISOString().slice(0, 10)),
    confidence: "provider",
    marketplace_note: payload.marketplaceNote
      || "Rates reflect owner responsibility; marketplace remittance may reduce host remittance on channel bookings.",
    marketplace: payload.marketplace || "direct",
  };
}

export function buildLodgingTaxSnapshot({
  propertyId = "breckhaus-aframe",
  property = null,
  profile = null,
  avalara = null,
  weekStart = null,
} = {}) {
  const detection = detectJurisdiction(
    resolveLocationProfile({ propertyId, property, profile }),
  );
  const avalaraLive = Boolean(avalara?.connected && avalara?.stack);
  const stack = avalaraLive
    ? avalara.stack
    : sampleStackForDetection(detection);

  const provider = avalaraLive
    ? TAX_PROVIDER_AVALARA
    : (detection.regime === TAX_REGIMES.spain_tourist_iva
      ? TAX_PROVIDER_MANUAL_IVA
      : TAX_PROVIDER_SAMPLE);

  return {
    property_id: propertyId,
    week_start: weekStart,
    detection,
    provider,
    provider_preference: detection.provider_preference,
    live: avalaraLive,
    read_only: true,
    remittance_allowed: false,
    auto_file_allowed: false,
    stack,
    avalara: avalara
      ? {
          connected: Boolean(avalara.connected),
          location_id: avalara.location_id ?? null,
          marketplace: avalara.marketplace ?? "direct",
          message: avalara.message ?? null,
        }
      : {
          connected: false,
          location_id: null,
          marketplace: "direct",
          message: "Store AVALARA_MYLODGETAX_API_KEY (+ location id) to pull daily owner tax rates.",
        },
    advisory: true,
    message: avalaraLive
      ? `Live Avalara MyLodgeTax rate ${stack.total_rate_label ?? "n/a"} for ${detection.profile.address_line}. Remittance stays manual until you Approve a tax draft.`
      : `Advisory ${provider} stack for ${detection.profile.address_line || propertyId}: ${stack.total_rate_label ?? "rate unknown"}. Spot-check sources; Avalara is the US front-runner when keyed.`,
  };
}

export function buildTaxActionDrafts({
  tax,
  decisionsByDraftId = {},
  propertyId = "breckhaus-aframe",
  weekStart = "general",
} = {}) {
  if (!tax) return [];
  const drafts = [];
  const target = weekStart || "general";
  const total = tax.stack?.total_rate_label || "unknown rate";
  const regime = tax.detection?.regime;

  const spotId = actionDraftId({ propertyId, targetDate: target, domain: "tax" });
  const spotPersisted = decisionsByDraftId[spotId] ?? null;
  drafts.push(createActionDraft({
    id: spotId,
    property_id: propertyId,
    domain: "tax",
    owner_bot: "master_chief",
    target_date: target,
    severity: tax.live ? "low" : "medium",
    title: tax.live
      ? `Confirm lodging tax remittance · ${total}`
      : `Spot-check lodging tax · ${total}`,
    rationale: [
      tax.message,
      tax.stack?.marketplace_note,
      `Regime: ${regime}. Provider preference: ${tax.provider_preference}.`,
      tax.stack?.sources?.length
        ? `Sources: ${tax.stack.sources.join(" · ")}`
        : null,
    ].filter(Boolean).join(" "),
    proposed_action: tax.live
      ? `One move: confirm Avalara MyLodgeTax ${total} applies to this week's direct vs marketplace bookings, then file/remit outside this tool. Approve writes a Master Chief handoff only — nothing auto-files.`
      : `One move: spot-check the ${tax.stack?.label || "jurisdiction"} stack (${total}) on the linked town/DOR pages (or connect Avalara). Approve → Master Chief handoff; this tool never remits.`,
    status: spotPersisted?.status ?? "pending",
    decided_by: spotPersisted?.decided_by ?? null,
    decided_at: spotPersisted?.decided_at ?? null,
    outcome: spotPersisted?.outcome ?? null,
    handoff_payload: {
      kind: "lodging_tax_review",
      tax_snapshot: {
        provider: tax.provider,
        live: tax.live,
        total_rate_label: tax.stack?.total_rate_label ?? null,
        jurisdiction_id: tax.stack?.jurisdiction_id ?? null,
        regime,
      },
      apply_externally: false,
      remittance_allowed: false,
    },
  }));

  if (!tax.live && tax.provider_preference === TAX_PROVIDER_AVALARA) {
    const connectId = `act:${propertyId}:${target}:tax:connect-avalara`;
    const connectPersisted = decisionsByDraftId[connectId] ?? null;
    drafts.push(createActionDraft({
      id: connectId,
      property_id: propertyId,
      domain: "tax",
      owner_bot: "master_chief",
      target_date: target,
      severity: "low",
      title: "Connect Avalara MyLodgeTax for live rates",
      rationale: "US lodging stacks change by address; Avalara MyLodgeTax is the front-runner API with daily owner tax quotes and marketplace splits.",
      proposed_action: "One move: store AVALARA_MYLODGETAX_API_KEY and AVALARA_MYLODGETAX_LOCATION_ID, then refresh. Until then the advisory sample/public stack stays on the dashboard.",
      status: connectPersisted?.status ?? "pending",
      decided_by: connectPersisted?.decided_by ?? null,
      decided_at: connectPersisted?.decided_at ?? null,
      outcome: connectPersisted?.outcome ?? null,
      handoff_payload: {
        kind: "connect_avalara_mylodgetax",
        apply_externally: false,
      },
    }));
  }

  return drafts;
}
