// Demand signal layer: events, weather, road closures, flight booking trends.
// Pre-stages min-stay, channel-mix, and off-market recommendations as Action Drafts.
// Pure JavaScript. Never auto-updates pricing, calendars, or channel settings.
import { actionDraftId, createActionDraft } from "./actions.js";
import { resolveLocationProfile } from "./locationProfile.js";

export const DEMAND_SIGNAL_KINDS = ["event", "weather", "road", "flight"];

function covers(event, nightOrDate) {
  const night = typeof nightOrDate === "string" ? nightOrDate : nightOrDate?.night;
  if (!event?.starts_on || !event?.ends_on || !night) return false;
  return night >= event.starts_on && night <= event.ends_on;
}

function openNightsInWindow(nights = [], week = []) {
  const set = new Set(week);
  return nights.filter((night) => set.has(night.night) && night.status === "open");
}

/**
 * Build a normalized demand feed snapshot from sample/live connector payloads.
 */
export function buildDemandSnapshot({
  propertyId = "breckhaus-aframe",
  property = null,
  profile = null,
  week = [],
  nights = [],
  events = [],
  feeds = null,
} = {}) {
  const location = resolveLocationProfile({ propertyId, property, profile });
  const weekStart = week[0] ?? null;
  const weekEnd = week[week.length - 1] ?? null;
  const open = openNightsInWindow(nights, week);

  const liveFeeds = feeds && typeof feeds === "object" ? feeds : {};
  const eventRows = Array.isArray(liveFeeds.events?.items) && liveFeeds.events.items.length
    ? liveFeeds.events.items
    : events.map((event) => ({
        kind: "event",
        id: event.id,
        name: event.name,
        starts_on: event.starts_on,
        ends_on: event.ends_on,
        detail: event.detail,
        source: event.source,
        confidence: event.confidence,
        live: false,
      }));

  const overlappingEvents = eventRows.filter((event) => (
    week.some((night) => covers(event, night))
  ));

  const weather = liveFeeds.weather ?? {
    connected: false,
    provider: "open_meteo",
    summary: "No live weather pull yet — Open-Meteo works without a key when enabled.",
    hazards: [],
    items: [],
  };

  const roads = liveFeeds.roads ?? {
    connected: false,
    provider: "cdot_cotrip",
    summary: "No live road-closure pull yet — CDOT COtrip / 511 feeds when keyed or public JSON is wired.",
    closures: [],
    items: [],
  };

  const flights = liveFeeds.flights ?? {
    connected: false,
    provider: "flight_trends",
    summary: "No live DEN/ASE flight-booking trend yet — Aviationstack or FlightAware unlocks inbound demand.",
    trend: null,
    items: [],
  };

  const signals = [];

  for (const event of overlappingEvents) {
    const touchOpen = open.filter((night) => covers(event, night));
    if (!touchOpen.length && !open.length) continue;
    signals.push({
      kind: "event",
      id: `event:${event.id || event.name}`,
      severity: touchOpen.length ? "high" : "medium",
      title: event.name,
      detail: event.detail || `${event.name} overlaps this week.`,
      source: event.source || "events_calendar",
      live: Boolean(event.live),
      nights: touchOpen.map((night) => night.night),
      recommendation: "min_stay",
    });
  }

  for (const hazard of weather.hazards ?? []) {
    signals.push({
      kind: "weather",
      id: `weather:${hazard.id || hazard.code || hazard.label}`,
      severity: hazard.severity || "medium",
      title: hazard.label || "Weather hazard",
      detail: hazard.detail || weather.summary,
      source: weather.provider,
      live: Boolean(weather.connected),
      nights: hazard.nights || open.map((night) => night.night),
      recommendation: hazard.recommendation || "channel_mix",
    });
  }

  for (const closure of roads.closures ?? []) {
    signals.push({
      kind: "road",
      id: `road:${closure.id || closure.route || closure.label}`,
      severity: closure.severity || "high",
      title: closure.label || closure.route || "Road closure",
      detail: closure.detail || roads.summary,
      source: roads.provider,
      live: Boolean(roads.connected),
      nights: closure.nights || open.map((night) => night.night),
      recommendation: "channel_mix",
    });
  }

  if (flights.trend) {
    signals.push({
      kind: "flight",
      id: `flight:${flights.trend.id || "inbound"}`,
      severity: flights.trend.severity || "medium",
      title: flights.trend.label || "Flight booking trend",
      detail: flights.trend.detail || flights.summary,
      source: flights.provider,
      live: Boolean(flights.connected),
      nights: open.map((night) => night.night),
      recommendation: flights.trend.recommendation || "off_market",
    });
  }

  // Sample-week pressure without live feeds: Ullr-style event already covered via events.md.
  // Soft weather advisory stub when no live weather and open nights exist in winter window.
  if (!weather.connected && open.length && weekStart && /-(12|01|02|03)-/.test(weekStart)) {
    signals.push({
      kind: "weather",
      id: "weather:winter-advisory-sample",
      severity: "low",
      title: "Winter mountain weather watch",
      detail: "Sample advisory: confirm pass conditions and storm timing before locking short gaps. Live Open-Meteo unlocks automated hazard flags.",
      source: "sample_winter_watch",
      live: false,
      nights: open.map((night) => night.night),
      recommendation: "min_stay",
    });
  }

  const pressure = signals.reduce((score, signal) => {
    if (signal.severity === "high") return score + 3;
    if (signal.severity === "medium") return score + 2;
    return score + 1;
  }, 0);

  return {
    property_id: propertyId,
    location,
    week_start: weekStart,
    week_end: weekEnd,
    open_nights: open.map((night) => night.night),
    pressure_score: pressure,
    pressure_label: pressure >= 6 ? "elevated" : pressure >= 3 ? "moderate" : "quiet",
    signals,
    feeds: {
      events: {
        connected: Boolean(liveFeeds.events?.connected),
        provider: liveFeeds.events?.provider || "sample_gobreck",
        count: overlappingEvents.length,
      },
      weather: {
        connected: Boolean(weather.connected),
        provider: weather.provider,
        summary: weather.summary,
      },
      roads: {
        connected: Boolean(roads.connected),
        provider: roads.provider,
        summary: roads.summary,
      },
      flights: {
        connected: Boolean(flights.connected),
        provider: flights.provider,
        summary: flights.summary,
      },
    },
    read_only: true,
    auto_apply_allowed: false,
    message: signals.length
      ? `${signals.length} demand signal${signals.length === 1 ? "" : "s"} · pressure ${pressure >= 6 ? "elevated" : pressure >= 3 ? "moderate" : "quiet"}. Recommendations stay in the approval queue.`
      : "No demand pressure flags this week. Events/weather/roads/flights stay advisory until you Approve.",
  };
}

function recommendationCopy(kind, signal) {
  if (kind === "min_stay") {
    return {
      title: `Raise min-stay around ${signal.title}`,
      proposed: `One move: review a longer minimum stay on ${signal.nights?.join(", ") || "open nights"} while ${signal.title} lifts demand. Approve → handoff only — calendar/min-stay is never auto-written to Hospitable or OTAs.`,
    };
  }
  if (kind === "channel_mix") {
    return {
      title: `Shift channel mix · ${signal.title}`,
      proposed: `One move: lean direct / owned channels and pause aggressive OTA discounting while ${signal.title} is in play (${signal.detail}). Approve → Cortana handoff; nothing changes channel settings automatically.`,
    };
  }
  return {
    title: `Off-market / hold inventory · ${signal.title}`,
    proposed: `One move: consider holding or offering off-market (direct) for ${signal.nights?.join(", ") || "open nights"} given ${signal.title}. Approve → handoff; rates and calendars stay unchanged until you act outside this tool.`,
  };
}

export function buildDemandActionDrafts({
  demand,
  decisionsByDraftId = {},
  propertyId = "breckhaus-aframe",
  weekStart = "general",
} = {}) {
  if (!demand?.signals?.length) return [];
  const drafts = [];
  const seen = new Set();

  for (const signal of demand.signals) {
    const rec = signal.recommendation || "min_stay";
    const key = `${rec}:${signal.kind}`;
    if (seen.has(key) && signal.severity === "low") continue;
    seen.add(key);

    const copy = recommendationCopy(rec, signal);
    const draftId = `act:${propertyId}:${weekStart || "general"}:demand:${rec}:${signal.kind}`;
    const persisted = decisionsByDraftId[draftId] ?? null;
    drafts.push(createActionDraft({
      id: draftId,
      property_id: propertyId,
      domain: "demand",
      owner_bot: "cortana",
      target_date: (signal.nights && signal.nights[0]) || weekStart || "general",
      severity: signal.severity || "medium",
      title: copy.title,
      rationale: [
        signal.detail,
        `Signal: ${signal.kind}${signal.live ? " (live)" : " (sample/advisory)"}.`,
        `Source: ${signal.source}.`,
        "Hard rule: no pricing or calendar auto-update — owner Approve/Dismiss only.",
      ].filter(Boolean).join(" "),
      proposed_action: copy.proposed,
      status: persisted?.status ?? "pending",
      decided_by: persisted?.decided_by ?? null,
      decided_at: persisted?.decided_at ?? null,
      outcome: persisted?.outcome ?? null,
      handoff_payload: {
        kind: "demand_recommendation",
        recommendation: rec,
        signal,
        apply_externally: false,
        price_changes_allowed: false,
        calendar_writes_allowed: false,
      },
    }));
  }

  // Always surface a week-level demand brief when pressure is elevated.
  if (demand.pressure_score >= 3) {
    const briefId = actionDraftId({
      propertyId,
      targetDate: weekStart || "general",
      domain: "demand",
    });
    if (!decisionsByDraftId[briefId] || decisionsByDraftId[briefId].status === "pending") {
      const persisted = decisionsByDraftId[briefId] ?? null;
      drafts.unshift(createActionDraft({
        id: briefId,
        property_id: propertyId,
        domain: "demand",
        owner_bot: "cortana",
        target_date: weekStart || "general",
        severity: demand.pressure_label === "elevated" ? "high" : "medium",
        title: `Demand pressure ${demand.pressure_label} · review ops moves`,
        rationale: demand.message,
        proposed_action: "One move: work the demand drafts in the approval queue (min-stay, channel-mix, off-market). Nothing auto-applies to PriceLabs, Hospitable, or OTAs.",
        status: persisted?.status ?? "pending",
        decided_by: persisted?.decided_by ?? null,
        decided_at: persisted?.decided_at ?? null,
        outcome: persisted?.outcome ?? null,
        handoff_payload: {
          kind: "demand_pressure_brief",
          pressure_score: demand.pressure_score,
          pressure_label: demand.pressure_label,
          apply_externally: false,
        },
      }));
    }
  }

  return drafts;
}
