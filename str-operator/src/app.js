import { syncOwnerCalendar } from "./connectors/hospitable.js";
import { syncPriceLabsComps } from "./connectors/pricelabs.js";
import { connectorStatus } from "./connectors/slots.js";
import { feedbackStatus, parseFeedbackInput } from "./engine/feedback.js";
import { isValidHandoff } from "./engine/handoff.js";
import { buildPriceLabsSummary } from "./engine/pricelabs.js";
import { roadmapStatus } from "./engine/roadmap.js";
import { guestVettingGuide, lintGuestVettingText } from "./engine/vetting.js";
import {
  parseCompetitor,
  parseCompetitorImport,
  parseCompetitorNight,
  parseNightAsking,
  parseOverride,
  parsePropertyProfile,
  parseSetupConfirm,
} from "./forms.js";
import { logError, logInfo } from "./log.js";
import {
  loadLearningEvents,
  loadLearningState,
  loadPriceLabsSnapshots,
  recordFeedback,
} from "./repo.js";
import { credentialBridgeStatus, optionalSecretStatus, secretStatus } from "./secrets.js";
import {
  DEFAULT_PROPERTY_ID,
  buildOnePagerMetrics,
  buildReadiness,
  clearSampleCompetitors,
  competitorCount,
  confirmAllSetup,
  confirmEvent,
  confirmSetupField,
  curationSummary,
  exportCompetitorSet,
  importCompetitorSet,
  insertCompetitor,
  latestSyncExtras,
  loadWorkspace,
  removeCompetitor,
  resolveWindow,
  saveCompetitorOverride,
  setupReviewSummary,
  updateCompetitor,
  updateNightAsking,
  updatePropertyProfile,
  upsertCompetitorNight,
  weeklyPlan,
} from "./store.js";
import { competitorsPage, connectorsPage, dashboardPage, setupPage, vettingPage, weekPage } from "./views/page.js";

function todayDenver() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function redirect(location) {
  return new Response(null, { status: 303, headers: { location } });
}

function safeReturnPath(raw, fallback = "/") {
  const value = String(raw ?? "").trim();
  if (value === "/" || value === "/week" || value === "/connectors" || value === "/competitors" || value === "/setup") {
    return value;
  }
  return fallback;
}

async function readForm(request) {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = await request.json();
    return new Map(Object.entries(body ?? {}).map(([key, value]) => [key, value == null ? "" : String(value)]));
  }
  if (!type) return new Map();
  const data = await request.formData();
  return data;
}

function statusOf(env, extras = {}) {
  return {
    secrets: secretStatus(env),
    optional_secrets: optionalSecretStatus(env),
    credential_bridge: credentialBridgeStatus(env),
    connectors: connectorStatus(env, extras),
    feedback: feedbackStatus(extras.learning ?? null),
    providers: {
      cursor: "weekly plan prompt; deterministic stub by default (no Cursor API key required)",
      grokbot: "normalization prompt; local stub by default (Cursor Grokbot subscription is not this key)",
      gemini: "discovery uses local sample docs; Gemini key not required",
    },
  };
}

function windowFromUrl(url) {
  const start = url.searchParams.get("start") || undefined;
  const daysRaw = url.searchParams.get("days");
  const days = daysRaw != null && daysRaw !== "" ? Number(daysRaw) : undefined;
  const propertyId = url.searchParams.get("property_id") || DEFAULT_PROPERTY_ID;
  const week = resolveWindow({ start, days });
  return { propertyId, week, start: week[0], end: week[week.length - 1] };
}

export async function handle(request, ctx) {
  const url = new URL(request.url);
  const env = ctx.env ?? {};
  const notice = url.searchParams.get("error");
  const scope = windowFromUrl(url);
  try {
    logInfo(env, "request", { method: request.method, path: url.pathname });
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, app: "str-operator" });
    }
    if (request.method === "GET" && url.pathname === "/api/status") {
      const extras = await latestSyncExtras(ctx.store, scope);
      const learning = await loadLearningState(ctx.store, { propertyId: scope.propertyId });
      return json(statusOf(env, { ...extras, learning }));
    }
    if (request.method === "GET" && url.pathname === "/api/readiness") {
      return json(await buildReadiness(ctx.store, env, scope));
    }
    if (request.method === "GET" && url.pathname === "/api/learning") {
      const workspace = await loadWorkspace(ctx.store, { propertyId: scope.propertyId });
      const nights = workspace.nights.filter((night) => night.night >= scope.start && night.night <= scope.end);
      const snapshots = await loadPriceLabsSnapshots(ctx.store, scope);
      const priceLabs = buildPriceLabsSummary(snapshots, nights);
      const learning = await loadLearningState(ctx.store, {
        propertyId: scope.propertyId,
        workspace,
        priceLabs,
      });
      return json(learning);
    }
    if (request.method === "GET" && url.pathname === "/api/roadmap") {
      return json(roadmapStatus());
    }
    if (request.method === "GET" && url.pathname === "/api/actions") {
      const workspace = await weeklyPlan(ctx.store, env, {
        allowLive: false,
        fetchImpl: ctx.fetchImpl,
        propertyId: scope.propertyId,
        week: scope.week,
      });
      return json({
        property_id: workspace.plan.property_id,
        week_start: workspace.plan.week_start,
        week_end: workspace.plan.week_end,
        priors: workspace.plan.priors,
        actions: workspace.plan.actions,
        approval_queue: workspace.plan.approval_queue ?? [],
        guardrails: workspace.plan.guardrails ?? { by_night: {}, flagged_nights: [] },
        tax: workspace.plan.tax ?? null,
        demand: workspace.plan.demand ?? null,
      });
    }
    if (request.method === "GET" && url.pathname === "/api/tax") {
      const workspace = await weeklyPlan(ctx.store, env, {
        allowLive: false,
        fetchImpl: ctx.fetchImpl,
        propertyId: scope.propertyId,
        week: scope.week,
      });
      return json(workspace.plan.tax ?? { error: "tax_unavailable" });
    }
    if (request.method === "GET" && url.pathname === "/api/demand") {
      const workspace = await weeklyPlan(ctx.store, env, {
        allowLive: false,
        fetchImpl: ctx.fetchImpl,
        propertyId: scope.propertyId,
        week: scope.week,
      });
      return json(workspace.plan.demand ?? { error: "demand_unavailable" });
    }
    if (request.method === "GET" && url.pathname === "/api/credentials") {
      return json({
        property_id: scope.propertyId,
        required: secretStatus(env),
        optional: optionalSecretStatus(env),
        bridge: credentialBridgeStatus(env),
      });
    }
    if (request.method === "GET" && url.pathname === "/api/handoffs") {
      const rows = await loadLearningEvents(ctx.store, { propertyId: scope.propertyId, limit: 200 });
      const handoffs = rows
        .filter((row) => row.status === "handoff_written" && row.handoff_json)
        .map((row) => {
          let doc = null;
          try { doc = JSON.parse(row.handoff_json); } catch { doc = null; }
          return {
            action_draft_id: row.action_draft_id,
            night: row.night,
            owner_bot: row.owner_bot,
            decided_by: row.decided_by,
            created_at: row.created_at,
            handoff: doc,
            valid: isValidHandoff(doc),
          };
        });
      return json({ property_id: scope.propertyId, handoffs });
    }
    const decideMatch = url.pathname.match(/^\/(?:api\/)?actions\/([^/]+)\/decide$/);
    if (request.method === "POST" && decideMatch) {
      let draftId = decideMatch[1];
      try { draftId = decodeURIComponent(draftId); } catch { /* keep raw */ }
      const form = await readForm(request);
      const wantsHtml = !url.pathname.startsWith("/api/") || String(form.get("format") ?? "") === "html";
      if (!form.get("action_draft_id")) form.set("action_draft_id", draftId);
      // Infer night from canonical action draft id `act:<property>:<date>:<domain>` if not supplied.
      if (!form.get("night") && !form.get("target_date")) {
        const parts = draftId.split(":");
        if (parts.length >= 4 && /^\d{4}-\d{2}-\d{2}$/.test(parts[2])) {
          form.set("night", parts[2]);
        }
      }
      const parsed = parseFeedbackInput(form);
      const back = safeReturnPath(form.get("return_to"), "/");
      if (parsed.error) {
        if (wantsHtml && !url.pathname.startsWith("/api/")) {
          return redirect(`${back}?error=${encodeURIComponent(parsed.error)}`);
        }
        return json({ ok: false, error: parsed.error }, 400);
      }
      const workspace = await loadWorkspace(ctx.store, { propertyId: scope.propertyId });
      const snapshots = await loadPriceLabsSnapshots(ctx.store, scope);
      const priceLabs = buildPriceLabsSummary(snapshots, workspace.nights);
      const entry = await recordFeedback(ctx.store, parsed, {
        propertyId: scope.propertyId,
        nights: workspace.nights,
        competitors: workspace.competitors,
        priceLabsByNight: priceLabs.by_night,
      });
      const learning = await loadLearningState(ctx.store, {
        propertyId: scope.propertyId,
        workspace,
        priceLabs,
      });
      if (wantsHtml && !url.pathname.startsWith("/api/")) {
        const label = entry.status === "handoff_written"
          ? `Approved ${entry.night} — handoff written for ${entry.action_draft.owner_bot} (no auto-exec).`
          : entry.status === "dismissed"
            ? `Dismissed ${entry.night}.`
            : `Logged decision for ${entry.night}.`;
        return redirect(`${back}?error=${encodeURIComponent(label)}`);
      }
      return json({
        ok: true,
        action_draft: entry.action_draft,
        handoff: entry.handoff ?? null,
        entry,
        learning,
      }, 200);
    }
    if (request.method === "POST" && (url.pathname === "/api/feedback" || url.pathname === "/feedback")) {
      const form = await readForm(request);
      const parsed = parseFeedbackInput(form);
      const isApi = url.pathname === "/api/feedback";
      const back = safeReturnPath(form.get("return_to"), "/");
      if (parsed.error) {
        if (isApi) return json({ ok: false, error: parsed.error }, 400);
        return redirect(`${back}?error=${encodeURIComponent(parsed.error)}`);
      }
      const workspace = await loadWorkspace(ctx.store, { propertyId: scope.propertyId });
      const snapshots = await loadPriceLabsSnapshots(ctx.store, scope);
      const priceLabs = buildPriceLabsSummary(snapshots, workspace.nights);
      const entry = await recordFeedback(ctx.store, parsed, {
        propertyId: scope.propertyId,
        nights: workspace.nights,
        competitors: workspace.competitors,
        priceLabsByNight: priceLabs.by_night,
      });
      const learning = await loadLearningState(ctx.store, {
        propertyId: scope.propertyId,
        workspace,
        priceLabs,
      });
      if (isApi) return json({ ok: true, entry, action_draft: entry.action_draft, learning }, 201);
      const label = entry.night === "general" ? "general note" : `${entry.night} (${entry.action.replaceAll("_", " ")})`;
      return redirect(`${back}?error=${encodeURIComponent(`Logged feedback for ${label}. Self-learning summary updated.`)}`);
    }
    if (
      request.method === "GET"
      && (url.pathname === "/" || url.pathname === "/week" || url.pathname === "/api/week" || url.pathname === "/api/summary")
    ) {
      const workspace = await weeklyPlan(ctx.store, env, {
        allowLive: false,
        fetchImpl: ctx.fetchImpl,
        propertyId: scope.propertyId,
        week: scope.week,
      });
      if (url.pathname === "/api/week") return json(workspace.plan);
      if (url.pathname === "/week") return html(weekPage({ workspace, plan: workspace.plan, notice }));
      const readiness = await buildReadiness(ctx.store, env, scope);
      const extras = await latestSyncExtras(ctx.store, scope);
      const status = statusOf(env, {
        hospitable: workspace.hospitable?.ok ? workspace.hospitable : extras.hospitable,
        pricelabs: workspace.plan.price_labs?.connected ? workspace.plan.price_labs : extras.pricelabs,
        learning: workspace.learning,
      });
      const summary = buildOnePagerMetrics({ workspace, plan: workspace.plan, readiness });
      if (url.pathname === "/api/summary") {
        return json({ ...summary, connectors: status.connectors, feedback: status.feedback });
      }
      return html(dashboardPage({
        workspace,
        plan: workspace.plan,
        summary,
        status,
        curation: readiness.curation,
        review: readiness.review,
        readiness,
        notice,
      }));
    }
    if (request.method === "POST" && url.pathname === "/week/refresh") {
      const form = await readForm(request);
      const back = safeReturnPath(form.get("return_to"), "/week");
      const refreshed = await weeklyPlan(ctx.store, env, { allowLive: true, fetchImpl: ctx.fetchImpl });
      if (back === "/") {
        const parts = [];
        if (refreshed.hospitable?.ok) {
          const conv = refreshed.hospitable.learning?.converted ?? 0;
          parts.push(`Hospitable: ${refreshed.hospitable.booked} booked, ${refreshed.hospitable.open} open${conv ? ` (${conv} newly booked)` : ""}`);
        } else if (refreshed.hospitable?.error) {
          parts.push(refreshed.hospitable.error);
        }
        if (refreshed.plan.price_labs?.connected) {
          parts.push(`PriceLabs: ${refreshed.plan.price_labs.comps.length} nights (${refreshed.plan.price_labs.listings_used ?? "?"} comps)`);
        }
        const msg = parts.length ? parts.join(" · ") : "Refreshed weekly plan.";
        return redirect(`/?error=${encodeURIComponent(msg)}`);
      }
      return redirect(back);
    }
    if (request.method === "POST" && url.pathname === "/week/asking") {
      const form = await readForm(request);
      const parsed = parseNightAsking(form);
      if (parsed.error) return redirect(`/week?error=${encodeURIComponent(parsed.error)}`);
      const authorizedBy = String(form.get("authorized_by") ?? form.get("decided_by") ?? "").trim() || null;
      const suggestedRaw = form.get("suggested_cents");
      const suggestedCents = suggestedRaw != null && String(suggestedRaw).trim() !== ""
        ? Number(suggestedRaw)
        : null;
      const saved = await updateNightAsking(
        ctx.store,
        "breckhaus-aframe",
        parsed.night,
        parsed.asking_cents,
        {
          authorizedBy,
          suggestedCents: Number.isFinite(suggestedCents) ? suggestedCents : null,
          source: "manual",
        },
      );
      if (!saved) return redirect("/week?error=That%20night%20is%20not%20on%20the%20calendar.");
      if (saved.error) {
        return redirect(`/week?error=${encodeURIComponent(`${saved.error} Or Approve the pricing draft on the Dashboard queue.`)}`);
      }
      return redirect(`/week?error=${encodeURIComponent(
        parsed.asking_cents == null
          ? `Cleared the asking rate for ${parsed.night}.`
          : `Saved asking rate for ${parsed.night}${saved.authorized_by ? ` (authorized by ${saved.authorized_by})` : ""}. Nothing pushed to PriceLabs or Hospitable.`,
      )}`);
    }
    if (request.method === "GET" && url.pathname === "/api/competitors/export") {
      const workspace = await weeklyPlan(ctx.store, env, { allowLive: false });
      const curation = await curationSummary(ctx.store);
      const payload = exportCompetitorSet(workspace.competitors, curation);
      return new Response(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "content-disposition": 'attachment; filename="str-operator-competitors.json"',
        },
      });
    }
    if (request.method === "GET" && (url.pathname === "/competitors" || url.pathname === "/api/competitors")) {
      const workspace = await weeklyPlan(ctx.store, env, { allowLive: false });
      const curation = await curationSummary(ctx.store);
      if (url.pathname === "/api/competitors") {
        return json({
          curation,
          competitors: workspace.competitors.map((row) => ({
            id: row.id,
            name: row.name,
            display_rank: row.display_rank,
            score_rank: row.score_rank,
            similarity: row.similarity,
            closest: row.closest,
            included: row.included,
            auto_closest: row.auto_closest,
            rank_override: row.rank_override,
            closest_override: row.closest_override,
            town: row.town,
            sqft: row.sqft,
            distance_miles: row.distance_miles,
            bedrooms: row.bedrooms,
            bathrooms: row.bathrooms,
            view_label: row.view_label,
            elevation_ft: row.elevation_ft,
            year_built: row.year_built,
            year_renovated: row.year_renovated,
            hot_tub: row.hot_tub,
            sauna: row.sauna,
            pet_policy: row.pet_policy,
            rating: row.rating,
            review_count: row.review_count,
            signal_source: row.signal_source,
            sample: row.signal_source !== "owner-entered",
          })),
        });
      }
      return html(competitorsPage({ workspace, curation, notice }));
    }
    if (request.method === "POST" && url.pathname === "/competitors") {
      const count = await competitorCount(ctx.store);
      if (count >= 10) return redirect("/competitors?error=The%20set%20already%20has%2010.%20Leave%20one%20out%20before%20adding%20another.");
      const parsed = parseCompetitor(await readForm(request), { id: `owner-${crypto.randomUUID()}`, checked: todayDenver() });
      if (parsed.error) return redirect(`/competitors?error=${encodeURIComponent(parsed.error)}`);
      await insertCompetitor(ctx.store, parsed.competitor, parsed.night);
      return redirect(`/competitors#${parsed.competitor.id}`);
    }
    if (request.method === "POST" && url.pathname === "/competitors/clear-samples") {
      const removed = await clearSampleCompetitors(ctx.store);
      return redirect(`/competitors?error=${encodeURIComponent(`Removed ${removed} sample competitor${removed === 1 ? "" : "s"}. Add 5 to 10 properties you curate.`)}`);
    }
    if (request.method === "POST" && url.pathname === "/competitors/import") {
      const parsed = parseCompetitorImport(await readForm(request));
      if (parsed.error) return redirect(`/competitors?error=${encodeURIComponent(parsed.error)}`);
      const imported = await importCompetitorSet(ctx.store, parsed.competitors, {
        checked: todayDenver(),
        replace: parsed.replace,
      });
      if (!imported.ok) return redirect(`/competitors?error=${encodeURIComponent(imported.error)}`);
      return redirect(`/competitors?error=${encodeURIComponent(
        `Imported ${imported.written} competitor${imported.written === 1 ? "" : "s"} and ${imported.nights} night signal${imported.nights === 1 ? "" : "s"}${imported.replaced ? " after clearing the set" : ""}.`,
      )}`);
    }
    const removeMatch = url.pathname.match(/^\/competitors\/([a-z0-9-]+)\/remove$/);
    if (request.method === "POST" && removeMatch) {
      const removed = await removeCompetitor(ctx.store, removeMatch[1]);
      if (!removed) return redirect("/competitors?error=That%20competitor%20is%20not%20in%20the%20set.");
      return redirect(`/competitors?error=${encodeURIComponent(`Removed ${removed.id} from the set.`)}`);
    }
    const editMatch = url.pathname.match(/^\/competitors\/([a-z0-9-]+)\/edit$/);
    if (request.method === "POST" && editMatch) {
      const parsed = parseCompetitor(await readForm(request), {
        id: editMatch[1],
        checked: todayDenver(),
      });
      if (parsed.error) return redirect(`/competitors?error=${encodeURIComponent(parsed.error)}`);
      const saved = await updateCompetitor(ctx.store, editMatch[1], parsed.competitor);
      if (!saved) return redirect("/competitors?error=That%20competitor%20is%20not%20in%20the%20set.");
      if (parsed.night) {
        await upsertCompetitorNight(ctx.store, editMatch[1], parsed.night, {
          source: "owner-entered",
          checked: todayDenver(),
          confidence: "owner",
        });
      }
      return redirect(`/competitors?error=${encodeURIComponent(`Saved ${parsed.competitor.name} as owner-entered.`)}#${editMatch[1]}`);
    }
    const nightMatch = url.pathname.match(/^\/competitors\/([a-z0-9-]+)\/night$/);
    if (request.method === "POST" && nightMatch) {
      const parsed = parseCompetitorNight(await readForm(request));
      if (parsed.error) return redirect(`/competitors?error=${encodeURIComponent(parsed.error)}`);
      const saved = await upsertCompetitorNight(ctx.store, nightMatch[1], parsed.night, {
        source: "owner-entered",
        checked: todayDenver(),
        confidence: "owner",
      });
      if (!saved) return redirect("/competitors?error=That%20competitor%20is%20not%20in%20the%20set.");
      return redirect(`/competitors?error=${encodeURIComponent(`Saved night ${parsed.night.night} for ${nightMatch[1]}.`)}#${nightMatch[1]}`);
    }
    const override = url.pathname.match(/^\/competitors\/([a-z0-9-]+)$/);
    if (request.method === "POST" && override) {
      const parsed = parseOverride(await readForm(request));
      if (parsed.error) return redirect(`/competitors?error=${encodeURIComponent(parsed.error)}`);
      const saved = await saveCompetitorOverride(ctx.store, override[1], parsed);
      if (!saved) return redirect("/competitors?error=That%20competitor%20is%20not%20in%20the%20set.");
      return redirect(`/competitors#${override[1]}`);
    }
    if (request.method === "GET" && (url.pathname === "/setup" || url.pathname === "/api/setup")) {
      const workspace = await weeklyPlan(ctx.store, env, { allowLive: false });
      const review = await setupReviewSummary(ctx.store);
      if (url.pathname === "/api/setup") {
        return json({
          review,
          fields: workspace.fields.map((field) => ({
            field_key: field.field_key,
            value: JSON.parse(field.value_json),
            source: field.source,
            last_checked: field.last_checked,
            confidence: field.confidence,
            provider: field.provider,
            mode: field.mode,
          })),
          events: workspace.events,
        });
      }
      return html(setupPage({ workspace, review, notice }));
    }
    const setupConfirm = url.pathname.match(/^\/setup\/([a-z0-9_]+)\/confirm$/);
    if (request.method === "POST" && setupConfirm) {
      const parsed = parseSetupConfirm(await readForm(request));
      if (parsed.error) return redirect(`/setup?error=${encodeURIComponent(parsed.error)}`);
      const saved = await confirmSetupField(ctx.store, setupConfirm[1], {
        checked: todayDenver(),
        note: parsed.note,
      });
      if (!saved) return redirect("/setup?error=That%20setup%20field%20was%20not%20found.");
      return redirect(`/setup?error=${encodeURIComponent(`Marked ${saved.field_key} as owner-confirmed on ${saved.last_checked}.`)}`);
    }
    const eventConfirm = url.pathname.match(/^\/setup\/events\/([^/]+)\/confirm$/);
    if (request.method === "POST" && eventConfirm) {
      const parsed = parseSetupConfirm(await readForm(request));
      if (parsed.error) return redirect(`/setup?error=${encodeURIComponent(parsed.error)}`);
      let eventId = eventConfirm[1];
      try { eventId = decodeURIComponent(eventId); } catch { /* keep raw */ }
      const saved = await confirmEvent(ctx.store, eventId, {
        checked: todayDenver(),
        note: parsed.note,
      });
      if (!saved) return redirect("/setup?error=That%20event%20was%20not%20found.");
      return redirect(`/setup?error=${encodeURIComponent(`Marked event ${saved.id} as owner-confirmed on ${saved.last_checked}.`)}`);
    }
    if (request.method === "POST" && url.pathname === "/setup/property") {
      const parsed = parsePropertyProfile(await readForm(request));
      if (parsed.error) return redirect(`/setup?error=${encodeURIComponent(parsed.error)}`);
      const saved = await updatePropertyProfile(ctx.store, "breckhaus-aframe", parsed, {
        checked: todayDenver(),
      });
      if (!saved) return redirect("/setup?error=The%20Breckhaus%20property%20row%20was%20not%20found.");
      return redirect(`/setup?error=${encodeURIComponent(`Saved Breckhaus year and elevation. Checked ${saved.profile_checked}.`)}`);
    }
    if (request.method === "POST" && url.pathname === "/setup/confirm-all") {
      const parsed = parseSetupConfirm(await readForm(request));
      if (parsed.error) return redirect(`/setup?error=${encodeURIComponent(parsed.error)}`);
      const saved = await confirmAllSetup(ctx.store, {
        checked: todayDenver(),
        note: parsed.note,
      });
      return redirect(`/setup?error=${encodeURIComponent(
        `Confirmed ${saved.fields} field${saved.fields === 1 ? "" : "s"} and ${saved.events} event${saved.events === 1 ? "" : "s"} on ${saved.checked}.`,
      )}`);
    }
    if (request.method === "GET" && url.pathname === "/connectors") {
      const extras = await latestSyncExtras(ctx.store);
      const learning = await loadLearningState(ctx.store);
      return html(connectorsPage({ status: statusOf(env, { ...extras, learning }), notice }));
    }
    if (request.method === "GET" && url.pathname === "/api/vetting") {
      return json(guestVettingGuide());
    }
    if (request.method === "GET" && url.pathname === "/vetting") {
      return html(vettingPage({ guide: guestVettingGuide(), check: null, draftText: "", notice }));
    }
    if (request.method === "POST" && (url.pathname === "/api/vetting/check" || url.pathname === "/vetting/check")) {
      const form = await readForm(request);
      const text = String(form.get("text") ?? "").slice(0, 4000);
      // Stateless lint: never persists guest text or PII to the database.
      const check = lintGuestVettingText(text);
      if (url.pathname === "/api/vetting/check") {
        return json({ ...check, stores_guest_pii: false, send_allowed: false });
      }
      return html(vettingPage({ guide: guestVettingGuide(), check, draftText: text, notice }));
    }
    if (request.method === "GET" && url.pathname === "/api/connectors/hospitable") {
      const extras = await latestSyncExtras(ctx.store);
      return json({
        vendor: "hospitable",
        read_only: true,
        connectors: connectorStatus(env, extras),
      });
    }
    if (request.method === "GET" && url.pathname === "/api/connectors/pricelabs") {
      const extras = await latestSyncExtras(ctx.store, scope);
      const workspace = await loadWorkspace(ctx.store, { propertyId: scope.propertyId });
      const nights = workspace.nights.filter((night) => night.night >= scope.start && night.night <= scope.end);
      const snapshots = await loadPriceLabsSnapshots(ctx.store, scope);
      return json({
        vendor: "pricelabs",
        read_only: true,
        summary: buildPriceLabsSummary(snapshots, nights),
        connectors: connectorStatus(env, extras),
      });
    }
    if (request.method === "POST" && url.pathname === "/connectors/hospitable/sync") {
      const form = await readForm(request);
      const back = safeReturnPath(form.get("return_to"), "/connectors");
      const sync = await syncOwnerCalendar({
        store: ctx.store,
        env,
        propertyId: scope.propertyId,
        week: scope.week,
        fetchImpl: ctx.fetchImpl,
      });
      if (url.searchParams.get("format") === "json" || (request.headers.get("accept") || "").includes("application/json")) {
        return json(sync, sync.ok ? 200 : (sync.code === "key_missing" ? 503 : 502));
      }
      if (!sync.ok) {
        return redirect(`${back}?error=${encodeURIComponent(sync.error || "Hospitable sync failed.")}`);
      }
      const conv = sync.learning?.converted ?? 0;
      const convNote = conv ? ` ${conv} newly booked night${conv === 1 ? "" : "s"} recorded for self-learning.` : "";
      return redirect(`${back}?error=` + encodeURIComponent(
        `Pulled ${sync.written} nights from Hospitable (${sync.open} open, ${sync.booked} booked).${convNote} Read-only.`,
      ));
    }
    if (request.method === "POST" && url.pathname === "/connectors/pricelabs/sync") {
      const form = await readForm(request);
      const back = safeReturnPath(form.get("return_to"), "/connectors");
      const property = await ctx.store.get("SELECT bedrooms FROM properties WHERE id = ?", [scope.propertyId]);
      const sync = await syncPriceLabsComps({
        store: ctx.store,
        env,
        propertyId: scope.propertyId,
        week: scope.week,
        bedrooms: property?.bedrooms ?? 3,
        fetchImpl: ctx.fetchImpl,
      });
      if (url.searchParams.get("format") === "json" || (request.headers.get("accept") || "").includes("application/json")) {
        return json(sync, sync.ok ? 200 : (sync.code === "key_missing" ? 503 : 502));
      }
      if (!sync.ok) {
        return redirect(`${back}?error=${encodeURIComponent(sync.error || "PriceLabs sync failed.")}`);
      }
      return redirect(`${back}?error=` + encodeURIComponent(
        `Pulled ${sync.written} PriceLabs comp nights (${sync.listings_used ?? "?"} nearby 3BR listings). Read-only.`,
      ));
    }
    return html(layoutMissing(), 404);
  } catch (error) {
    logError(env, "request_failed", error);
    return json({ error: "request_failed" }, 500);
  }
}

function layoutMissing() {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not found</title></head><body><p>That page is not in the operator tool.</p><p><a href="/">Dashboard</a></p></body></html>`;
}
