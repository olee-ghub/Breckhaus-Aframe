// Platform-compliant guest vetting for Breckhaus Aframe (Summit County, CO).
// Strictly copy-paste guidance and pre-send risk linting: never sends messages and never stores guest PII.
import { actionDraftId, createActionDraft } from "./actions.js";

export const STANDARD_SCREENING_QUESTIONS = [
  "What brings you to Breckenridge (purpose of the trip)?",
  "Who is coming and how many total overnight guests will be staying?",
  "Will anyone not listed on the reservation be visiting the house?",
  "Can you confirm everyone in your group agrees to our house rules (no parties or events, quiet hours, maximum overnight occupancy, and no pets)?",
];

export const STANDARD_SCREENING_TEMPLATE = [
  "Hi there — thanks for reaching out about Breckhaus Aframe!",
  "",
  "Before I confirm any stay, I ask every guest the same quick questions so we can make sure the house is a great fit:",
  "1. What is the purpose of your trip to Breckenridge?",
  "2. Who will be staying, and what is your total overnight headcount?",
  "3. Will any additional visitors who aren't on the reservation stop by?",
  "4. Does everyone in your group agree to our house rules (no parties or events, quiet hours, maximum overnight occupancy, and no pets)?",
  "",
  "Once you reply here in Airbnb, I'll get back to you right away!",
].join("\n");

export const BOOKING_TIED_DECLINE_REASONS = [
  {
    id: "occupancy_exceeded",
    label: "Group exceeds maximum overnight occupancy",
    detail: "Objective capacity mismatch against the listing's stated guest limit.",
  },
  {
    id: "party_or_event",
    label: "Stated plan for a party, event, or unauthorized visitors",
    detail: "Conflicts with Airbnb's party ban and disclosed no-events house rule.",
  },
  {
    id: "house_rules_refusal",
    label: "Declines or won't confirm disclosed house rules",
    detail: "Includes quiet hours, no-pets policy, or other standard disclosed rules.",
  },
  {
    id: "evasive_booking_details",
    label: "Won't answer core booking questions (trip purpose or headcount)",
    detail: "Airbnb lists evasive answers about group size or trip purpose as a booking-risk sign.",
  },
  {
    id: "stay_or_property_fit",
    label: "Dates, minimum stay, or property capability mismatch",
    detail: "E.g. requested dates unavailable or amenities not offered by the home.",
  },
];

export const NEVER_ASK_ON_AIRBNB = [
  "Government ID, driver's license, passport, or selfie verification (banned on Airbnb bookings from Nov 20, 2026 unless a law or documented HOA rule requires it and is disclosed).",
  "LinkedIn, social media profiles, email address, phone number, or home address (personal data solicitation ban).",
  "Outside background checks, credit checks, or Hospitable guest-portal ID links on Airbnb stays.",
  "Direct-booking prompts, off-platform links, or off-platform security deposits / fees.",
  "Declines based on a thin profile alone or any protected characteristic — ask every guest the same questions and keep the Airbnb message thread as the record.",
];

export const LAWYER_CONFIRM_ITEMS = [
  "Whether FCRA covers third-party screening reports on short-stay direct bookings (consent and adverse-action notice duties).",
  "Whether Colorado's Rental Application Fairness Act (C.R.S. 38-12-904) reaches stays under 30 days.",
  "Whether Breckhaus is covered as a place of public accommodation (C.R.S. 24-34-601) or under the federal Fair Housing Act.",
  "Whether Colorado biometric rules (C.R.S. 6-1-1314) apply to selfie-based ID checks on direct bookings.",
  "Whether any Breckenridge, Summit County, or HOA rule requires guest ID or registration.",
];

const RISK_RULES = [
  {
    code: "personal_data_solicitation",
    severity: "high",
    pattern: /\b(linkedin|instagram|facebook|social\s+media|driver'?s?\s+licen[sc]e|passport|gov(?:ernment)?\s+id|photo\s+id|upload\s+(?:your\s+)?id|send\s+(?:me\s+)?(?:your\s+)?id|selfie|phone\s+number|cell\s+number|email\s+address|home\s+address|background\s+check|credit\s+check|credit\s+report)\b/i,
    title: "Personal data or background-check solicitation",
    detail: "Airbnb rules starting Nov 20, 2026 bar soliciting IDs, LinkedIn/social profiles, contact info, or background/credit checks unless required by law or a disclosed HOA rule.",
  },
  {
    code: "off_platform_steering",
    severity: "high",
    pattern: /\b(book\s+direct|direct\s+booking|off[- ]?platform|breckhausaframe\.com|hospitable\s+(?:portal|link|verification)|venmo|zelle|paypal|wire\s+transfer)\b|https?:\/\//i,
    title: "Off-platform link or direct-booking steering",
    detail: "Airbnb bans off-platform rebooking prompts and external links (including Hospitable ID-portal links on Airbnb stays). Vrbo Host Terms 4.8 also charge commission on Vrbo leads booked direct within 30 days.",
  },
  {
    code: "off_platform_deposit",
    severity: "medium",
    pattern: /\b(security\s+deposit|damage\s+deposit|card\s+hold|outside\s+deposit|cash\s+deposit|extra\s+fee\s+outside)\b/i,
    title: "Off-platform deposit or fee request",
    detail: "Most Airbnb hosts cannot collect security deposits or card holds outside Airbnb's Resolution Center.",
  },
  {
    code: "rental_agreement_risk",
    severity: "medium",
    pattern: /\b(rental\s+agreement|sign\s+(?:a|our)\s+contract|separate\s+contract|lease\s+agreement)\b/i,
    title: "Separate rental agreement requirement",
    detail: "Generally disallowed on Airbnb stays under 28 nights starting Nov 20, 2026 unless a law, HOA, insurer, or Luxe exception applies and is disclosed.",
  },
  {
    code: "protected_characteristic_risk",
    severity: "high",
    pattern: /\b(no\s+reviews|zero\s+reviews|new\s+account|thin\s+profile|too\s+young|age\s+limit|under\s+25|over\s+25|family\s+status|children|kids\s+not\s+allowed|race|religion|nationality|gender|marital\s+status|disability|weird\s+profile)\b/i,
    title: "Profiling or discrimination-report risk",
    detail: "Declining based on a thin/new profile alone or referencing protected traits risks an Airbnb Nondiscrimination Policy report or state/federal fair-housing complaint. Decline only for objective, booking-tied reasons.",
  },
];

export function lintGuestVettingText(rawText) {
  const text = String(rawText ?? "").trim();
  if (!text) {
    return {
      ok: true,
      compliant: true,
      risk_level: "none",
      flags: [],
      message: "Paste a draft screening message or decline note to check for Airbnb pushback risks.",
    };
  }
  const flags = [];
  for (const rule of RISK_RULES) {
    const match = rule.pattern.exec(text);
    if (match) {
      flags.push({
        code: rule.code,
        severity: rule.severity,
        matched: match[0],
        title: rule.title,
        detail: rule.detail,
      });
    }
  }
  const hasHigh = flags.some((flag) => flag.severity === "high");
  const riskLevel = hasHigh ? "high" : (flags.length ? "medium" : "none");
  return {
    ok: true,
    compliant: flags.length === 0,
    risk_level: riskLevel,
    flags,
    message: flags.length === 0
      ? "No Airbnb policy pushback flags found. Keep it inside the platform message thread and ask every guest the same questions."
      : `Found ${flags.length} Airbnb pushback risk${flags.length === 1 ? "" : "s"} (${riskLevel} risk). Remove flagged items before sending or declining.`,
  };
}

export function guestVettingGuide() {
  return {
    property: "Breckhaus Aframe · Summit County, CO",
    send_allowed: false,
    stores_guest_pii: false,
    policy_effective_date: "2026-11-20",
    principle: "Vet the trip, not the person. Ask every guest the same booking-tied questions inside Airbnb and decline only for reasons tied to the booking.",
    standard_questions: STANDARD_SCREENING_QUESTIONS,
    template: STANDARD_SCREENING_TEMPLATE,
    template_check: lintGuestVettingText(STANDARD_SCREENING_TEMPLATE),
    allowed_decline_reasons: BOOKING_TIED_DECLINE_REASONS,
    never_ask_on_airbnb: NEVER_ASK_ON_AIRBNB,
    channel_notes: {
      airbnb: "Use the standard in-platform message only. Rely on disclosed house rules, Airbnb party-risk screening, disclosed decibel monitor (no audio/cameras indoors), and STR insurance.",
      vrbo: "No off-platform steering (30-day Vrbo Lead commission rule under Host Terms 4.8). Deposits and optional rental PDFs are supported on Vrbo.",
      direct_booking: "Genuine direct bookings (not sourced from Airbnb/Vrbo) may use ID verification, signed rental agreement, and deposit, subject to FCRA, CO biometric, and anti-discrimination law.",
    },
    lawyer_confirm_items: LAWYER_CONFIRM_ITEMS,
  };
}

/**
 * Phase 5 (as far as allowed without Hospitable message-read): queue a copy-paste
 * guest-vetting Action Draft for owner Approve/Dismiss. Never sends.
 */
export function buildGuestVettingActionDraft({
  propertyId = "breckhaus-aframe",
  weekStart = "general",
  persisted = null,
} = {}) {
  const guide = guestVettingGuide();
  const draftId = actionDraftId({
    propertyId,
    targetDate: weekStart || "general",
    domain: "guest_draft",
  });
  return createActionDraft({
    id: draftId,
    property_id: propertyId,
    domain: "guest_draft",
    owner_bot: "heimdall",
    target_date: weekStart || "general",
    severity: "medium",
    title: "Use compliant Airbnb guest screening template",
    rationale: `${guide.principle} Template has ${guide.template_check.flags.length} policy flags. Hospitable message-read is not enabled — copy/paste only.`,
    proposed_action: "Approve to hand the screening template to Heimdall/ops as a copy-paste brief. This tool never sends Airbnb messages and never stores guest PII. Dismiss if not needed this week.",
    status: persisted?.status ?? "pending",
    decided_by: persisted?.decided_by ?? null,
    decided_at: persisted?.decided_at ?? null,
    outcome: persisted?.outcome ?? null,
    handoff_payload: {
      kind: "guest_vetting_template",
      send_allowed: false,
      stores_guest_pii: false,
      template: guide.template,
      standard_questions: guide.standard_questions,
      allowed_decline_reasons: guide.allowed_decline_reasons,
      never_ask_on_airbnb: guide.never_ask_on_airbnb,
      template_check: guide.template_check,
      policy_effective_date: guide.policy_effective_date,
    },
  });
}
