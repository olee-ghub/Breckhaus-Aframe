// Sidebar conversation beside the weekly play.
// Gemini is the provider. GEMINI_API_KEY is read from the worker environment
// and is never written here. Until that secret is set, the reply stays inside
// the numbers already on the page.

export const GEMINI_KEY_ENV = 'GEMINI_API_KEY';
export const GEMINI_MODEL_ENV = 'GEMINI_MODEL';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

const NUMBER = /\d+(?:\.\d+)?/g;

function numbersIn(value) {
  return [...String(value ?? '').matchAll(NUMBER)].map((m) => m[0]);
}

export function numbersAreAllowed(text, allowedText) {
  const allowed = new Set(numbersIn(allowedText));
  return numbersIn(text).every((n) => allowed.has(n));
}

export function chatPacket(bundle) {
  const agent = (bundle && bundle.agent) || {};
  const chosen = (agent.moves || []).find((m) => m.chosen) || null;
  return {
    play: chosen ? chosen.name : 'Hold Firm',
    spec_pct: chosen ? chosen.spec_pct : 0,
    night: chosen ? chosen.line : '',
    idea: agent.carry ? agent.carry.idea : '',
    from: agent.carry ? agent.carry.from : '',
    how: agent.carry ? agent.carry.how : '',
    weighed: agent.weighed || [],
    check: agent.check || '',
    decision: bundle && bundle.decision ? String(bundle.decision) : '',
    connected: agent.connected || [],
    needs: agent.needs || [],
    brief: bundle && bundle.brief ? {
      headline: bundle.brief.headline || '',
      horizons: (bundle.brief.horizons || []).map((h) => ({
        label: h.label,
        call: h.call,
        action: h.action,
        evidence: h.evidence || [],
      })),
    } : null,
  };
}

function systemText(packet) {
  return [
    'You are the Breckhaus revenue partner sitting with the owner.',
    'Use only the facts in the packet. Do not invent rates, occupancy, dates, or competitor prices.',
    'Do not say a rate was changed. Help think toward more bookings on Airbnb, Vrbo, or direct.',
    'Two short paragraphs.',
    `Packet: ${JSON.stringify(packet)}`,
  ].join(' ');
}

function askedHorizon(question, horizons) {
  const q = String(question || '').toLowerCase();
  const rows = horizons || [];
  const pick = (label) => rows.find((h) => h.label === label) || null;
  if (/comp|cabin|nearby|county|market/.test(q)) return pick('Versus nearby cabins');
  if (/year|annual|ytd/.test(q)) return pick('This year');
  if (/season|christmas|holiday|snow|event/.test(q)) return pick('This season');
  if (/60|month|midweek|pace/.test(q)) return pick('Next 60 days');
  return pick('This week') || rows[0] || null;
}

export function groundedReply(question, packet) {
  const q = String(question || '').toLowerCase();
  const parts = [];
  if (packet.brief && packet.brief.headline) parts.push(packet.brief.headline);
  const horizon = askedHorizon(question, packet.brief && packet.brief.horizons);
  if (horizon) parts.push(`${horizon.label}: ${horizon.call} ${horizon.action}`);
  parts.push(`${packet.play} is the play already on the page. ${packet.how || ''}`.trim());
  if (packet.night) parts.push(packet.night);
  if (/direct|airbnb|vrbo|channel/.test(q)) {
    parts.push('A booking counts whether it comes direct, from Airbnb, or from Vrbo. A direct offer can fill a night without publishing a lower rate on the other two.');
  } else if (/hold|leave|reject|wait/.test(q)) {
    parts.push('Hold Firm is the shadow. Reject this play if it is the wrong one and the next play surfaces. The night plan does not move until you decide.');
  } else if (/cut|lower|discount|drop|edit/.test(q)) {
    parts.push('A lower rate belongs only on the nights the night plan already names, and it stays above the floor. Put the rate you would actually post in Edit.');
  } else if (packet.decision) {
    parts.push(`The page recommendation is: ${packet.decision}`);
  }
  if (packet.check) parts.push(packet.check);
  if (packet.needs && packet.needs.length) parts.push(packet.needs.map((n) => n.text).join(' '));
  parts.push('Nothing in this conversation changes a Hospitable or PriceLabs rate.');
  return parts.filter(Boolean).join(' ');
}

export async function callGemini({ apiKey, model, packet, question, history, fetchImpl }) {
  const fetchFn = fetchImpl || fetch;
  const contents = [];
  for (const turn of history || []) {
    if (!turn || !turn.content) continue;
    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(turn.content) }],
    });
  }
  contents.push({ role: 'user', parts: [{ text: String(question || '') }] });
  const response = await fetchFn(`${GEMINI_URL}/${encodeURIComponent(model || DEFAULT_GEMINI_MODEL)}:generateContent`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemText(packet) }] },
      contents,
    }),
  });
  if (!response.ok) return null;
  const data = await response.json();
  const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content
    ? data.candidates[0].content.parts || []
    : [];
  const text = parts.map((part) => part.text || '').join('').trim();
  return text || null;
}

export async function answerQuestion({ packet, question, history, gemini }) {
  const allowed = JSON.stringify({ packet, question, history });
  if (typeof gemini === 'function') {
    try {
      const text = await gemini({ packet, question, history });
      if (text && numbersAreAllowed(text, allowed)) {
        return { reply: String(text).trim(), mode: 'gemini', provider: 'gemini', ready: true };
      }
    } catch {
      /* the page packet still answers */
    }
    return {
      reply: groundedReply(question, packet),
      mode: 'grounded',
      provider: 'gemini',
      ready: true,
    };
  }
  return {
    reply: `${groundedReply(question, packet)} Gemini answers once GEMINI_API_KEY is set on the worker.`,
    mode: 'grounded',
    provider: 'gemini',
    ready: false,
  };
}
