export const MATCH_FIELDS = [
  ["town", "Town", 1.2],
  ["sqft", "Square footage", 1.2],
  ["proximity", "Proximity to Breckhaus", 1.2],
  ["bedrooms", "Bedrooms", 1],
  ["bathrooms", "Bathrooms", 0.8],
  ["amenities", "Amenities", 1],
  ["view_elevation", "View and elevation", 1],
  ["year", "Year built or last renovation", 0.6],
  ["hot_tub_sauna", "Hot tub or sauna", 1],
  ["pets", "Pet policy", 0.8],
];

const CLOSEST_GAP = 0.03;

function round(value) {
  return Math.round(value * 1000) / 1000;
}

function blank(value) {
  return value == null || value === "";
}

function viewTokens(value) {
  return new Set(
    String(value)
      .toLowerCase()
      .replace(/mt\.?/g, "mount")
      .split(/[^a-z0-9]+/)
      .filter((token) => token && !["of", "the", "a", "and", "view", "views"].includes(token)),
  );
}

function jaccard(left, right) {
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection += 1;
  const union = left.size + right.size - intersection;
  return union ? intersection / union : 0;
}

function yearOf(row) {
  if (!blank(row.year_renovated)) return row.year_renovated;
  if (!blank(row.year_built)) return row.year_built;
  return null;
}

export function scoreParts(subject, competitor) {
  const parts = [];

  if (blank(subject.town) || blank(competitor.town)) {
    parts.push({ key: "town", score: null, reason: "Town is blank, so it is not scored." });
  } else if (subject.town.toLowerCase() === competitor.town.toLowerCase()) {
    parts.push({ key: "town", score: 1, reason: `Both are in ${subject.town}.` });
  } else {
    parts.push({ key: "town", score: 0, reason: `${competitor.town} is not ${subject.town}.` });
  }

  if (blank(subject.sqft) || blank(competitor.sqft)) {
    parts.push({ key: "sqft", score: null, reason: "Square footage is blank, so it is not scored." });
  } else {
    const gap = Math.abs(subject.sqft - competitor.sqft) / subject.sqft;
    parts.push({
      key: "sqft",
      score: round(1 - Math.min(1, gap)),
      reason: `${competitor.sqft} sq ft against ${subject.sqft} sq ft.`,
    });
  }

  if (blank(competitor.distance_miles)) {
    parts.push({ key: "proximity", score: null, reason: "Proximity was not entered." });
  } else {
    parts.push({
      key: "proximity",
      score: round(1 - Math.min(1, competitor.distance_miles / 15)),
      reason: `${competitor.distance_miles} miles is the figure on file. It is not a fresh measurement.`,
    });
  }

  for (const key of ["bedrooms", "bathrooms"]) {
    if (blank(subject[key]) || blank(competitor[key])) {
      parts.push({ key, score: null, reason: "Count is blank, so it is not scored." });
    } else {
      const gap = Math.abs(subject[key] - competitor[key]) / Math.max(subject[key], 1);
      parts.push({
        key,
        score: round(1 - Math.min(1, gap)),
        reason: `${competitor[key]} against ${subject[key]}.`,
      });
    }
  }

  const subjectAmenities = new Set(subject.amenities ?? []);
  const competitorAmenities = new Set(competitor.amenities ?? []);
  if (!subjectAmenities.size || !competitorAmenities.size) {
    parts.push({ key: "amenities", score: null, reason: "Amenity list is blank, so it is not scored." });
  } else {
    parts.push({
      key: "amenities",
      score: round(jaccard(subjectAmenities, competitorAmenities)),
      reason: "Overlap of the amenity lists on file.",
    });
  }

  const viewParts = [];
  const viewNotes = [];
  if (!blank(subject.view_label) && !blank(competitor.view_label)) {
    viewParts.push(jaccard(viewTokens(subject.view_label), viewTokens(competitor.view_label)));
    viewNotes.push(`View “${competitor.view_label}” against “${subject.view_label}”.`);
  } else {
    viewNotes.push("View is blank on one side, so view is not scored.");
  }
  if (!blank(subject.elevation_ft) && !blank(competitor.elevation_ft)) {
    const gap = Math.abs(subject.elevation_ft - competitor.elevation_ft) / 1000;
    viewParts.push(1 - Math.min(1, gap));
    viewNotes.push(`Elevation ${competitor.elevation_ft} ft against ${subject.elevation_ft} ft.`);
  } else {
    viewNotes.push("Elevation is blank on one side, so elevation is not scored.");
  }
  parts.push({
    key: "view_elevation",
    score: viewParts.length ? round(viewParts.reduce((sum, score) => sum + score, 0) / viewParts.length) : null,
    reason: viewNotes.join(" "),
  });

  const subjectYear = yearOf(subject);
  const competitorYear = yearOf(competitor);
  if (subjectYear == null || competitorYear == null) {
    parts.push({
      key: "year",
      score: null,
      reason: "Year built or last renovation is blank on one side, so it is not scored.",
    });
  } else {
    parts.push({
      key: "year",
      score: round(1 - Math.min(1, Math.abs(subjectYear - competitorYear) / 30)),
      reason: `${competitorYear} against ${subjectYear}. Renovation is used when it is on file, otherwise year built.`,
    });
  }

  if ([subject.hot_tub, subject.sauna, competitor.hot_tub, competitor.sauna].some((value) => value == null)) {
    parts.push({ key: "hot_tub_sauna", score: null, reason: "Hot tub or sauna is blank, so it is not scored." });
  } else {
    const tub = subject.hot_tub === competitor.hot_tub ? 1 : 0;
    const sauna = subject.sauna === competitor.sauna ? 1 : 0;
    parts.push({
      key: "hot_tub_sauna",
      score: round((tub + sauna) / 2),
      reason: `Hot tub ${competitor.hot_tub ? "yes" : "no"}, sauna ${competitor.sauna ? "yes" : "no"}.`,
    });
  }

  if (blank(subject.pet_policy) || blank(competitor.pet_policy)) {
    parts.push({ key: "pets", score: null, reason: "Pet policy is blank, so it is not scored." });
  } else if (subject.pet_policy === competitor.pet_policy) {
    parts.push({ key: "pets", score: 1, reason: "Pet policy matches." });
  } else {
    parts.push({ key: "pets", score: 0, reason: "Pet policy does not match." });
  }

  return parts;
}

export function similarityOf(parts) {
  let weighted = 0;
  let weight = 0;
  for (const [key, , fieldWeight] of MATCH_FIELDS) {
    const part = parts.find((item) => item.key === key);
    if (!part || part.score == null) continue;
    weighted += part.score * fieldWeight;
    weight += fieldWeight;
  }
  return weight ? round(weighted / weight) : 0;
}

export function rankCompetitors(subject, rows) {
  const scored = rows.map((row) => {
    const parts = scoreParts(subject, row);
    return { ...row, parts, similarity: similarityOf(parts) };
  });
  scored.sort((a, b) => b.similarity - a.similarity || a.name.localeCompare(b.name));
  const best = scored[0]?.similarity ?? 0;
  for (const row of scored) {
    row.score_rank = scored.indexOf(row) + 1;
    row.auto_closest = best - row.similarity <= CLOSEST_GAP;
  }
  if (scored.length && !scored.some((row) => row.auto_closest)) scored[0].auto_closest = true;
  return scored;
}

export function presentCompetitors(subject, rows) {
  const scored = rankCompetitors(subject, rows);
  const presented = scored.map((row) => ({
    ...row,
    included: row.included !== 0 && row.included !== false,
    closest: row.closest_override == null ? Boolean(row.auto_closest) : Number(row.closest_override) === 1,
  }));
  presented.sort((a, b) => {
    const aSet = a.rank_override != null;
    const bSet = b.rank_override != null;
    if (aSet && bSet && a.rank_override !== b.rank_override) return a.rank_override - b.rank_override;
    if (aSet !== bSet) return aSet ? -1 : 1;
    return a.score_rank - b.score_rank;
  });
  presented.forEach((row, index) => {
    row.display_rank = index + 1;
  });
  return presented;
}

export function fieldLabel(key) {
  return MATCH_FIELDS.find((field) => field[0] === key)?.[1] ?? key;
}
