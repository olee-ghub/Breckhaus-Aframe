import { formatCents, formatDate } from "../engine/dates.js";
import { fieldLabel } from "../engine/similarity.js";

const NAV = [
  ["/", "Dashboard"],
  ["/week", "Weekly plan"],
  ["/competitors", "Competitors"],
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

function layout({ title, path, notice, body }) {
  const links = NAV.map(([href, label]) => {
    const current = path === href ? ' aria-current="page"' : "";
    return `<a href="${href}"${current}>${label}</a>`;
  }).join("");
  const alert = notice ? `<p class="alert" role="alert">${escapeHtml(notice)}</p>` : "";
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
    <p class="eyebrow">STR Operator</p>
    <p class="brand">Breckhaus Aframe · Summit County</p>
    <nav class="nav" aria-label="Sections">${links}</nav>
  </header>
  <main id="content">
    <p class="banner">Sample week of December 14, 2026. Figures are fixtures, not a live market read. Suggestions only. Nothing is posted, priced, or written back.</p>
    ${alert}
    ${body}
  </main>
</body>
</html>`;
}

export function dashboardPage({ workspace, plan, status, notice, curation, review, readiness }) {
  const closest = workspace.competitors.filter((row) => row.included && row.closest);
  const cards = closest.map((row) => {
    const rating = row.rating == null ? "No sample rating" : `Sample rating ${row.rating} from ${row.review_count ?? "an unknown number of"} reviews`;
    return `<li><strong>${escapeHtml(row.name)}</strong> · similarity ${(row.similarity * 100).toFixed(0)}% · ${escapeHtml(rating)}</li>`;
  }).join("");
  const connectors = status.connectors.map((slot) => {
    const live = slot.live ? ", live pull" : "";
    return `<li>${escapeHtml(slot.vendor)}: ${escapeHtml(slot.status)}${slot.key_configured ? ", key stored" : ""}${live}</li>`;
  }).join("");
  const calendarNote = plan.hospitable?.ok
    ? "Open and booked nights can come from a read-only Hospitable calendar pull."
    : "Owner reviews are not imported. Sync Hospitable when a key is stored to replace the sample calendar for this week.";
  const curationNote = curation?.ready
    ? `Competitor set is owner-curated (${curation.included} included).`
    : `Competitor set still has ${curation?.samples ?? 0} sample listing${(curation?.samples ?? 0) === 1 ? "" : "s"}; keep 5 to 10 owner-curated properties.`;
  const reviewNote = review?.ready
    ? "Rules, tax, and event fields are owner-confirmed."
    : `${(review?.needs_review?.length ?? 0) + (review?.events_needs_review?.length ?? 0)} setup item${((review?.needs_review?.length ?? 0) + (review?.events_needs_review?.length ?? 0)) === 1 ? "" : "s"} still need a spot-check.`;
  const checklist = (readiness?.checklist ?? []).map((item) => (
    `<li><strong>${item.ready ? "Ready" : "Todo"}:</strong> ${escapeHtml(item.label)} — ${escapeHtml(item.detail)}</li>`
  )).join("");
  const body = `
    <h1>This week</h1>
    <p class="lede">${escapeHtml(plan.pace.label)} Closest matches are flagged so the comparison stays on similar houses.</p>
    <section class="panel">
      <h2>Your pace</h2>
      <p>${plan.pace.booked} booked, ${plan.pace.open} open. ${escapeHtml(calendarNote)}</p>
      <p>${escapeHtml(curationNote)} ${escapeHtml(reviewNote)}</p>
      <h2>Readiness</h2>
      <p>${readiness?.ready ? "Operator checklist is complete for this pass." : "Finish the checklist before treating the market as live. PriceLabs stays empty until you ask for it."}</p>
      <ul>${checklist || "<li>Checklist unavailable.</li>"}</ul>
      <h2>Closest matches</h2>
      <ul>${cards || "<li>None flagged.</li>"}</ul>
      <p><a class="button" href="/week">Open the weekly plan</a></p>
    </section>
    <section class="panel">
      <h2>Connectors</h2>
      <ul>${connectors}</ul>
      <p>${escapeHtml(status.feedback.message)}</p>
    </section>`;
  return layout({ title: "Dashboard · STR Operator", path: "/", notice, body });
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
          <form method="post" action="/week/asking">
            <input type="hidden" name="night" value="${escapeHtml(night.night)}">
            <label>Asking rate in dollars <input name="asking" inputmode="decimal" value="${escapeHtml(askingValue)}" placeholder="Blank clears the rate"></label>
            <button type="submit">Save asking rate</button>
          </form>
          <h3>Closest matches</h3>
          ${comps}
          <h3>The move</h3>
          <p><strong>${escapeHtml(item.what)}</strong></p>
          <p>${escapeHtml(item.why)}</p>
          <p>${escapeHtml(item.move)}</p>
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
    <p>${escapeHtml(status)} PriceLabs is not connected, so these readings are the sample snapshots or what you type. Listing sites are not fetched.</p>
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

export function connectorsPage({ status, notice }) {
  const slots = status.connectors.map((slot) => {
    const live = slot.vendor === "hospitable"
      ? `Live calendar pull: ${slot.live ? "yes (last sync)" : "only when you sync or refresh with a key"}.`
      : "Live calls: no.";
    const sync = slot.last_sync?.ok
      ? `<p class="source">Last sync wrote ${escapeHtml(slot.last_sync.written)} nights (${escapeHtml(slot.last_sync.open)} open, ${escapeHtml(slot.last_sync.booked)} booked) for ${escapeHtml(slot.last_sync.start)} to ${escapeHtml(slot.last_sync.end)}.</p>`
      : (slot.last_sync?.error ? `<p class="source">Last sync: ${escapeHtml(slot.last_sync.error)}</p>` : "");
    const action = slot.vendor === "hospitable"
      ? `<form method="post" action="/connectors/hospitable/sync"><button type="submit">Sync calendar</button></form>`
      : "";
    return `<article class="card"><h2>${escapeHtml(slot.vendor)}</h2><p>Status: ${escapeHtml(slot.status)}. Read-only. ${escapeHtml(live)} Key stored: ${slot.key_configured ? "yes" : "no"}.</p><p>${escapeHtml(slot.instructions)}</p>${sync}${action}</article>`;
  }).join("");
  const models = status.secrets.map((secret) => `<li>${escapeHtml(secret.name)}: ${secret.configured ? "stored" : "not stored"}</li>`).join("");
  const body = `<h1>Connectors</h1><p class="lede">Hospitable can pull your calendar read-only when HOSPITABLE_API_KEY is stored. PriceLabs and Touchstay stay empty. Airbnb, Vrbo, and Booking.com are not fetched.</p>${slots}<section class="panel"><h2>Model providers</h2><ul>${models}</ul><p>Weekly-plan moves are deterministic without a model key. Normalization uses a local stub — a Cursor Grokbot subscription does not feed this app. Live normalize would need a separate xAI API key, which is not required. Market discovery parses bundled Summit County sample docs locally.</p><h2>Feedback</h2><p>${escapeHtml(status.feedback.message)}</p></section>`;
  return layout({ title: "Connectors · STR Operator", path: "/connectors", notice, body });
}

const CSS = `
:root { color-scheme: light; --ink: #1c1915; --paper: #f3efe4; --panel: #fffdf8; --line: #ddd4c4; --pine: #1f4d3a; --copper: #8c4a2f; }
* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.45 "Segoe UI", sans-serif; color: var(--ink); background: var(--paper); }
a { color: var(--pine); }
.skip { position: absolute; left: -999px; }
.skip:focus { left: 8px; top: 8px; background: white; padding: 8px; z-index: 2; }
.top, main { padding: 16px; }
.eyebrow { margin: 0; letter-spacing: .08em; text-transform: uppercase; font-size: 12px; color: var(--copper); }
.brand { margin: 4px 0 12px; font-family: Georgia, serif; font-size: 22px; }
.nav { display: flex; flex-wrap: wrap; gap: 8px; }
.nav a { display: inline-flex; align-items: center; min-height: 44px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 999px; text-decoration: none; background: var(--panel); }
.nav a[aria-current="page"] { background: var(--pine); color: white; }
.banner, .alert { padding: 12px; border-radius: 12px; }
.banner { background: #efe4cf; }
.alert { background: #f3d6cc; }
h1 { font-family: Georgia, serif; font-size: 32px; line-height: 1.15; margin: 20px 0 8px; }
h2 { font-size: 20px; margin: 0 0 8px; }
h3 { font-size: 16px; margin: 16px 0 4px; }
.lede { font-size: 18px; }
.panel, .card, .night, .draft { background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 16px; margin: 12px 0; }
.move-grid, .facts { display: grid; gap: 12px; }
.facts div { min-width: 0; }
dt { font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #5c564c; }
dd { margin: 0 0 8px; }
.rank { margin: 0; color: var(--copper); font-weight: 650; }
.pills { display: flex; flex-wrap: wrap; gap: 6px; }
.pill { border: 1px solid var(--line); border-radius: 999px; padding: 4px 8px; font-size: 13px; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 15px/1.4 ui-monospace, monospace; background: #f7f3ea; padding: 12px; border-radius: 12px; }
form { display: grid; gap: 10px; margin-top: 12px; }
label { display: grid; gap: 4px; font-size: 14px; }
label.check { grid-template-columns: auto 1fr; align-items: center; min-height: 44px; }
input, select, textarea, button { font: inherit; min-height: 44px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--line); width: 100%; background: white; color: var(--ink); }
textarea { min-height: 140px; resize: vertical; }
button, .button { background: var(--pine); color: white; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; border: 0; padding: 10px 14px; border-radius: 999px; min-height: 44px; }
.button { width: auto; }
form.danger button { background: var(--copper); margin-top: 8px; }
.draft-note, .source { color: #5c564c; }
.scores { padding-left: 18px; }
.scores li { margin: 6px 0; }
a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible { outline: 3px solid var(--copper); outline-offset: 2px; }
@media (min-width: 768px) {
  .top, main { padding: 24px 32px; }
  .facts { grid-template-columns: 1fr 1fr; }
}
@media (min-width: 1100px) {
  main { max-width: 1100px; }
  .move-grid { grid-template-columns: 1.15fr .85fr; align-items: start; }
  .facts { grid-template-columns: 1fr 1fr 1fr; }
}
`;
