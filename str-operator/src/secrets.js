export const SECRET_NAMES = [
  "HOSPITABLE_API_KEY",
  "PRICELABS_API_KEY",
];

// Optional env names (not on the secure form). Jobs stub without them.
const PROVIDER_SECRET = {
  cursor: "STR_CURSOR_API_KEY",
  grokbot: "GROKBOT_API_KEY",
  gemini: "GEMINI_API_KEY",
};

const OPTIONAL_CONNECTOR_SECRETS = ["TOUCHSTAY_API_KEY"];

export function readSecret(env, name) {
  const value = env?.[name];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

export function secretPresent(env, name) {
  return readSecret(env, name) != null;
}

export function providerSecret(provider) {
  return PROVIDER_SECRET[provider] ?? null;
}

export function secretStatus(env) {
  return SECRET_NAMES.map((name) => ({
    name,
    configured: secretPresent(env, name),
  }));
}

export function redact(env, value) {
  let out = String(value ?? "");
  const names = new Set([
    ...SECRET_NAMES,
    ...OPTIONAL_CONNECTOR_SECRETS,
    ...Object.values(PROVIDER_SECRET),
  ]);
  for (const name of names) {
    const secret = readSecret(env, name);
    if (secret) out = out.split(secret).join("[redacted]");
  }
  return out.replace(/\b(sk-[A-Za-z0-9_-]{8,})\b/g, "[redacted]");
}
