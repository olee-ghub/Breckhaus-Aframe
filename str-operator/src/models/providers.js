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

// xAI Grok is the only model this app may call. Cursor, Grokbot, OpenAI,
// Anthropic, and Gemini stay off the network even if those keys are present.
export const GROK_PROVIDER = "grok";
const GROK_MODEL = "grok-4.7";
const GROK_URL = "https://api.x.ai/v1/chat/completions";

function numbersIn(value) {
  return [...String(value).matchAll(/\d+(?:\.\d+)?/g)].map((match) => match[0]);
}

export function numbersAreAllowed(text, allowedText) {
  const allowed = new Set(numbersIn(allowedText));
  return numbersIn(text).every((number) => allowed.has(number));
}

export async function callProvider({ env, provider, prompt, fetchImpl, allowLive = false }) {
  if (provider !== GROK_PROVIDER) {
    logInfo(env, "model_call", { provider: GROK_PROVIDER, requested: provider, mode: "stub", reason: "grok_only" });
    return { provider: GROK_PROVIDER, mode: "stub", text: null, refused: provider };
  }
  const secretName = providerSecret(GROK_PROVIDER);
  const secret = readSecret(env, secretName);
  if (!secret || !allowLive) {
    logInfo(env, "model_call", { provider: GROK_PROVIDER, mode: "stub" });
    return { provider: GROK_PROVIDER, mode: "stub", text: null };
  }
  const fetchFn = fetchImpl ?? fetch;
  try {
    const response = await fetchFn(GROK_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        model: GROK_MODEL,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    const raw = await response.text();
    logInfo(env, "model_call", { provider: GROK_PROVIDER, mode: "live", status: response.status });
    if (!response.ok) return { provider: GROK_PROVIDER, mode: "live_error", text: null, status: response.status };
    return { provider: GROK_PROVIDER, mode: "live", text: grokText(raw), status: response.status };
  } catch (error) {
    logError(env, "model_call_failed", error);
    return { provider: GROK_PROVIDER, mode: "live_error", text: null };
  }
}

function grokText(raw) {
  try {
    const body = JSON.parse(raw);
    return body?.choices?.[0]?.message?.content || raw;
  } catch {
    return raw;
  }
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
