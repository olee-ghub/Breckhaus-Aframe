import { formatDate, formatDollarsCompact } from "../engine/dates.js";
import { fieldLabel } from "../engine/similarity.js";

const NAV = [
  ["/", "Dashboard"],
  ["/week", "Weekly plan"],
  ["/competitors", "Competitors"],
  ["/vetting", "Guest vetting"],
  ["/setup", "Market setup"],
  ["/connectors", "Connectors"],
];

const SIGNALS = {
  undercutting: "Undercutting",
  sold_out: "Sold out",
  shared_slow_date: "Same slow date",
  withheld: "Comparison withheld",
  unknown: "Snapshot missing",
};

const PETS = {
  no_pets: "No pets",
  pets_allowed: "Pets allowed",
  pets_on_request: "Pets on request",
};

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function yesNo(value) {
  if (value == null) return "Not on file";
  return value ? "Yes" : "No";
}

function amenities(list) {
  if (!list?.length) return "Not on file";
  return list.map((item) => item.replaceAll("_", " ")).join(", ");
}

function shortDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso ?? ""))) return String(iso ?? "");
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function centsOrDash(cents) {
  return cents == null ? "—" : formatDollarsCompact(cents);
}

function pctOrDash(value) {
  return value == null ? "—" : `${Math.round(value)}%`;
}

function deltaClass(cents) {
  if (cents == null) return "muted";
  if (cents > 5000) return "warn";
  if (cents < -5000) return "good";
  return "neutral";
}

function layout({ title, path, notice, body, banner }) {
  const links = NAV.map(([href, label]) => {
    const current = path === href ? ' aria-current="page"' : "";
    return `<a href="${href}"${current}>${label}</a>`;
  }).join("");
  const alert = notice ? `<p class="alert" role="alert">${escapeHtml(notice)}</p>` : "";
  const bannerText = banner
    || "Sample week of December 14, 2026. Suggestions only — read-only connectors. Nothing is auto-posted, repriced, or written back.";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${escapeHtml(title)}</title>
  <style>${CSS}</style>
</head>
<body>
  <a class="skip" href="#content">Skip to content</a>
  <header class="top">
    <div class="top-row">
      <div>
        <p class="eyebrow">STR Operator</p>
        <p class="brand">Breckhaus Aframe · Summit County</p>
      </div>
      <nav class="nav" aria-label="Sections">${links}</nav>
    </div>
  </header>
  <main id="content">
    <p class="banner">${escapeHtml(bannerText)}</p>
    ${alert}
    ${body}
  </main>
</body>
</html>`;
}

function quickFeedbackForm({ night, returnTo = "/" }) {
  return `<details class="inline-log">
    <summary>Log move</summary>
    <form method="post" action="/feedback" class="compact-form">
      <input type="hidden" name="night" value="${escapeHtml(night)}">
      <input type="hidden" name="return_to" value="${escapeHtml(returnTo)}">
      <div class="form-row">
        <label>Action
          <select name="action">
            <option value="followed_move">Followed move</option>
            <option value="adjusted_rate">Adjusted rate</option>
            <option value="held_rate">Held rate</option>
            <option value="posted_ig">Posted IG draft</option>
            <option value="dismissed">Dismissed</option>
            <option value="note">Note</option>
          </select>
        </label>
        <label>Outcome
          <select name="outcome">
            <option value="pending">Pending</option>
            <option value="booked">Booked</option>
            <option value="still_open">Still open</option>
          </select>
        </label>
        <label>Rate tested ($)
          <input name="asking" inputmode="decimal" placeholder="Optional">
        </label>
      </div>
      <label>Short note <input name="note" maxlength="500" placeholder="e.g. Trimmed to $410 in PriceLabs"></label>
      <button type="submit">Save to learning loop</button>
    </form>
  </details>`;
}

function approvalQueueForm({ draft, returnTo = "/" }) {
  const actionPath = `/actions/${encodeURIComponent(draft.id)}/decide`;
  return `<div class="queue-actions">
    <form method="post" action="${actionPath}" class="inline-form">
      <input type="hidden" name="return_to" value="${escapeHtml(returnTo)}">
      <input type="hidden" name="status" value="approved">
      <input type="hidden" name="night" value="${escapeHtml(draft.target_date)}">
      <label class="sr-only" for="decider-${escapeHtml(draft.id)}-approve">Approver</label>
      <select id="decider-${escapeHtml(draft.id)}-approve" name="decided_by">
        <option value="oliver">Oliver</option>
        <option value="kristine">Kristine</option>
      </select>
      <button type="submit">Approve → handoff</button>
    </form>
    <form method="post" action="${actionPath}" class="inline-form">
      <input type="hidden" name="return_to" value="${escapeHtml(returnTo)}">
      <input type="hidden" name="status" value="dismissed">
      <input type="hidden" name="night" value="${escapeHtml(draft.target_date)}">
      <input type="hidden" name="decided_by" value="oliver">
      <button type="submit" class="ghost">Dismiss</button>
    </form>
  </div>`;
}

export function dashboardPage({ workspace, plan, summary, status, notice, readiness }) {
  const pl = plan.price_labs;
  const learning = plan.learning;
  const tax = plan.tax ?? null;
  const demand = plan.demand ?? null;
  const calLive = Boolean(summary?.calendar_live);
  const plLive = Boolean(pl?.connected);
  const plAvg = pl?.week_avg ?? null;
  const openDatesShort = (summary?.pace?.open_dates ?? []).map((date) => shortDate(date)).join(", ");
  const queue = plan.approval_queue ?? [];
  const ownerQueue = queue.filter((draft) => (
    draft.domain === "pricing" || draft.domain === "guest_draft" || draft.domain === "tax" || draft.domain === "demand"
  ));
  const pricingQueue = ownerQueue.filter((d) => d.domain === "pricing");
  const taxQueue = ownerQueue.filter((d) => d.domain === "tax");
  const demandQueue = ownerQueue.filter((d) => d.domain === "demand");
  const guestQueue = ownerQueue.filter((d) => d.domain === "guest_draft");

  const kpiPaceMain = `${plan.pace.booked}/${plan.pace.nights} booked`;
  const kpiPaceSub = plan.pace.open > 0
    ? `${plan.pace.open} open: ${openDatesShort}`
    : "Fully booked this week";

  const kpiPriceMain = plLive && plAvg?.asking_cents != null
    ? formatDollarsCompact(plAvg.asking_cents)
    : (summary?.avg_open_ask_cents != null ? formatDollarsCompact(summary.avg_open_ask_cents) : "—");
  const kpiPriceSub = plLive && plAvg?.p50_cents != null
    ? `${plAvg.delta_vs_p50_label ?? "±$0"} vs ${formatDollarsCompact(plAvg.p50_cents)} P50${plAvg.rec_price_cents != null ? ` · PL rec ${formatDollarsCompact(plAvg.rec_price_cents)}` : ""}`
    : (summary?.avg_open_ask_cents != null ? "Avg open ask · sync PriceLabs for P50 gap" : "No open asking rates on file");

  const kpiOccMain = plLive && plAvg?.occupancy_pct != null
    ? `${Math.round(plAvg.occupancy_pct)}%`
    : "—";
  const occDeltaText = plAvg?.occupancy_vs_stly_pts != null
    ? `${plAvg.occupancy_vs_stly_pts >= 0 ? "+" : ""}${Math.round(plAvg.occupancy_vs_stly_pts)} pts vs ${Math.round(plAvg.stly_occupancy_pct)}% STLY`
    : null;
  const kpiOccSub = plLive
    ? [occDeltaText, pl.listings_used != null ? `${pl.listings_used} 3BR comps` : null].filter(Boolean).join(" · ") || "Live PriceLabs occ"
    : "Sync PriceLabs for 3BR market occ";

  const convCount = learning?.counts?.conversions ?? 0;
  const stalledCount = learning?.counts?.stalled_open ?? 0;
  const syncCount = learning?.counts?.hospitable_syncs ?? 0;
  const ownerActions = learning?.counts?.owner_actions ?? 0;
  const kpiLearnMain = learning?.conversion_rate_pct != null
    ? `${learning.conversion_rate_pct}% conv`
    : `${convCount + ownerActions} logged`;
  const kpiLearnSub = learning?.conversion_rate_pct != null
    ? `${convCount}/${convCount + stalledCount} booked${learning.pricing_calibration?.avg_booked_vs_p50_label ? ` · avg ${learning.pricing_calibration.avg_booked_vs_p50_label} vs P50` : ""} · ${syncCount} sync${syncCount === 1 ? "" : "s"}`
    : (syncCount > 0
        ? `${syncCount} Hospitable sync${syncCount === 1 ? "" : "s"} · waiting for open→booked delta`
        : "Sync Hospitable 2× or log a move");

  const taxRate = tax?.stack?.total_rate_label || "—";
  const demandLabel = demand?.pressure_label || "quiet";

  const DOMAIN_LABEL = {
    pricing: "Pricing",
    guest_draft: "Guest vetting",
    tax: "Lodging tax",
    demand: "Demand ops",
    marketing: "Marketing",
    curation: "Curation",
  };

  function renderQueueItems(drafts) {
    if (!drafts.length) return `<p class="muted empty-queue">Clear — nothing waiting.</p>`;
    return `<ol class="brief-moves queue-list">${drafts.map((draft) => {
      const guard = draft.handoff_payload?.guardrails;
      const guardBits = guard?.breaches?.length
        ? guard.breaches.map((row) => `<span class="tag tag-todo">${escapeHtml(row.rule)}</span>`).join(" ")
        : "";
      return `<li class="queue-item domain-${escapeHtml(draft.domain)}">
        <div class="move-head">
          <span class="tag tag-${escapeHtml(draft.severity)}">${escapeHtml(draft.severity)}</span>
          <span class="tag tag-domain">${escapeHtml(DOMAIN_LABEL[draft.domain] || draft.domain)}</span>
          <strong>${escapeHtml(shortDate(draft.target_date))}</strong>
          <span class="muted">${escapeHtml(draft.owner_bot)}</span>
          ${guardBits}
        </div>
        <p class="move-line"><strong>${escapeHtml(draft.title)}</strong></p>
        <p class="queue-action-line">${escapeHtml(draft.proposed_action)}</p>
        ${approvalQueueForm({ draft, returnTo: "/" })}
      </li>`;
    }).join("")}</ol>`;
  }

  const movesHtml = plan.items.length
    ? `<ol class="brief-moves">${plan.items.map((item) => {
        const plN = item.pricelabs;
        const benchBits = [];
        if (item.asking_cents != null) benchBits.push(`Ask <strong>${escapeHtml(formatDollarsCompact(item.asking_cents))}</strong>`);
        if (plN?.p50_cents != null) {
          benchBits.push(`P50 ${escapeHtml(formatDollarsCompact(plN.p50_cents))}${plN.delta_vs_p50_label ? ` (<span class="${deltaClass(plN.delta_vs_p50_cents)}">${escapeHtml(plN.delta_vs_p50_label)}</span>)` : ""}`);
        }
        if (plN?.median_booked_cents != null) benchBits.push(`Booked med ${escapeHtml(formatDollarsCompact(plN.median_booked_cents))}`);
        if (plN?.rec_price_cents != null) benchBits.push(`PL rec ${escapeHtml(formatDollarsCompact(plN.rec_price_cents))}`);
        if (plN?.occupancy_pct != null) benchBits.push(`${Math.round(plN.occupancy_pct)}% occ`);
        if (!plN && item.comps.length) {
          const sampleComp = item.comps.map((comp) => `${comp.name}: ${comp.availability === "sold_out" ? "sold out" : (comp.rate_label || "open")}`).slice(0, 2).join(" · ");
          benchBits.push(escapeHtml(sampleComp));
        }
        const learnedLine = item.learned_note
          ? `<p class="move-learned">${escapeHtml(item.learned_note)}</p>`
          : "";
        return `<li>
          <div class="move-head">
            <span class="rank-badge">#${item.rank}</span>
            <strong>${escapeHtml(shortDate(item.date))}</strong>
            <span class="tag tag-${escapeHtml(item.signal)}">${escapeHtml(SIGNALS[item.signal] ?? item.signal)}</span>
            <span class="move-metrics">${benchBits.join(" · ")}</span>
          </div>
          <p class="move-line"><strong>${escapeHtml(item.what)}</strong> ${escapeHtml(item.move)}</p>
          ${learnedLine}
          <div class="move-actions">
            <a class="button ghost tight" href="/week">Edit ask / authorize</a>
            ${quickFeedbackForm({ night: item.date, returnTo: "/" })}
          </div>
        </li>`;
      }).join("")}</ol>`
    : `<p class="muted">No open nights in this week. Every night is booked.</p>`;

  const taxComponents = (tax?.stack?.components ?? []).map((row) => (
    `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml((row.rate_bps / 1000).toFixed(3).replace(/\.?0+$/, ""))}%</td><td class="muted">${escapeHtml(row.collector)}</td></tr>`
  )).join("");

  const demandSignalsHtml = (demand?.signals ?? []).length
    ? `<ul class="tight-list">${demand.signals.slice(0, 6).map((signal) => (
        `<li><span class="tag tag-${escapeHtml(signal.severity)}">${escapeHtml(signal.kind)}</span> <strong>${escapeHtml(signal.title)}</strong> — ${escapeHtml(signal.detail)}${signal.live ? " · live" : " · sample"}</li>`
      )).join("")}</ul>`
    : `<p class="muted">No demand flags beyond a quiet week.</p>`;

  const plRows = plLive
    ? (pl.comps.filter((row) => row.status === "open").length ? pl.comps.filter((row) => row.status === "open") : pl.comps)
    : [];
  const priceLabsCard = plLive
    ? `<div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Night</th>
              <th>Ask</th>
              <th>PL Rec</th>
              <th>P50 / P75</th>
              <th>Med Booked</th>
              <th>Occ (STLY)</th>
              <th>Gap vs P50</th>
            </tr>
          </thead>
          <tbody>
            ${plRows.map((row) => `<tr>
              <td><strong>${escapeHtml(shortDate(row.night))}</strong></td>
              <td>${escapeHtml(centsOrDash(row.asking_cents))}</td>
              <td>${escapeHtml(centsOrDash(row.rec_price_cents))}</td>
              <td>${escapeHtml(centsOrDash(row.p50_cents))} / ${escapeHtml(centsOrDash(row.p75_cents))}</td>
              <td>${escapeHtml(centsOrDash(row.median_booked_cents))}</td>
              <td>${escapeHtml(pctOrDash(row.occupancy_pct))}${row.stly_occupancy_pct != null ? ` <span class="muted">(${Math.round(row.stly_occupancy_pct)}%)</span>` : ""}</td>
              <td class="${deltaClass(row.delta_vs_p50_cents)}"><strong>${escapeHtml(row.delta_vs_p50_label ?? "—")}</strong></td>
            </tr>`).join("")}
          </tbody>
        </table>
      </div>
      <p class="foot-note">${escapeHtml(pl.listings_used ?? "?")} nearby 3BR listings (${escapeHtml(pl.neighborhood_source || "PriceLabs")}) · Listing ${escapeHtml(pl.listing_id)} · Read-only</p>`
    : `<p class="muted">Store <code>PRICELABS_API_KEY</code> and sync for live 3BR comps.</p>
      <div class="inline-actions">
        <form method="post" action="/connectors/pricelabs/sync">
          <input type="hidden" name="return_to" value="/">
          <button type="submit">Sync PriceLabs</button>
        </form>
      </div>`;

  const signalRows = ["undercutting", "sold_out", "shared_slow_date"].map((sig) => {
    const row = learning?.by_signal?.[sig];
    const total = row?.total_outcomes ?? 0;
    const hit = total > 0 ? `${row.booked}/${total} (${row.hit_rate_pct}%)` : "0 tracked";
    const spread = row?.avg_booked_vs_p50_cents != null
      ? `${row.avg_booked_vs_p50_cents >= 0 ? "+" : "-"}${formatDollarsCompact(Math.abs(row.avg_booked_vs_p50_cents))} vs P50`
      : (row?.avg_booked_ask_cents != null ? `avg ${formatDollarsCompact(row.avg_booked_ask_cents)}` : "—");
    return `<tr>
      <td>${escapeHtml(SIGNALS[sig] ?? sig)}</td>
      <td><strong>${escapeHtml(hit)}</strong></td>
      <td>${escapeHtml(spread)}</td>
    </tr>`;
  }).join("");

  const checklist = (readiness?.checklist ?? []).map((item) => (
    `<li class="check-row"><span class="tag ${item.ready ? "tag-ready" : "tag-todo"}">${item.ready ? "Ready" : "Todo"}</span> <span><strong>${escapeHtml(item.label)}</strong> — ${escapeHtml(item.detail)}</span></li>`
  )).join("");

  const closest = workspace.competitors.filter((row) => row.included && row.closest);
  const closestPills = closest.map((row) => (
    `<span class="pill">${escapeHtml(row.name)} · ${(row.similarity * 100).toFixed(0)}%</span>`
  )).join("");

  const bridgeGaps = (status?.credential_bridge ?? [])
    .filter((row) => row.required && row.configured === false)
    .map((row) => `<li><code>${escapeHtml(row.name)}</code> — ${escapeHtml(row.unlocks)}</li>`)
    .join("");

  const bannerText = [
    calLive ? "Hospitable calendar" : null,
    plLive ? `PriceLabs ${pl.listings_used ?? ""} comps` : null,
    tax?.live ? "Avalara tax" : null,
    demand?.feeds?.weather?.connected ? "live weather" : null,
  ].filter(Boolean).length
    ? `Week of ${formatDate(plan.week_start)}. Live read-only: ${[
        calLive ? "Hospitable" : null,
        plLive ? "PriceLabs" : null,
        tax?.live ? "Avalara" : null,
        demand?.feeds?.weather?.connected ? "weather" : null,
      ].filter(Boolean).join(" + ")}. Owner Authorize required — nothing auto-reprices, remits, or posts.`
    : undefined;

  const body = `
    <section class="sheet-chrome">
      <div>
        <p class="eyebrow">One-pager brief · Operation sheet</p>
        <h1>Breckhaus · ${escapeHtml(shortDate(plan.week_start))}–${escapeHtml(shortDate(plan.week_end))}</h1>
        <p class="status-pills">
          <span class="tag ${calLive ? "tag-ready" : "tag-todo"}">Calendar ${calLive ? "live" : "sample"}</span>
          <span class="tag ${plLive ? "tag-ready" : "tag-todo"}">PriceLabs ${plLive ? "live" : "off"}</span>
          <span class="tag ${tax?.live ? "tag-ready" : "tag-neutral"}">Tax ${tax?.live ? "Avalara" : "advisory"}</span>
          <span class="tag tag-${demandLabel === "elevated" ? "todo" : demandLabel === "moderate" ? "neutral" : "ready"}">Demand ${escapeHtml(demandLabel)}</span>
          <span class="tag ${ownerQueue.length ? "tag-todo" : "tag-ready"}">${ownerQueue.length} to authorize</span>
        </p>
      </div>
      <div class="sheet-actions">
        <nav class="jump-nav" aria-label="On this sheet">
          <a href="#authorize">Authorize</a>
          <a href="#suggestions">Suggestions</a>
          <a href="#tax-demand">Tax &amp; demand</a>
          <a href="#comps-learn">Comps</a>
          <a href="#readiness">Readiness</a>
        </nav>
        <div class="inline-actions">
          <form method="post" action="/week/refresh">
            <input type="hidden" name="return_to" value="/">
            <button type="submit">Refresh live data</button>
          </form>
          <a class="button ghost" href="/week">Ask rates</a>
          <a class="button ghost" href="/vetting">Vetting</a>
        </div>
      </div>
    </section>

    <section class="kpi-grid kpi-six" aria-label="Key metrics">
      <article class="kpi-card"><p class="kpi-label">Pace</p><p class="kpi-value">${escapeHtml(kpiPaceMain)}</p><p class="kpi-sub">${escapeHtml(kpiPaceSub)}</p></article>
      <article class="kpi-card"><p class="kpi-label">Ask vs P50</p><p class="kpi-value">${escapeHtml(kpiPriceMain)}</p><p class="kpi-sub">${escapeHtml(kpiPriceSub)}</p></article>
      <article class="kpi-card"><p class="kpi-label">3BR occ</p><p class="kpi-value">${escapeHtml(kpiOccMain)}</p><p class="kpi-sub">${escapeHtml(kpiOccSub)}</p></article>
      <article class="kpi-card"><p class="kpi-label">Lodging tax</p><p class="kpi-value">${escapeHtml(taxRate)}</p><p class="kpi-sub">${escapeHtml(tax?.provider === "avalara_mylodgetax" && tax?.live ? "Avalara live" : (tax?.stack?.label || "Advisory stack"))}</p></article>
      <article class="kpi-card"><p class="kpi-label">Demand</p><p class="kpi-value">${escapeHtml(demandLabel)}</p><p class="kpi-sub">${escapeHtml(String(demand?.signals?.length ?? 0))} signals · score ${escapeHtml(String(demand?.pressure_score ?? 0))}</p></article>
      <article class="kpi-card"><p class="kpi-label">Learning</p><p class="kpi-value">${escapeHtml(kpiLearnMain)}</p><p class="kpi-sub">${escapeHtml(kpiLearnSub)}</p></article>
    </section>

    <section class="panel panel-owner" id="authorize">
      <div class="section-head">
        <div>
          <p class="zone-label">Owner authorize</p>
          <h2>Approval queue (${ownerQueue.length})</h2>
        </div>
        <a href="/api/actions">JSON →</a>
      </div>
      <p class="zone-rule">Hard rule: pricing, tax remittance, min-stay, and channel moves never auto-apply. Approve → handoff · Dismiss → no handoff. Guest drafts stay copy-paste only.</p>
      <div class="queue-buckets">
        <details class="queue-bucket" open>
          <summary>Pricing (${pricingQueue.length})</summary>
          ${renderQueueItems(pricingQueue)}
        </details>
        <details class="queue-bucket" ${demandQueue.length ? "open" : ""}>
          <summary>Demand ops (${demandQueue.length})</summary>
          ${renderQueueItems(demandQueue)}
        </details>
        <details class="queue-bucket" ${taxQueue.length ? "open" : ""}>
          <summary>Lodging tax (${taxQueue.length})</summary>
          ${renderQueueItems(taxQueue)}
        </details>
        <details class="queue-bucket" ${guestQueue.length ? "open" : ""}>
          <summary>Guest vetting (${guestQueue.length})</summary>
          ${renderQueueItems(guestQueue)}
        </details>
      </div>
    </section>

    <section class="panel panel-auto" id="suggestions">
      <div class="section-head">
        <div>
          <p class="zone-label">Automated suggestions</p>
          <h2>Top moves (${plan.items.length} open)</h2>
        </div>
        <a href="/week">Authorize ask edits →</a>
      </div>
      <p class="muted">Ranked reads only. To change an ask, use Weekly plan with Oliver/Kristine authorization — PriceLabs undercuts never silent-apply.</p>
      ${movesHtml}
    </section>

    <div class="two-col" id="tax-demand">
      <section class="panel">
        <div class="section-head">
          <div>
            <p class="zone-label">Tax engine</p>
            <h2>${escapeHtml(tax?.stack?.label || "Lodging tax")}</h2>
          </div>
          <a href="/api/tax">JSON →</a>
        </div>
        <p class="cal-line">${escapeHtml(tax?.message || "Tax snapshot unavailable.")}</p>
        <p class="muted">Regime <code>${escapeHtml(tax?.detection?.regime || "—")}</code> · Prefer <code>${escapeHtml(tax?.provider_preference || "—")}</code> · ${tax?.live ? "Live Avalara" : "Sample/public advisory"}</p>
        ${taxComponents
          ? `<div class="table-wrap"><table class="data-table compact"><thead><tr><th>Component</th><th>Rate</th><th>Collector</th></tr></thead><tbody>${taxComponents}</tbody></table></div>`
          : ""}
        <p class="foot-note">Never remits. Spot-check sources or connect Avalara MyLodgeTax.</p>
      </section>
      <section class="panel">
        <div class="section-head">
          <div>
            <p class="zone-label">Demand layer</p>
            <h2>Pressure ${escapeHtml(demandLabel)}</h2>
          </div>
          <a href="/api/demand">JSON →</a>
        </div>
        <p class="cal-line">${escapeHtml(demand?.message || "Demand snapshot unavailable.")}</p>
        ${demandSignalsHtml}
        <p class="foot-note">Feeds: events ${escapeHtml(demand?.feeds?.events?.provider || "—")} · weather ${escapeHtml(demand?.feeds?.weather?.provider || "—")} · roads ${escapeHtml(demand?.feeds?.roads?.provider || "—")} · flights ${escapeHtml(demand?.feeds?.flights?.provider || "—")}</p>
      </section>
    </div>

    <div class="two-col" id="comps-learn">
      <section class="panel">
        <div class="section-head">
          <h2>PriceLabs live comps</h2>
          <a href="/connectors">Keys →</a>
        </div>
        ${priceLabsCard}
      </section>
      <section class="panel">
        <div class="section-head">
          <h2>Self-learning brief</h2>
          <a href="/api/learning">JSON →</a>
        </div>
        <p class="cal-line"><strong>Calibration:</strong> ${escapeHtml(learning?.pricing_calibration?.summary || "No outcomes yet.")}</p>
        <table class="data-table compact">
          <thead><tr><th>Signal</th><th>Booked rate</th><th>Clearing</th></tr></thead>
          <tbody>${signalRows}</tbody>
        </table>
        ${(learning?.recent_events ?? []).length
          ? `<h3>Recent tracked outcomes</h3><ul class="tight-list">${(learning.recent_events ?? []).slice(0, 4).map((ev) => {
              const label = ev.event_type === "booking_conversion"
                ? "open → booked"
                : ev.event_type === "cancellation_reopened"
                  ? "booked → open"
                  : ev.event_type === "stalled_open"
                    ? "stalled open"
                    : (ev.action ? ev.action.replaceAll("_", " ") : "note");
              const rate = ev.asking_cents != null ? ` · ${formatDollarsCompact(ev.asking_cents)}` : "";
              const delta = ev.delta_vs_p50_label ? ` (${ev.delta_vs_p50_label} vs P50)` : "";
              return `<li><strong>${escapeHtml(shortDate(ev.night))}</strong> · ${escapeHtml(label)}${escapeHtml(rate)}${escapeHtml(delta)}</li>`;
            }).join("")}</ul>`
          : ""}
      </section>
    </div>

    <section class="panel" id="readiness">
      <div class="section-head">
        <h2>Readiness (${readiness?.ready_count ?? 0}/${readiness?.total_count ?? 0})</h2>
        <a href="/api/credentials">Credential bridge →</a>
      </div>
      ${bridgeGaps ? `<div class="gap-callout"><p><strong>Required keys still missing</strong></p><ul class="tight-list">${bridgeGaps}</ul></div>` : ""}
      <ul class="check-list">${checklist || "<li>Checklist unavailable.</li>"}</ul>
      <div class="closest-strip">
        <strong>Closest:</strong>
        <span class="pills">${closestPills || '<span class="muted">None flagged.</span>'}</span>
        <a href="/competitors">Curate →</a>
        <a href="/setup">Market setup →</a>
        <a href="/connectors">Connectors →</a>
      </div>
    </section>`;
  return layout({ title: "Dashboard · STR Operator", path: "/", notice, body, banner: bannerText });
}

function nightSourceLabel(source) {
  if (source === "hospitable-calendar") return "Hospitable calendar (read-only)";
  if (source === "sample-owner-export") return "sample calendar";
  return source || "unknown source";
}

export function weekPage({ workspace, plan, notice }) {
  const moves = new Map(plan.items.map((item) => [item.date, item]));
  const rows = workspace.nights.map((night) => {
    const item = moves.get(night.night);
    if (!item) {
      return `<article class="night booked"><h2>${escapeHtml(formatDate(night.night))}</h2><p>Booked in the ${escapeHtml(nightSourceLabel(night.source))}. No move.</p></article>`;
    }
    const comps = item.comps.length
      ? `<ul>${item.comps.map((comp) => `<li>${escapeHtml(comp.name)}: ${escapeHtml(comp.availability)}${comp.rate_label ? `, sample ${escapeHtml(comp.rate_label)}` : ""}</li>`).join("")}</ul>`
      : "<p>No closest-match snapshot on this date.</p>";
    const plN = item.pricelabs;
    const plStrip = plN
      ? `<p class="pl-strip"><strong>PriceLabs 3BR comps:</strong> P25 ${escapeHtml(centsOrDash(plN.p25_cents))} · P50 ${escapeHtml(centsOrDash(plN.p50_cents))} (${escapeHtml(plN.delta_vs_p50_label ?? "—")}) · P75 ${escapeHtml(centsOrDash(plN.p75_cents))} · Med booked ${escapeHtml(centsOrDash(plN.median_booked_cents))} · PL rec ${escapeHtml(centsOrDash(plN.rec_price_cents))} · Occ ${escapeHtml(pctOrDash(plN.occupancy_pct))}</p>`
      : "";
    const learnedBlock = item.learned_note
      ? `<p class="move-learned">${escapeHtml(item.learned_note)}</p>`
      : "";
    const draft = item.instagram;
    const asking = item.asking_label
      ? `. Asking rate ${escapeHtml(item.asking_label)}${night.source === "hospitable-calendar" ? " (kept from the prior file unless you edit it)" : " (sample or owner-entered)"}`
      : ". No asking rate on file yet";
    const askingValue = night.asking_cents == null ? "" : (night.asking_cents / 100).toFixed(2);
    return `<article class="night">
      <div class="move-grid">
        <div>
          <p class="rank">Rank ${item.rank} · ${escapeHtml(SIGNALS[item.signal] ?? item.signal)}</p>
          <h2>${escapeHtml(item.date_label)}</h2>
          <p>You: open${asking}. Source: ${escapeHtml(nightSourceLabel(night.source))}.</p>
          ${plStrip}
          <form method="post" action="/week/asking">
            <input type="hidden" name="night" value="${escapeHtml(night.night)}">
            ${plN?.rec_price_cents != null ? `<input type="hidden" name="suggested_cents" value="${escapeHtml(String(plN.rec_price_cents))}">` : ""}
            <label>Asking rate in dollars <input name="asking" inputmode="decimal" value="${escapeHtml(askingValue)}" placeholder="Blank clears the rate"></label>
            <label>Authorize decrease (required to lower ask)
              <select name="authorized_by">
                <option value="">Not lowering / not applying a PL undercut</option>
                <option value="oliver">Oliver authorizes</option>
                <option value="kristine">Kristine authorizes</option>
              </select>
            </label>
            <p class="draft-note">Hard rule: nothing auto-reprices. Decreases and PriceLabs-undercut applies need Oliver/Kristine. Rates are never pushed to PriceLabs or Hospitable.</p>
            <button type="submit">Save asking rate</button>
          </form>
          <h3>Closest matches</h3>
          ${comps}
          <h3>The move</h3>
          <p><strong>${escapeHtml(item.what)}</strong></p>
          <p>${escapeHtml(item.why)}</p>
          <p>${escapeHtml(item.move)}</p>
          ${learnedBlock}
          ${quickFeedbackForm({ night: night.night, returnTo: "/week" })}
        </div>
        <aside class="draft">
          <h3>Instagram draft</h3>
          <p class="theme">${escapeHtml(draft.theme)}</p>
          <p>Post ${escapeHtml(draft.post_at_label)}</p>
          <p>${escapeHtml(draft.post_reason)}</p>
          <pre>${escapeHtml(draft.caption)}</pre>
          <p class="draft-note">Draft. You approve and post. This tool does not publish.</p>
        </aside>
      </div>
    </article>`;
  }).join("");
  const body = `<h1>Weekly plan</h1><p class="lede">One ranked move per open night, with a draft beside it. ${escapeHtml(plan.price_labs.message)}</p>${rows}`;
  return layout({ title: "Weekly plan · STR Operator", path: "/week", notice, body });
}

function partList(parts) {
  return parts.map((part) => {
    const score = part.score == null ? "Not compared" : `${Math.round(part.score * 100)}%`;
    return `<li><span>${escapeHtml(fieldLabel(part.key))}</span> <strong>${score}</strong> ${escapeHtml(part.reason)}</li>`;
  }).join("");
}

export function competitorsPage({ workspace, curation, notice }) {
  const cards = workspace.competitors.map((row) => {
    const sample = row.signal_source !== "owner-entered";
    const flags = [
      sample ? "Sample fixture" : "Owner entered",
      row.closest ? "Closest match" : "Not a closest match",
      row.included ? "In the comparison" : "Left out",
      row.rank_override != null || row.closest_override != null ? "Owner adjusted" : "Score order",
    ].map((flag) => `<span class="pill">${flag}</span>`).join("");
    const checked = row.included ? " checked" : "";
    const closestValue = row.closest_override == null ? "" : String(row.closest_override);
    const options = ["", "1", "0"].map((value) => {
      const label = value === "" ? "Use the score" : value === "1" ? "Flag as closest" : "Do not flag";
      const selected = value === closestValue ? " selected" : "";
      return `<option value="${value}"${selected}>${label}</option>`;
    }).join("");
    return `<article class="card" id="${escapeHtml(row.id)}">
      <p class="rank">Shown as #${row.display_rank} · similarity rank #${row.score_rank} · ${(row.similarity * 100).toFixed(0)}%</p>
      <h2>${escapeHtml(row.name)}</h2>
      <p class="pills">${flags}</p>
      <dl class="facts">
        <div><dt>Town</dt><dd>${escapeHtml(row.town || "Not on file")}</dd></div>
        <div><dt>Square footage</dt><dd>${row.sqft ?? "Not on file"}</dd></div>
        <div><dt>Proximity</dt><dd>${row.distance_miles == null ? "Not on file" : `${row.distance_miles} miles`}</dd></div>
        <div><dt>Bedrooms</dt><dd>${row.bedrooms ?? "Not on file"}</dd></div>
        <div><dt>Bathrooms</dt><dd>${row.bathrooms ?? "Not on file"}</dd></div>
        <div><dt>Amenities</dt><dd>${escapeHtml(amenities(row.amenities))}</dd></div>
        <div><dt>View</dt><dd>${escapeHtml(row.view_label || "Not on file")}</dd></div>
        <div><dt>Elevation</dt><dd>${row.elevation_ft == null ? "Not on file" : `${row.elevation_ft} ft`}</dd></div>
        <div><dt>Year built</dt><dd>${row.year_built ?? "Not on file"}</dd></div>
        <div><dt>Last renovation</dt><dd>${row.year_renovated ?? "Not on file"}</dd></div>
        <div><dt>Hot tub</dt><dd>${yesNo(row.hot_tub)}</dd></div>
        <div><dt>Sauna</dt><dd>${yesNo(row.sauna)}</dd></div>
        <div><dt>Pets</dt><dd>${escapeHtml(PETS[row.pet_policy] || "Not on file")}</dd></div>
        <div><dt>Sample rating</dt><dd>${row.rating == null ? "Not on file" : `${row.rating} from ${row.review_count ?? "unknown"} reviews`}</dd></div>
      </dl>
      <p class="source">Source ${escapeHtml(row.signal_source)}, checked ${escapeHtml(row.signal_checked)}, confidence ${escapeHtml(row.confidence)}.</p>
      <details>
        <summary>Match scores</summary>
        <ul class="scores">${partList(row.parts)}</ul>
      </details>
      <form method="post" action="/competitors/${escapeHtml(row.id)}">
        <label>Rank override <input name="rank_override" inputmode="numeric" value="${row.rank_override ?? ""}" placeholder="Blank uses the score"></label>
        <label class="check"><input type="checkbox" name="included"${checked}> Include in comparisons</label>
        <label>Closest match <select name="closest_override">${options}</select></label>
        <button type="submit">Save adjustment</button>
      </form>
      <details>
        <summary>Edit listing facts</summary>
        <form method="post" action="/competitors/${escapeHtml(row.id)}/edit">
          <label>Name <input name="name" required maxlength="80" value="${escapeHtml(row.name)}"></label>
          <label>Town <input name="town" required maxlength="80" value="${escapeHtml(row.town || "")}"></label>
          <label>Square footage <input name="sqft" inputmode="numeric" value="${row.sqft ?? ""}"></label>
          <label>Miles from Breckhaus <input name="distance_miles" inputmode="decimal" value="${row.distance_miles ?? ""}"></label>
          <label>Bedrooms <input name="bedrooms" inputmode="decimal" value="${row.bedrooms ?? ""}"></label>
          <label>Bathrooms <input name="bathrooms" inputmode="decimal" value="${row.bathrooms ?? ""}"></label>
          <label>Amenities, comma separated <input name="amenities" value="${escapeHtml((row.amenities || []).map((item) => item.replaceAll("_", " ")).join(", "))}"></label>
          <label>View <input name="view_label" value="${escapeHtml(row.view_label || "")}"></label>
          <label>Elevation in feet <input name="elevation_ft" inputmode="numeric" value="${row.elevation_ft ?? ""}"></label>
          <label>Year built <input name="year_built" inputmode="numeric" value="${row.year_built ?? ""}"></label>
          <label>Last renovation <input name="year_renovated" inputmode="numeric" value="${row.year_renovated ?? ""}"></label>
          <label class="check"><input type="checkbox" name="hot_tub"${row.hot_tub ? " checked" : ""}> Hot tub</label>
          <label class="check"><input type="checkbox" name="sauna"${row.sauna ? " checked" : ""}> Sauna</label>
          <label>Pet policy <select name="pet_policy">${["no_pets", "pets_allowed", "pets_on_request"].map((value) => {
            const selected = value === row.pet_policy ? " selected" : "";
            const label = PETS[value] || value;
            return `<option value="${value}"${selected}>${label}</option>`;
          }).join("")}</select></label>
          <label>Public rating <input name="rating" inputmode="decimal" value="${row.rating ?? ""}"></label>
          <label>Review count <input name="review_count" inputmode="numeric" value="${row.review_count ?? ""}"></label>
          <p class="source">Saving marks this listing owner-entered, even if it started as a sample.</p>
          <button type="submit">Save listing facts</button>
        </form>
      </details>
      <details>
        <summary>Add or update one night signal</summary>
        <form method="post" action="/competitors/${escapeHtml(row.id)}/night">
          <label>Night <input name="night" required placeholder="2026-12-16"></label>
          <label>Availability <select name="availability"><option value="open">Open</option><option value="sold_out">Sold out</option></select></label>
          <label>Public rate in dollars <input name="rate" inputmode="decimal" placeholder="Optional"></label>
          <button type="submit">Save night signal</button>
        </form>
      </details>
      <form method="post" action="/competitors/${escapeHtml(row.id)}/remove" class="danger">
        <button type="submit">Remove from the set</button>
      </form>
    </article>`;
  }).join("");
  const status = curation?.ready
    ? `Owner-curated set ready: ${curation.included} included (5 to 10).`
    : `${curation?.total ?? workspace.competitors.length} in the set · ${curation?.owner ?? 0} owner-entered · ${curation?.samples ?? 0} samples · ${curation?.included ?? 0} included. Clear the samples, then keep 5 to 10 properties you curate.`;
  const clear = (curation?.samples ?? 0) > 0
    ? `<form method="post" action="/competitors/clear-samples" class="panel"><p>Sample fixtures are placeholders. Clear them before treating this market as live, or edit a sample to adopt it as owner-entered.</p><button type="submit">Clear sample competitors</button></form>`
    : "";
  const body = `
    <h1>Competitor set</h1>
    <p class="lede">You curate 5 to 10 Summit County properties. They are ranked on town, size, proximity, bedrooms, bathrooms, amenities, view and elevation, year built or last renovation, hot tub or sauna, and pet policy. A closest match is within 3 percentage points of the best score. Breckhaus has no year or elevation on file, so those are not scored and cannot fake a match.</p>
    <p>${escapeHtml(status)} Listing sites are not fetched. Pair your curated comps with live PriceLabs percentiles on the dashboard.</p>
    <p><a class="button" href="/api/competitors/export">Download competitor JSON</a></p>
    <details class="card">
      <summary>Import competitor JSON</summary>
      <form method="post" action="/competitors/import">
        <label>Paste export JSON
          <textarea name="payload" rows="8" required placeholder='{"competitors":[...]}'></textarea>
        </label>
        <label class="check"><input type="checkbox" name="replace"> Replace the current set before import</label>
        <button type="submit">Import competitors</button>
      </form>
    </details>
    ${clear}
    ${cards}
    <details class="card">
      <summary>Add a competitor</summary>
      <form method="post" action="/competitors">
        <label>Name <input name="name" required maxlength="80"></label>
        <label>Town <input name="town" required maxlength="80"></label>
        <label>Square footage <input name="sqft" inputmode="numeric"></label>
        <label>Miles from Breckhaus <input name="distance_miles" inputmode="decimal"></label>
        <label>Bedrooms <input name="bedrooms" inputmode="decimal"></label>
        <label>Bathrooms <input name="bathrooms" inputmode="decimal"></label>
        <label>Amenities, comma separated <input name="amenities" placeholder="hot tub, sauna"></label>
        <label>View <input name="view_label"></label>
        <label>Elevation in feet <input name="elevation_ft" inputmode="numeric"></label>
        <label>Year built <input name="year_built" inputmode="numeric"></label>
        <label>Last renovation <input name="year_renovated" inputmode="numeric"></label>
        <label class="check"><input type="checkbox" name="hot_tub"> Hot tub</label>
        <label class="check"><input type="checkbox" name="sauna"> Sauna</label>
        <label>Pet policy <select name="pet_policy"><option value="no_pets">No pets</option><option value="pets_allowed">Pets allowed</option><option value="pets_on_request">Pets on request</option></select></label>
        <label>Public rating <input name="rating" inputmode="decimal"></label>
        <label>Review count <input name="review_count" inputmode="numeric"></label>
        <label>One night (optional) <input name="night" placeholder="2026-12-16"></label>
        <label>Availability <select name="availability"><option value="">None</option><option value="open">Open</option><option value="sold_out">Sold out</option></select></label>
        <label>Public rate in dollars <input name="rate" inputmode="decimal"></label>
        <button type="submit">Add to the set</button>
      </form>
    </details>`;
  return layout({ title: "Competitors · STR Operator", path: "/competitors", notice, body });
}

export function setupPage({ workspace, review, notice }) {
  const property = workspace.property;
  const fields = workspace.fields.map((field) => {
    let value = field.value_json;
    try { value = JSON.parse(field.value_json); } catch { /* keep raw */ }
    const confirmed = field.confidence === "owner_confirmed";
    const form = confirmed
      ? `<p class="source">Owner-confirmed. You can confirm again to refresh the checked date.</p>`
      : `<p>Confirm after you spot-check the source. Tax rates and license fees stay out of these samples.</p>`;
    return `<article class="card" id="${escapeHtml(field.field_key)}">
      <h2>${escapeHtml(field.field_key.replaceAll("_", " "))}</h2>
      <p>${escapeHtml(value)}</p>
      <p class="source">Source ${escapeHtml(field.source)} · checked ${escapeHtml(field.last_checked)} · confidence ${escapeHtml(field.confidence)} · ${escapeHtml(field.provider)} ${escapeHtml(field.mode)}</p>
      ${form}
      <form method="post" action="/setup/${escapeHtml(field.field_key)}/confirm">
        <label>Optional note <input name="note" maxlength="500" placeholder="What you verified"></label>
        <button type="submit">${confirmed ? "Reconfirm spot-check" : "Mark as owner-confirmed"}</button>
      </form>
    </article>`;
  }).join("");
  const events = workspace.events.map((event) => {
    const confirmed = event.confidence === "owner_confirmed";
    return `<article class="card" id="event-${escapeHtml(event.id)}">
      <h2>${escapeHtml(event.name)}</h2>
      <p>${escapeHtml(event.starts_on)} to ${escapeHtml(event.ends_on)}. ${escapeHtml(event.detail)}</p>
      <p class="source">Source ${escapeHtml(event.source)} · checked ${escapeHtml(event.last_checked)} · confidence ${escapeHtml(event.confidence)}</p>
      <form method="post" action="/setup/events/${encodeURIComponent(event.id)}/confirm">
        <label>Optional note <input name="note" maxlength="500" placeholder="What you verified"></label>
        <button type="submit">${confirmed ? "Reconfirm event" : "Mark event as owner-confirmed"}</button>
      </form>
    </article>`;
  }).join("");
  const reviewLine = review?.ready
    ? "All setup fields and events are owner-confirmed."
    : `${review?.needs_review?.length ?? 0} field${(review?.needs_review?.length ?? 0) === 1 ? "" : "s"} and ${review?.events_needs_review?.length ?? 0} event${(review?.events_needs_review?.length ?? 0) === 1 ? "" : "s"} still marked needs_review.`;
  const bulk = review?.ready
    ? ""
    : `<form method="post" action="/setup/confirm-all" class="panel">
        <p>Confirm every remaining needs_review field and event after you have spot-checked the sources. Tax rates and license fees stay out of the samples.</p>
        <label>Optional note for all <input name="note" maxlength="500" placeholder="Checked town and county sources"></label>
        <button type="submit">Confirm all remaining setup items</button>
      </form>`;
  const profile = `<section class="panel" id="property-profile">
    <h2>Breckhaus profile gaps</h2>
    <p>Year built, last renovation, and elevation are blank in the listing copy, so competitor scoring skips them until you fill them here.</p>
    <form method="post" action="/setup/property">
      <label>Elevation in feet <input name="elevation_ft" inputmode="numeric" value="${property.elevation_ft ?? ""}" placeholder="Blank stays unscored"></label>
      <label>Year built <input name="year_built" inputmode="numeric" value="${property.year_built ?? ""}"></label>
      <label>Last renovation <input name="year_renovated" inputmode="numeric" value="${property.year_renovated ?? ""}"></label>
      <p class="source">Profile source ${escapeHtml(property.profile_source)}. Last checked ${escapeHtml(property.profile_checked)}.</p>
      <button type="submit">Save year and elevation</button>
    </form>
  </section>`;
  const body = `<h1>Market setup</h1><p class="lede">Summit County is the hardcoded market. Every field keeps its source, the date it was checked, and a confidence label. Spot-check rules, taxes, and events before treating the market as live.</p><p>${escapeHtml(reviewLine)}</p>${bulk}${profile}${fields}<section class="panel"><h2>Events</h2>${events || "<p>No events parsed.</p>"}</section>`;
  return layout({ title: "Market setup · STR Operator", path: "/setup", notice, body });
}

export function vettingPage({ guide, check, draftText = "", notice }) {
  const declineRows = guide.allowed_decline_reasons.map((item) => (
    `<li><strong>${escapeHtml(item.label)}</strong> — ${escapeHtml(item.detail)}</li>`
  )).join("");
  const neverList = guide.never_ask_on_airbnb.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const lawyerList = guide.lawyer_confirm_items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  let checkHtml = "";
  if (check) {
    const badgeClass = check.compliant ? "tag-ready" : "tag-todo";
    const badgeText = check.compliant ? "No pushback flags" : `${check.risk_level.toUpperCase()} risk (${check.flags.length} flag${check.flags.length === 1 ? "" : "s"})`;
    const flagItems = check.flags.map((flag) => (
      `<li><span class="tag ${flag.severity === "high" ? "tag-todo" : "tag-neutral"}">${escapeHtml(flag.severity.toUpperCase())}</span> <strong>${escapeHtml(flag.title)}</strong> (matched <code>${escapeHtml(flag.matched)}</code>) — ${escapeHtml(flag.detail)}</li>`
    )).join("");
    checkHtml = `<div class="cal-line">
      <p><span class="tag ${badgeClass}">${escapeHtml(badgeText)}</span> ${escapeHtml(check.message)}</p>
      ${flagItems ? `<ul class="tight-list">${flagItems}</ul>` : ""}
    </div>`;
  }
  const body = `
    <h1>Compliant guest vetting</h1>
    <p class="lede">${escapeHtml(guide.principle)} Copy-paste only — this tool never sends messages and never stores guest PII. A Heimdall-owned guest_draft also sits in the <a href="/#approval-queue">Approval queue</a> for Approve → handoff / Dismiss.</p>
    <div class="two-col">
      <section class="panel">
        <div class="section-head">
          <h2>Standard Airbnb screening message</h2>
          <span class="tag tag-ready">0 policy flags</span>
        </div>
        <p class="muted">Ask every guest these exact four booking-tied questions inside the Airbnb thread before accepting.</p>
        <pre>${escapeHtml(guide.template)}</pre>
        <p class="draft-note">Draft only. You copy and send in Airbnb. Keep the platform message thread as your record.</p>
      </section>
      <section class="panel">
        <h2>Airbnb pushback checker</h2>
        <p class="muted">Paste any custom message draft or decline note below to flag Airbnb policy, off-platform, or discrimination-report risks before you use it. Nothing is saved.</p>
        ${checkHtml}
        <form method="post" action="/vetting/check">
          <label>Draft message or decline reason
            <textarea name="text" rows="5" placeholder="Paste your draft reply or decline rationale here...">${escapeHtml(draftText)}</textarea>
          </label>
          <button type="submit">Check for Airbnb pushback</button>
        </form>
      </section>
    </div>
    <div class="two-col">
      <section class="panel">
        <h2>Allowed booking-tied decline reasons</h2>
        <ul class="tight-list">${declineRows}</ul>
        <h3>Channel rules</h3>
        <ul class="tight-list">
          <li><strong>Airbnb:</strong> ${escapeHtml(guide.channel_notes.airbnb)}</li>
          <li><strong>Vrbo:</strong> ${escapeHtml(guide.channel_notes.vrbo)}</li>
          <li><strong>Direct booking:</strong> ${escapeHtml(guide.channel_notes.direct_booking)}</li>
        </ul>
      </section>
      <section class="panel">
        <h2>Never ask on Airbnb (from Nov 20, 2026)</h2>
        <ul class="tight-list">${neverList}</ul>
        <h3>Open items for a lawyer to confirm</h3>
        <ol class="tight-list">${lawyerList}</ol>
      </section>
    </div>`;
  return layout({ title: "Guest vetting · STR Operator", path: "/vetting", notice, body });
}

export function connectorsPage({ status, notice }) {
  const slots = status.connectors.map((slot) => {
    const live = slot.vendor === "hospitable"
      ? `Live calendar pull: ${slot.live ? "yes (last sync)" : "only when you sync or refresh with a key"}.`
      : slot.vendor === "pricelabs"
        ? `Live comp pull: ${slot.live ? "yes (synced)" : "only when you sync or refresh with a key"}.`
        : "Live calls: no.";
    let sync = "";
    if (slot.vendor === "hospitable" && slot.last_sync?.ok) {
      sync = `<p class="source">Last sync wrote ${escapeHtml(slot.last_sync.written)} nights (${escapeHtml(slot.last_sync.open)} open, ${escapeHtml(slot.last_sync.booked)} booked) for ${escapeHtml(slot.last_sync.start)} to ${escapeHtml(slot.last_sync.end)}.</p>`;
    } else if (slot.vendor === "pricelabs" && slot.last_sync?.ok) {
      sync = `<p class="source">Last sync wrote ${escapeHtml(slot.last_sync.written)} nights (${escapeHtml(slot.last_sync.listings_used ?? "?")} nearby 3BR comps) for ${escapeHtml(slot.last_sync.start)} to ${escapeHtml(slot.last_sync.end)}.</p>`;
    } else if (slot.last_sync?.error) {
      sync = `<p class="source">Last sync: ${escapeHtml(slot.last_sync.error)}</p>`;
    }
    const action = slot.vendor === "hospitable"
      ? `<form method="post" action="/connectors/hospitable/sync"><button type="submit">Sync calendar</button></form>`
      : slot.vendor === "pricelabs"
        ? `<form method="post" action="/connectors/pricelabs/sync"><button type="submit">Sync PriceLabs comps</button></form>`
        : "";
    return `<article class="card"><h2>${escapeHtml(slot.vendor)}</h2><p>Status: ${escapeHtml(slot.status)}. Read-only. ${escapeHtml(live)} Key stored: ${slot.key_configured ? "yes" : "no"}.</p><p>${escapeHtml(slot.instructions)}</p>${sync}${action}</article>`;
  }).join("");
  const models = status.secrets.map((secret) => `<li>${escapeHtml(secret.name)}: ${secret.configured ? "stored" : "not stored"}</li>`).join("");
  const optional = (status.optional_secrets ?? []).map((secret) => (
    `<li><code>${escapeHtml(secret.name)}</code>: ${secret.configured ? "stored" : "not stored"}</li>`
  )).join("");
  const bridge = (status.credential_bridge ?? []).map((row) => (
    `<tr>
      <td><code>${escapeHtml(row.name)}</code></td>
      <td>${row.required ? "Required" : "Optional"}</td>
      <td>${row.kind === "mcp" ? "MCP / chat" : (row.configured ? "Stored" : "Missing")}</td>
      <td>${escapeHtml(row.unlocks)}</td>
    </tr>`
  )).join("");
  const body = `<h1>Connectors</h1>
    <p class="lede">Hospitable pulls your calendar read-only (HOSPITABLE_API_KEY) and feeds the self-learning loop. PriceLabs pulls nearby 3BR percentiles, market occupancy, and recommended rates read-only (PRICELABS_API_KEY). Avalara MyLodgeTax is the US lodging-tax front-runner. Demand feeds (weather/roads/flights/events) pre-stage Approve-only recommendations. Touchstay stays empty. Airbnb, Vrbo, and Booking.com are not fetched.</p>
    ${slots}
    <section class="panel">
      <h2>Required secrets</h2>
      <ul>${models}</ul>
      <h2>Optional secrets</h2>
      <ul>${optional || "<li>None listed.</li>"}</ul>
      <h2>Credential bridge (what each unlocks)</h2>
      <div class="table-wrap"><table class="data-table compact">
        <thead><tr><th>Name</th><th>Need</th><th>Status</th><th>Unlocks</th></tr></thead>
        <tbody>${bridge}</tbody>
      </table></div>
      <p class="foot-note">Also see <code>GET /api/credentials</code>. Never paste secrets into chat — use <code>.dev.vars</code> / Wrangler secrets / Cursor App Secrets.</p>
      <h2>Self-learning &amp; feedback</h2>
      <p>${escapeHtml(status.feedback.message)}</p>
    </section>`;
  return layout({ title: "Connectors · STR Operator", path: "/connectors", notice, body });
}

const CSS = `
:root { color-scheme: light; --ink: #1c1915; --muted: #5c564c; --paper: #f3efe4; --panel: #fffdf8; --panel-soft: #f8f4ea; --line: #ddd4c4; --pine: #1f4d3a; --pine-soft: #e6f0eb; --copper: #8c4a2f; --copper-soft: #f6e7e0; }
* { box-sizing: border-box; }
body { margin: 0; font: 15px/1.45 "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif; color: var(--ink); background: var(--paper); }
a { color: var(--pine); }
code { font: 13px ui-monospace, monospace; background: var(--panel-soft); padding: 1px 5px; border-radius: 5px; }
.skip { position: absolute; left: -999px; }
.skip:focus { left: 8px; top: 8px; background: white; padding: 8px; z-index: 2; }
.top, main { padding: 16px; }
.top-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; max-width: 1120px; }
.eyebrow { margin: 0; letter-spacing: .08em; text-transform: uppercase; font-size: 11px; color: var(--copper); font-weight: 700; }
.brand { margin: 2px 0 0; font-family: Georgia, serif; font-size: 21px; }
.nav { display: flex; flex-wrap: wrap; gap: 8px; }
.nav a { display: inline-flex; align-items: center; min-height: 40px; padding: 6px 12px; border: 1px solid var(--line); border-radius: 999px; text-decoration: none; background: var(--panel); font-size: 14px; }
.nav a[aria-current="page"] { background: var(--pine); color: white; border-color: var(--pine); }
.banner, .alert { padding: 10px 14px; border-radius: 12px; font-size: 14px; margin: 0 0 12px; }
.banner { background: #efe4cf; }
.alert { background: #f3d6cc; }
h1 { font-family: Georgia, serif; font-size: 28px; line-height: 1.15; margin: 12px 0 8px; }
h2 { font-size: 18px; margin: 0 0 8px; }
h3 { font-size: 13px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); margin: 14px 0 6px; }
.lede { font-size: 16px; color: var(--muted); margin: 0 0 12px; }
.muted { color: var(--muted); }
.good { color: var(--pine); }
.warn { color: var(--copper); }
.neutral { color: var(--ink); }
.panel, .card, .night, .draft { background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 16px; margin: 12px 0; }
.brief-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 12px; margin-bottom: 12px; }
.status-pills { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 0; }
.inline-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.inline-actions form { margin: 0; }
.queue-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 10px; }
.queue-actions .inline-form { margin: 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; width: auto; }
.queue-actions select { width: auto; min-width: 110px; }
.queue-actions button.ghost { background: var(--panel); color: var(--pine); border: 1px solid var(--line); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); border: 0; }
.tag-high { background: var(--copper-soft); border-color: #e0b9a9; color: var(--copper); }
.tag-medium { background: #efe4cf; border-color: #e0d3b0; color: #6a5428; }
.tag-low { background: var(--panel-soft); color: var(--muted); }
.sheet-chrome { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 14px; margin: 4px 0 14px; align-items: flex-end; }
.sheet-actions { display: grid; gap: 10px; justify-items: end; }
.jump-nav { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
.jump-nav a { font-size: 12px; font-weight: 650; text-decoration: none; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--panel); color: var(--pine); }
.zone-label { margin: 0 0 2px; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; font-weight: 700; color: var(--copper); }
.zone-rule { margin: 0 0 12px; font-size: 13px; color: var(--muted); padding: 8px 10px; border-left: 3px solid var(--copper); background: var(--copper-soft); border-radius: 0 10px 10px 0; }
.panel-owner { border-color: #c9b29a; box-shadow: inset 0 0 0 1px rgba(140, 74, 47, .08); }
.panel-auto { border-style: dashed; }
.queue-buckets { display: grid; gap: 8px; }
.queue-bucket { border: 1px solid var(--line); border-radius: 12px; background: var(--panel-soft); padding: 4px 10px 10px; }
.queue-bucket summary { cursor: pointer; font-weight: 700; padding: 8px 4px; list-style: none; }
.queue-bucket summary::-webkit-details-marker { display: none; }
.queue-action-line { margin: 4px 0 0; font-size: 13px; color: var(--muted); }
.empty-queue { margin: 8px 4px; }
.tag-domain { background: #e8eef5; border-color: #c5d3e3; color: #2c4a66; }
.gap-callout { margin: 0 0 12px; padding: 10px 12px; border-radius: 12px; background: var(--copper-soft); border: 1px solid #e0b9a9; }
.button.tight { min-height: 34px; padding: 4px 12px; font-size: 13px; width: auto; }
.move-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-start; margin-top: 8px; }
.kpi-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 12px 0; }
.kpi-six { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.kpi-card { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; }
.kpi-label { margin: 0; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); font-weight: 700; }
.kpi-value { margin: 4px 0 2px; font-size: 26px; font-weight: 800; letter-spacing: -.02em; line-height: 1.1; }
.kpi-sub { margin: 0; font-size: 13px; color: var(--muted); }
.section-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 10px; }
.section-head h2 { margin: 0; }
.section-head a { font-size: 13px; text-decoration: none; font-weight: 600; }
.two-col { display: grid; gap: 12px; }
.tag { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 650; border: 1px solid var(--line); background: var(--panel-soft); color: var(--ink); white-space: nowrap; }
.tag-ready, .tag-sold_out { background: var(--pine-soft); border-color: #b7d3c5; color: var(--pine); }
.tag-todo, .tag-undercutting { background: var(--copper-soft); border-color: #e0b9a9; color: var(--copper); }
.tag-shared_slow_date, .tag-neutral { background: var(--panel-soft); color: var(--muted); }
.brief-moves { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
.brief-moves > li { padding: 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel-soft); }
.move-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 6px; }
.rank-badge { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 999px; background: var(--pine); color: white; font-size: 12px; font-weight: 700; }
.move-metrics { font-size: 13px; color: var(--muted); }
.move-line { margin: 0; font-size: 14px; }
.move-learned { margin: 6px 0 0; font-size: 13px; color: var(--pine); background: var(--pine-soft); padding: 6px 10px; border-radius: 8px; }
.pl-strip { font-size: 13px; background: var(--panel-soft); border: 1px solid var(--line); padding: 8px 10px; border-radius: 10px; }
.inline-log { margin-top: 8px; font-size: 13px; }
.inline-log summary { cursor: pointer; color: var(--pine); font-weight: 600; }
.compact-form { margin-top: 8px; padding: 10px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; }
.form-row { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); }
.table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.data-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.data-table th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); padding: 6px 8px; border-bottom: 2px solid var(--line); white-space: nowrap; }
.data-table td { padding: 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.data-table tr:last-child td { border-bottom: 0; }
.data-table.compact td, .data-table.compact th { padding: 6px; }
.cal-line { margin: 0 0 10px; font-size: 14px; padding: 10px 12px; background: var(--panel-soft); border-radius: 10px; border-left: 3px solid var(--pine); }
.tight-list { margin: 4px 0 0; padding-left: 18px; font-size: 13px; display: grid; gap: 4px; }
.foot-note { margin: 10px 0 0; font-size: 12px; color: var(--muted); }
.check-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
.check-row { display: flex; align-items: baseline; gap: 8px; font-size: 14px; }
.closest-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line); font-size: 13px; }
.move-grid, .facts { display: grid; gap: 12px; }
.facts div { min-width: 0; }
dt { font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
dd { margin: 0 0 8px; }
.rank { margin: 0; color: var(--copper); font-weight: 650; }
.pills { display: flex; flex-wrap: wrap; gap: 6px; }
.pill { border: 1px solid var(--line); border-radius: 999px; padding: 3px 9px; font-size: 12px; background: var(--panel-soft); }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 14px/1.4 ui-monospace, monospace; background: #f7f3ea; padding: 12px; border-radius: 12px; }
form { display: grid; gap: 10px; margin-top: 12px; }
label { display: grid; gap: 4px; font-size: 13px; }
label.check { grid-template-columns: auto 1fr; align-items: center; min-height: 40px; }
input, select, textarea, button { font: inherit; min-height: 40px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--line); width: 100%; background: white; color: var(--ink); }
textarea { min-height: 140px; resize: vertical; }
button, .button { background: var(--pine); color: white; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; border: 0; padding: 9px 14px; border-radius: 999px; min-height: 40px; cursor: pointer; font-weight: 600; font-size: 14px; }
.button { width: auto; }
.button.ghost { background: var(--panel); color: var(--pine); border: 1px solid var(--line); }
form.danger button { background: var(--copper); margin-top: 8px; }
.draft-note, .source { color: var(--muted); font-size: 13px; }
.scores { padding-left: 18px; }
.scores li { margin: 6px 0; }
a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible { outline: 3px solid var(--copper); outline-offset: 2px; }
@media (min-width: 768px) {
  .top, main { padding: 20px 28px; }
  .kpi-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .kpi-six { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .facts { grid-template-columns: 1fr 1fr; }
}
@media (min-width: 1024px) {
  .top, main { max-width: 1180px; margin: 0 auto; }
  .kpi-six { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .kpi-six .kpi-value { font-size: 22px; }
  .two-col { grid-template-columns: 1.25fr 1fr; align-items: start; }
  .move-grid { grid-template-columns: 1.15fr .85fr; align-items: start; }
  .facts { grid-template-columns: 1fr 1fr 1fr; }
  .queue-buckets { grid-template-columns: 1fr 1fr; }
}
`;
