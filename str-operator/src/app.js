import { syncOwnerCalendar } from "./connectors/hospitable.js";
import { connectorStatus } from "./connectors/slots.js";
import { weekDates } from "./engine/dates.js";
import { feedbackStatus, recordFeedback } from "./engine/feedback.js";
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
import { secretStatus } from "./secrets.js";
import {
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
  removeCompetitor,
  saveCompetitorOverride,
  setupReviewSummary,
  updateCompetitor,
  updateNightAsking,
  updatePropertyProfile,
  upsertCompetitorNight,
  weeklyPlan,
} from "./store.js";
import { competitorsPage, connectorsPage, dashboardPage, setupPage, weekPage } from "./views/page.js";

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

async function readForm(request) {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = await request.json();
    return new Map(Object.entries(body).map(([key, value]) => [key, value == null ? "" : String(value)]));
  }
  const data = await request.formData();
  return data;
}

function statusOf(env, extras = {}) {
  return {
    secrets: secretStatus(env),
    connectors: connectorStatus(env, extras),
    feedback: feedbackStatus(),
    providers: {
      cursor: "weekly plan prompt; deterministic stub by default (no Cursor API key required)",
      grokbot: "normalization prompt; local stub by default (Cursor Grokbot subscription is not this key)",
      gemini: "discovery uses local sample docs; Gemini key not required",
    },
  };
}

export async function handle(request, ctx) {
  const url = new URL(request.url);
  const env = ctx.env ?? {};
  const notice = url.searchParams.get("error");
  try {
    logInfo(env, "request", { method: request.method, path: url.pathname });
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, app: "str-operator" });
    }
    if (request.method === "GET" && url.pathname === "/api/status") return json(statusOf(env));
    if (request.method === "GET" && url.pathname === "/api/readiness") {
      return json(await buildReadiness(ctx.store, env));
    }
    if (request.method === "POST" && url.pathname === "/api/feedback") {
      try {
        recordFeedback();
      } catch (error) {
        if (error.code === "feedback_stub") return json(feedbackStatus(), 501);
        throw error;
      }
    }
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/week" || url.pathname === "/api/week")) {
      const workspace = await weeklyPlan(ctx.store, env, { allowLive: false, fetchImpl: ctx.fetchImpl });
      if (url.pathname === "/api/week") return json(workspace.plan);
      if (url.pathname === "/week") return html(weekPage({ workspace, plan: workspace.plan, notice }));
      const readiness = await buildReadiness(ctx.store, env);
      return html(dashboardPage({
        workspace,
        plan: workspace.plan,
        status: statusOf(env, { hospitable: workspace.hospitable }),
        curation: readiness.curation,
        review: readiness.review,
        readiness,
        notice,
      }));
    }
    if (request.method === "POST" && url.pathname === "/week/refresh") {
      await weeklyPlan(ctx.store, env, { allowLive: true, fetchImpl: ctx.fetchImpl });
      return redirect("/week");
    }
    if (request.method === "POST" && url.pathname === "/week/asking") {
      const parsed = parseNightAsking(await readForm(request));
      if (parsed.error) return redirect(`/week?error=${encodeURIComponent(parsed.error)}`);
      const saved = await updateNightAsking(ctx.store, "breckhaus-aframe", parsed.night, parsed.asking_cents);
      if (!saved) return redirect("/week?error=That%20night%20is%20not%20on%20the%20calendar.");
      return redirect(`/week?error=${encodeURIComponent(
        parsed.asking_cents == null
          ? `Cleared the asking rate for ${parsed.night}.`
          : `Saved asking rate for ${parsed.night}.`,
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
      return html(connectorsPage({ status: statusOf(env), notice }));
    }
    if (request.method === "GET" && url.pathname === "/api/connectors/hospitable") {
      return json({
        vendor: "hospitable",
        read_only: true,
        connectors: connectorStatus(env),
      });
    }
    if (request.method === "POST" && url.pathname === "/connectors/hospitable/sync") {
      const sync = await syncOwnerCalendar({
        store: ctx.store,
        env,
        week: weekDates(),
        fetchImpl: ctx.fetchImpl,
      });
      if (url.searchParams.get("format") === "json" || (request.headers.get("accept") || "").includes("application/json")) {
        return json(sync, sync.ok ? 200 : (sync.code === "key_missing" ? 503 : 502));
      }
      if (!sync.ok) {
        return redirect(`/connectors?error=${encodeURIComponent(sync.error || "Hospitable sync failed.")}`);
      }
      return redirect("/connectors?error=" + encodeURIComponent(
        `Pulled ${sync.written} nights from Hospitable (${sync.open} open, ${sync.booked} booked). Read-only.`,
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
