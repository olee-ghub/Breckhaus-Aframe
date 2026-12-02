export const SECRET_NAMES = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "HOSPITABLE_API_KEY",
  "PRICELABS_API_KEY",
  "TOUCHSTAY_API_KEY",
];

const PROVIDER_SECRET = {
  claude: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  gemini: "GEMINI_API_KEY",
};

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
  for (const name of SECRET_NAMES) {
    const secret = readSecret(env, name);
    if (secret) out = out.split(secret).join("[redacted]");
  }
  return out.replace(/\b(sk-[A-Za-z0-9_-]{8,})\b/g, "[redacted]");
}
