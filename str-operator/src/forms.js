import { dollarsToCents } from "./engine/dates.js";

const PETS = new Set(["no_pets", "pets_allowed", "pets_on_request"]);

function optionalNumber(value, label, { integer = false } = {}) {
  const text = String(value ?? "").trim();
  if (!text) return { value: null };
  const pattern = integer ? /^\d+$/ : /^\d+(\.\d+)?$/;
  if (!pattern.test(text)) return { error: `${label} needs a ${integer ? "whole " : ""}number, or it can be blank.` };
  return { value: Number(text) };
}

export function parseOverride(form) {
  const rankText = String(form.get("rank_override") ?? "").trim();
  let rank_override = null;
  if (rankText) {
    if (!/^\d+$/.test(rankText)) return { error: "Rank override must be a whole number from 1 to 10, or blank." };
    rank_override = Number(rankText);
    if (rank_override < 1 || rank_override > 10) {
      return { error: "Rank override must be a whole number from 1 to 10, or blank." };
    }
  }
  const included = form.get("included") === "on" || form.get("included") === "1" ? 1 : 0;
  const closestRaw = String(form.get("closest_override") ?? "");
  let closest_override = null;
  if (closestRaw === "1" || closestRaw === "0") closest_override = Number(closestRaw);
  else if (closestRaw) return { error: "Closest match override is invalid." };
  return { included, rank_override, closest_override };
}

export function parseSetupConfirm(form) {
  const note = String(form.get("note") ?? "").trim();
  if (note.length > 500) return { error: "Spot-check notes stay under 500 characters." };
  return { note: note || null };
}

export function parseCompetitorImport(form) {
  const raw = String(form.get("payload") ?? "").trim();
  if (!raw) return { error: "Paste the competitor JSON export into the payload field." };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "Competitor import must be valid JSON." };
  }
  const rows = Array.isArray(parsed) ? parsed : parsed?.competitors;
  if (!Array.isArray(rows) || rows.length === 0) {
    return { error: "Import JSON needs a non-empty competitors array." };
  }
  if (rows.length > 10) {
    return { error: "Import is limited to 10 competitors." };
  }
  const replace = form.get("replace") === "on" || form.get("replace") === "1" || parsed?.replace === true;
  const competitors = [];
  for (const [index, row] of rows.entries()) {
    const name = String(row?.name ?? "").trim();
    const town = String(row?.town ?? "").trim();
    if (!name || !town) {
      return { error: `Competitor ${index + 1} needs a name and town.` };
    }
    const pet_policy = String(row?.pet_policy ?? "no_pets");
    if (!PETS.has(pet_policy)) {
      return { error: `Competitor ${index + 1} has an invalid pet policy.` };
    }
    const amenities = Array.isArray(row?.amenities)
      ? row.amenities.map((item) => String(item).trim().toLowerCase().replace(/\s+/g, "_")).filter(Boolean)
      : [];
    const nights = [];
    for (const night of row?.nights ?? []) {
      const nightText = String(night?.night ?? "").trim();
      const availability = String(night?.availability ?? "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nightText)) {
        return { error: `Competitor ${index + 1} has an invalid night date.` };
      }
      if (availability !== "open" && availability !== "sold_out") {
        return { error: `Competitor ${index + 1} night ${nightText} needs open or sold_out.` };
      }
      const rateCents = night?.rate_cents == null ? null : Number(night.rate_cents);
      if (rateCents != null && (!Number.isInteger(rateCents) || rateCents < 0)) {
        return { error: `Competitor ${index + 1} night ${nightText} has an invalid rate_cents.` };
      }
      nights.push({ night: nightText, availability, rate_cents: rateCents });
    }
    const id = String(row?.id ?? "").trim() || `owner-import-${index + 1}`;
    if (!/^[a-z0-9-]+$/i.test(id)) {
      return { error: `Competitor ${index + 1} id may only use letters, numbers, and dashes.` };
    }
    competitors.push({
      id,
      name,
      town,
      sqft: row.sqft == null || row.sqft === "" ? null : Number(row.sqft),
      distance_miles: row.distance_miles == null || row.distance_miles === "" ? null : Number(row.distance_miles),
      bedrooms: row.bedrooms == null || row.bedrooms === "" ? null : Number(row.bedrooms),
      bathrooms: row.bathrooms == null || row.bathrooms === "" ? null : Number(row.bathrooms),
      amenities,
      view_label: String(row.view_label ?? "").trim() || null,
      elevation_ft: row.elevation_ft == null || row.elevation_ft === "" ? null : Number(row.elevation_ft),
      year_built: row.year_built == null || row.year_built === "" ? null : Number(row.year_built),
      year_renovated: row.year_renovated == null || row.year_renovated === "" ? null : Number(row.year_renovated),
      hot_tub: Boolean(row.hot_tub),
      sauna: Boolean(row.sauna),
      pet_policy,
      rating: row.rating == null || row.rating === "" ? null : Number(row.rating),
      review_count: row.review_count == null || row.review_count === "" ? null : Number(row.review_count),
      included: row.included === 0 || row.included === false ? 0 : 1,
      rank_override: row.rank_override == null || row.rank_override === "" ? null : Number(row.rank_override),
      closest_override: row.closest_override == null || row.closest_override === "" ? null : Number(row.closest_override),
      nights,
      notes: String(row.notes ?? "Imported from owner JSON backup.").trim() || "Imported from owner JSON backup.",
    });
    const numericFields = [
      ["sqft", competitors.at(-1).sqft],
      ["distance_miles", competitors.at(-1).distance_miles],
      ["bedrooms", competitors.at(-1).bedrooms],
      ["bathrooms", competitors.at(-1).bathrooms],
      ["elevation_ft", competitors.at(-1).elevation_ft],
      ["year_built", competitors.at(-1).year_built],
      ["year_renovated", competitors.at(-1).year_renovated],
      ["rating", competitors.at(-1).rating],
      ["review_count", competitors.at(-1).review_count],
    ];
    for (const [label, value] of numericFields) {
      if (value != null && Number.isNaN(value)) {
        return { error: `Competitor ${index + 1} has an invalid ${label}.` };
      }
    }
  }
  const ids = new Set(competitors.map((row) => row.id));
  if (ids.size !== competitors.length) {
    return { error: "Import competitor ids must be unique." };
  }
  return { replace, competitors };
}

export function parseCompetitorNight(form) {
  const nightText = String(form.get("night") ?? "").trim();
  const availability = String(form.get("availability") ?? "").trim();
  const rate = dollarsToCents(form.get("rate"));
  if (rate.error) return { error: rate.error };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nightText)) return { error: "Night must be YYYY-MM-DD." };
  if (availability !== "open" && availability !== "sold_out") {
    return { error: "Availability must be open or sold out." };
  }
  return {
    night: { night: nightText, availability, rate_cents: rate.cents },
  };
}

export function parseNightAsking(form) {
  const night = String(form.get("night") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(night)) {
    return { error: "Night must be YYYY-MM-DD." };
  }
  const blank = String(form.get("asking") ?? "").trim() === "";
  if (blank) return { night, asking_cents: null };
  const rate = dollarsToCents(form.get("asking"));
  if (rate.error) return { error: rate.error };
  return { night, asking_cents: rate.cents };
}

export function parsePropertyProfile(form) {
  const elevation = optionalNumber(form.get("elevation_ft"), "Elevation", { integer: true });
  const yearBuilt = optionalNumber(form.get("year_built"), "Year built", { integer: true });
  const yearRenovated = optionalNumber(form.get("year_renovated"), "Year renovated", { integer: true });
  const invalid = [elevation, yearBuilt, yearRenovated].find((item) => item.error);
  if (invalid) return { error: invalid.error };
  if (yearBuilt.value != null && (yearBuilt.value < 1800 || yearBuilt.value > 2100)) {
    return { error: "Year built needs a realistic four-digit year, or leave it blank." };
  }
  if (yearRenovated.value != null && (yearRenovated.value < 1800 || yearRenovated.value > 2100)) {
    return { error: "Last renovation needs a realistic four-digit year, or leave it blank." };
  }
  if (
    yearBuilt.value != null
    && yearRenovated.value != null
    && yearRenovated.value < yearBuilt.value
  ) {
    return { error: "Last renovation cannot be earlier than the year built." };
  }
  if (elevation.value != null && (elevation.value < 0 || elevation.value > 20000)) {
    return { error: "Elevation needs feet above sea level, or leave it blank." };
  }
  return {
    elevation_ft: elevation.value,
    year_built: yearBuilt.value,
    year_renovated: yearRenovated.value,
  };
}

export function parseCompetitor(form, { id, checked }) {
  const name = String(form.get("name") ?? "").trim();
  const town = String(form.get("town") ?? "").trim();
  if (!name || !town) return { error: "Name and town are required." };
  const sqft = optionalNumber(form.get("sqft"), "Square footage", { integer: true });
  const distance = optionalNumber(form.get("distance_miles"), "Proximity");
  const bedrooms = optionalNumber(form.get("bedrooms"), "Bedrooms");
  const bathrooms = optionalNumber(form.get("bathrooms"), "Bathrooms");
  const elevation = optionalNumber(form.get("elevation_ft"), "Elevation", { integer: true });
  const yearBuilt = optionalNumber(form.get("year_built"), "Year built", { integer: true });
  const yearRenovated = optionalNumber(form.get("year_renovated"), "Year renovated", { integer: true });
  const rating = optionalNumber(form.get("rating"), "Rating");
  const reviews = optionalNumber(form.get("review_count"), "Review count", { integer: true });
  const invalid = [sqft, distance, bedrooms, bathrooms, elevation, yearBuilt, yearRenovated, rating, reviews].find((item) => item.error);
  if (invalid) return { error: invalid.error };
  const pet_policy = String(form.get("pet_policy") ?? "");
  if (!PETS.has(pet_policy)) return { error: "Choose a pet policy." };
  const amenities = String(form.get("amenities") ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase().replace(/\s+/g, "_"))
    .filter(Boolean);
  const hot_tub = form.get("hot_tub") === "on" || form.get("hot_tub") === "1";
  const sauna = form.get("sauna") === "on" || form.get("sauna") === "1";
  const nightText = String(form.get("night") ?? "").trim();
  const availability = String(form.get("availability") ?? "").trim();
  const rate = dollarsToCents(form.get("rate"));
  if (rate.error) return { error: rate.error };
  let night = null;
  if (nightText || availability || rate.cents != null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nightText)) return { error: "Night must be YYYY-MM-DD." };
    if (availability !== "open" && availability !== "sold_out") {
      return { error: "Availability must be open or sold out." };
    }
    night = { night: nightText, availability, rate_cents: rate.cents };
  }
  return {
    competitor: {
      id,
      name,
      town,
      sqft: sqft.value,
      distance_miles: distance.value,
      bedrooms: bedrooms.value,
      bathrooms: bathrooms.value,
      amenities,
      view_label: String(form.get("view_label") ?? "").trim() || null,
      elevation_ft: elevation.value,
      year_built: yearBuilt.value,
      year_renovated: yearRenovated.value,
      hot_tub,
      sauna,
      pet_policy,
      rating: rating.value,
      review_count: reviews.value,
      signal_source: "owner-entered",
      signal_checked: checked,
      confidence: "owner",
      notes: "Entered by the owner from public facts they can see. Not fetched.",
    },
    night,
  };
}
