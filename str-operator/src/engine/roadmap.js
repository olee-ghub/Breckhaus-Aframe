// Pure roadmap status for the Breckhaus AI co-host upgrade integrated into str-operator.
// Plain JSON in/out. Zero DB, HTTP, or Node dependencies.

export const ROADMAP_SOURCE = {
  title: "Breckhaus AI co-host roadmap",
  canvas_id: "1a1def28-d82a-4b17-8cf5-eb22bac3d102",
  delivered_at: "2026-12-09T22:17:00-07:00",
  target_runtime: "str-operator → portable into breckhaus-dash",
};

export const ROADMAP_PHASES = [
  {
    id: 0,
    name: "Interview before building",
    effort: "S",
    status_in_str_operator: "accepted",
    note: "Oliver approved the foundation build verbally and in chat on 2026-12-09; Approve actors are Oliver and Kristine.",
  },
  {
    id: 1,
    name: "Pricing guardrails + one-tap approval → Action Drafts + handoffs",
    effort: "M",
    status_in_str_operator: "integrated",
    note: "Guardrail rules, unified approval queue, Action Draft contract, and owning-bot handoffs live in str-operator. Nothing auto-executes.",
  },
  {
    id: 2,
    name: "Cleaning and turnover calendar",
    effort: "S",
    status_in_str_operator: "deferred",
    note: "Deferred until reservation ingestion is approved. No turnover tables in this build.",
  },
  {
    id: 3,
    name: "Maintenance log",
    effort: "M",
    status_in_str_operator: "deferred",
    note: "Deferred. No maintenance module in this build.",
  },
  {
    id: 4,
    name: "Compliance tracker (Master Chief permit dates)",
    effort: "S–M",
    status_in_str_operator: "deferred",
    note: "Deferred. Permit watches stay with Master Chief only.",
  },
  {
    id: 5,
    name: "Guest message drafts (never sends)",
    effort: "M",
    status_in_str_operator: "partial",
    note: "Compliant guest-vetting template and risk checker exist at /vetting. Hospitable message-read access is not built.",
  },
  {
    id: 6,
    name: "Direct-booking share card",
    effort: "S",
    status_in_str_operator: "deferred",
    note: "Deferred. Direct site stays owned by Master Chief.",
  },
];

export const STANDING_RULES = [
  "NEEDS YES before deploy",
  "No outbound message without a yes",
  "Approved items become handoffs; nothing auto-executes",
  "Hospitable token stays read-only",
  "Permit watches belong to Master Chief only",
];

export function roadmapStatus() {
  const integrated = ROADMAP_PHASES.filter((phase) => phase.status_in_str_operator === "integrated");
  const deferred = ROADMAP_PHASES.filter((phase) => phase.status_in_str_operator === "deferred");
  const partial = ROADMAP_PHASES.filter((phase) => phase.status_in_str_operator === "partial");
  return {
    source: ROADMAP_SOURCE,
    standing_rules: STANDING_RULES,
    phases: ROADMAP_PHASES,
    counts: {
      integrated: integrated.length,
      partial: partial.length,
      deferred: deferred.length,
      accepted: ROADMAP_PHASES.filter((phase) => phase.status_in_str_operator === "accepted").length,
    },
    next_allowed_without_new_yes: [
      "Curate real comps",
      "Store Hospitable + PriceLabs keys",
      "Use the approval queue on /",
    ],
    blocked_until_yes: deferred.map((phase) => `Phase ${phase.id}: ${phase.name}`),
  };
}
