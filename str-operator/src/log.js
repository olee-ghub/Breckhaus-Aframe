import { redact, SECRET_NAMES } from "./secrets.js";

const SENSITIVE_KEY = /key|token|secret|authorization|password/i;

export function logInfo(env, message, fields = {}) {
  const safe = {};
  for (const [key, value] of Object.entries(fields)) {
    if (SECRET_NAMES.includes(key) || SENSITIVE_KEY.test(key)) continue;
    safe[key] = typeof value === "string" ? redact(env, value) : value;
  }
  console.log(JSON.stringify({ message, ...safe }));
}

export function logError(env, message, error) {
  const detail = error instanceof Error ? error.message : String(error ?? "");
  console.error(JSON.stringify({ message, error: redact(env, detail) }));
}
