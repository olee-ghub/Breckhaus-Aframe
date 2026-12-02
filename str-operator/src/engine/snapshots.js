const BLOCKED_HOSTS = ["airbnb.com", "vrbo.com", "booking.com", "abnb.me"];

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function listingFetchBlocked(url) {
  const host = hostOf(url);
  if (!host) return false;
  return BLOCKED_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

export function privateDataRefused(url) {
  if (!url) return false;
  return /\/(api|inbox|messages|reservations|private)\b/i.test(url) || /token=|key=/i.test(url);
}

export function ingestPublicSnapshot({ url, text }) {
  if (url && listingFetchBlocked(url)) {
    return {
      ok: false,
      code: "listing_platform_fetch_disabled",
      message: "Airbnb, Vrbo, and Booking.com are not fetched. Paste the public facts yourself, or use PriceLabs when that slot is connected.",
    };
  }
  if (url && privateDataRefused(url)) {
    return {
      ok: false,
      code: "private_data_refused",
      message: "Private pages and tokens are not read.",
    };
  }
  if (!text || !String(text).trim()) {
    return { ok: false, code: "snapshot_required", message: "A local snapshot is required. Nothing is fetched." };
  }
  return { ok: true, text: String(text) };
}
