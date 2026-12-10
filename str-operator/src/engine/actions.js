// Shared Action Draft contract for Phase 1-6 approval queues (portable into breckhaus-dash).
// Pure JavaScript: plain JSON in, plain JSON out. Zero DB, HTTP, or Node dependencies.

export const ACTION_DOMAINS = ["pricing", "marketing", "curation", "guest_draft", "tax", "demand"];
export const ACTION_OWNER_BOTS = ["revenue_pulse", "master_chief", "cortana", "heimdall"];
export const ACTION_SEVERITIES = ["high", "medium", "low"];
export const ACTION_STATUSES = ["pending", "approved", "dismissed", "handoff_written"];
export const DECISION_ACTORS = ["oliver", "kristine"];

const DOMAIN_SET = new Set(ACTION_DOMAINS);
const BOT_SET = new Set(ACTION_OWNER_BOTS);
const SEVERITY_SET = new Set(ACTION_SEVERITIES);
const STATUS_SET = new Set(ACTION_STATUSES);
const ACTOR_SET = new Set(DECISION_ACTORS);

export function actionDraftId({ propertyId = "breckhaus-aframe", targetDate = "general", domain = "pricing" }) {
  return `act:${propertyId}:${targetDate}:${domain}`;
}

export function severityFromSignal(signal, rankBoost = 0) {
  if (signal === "undercutting") return rankBoost <= -0.4 ? "medium" : "high";
  if (signal === "sold_out") return rankBoost >= 0.4 ? "high" : "medium";
  if (signal === "shared_slow_date") return rankBoost >= 0.5 ? "medium" : "low";
  return "low";
}

export function domainAndBotForSignal(signal) {
  if (signal === "shared_slow_date") {
    return { domain: "marketing", owner_bot: "cortana" };
  }
  if (signal === "withheld" || signal === "unknown") {
    return { domain: "curation", owner_bot: "master_chief" };
  }
  return { domain: "pricing", owner_bot: "revenue_pulse" };
}

export function createActionDraft({
  id,
  property_id = "breckhaus-aframe",
  domain = "pricing",
  owner_bot = "revenue_pulse",
  target_date = "general",
  severity = "medium",
  title = "",
  rationale = "",
  proposed_action = "",
  status = "pending",
  decided_by = null,
  decided_at = null,
  outcome = null,
  handoff_payload = {},
}) {
  const safeDomain = DOMAIN_SET.has(domain) ? domain : "pricing";
  const safeBot = BOT_SET.has(owner_bot) ? owner_bot : "cortana";
  const safeSeverity = SEVERITY_SET.has(severity) ? severity : "medium";
  const safeStatus = STATUS_SET.has(status) ? status : "pending";
  const safeActor = decided_by && ACTOR_SET.has(String(decided_by).toLowerCase())
    ? String(decided_by).toLowerCase()
    : null;

  return {
    id: id || actionDraftId({ propertyId: property_id, targetDate: target_date, domain: safeDomain }),
    property_id,
    domain: safeDomain,
    owner_bot: safeBot,
    target_date,
    severity: safeSeverity,
    title: String(title || proposed_action || "Review action draft"),
    rationale: String(rationale || ""),
    proposed_action: String(proposed_action || ""),
    guardrails: {
      auto_execute: false,
      send_allowed: false,
      price_changes_allowed: false,
      external_rate_writes_allowed: false,
      calendar_writes_allowed: false,
      remittance_allowed: false,
      human_authorization_required: safeDomain === "pricing"
        || safeDomain === "guest_draft"
        || safeDomain === "tax"
        || safeDomain === "demand",
    },
    status: safeStatus,
    decided_by: safeActor,
    decided_at: decided_at ?? null,
    outcome: outcome ?? null,
    handoff_payload: handoff_payload && typeof handoff_payload === "object" ? handoff_payload : {},
  };
}

export function isValidActionDraft(draft) {
  if (!draft || typeof draft !== "object") return false;
  const required = [
    "id",
    "domain",
    "owner_bot",
    "target_date",
    "severity",
    "rationale",
    "proposed_action",
    "status",
    "decided_by",
    "handoff_payload",
  ];
  return required.every((key) => Object.hasOwn(draft, key))
    && DOMAIN_SET.has(draft.domain)
    && BOT_SET.has(draft.owner_bot)
    && SEVERITY_SET.has(draft.severity)
    && STATUS_SET.has(draft.status);
}
