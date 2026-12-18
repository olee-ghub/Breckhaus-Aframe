// Pure night-signal comparison helpers. Zero DB, HTTP, or Node dependencies.

export const SEVERITY = {
  undercutting: 3,
  sold_out: 2,
  shared_slow_date: 1,
  unknown: 0,
  withheld: 0,
};

export function readingFor(competitor, night) {
  return (competitor.nights ?? []).find((row) => row.night === night) ?? null;
}

export function compareNight({ night, askingCents, closest }) {
  if (!closest.length) {
    return { signal: "withheld", known: [], missing: [], openCheaper: [], sold: [], open: [] };
  }
  const rows = closest.map((competitor) => ({
    id: competitor.id,
    name: competitor.name,
    reading: readingFor(competitor, night),
  }));
  const known = rows.filter((row) => row.reading);
  const missing = rows.filter((row) => !row.reading);
  const openCheaper = known.filter((row) => {
    const rate = row.reading.rate_cents;
    return row.reading.availability === "open" && rate != null && askingCents != null && rate < askingCents;
  });
  const sold = known.filter((row) => row.reading.availability === "sold_out");
  const open = known.filter((row) => row.reading.availability === "open");
  let signal = "unknown";
  if (openCheaper.length) signal = "undercutting";
  else if (known.length && sold.length === known.length) signal = "sold_out";
  else if (open.length) signal = "shared_slow_date";
  return { signal, known, missing, openCheaper, sold, open };
}

export function snapshotContextForNight({ night, askingCents, closest, priceLabsByNight }) {
  const comparison = compareNight({ night, askingCents, closest });
  const rates = comparison.known
    .map((row) => row.reading?.rate_cents)
    .filter((value) => value != null && Number.isFinite(value));
  const closestMinCents = rates.length ? Math.min(...rates) : null;
  const pl = priceLabsByNight?.[night] ?? null;
  const compMeta = comparison.known.map((row) => ({
    id: row.id,
    name: row.name,
    availability: row.reading?.availability ?? null,
    rate_cents: row.reading?.rate_cents ?? null,
  }));
  return {
    signal: comparison.signal,
    closest_min_cents: closestMinCents,
    pricelabs_p50_cents: pl?.p50_cents ?? null,
    pricelabs_rec_cents: pl?.rec_price_cents ?? null,
    closest_comp_ids: compMeta,
  };
}
