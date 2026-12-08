import { logError, logInfo } from "../log.js";
import { providerSecret, readSecret } from "../secrets.js";

export const REASONING_PROMPT = `You are the reasoning step for the STR Operator Command Tool.
Write one move per slow date. Use only the facts in the packet.
Do not invent rates, occupancy, sources, or guest messages.
Do not tell the owner to change a price, a calendar, or a listing. Suggest only.
Do not publish, and do not draft a message to a guest.
Return JSON: {"moves":[{"date":"YYYY-MM-DD","signal":"undercutting|sold_out|shared_slow_date|withheld|unknown","move":"one sentence"}]}.
The signal must match the packet. Every number in a move must already appear in the packet.`;

export const NORMALIZE_PROMPT = `You normalize owner exports, market setup fields, and public listing snapshots into one shared shape.
Use only values present in the input. Do not invent rates, dates, or sources.
Do not fetch listing sites. Return JSON: {"records":[{"entity":"market_setup|calendar_night|comp_signal","id":"","fields":{}}]}.`;

export const DISCOVERY_PROMPT = `You are the long-context market discovery step.
Read the bundled Summit County sample documents and return setup fields.
Every field needs source, last_checked, and confidence.
Do not invent tax rates, license fees, or event times that are not written in the documents.
Return JSON: {"fields":[{"field_key":"","value":"","source":"","last_checked":"","confidence":""}],"events":[{"name":"","starts_on":"","ends_on":"","detail":"","source":"","last_checked":"","confidence":""}]}.`;

const MODELS = {
  cursor: "cursor-model",
  grokbot: "grok-4.7",
  gemini: "gemini-2.5-pro",
};

function numbersIn(value) {
  return [...String(value).matchAll(/\d+(?:\.\d+)?/g)].map((match) => match[0]);
}

export function numbersAreAllowed(text, allowedText) {
  const allowed = new Set(numbersIn(allowedText));
  return numbersIn(text).every((number) => allowed.has(number));
}

export async function callProvider({ env, provider, prompt, fetchImpl, allowLive = false }) {
  const secretName = providerSecret(provider);
  const secret = readSecret(env, secretName);
  if (!secret || !allowLive) {
    logInfo(env, "model_call", { provider, mode: "stub" });
    return { provider, mode: "stub", text: null };
  }
  const fetchFn = fetchImpl ?? fetch;
  try {
    const response = await postProvider(fetchFn, provider, secret, prompt);
    const raw = await response.text();
    logInfo(env, "model_call", { provider, mode: "live", status: response.status });
    if (!response.ok) return { provider, mode: "live_error", text: null, status: response.status };
    return { provider, mode: "live", text: modelText(provider, raw), status: response.status };
  } catch (error) {
    logError(env, "model_call_failed", error);
    return { provider, mode: "live_error", text: null };
  }
}

function modelText(provider, raw) {
  try {
    const body = JSON.parse(raw);
    if (provider === "cursor" || provider === "grokbot") {
      return body?.choices?.[0]?.message?.content || raw;
    }
    if (provider === "gemini") {
      return body?.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") || raw;
    }
  } catch {
    return raw;
  }
  return raw;
}

async function postProvider(fetchFn, provider, secret, prompt) {
  if (provider === "cursor") {
    // OpenAI-compatible chat shape; Cursor keys authenticate with Bearer.
    return fetchFn("https://api.cursor.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        model: MODELS.cursor,
        messages: [{ role: "user", content: prompt }],
      }),
    });
  }
  if (provider === "grokbot") {
    // Separate xAI chat API — not Cursor agent / Cursor Grokbot subscription access.
    return fetchFn("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        model: MODELS.grokbot,
        messages: [{ role: "user", content: prompt }],
      }),
    });
  }
  return fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODELS.gemini}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": secret,
      },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    },
  );
}

export function extractJson(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}
