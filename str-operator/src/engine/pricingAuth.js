// Hard rule: no automated PriceLabs / Hospitable / local repricing.
// Plain JSON in/out. Zero DB, HTTP, or Node dependencies.
import { formatDollarsCompact } from "./dates.js";
import {
  actionDraftId,
  createActionDraft,
  DECISION_ACTORS,
} from "./actions.js";

export const PRICING_HARD_RULES = {
  auto_execute: false,
  send_allowed: false,
  price_changes_allowed: false,
  external_rate_writes_allowed: false,
  human_authorization_required: true,
  message:
    "Nothing is automated for PriceLabs or Hospitable pricing. Suggestions under the owner's current ask never update rates on their own — Oliver or Kristine must Approve (or authorize a manual ask edit).",
};

const ACTOR_SET = new Set(DECISION_ACTORS);

export function pricingGuardrails() {
  return { ...PRICING_HARD_RULES };
}

/**
 * True when a suggested/recommended price sits under the owner's current ask.
 */
export function isSuggestedUndercut(askingCents, suggestedCents) {
  return askingCents != null
    && suggestedCents != null
    && Number.isFinite(askingCents)
    && Number.isFinite(suggestedCents)
    && suggestedCents < askingCents;
}

/**
 * Evaluate whether a local asking-rate write is allowed.
 * Decreases, and any write that applies a PriceLabs (or similar) suggestion
 * under the current ask, require explicit owner authorization.
 */
export function authorizeAskingUpdate({
  previousCents = null,
  nextCents = null,
  suggestedCents = null,
  authorizedBy = null,
  source = "manual",
} = {}) {
  const actor = authorizedBy ? String(authorizedBy).trim().toLowerCase() : null;
  const authorized = actor != null && ACTOR_SET.has(actor);
  const isDecrease = previousCents != null
    && nextCents != null
    && nextCents < previousCents;
  const appliesUndercutSuggestion = isSuggestedUndercut(previousCents, suggestedCents)
    && nextCents != null
    && suggestedCents != null
    && nextCents <= suggestedCents;
  const appliesExternalSuggestion = source === "pricelabs"
    || source === "hospitable"
    || source === "auto"
    || appliesUndercutSuggestion;

  if (source === "auto" || source === "pricelabs" || source === "hospitable") {
    if (!authorized) {
      return {
        allowed: false,
        requires_authorization: true,
        reason: PRICING_HARD_RULES.message,
        authorized_by: null,
      };
    }
  }

  if ((isDecrease || appliesExternalSuggestion) && !authorized) {
    return {
      allowed: false,
      requires_authorization: true,
      reason: isDecrease
        ? `Lowering the ask from ${formatDollarsCompact(previousCents)} to ${formatDollarsCompact(nextCents)} needs Oliver or Kristine authorization. Use the Approval queue or pass authorized_by.`
        : PRICING_HARD_RULES.message,
      authorized_by: null,
    };
  }

  return {
    allowed: true,
    requires_authorization: isDecrease || appliesExternalSuggestion,
    reason: authorized
      ? `Authorized by ${actor}. Local ask only — nothing is pushed to PriceLabs or Hospitable.`
      : "Local ask update allowed (no decrease / no undercutting suggestion applied).",
    authorized_by: authorized ? actor : null,
  };
}

/**
 * Build a pending pricing Action Draft when PriceLabs (or similar) suggests under the current ask.
 */
export function buildPriceUndercutDraft({
  propertyId = "breckhaus-aframe",
  night,
  askingCents,
  suggestedCents,
  suggestionSource = "pricelabs",
  label = "PriceLabs recommended",
  persisted = null,
} = {}) {
  if (!isSuggestedUndercut(askingCents, suggestedCents)) return null;

  const draftId = actionDraftId({
    propertyId,
    targetDate: night,
    domain: "pricing",
  });

  return createActionDraft({
    id: draftId,
    property_id: propertyId,
    domain: "pricing",
    owner_bot: "revenue_pulse",
    target_date: night,
    severity: "high",
    title: `${night}: ${label} under current ask`,
    rationale: `${label} ${formatDollarsCompact(suggestedCents)} is under the owner's current ask ${formatDollarsCompact(askingCents)}. Hard rule: do not update pricing automatically.`,
    proposed_action: `Review only. If you want the lower ${formatDollarsCompact(suggestedCents)} ask, Approve to write a handoff — this tool still will not push rates to PriceLabs or Hospitable. Dismiss to keep ${formatDollarsCompact(askingCents)}.`,
    status: persisted?.status ?? "pending",
    decided_by: persisted?.decided_by ?? null,
    decided_at: persisted?.decided_at ?? null,
    outcome: persisted?.outcome ?? null,
    handoff_payload: {
      kind: "price_undercut_authorization",
      suggestion_source: suggestionSource,
      current_asking_cents: askingCents,
      suggested_cents: suggestedCents,
      apply_externally: false,
      price_changes_allowed: false,
      human_authorization_required: true,
    },
  });
}

/**
 * Merge pricing hard-rule flags onto any Action Draft in the pricing domain.
 */
export function enforcePricingDraftGuardrails(draft) {
  if (!draft || draft.domain !== "pricing") return draft;
  return {
    ...draft,
    guardrails: {
      ...pricingGuardrails(),
      ...(draft.guardrails || {}),
      auto_execute: false,
      send_allowed: false,
      price_changes_allowed: false,
      human_authorization_required: true,
    },
  };
}
