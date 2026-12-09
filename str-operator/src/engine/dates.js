export const SAMPLE_WEEK_START = "2026-12-14";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function addDays(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export function weekday(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function weekDates(start = SAMPLE_WEEK_START, days = 7) {
  const count = Math.max(1, Math.min(90, Number.isInteger(days) ? days : 7));
  return Array.from({ length: count }, (_, index) => addDays(start, index));
}

export function rollingDates({ start = null, days = 7, fallbackStart = SAMPLE_WEEK_START } = {}) {
  const validStart = typeof start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(start)
    ? start
    : fallbackStart;
  const parsedDays = Number(days);
  const count = Number.isInteger(parsedDays) && parsedDays >= 1 && parsedDays <= 90 ? parsedDays : 7;
  return Array.from({ length: count }, (_, index) => addDays(validStart, index));
}

export function formatDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${DAYS[weekday(iso)]}, ${MONTHS[month - 1]} ${day}, ${year}`;
}

export function formatWhen(stamp) {
  const date = stamp.slice(0, 10);
  const [hour, minute] = stamp.slice(11, 16).split(":").map(Number);
  const suffix = hour >= 12 ? "p.m." : "a.m.";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${formatDate(date)}, ${hour12}:${String(minute).padStart(2, "0")} ${suffix} MT`;
}

export function formatCents(cents) {
  if (cents == null) return null;
  const dollars = Math.trunc(cents / 100);
  const remainder = Math.abs(cents % 100);
  return `$${dollars}.${String(remainder).padStart(2, "0")}`;
}

export function formatDollarsCompact(cents) {
  if (cents == null) return null;
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.trunc(abs / 100);
  const remainder = abs % 100;
  return remainder === 0 ? `${sign}$${dollars}` : `${sign}$${dollars}.${String(remainder).padStart(2, "0")}`;
}

export function dollarsToCents(input) {
  if (input == null || String(input).trim() === "") return { cents: null };
  const text = String(input).trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return { error: "Enter a dollar amount like 360 or 360.50, or leave the rate blank." };
  }
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return { cents };
}
