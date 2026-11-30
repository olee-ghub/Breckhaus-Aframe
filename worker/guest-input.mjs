// Guest and contact field checks for the booking quote and the contact form.
// Valid values are kept as entered. Unexpected characters are rejected.

export const HOUSE_SLEEPS = 8;

// One vacation-rental site: a guest comparing a few date ranges, not an API client.
// Workers Rate Limiting periods can only be 10 or 60 seconds.
export const QUOTE_LIMIT = 15;
export const QUOTE_PERIOD_SECONDS = 60;

const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M} .,'’ʻ\u2013\u2014-]{0,99}$/u;
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MESSAGE_RE = /^(?![\s\S]*[<>])[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Z}\n\t\u200D\uFE0E\uFE0F]{1,5000}$/u;

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

export function parseStayDate(value) {
  if (typeof value !== "string" || !DATE_RE.test(value)) return null;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return value;
}

export function parseGuestCount(raw, min, max, fallback) {
  if (raw == null || raw === "") return { ok: true, value: fallback };
  if (typeof raw !== "string" || !/^\d{1,2}$/.test(raw)) return { ok: false };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) return { ok: false };
  return { ok: true, value: n };
}

function cleanText(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

export function sanitizeContact(input) {
  if (!input || typeof input !== "object") return { ok: false, error: "bad_request" };
  const name = cleanText(input.name);
  const email = cleanText(input.email);
  const message = cleanText(input.message);
  const honeypot = cleanText(input.website || input.company || input._hp);
  if (honeypot) return { ok: false, error: "bad_request" };
  if (name !== input.name && typeof input.name === "string" && /[\n\t]/.test(input.name)) {
    return { ok: false, error: "invalid_name" };
  }
  if (!NAME_RE.test(name)) return { ok: false, error: "invalid_name" };
  if (email.length > 254 || !EMAIL_RE.test(email)) return { ok: false, error: "invalid_email" };
  if (!MESSAGE_RE.test(message)) return { ok: false, error: "invalid_message" };
  return {
    ok: true,
    name,
    email,
    message,
    escaped: {
      name: escapeHtml(name),
      email: escapeHtml(email),
      message: escapeHtml(message)
    }
  };
}
