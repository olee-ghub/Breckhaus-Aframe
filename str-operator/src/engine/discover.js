import { DISCOVERY_PROMPT, callProvider, extractJson, numbersAreAllowed } from "../models/providers.js";

const BLOCK_SOURCE = String.raw`:::(field|event)\n([\s\S]*?):::`;

function parseBlock(body) {
  const lines = body.split("\n");
  const meta = {};
  const valueLines = [];
  let inValue = false;
  for (const line of lines) {
    if (!inValue && /^[a-z_]+:\s*/.test(line)) {
      const index = line.indexOf(":");
      meta[line.slice(0, index).trim()] = line.slice(index + 1).trim();
    } else {
      inValue = true;
      valueLines.push(line);
    }
  }
  const value = valueLines.join("\n").trim();
  if (value) meta.value = value;
  return meta;
}

export function parseDocument(text) {
  const fields = [];
  const events = [];
  for (const match of text.matchAll(new RegExp(BLOCK_SOURCE, "g"))) {
    const kind = match[1];
    const meta = parseBlock(match[2]);
    if (kind === "field") {
      if (!meta.key || !meta.source || !meta.last_checked || !meta.confidence) continue;
      fields.push({
        field_key: meta.key,
        value: meta.value ?? "",
        source: meta.source,
        last_checked: meta.last_checked,
        confidence: meta.confidence,
      });
    } else if (meta.name && meta.starts_on && meta.ends_on && meta.source && meta.last_checked && meta.confidence) {
      events.push({
        name: meta.name,
        starts_on: meta.starts_on,
        ends_on: meta.ends_on,
        detail: meta.detail || meta.value || "",
        source: meta.source,
        last_checked: meta.last_checked,
        confidence: meta.confidence,
      });
    }
  }
  return { fields, events };
}

export async function discoverMarket({ documents, env, fetchImpl, allowLive = false }) {
  const localFields = [];
  const localEvents = [];
  const corpus = [];
  for (const document of documents) {
    const parsed = parseDocument(document.text);
    localFields.push(...parsed.fields);
    localEvents.push(...parsed.events);
    corpus.push(document.text);
  }
  const sourceText = corpus.join("\n");
  const prompt = `${DISCOVERY_PROMPT}\n\nDocuments:\n${sourceText}`;
  const call = await callProvider({ env, provider: "gemini", prompt, fetchImpl, allowLive });
  if (call.mode !== "live") {
    return { provider: "gemini", mode: "stub", fields: localFields, events: localEvents };
  }
  const parsed = extractJson(call.text);
  const modelFields = Array.isArray(parsed?.fields) ? parsed.fields : [];
  const safe = modelFields.filter((field) => {
    if (!field?.field_key || !field.source || !field.last_checked || !field.confidence) return false;
    return numbersAreAllowed(JSON.stringify(field), sourceText);
  });
  if (!safe.length) {
    return { provider: "gemini", mode: "live_rejected", fields: localFields, events: localEvents };
  }
  return { provider: "gemini", mode: "live", fields: safe, events: localEvents };
}
