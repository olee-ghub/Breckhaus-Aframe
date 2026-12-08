import { NORMALIZE_PROMPT, callProvider, extractJson, numbersAreAllowed } from "../models/providers.js";

export function normalizeLocal(input) {
  const records = [];
  for (const field of input.fields ?? []) {
    records.push({
      entity: "market_setup",
      id: field.field_key,
      fields: {
        value: field.value,
        source: field.source,
        last_checked: field.last_checked,
        confidence: field.confidence,
      },
    });
  }
  for (const night of input.nights ?? []) {
    records.push({
      entity: "calendar_night",
      id: `${night.property_id}:${night.night}`,
      fields: {
        night: night.night,
        status: night.status,
        asking_cents: night.asking_cents ?? null,
        source: night.source,
      },
    });
  }
  for (const event of input.events ?? []) {
    records.push({
      entity: "event",
      id: event.id,
      fields: {
        name: event.name,
        starts_on: event.starts_on,
        ends_on: event.ends_on,
        detail: event.detail,
        source: event.source,
        last_checked: event.last_checked,
        confidence: event.confidence,
      },
    });
  }
  for (const signal of input.signals ?? []) {
    records.push({
      entity: "comp_signal",
      id: `${signal.competitor_id}:${signal.night}`,
      fields: {
        availability: signal.availability,
        rate_cents: signal.rate_cents ?? null,
        rating: signal.rating ?? null,
        review_count: signal.review_count ?? null,
        source: signal.source,
        last_checked: signal.last_checked,
        confidence: signal.confidence,
      },
    });
  }
  return records;
}

export async function normalizeRecords({ input, env, fetchImpl, allowLive = false }) {
  const local = normalizeLocal(input);
  const packet = JSON.stringify(input);
  const prompt = `${NORMALIZE_PROMPT}\n\nInput:\n${packet}`;
  const call = await callProvider({ env, provider: "grokbot", prompt, fetchImpl, allowLive });
  if (call.mode !== "live") return { provider: "grokbot", mode: "stub", records: local };
  const parsed = extractJson(call.text);
  const records = Array.isArray(parsed?.records) ? parsed.records : [];
  const safe = records.filter((record) => numbersAreAllowed(JSON.stringify(record), packet));
  if (safe.length !== local.length) {
    return { provider: "grokbot", mode: "live_rejected", records: local };
  }
  return { provider: "grokbot", mode: "live", records: safe };
}
