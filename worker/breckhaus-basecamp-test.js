import { EmailMessage } from "cloudflare:email";

const TRACKING_JS = "/*\n * Breckhaus Aframe — Meta Pixel + GA4 scaffold\n *\n * META_PIXEL_ID is still the placeholder. fbevents.js is not requested until\n * Oliver pastes the numeric Pixel ID from Events Manager.\n * GA4_MEASUREMENT_ID is set. gtag.js loads for that property.\n *\n * Event choice (this site is one property page; booking is a request, not a charge):\n *   ViewContent          once per page that contains #property.\n *                        There is no separate property URL. index.html is the listing.\n *   Schedule             when a guest clicks a link to #book (fixed nav\n *                        \"Check Availability\" and footer \"Book Direct\" are the\n *                        same in-page booking flow) and once when they first\n *                        click into the Hospitable booking panel.\n *                        Schedule, not Lead: the click starts date selection.\n *                        It does not submit guest details.\n *   CompleteRegistration only if the guest comes back to this site with\n *                        ?booking=confirmed (or #booking-confirmed) after the\n *                        Hospitable request. Not Purchase: the widget's Reserve\n *                        step is \"Request to book\" and says the guest is not\n *                        charged yet. The request itself finishes on\n *                        booking.hospitable.com, which this repo cannot tag.\n *                        If Review & Confirm actually captures payment, change\n *                        this one event to Purchase / GA4 purchase.\n *\n * Page hits: Meta PageView once (base code) and GA4 page_view once (config).\n * ViewContent is an extra event, not a second pageview.\n */\n(function () {\n  if (window.BreckhausTracking && window.BreckhausTracking.installed) return;\n\n  var META_PIXEL_ID = \"META_PIXEL_ID\";\n  var GA4_MEASUREMENT_ID = \"G-L4XM6LG9WK\";\n\n  var LISTING = {\n    content_name: \"Breckhaus Aframe\",\n    content_category: \"vacation_rental\",\n    content_type: \"home_listing\",\n    content_ids: [\"breckhaus-aframe\"]\n  };\n\n  function isPixelId(id) {\n    return /^\\d{8,20}$/.test(id);\n  }\n  function isMeasurementId(id) {\n    return /^G-[A-Z0-9]{4,}$/.test(id);\n  }\n\n  var metaReady = isPixelId(META_PIXEL_ID);\n  var gaReady = isMeasurementId(GA4_MEASUREMENT_ID);\n  var events = [];\n\n  var status = {\n    installed: true,\n    meta: metaReady ? \"ready\" : \"placeholder\",\n    ga4: gaReady ? \"ready\" : \"placeholder\",\n    events: events\n  };\n  window.BreckhausTracking = status;\n\n  function remember(channel, name, params) {\n    events.push({ channel: channel, name: name, params: params, at: Date.now() });\n  }\n\n  function loadMeta() {\n    if (window.fbq) {\n      status.meta = \"skipped_existing_fbq\";\n      return;\n    }\n    !function (f, b, e, v, n, t, s) {\n      if (f.fbq) return;\n      n = f.fbq = function () {\n        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);\n      };\n      if (!f._fbq) f._fbq = n;\n      n.push = n;\n      n.loaded = !0;\n      n.version = \"2.0\";\n      n.queue = [];\n      t = b.createElement(e);\n      t.async = !0;\n      t.src = v;\n      s = b.getElementsByTagName(e)[0];\n      s.parentNode.insertBefore(t, s);\n    }(window, document, \"script\", \"https://connect.facebook.net/en_US/fbevents.js\");\n    window.fbq(\"init\", META_PIXEL_ID);\n    window.fbq(\"track\", \"PageView\");\n    remember(\"meta\", \"PageView\", {});\n  }\n\n  function loadGa4() {\n    if (window.gtag || (window.dataLayer && window.google_tag_data)) {\n      status.ga4 = \"skipped_existing_gtag\";\n      return;\n    }\n    window.dataLayer = window.dataLayer || [];\n    window.gtag = function () { window.dataLayer.push(arguments); };\n    window.gtag(\"js\", new Date());\n    window.gtag(\"config\", GA4_MEASUREMENT_ID, { send_page_view: true });\n    var s = document.createElement(\"script\");\n    s.async = true;\n    s.src = \"https://www.googletagmanager.com/gtag/js?id=\" + encodeURIComponent(GA4_MEASUREMENT_ID);\n    document.head.appendChild(s);\n    remember(\"ga4\", \"page_view\", { send_page_view: true });\n  }\n\n  function meta(eventName, params) {\n    remember(\"meta\", eventName, params);\n    if (status.meta === \"ready\" && window.fbq) window.fbq(\"track\", eventName, params);\n  }\n\n  function ga(eventName, params) {\n    remember(\"ga4\", eventName, params);\n    if (status.ga4 === \"ready\" && window.gtag) window.gtag(\"event\", eventName, params);\n  }\n\n  function listingParams(extra) {\n    var params = {\n      content_name: LISTING.content_name,\n      content_category: LISTING.content_category,\n      content_type: LISTING.content_type,\n      content_ids: LISTING.content_ids\n    };\n    if (extra) {\n      for (var key in extra) {\n        if (Object.prototype.hasOwnProperty.call(extra, key)) params[key] = extra[key];\n      }\n    }\n    return params;\n  }\n\n  function trackViewContent() {\n    if (!document.getElementById(\"property\")) return;\n    var params = listingParams({ cta: \"property_page\" });\n    meta(\"ViewContent\", params);\n    ga(\"ViewContent\", params);\n  }\n\n  function trackSchedule(cta) {\n    var params = listingParams({ cta: cta });\n    meta(\"Schedule\", params);\n    ga(\"Schedule\", params);\n  }\n\n  function trackCompleteRegistration() {\n    var params = listingParams({ cta: \"booking_return\" });\n    var storageKey = \"breckhaus_complete_registration\";\n    try {\n      if (window.sessionStorage.getItem(storageKey)) return;\n      window.sessionStorage.setItem(storageKey, \"1\");\n    } catch (err) { /* private mode: still send once this load */ }\n    meta(\"CompleteRegistration\", params);\n    ga(\"CompleteRegistration\", params);\n  }\n\n  function bookingConfirmedInUrl() {\n    var query = new URLSearchParams(window.location.search);\n    if (query.get(\"booking\") === \"confirmed\") return true;\n    return window.location.hash === \"#booking-confirmed\";\n  }\n\n  function ctaName(anchor) {\n    if (anchor.closest && anchor.closest(\"nav\")) return \"sticky_nav\";\n    if (anchor.closest && anchor.closest(\"footer\")) return \"footer\";\n    return \"booking_link\";\n  }\n\n  if (metaReady) loadMeta();\n  if (gaReady) loadGa4();\n\n  trackViewContent();\n  if (bookingConfirmedInUrl()) trackCompleteRegistration();\n\n  document.addEventListener(\"click\", function (event) {\n    var anchor = event.target && event.target.closest ? event.target.closest('a[href=\"#book\"]') : null;\n    if (!anchor) return;\n    trackSchedule(ctaName(anchor));\n  }, true);\n\n  var panelTracked = false;\n  window.addEventListener(\"blur\", function () {\n    if (panelTracked) return;\n    var frame = document.getElementById(\"booking-iframe\");\n    if (frame && document.activeElement === frame) {\n      panelTracked = true;\n      trackSchedule(\"booking_panel\");\n    }\n  });\n})();\n";

const FLYOVER_FILES = new Set([
  "/video/flyover-480-text.mp4",
  "/video/flyover-720-text.mp4",
  "/video/flyover-1080-text.mp4",
]);
const CACHE_BUSTER_FROM = "v=text1";
const CACHE_BUSTER_TO = "v=hq2";

const LIVE_HOSTS = new Set(["breckhausaframe.com", "www.breckhausaframe.com"]);
const LIVE_TITLE = "Breckhaus Aframe · Luxury A-Frame in Breckenridge";
const LIVE_DESCRIPTION = "Breckenridge vacation rental: a luxury A-frame mountain getaway for 8, with a hot tub, barrel sauna, and Mt. Quandary views, twelve minutes from downtown.";
const LIVE_TITLE_FROM = "Base Camp Photos · Breckhaus Aframe · Breckenridge Vacation Rental, Sleeps 8";

function isLiveHost(request) {
  return LIVE_HOSTS.has(new URL(request.url).hostname);
}

function isLiveHomepage(request) {
  if (!isLiveHost(request)) return false;
  const path = new URL(request.url).pathname;
  return path === "/" || path === "/index.html";
}

function applyRobotsTag(headers, request) {
  if (isLiveHost(request)) headers.delete("X-Robots-Tag");
  else headers.set("X-Robots-Tag", "noindex, nofollow");
}
// BEGIN bh-discovery-v1
const CANONICAL_ORIGIN = "https://www.breckhausaframe.com";
const ROBOTS_TXT = "# Breckhaus Aframe — https://www.breckhausaframe.com\nUser-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /\n\n# Booking handoff (noindex interstitial)\nDisallow: /book\nDisallow: /book/\nDisallow: /api/\n\nSitemap: https://www.breckhausaframe.com/sitemap.xml\n\n# AI agent briefing\n# https://www.breckhausaframe.com/llms.txt\n";
const SITEMAP_XML = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n  <url>\n    <loc>https://www.breckhausaframe.com/</loc>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>\n  <url>\n    <loc>https://breckhausaframe.com/</loc>\n    <changefreq>weekly</changefreq>\n    <priority>0.9</priority>\n  </url>\n</urlset>\n";
function discoveryHeaders(request, contentType) {
  const h = new Headers({ "content-type": contentType, "cache-control": "public, max-age=300" });
  applyRobotsTag(h, request);
  return h;
}
function ensureCanonical(html, request) {
  if (!isLiveHost(request)) return { html, changed: false };
  if (/rel=["']canonical["']/i.test(html)) return { html, changed: false };
  const path = new URL(request.url).pathname || "/";
  const clean = path === "/index.html" ? "/" : path;
  const href = CANONICAL_ORIGIN + (clean === "/" ? "/" : clean);
  const tag = '<link rel="canonical" href="' + href + '" />';
  if (html.includes("</head>")) {
    return { html: html.replace("</head>", tag + "</head>"), changed: true };
  }
  return { html, changed: false };
}
// END bh-discovery-v1

// Guest reviews from the visible #reviews section. Kept beside the
// VacationRental draft, not inside it. The page shows no reviewer names.
const GUEST_REVIEW_JSON = {
  "@context": "https://schema.org",
  "@type": "LodgingBusiness",
  "name": "Breckhaus Aframe",
  "url": "https://www.breckhausaframe.com/",
  "aggregateRating": {
    "@type": "AggregateRating",
    "ratingValue": 5,
    "bestRating": 5,
    "ratingCount": 15,
    "reviewCount": 15
  },
  "review": [
    {
      "@type": "Review",
      "datePublished": "2026-07",
      "reviewBody": "We loved Kristine’s house. I thought it was even more stunning than the photos. The view over Quandary peak is mesmerizing!\n\nThe set up was perfect for our two families, with plenty of activities to entertain our teenagers from the fussball table, board games, Xbox and hot tub.\n\nThe house was peaceful while being close to Breck and all the restaurants and activities there. Thanks Kristine!",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": 5,
        "bestRating": 5
      }
    },
    {
      "@type": "Review",
      "datePublished": "2025-12",
      "reviewBody": "Breckhaus is amazing! We loved every moment of our stay there. Modern, spacious, very nicely furnished and equipped, clean and fresh, and a wonderfully peaceful setting with an amazing view. Fabulous attention to detail, plus Kristine being a terrific host, made us feel so very welcome. I thoroughly recommend Breckhaus to anyone seeking the perfect mountain getaway, it is wonderful and quite probably the nicest AirBnB we have ever stayed at. If I were to live in the mountains, this is where I would choose! Go book it, and enjoy!",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": 5,
        "bestRating": 5
      }
    },
    {
      "@type": "Review",
      "datePublished": "2026-06",
      "reviewBody": "Such an amazing place in Breckenridge! The A-Frame was the cleanest Airbnb we have ever stayed at! It is stocked with everything you need to have a memorable trip. Our family of 4 thoroughly enjoyed our time sitting around the fire and spending time in the hot tub. Kristine is very responsive and a wonderful host! :) We hope to be able to return someday!",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": 5,
        "bestRating": 5
      }
    },
    {
      "@type": "Review",
      "datePublished": "2026-03",
      "reviewBody": "We’ve stayed at lots of Airbnb’s around the world and this one is my very favorite!! It’s absolutely stunning. And in the greatest location. Just enough outside of town to feel peaceful but close enough to drive for dinner. The house was pristine. They even left snacks for us. The deck is a favorite spot to have a fire and soak in the beauty. The primary suite is spacious and luxurious. The hot tub was perfect. I can’t recommend this house and host enough!",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": 5,
        "bestRating": 5
      }
    },
    {
      "@type": "Review",
      "datePublished": "2026-01",
      "reviewBody": "We had a wonderful stay here and couldn’t recommend it more. The place was absolutely beautiful and spotless—everything felt fresh, well cared for, and thoughtfully designed. Check-in was seamless, and the host was incredibly communicative and easy to work with from start to finish. Honestly, it felt more like staying in a high-end hotel than a typical Airbnb, but with all the comfort and privacy of a home. We would absolutely stay here again next time we’re in Breckenridge. Thanks again!",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": 5,
        "bestRating": 5
      }
    },
    {
      "@type": "Review",
      "datePublished": "2025-05",
      "reviewBody": "Words will not do justice to this amazing property. The home is in perfect condition and the views from the expansive windows are amazing including a personal visit from the local resident moose. Kristine has thought of everything including so many little details that were enjoyed by all - from the Smores kit to enjoy by the firepit to a modern phonograph with a variety of our favorite artists on vinyl. Hoping we didn’t wear out the Beastie Boys albums !! We have had the privilege to stay in homes around the world and this property is truly world class in every way. Close to everything and yet located in a very private setting. Anybody planning a visit to Breckenridge who is lucky enough to find a vacancy at Breckhouse A Frame will not be disappointed !!",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": 5,
        "bestRating": 5
      }
    },
    {
      "@type": "Review",
      "datePublished": "2026-10",
      "reviewBody": "We absolutely loved our stay at Breckhaus A-Frame! The house is immaculate, feels brand new, and every little detail has been thoughtfully considered. It’s beautifully designed, incredibly well-equipped, and has everything you could possibly need for a comfortable stay. We especially loved the sauna, hot tub, and gorgeous views! From the welcome snacks to the fully stocked kitchen, coffee, tea, and all the little extras, it’s clear how much thought went into making guests feel at home. We truly didn’t want to leave! A big thank you to Kristine for the wonderful communication and for accommodating our late checkout. We would absolutely stay here again and highly recommend it!",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": 5,
        "bestRating": 5
      }
    },
    {
      "@type": "Review",
      "datePublished": "2026-07",
      "reviewBody": "Kristine’s A-Frame was a breathtaking experience, from the spectacular view to the private seclusion that made us feel closer to the wildlife and stars. The A-Frame is thoughtfully decorated and designed, providing the perfect space for our family to relax after exploring Breckenridge’s many shops and restaurants. This home is a must if you want an authentic Colorado getaway.",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": 5,
        "bestRating": 5
      }
    },
    {
      "@type": "Review",
      "datePublished": "2026-08",
      "reviewBody": "Previous reviews sweetest toward this place over others and they were spot on. One of the best places we’ve ever stayed. A home away from home with real dishes and pots and pans and anything at your fingertips you could need. Every detail thought of, and Kristine’s communication felt like you were crashing at a good friend’s place for the weekend.\n\nThe only thing not as described were the mountain views- even better than pictured! Look no further. Highly recommend.",
      "reviewRating": {
        "@type": "Rating",
        "ratingValue": 5,
        "bestRating": 5
      }
    }
  ]
};
// Trip-type labels from the owner notes are not on the carousel, so they are
// not added here. These three sit after the six reviews already on the page.
// Oliver counts four runs of three on that carousel, so the aggregate is 15.
// The extra six are repeats of the same slides, not additional Review entries.
const ADDED_GUEST_REVIEW_LABELS = ["October 2026", "July 2026", "August 2026"];
function addedGuestReviewCards() {
  const added = GUEST_REVIEW_JSON.review.slice(-ADDED_GUEST_REVIEW_LABELS.length);
  return added.map(function (review, i) {
    const paras = review.reviewBody.split("\n\n").map(function (p) {
      return "              <p>" + p + "</p>";
    }).join("\n");
    return [
      '          <article class="review">',
      '            <div class="review-meta">',
      '              <span class="review-stars" aria-label="5 out of 5 stars">★★★★★</span>',
      '              <span class="review-dot" aria-hidden="true">·</span>',
      '              <span class="review-date">' + ADDED_GUEST_REVIEW_LABELS[i] + "</span>",
      "            </div>",
      "            <blockquote>",
      paras,
      "            </blockquote>",
      "          </article>"
    ].join("\n");
  });
}
function ensureAddedGuestReviews(html) {
  const track = html.indexOf('id="rc-track"');
  const controls = track < 0 ? -1 : html.indexOf('class="rc-controls"', track);
  const section = track >= 0 && controls > track ? html.slice(track, controls) : "";
  const cards = addedGuestReviewCards().filter(function (card) {
    const marker = card.match(/<p>([^<]{24,80})/);
    return marker && section.indexOf(marker[1]) === -1;
  });
  if (!cards.length) return html;
  if (track < 0 || controls < 0) return html;
  const closeTrack = html.lastIndexOf("</div>", controls);
  if (closeTrack < track) return html;
  return html.slice(0, closeTrack) + "\n" + cards.join("\n") + "\n        " + html.slice(closeTrack);
}
function guestReviewSchemaBlock() {
  return '<script type="application/ld+json" id="bh-guest-review-schema">\n' + JSON.stringify(GUEST_REVIEW_JSON, null, 2) + "\n</script>";
}
function ensureGuestReviewSchema(html) {
  const block = guestReviewSchemaBlock();
  const existing = /<script\b[^>]*\bid=["']bh-guest-review-schema["'][^>]*>[\s\S]*?<\/script>/i;
  if (existing.test(html)) return html.replace(existing, block);
  const re = /<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?"@type"\s*:\s*"VacationRental"[\s\S]*?<\/script>/i;
  if (re.test(html)) return html.replace(re, function (m) { return m + "\n" + block; });
  if (html.includes("</head>")) return html.replace("</head>", block + "</head>");
  return html;
}
function setMetaTag(html, attr, key, content) {
  const tag = '<meta ' + attr + '="' + key + '" content="' + content.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '" />';
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp('<meta\\s+[^>]*\\b' + attr + '=(["\'])' + escaped + '\\1[^>]*>', "i");
  if (re.test(html)) return html.replace(re, tag);
  if (html.includes("</head>")) return html.replace("</head>", tag + "</head>");
  return html;
}
function applyLiveListingMeta(html) {
  let next = html.replace(/<title>[\s\S]*?<\/title>/i, "<title>" + LIVE_TITLE + "</title>");
  next = setMetaTag(next, "name", "description", LIVE_DESCRIPTION);
  next = setMetaTag(next, "property", "og:title", LIVE_TITLE);
  next = setMetaTag(next, "property", "og:description", LIVE_DESCRIPTION);
  next = setMetaTag(next, "name", "twitter:title", LIVE_TITLE);
  next = setMetaTag(next, "name", "twitter:description", LIVE_DESCRIPTION);
  return next;
}



// Caller logo mark (cropped, no wordmark text) served from R2
const LOGO_MARK_PATH = "/assets/logo-mark-nav.png";
// bh-v291: Raleway variable (wght 100-900) latin woff2, self-hosted via worker route.
const RALEWAY_V291_B64 = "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";
const LOGO_MARK_R2_KEY = "video/logo-mark-nav.png";
const LOGO_MARK_SRC = "assets/logo-mark-nav.png?v=v257";
const LOGO_MARK_HIRES_B64 = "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";

function serveLogoMarkHires(request) {
  const bin = Uint8Array.from(atob(LOGO_MARK_HIRES_B64), function(c) { return c.charCodeAt(0); });
  const h = new Headers();
  h.set("content-type", "image/png");
  h.set("Cache-Control", "public, max-age=31536000, immutable");
  h.set("Content-Length", String(bin.byteLength));
  applyRobotsTag(h, request);
  return new Response(bin, { status: 200, headers: h });
}

function videoCache(pathname) {
  if (pathname.startsWith("/video/") && (pathname.endsWith(".ts") || pathname.endsWith(".mp4")))
    return "public, max-age=31536000, immutable";
  if (pathname.endsWith(".m3u8")) return "public, max-age=0, must-revalidate";
  return null;
}

async function serveFlyoverFromR2(request, env, pathname) {
  const key = pathname.slice(1); // video/flyover-...
  const range = request.headers.get("range");
  if (range && request.method === "GET") {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    const head = await env.DRONE.head(key);
    if (m && head && head.size != null && (m[1] !== "" || m[2] !== "")) {
      const size = head.size;
      let start, end;
      if (m[1] === "") {
        start = Math.max(0, size - Number(m[2]));
        end = size - 1;
      } else {
        start = Number(m[1]);
        end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
      }
      const h = new Headers();
      h.set("content-type", "video/mp4");
      h.set("Accept-Ranges", "bytes");
      applyRobotsTag(h, request);
      h.set("Cache-Control", videoCache(pathname));
      if (start >= size || start > end) {
        h.set("Content-Range", `bytes */${size}`);
        return new Response(null, { status: 416, headers: h });
      }
      const obj = await env.DRONE.get(key, { range: { offset: start, length: end - start + 1 } });
      if (!obj) return new Response("not found", { status: 404 });
      h.set("Content-Range", `bytes ${start}-${end}/${size}`);
      h.set("Content-Length", String(end - start + 1));
      return new Response(obj.body, { status: 206, headers: h });
    }
  }
  const obj = await env.DRONE.get(key);
  if (!obj) return new Response("not found", { status: 404 });
  const h = new Headers();
  h.set("content-type", "video/mp4");
  h.set("Accept-Ranges", "bytes");
  applyRobotsTag(h, request);
  h.set("Cache-Control", videoCache(pathname));
  if (obj.size != null) h.set("Content-Length", String(obj.size));
  return new Response(obj.body, { status: 200, headers: h });
}


async function serveR2Object(request, env, key, contentType, cacheControl) {
  const obj = await env.DRONE.get(key);
  if (!obj) return new Response("not found", { status: 404 });
  const h = new Headers();
  h.set("content-type", contentType);
  applyRobotsTag(h, request);
  if (cacheControl) h.set("Cache-Control", cacheControl);
  if (obj.size != null) h.set("Content-Length", String(obj.size));
  return new Response(obj.body, { status: 200, headers: h });
}

const TEXT_CRISPNESS_CSS = "/* text crispness \u2014 weight / tracking / light shadow on dark grounds */\n    body {\n      font-weight: 400;\n      letter-spacing: 0.01em;\n    }\n    .section-title,\n    .gallery-group-title {\n      font-weight: 400;\n      letter-spacing: -0.008em;\n      text-shadow: 0 1px 0 rgba(0, 0, 0, 0.45);\n    }\n    .eyebrow,\n    .nav-links a,\n    .fact-l,\n    .caption,\n    .gallery-note,\n    .shot figcaption,\n    .shot .lbl,\n    .flyover-play-label,\n    .gallery-group-title .eyebrow {\n      letter-spacing: 0.12em;\n    }\n    .nav-logo .nav-eyebrow {\n      letter-spacing: 0.22em;\n      font-weight: 400;\n    }\n    .nav-logo .nav-wordmark {\n      letter-spacing: 0.02em;\n      text-shadow: 0 1px 0 rgba(0, 0, 0, 0.35);\n    }\n    .lede,\n    .amenity-list li,\n    .faq-item p,\n    .faq-facts li,\n    .rule p,\n    .rule-facts li,\n    .rule-note,\n    .floor p,\n    .place-card p,\n    .gallery-intro .lede {\n      font-weight: 400;\n      letter-spacing: 0.015em;\n    }\n    .fact-n,\n    .hero-fact-val,\n    .place-card-img .place-n,\n    .faq-item h3,\n    .rule h3,\n    .floor h3,\n    .place-card h3,\n    .contact-card h3 {\n      font-weight: 400;\n      letter-spacing: 0.01em;\n    }\n    .faq-item h3,\n    .rule h3,\n    .floor h3,\n    .place-card h3 {\n      text-shadow: 0 1px 0 rgba(0, 0, 0, 0.4);\n    }\n    .caption,\n    .gallery-note,\n    .amenity-list li,\n    .nav-links a {\n      text-shadow: 0 1px 0 rgba(0, 0, 0, 0.28);\n    }\n    /* cream/contact panel: no dark-ground shadow */\n    .contact .section-title,\n    .contact .lede,\n    .contact-card h3,\n    .contact-card p,\n    .contact-form label {\n      text-shadow: none;\n      letter-spacing: 0.01em;\n      font-weight: 400;\n    }\n    .contact-form input,\n    .contact-form textarea {\n      font-weight: 400;\n      letter-spacing: 0.01em;\n    }\n    @media (max-width: 767px) {\n      body { letter-spacing: 0.005em; }\n      .section-title,\n      .gallery-group-title,\n      .faq-item h3,\n      .rule h3,\n      .floor h3,\n      .place-card h3,\n      .caption,\n      .gallery-note,\n      .amenity-list li,\n      .nav-links a,\n      .nav-logo .nav-wordmark {\n        text-shadow: none;\n      }\n      .eyebrow,\n      .nav-links a,\n      .fact-l,\n      .caption,\n      .gallery-note,\n      .shot figcaption,\n      .shot .lbl,\n      .flyover-play-label,\n      .gallery-group-title .eyebrow {\n        letter-spacing: 0.1em;\n      }\n    }";
const TEXT_CRISPNESS_MARK = "text crispness — weight";

// +20% nav height vs Base Camp (78→94 / 88→106), larger mark, hero starts below bar
const NAV_TALLER_MARK = "bh-nav-taller";
const NAV_TALLER_CSS = `/* bh-nav-taller: ~20% taller black bar, larger logo mark, hero clears roof */
    :root { --nav-h: 94px !important; }
    @media (min-width: 768px) { :root { --nav-h: 106px !important; } }
    .nav-logo.has-mark .nav-mark {
      width: 82px !important;
      height: 74px !important;
    }
    @media (max-width: 767px) {
      .nav-logo.has-mark .nav-mark { width: 65px !important; height: 60px !important; }
    }
    @media (max-width: 480px) {
      .nav-logo.has-mark .nav-mark { width: 58px !important; height: 53px !important; }
    }
    @media (max-width: 430px) {
      .nav-logo.has-mark .nav-mark { width: 53px !important; height: 48px !important; }
    }
    @media (max-width: 400px) {
      .nav-logo.has-mark .nav-mark { width: 50px !important; height: 46px !important; }
    }
    .hero-media {
      top: var(--nav-h) !important;
      right: 0 !important;
      bottom: 0 !important;
      left: 0 !important;
    }
    .hero {
      background-position: center calc(40% + 14px);
    }
    @media (max-width: 767px) {
      .hero-media {
        top: var(--nav-h) !important;
        right: 0 !important;
        left: 0 !important;
        bottom: auto !important;
        height: var(--mh-h, 64%) !important;
      }
    }`;


// Dominant brand wordmark in nav (eyebrow size unchanged)
const NAV_WORDMARK_LG_MARK = "bh-nav-wordmark-lg";
const NAV_WORDMARK_LG_CSS = `/* bh-nav-wordmark-lg: brand name larger than location eyebrow */
    .nav-logo .nav-wordmark {
      font-size: 1.9rem !important;
    }
    @media (max-width: 767px) {
      .nav-logo .nav-wordmark { font-size: 1.55rem !important; }
    }
    @media (max-width: 480px) {
      .nav-logo.has-mark .nav-wordmark { font-size: 1.4rem !important; }
    }
    @media (max-width: 430px) {
      .nav-logo.has-mark .nav-wordmark { font-size: 1.28rem !important; }
    }
    @media (max-width: 400px) {
      .nav-logo.has-mark .nav-wordmark { font-size: 1.2rem !important; }
    }`;

const AREA_SKIER_BTN = "<button data-slot=\"around-05-skier\" class=\"shot s4\" type=\"button\" data-full=\"img/area-skier.jpg?v=area1\" data-cap=\"skiing\"><img src=\"img/area-skier.jpg?v=area1\" alt=\"Skier carving powder above a mountain valley\" width=\"720\" height=\"479\" loading=\"eager\" decoding=\"async\" /></button>";
const AREA_SCULPTURE_BTN = "<button data-slot=\"around-06-snow-sculpture\" class=\"shot s4\" type=\"button\" data-full=\"img/area-snow-sculpture.jpg?v=area1\" data-cap=\"International Snow Sculpture Championships\"><img src=\"img/area-snow-sculpture.jpg?v=area1\" alt=\"Night snow sculpture of a horned figure with a dog\" width=\"720\" height=\"613\" loading=\"eager\" decoding=\"async\" /></button>";
const AREA_TROLL_BTN = "<button data-slot=\"around-07-troll\" class=\"shot s4\" type=\"button\" data-full=\"img/area-troll.jpg?v=area1\" data-cap=\"Isak Heartstone Breckenridge Troll\"><img src=\"img/area-troll.jpg?v=area1\" alt=\"Wooden troll sculpture in the forest near Breckenridge\" width=\"720\" height=\"479\" loading=\"eager\" decoding=\"async\" /></button>";
const AREA_CYCLISTS_BTN = "<button data-slot=\"around-08-cyclists\" class=\"shot s4\" type=\"button\" data-full=\"img/area-cyclists.jpg?v=area1\" data-cap=\"biking\"><img src=\"img/area-cyclists.jpg?v=area1\" alt=\"Four cyclists on a paved mountain trail\" width=\"720\" height=\"479\" loading=\"eager\" decoding=\"async\" /></button>";
const AREA_R2_KEYS = new Set(["img/area-skier.jpg","img/area-snow-sculpture.jpg","img/area-troll.jpg","img/area-cyclists.jpg"]);
const GALLERY_R2_KEYS = new Set(["img/bath-primary-robe.jpg","img/bath-public-goods.jpg","img/loft-stair-rail.jpg","img/area-hike-aspens.png","img/area-sleigh.jpg","img/area-tubing.jpg"]);
function replaceBalancedOpenTag(html, openRe, replacement) {
  const m = openRe.exec(html);
  if (!m) return { html, changed: false };
  const start = m.index;
  const openEnd = start + m[0].length;
  // Determine tag name from match
  const tagMatch = /^<([a-zA-Z0-9:-]+)/.exec(m[0]);
  if (!tagMatch) return { html, changed: false };
  const tag = tagMatch[1].toLowerCase();
  const lower = html.toLowerCase();
  let i = openEnd;
  let depth = 1;
  while (i < html.length && depth > 0) {
    const nextOpen = lower.indexOf('<' + tag, i);
    const nextClose = lower.indexOf('</' + tag, i);
    if (nextClose < 0) break;
    if (nextOpen >= 0 && nextOpen < nextClose) {
      // make sure it's a real open tag not a prefix of another tag
      const ch = lower[nextOpen + 1 + tag.length];
      if (ch === '>' || ch === ' ' || ch === '\t' || ch === '\n' || ch === '/') {
        depth++;
        i = nextOpen + 1 + tag.length;
        continue;
      }
      i = nextOpen + 1 + tag.length;
      continue;
    }
    depth--;
    if (depth === 0) {
      const closeEnd = lower.indexOf('>', nextClose) + 1;
      return { html: html.slice(0, start) + replacement + html.slice(closeEnd), changed: true };
    }
    i = nextClose + 2 + tag.length;
  }
  return { html, changed: false };
}

const V303_RESERVE_INJECT = "<style id=\"bh-v303-reserve-css\">\n/* v302: both mid-page date boxes stay gone; header Reserve owns booking. */\nhtml body section#book.section.stay,\nhtml body #bp67,\nhtml body .bp67,\nhtml body .bp69-bar,\nhtml body #bp69-pop,\nhtml body .bp69-pop,\nhtml body .bp69-scrim,\nhtml body #bp67-gp.bp69-gp{\n  display:none!important;\n  visibility:hidden!important;\n  height:0!important;\n  overflow:hidden!important;\n  margin:0!important;\n  padding:0!important;\n  border:0!important;\n  pointer-events:none!important;\n}\n#bh-v302-dlg{\n  box-sizing:border-box;\n  border:1px solid var(--bronze,#8a7354);\n  background:var(--charcoal,#1a1814);\n  color:var(--cream,#f2ede4);\n  padding:0;\n  max-width:26rem;\n  width:calc(100vw - 2rem);\n  border-radius:14px;\n  box-shadow:0 24px 60px rgba(0,0,0,.45);\n}\n#bh-v302-dlg::backdrop{background:rgba(0,0,0,.6)}\n#bh-v302-dlg[open]{\n  position:fixed;\n  margin:0;\n  top:calc(var(--nav-h,76px) + 8px);\n  right:max(16px, env(safe-area-inset-right,0px));\n  left:auto;\n  bottom:auto;\n  max-height:calc(100dvh - var(--nav-h,76px) - 8px);\n  overflow:auto;\n}\n@media (max-width:820px){\n  #bh-v302-dlg{max-width:none;width:100%;border-radius:0}\n  #bh-v302-dlg[open]{\n    top:calc(var(--nav-h,76px) + 8px);right:0;left:0;bottom:0;\n    max-height:none;\n    overflow:auto;\n    padding-bottom:env(safe-area-inset-bottom,0px);\n  }\n}\n.bh302-h{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 16px 0;position:relative}\n@media (max-width:1024px){#bh-v302-dlg .bh302-h{padding-bottom:8px}}\n.bh302-t{font:400 14px/1.3 \"Jost\",system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;margin:0;color:var(--cream,#f2ede4)}\n.bh302-s{margin:0;font:400 14px/1.35 \"Jost\",system-ui,sans-serif;opacity:.8}\n.bh302-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}\n.bh302-s:empty{display:none}\n.bh302-when{margin:24px 16px 0;font:400 18px/1.35 \"Jost\",system-ui,sans-serif;font-weight:400;color:var(--gold,#C8923A)}\n.bh302-x,#bh-v302-dlg .bh302-x:hover,#bh-v302-dlg .bh302-x:focus,#bh-v302-dlg .bh302-x:focus-visible{appearance:none;-webkit-appearance:none;background:transparent;background-color:transparent;border:0;border-radius:0;box-shadow:none;outline:none;outline-offset:0;color:#fff;font-size:24px;line-height:1;cursor:pointer;padding:4px 6px}\n.bh302-cal{position:relative;padding:20px 24px 16px;background:#fff;color:#333333}\n.bh302-nav{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0;margin-bottom:12px}\n.bh302-nav b{font:400 17px/1.5 \"Jost\",system-ui,sans-serif;font-weight:400;padding:4px 0;color:#333333}\n.bh302-nav button{appearance:none;background:#fff;border:1px solid #e6e6e6;color:#333333;width:36px;height:36px;border-radius:8px;cursor:pointer;font-size:22px}\n.bh302-nav button:hover{border-color:var(--gold,#c6a36a);color:var(--gold-light,#e4d0a8)}\n.bh302-g{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;text-align:center}\n.bh302-dow{font:440 12px/13px \"Jost\",system-ui,sans-serif;letter-spacing:1px;text-transform:uppercase;opacity:1;color:#333333;height:13px;-webkit-font-smoothing:subpixel-antialiased;-moz-osx-font-smoothing:auto;text-rendering:optimizeSpeed;font-synthesis:none;font-kerning:none;transform:none;filter:none}\n.bh302-d{position:relative;aspect-ratio:1/1;height:auto;display:flex;flex-direction:column;align-items:stretch;justify-content:space-between;cursor:pointer;border-radius:0;border:1px solid #e6e6e6;font:400 17px/1 \"Jost\",system-ui,sans-serif;color:#333333;padding:8px 7px;box-sizing:border-box;text-align:left;overflow:hidden;background:#fff}\n@media (min-width:600px) and (max-width:1024px){#bh-v302-dlg .bh302-dow{font-size:13px;line-height:14px;height:14px}#bh-v302-dlg .bh302-date,#bh-v302-dlg .bh302-date b{font-size:13px;line-height:13px}#bh-v302-dlg .bh302-price{font-size:14.3px;line-height:14.3px}}@media (min-width:600px) and (max-width:1024px){#bh-v302-dlg .bh302-min{font-size:calc(9px * 1.15);line-height:calc(10px * 1.15)}}@media (min-width:600px) and (max-width:1024px){#bh-v302-dlg .bh302-minpop{font-size:13px;line-height:18px}}\n.bh302-date{display:flex;align-items:flex-start;min-width:0;font-size:12px;font-weight:440;line-height:12px;-webkit-font-smoothing:subpixel-antialiased;-moz-osx-font-smoothing:auto;text-rendering:optimizeSpeed;font-synthesis:none;font-kerning:none;transform:none;filter:none}\n.bh302-date b{font-weight:440}\n.bh302-price{display:block;width:100%;margin-top:auto;text-align:right;color:#000;font-size:11px;font-weight:586;line-height:11px;letter-spacing:0;-webkit-font-smoothing:subpixel-antialiased;-moz-osx-font-smoothing:auto;text-rendering:optimizeSpeed;font-synthesis:none;font-kerning:none;transform:none;filter:none}\n.bh302-d.wknd{background-color:#fff;color:#000}\n.bh302-d.past,.bh302-d.off,.bh302-d.blocked,.bh302-d.pending{pointer-events:none;cursor:default}\n.bh302-d.past:not(.wknd),.bh302-d.pending:not(.wknd){color:#333333}\n.bh302-d.wknd.past,.bh302-d.wknd.pending{background-color:#fff;color:#000}\n.bh302-d.blocked:not(.turnover):not(.chin){background-color:#DCD8D0!important;background-image:none!important;color:#333333!important}\n.bh302-d.blocked:not(.turnover) .bh302-date,.bh302-d.turnover .bh302-date,.bh302-d.depart .bh302-date{text-decoration:none}\n.bh302-d:not(.past):not(.off):not(.blocked):not(.pending):hover{outline:1px solid var(--gold,#C8923A);outline-offset:-1px}\n.bh302-d.s,.bh302-d.e{background:#E0A818;color:#1a1814}.bh302-d.s .bh302-price,.bh302-d.e .bh302-price,.bh302-d.in .bh302-price{color:#000}\n.bh302-d.in{background:#E0A818;color:#1a1814}\n.bh302-min{position:absolute;top:3px;right:3px;font:440 9px/10px \"Jost\",system-ui,sans-serif;letter-spacing:0;color:inherit;pointer-events:none}\n.bh302-minpop{display:none;margin:0 16px 4px;padding:0;width:max-content;max-width:calc(100% - 32px);border:0;background:transparent;color:#f2ede4;font:440 9px/10px \"Jost\",system-ui,sans-serif;letter-spacing:0}\n.bh302-minpop.on{display:block;position:sticky;top:0;z-index:3;background:#1a1814;padding:6px 0;line-height:14px}#bh-v302-dlg .bh302-minpop.bh302-daynote{font-size:10px;line-height:10px}@media (min-width:600px) and (max-width:1024px){#bh-v302-dlg .bh302-minpop.bh302-daynote{font-size:13px;line-height:13px}}\n.bh302-d.s,.bh302-d.e,.bh302-d.s.e{border-radius:0}\n.bh302-err{min-height:0;margin:4px 16px 0;font:400 14px/1.35 \"Jost\",system-ui,sans-serif;color:#e8b4a0}\n.bh302-err:empty{margin:0}\n.bh302-guests{display:flex;flex-direction:column;gap:10px;padding:32px 16px 0}\n.bh302-st{display:flex;align-items:center;justify-content:space-between;gap:12px}\n.bh302-st small{display:block;opacity:.7;font-size:13px}\n.bh302-step{display:flex;align-items:center;gap:10px}\n.bh302-step button{appearance:none;width:32px;height:32px;border-radius:8px;border:1px solid var(--bronze,#8a7354);background:none;color:var(--cream,#f2ede4);cursor:pointer;font-size:20px}\n.bh302-step button:disabled{opacity:.35;cursor:default}\n.bh302-step b{min-width:1.2em;text-align:center;font-weight:400}\n.bh302-f{display:flex;gap:10px;padding:32px 16px 8px;position:sticky;bottom:0;background:var(--charcoal,#1a1814)}\n.bh302-f .btn-gold,.bh302-confirm{\n  flex:1;appearance:none;cursor:pointer;border:0;border-radius:8px;\n  background:var(--gold,#c6a36a);color:#1a1814;\n  font:400 14px/1 \"Jost\",system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;\n  padding:11px 16px;text-align:center\n}\n.bh302-confirm:disabled{opacity:.4;cursor:default}\n.bh302-clear{appearance:none;background:none;border:1px solid var(--bronze,#8a7354);color:var(--cream,#f2ede4);border-radius:8px;padding:14px 14px;cursor:pointer;font:400 14px/1 \"Jost\",system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase}\n\n.bh302-d.blocked,.bh302-d.pending{pointer-events:none;cursor:default}\n.bh302-d.wknd,.bh302-d.wknd.past{background-color:#fff!important;color:#000!important}.bh302-d.blocked:not(.turnover):not(.chin),.bh302-d.wknd.blocked:not(.turnover):not(.chin){background-color:#DCD8D0!important;background-image:none!important;color:#333333!important}.bh302-d.chin,.bh302-d.turnover,.bh302-d.wknd.chin,.bh302-d.wknd.turnover,.bh302-d.chin.blocked,.bh302-d.turnover.blocked,.bh302-d.wknd.chin.blocked,.bh302-d.wknd.turnover.blocked{background-color:#fff!important;background-image:linear-gradient(to bottom right,#fff 50%,#DCD8D0 50%)!important;color:#333333!important}.bh302-d.depart,.bh302-d.wknd.depart{background-color:#fff!important;background-image:linear-gradient(to bottom right,#DCD8D0 50%,#fff 50%)!important;color:#333333!important}.bh302-d.rng,.bh302-d.s,.bh302-d.e,.bh302-d.in,.bh302-d.wknd.rng,.bh302-d.chin.rng,.bh302-d.turnover.rng,.bh302-d.depart.rng,.bh302-d.wknd.chin.rng,.bh302-d.wknd.depart.rng{background-color:#E0A818!important;background-image:none!important;color:#1a1814!important}.bh302-d.wknd.blocked,.bh302-d.wknd.turnover,.bh302-d.wknd.chin,.bh302-d.wknd.depart{color:#000!important}\n.bh302-d.turnover:not(.blocked){pointer-events:auto;cursor:pointer}\n.bh302-d.turnover,.bh302-d.blocked,.bh302-d.depart,.bh302-d.rng{overflow:visible}\n.bh302-d .bh302-date,.bh302-d .bh302-price,.bh302-d .bh302-co,.bh302-d .bh302-out{position:relative;z-index:2}\n.bh302-d::before,.bh302-d.chin::before,.bh302-d.turnover::before,.bh302-d.depart::before,.bh302-d.blocked::before,.bh302-d.rng::before{content:none!important;background:none!important;background-image:none!important;clip-path:none!important}.bh302-d .bh302-co{display:block;max-width:100%;overflow:hidden;white-space:nowrap;font:400 8px/1.05 \"Jost\",system-ui,sans-serif;letter-spacing:-0.04em;color:#E0A818!important}\n.bh302-d.e .bh302-co,.bh302-d.turnover.e .bh302-co{color:#1a1814!important}\n.bh302-d .bh302-out{display:block;max-width:100%;overflow:hidden;white-space:nowrap;font:400 8px/1.05 \"Jost\",system-ui,sans-serif;letter-spacing:-0.02em;color:#E0A818!important}\n.bh302-d.rng,.bh302-d.wknd.rng,.bh302-d.turnover.rng,.bh302-d.chin.rng,.bh302-d.depart.rng,.bh302-d.blocked.rng,.bh302-d.blocked.chin.rng,.bh302-d.wknd.turnover.rng,.bh302-d.wknd.chin.rng,.bh302-d.wknd.depart.rng,.bh302-d.turnover.blocked.rng,.bh302-d.wknd.turnover.blocked.rng,.bh302-d.wknd.chin.blocked.rng{background:#E0A818!important;background-image:none!important;color:#1a1814!important;border-color:transparent!important;z-index:1}#bh-v302-dlg .bh302-d .bh302-date,#bh-v302-dlg .bh302-d .bh302-date b{color:#333333!important;-webkit-text-fill-color:#333333!important}#bh-v302-dlg .bh302-d.wknd .bh302-date,#bh-v302-dlg .bh302-d.wknd .bh302-date b{color:#000!important;-webkit-text-fill-color:#000!important}\n.bh302-d.rng .bh302-price{color:#000!important;-webkit-text-fill-color:#000!important}.bh302-d.rng .bh302-co,.bh302-d.rng .bh302-out{color:#1a1814!important}\n.bh302-d.rng::after{content:\"\";position:absolute;top:-1px;bottom:-1px;height:auto;margin:0;left:-4px;right:-4px;background:#E0A818;border-radius:0;z-index:0;pointer-events:none}\n.bh302-d.rng.s::after{left:0;border-radius:10px 0 0 10px}\n.bh302-d.rng.e::after{right:0;border-radius:0 10px 10px 0}\n.bh302-d.rng.s.e::after{left:0;right:0;border-radius:10px}\n.bh302-g>:nth-child(7n+1).rng::after{left:0;border-top-left-radius:10px;border-bottom-left-radius:10px}\n.bh302-g>:nth-child(7n).rng::after{right:0;border-top-right-radius:10px;border-bottom-right-radius:10px}\n@media (max-width:599px){.bh302-d .bh302-out{font-size:9px}}@media (min-width:600px) and (max-width:1024px){.bh302-d .bh302-out{font-size:11px}}\n@media (max-width:599px){.bh302-d .bh302-co{font-size:9px}}@media (min-width:600px) and (max-width:1024px){.bh302-d .bh302-co{font-size:11px;letter-spacing:-0.03em}}\n.bh302-meta{display:flex;flex-direction:column;gap:8px;padding:12px 16px 0;min-width:0}\n.bh302-quote{display:flex;flex-direction:column;gap:6px;min-width:0;margin:0;color:var(--cream,#f2ede4)}\n.bh302-qrow{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0;font:400 18px/1.35 \"Jost\",system-ui,sans-serif;font-weight:400}\n.bh302-qrow span:first-child{min-width:0;white-space:nowrap}\n.bh302-qrow span:last-child{flex:0 0 auto;white-space:nowrap}\n.bh302-qtoggle{appearance:none;width:100%;margin:0;padding:2px 0;border:0;background:none;color:inherit;cursor:pointer;font:inherit;text-align:left}\n.bh302-qnight{margin:1px 0 0;font:400 14px/1.3 \"Jost\",system-ui,sans-serif;font-weight:400;opacity:.75}\n.bh302-qrow.is-total{font-weight:400;margin-top:8px;color:#E0A818}\n.bh302-qrow.is-total span{font-weight:400;color:#E0A818}\n#bh-v302-dlg .bh302-qrow.is-total,#bh-v302-dlg .bh302-qrow.is-total span{font-weight:400!important;color:#E0A818!important;-webkit-text-fill-color:#E0A818!important}\n.bh302-deposit{margin:2px 0 0;font:400 18px/1.35 \"Jost\",system-ui,sans-serif;color:#9A9488}\n#bh-v302-dlg #bh302-q-night span:first-child{white-space:normal!important}\n.bh302-quote.is-open .bh302-qtoggle{margin-bottom:2px;padding-bottom:4px;border-bottom:1px solid rgba(242,237,228,.28)}\n.bh302-quote.is-wait{opacity:.55;font:400 14px/1.35 \"Jost\",system-ui,sans-serif}\n.bh302-policy,.bh302-policy-more{margin:0;font:400 18px/1.35 \"Jost\",system-ui,sans-serif;font-weight:400;color:var(--cream,#f2ede4)}\n.bh302-policy{opacity:1;font-weight:400;margin-bottom:20px}\n.bh302-policy-more{color:#DCD8D0;text-decoration:underline;text-underline-offset:.3em;font-weight:400;white-space:nowrap}\n#bh-v302-dlg .bh302-age{color:#DCD8D0;font-weight:400}\n#bh-v302-dlg .bh302-st > div > span,\n#bh-v302-dlg .bh302-cap,\n#bh-v302-dlg .bh302-qrow,\n#bh-v302-dlg .bh302-qrow span,\n#bh-v302-dlg .bh302-policy,\n#bh-v302-dlg .bh302-policy .bh302-policy-more{\n  font-family:\"Jost\",system-ui,sans-serif!important;\n  font-size:18px!important;\n  font-weight:400!important;\n  line-height:1.35!important;\n  letter-spacing:0!important;\n}\n#bh-v302-dlg .bh302-policy .bh302-policy-more{white-space:nowrap!important}\n#bh-v302-dlg .bh302-qrow span{white-space:nowrap!important}\n\n#cancellation{scroll-margin-top:calc(var(--nav-h,76px) + 16px)}\n\n#bh-v302-dlg button:focus-visible,\n#bh-v302-dlg a:focus-visible,\n#bh-v302-dlg [role=\"button\"]:focus-visible{\n  outline:2px solid var(--gold,#c6a36a);\n  outline-offset:2px;\n}\n\n@media (min-width:600px) and (max-width:1024px){#bh-v302-dlg .bh302-h{padding-bottom:0}#bh-v302-dlg .bh302-cal{padding:4px 24px 4px}#bh-v302-dlg .bh302-nav{margin-bottom:4px;padding:0}#bh-v302-dlg .bh302-guests{padding-top:8px}}\n#bh-v302-dlg .bh302-dow,#bh-v302-dlg .bh302-date,#bh-v302-dlg .bh302-date b,#bh-v302-dlg .bh302-min,#bh-v302-dlg .bh302-minpop{font-weight:440!important;-webkit-font-smoothing:subpixel-antialiased!important;-moz-osx-font-smoothing:auto!important;text-rendering:optimizeSpeed!important;font-synthesis:none!important;font-kerning:none!important;transform:none!important;filter:none!important}\n#bh-v302-dlg .bh302-dow{letter-spacing:1px!important}#bh-v302-dlg .bh302-date,#bh-v302-dlg .bh302-date b,#bh-v302-dlg .bh302-price{letter-spacing:0!important}\n</style>\n\n<dialog id=\"bh-v302-dlg\" aria-labelledby=\"bh302-title\" aria-modal=\"true\">\n  <div class=\"bh302-h\">\n    <div>\n      <h2 class=\"bh302-t bh302-sr\" id=\"bh302-title\">Reserve a stay</h2>\n      <p class=\"bh302-s\" id=\"bh302-sub\"></p>\n    </div>\n    <button type=\"button\" class=\"bh302-x\" id=\"bh302-x\" aria-label=\"Close\">&times;</button>\n  </div>\n  <p class=\"bh302-minpop\" id=\"bh302-minpop\" role=\"status\" aria-live=\"polite\"></p>\n  <div class=\"bh302-cal\">\n    <div class=\"bh302-nav\" role=\"group\" aria-labelledby=\"bh302-month\">\n      <button type=\"button\" id=\"bh302-prev\" aria-label=\"Previous month\">&#8249;</button>\n      <b id=\"bh302-month\" aria-live=\"polite\"></b>\n      <button type=\"button\" id=\"bh302-next\" aria-label=\"Next month\">&#8250;</button>\n    </div>\n    <div class=\"bh302-g\" id=\"bh302-grid\" role=\"group\" aria-labelledby=\"bh302-month\"></div>\n  </div>\n  <p class=\"bh302-err\" id=\"bh302-err\" role=\"alert\"></p>\n  <div class=\"bh302-guests\">\n    <div class=\"bh302-st\"><div><span id=\"bh302-a-label\">Adults <span class=\"bh302-age\">(ages 13+)</span></span></div><div class=\"bh302-step\" role=\"group\" aria-labelledby=\"bh302-a-label\"><button type=\"button\" data-k=\"a\" data-v=\"-1\" aria-label=\"Fewer Adults\">&minus;</button><b id=\"bh302-a\" aria-live=\"polite\" aria-atomic=\"true\">2</b><button type=\"button\" data-k=\"a\" data-v=\"1\" aria-label=\"More Adults\">+</button></div></div>\n    <div class=\"bh302-st\"><div><span id=\"bh302-c-label\">Children <span class=\"bh302-age\">(ages 2&#8211;12)</span></span></div><div class=\"bh302-step\" role=\"group\" aria-labelledby=\"bh302-c-label\"><button type=\"button\" data-k=\"c\" data-v=\"-1\" aria-label=\"Fewer Children\">&minus;</button><b id=\"bh302-c\" aria-live=\"polite\" aria-atomic=\"true\">0</b><button type=\"button\" data-k=\"c\" data-v=\"1\" aria-label=\"More Children\">+</button></div></div>\n    <small class=\"bh302-cap\">Maximum 8 guests.</small>\n  </div>\n  <div class=\"bh302-meta\">\n    <div class=\"bh302-quote\" id=\"bh302-rate\" aria-live=\"polite\" aria-busy=\"false\" hidden></div>\n    <p class=\"bh302-policy\"><a class=\"bh302-policy-more\" id=\"bh302-policy\" href=\"#faq\">Cancellation Policy</a></p>\n  </div>\n  <div class=\"bh302-f\">\n    <button type=\"button\" class=\"bh302-clear\" id=\"bh302-clear\">Clear</button>\n    <button type=\"button\" class=\"bh302-confirm\" id=\"bh302-go\">Continue</button>\n  </div>\n</dialog>\n\n<script id=\"bh-v303-direct-book\">\n/* bh-v303-direct-book: header date/guest prompt. Every price shown comes from Hospitable:\n   calendar nights from its booking calendar, the breakdown from a fresh /api/quote,\n   and Continue hands that same quote_id to Hospitable checkout. */\n(function(){\n  var MAX=8, SEL='#header-reserve,a[data-hospitable-cta],a[href=\"/book\"],a[href^=\"/book?\"]';\n  var s=null, e=null, g={a:2,c:0}, view=null, lastFocus=null;\n  var avCache={}, avInflight={};\n  var AV_FRESH_MS=60000, QUOTE_REFRESH_MS=45000, QUOTE_MEMO_MS=45000, QUOTE_TIMEOUT_MS=10000, HANDOFF_MAX_MS=300000;\n  function $(id){return document.getElementById(id);}\n  function ymd(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}\n  function day(d){return new Date(d.getFullYear(),d.getMonth(),d.getDate());}\n  function today(){var n=new Date(); return day(n);}\n  function parseYmd(t){\n    var m=(t||'').match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);\n    if(!m) return null;\n    var d=new Date(+m[1],+m[2]-1,+m[3]);\n    return (d.getFullYear()===+m[1] && d.getMonth()===+m[2]-1 && d.getDate()===+m[3]) ? d : null;\n  }\n  function monthKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');}\n  function addDays(d,n){ var x=new Date(d.getFullYear(),d.getMonth(),d.getDate()+n); return day(x); }\n  function monthPack(d){ return avCache[monthKey(d)] || null; }\n  function priceHtml(cents){\n    if(typeof cents!=='number' || !isFinite(cents) || cents<0) return '';\n    var text=formatUsdFromCents(cents).replace(/\\.00$/,'');\n    // One text node for digits+cents; $ is a sibling so it can hide on narrow screens.\n    return '<span class=\"bh302-cur\" aria-hidden=\"true\">$</span><span class=\"bh302-amt\">'+text.slice(1)+'</span>';\n  }\n  function nightCents(t, info){\n    if(quote.view && quote.key===currentKey()){\n      var n=quote.view.nightly, d=ymd(t);\n      for(var i=0;i<n.length;i++) if(n[i].date===d) return n[i].cents;\n    }\n    if(!info || info.state!=='open' || !info.price) return null;\n    return typeof info.price.amount==='number' ? info.price.amount : null;\n  }\n  function dayInfo(d){\n    var pack=monthPack(d);\n    if(!pack) return {state:'pending', price:null};\n    if(!pack.ok) return {state:'blocked', reason:'availability_unknown', min_stay:null, closed_for_checkin:true, closed_for_checkout:true, price:null};\n    var info=pack.days[ymd(d)];\n    if(!info) return {state:'blocked', reason:'missing', min_stay:null, closed_for_checkin:true, closed_for_checkout:true, price:null};\n    if(!info.available) return {state:'blocked', reason:info.reason||'blocked', min_stay:info.min_stay, max_stay:info.max_stay, closed_for_checkin:!!info.closed_for_checkin, closed_for_checkout:!!info.closed_for_checkout, price:null};\n    return {state:'open', reason:info.reason||null, min_stay:info.min_stay, max_stay:info.max_stay, closed_for_checkin:!!info.closed_for_checkin, closed_for_checkout:!!info.closed_for_checkout, price:info.price||null};\n  }\n  function stayNightsOpen(start,end){\n    var t=day(start);\n    while(t<end){\n      var i=dayInfo(t);\n      if(i.state!=='open') return false;\n      t=addDays(t,1);\n    }\n    return true;\n  }\n  function stayMin(info){\n    var n=info && info.min_stay;\n    if(typeof n==='string' && /^\\d+$/.test(n)) n=+n;\n    if(typeof n!=='number' || !isFinite(n)) return null;\n    n=Math.round(n);\n    return n>=1 ? n : null;\n  }\n  function canStart(d){\n    var i=dayInfo(d);\n    return i.state==='open' && !i.closed_for_checkin;\n  }\n  function canEnd(start,d){\n    if(!(d>start)) return false;\n    var i=dayInfo(d);\n    if(i.state==='pending' || i.closed_for_checkout) return false;\n    var startInfo=dayInfo(start);\n    var nights=Math.round((d-start)/864e5);\n    var min=startInfo.min_stay || 1;\n    if(nights < min) return false;\n    var max=startInfo.max_stay;\n    if(typeof max==='number' && isFinite(max) && nights > max) return false;\n    return stayNightsOpen(start,d);\n  }\n  function rangeOk(start,end){ return canStart(start) && canEnd(start,end); }\n  function showRangeProblem(start,end){\n    if(start && end && end>start){\n      var nights=Math.round((end-start)/864e5);\n      var startInfo=dayInfo(start), endInfo=dayInfo(end);\n      var need=stayMin(startInfo);\n      if(need && nights<need && startInfo.state==='open'){ showMinPop(need); return; }\n      if(endInfo.state==='open' && endInfo.closed_for_checkout){ showDayPop('Check-out not offered this day.'); return; }\n      if(startInfo.state==='open' && startInfo.closed_for_checkin){ showDayPop('Check-in not offered this day.'); return; }\n    }\n    var msg=rangeIssue(start,end);\n    if(msg==='Check-in is not available on that date.' || msg==='Checkout is not available on that date.') msg='';\n    setErr(msg);\n  }\n  function rangeIssue(start,end){\n    if(!start || !end || !(end>start)) return 'Choose a check-in and checkout date.';\n    if(dayInfo(start).state==='pending' || dayInfo(end).state==='pending') return 'Checking availability…';\n    if(!canStart(start)) return 'Check-in is not available on that date.';\n    var min=dayInfo(start).min_stay || 1;\n    var nights=Math.round((end-start)/864e5);\n    if(nights < min) return 'This stay requires at least '+min+' night'+(min===1?'':'s')+'.';\n    var max=dayInfo(start).max_stay;\n    if(typeof max==='number' && isFinite(max) && nights > max) return 'This stay allows at most '+max+' nights.';\n    if(dayInfo(end).closed_for_checkout) return 'Checkout is not available on that date.';\n    if(!stayNightsOpen(start,end)) return 'One or more nights in that stay are not available.';\n    return '';\n  }\n  function loadMonth(d){\n    if(!d) return;\n    var key=monthKey(d);\n    if(avInflight[key]) return;\n    if(avCache[key] && Date.now()-avCache[key].at < AV_FRESH_MS) return;\n    var start=ymd(new Date(d.getFullYear(), d.getMonth(), 1));\n    var end=ymd(new Date(d.getFullYear(), d.getMonth()+1, 0));\n    avInflight[key]=true;\n    fetch('/api/availability?start='+encodeURIComponent(start)+'&end='+encodeURIComponent(end), {\n      method:'GET', credentials:'same-origin', headers:{'accept':'application/json'}\n    }).then(function(r){\n      if(!r.ok) throw new Error('availability '+r.status);\n      return r.json();\n    }).then(function(j){\n      if(!j || j.ok!==true || !Array.isArray(j.days)) throw new Error('bad availability');\n      var days={};\n      j.days.forEach(function(item){ if(item && item.date) days[item.date]=item; });\n      avCache[key]={ok:true, days:days, at:Date.now()};\n    }).catch(function(){\n      avCache[key]={ok:false, days:{}, at:Date.now()};\n    }).then(function(){\n      delete avInflight[key];\n      paint();\n    });\n  }\n  function validRange(){return !!(s && e && e>s && rangeOk(s,e));}\n  function nights(){return (s && e && e>s) ? Math.round((e-s)/864e5) : 0;}\n  function setErr(msg){ var el=$('bh302-err'); if(el) el.textContent=msg||''; if(msg) hideMinPop(); }\n  function hideMinPop(){ var pop=$('bh302-minpop'); if(!pop) return; pop.classList.remove('on','bh302-daynote','bh302-nights'); pop.textContent=''; }\n  function revealPop(){ var pop=$('bh302-minpop'); if(!pop || !pop.classList.contains('on') || !pop.scrollIntoView) return; var run=function(){ try{ pop.scrollIntoView({block:'nearest'}); }catch(e){} }; run(); if(typeof requestAnimationFrame==='function') requestAnimationFrame(run); } function showMinPop(n){ var pop=$('bh302-minpop'); if(!pop) return; setErr(''); pop.classList.remove('bh302-daynote'); pop.textContent='Minimum '+n+' nights'; pop.classList.add('on','bh302-nights'); revealPop(); } function showDayPop(msg){ var pop=$('bh302-minpop'); if(!pop) return; setErr(''); pop.textContent=msg; pop.classList.add('on','bh302-daynote'); if(/\\d+\\s+nights?/i.test(msg||'')) pop.classList.add('bh302-nights'); else pop.classList.remove('bh302-nights'); revealPop(); }\n  function formatUsdFromCents(cents) {\n    var n = Math.round(Number(cents));\n    if (!isFinite(n)) return null;\n    var sign = n < 0 ? \"-\" : \"\";\n    var abs = Math.abs(n);\n    var dollars = Math.floor(abs / 100);\n    var rem = abs % 100;\n    var grouped = String(dollars).replace(/\\B(?=(\\d{3})+(?!\\d))/g, \",\");\n    return sign + \"$\" + grouped + \".\" + (rem < 10 ? \"0\" : \"\") + rem;\n  }\n  function quoteAddsUp(view) {\n    if (!view || !Array.isArray(view.rows) || !view.rows.length || !view.total) return false;\n    var sum = 0;\n    for (var i = 0; i < view.rows.length; i++) {\n      var row = view.rows[i];\n      if (!row || typeof row.cents !== \"number\" || row.amount !== formatUsdFromCents(row.cents)) return false;\n      sum += row.cents;\n    }\n    if (view.total.amount !== formatUsdFromCents(view.total.cents)) return false;\n    return sum === view.total.cents;\n  }\n  var leaving=false;\n  var quote={key:'', view:null, url:'', at:0, state:'idle', seq:0, flight:null, timer:0, refresh:0, msg:''};\n  var quoteMemo={}, quoteFlights={}, hoverTimer=0;\n  var originWarmed=false;\n  function warmBookingOrigin(){\n    if(originWarmed || !document.head) return;\n    originWarmed=true;\n    [['bh302-dp','dns-prefetch','https://booking.hospitable.com',false],['bh302-pc','preconnect','https://booking.hospitable.com',true],['bh302-fpc','preconnect','https://cdn.fonts.net',true]].forEach(function(item){\n      var el=document.createElement('link'); el.id=item[0]; el.rel=item[1]; el.href=item[2]; if(item[3]) el.crossOrigin=''; document.head.appendChild(el);\n    });\n  }\n  function clearPreparedCheckout(){\n    quote.url='';\n    var pf=$('bh302-pf'); if(pf && pf.parentNode) pf.parentNode.removeChild(pf);\n    var sp=$('bh302-spec'); if(sp && sp.parentNode) sp.parentNode.removeChild(sp);\n  }\n  function prepareCheckout(view){\n    if(!view || !view.quote_id){ clearPreparedCheckout(); return ''; }\n    warmBookingOrigin();\n    var url=checkoutUrl(view);\n    if(!url){ clearPreparedCheckout(); return ''; }\n    if(quote.url===url && $('bh302-pf')) return url;\n    quote.url=url;\n    if(!document.head) return url;\n    var pf=$('bh302-pf');\n    if(!pf){ pf=document.createElement('link'); pf.id='bh302-pf'; pf.rel='prefetch'; pf.as='document'; document.head.appendChild(pf); }\n    pf.href=url;\n    try{\n      if(typeof HTMLScriptElement==='function' && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')){\n        var prev=$('bh302-spec'); if(prev && prev.parentNode) prev.parentNode.removeChild(prev);\n        var sp=document.createElement('script'); sp.id='bh302-spec'; sp.type='speculationrules';\n        sp.textContent=JSON.stringify({prefetch:[{source:'list', urls:[url], eagerness:'immediate'}]});\n        document.head.appendChild(sp);\n      }\n    }catch(err){}\n    return url;\n  }\n  function navigateTo(url){\n    try{\n      if(window.navigation && typeof window.navigation.navigate==='function'){\n        window.navigation.navigate(url);\n        return;\n      }\n    }catch(err){}\n    location.assign(url);\n  }\n  function getMemoQuote(key){\n    var m=quoteMemo[key];\n    if(!m || !m.view || Date.now()-m.at>=QUOTE_MEMO_MS || !quoteAddsUp(m.view)) return null;\n    return m;\n  }\n  function putMemoQuote(key, view){\n    if(!view || !quoteAddsUp(view)) return;\n    var keys=Object.keys(quoteMemo);\n    if(keys.length>=8) delete quoteMemo[keys[0]];\n    quoteMemo[key]={view:view, at:Date.now()};\n  }\n  function requestQuoteRaw(key){\n    if(quoteFlights[key]) return quoteFlights[key];\n    var parts=key.split('|');\n    var ctrl=typeof AbortController==='function' ? new AbortController() : null;\n    var killer=setTimeout(function(){ if(ctrl) ctrl.abort(); }, QUOTE_TIMEOUT_MS);\n    var url='/api/quote?checkin='+encodeURIComponent(parts[0])+'&checkout='+encodeURIComponent(parts[1])+'&adults='+encodeURIComponent(parts[2])+'&children='+encodeURIComponent(parts[3]);\n    var p=fetch(url, {method:'GET', cache:'no-store', credentials:'same-origin', headers:{'accept':'application/json'}, signal:ctrl?ctrl.signal:undefined})\n      .then(function(r){ return r.json().catch(function(){ return {ok:false}; }); })\n      .then(function(j){\n        var view=j && j.ok===true ? j.quote : null;\n        if(!quoteMatches(view, parts)) return {view:null, error:(j && j.error)||'quote_mismatch', message:(j && j.message)||''};\n        putMemoQuote(key, view);\n        return {view:view};\n      }, function(){ return {view:null, error:'quote_unavailable'}; })\n      .then(function(out){\n        clearTimeout(killer);\n        if(quoteFlights[key]===p) delete quoteFlights[key];\n        return out;\n      });\n    quoteFlights[key]=p;\n    return p;\n  }\n  function speculateCheckout(t){\n    if(!s || e || !t || t<=s || !canEnd(s,t)) return;\n    var key=ymd(s)+'|'+ymd(t)+'|'+g.a+'|'+g.c;\n    if(getMemoQuote(key) || quoteFlights[key]) return;\n    requestQuoteRaw(key);\n  }\n  function currentKey(){ return validRange() ? ymd(s)+'|'+ymd(e)+'|'+g.a+'|'+g.c : ''; }\n  function quoteMatches(view, parts){\n    return !!(view && view.checkin===parts[0] && view.checkout===parts[1] && String(view.adults)===parts[2] && String(view.children)===parts[3] && view.quote_id && quoteAddsUp(view));\n  }\n  function stopQuoteTimers(){ clearTimeout(quote.timer); quote.timer=0; clearTimeout(quote.refresh); quote.refresh=0; }\n  function fetchQuote(key, seq){\n    var promise=requestQuoteRaw(key).then(function(out){\n      if(quote.flight && quote.flight.seq===seq) quote.flight=null;\n      if(seq!==quote.seq || key!==currentKey()) return out.view;\n      if(out.view){\n        quote.view=out.view; quote.at=Date.now(); quote.state='ready'; quote.msg='';\n        prepareCheckout(out.view);\n        clearTimeout(quote.refresh);\n        quote.refresh=setTimeout(function(){ if(isOpen() && currentKey()===key) refreshQuote(true, true); }, QUOTE_REFRESH_MS);\n      } else {\n        quote.view=null; clearPreparedCheckout(); quote.state='error';\n        quote.msg=out.error==='dates_unavailable' ? (out.message || 'Those dates are not available.') : '';\n      }\n      paint();\n      return out.view;\n    });\n    quote.flight={key:key, seq:seq, promise:promise};\n    return promise;\n  }\n  function refreshQuote(force, immediate){\n    var key=currentKey();\n    if(!key){\n      if(quote.key){ stopQuoteTimers(); quote.key=''; quote.view=null; clearPreparedCheckout(); quote.state='idle'; quote.seq++; quote.flight=null; }\n      paintQuote();\n      return;\n    }\n    if(!force && key===quote.key && (quote.state==='loading' || quote.state==='error' || (quote.state==='ready' && Date.now()-quote.at<QUOTE_REFRESH_MS))){ paintQuote(); return; }\n    if(!force){\n      var memo=getMemoQuote(key);\n      if(memo){\n        stopQuoteTimers();\n        quote.key=key; quote.view=memo.view; quote.at=memo.at; quote.state='ready'; quote.msg=''; quote.seq++; quote.flight=null;\n        prepareCheckout(memo.view);\n        var rem=Math.max(1000, QUOTE_REFRESH_MS-(Date.now()-memo.at));\n        quote.refresh=setTimeout(function(){ if(isOpen() && currentKey()===key) refreshQuote(true, true); }, rem);\n        paintQuote();\n        return;\n      }\n    }\n    var wait=(immediate || key===quote.key || !!quoteFlights[key]) ? 0 : 120;\n    if(key!==quote.key){ quote.view=null; clearPreparedCheckout(); }\n    quote.key=key; quote.state=quote.view ? 'ready' : 'loading'; quote.msg='';\n    var seq=++quote.seq;\n    stopQuoteTimers();\n    paintQuote();\n    if(wait===0){ fetchQuote(key, seq); }\n    else { quote.timer=setTimeout(function(){ quote.timer=0; if(seq===quote.seq) fetchQuote(key, seq); }, wait); }\n  }\n  function quoteRow(cls, label, amount){\n    var p=document.createElement('p'); p.className=cls;\n    var a=document.createElement('span');\n    var raw=label==null?'':String(label);\n    var m=raw.match(/^(.*?)(\\d+\\s+nights?)(.*)$/i);\n    if(m){\n      if(m[1]) a.appendChild(document.createTextNode(m[1]));\n      var nights=document.createElement('span'); nights.className='bh302-nights'; nights.textContent=m[2];\n      a.appendChild(nights);\n      if(m[3]) a.appendChild(document.createTextNode(m[3]));\n    } else a.textContent=label;\n    var b=document.createElement('span'); b.textContent=amount;\n    p.appendChild(a); p.appendChild(b);\n    return p;\n  }\n  function paintQuote(){\n    var el=$('bh302-rate'); if(!el) return;\n    var key=currentKey();\n    el.textContent='';\n    if(!key || quote.key!==key){ el.hidden=true; el.setAttribute('aria-busy','false'); return; }\n    var v=quote.view;\n    if(v && quoteAddsUp(v)){\n      el.hidden=false;\n      el.setAttribute('aria-busy', quote.state==='loading' ? 'true' : 'false');\n      v.rows.forEach(function(r){ el.appendChild(quoteRow('bh302-qrow', r.label, r.amount)); });\n      el.appendChild(quoteRow('bh302-qrow is-total', v.total.label, v.total.amount));\n      if(v.deposit) el.appendChild(quoteRow('bh302-qrow bh302-deposit', v.deposit.label, v.deposit.amount));\n      return;\n    }\n    if(quote.state==='error'){\n      el.hidden=false;\n      el.setAttribute('aria-busy','false');\n      var p=document.createElement('p'); p.className='bh302-qstatus';\n      p.textContent=quote.msg || 'We could not confirm the live price right now. Continue shows Hospitable\\u2019s exact total.';\n      el.appendChild(p);\n      return;\n    }\n    el.hidden=false;\n    el.setAttribute('aria-busy','true');\n  }\n  function tagCancellation(){\n    var nodes=document.querySelectorAll('#faq h3, .faq h3');\n    var n, art;\n    for(n=0;n<nodes.length;n++){\n      if(/cancellation policy/i.test(nodes[n].textContent||'')){\n        art=nodes[n].closest('article')||nodes[n];\n        if(!art.id) art.id='cancellation';\n        return art;\n      }\n    }\n    return null;\n  }\n  function bindPolicy(){\n    var a=$('bh302-policy'); if(!a || a.dataset.bhPolicy) return;\n    a.dataset.bhPolicy='1';\n    a.setAttribute('href','#faq');\n    a.addEventListener('click', function(ev){\n      var target=document.getElementById('faq');\n      if(!target) return;\n      ev.preventDefault();\n      closeDlg();\n      try{ history.replaceState(null,'','#faq'); }catch(err){ location.hash='faq'; }\n      target.scrollIntoView({behavior:'smooth', block:'start'});\n    });\n  }\n  function dlg(){return $('bh-v302-dlg');}\n  function fromQuery(){\n    var q=new URLSearchParams(location.search);\n    var a=parseYmd(q.get('checkin')), b=parseYmd(q.get('checkout'));\n    if(a && b && b>a){ s=a; e=b; }\n    var ad=q.get('adults'), ch=q.get('children');\n    if(ad!=null && ad!=='' && isFinite(+ad)) g.a=Math.max(1, Math.min(MAX, +ad));\n    if(ch!=null && ch!=='' && isFinite(+ch)) g.c=Math.max(0, Math.min(MAX-g.a, +ch));\n  }\n  function bookPath(){\n    var u=new URL('/book', location.origin);\n    u.searchParams.set('checkin', ymd(s));\n    u.searchParams.set('checkout', ymd(e));\n    u.searchParams.set('adults', String(g.a));\n    u.searchParams.set('children', String(g.c));\n    try{ new URLSearchParams(location.search).forEach(function(v,k){ if(/^utm_/.test(k)) u.searchParams.set(k,v); }); }catch(err){}\n    return u.pathname + u.search;\n  }\n  function widgetFallback(){\n    var u=new URL('https://booking.hospitable.com/widget/74e2ebe3/1419246');\n    u.searchParams.set('theme','boutique');\n    if(validRange()){\n      u.searchParams.set('checkin', ymd(s));\n      u.searchParams.set('checkout', ymd(e));\n      u.searchParams.set('adults', String(g.a));\n      u.searchParams.set('children', String(g.c));\n    }\n    try{ new URLSearchParams(location.search).forEach(function(v,k){ if(/^utm_/.test(k)) u.searchParams.set(k,v); }); }catch(err){}\n    return u.href;\n  }\n  function whenText(d, withYear){\n    var months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];\n    var days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];\n    var text=days[d.getDay()]+', '+months[d.getMonth()]+' '+d.getDate();\n    if(withYear) text+=', '+d.getFullYear();\n    return text;\n  }\n  function monthDay(d){\n    var months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];\n    return months[d.getMonth()]+' '+d.getDate();\n  }\n  function nightWord(n){\n    var words=['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen','Twenty','Twenty-one','Twenty-two','Twenty-three','Twenty-four','Twenty-five','Twenty-six','Twenty-seven','Twenty-eight','Twenty-nine','Thirty','Thirty-one'];\n    return (n>0 && n<words.length) ? words[n] : String(n);\n  }\n  function nightCount(a,b){\n    var ms=Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())-Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());\n    return Math.round(ms/86400000);\n  }\n  function paintWhen(){\n    var el=$('bh302-when'); if(!el) return;\n    if(s && e){\n      var end=monthDay(e);\n      if(s.getFullYear()!==e.getFullYear()) end+=', '+e.getFullYear();\n      el.textContent=nightWord(nightCount(s,e))+' Night Stay - '+monthDay(s)+' to '+end;\n    } else if(s) el.textContent=whenText(s, false);\n    else el.textContent='Select your dates';\n  }\n  function sub(){\n    var el=$('bh302-sub'); if(!el) return;\n    if(validRange()){\n      el.textContent='';\n    } else if(s){\n      el.textContent='Pick a checkout date after '+s.toLocaleDateString('en-US',{month:'short',day:'numeric'})+'.';\n    } else {\n      el.textContent='';\n    }\n  }\n  function paintGuests(){\n    var a=$('bh302-a'), c=$('bh302-c');\n    if(a) a.textContent=String(g.a);\n    if(c) c.textContent=String(g.c);\n    document.querySelectorAll('#bh-v302-dlg .bh302-step button').forEach(function(btn){\n      var k=btn.getAttribute('data-k'), v=+btn.getAttribute('data-v');\n      var nextA=g.a+(k==='a'?v:0), nextC=g.c+(k==='c'?v:0);\n      btn.disabled = nextA<1 || nextC<0 || (nextA+nextC)>MAX;\n      var word=k==='a'?'Adults':'Children';\n      var now=k==='a'?g.a:g.c;\n      btn.setAttribute('aria-label', (v<0?'Fewer ':'More ')+word+', '+now);\n    });\n  }\n  function monthCells(y, m){\n    var first=new Date(y,m,1), startDow=first.getDay();\n    var days=new Date(y,m+1,0).getDate();\n    var td=today();\n    var html='';\n    ['S','M','T','W','T','F','S'].forEach(function(d){ html+='<div class=\"bh302-dow\" aria-hidden=\"true\">'+d+'</div>'; });\n    var i, d;\n    for(i=0;i<startDow;i++) html+='<div class=\"bh302-d off\" aria-hidden=\"true\"></div>';\n    for(d=1;d<=days;d++){\n      var t=new Date(y,m,d), cls='bh302-d', label=t.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'});\n      var info=dayInfo(t);\n      if(t.getDay()===0 || t.getDay()===6) cls+=' wknd';\n      if(t<td) cls+=' past';\n      else if(info.state==='pending') cls+=' pending';\n      else if(info.state!=='open'){ var prevB=dayInfo(addDays(t,-1)); var prevStay=prevB.state==='blocked' && prevB.reason!=='availability_unknown' && prevB.reason!=='missing'; if(info.state==='blocked' && !info.closed_for_checkout && !prevStay) cls+=' turnover'; if(!(s && !e && canEnd(s,t))) cls+=' blocked'; if(info.state==='blocked' && info.reason!=='availability_unknown' && info.reason!=='missing'){ var cinP=dayInfo(addDays(t,-1)); var cinReal=cinP.state==='blocked' && cinP.reason!=='availability_unknown' && cinP.reason!=='missing'; if(!cinReal) cls+=' chin'; } if(cls.indexOf('turnover')<0){ var p1=dayInfo(addDays(t,-1)); var p2=dayInfo(addDays(t,-2)); var p2stay=p2.state==='blocked' && p2.reason!=='availability_unknown' && p2.reason!=='missing'; var p1real=p1.state==='blocked' && p1.reason!=='availability_unknown' && p1.reason!=='missing'; var p1turn=p1real && !p1.closed_for_checkout && !p2stay; var n1=dayInfo(addDays(t,1)); var n1real=n1.state==='blocked' && n1.reason!=='availability_unknown' && n1.reason!=='missing'; if(!p1real || p1turn || t.getDay()===0) cls+=' lead'; if(!n1real || t.getDay()===6) cls+=' tail'; } }\n      if(info.state==='open' && t>=td){ var prevD=dayInfo(addDays(t,-1)); if(prevD.state==='blocked' && prevD.reason!=='availability_unknown' && prevD.reason!=='missing') cls+=' depart'; }\n      if(s && t.getTime()===s.getTime()) cls+=' s';\n      if(e && t.getTime()===e.getTime()) cls+=' e';\n      if(s && e && t>s && t<e) cls+=' in';\n      if(s && e && t>=s && t<=e) cls+=' rng';\n      var tab=(t<td || cls.indexOf('blocked')>=0 || cls.indexOf('pending')>=0) ? '-1' : '0';\n      var price=(t>=td && cls.indexOf('blocked')<0 && cls.indexOf('turnover')<0 && cls.indexOf('depart')<0 && cls.indexOf('pending')<0 && cls.indexOf('past')<0) ? priceHtml(nightCents(t, info)) : '';\n      var minStay=(cls.indexOf('blocked')<0 && cls.indexOf('turnover')<0 && cls.indexOf('depart')<0 && cls.indexOf('past')<0 && cls.indexOf('pending')<0) ? stayMin(info) : null;\n      var minLabel=(minStay && minStay>=2) ? minStay : 0;\n      if(minLabel) label+=', minimum '+minLabel+' nights';\n      if(price) label+=', '+formatUsdFromCents(nightCents(t, info))+' per night';\n      if(cls.indexOf('turnover')>=0) label+=', arrival';\n      if(cls.indexOf('depart')>=0) label+=', departure';\n      html+='<div class=\"'+cls+'\" data-ymd=\"'+ymd(t)+'\" tabindex=\"'+tab+'\" role=\"button\" aria-label=\"'+label+'\" aria-disabled=\"'+(tab==='-1'?'true':'false')+'\"><span class=\"bh302-date\"><b>'+d+'</b></span>'+(minLabel?'<span class=\"bh302-min\">'+minLabel+' nt</span>':'')+(price?'<span class=\"bh302-price\">'+price+'</span>':'')+'</div>';\n    }\n    return html;\n  }\n  function fitPrices(){\n    var grid=$('bh302-grid');\n    if(!grid) return;\n    var prices=grid.querySelectorAll('.bh302-price');\n    for(var i=0;i<prices.length;i++){\n      var el=prices[i];\n      if(!el || !el.textContent) continue;\n      el.style.removeProperty('font-size');\n      el.style.removeProperty('letter-spacing');\n      var size=parseFloat(window.getComputedStyle(el).fontSize)||11;\n      var guard=24;\n      while(guard-- > 0 && size > 6.5 && el.scrollWidth > el.clientWidth + 0.5){\n        size -= 0.5;\n        el.style.setProperty('font-size', size.toFixed(1)+'px', 'important');\n        el.style.setProperty('letter-spacing', '-0.04em', 'important');\n      }\n    }\n  }\n  function paint(){\n    var box=dlg();\n    var focusYmd=null;\n    if(box && (box.open || box.hasAttribute('open')) && document.activeElement && box.contains(document.activeElement) && document.activeElement.getAttribute){\n      focusYmd=document.activeElement.getAttribute('data-ymd');\n    }\n    if(!view){ var t0=today(); view=new Date(t0.getFullYear(), t0.getMonth(), 1); }\n    loadMonth(view);\n    var month=$('bh302-month'), grid=$('bh302-grid');\n    if(month) month.textContent=view.toLocaleDateString('en-US',{month:'long',year:'numeric'});\n    if(grid) grid.innerHTML=monthCells(view.getFullYear(), view.getMonth());\n    fitPrices();\n    sub();\n    paintWhen();\n    paintGuests();\n    var go=$('bh302-go');\n    if(go) go.disabled=!validRange() || leaving;\n    if(s && e && !validRange()) showRangeProblem(s,e);\n    refreshQuote(false, true);\n    if(focusYmd && box && (box.open || box.hasAttribute('open'))){\n      var again=box.querySelector('.bh302-d[data-ymd=\"'+focusYmd+'\"]');\n      if(again && again.tabIndex>=0) focusEl(again);\n      else if(!box.contains(document.activeElement)) focusFirst();\n    }\n  }\n  function beginCheckin(t, info){\n    s=null; e=null;\n    if(canStart(t)){ s=t; hideMinPop(); setErr(''); return; }\n    if(info.state==='open' && info.closed_for_checkin){ showDayPop('Check-in not offered this day.'); return; }\n    hideMinPop();\n    setErr(info.state==='open' ? '' : 'That date is not available.');\n  }\n  function pick(t){\n    t=day(t);\n    if(t<today()) return;\n    var info=dayInfo(t);\n    if(info.state==='pending'){ setErr('Checking availability…'); return; }\n    if(s && !e && t>s && canEnd(s,t)){\n      e=t; hideMinPop(); setErr(''); paint(); return;\n    }\n    if(s && !e && t>s){\n      var nights=Math.round((t-s)/864e5);\n      var need=stayMin(dayInfo(s));\n      var endOpen=info.state==='open' && !info.closed_for_checkout;\n      if(need && nights<need && endOpen){\n        showMinPop(need);\n        s=null; e=null;\n        if(canStart(t)) s=t;\n        paint();\n        return;\n      }\n      var maxStay=dayInfo(s).max_stay;\n      if(typeof maxStay==='number' && isFinite(maxStay) && nights>maxStay && !info.closed_for_checkout && info.state!=='pending' && stayNightsOpen(s,t)){\n        showDayPop('Maximum '+maxStay+' nights.');\n        s=null; e=null;\n        if(canStart(t)) s=t;\n        paint();\n        return;\n      }\n      if(info.state==='open' && info.closed_for_checkout){\n        showDayPop('Check-out not offered this day.');\n        paint();\n        return;\n      }\n    }\n    beginCheckin(t, info);\n    paint();\n  }\n\n  function focusEl(el){\n    if(!el || typeof el.focus!=='function') return;\n    try{ el.focus({preventScroll:true}); }catch(err){ try{ el.focus(); }catch(e2){} }\n  }\n  function isTabbable(el){\n    if(!el || el.disabled) return false;\n    if(el.getAttribute('aria-hidden')==='true') return false;\n    if(el.closest && el.closest('[hidden]')) return false;\n    if(el.tabIndex<0) return false;\n    var s=window.getComputedStyle(el);\n    if(s.display==='none' || s.visibility==='hidden') return false;\n    if(!el.getClientRects().length) return false;\n    return true;\n  }\n  function focusables(root){\n    if(!root) return [];\n    var sel='a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex=\"-1\"])';\n    return Array.prototype.filter.call(root.querySelectorAll(sel), isTabbable);\n  }\n  function focusFirst(){\n    var d=dlg(); if(!d) return;\n    var list=focusables(d);\n    focusEl(list[0] || d);\n  }\n  function restoreOpener(){\n    var d=dlg();\n    var back=lastFocus;\n    if(!back || !document.contains(back) || (d && d.contains(back)) || typeof back.focus!=='function'){\n      back=document.getElementById('header-reserve');\n    }\n    focusEl(back);\n  }\n  function openDlg(from){\n    lastFocus=from||document.activeElement;\n    fromQuery();\n    avCache={};\n    if(!view){\n      var base=s||today();\n      view=new Date(base.getFullYear(), base.getMonth(), 1);\n    }\n    warmBookingOrigin();\n    setErr('');\n    loadMonth(view);\n    paint();\n    var d=dlg(); if(!d) return;\n    if(typeof d.showModal==='function') d.showModal();\n    else { d.setAttribute('open',''); d.setAttribute('aria-modal','true'); }\n    focusFirst();\n    queueMicrotask(function(){\n      if(!d.open && !d.hasAttribute('open')) return;\n      var list=focusables(d);\n      if(list.length && document.activeElement!==list[0]) focusEl(list[0]);\n    });\n  }\n  function closeDlg(){\n    var d=dlg(); if(!d) return;\n    var was=!!(d.open || d.hasAttribute('open'));\n    if(!was) return;\n    if(typeof d.close==='function') d.close();\n    else d.removeAttribute('open');\n    clearTimeout(hoverTimer);\n    stopQuoteTimers();\n    clearPreparedCheckout();\n    setErr('');\n    restoreOpener();\n    setTimeout(function(){ if(!d.open) restoreOpener(); }, 0);\n  }\n  function isOpen(){ var d=dlg(); return !!(d && (d.open || d.hasAttribute('open'))); }\n  function checkoutUrl(view){\n    var u=new URL('https://booking.hospitable.com/book/74e2ebe3/1419246/'+encodeURIComponent(view.quote_id));\n    u.searchParams.set('theme','boutique');\n    try{ new URLSearchParams(location.search).forEach(function(v,k){ if(/^utm_/.test(k)) u.searchParams.set(k,v); }); }catch(err){}\n    return u.href;\n  }\n  function setGoBusy(busy){\n    var go=$('bh302-go'); if(!go) return;\n    leaving=!!busy;\n    if(busy){ go.disabled=true; go.setAttribute('aria-busy','true'); go.textContent='Opening checkout\\u2026'; }\n    else { go.removeAttribute('aria-busy'); go.textContent='Continue'; go.disabled=!validRange(); }\n  }\n  function confirm(){\n    if(!validRange()){\n      showRangeProblem(s,e);\n      return;\n    }\n    var key=currentKey();\n    setGoBusy(true);\n    if(quote.key===key && quote.view && Date.now()-quote.at<HANDOFF_MAX_MS){ navigateTo(quote.url || checkoutUrl(quote.view)); return; }\n    if(quote.timer && quote.key===key){\n      clearTimeout(quote.timer); quote.timer=0;\n      fetchQuote(key, quote.seq);\n    }\n    if(quote.flight && quote.flight.key===key){\n      quote.flight.promise.then(function(view){\n        navigateTo((view && currentKey()===key) ? (quote.url || checkoutUrl(view)) : bookPath());\n      });\n      return;\n    }\n    navigateTo(bookPath());\n  }\n  function onCta(ev){\n    var t=ev.target && ev.target.closest && ev.target.closest(SEL);\n    if(!t) return;\n    if(ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey||ev.button===1) return;\n    ev.preventDefault();\n    ev.stopImmediatePropagation();\n    openDlg(t);\n  }\n  function scrubBoxes(){\n    ['bp67','bp69-pop'].forEach(function(id){ var el=$(id); if(el&&el.parentNode) el.parentNode.removeChild(el); });\n    document.querySelectorAll('.bp69-bar,.bp69-scrim,.bp69-live,#bp67-gp').forEach(function(el){ if(el&&el.parentNode) el.parentNode.removeChild(el); });\n    var book=$('book');\n    if(book){ book.setAttribute('hidden',''); book.setAttribute('aria-hidden','true'); }\n  }\n  function bindDlg(){\n    var d=dlg(); if(!d || d.dataset.bh303) return;\n    d.dataset.bh303='1';\n    $('bh302-x').addEventListener('click', closeDlg);\n    $('bh302-clear').addEventListener('click', function(){ s=null; e=null; setErr(''); paint(); });\n    var goBtn=$('bh302-go');\n    goBtn.addEventListener('click', confirm);\n    goBtn.addEventListener('pointerenter', function(){ warmBookingOrigin(); if(quote.view) prepareCheckout(quote.view); }, {passive:true});\n    goBtn.addEventListener('pointerdown', function(){ warmBookingOrigin(); if(quote.view) prepareCheckout(quote.view); if(quote.timer && quote.key===currentKey()){ clearTimeout(quote.timer); quote.timer=0; fetchQuote(quote.key, quote.seq); } }, {passive:true});\n    goBtn.addEventListener('focus', function(){ warmBookingOrigin(); if(quote.view) prepareCheckout(quote.view); });\n    $('bh302-prev').addEventListener('click', function(){ view=new Date(view.getFullYear(), view.getMonth()-1, 1); setErr(''); paint(); });\n    $('bh302-next').addEventListener('click', function(){ view=new Date(view.getFullYear(), view.getMonth()+1, 1); setErr(''); paint(); });\n    var calEl=d.querySelector('.bh302-cal');\n    calEl.addEventListener('pointerdown', function(ev){\n      var cell=ev.target.closest('.bh302-d[data-ymd]');\n      if(!cell || cell.classList.contains('past') || cell.classList.contains('off') || cell.classList.contains('blocked') || cell.classList.contains('pending')) return;\n      var t=parseYmd(cell.getAttribute('data-ymd')); if(t) speculateCheckout(t);\n    }, {passive:true});\n    calEl.addEventListener('pointerover', function(ev){\n      clearTimeout(hoverTimer);\n      if(!s || e) return;\n      var cell=ev.target.closest('.bh302-d[data-ymd]');\n      if(!cell || cell.classList.contains('past') || cell.classList.contains('off') || cell.classList.contains('blocked') || cell.classList.contains('pending')) return;\n      var t=parseYmd(cell.getAttribute('data-ymd'));\n      if(t && t>s) hoverTimer=setTimeout(function(){ speculateCheckout(t); }, 140);\n    }, {passive:true});\n    calEl.addEventListener('pointerleave', function(){ clearTimeout(hoverTimer); }, {passive:true});\n    calEl.addEventListener('click', function(ev){\n      clearTimeout(hoverTimer);\n      var cell=ev.target.closest('.bh302-d[data-ymd]');\n      if(!cell || cell.classList.contains('past') || cell.classList.contains('off') || cell.classList.contains('blocked') || cell.classList.contains('pending')) return;\n      var t=parseYmd(cell.getAttribute('data-ymd')); if(t) pick(t);\n    });\n    d.querySelector('.bh302-cal').addEventListener('keydown', function(ev){\n      if(ev.key!=='Enter' && ev.key!==' ') return;\n      var cell=ev.target.closest('.bh302-d[data-ymd]');\n      if(!cell) return;\n      ev.preventDefault();\n      var t=parseYmd(cell.getAttribute('data-ymd')); if(t) pick(t);\n    });\n    d.addEventListener('click', function(ev){\n      var k=ev.target.getAttribute && ev.target.getAttribute('data-k');\n      if(!k) return;\n      var v=+ev.target.getAttribute('data-v');\n      if(k==='a') g.a=Math.max(1, Math.min(MAX-g.c, g.a+v));\n      if(k==='c') g.c=Math.max(0, Math.min(MAX-g.a, g.c+v));\n      paintGuests();\n      refreshQuote();\n    });\n    d.addEventListener('cancel', function(ev){ ev.preventDefault(); closeDlg(); });\n    document.addEventListener('keydown', function(ev){\n      var box=dlg();\n      if(!box || !box.open) return;\n      if(ev.key==='Escape'){\n        ev.preventDefault();\n        ev.stopPropagation();\n        closeDlg();\n        return;\n      }\n      if(ev.key!=='Tab') return;\n      var list=focusables(box);\n      if(!list.length){ ev.preventDefault(); return; }\n      var first=list[0], last=list[list.length-1], active=document.activeElement;\n      var inside=!!(active && (active===box || box.contains(active)));\n      if(ev.shiftKey){\n        if(!inside || active===first){ ev.preventDefault(); focusEl(last); }\n      } else if(!inside || active===last){\n        ev.preventDefault();\n        focusEl(first);\n      }\n    }, true);\n    /* bh-v305-outside-click */\n    d.addEventListener('pointerdown', function(ev){\n      if(ev.target === d){ ev.preventDefault(); closeDlg(); }\n    });\n  }\n  function init(){\n    scrubBoxes();\n    if(!dlg()){\n      var wrap=document.createElement('div');\n      /* dialog is injected with this script in the rewrite */\n    }\n    bindDlg();\n    bindPolicy();\n    document.querySelectorAll(SEL).forEach(function(a){ if(a && a.tagName==='A') a.href='/book'; });\n  }\n  document.addEventListener('click', onCta, true);\n  function onCtaWarm(ev){\n    var t=ev.target && ev.target.closest && ev.target.closest(SEL);\n    if(t) warmBookingOrigin();\n  }\n  document.addEventListener('pointerenter', onCtaWarm, true);\n  document.addEventListener('focusin', onCtaWarm, true);\n  window.addEventListener('pageshow', function(){ setGoBusy(false); });\n  if(document.body) init();\n  else document.addEventListener('DOMContentLoaded', init);\n})();\n\n</script>\n";
const V306_PHONE_TYPE = "<style id=\"bh-v306-phone-type\">\n#bh-v302-dlg::backdrop{background:transparent!important}\n#bh-v302-dlg .bh302-scrim{display:none}\n#bh-v302-dlg[open] .bh302-scrim{display:block;position:fixed;inset:0;z-index:0;background:rgba(0,0,0,.65)}\n#bh-v302-dlg > :not(.bh302-scrim){position:relative;z-index:1}\n@media (max-width:599px){\n  #bh-v302-dlg[open]{\n    top:var(--nav-h,76px)!important;right:0!important;left:0!important;bottom:0!important;height:calc(100dvh - var(--nav-h,76px))!important;\n    width:100%!important;max-width:none!important;margin:0!important;\n    max-height:none!important;border-radius:0!important;overflow:auto!important;\n    padding-bottom:env(safe-area-inset-bottom,0px)!important;\n  }\n  html body .eyebrow{font-size:17px!important;line-height:1.45!important;letter-spacing:.12em!important}\n  html body #house .h-stat,html body #house .h-stat span{font-size:15px!important;line-height:1.45!important;letter-spacing:.045em!important}\n  html body #gallery .shot .lbl,html body #gallery-bedrooms .shot .lbl,html body #gallery-baths .shot .lbl,html body #gallery-details .shot .lbl,html body .around .bh-area-mosaic .shot .lbl{font-size:15px!important;line-height:1.35!important;letter-spacing:.08em!important;padding:1.6rem .7rem .7rem!important}\n  html body .hero .hero-inner p.hero-lede{font-size:17px!important;line-height:1.5!important}\n  html body .contact label,html body form label{font-size:17px!important;line-height:1.4!important}\n  html body .rc-track .review blockquote,html body .rc-track .review blockquote p{line-height:1.65!important}\n  html body .faq-item + .faq-item{margin-top:1.15rem!important}\n  #bh-v302-dlg .bh302-t{font-size:18px!important;line-height:1.35!important}\n  #bh-v302-dlg .bh302-s{font-size:17px!important;line-height:1.45!important}\n  #bh-v302-dlg .bh302-dow{font-size:13px!important;line-height:14px!important;height:14px!important;font-weight:440!important;letter-spacing:1px!important;-webkit-font-smoothing:subpixel-antialiased!important;-moz-osx-font-smoothing:auto!important;text-rendering:optimizeSpeed!important;font-synthesis:none!important;font-kerning:none!important;transform:none!important;filter:none!important}\n  #bh-v302-dlg .bh302-nav b{font-size:20px!important;line-height:1.5!important;padding:4px 0!important}\n  #bh-v302-dlg .bh302-st > div > span,\n  #bh-v302-dlg .bh302-cap,\n  #bh-v302-dlg .bh302-qrow,\n  #bh-v302-dlg .bh302-qrow span,\n  #bh-v302-dlg .bh302-policy,\n  #bh-v302-dlg .bh302-policy .bh302-policy-more{font-size:18px!important;font-weight:400!important;line-height:1.35!important;letter-spacing:0!important}\n  #bh-v302-dlg .bh302-qrow.is-total,#bh-v302-dlg .bh302-qrow.is-total span{font-weight:400!important;color:#E0A818!important;-webkit-text-fill-color:#E0A818!important}\n  #bh-v302-dlg .bh302-st small{font-size:13px!important;line-height:1.3!important}\n  #bh-v302-dlg .bh302-confirm,#bh-v302-dlg .bh302-clear{font-size:17px!important;line-height:1.2!important}\n  #bh-v302-dlg .bh302-h{padding-bottom:0!important}\n  #bh-v302-dlg .bh302-nav{margin-bottom:4px!important;padding:0!important}\n  #bh-v302-dlg .bh302-guests{gap:10px!important;padding-top:8px!important}\n  #bh-v302-dlg .bh302-cal{padding:4px 14px 4px!important}\n  #bh-v302-dlg .bh302-date,#bh-v302-dlg .bh302-date b{font-size:13px!important;line-height:13px!important;font-weight:440!important;-webkit-font-smoothing:subpixel-antialiased!important;-moz-osx-font-smoothing:auto!important;text-rendering:optimizeSpeed!important;font-synthesis:none!important;font-kerning:none!important;transform:none!important;filter:none!important}\n  #bh-v302-dlg .bh302-min{font-size:calc(9px * 1.15)!important;line-height:calc(10px * 1.15)!important}#bh-v302-dlg .bh302-minpop{font-size:9px!important;line-height:14px!important}#bh-v302-dlg .bh302-minpop.bh302-daynote{font-size:9px!important;line-height:9px!important}#bh-v302-dlg .bh302-price{font-size:10.35px!important;line-height:10.35px!important;font-weight:586!important;font-variation-settings:\"wght\" 586!important;color:#000!important;-webkit-text-fill-color:#000!important;letter-spacing:0!important;-webkit-font-smoothing:subpixel-antialiased!important;-moz-osx-font-smoothing:auto!important;text-rendering:optimizeSpeed!important;font-synthesis:none!important;font-kerning:none!important;transform:none!important;filter:none!important}\n  #bh-v302-dlg .bh302-g{gap:4px!important}\n  #bh-v302-dlg .bh302-d{padding:8px 6px!important}\n  html body nav .nav-end > .bh-tmenu > summary{font-size:calc(9.92px * 1.15)!important}\n  html body nav .nav-end .bh-ev-trigger .bh-ev-label{font-size:calc(9.984px * 1.15)!important}\n  html body nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:calc(11.981px * 1.15)!important}\n}\n@media (min-width:390px) and (max-width:599px){\n  html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){font-size:calc(1.15 * clamp(8.333px, calc(((75.94px + clamp(-7.7px, 100vw - 393.7px, 19px)) - 14px) / 5.35), 10.833px))!important}\n}\n@media (min-width:375px) and (max-width:389px){\n  html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){font-size:calc(1.15 * clamp(8.333px, calc(((75.94px + clamp(-7.7px, 100vw - 378.2px, 19px)) - 14px) / 5.35), 10.833px))!important}\n}\n@media (min-width:360px) and (max-width:374px){\n  html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){font-size:calc(1.15 * clamp(8.333px, calc(((64.69px + clamp(-7.7px, 100vw - 363px, 16.2px)) - 10px) / 5.35), 10.833px))!important}\n}\n@media (min-width:321px) and (max-width:359px){\n  html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){font-size:calc(1.15 * clamp(8.333px, calc(((51.53px + clamp(-7.7px, 0.55 * 100vw - 190.25px, 12.9px)) - 4px) / 5.35), 10.833px))!important}\n}\n@media (max-width:320px){\n  html body nav .nav-end .bh-ev-trigger .bh-ev-label{font-size:calc(8.832px * 1.15)!important}\n  html body nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:calc(10.598px * 1.15)!important}\n  html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){font-size:calc(1.15 * clamp(8.333px, calc((49.4px - 6px) / 5.35), 10.833px))!important}\n}\n</style>\n<script id=\"bh-v306-phone-scrim\">\n(function(){\n  function arm(){\n    var d=document.getElementById('bh-v302-dlg');\n    if(!d || d.querySelector('.bh302-scrim')) return;\n    var s=document.createElement('div');\n    s.className='bh302-scrim';\n    s.id='bh302-scrim';\n    d.insertBefore(s, d.firstChild);\n    s.addEventListener('click', function(){\n      var x=document.getElementById('bh302-x');\n      if(x) x.click();\n    });\n  }\n  if(document.body) arm();\n  else document.addEventListener('DOMContentLoaded', arm);\n})();\n</script>";
const V308_RESERVE_LEGIBLE = "<style id=\"bh-v308-reserve-legible\">\n/* bh-v308-reserve-legible: crisp whole-pixel Reserve dialog type. Calendar night prices\n   may go under 14px so four-digit amounts with cents ($1,034.80) stay on one line.\n   The doubled id outranks earlier dialog rules. */\n#bh-v302-dlg#bh-v302-dlg,#bh-v302-dlg#bh-v302-dlg *{-webkit-font-smoothing:antialiased!important;-moz-osx-font-smoothing:grayscale!important;text-rendering:optimizeLegibility!important;font-kerning:normal!important;font-synthesis:none!important;transform:none!important;filter:none!important;text-shadow:none!important}\n#bh-v302-dlg#bh-v302-dlg [hidden]{display:none!important}\n#bh-v302-dlg#bh-v302-dlg{font-size:16px!important}\n@media (min-width:821px){#bh-v302-dlg#bh-v302-dlg{max-width:480px}}\n#bh-v302-dlg#bh-v302-dlg .bh302-h{padding:6px 12px 0 14px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-x{font-size:28px!important;line-height:1!important;min-width:44px;min-height:44px}\n#bh-v302-dlg#bh-v302-dlg .bh302-minpop,#bh-v302-dlg#bh-v302-dlg .bh302-minpop.bh302-daynote{font-size:15px!important;line-height:20px!important;margin:0 16px 4px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-cal{padding:2px 12px 6px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-nav{margin:0 0 8px!important;padding:0!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-nav b{font-size:18px!important;line-height:22px!important;padding:0!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-nav button{width:40px;height:40px;font-size:22px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-g{gap:3px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-dow{font-size:14px!important;line-height:14px!important;height:14px!important;letter-spacing:.04em!important;font-weight:440!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-d{aspect-ratio:auto!important;min-height:56px;padding:4px 2px!important;display:flex!important;flex-direction:column!important;justify-content:flex-start!important;gap:1px}\n#bh-v302-dlg#bh-v302-dlg .bh302-d.off{min-height:0;border:0}\n#bh-v302-dlg#bh-v302-dlg .bh302-date,#bh-v302-dlg#bh-v302-dlg .bh302-date b{font-size:15px!important;line-height:15px!important;font-weight:440!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-min{position:absolute!important;top:3px!important;right:3px!important;left:auto!important;width:auto!important;display:block;font-size:11px!important;line-height:12px!important;font-weight:440!important;opacity:1;pointer-events:none}\n#bh-v302-dlg#bh-v302-dlg .bh302-price{display:block!important;width:100%!important;box-sizing:border-box!important;font-size:11px!important;line-height:12px!important;margin-top:auto!important;text-align:right!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important;max-width:100%!important;overflow-wrap:normal!important;word-break:keep-all!important;word-wrap:normal!important;hyphens:none!important;letter-spacing:-0.02em!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-price .bh302-amt,#bh-v302-dlg#bh-v302-dlg .bh302-price .bh302-cur,#bh-v302-dlg#bh-v302-dlg .bh302-price .bh302-cents{display:inline!important;white-space:nowrap!important;float:none!important;max-width:none!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-d.s .bh302-price,#bh-v302-dlg#bh-v302-dlg .bh302-d.e .bh302-price,#bh-v302-dlg#bh-v302-dlg .bh302-d.in .bh302-price,#bh-v302-dlg#bh-v302-dlg .bh302-d.rng .bh302-price{color:#000!important;-webkit-text-fill-color:#000!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-err{font-size:15px!important;line-height:20px!important;margin:4px 16px 0!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-err:empty{margin:0!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-guests{gap:10px!important;padding:12px 14px 0!important;margin:0!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-st > div > span,#bh-v302-dlg#bh-v302-dlg .bh302-cap{font-size:16px!important;line-height:22px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-age{font-size:15px!important;white-space:nowrap}\n#bh-v302-dlg#bh-v302-dlg .bh302-step{gap:12px}\n#bh-v302-dlg#bh-v302-dlg .bh302-step button{width:40px;height:40px;font-size:20px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-step b{font-size:17px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-meta{gap:12px!important;padding:14px 14px 0!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-quote{position:relative;overflow:hidden;gap:8px!important;padding-top:16px;border-top:1px solid rgba(242,237,228,.24)}\n@keyframes bh302-qbar{0%{background-position:100% 0}100%{background-position:-100% 0}}\n#bh-v302-dlg#bh-v302-dlg .bh302-quote[aria-busy=\"true\"]{min-height:6px}\n#bh-v302-dlg#bh-v302-dlg .bh302-quote[aria-busy=\"true\"]:empty{padding-top:0;border-top-color:transparent}\n#bh-v302-dlg#bh-v302-dlg .bh302-quote[aria-busy=\"true\"]::before{content:\"\";position:absolute;top:0;left:0;right:0;height:2px;border-radius:2px;background:linear-gradient(90deg,rgba(230,193,74,.14) 0%,rgba(230,193,74,.92) 50%,rgba(230,193,74,.14) 100%);background-size:200% 100%;animation:bh302-qbar 2.4s linear infinite;pointer-events:none}\n@media (prefers-reduced-motion:reduce){#bh-v302-dlg#bh-v302-dlg .bh302-quote[aria-busy=\"true\"]::before{animation:none;background:rgba(230,193,74,.65)}}\n#bh-v302-dlg#bh-v302-dlg .bh302-qrow,#bh-v302-dlg#bh-v302-dlg .bh302-qrow span{font-size:16px!important;line-height:22px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-qrow span:first-child{white-space:normal!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-qrow.is-total{margin-top:4px!important;padding-top:10px;border-top:1px solid rgba(242,237,228,.24)}\n#bh-v302-dlg#bh-v302-dlg .bh302-qrow.is-total,#bh-v302-dlg#bh-v302-dlg .bh302-qrow.is-total span{font-size:18px!important;line-height:24px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-qrow.bh302-deposit,#bh-v302-dlg#bh-v302-dlg .bh302-qrow.bh302-deposit span{font-size:14px!important;line-height:20px!important;color:#B4AEA3!important;margin:0!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-qstatus{margin:0;font-size:15px!important;line-height:22px!important;color:#DCD8D0}\n#bh-v302-dlg#bh-v302-dlg .bh302-policy{margin:0 0 4px!important}\n#bh-v302-dlg#bh-v302-dlg .bh302-policy,#bh-v302-dlg#bh-v302-dlg .bh302-policy .bh302-policy-more{font-size:16px!important;line-height:22px!important}\n#bh-v302-dlg#bh-v302-dlg > .bh302-f{position:sticky!important;bottom:0!important;gap:12px!important;margin-top:16px!important;padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px))!important;border-top:1px solid rgba(242,237,228,.16);z-index:2}\n#bh-v302-dlg#bh-v302-dlg .bh302-confirm,#bh-v302-dlg#bh-v302-dlg .bh302-clear{font-size:15px!important;line-height:20px!important;min-height:48px;padding:12px 16px!important}\n@media (max-width:820px){\n  #bh-v302-dlg#bh-v302-dlg .bh302-cur,#bh-v302-dlg#bh-v302-dlg .bh302-price .bh302-cur{display:none!important}\n}\n@media (max-width:599px){\n  #bh-v302-dlg#bh-v302-dlg .bh302-cal{padding:2px 4px 4px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-g{gap:2px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-d{padding:3px 1px!important;min-height:52px}\n  #bh-v302-dlg#bh-v302-dlg .bh302-price{font-size:8px!important;line-height:9px!important;letter-spacing:-0.035em!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-h{padding:6px 10px 0 12px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-nav{margin:0 0 6px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-guests{padding:10px 12px 0!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-meta{padding:12px 12px 0!important}\n}\n@media (max-width:399px){\n  #bh-v302-dlg#bh-v302-dlg .bh302-cal{padding:2px 3px 4px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-g{gap:1px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-d{padding:3px 1px!important;min-height:50px}\n  #bh-v302-dlg#bh-v302-dlg .bh302-price{font-size:7.5px!important;line-height:9px!important;letter-spacing:-0.04em!important}\n}\n@media (max-width:359px){\n  #bh-v302-dlg#bh-v302-dlg .bh302-cal{padding:2px 2px 4px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-g{gap:1px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-d{padding:2px 0!important;min-height:48px}\n  #bh-v302-dlg#bh-v302-dlg .bh302-price{font-size:7px!important;line-height:8px!important;letter-spacing:-0.045em!important}\n}\n@media (min-width:600px) and (max-width:820px){\n  #bh-v302-dlg#bh-v302-dlg[open]{height:calc(100dvh - var(--nav-h,76px) - 8px)!important;max-height:none!important;overflow:auto!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-h,#bh-v302-dlg#bh-v302-dlg .bh302-cal,#bh-v302-dlg#bh-v302-dlg .bh302-guests,#bh-v302-dlg#bh-v302-dlg .bh302-meta,#bh-v302-dlg#bh-v302-dlg .bh302-f{padding-left:max(16px,calc((100% - 560px)/2))!important;padding-right:max(16px,calc((100% - 560px)/2))!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-minpop,#bh-v302-dlg#bh-v302-dlg .bh302-err{margin-left:max(16px,calc((100% - 560px)/2))!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-cal{padding:2px 12px 6px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-d{min-height:58px;padding:4px 3px!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-price{font-size:11px!important;line-height:12px!important;letter-spacing:-0.02em!important}\n  #bh-v302-dlg#bh-v302-dlg .bh302-nav{margin:0 0 8px!important}\n}\n@media (min-width:821px){\n  #bh-v302-dlg#bh-v302-dlg .bh302-price{font-size:10.5px!important;line-height:12px!important;letter-spacing:-0.02em!important}\n}\n#bh-v302-dlg#bh-v302-dlg .bh302-min,#bh-v302-dlg#bh-v302-dlg .bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-qrow span.bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-minpop.bh302-nights{font-size:11px!important;line-height:12px!important}\n@media (max-width:599px){#bh-v302-dlg#bh-v302-dlg .bh302-min,#bh-v302-dlg#bh-v302-dlg .bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-qrow span.bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-minpop.bh302-nights{font-size:8px!important;line-height:9px!important}}\n@media (max-width:399px){#bh-v302-dlg#bh-v302-dlg .bh302-min,#bh-v302-dlg#bh-v302-dlg .bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-qrow span.bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-minpop.bh302-nights{font-size:7.5px!important;line-height:9px!important}}\n@media (max-width:359px){#bh-v302-dlg#bh-v302-dlg .bh302-min,#bh-v302-dlg#bh-v302-dlg .bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-qrow span.bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-minpop.bh302-nights{font-size:7px!important;line-height:8px!important}}\n@media (min-width:600px) and (max-width:820px){#bh-v302-dlg#bh-v302-dlg .bh302-min,#bh-v302-dlg#bh-v302-dlg .bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-qrow span.bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-minpop.bh302-nights{font-size:11px!important;line-height:12px!important}}\n@media (min-width:821px){#bh-v302-dlg#bh-v302-dlg .bh302-min,#bh-v302-dlg#bh-v302-dlg .bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-qrow span.bh302-nights,#bh-v302-dlg#bh-v302-dlg .bh302-minpop.bh302-nights{font-size:10.5px!important;line-height:12px!important}}\n</style>";

const FAQ_COLUMN_STYLE = "<style id=\"bh-faq-balance\">@media (min-width:768px){#faq .faq-list{grid-template-rows:repeat(4,auto);grid-auto-flow:column}#faq .faq-list>.faq-item:nth-child(1){order:5}#faq .faq-list>.faq-item:nth-child(2){order:6}#faq .faq-list>.faq-item:nth-child(3){order:1;border-top:1px solid var(--border)}#faq .faq-list>.faq-item:nth-child(4){order:7}#faq .faq-list>.faq-item:nth-child(5){order:4;border-top:0}#faq .faq-list>.faq-item:nth-child(6){order:2}#faq .faq-list>.faq-item:nth-child(7){order:3}}</style>";


function applyWinterFestivals(html) {
  const lighting = '<li><strong style="color:var(--cream);font-weight:400">Lighting of Breckenridge</strong> — early December, with Santas racing down Main Street and the whole town lit up.</li>';
  const ullr = '<li><strong style="color:var(--cream);font-weight:400">Ullr Fest &amp; Snow Sculptures</strong> — Ullr\u2019s Main Street parade in December, giant snow sculptures in late January.</li>';
  const pair = lighting + "\n              " + ullr;
  if (!html.includes(pair)) return html;
  const rows = [
    ["https://gobreck.com/event/lighting-breckenridge-race-santas/", "Lighting of Breckenridge", "December 5"],
    ["https://gobreck.com/event/ullr-fest/", "Ullr Fest", "December 17\u201319"],
    ["https://gobreck.com/event/new-years-eve-in-breckenridge/", "New Year\u2019s Eve", "December 31"],
    ["https://gobreck.com/event/international-snow-sculpture-championships/", "International Snow Sculpture Championships", "starting January 23"]
  ];
  const next = rows.map(function (row) {
    return '<li><strong style="color:var(--cream);font-weight:400"><a href="' + row[0] + '" target="_blank" rel="noopener noreferrer">' + row[1] + "</a></strong> — " + row[2] + ".</li>";
  }).join("\n              ");
  return html.replace(pair, next);
}

function balanceFaq(html) {
  const pets = /<article class="faq-item">\s*<h3>Are pets allowed\?<\/h3>[\s\S]*?<\/article>\s*/g;
  let next = html.replace(pets, "");
  if (next.includes("Are pets allowed?")) return html;
  const expected = [
    "What are check-in and check-out?",
    "How far is town and the lifts?",
    "Do I need 4WD or AWD in winter?",
    "What\u2019s the drive from Denver (DIA)?",
    "Do you have Wi-Fi?",
    "Cancellation Policy",
    "After you book \u2014 and questions before?"
  ];
  const listMatch = next.match(/<div class="faq-list">([\s\S]*?)<\/div>/);
  if (!listMatch) return next;
  const heads = Array.from(listMatch[1].matchAll(/<h3>([\s\S]*?)<\/h3>/g)).map(function (m) { return m[1].trim(); });
  if (heads.length !== expected.length || expected.some(function (h, i) { return heads[i] !== h; })) return next;
  if (!next.includes('id="bh-faq-balance"') && next.includes("</head>")) {
    next = next.replace("</head>", FAQ_COLUMN_STYLE + "</head>");
  }
  return next;
}

function dedupeReviewTrack(html) {
  const track = html.indexOf('id="rc-track"');
  const controls = track < 0 ? -1 : html.indexOf('class="rc-controls"', track);
  if (track < 0 || controls < 0) return html;
  const section = html.slice(track, controls);
  const seen = new Set();
  const next = section.replace(/<article class="review">[\s\S]*?<\/article>\s*/g, function (article) {
    const paras = Array.from(article.matchAll(/<p>([\s\S]*?)<\/p>/g)).map(function (m) {
      return m[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    });
    const key = paras.join("\n").toLowerCase();
    if (!key || seen.has(key)) return "";
    seen.add(key);
    return article;
  });
  if (next === section) return html;
  return html.slice(0, track) + next + html.slice(controls);
}

async function maybeRewriteHtml(request, env, res) {
  const url = new URL(request.url);
  const path = url.pathname;
  const ct = res.headers.get("content-type") || "";
  const isHtml =
    ct.includes("text/html") ||
    path === "/" ||
    path === "/index.html" ||
    path.endsWith(".html");
  if (!isHtml || !res.ok) return null;
  let html = await res.text();
  let changed = false;
  if (isLiveHomepage(request)) {
    if (html.includes("<title>" + LIVE_TITLE_FROM + "</title>")) {
      html = html.replace("<title>" + LIVE_TITLE_FROM + "</title>", "<title>" + LIVE_TITLE + "</title>");
      changed = true;
    }
    const robotsRe = /<meta\s+name=["']robots["']\s+content=["']noindex,\s*nofollow["']\s*\/?>\s*/i;
    if (robotsRe.test(html)) {
      html = html.replace(robotsRe, "");
      changed = true;
    }
  }
  if (html.includes("flyover-") && html.includes(CACHE_BUSTER_FROM)) {
    html = html
      .replaceAll(`flyover-480-text.mp4?${CACHE_BUSTER_FROM}`, `flyover-480-text.mp4?${CACHE_BUSTER_TO}`)
      .replaceAll(`flyover-720-text.mp4?${CACHE_BUSTER_FROM}`, `flyover-720-text.mp4?${CACHE_BUSTER_TO}`)
      .replaceAll(`flyover-1080-text.mp4?${CACHE_BUSTER_FROM}`, `flyover-1080-text.mp4?${CACHE_BUSTER_TO}`);
    changed = true;
  }
  if (!html.includes(TEXT_CRISPNESS_MARK)) {
    const tag = "<style id=\"bh-text-crisp\">\n" + TEXT_CRISPNESS_CSS + "\n</style>";
    if (html.includes("</head>")) {
      html = html.replace("</head>", tag + "</head>");
      changed = true;
    }
  }
  // Also bump body font-weight 300 → 400 if still present in base CSS
  if (html.includes("line-height: 1.6;\n      font-weight: 300;")) {
    html = html.replace("line-height: 1.6;\n      font-weight: 300;", "line-height: 1.6;\n      font-weight: 400;");
    changed = true;
  } else if (html.includes("line-height: 1.6;\r\n      font-weight: 300;")) {
    html = html.replace("line-height: 1.6;\r\n      font-weight: 300;", "line-height: 1.6;\r\n      font-weight: 400;");
    changed = true;
  } else if (html.includes("font-weight: 300;") && html.includes("font-family: \"Jost\"")) {
    // fallback: first body font-weight 300 only via targeted replace already handled; leave
  }
    if (!html.includes(NAV_TALLER_MARK)) {
    const tag = "<style id=\"bh-nav-taller\">\n" + NAV_TALLER_CSS + "\n</style>";
    if (html.includes("</head>")) {
      html = html.replace("</head>", tag + "</head>");
      changed = true;
    }
  }
  if (!html.includes(NAV_WORDMARK_LG_MARK)) {
    const tag = "<style id=\"bh-nav-wordmark-lg\">\n" + NAV_WORDMARK_LG_CSS + "\n</style>";
    if (html.includes("</head>")) {
      html = html.replace("</head>", tag + "</head>");
      changed = true;
    }
  }
// Swap header logo mark to caller crop (graphic only, no baked-in text)
  if (html.includes("logo-lockup.png") || html.includes("site-logo")) {
    const next = html
      .replace(/src="assets\/logo-lockup\.png\?v=[^"]+"/g, 'src="' + LOGO_MARK_SRC + '"')
      .replace(/src='assets\/logo-lockup\.png\?v=[^']+'/g, "src='" + LOGO_MARK_SRC + "'");
    if (next !== html) { html = next; changed = true; }
  }

  // BEGIN bh-hero-scrim-v1
  if (!html.includes("bh-hero-scrim-v1")) {
    const heroScrimCss = `<style id="bh-hero-scrim-v1">
.hero-scrim{
  background: linear-gradient(to bottom,
    rgba(13,13,11,0.1152) 0%,
    rgba(13,13,11,0.09216) 38%,
    rgba(13,13,11,0.24192) 68%,
    rgba(13,13,11,0.44928) 100%) !important;
}
</style>`;
    if (html.includes("</head>")) {
      html = html.replace("</head>", heroScrimCss + "</head>");
      changed = true;
    }
  }
  // bh-hero-pos-v1: nudge hero text block ~3% up and left
  if (!html.includes("bh-hero-pos-v1")) {
    const heroPosCss = `<style id="bh-hero-pos-v1">
.hero-inner{
  transform: translate(-1vw, -10vh) !important;
}
</style>`;
    if (html.includes("</head>")) {
      html = html.replace("</head>", heroPosCss + "</head>");
      changed = true;
    }
  }
  // bh-hero-text-sharp-v1: sharper hero headline/caption/amenities (shadow + weight only)
  if (!html.includes("bh-hero-text-sharp-v1")) {
    const heroTextSharpCss = `<style id="bh-hero-text-sharp-v1">
.hero h1{
  font-weight: 400 !important;
  text-shadow:
    0 0 1px rgba(0,0,0,0.48),
    0 1px 2px rgba(0,0,0,0.70),
    0 2px 10px rgba(0,0,0,0.54),
    0 4px 9px rgba(0,0,0,0.22) !important;
}
.hero h1 em{
  font-weight: 400 !important;
  text-shadow:
    0 0 1px rgba(0,0,0,0.48),
    0 1px 2px rgba(0,0,0,0.675),
    0 2px 9px rgba(0,0,0,0.515),
    0 4px 8px rgba(0,0,0,0.21) !important;
}
.hero-lede{
  font-weight: 400 !important;
  text-shadow:
    0 0 1px rgba(0,0,0,0.48),
    0 1px 2px rgba(0,0,0,0.715),
    0 2px 7px rgba(0,0,0,0.51),
    0 3px 7px rgba(0,0,0,0.225) !important;
}
.hero-fact-val{
  font-weight: 350 !important;
  text-shadow:
    0 0 1px rgba(0,0,0,0.48),
    0 1px 2px rgba(0,0,0,0.65),
    0 2px 4px rgba(0,0,0,0.275) !important;
}
.hero-fact-lbl{
  font-weight: 400 !important;
  text-shadow:
    0 0 1px rgba(0,0,0,0.45),
    0 1px 2px rgba(0,0,0,0.40),
    0 2px 3px rgba(0,0,0,0.25) !important;
}
</style>`;
    if (html.includes("</head>")) {
      html = html.replace("</head>", heroTextSharpCss + "</head>");
      changed = true;
    }
  }
  // bh-nav-lockup-v1: big mark + location at logo base; hide stacked wordmark; leave hero-inner alone
  if (!html.includes("bh-nav-lockup-v1")) {
    const navLockupCss = `<style id="bh-nav-lockup-v1">
:root{ --nav-h: 112px !important; }
@media (min-width: 768px){ :root{ --nav-h: 138px !important; } }
.nav-logo.has-mark{
  align-items: center !important;
  gap: 0 !important;
  flex: 0 0 auto !important;
  max-width: none !important;
}
.nav-logo.has-mark .nav-mark{
  width: 133px !important;
  height: 122px !important;
}
@media (max-width: 767px){
  .nav-logo.has-mark .nav-mark{ width: 84px !important; height: 76px !important; }
  :root{ --nav-h: 96px !important; }
}
@media (max-width: 430px){
  .nav-logo.has-mark .nav-mark{ width: 72px !important; height: 66px !important; }
  :root{ --nav-h: 88px !important; }
}
.nav-logo .nav-text,
.nav-logo .nav-wordmark,
.nav-logo.has-mark .nav-wordmark,
.nav-logo .nav-eyebrow,
.nav-logo.has-mark .nav-eyebrow{
  display: none !important;
}
@media (min-width: 768px){
  nav{ gap: 1rem !important; }
  .nav-end{
    flex: 1 1 auto !important;
    min-width: 0 !important;
    justify-content: flex-end !important;
  }
  #header-reserve, nav .nav-end > a.btn-gold{
    flex: 0 0 auto !important;
  }
}
</style>`;
    if (html.includes("</head>")) {
      html = html.replace("</head>", navLockupCss + "</head>");
      changed = true;
    }
  }
  // bh-logo-bold2: cache-bust thicker mark on all breakpoints
  if (!html.includes("bh-logo-bold2")) {
    const nextLogo = html
      .replace(/assets\/logo-mark-nav\.png\?v=[^"'\s>]+/g, "assets/logo-mark-nav.png?v=bold2");
    if (nextLogo !== html) { html = nextLogo; changed = true; }
    // marker comment so we don't thrash
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-logo-bold2 -->" + "</head>");
      changed = true;
    }
  }
  // bh-logo-v257: sharper 1024 nav mark (vectorized current art, same framing)
  if (!html.includes("bh-logo-v257")) {
    const nextLogo257 = html
      .replace(/assets\/logo-mark-nav\.png\?v=[^"'\s>]+/g, "assets/logo-mark-nav.png?v=v257");
    if (nextLogo257 !== html) { html = nextLogo257; changed = true; }
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-logo-v257 -->" + "</head>");
      changed = true;
    }
  }
  // bh-scrub-test-artifacts-v1: remove TEST badge/label and related test UI from public pages
  {
    var scrubCss = "<style id=\"bh-scrub-test-artifacts-v1\">.photo-set-label,#photo-set-label,[class*=\"photo-set-label\"],.test-badge,[data-test-badge]{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;position:absolute!important;left:-9999px!important;width:0!important;height:0!important;overflow:hidden!important;font-size:0!important}</style>";
    if (!html.includes("bh-scrub-test-artifacts-v1") && html.includes("</head>")) {
      html = html.replace("</head>", scrubCss + "</head>");
      changed = true;
    }
    (function () {
      var open = "<style id=\"photo-set-label-css\">";
      var close = "</style>";
      var g = 0;
      while (g++ < 5) {
        var i = html.indexOf(open);
        if (i < 0) break;
        var c = html.indexOf(close, i);
        if (c < 0) break;
        html = html.slice(0, i) + html.slice(c + close.length);
        changed = true;
      }
    })();
    (function () {
      var open = "<div class=\"photo-set-label\"";
      var close = "</div>";
      var g = 0;
      while (g++ < 8) {
        var i = html.indexOf(open);
        if (i < 0) break;
        var c = html.indexOf(close, i);
        if (c < 0) break;
        html = html.slice(0, i) + html.slice(c + close.length);
        changed = true;
      }
    })();
    var before = html;
    html = html.split("Base Camp Photos · TEST").join("");
    html = html.split("Basecamp Photos · TEST").join("");
    html = html.split("Basecamp Photos test").join("");
    html = html.split("Base Camp Photos test").join("");
    (function () {
      var tOpen = "<title>";
      var tClose = "</title>";
      var ti = html.indexOf(tOpen);
      if (ti < 0) return;
      var tc = html.indexOf(tClose, ti);
      if (tc < 0) return;
      var cur = html.slice(ti, tc + tClose.length);
      if (cur.indexOf("Base Camp Photos") >= 0 || cur.indexOf("TEST") >= 0) {
        html = html.slice(0, ti) + "<title>" + LIVE_TITLE + "</title>" + html.slice(tc + tClose.length);
        changed = true;
      }
    })();
    if (html !== before) changed = true;
  }
  // bh-dedupe-hero-loc-v2: delete top hero .eyebrow Breckenridge; keep .hero-loc
  {
    const dedupeCss = "<style id=\"bh-dedupe-hero-loc-v2\">.hero-inner > p.eyebrow,.hero p.eyebrow{display:none!important;visibility:hidden!important;height:0!important;max-height:0!important;margin:0!important;padding:0!important;overflow:hidden!important;font-size:0!important;line-height:0!important;position:absolute!important;left:-9999px!important;width:1px!important}</style>";
    if (!html.includes("bh-dedupe-hero-loc-v2") && html.includes("</head>")) {
      html = html.replace("</head>", dedupeCss + "</head>");
      changed = true;
    }
    var _before = html;
    html = html.split("<p class=\"eyebrow\">Breckenridge, Colorado</p>").join("");
    html = html.split("<p class=\"eyebrow\">BRECKENRIDGE, COLORADO</p>").join("");
        (function () {
      var needle = "<p class=\"eyebrow\">";
      var closeTag = "</p>";
      var g = 0;
      while (g++ < 10) {
        var i = html.indexOf(needle);
        if (i < 0) break;
        var c = html.indexOf(closeTag, i);
        if (c < 0) break;
        var chunk = html.slice(i, c + closeTag.length);
        if (chunk.toLowerCase().indexOf("breckenridge") >= 0) {
          html = html.slice(0, i) + html.slice(c + closeTag.length);
          changed = true;
        } else break;
      }
    })();
    // Keep .nav-eyebrow in the header lockup — only hero copy is deduped above.
    if (html !== _before) changed = true;
  }



  // bh-gallery-filter-pills-v2
  if (!html.includes("bh-gallery-filter-pills-v2")) {
    var pillCss = "<style id=\"bh-gallery-filter-pills-v2\">.gallery-filters{gap:.8rem!important;padding-top:.85rem!important;padding-bottom:.85rem!important}.gallery-filter{padding:.72rem 1.28rem!important;border-radius:999px!important}</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", pillCss + "</head>"); changed = true; }
  }

  // bh-favicon-v1: wire icon links to /favicon.ico
  if (!html.includes("bh-favicon-v1")) {
    var favLinks = '<link rel="icon" href="/favicon.ico" sizes="any" /><link rel="icon" type="image/png" href="/assets/logo-mark-nav.png?v=v257" /><link rel="apple-touch-icon" href="/assets/logo-mark-nav.png?v=v257" /><!-- bh-favicon-v1 -->';
    if (html.includes("</head>")) {
      html = html.replace(/<link[^>]+rel=["'](?:shortcut )?icon["'][^>]*>/gi, "");
      html = html.replace(/<link[^>]+rel=["']apple-touch-icon["'][^>]*>/gi, "");
      html = html.replace("</head>", favLinks + "</head>");
      changed = true;
    }
  }

  // bh-header-brand-v3: BRECKENRIDGE, COLORADO above Breckhaus A-frame (locked casing)
  if (!html.includes("bh-header-brand-v3")) {
    html = html.replace(/<style id="bh-header-brand-v\d+"[\s\S]*?<\/style>/g, "");
    var brandCss = "<style id=\"bh-header-brand-v3\">.nav-logo.has-mark{display:flex!important;flex-direction:row!important;align-items:center!important;gap:.85rem!important;max-width:none!important}.nav-logo .nav-text{display:flex!important;flex-direction:column!important;justify-content:center!important;align-items:flex-start!important;gap:.18rem!important}.nav-logo .nav-eyebrow{display:block!important;font-family:\"Jost\",system-ui,sans-serif!important;font-size:.78rem!important;font-weight:400!important;letter-spacing:.18em!important;text-transform:uppercase!important;color:rgba(201,169,110,.92)!important;line-height:1.1!important}.nav-logo .nav-wordmark{display:block!important;font-family:\"Playfair Display\",\"Cormorant Garamond\",serif!important;font-size:clamp(1.15rem,1.6vw,1.85rem)!important;font-weight:400!important;color:var(--white,#f2ede4)!important;line-height:1.05!important;white-space:nowrap!important;text-transform:none!important}.nav-logo .nav-wordmark em{font-style:italic!important;text-transform:none!important}@media (max-width:767px){.nav-logo .nav-eyebrow{font-size:.52rem!important;letter-spacing:.14em!important}.nav-logo .nav-wordmark{font-size:1.05rem!important}}@media (min-width:1024px){.nav-links{gap:1.2rem!important;justify-content:flex-end!important;margin-left:auto!important}}</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", brandCss + "</head>"); changed = true; }
    html = html.replace(/(<span class="nav-wordmark">)[\s\S]*?(<\/span>)/i, '$1Breckhaus <em>A-frame</em>$2');
    if (/<span class="nav-eyebrow">/i.test(html)) {
      html = html.replace(/<span class="nav-eyebrow">[\s\S]*?<\/span>/i, '<span class="nav-eyebrow">BRECKENRIDGE, COLORADO</span>');
      changed = true;
    } else if (/<span class="nav-text">/i.test(html)) {
      html = html.replace(
        /<span class="nav-text">(\s*)<span class="nav-wordmark">/,
        '<span class="nav-text">$1<span class="nav-eyebrow">BRECKENRIDGE, COLORADO</span>$1<span class="nav-wordmark">'
      );
      changed = true;
    }
  }

  // bh-nav-logo-only-v1: hide BRECKENRIDGE / Breckhaus A-frame text beside logo (all breakpoints)
  if (!html.includes("bh-nav-logo-only-v1")) {
    html = html.replace(/<style id="bh-nav-logo-only-v\d+"[\s\S]*?<\/style>/g, "");
    var logoOnlyCss = "<style id=\"bh-nav-logo-only-v1\">"
      + ".nav-logo .nav-text,.nav-logo.has-mark .nav-text,"
      + ".nav-logo .nav-eyebrow,.nav-logo.has-mark .nav-eyebrow,"
      + ".nav-logo .nav-wordmark,.nav-logo.has-mark .nav-wordmark,"
      + ".nav-logo .nav-wordmark em{display:none!important;visibility:hidden!important;opacity:0!important;width:0!important;height:0!important;max-width:0!important;max-height:0!important;margin:0!important;padding:0!important;overflow:hidden!important;font-size:0!important;line-height:0!important;position:absolute!important;left:-10000px!important;clip:rect(0,0,0,0)!important;pointer-events:none!important}"
      + ".nav-logo.has-mark{gap:0!important}"
      + "</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", logoOnlyCss + "</head>"); changed = true; }
    changed = true;
  }



  // bh-hero-debrand-v3: remove hero Breckhaus/Aframe + location; keep lede + facts; header brand stays
  if (!html.includes("bh-hero-debrand-v3")) {
    html = html.replace(/<style id="bh-hero-title-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-debrand-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-loc-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-loc-color-v\d+"[\s\S]*?<\/style>/g, "");
    var heroDebrandCss = "<style id=\"bh-hero-loc-v2\"></style><style id=\"bh-hero-debrand-v3\">"
      + ".hero-inner>h1,.hero h1,.hero-inner>.hero-loc,.hero-inner>p.eyebrow,.hero p.eyebrow,.hero-loc{display:none!important;visibility:hidden!important;height:0!important;max-height:0!important;margin:0!important;padding:0!important;overflow:hidden!important;font-size:0!important;line-height:0!important;position:absolute!important;left:-9999px!important;width:1px!important;clip:rect(0,0,0,0)!important}"
      + ".hero-inner>.hero-facts,.hero .hero-facts,.hero-facts{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important}"
      + ".nav-logo .nav-wordmark{font-family:\"Playfair Display\",\"Cormorant Garamond\",serif!important;font-weight:400!important;letter-spacing:-.02em!important;word-spacing:-.1em!important}"
      + ".nav-logo .nav-wordmark em{font-style:italic!important;margin-left:.06em!important}"
      + "</style>";
    if (html.includes("</head>")) {
      html = html.replace("</head>", heroDebrandCss + "</head>");
      changed = true;
    }
    html = html.replace(/<p class=\"hero-loc\">[\s\S]*?<\/p>/gi, "");
    html = html.replace(/<p class=\"eyebrow\">\s*Breckenridge,\s*Colorado\s*<\/p>/gi, "");
    html = html.replace(/<p class=\"eyebrow\">\s*BRECKENRIDGE,\s*COLORADO\s*<\/p>/gi, "");
    (function () {
      var inner = html.indexOf('<div class="hero-inner">');
      if (inner < 0) return;
      var h1 = html.indexOf("<h1", inner);
      if (h1 < 0) return;
      var close = html.indexOf("</h1>", h1);
      if (close < 0) return;
      var lede = html.indexOf('class="hero-lede"', inner);
      if (lede > 0 && h1 > lede) return;
      html = html.slice(0, h1) + html.slice(close + 5);
      changed = true;
    })();
    changed = true;
  }


  // bh-discovery-v1 canonical for live hosts
  {
    const c = ensureCanonical(html, request);
    html = c.html;
    if (c.changed) changed = true;
  }






  // bh-nav-tabs-v30: mobile Basecamp/Photos/FAQ/Contact; Flyover in Basecamp dropdown
  if (!html.includes('bh-nav-tabs-v30')) {
    html = html.replace(/<style id="bh-nav-tabs-v\d+"[\s\S]*?<\/style>/g, '');
    html = html.replace(/<div class="bh-mnav" id="bh-mnav"[\s\S]*?<\/div>(?=\s*<a class="btn-gold" id="header-reserve")/g, '');

    html = html.replace(/<a href="#house">The house<\/a>/g, '<a href="#house">The House</a>');
    html = html.replace(/<a href="#house">House<\/a>/g, '<a href="#house">The House</a>');

    const navTabsCss = "<style id=\"bh-nav-tabs-v30\">\n@media (min-width: 1024px) {\n  nav { display: flex !important; align-items: center !important; gap: 2rem !important; }\n  .nav-logo { flex: 0 0 auto !important; }\n  .nav-end {\n    flex: 1 1 auto !important;\n    min-width: 0 !important;\n    display: flex !important;\n    align-items: center !important;\n    justify-content: space-between !important;\n    gap: 0 !important;\n    padding-left: 0.35rem !important;\n  }\n  .nav-links { display: contents !important; }\n  .nav-links > li { display: contents !important; }\n  .nav-links a { white-space: nowrap !important; flex: 0 0 auto !important; }\n    .nav-more { display: none !important; }\n  .bh-mnav { display: none !important; }\n  #header-reserve, nav .nav-end > a.btn-gold {\n    flex: 0 0 auto !important;\n    margin-left: 0 !important;\n  }\n}\n@media (min-width: 768px) and (max-width: 1023px) {\n  nav { display: flex !important; align-items: center !important; gap: 1rem !important; }\n  .nav-logo { flex: 0 0 auto !important; transform: none !important; }\n  .nav-links { display: none !important; }\n  .nav-more { display: none !important; }\n  .nav-end {\n    flex: 1 1 auto !important;\n    min-width: 0 !important;\n    display: flex !important;\n    align-items: center !important;\n    justify-content: space-between !important;\n    gap: 0 !important;\n  }\n  .bh-mnav { display: contents !important; }\n  .bh-mnav-house {\n    position: relative !important;\n    display: flex !important;\n    align-items: center !important;\n    flex: 0 0 auto !important;\n    width: auto !important;\n    min-width: 0 !important;\n  }\n  .bh-mnav-house > summary {\n    list-style: none !important;\n    cursor: pointer !important;\n    display: inline-flex !important;\n    align-items: center !important;\n    justify-content: center !important;\n    font-size: 0.936rem !important;\n    letter-spacing: 0.1em !important;\n    text-transform: uppercase !important;\n    color: var(--cream-dim) !important;\n    white-space: nowrap !important;\n    padding: 0.2rem 0.1rem !important;\n  }\n  .bh-mnav-house > summary::-webkit-details-marker { display: none; }\n  .bh-mnav-house > summary::after {\n    content: \"\";\n    display: inline-block;\n    box-sizing: border-box;\n    width: 0;\n    height: 0;\n    margin-left: 0.32em;\n    border-style: solid;\n    border-width: 0.42em 0.34em 0 0.34em;\n    border-color: currentColor transparent transparent transparent;\n    font-size: 1.25em;\n    opacity: 1;\n    vertical-align: middle;\n    transform: translateY(0.08em);\n  }\n  .bh-mnav > a {\n    text-decoration: none !important;\n    font-size: 0.936rem !important;\n    letter-spacing: 0.1em !important;\n    text-transform: uppercase !important;\n    color: var(--cream-dim) !important;\n    white-space: nowrap !important;\n    padding: 0.2rem 0.1rem !important;\n    flex: 0 0 auto !important;\n  }\n  /* Tablet dropdown stays Layout / Reviews / The area / Seasons */\n  .bh-mnav-panel a[href=\"#flyover\"],\n  .bh-mnav-panel a[href=\"#gallery\"] { display: none !important; }\n  .bh-mnav-panel {\n    position: absolute !important;\n    top: calc(100% + 0.45rem) !important;\n    left: 0 !important;\n    right: auto !important;\n    min-width: 10.5rem !important;\n    background: rgba(13,13,11,0.96) !important;\n    border: 1px solid rgba(242,237,228,0.18) !important;\n    padding: 0.45rem 0 !important;\n    z-index: 300 !important;\n    display: flex !important;\n    flex-direction: column !important;\n  }\n  .bh-mnav-panel a {\n    display: block !important;\n    padding: 0.55rem 0.85rem !important;\n    text-decoration: none !important;\n    font-size: 0.72rem !important;\n    letter-spacing: 0.12em !important;\n    text-transform: uppercase !important;\n    color: var(--cream) !important;\n    white-space: nowrap !important;\n  }\n  #header-reserve, nav .nav-end > a.btn-gold {\n    flex: 0 0 auto !important;\n    margin-left: 0 !important;\n    font-size: 0.884rem !important;\n  }\n}\n@media (max-width: 767px) {\n  .nav-links { display: none !important; }\n  .nav-more { display: none !important; }\n  .nav-logo { max-width: 56px !important; }\n  .nav-mark, .nav-mark .site-logo, nav img.site-logo {\n    width: 56px !important;\n    max-width: 56px !important;\n    height: auto !important;\n    max-height: 52px !important;\n  }\n  .nav-end {\n    display: flex !important;\n    align-items: center !important;\n    gap: 0.45rem !important;\n    flex: 1 1 auto !important;\n    min-width: 0 !important;\n    justify-content: flex-start !important;\n    width: 100% !important;\n  }\n  .bh-mnav {\n    display: flex !important;\n    align-items: center !important;\n    justify-content: space-between !important;\n    gap: 0 !important;\n    flex: 1 1 auto !important;\n    min-width: 0 !important;\n    width: auto !important;\n    margin-left: 0.65rem !important;\n    margin-right: 0.2rem !important;\n  }\n  .bh-mnav > a {\n    text-decoration: none !important;\n    font-size: 0.7728rem !important;\n    letter-spacing: 0.05em !important;\n    text-transform: uppercase !important;\n    color: var(--cream-dim) !important;\n    white-space: nowrap !important;\n    padding: 0.2rem 0 !important;\n    text-align: center !important;\n    flex: 0 0 auto !important;\n    min-width: 0 !important;\n  }\n  /* Mobile: Flyover is in dropdown, not a top tab */\n  .bh-mnav > a[href=\"#flyover\"] { display: none !important; }\n  .bh-mnav-house {\n    position: relative !important;\n    display: inline-flex !important;\n    align-items: center !important;\n    justify-content: flex-start !important;\n    flex: 0 0 auto !important;\n    width: max-content !important;\n    max-width: none !important;\n    min-width: 0 !important;\n  }\n  .bh-mnav-house > summary {\n    list-style: none !important;\n    cursor: pointer !important;\n    display: inline-flex !important;\n    align-items: center !important;\n    justify-content: center !important;\n    font-size: 0.7728rem !important;\n    letter-spacing: 0.05em !important;\n    text-transform: uppercase !important;\n    color: var(--cream-dim) !important;\n    white-space: nowrap !important;\n    padding: 0.2rem 0.05rem !important;\n  }\n  .bh-mnav-house > summary::-webkit-details-marker { display: none; }\n  .bh-mnav-house > summary::after {\n    content: \"\";\n    display: inline-block;\n    box-sizing: border-box;\n    width: 0;\n    height: 0;\n    margin-left: 0.32em;\n    border-style: solid;\n    border-width: 0.42em 0.34em 0 0.34em;\n    border-color: currentColor transparent transparent transparent;\n    font-size: 1.25em;\n    opacity: 1;\n    vertical-align: middle;\n    transform: translateY(0.08em);\n  }\n  .bh-mnav-panel {\n    position: absolute !important;\n    top: calc(100% + 0.45rem) !important;\n    right: 0 !important;\n    min-width: 10.5rem !important;\n    background: rgba(13,13,11,0.96) !important;\n    border: 1px solid rgba(242,237,228,0.18) !important;\n    padding: 0.45rem 0 !important;\n    z-index: 300 !important;\n    display: flex !important;\n    flex-direction: column !important;\n  }\n  .bh-mnav-panel a {\n    display: block !important;\n    padding: 0.55rem 0.85rem !important;\n    text-decoration: none !important;\n    font-size: 0.7rem !important;\n    letter-spacing: 0.12em !important;\n    text-transform: uppercase !important;\n    color: var(--cream) !important;\n    white-space: nowrap !important;\n  }\n  #header-reserve, nav .nav-end > a.btn-gold { flex: 0 0 auto !important; }\n}\n\n@media (max-width: 1023px) {\n  .bh-mnav-house > .bh-mnav-panel { display: none !important; }\n  .bh-mnav-house:hover > .bh-mnav-panel,\n  .bh-mnav-house:focus-within > .bh-mnav-panel,\n  .bh-mnav-house[open] > .bh-mnav-panel { display: flex !important; }\n\n  .bh-mnav-house.bh-mnav-dismissed > .bh-mnav-panel { display: none !important; }\n  .bh-mnav-house.bh-mnav-dismissed:hover > .bh-mnav-panel { display: none !important; }}\n</style>";
    if (html.includes('</head>')) {
      html = html.replace('</head>', navTabsCss + '</head>');
      changed = true;
    }
    if (!html.includes('id="bh-mnav"') && html.includes('id="header-reserve"')) {
      html = html.replace(
        '<a class="btn-gold" id="header-reserve"',
        "<div class=\"bh-mnav\" id=\"bh-mnav\"><details class=\"bh-mnav-house\"><summary>The House</summary><div class=\"bh-mnav-panel\"><a href=\"#flyover\">Flyover</a><a href=\"#reviews\">Reviews</a><a href=\"#gallery\">Photos</a><a href=\"#area\">The area</a><a href=\"#seasons\">Seasons</a></div></details><a href=\"#flyover\">Flyover</a><a href=\"#gallery\">Photos</a><a href=\"#faq\">FAQ</a><a href=\"#contact\">Contact</a></div>" + '<a class="btn-gold" id="header-reserve"'
      );
      changed = true;
    }
  }

  const h = new Headers(res.headers);
  applyRobotsTag(h, request);
  // bh-remove-vicinity-map-v1: strip map if previously injected
  if (html.includes("vicinity-map-section") || html.includes("bh-vicinity-map")) {
    html = html.replace(/<style id="bh-vicinity-map-v\d+">[\s\S]*?<\/style>/g, "");
    html = html.replace(/<section[^>]*id="vicinity-map-section"[\s\S]*?<\/section>/i, "");
    html = html.replace(/<link[^>]*maplibre-gl[^>]*>/gi, "");
    html = html.replace(/<script[^>]*maplibre-gl[^>]*>\s*<\/script>/gi, "");
    html = html.replace(/<script id="bh-vicinity-map-js"[\s\S]*?<\/script>/gi, "");
    changed = true;
  }
  // bh-mnav-outside-dismiss-v1: close Basecamp dropdown on outside tap (mobile/tablet)
  if (!html.includes("bh-mnav-outside-dismiss-v1")) {
    var dismissJs = "<script id=\"bh-mnav-outside-dismiss-v1\">(function(){function mq(){return window.matchMedia(\"(max-width: 1023px)\").matches;}function houses(){return Array.prototype.slice.call(document.querySelectorAll(\".bh-mnav-house\"));}function dismiss(h){if(!h)return;h.removeAttribute(\"open\");h.classList.add(\"bh-mnav-dismissed\");var s=h.querySelector(\"summary\");if(s)s.blur();}function clearDismiss(h){if(h)h.classList.remove(\"bh-mnav-dismissed\");}document.addEventListener(\"pointerdown\",function(e){  if(!mq())return;  houses().forEach(function(h){    if(h.contains(e.target)){clearDismiss(h);return;}    dismiss(h);  });},true);document.addEventListener(\"pointerenter\",function(e){  if(!mq())return;  var h=e.target&&e.target.closest&&e.target.closest(\".bh-mnav-house\");  if(h)clearDismiss(h);},true);document.addEventListener(\"focusin\",function(e){  if(!mq())return;  var h=e.target&&e.target.closest&&e.target.closest(\".bh-mnav-house\");  if(h)clearDismiss(h);},true);})();</script>";
    if (html.includes("</body>")) {
      html = html.replace("</body>", dismissJs + "</body>");
      changed = true;
    }
  }
  // bh-area-around-v3: area mosaic 3-across; reset .s4 grid-column span
  if (!html.includes("bh-area-around-v3")) {
    var areaCss = "<style id=\"bh-area-around-v3\">/* Area activity mosaic: 3-across; reset .s4 span */.around .shot .lbl,.around .bh-area-mosaic .shot .lbl{display:block!important;position:absolute!important;left:0!important;right:0!important;bottom:0!important;padding:1.4rem .7rem .55rem!important;background:linear-gradient(to top,rgba(13,13,11,.82),transparent)!important;font-size:.7rem!important;letter-spacing:.12em!important;text-transform:uppercase!important;color:var(--cream,#F2EDE4)!important;text-align:left!important;pointer-events:none!important;z-index:2!important;}.around .bh-area-mosaic{display:grid!important;grid-template-columns:1fr 1fr!important;gap:6px!important;grid-auto-rows:auto!important;}@media (min-width:768px){.around .bh-area-mosaic{grid-template-columns:repeat(3,minmax(0,1fr))!important;}}.around .bh-area-mosaic > .shot,.around .bh-area-mosaic > .shot.s4,.around .bh-area-mosaic > .shot.s6,.around .bh-area-mosaic > .shot.wide{position:relative!important;grid-column:auto!important;grid-row:auto!important;width:100%!important;height:auto!important;min-height:0!important;max-width:none!important;aspect-ratio:3/2!important;align-self:stretch!important;}.around .bh-area-mosaic > .shot img{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;aspect-ratio:auto!important;object-fit:cover!important;}</style>";
    var areaMosaic = "<div class=\"mosaic bh-area-mosaic\"><button data-slot=\"around-02-dog-sledding\" class=\"shot s4\" type=\"button\" data-full=\"img/around-dog-sledding.jpg?v=area6\" data-cap=\"Dog sledding\"><img src=\"img/around-dog-sledding.jpg?v=area6\" alt=\"Dog sled team running through the snow\" width=\"1439\" height=\"960\" loading=\"eager\" decoding=\"async\" /><span class=\"lbl\">Dog sledding</span></button><button data-slot=\"around-04-skiing\" class=\"shot s4\" type=\"button\" data-full=\"img/area-skier.jpg?v=area1\" data-cap=\"Skiing\"><img src=\"img/area-skier.jpg?v=area1\" alt=\"Skier carving powder above a mountain valley\" width=\"720\" height=\"479\" loading=\"eager\" decoding=\"async\" /><span class=\"lbl\">Skiing</span></button><button data-slot=\"around-09-snowboarding\" class=\"shot s4\" type=\"button\" data-full=\"img/around-ski-snowboard.jpg?v=bc1\" data-cap=\"Snowboarding\"><img src=\"img/around-ski-snowboard.jpg?v=bc1\" alt=\"Skier and snowboarder on an open snowy slope\" width=\"1440\" height=\"960\" loading=\"eager\" decoding=\"async\" /><span class=\"lbl\">Snowboarding</span></button><button data-slot=\"around-07-troll\" class=\"shot s4\" type=\"button\" data-full=\"img/area-troll.jpg?v=area1\" data-cap=\"Isak the troll\"><img src=\"img/area-troll.jpg?v=area1\" alt=\"Wooden troll sculpture in the forest near Breckenridge\" width=\"720\" height=\"479\" loading=\"eager\" decoding=\"async\" /><span class=\"lbl\">Isak the troll</span></button><button data-slot=\"around-08-cyclists\" class=\"shot s4\" type=\"button\" data-full=\"img/area-cyclists.jpg?v=area1\" data-cap=\"Biking\"><img src=\"img/area-cyclists.jpg?v=area1\" alt=\"Four cyclists on a paved mountain trail\" width=\"720\" height=\"479\" loading=\"eager\" decoding=\"async\" /><span class=\"lbl\">Biking</span></button><button data-slot=\"around-06-snow-sculpture\" class=\"shot s4\" type=\"button\" data-full=\"img/area-snow-sculpture.jpg?v=area1\" data-cap=\"Viking ice sculpture\"><img src=\"img/area-snow-sculpture.jpg?v=area1\" alt=\"Night snow sculpture of a horned figure with a dog\" width=\"720\" height=\"613\" loading=\"eager\" decoding=\"async\" /><span class=\"lbl\">Viking ice sculpture</span></button><button data-slot=\"around-10-hiking\" class=\"shot s4\" type=\"button\" data-full=\"img/area-hike-aspens.png?v=area7\" data-cap=\"hiking\"><img src=\"img/area-hike-aspens.png?v=area7\" alt=\"Family hiking a ridge above fall aspens\" width=\"333\" height=\"220\" loading=\"eager\" decoding=\"async\" /><span class=\"lbl\">hiking</span></button><button data-slot=\"around-11-sleigh\" class=\"shot s4\" type=\"button\" data-full=\"img/area-sleigh.jpg?v=area7\" data-cap=\"horse-drawn sleigh\"><img src=\"img/area-sleigh.jpg?v=area7\" alt=\"Two horses pulling a red sleigh through the snow\" width=\"877\" height=\"658\" loading=\"eager\" decoding=\"async\" /><span class=\"lbl\">horse-drawn sleigh</span></button><button data-slot=\"around-12-tubing\" class=\"shot s4\" type=\"button\" data-full=\"img/area-tubing.jpg?v=area7\" data-cap=\"sledding hill\"><img src=\"img/area-tubing.jpg?v=area7\" alt=\"Two people tubing on a snowy hill above town\" width=\"1024\" height=\"683\" loading=\"eager\" decoding=\"async\" /><span class=\"lbl\">sledding hill</span></button></div>";
    if (html.includes("</head>")) {
      html = html.replace("</head>", areaCss + "</head>");
      changed = true;
    }
    (function () {
      var aroundIdx = html.indexOf("class=\"around\"");
      if (aroundIdx < 0) aroundIdx = html.indexOf("class='around'");
      if (aroundIdx < 0) return;
      var mosaicIdx = html.indexOf("class=\"mosaic\"", aroundIdx);
      if (mosaicIdx < 0) return;
      var mosaicStart = html.lastIndexOf("<div", mosaicIdx);
      // find matching close for this mosaic div via simple scan
      var i = mosaicStart;
      var depth = 0;
      var end = -1;
      while (i < html.length) {
        var nextOpen = html.indexOf("<div", i);
        var nextClose = html.indexOf("</div>", i);
        if (nextClose < 0) break;
        if (nextOpen >= 0 && nextOpen < nextClose) { depth++; i = nextOpen + 4; continue; }
        depth--; i = nextClose + 6;
        if (depth === 0) { end = i; break; }
      }
      if (end < 0) return;
      html = html.slice(0, mosaicStart) + areaMosaic + html.slice(end);
      changed = true;
    })();
  }







  // bh-wx-7day-v3: Open-Meteo trigger + dropdown; tablet visible; mobile panel scroll
  if (!html.includes("bh-wx-7day-v3")) {
    html = html.replace(/<style id="bh-wx-7day-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<script id="bh-wx-7day-js"[\s\S]*?<\/script>/g, "");
    html = html.replace(/<div class="bh-wx"[\s\S]*?<\/div>(?=\s*<a class="btn-gold" id="header-reserve")/g, "");
    var wxCss = "<style id=\"bh-wx-7day-v3\">.bh-wx{position:relative;flex:0 0 auto;display:inline-flex;align-items:center;margin:0 .35rem;z-index:320;visibility:visible;opacity:1}\n.bh-wx-trigger{appearance:none;border:1px solid rgba(242,237,228,.22);background:rgba(20,20,16,.55);color:var(--cream,#F2EDE4);cursor:pointer;display:inline-flex;align-items:center;gap:.4rem;padding:.35rem .55rem;border-radius:999px;font-family:Jost,system-ui,sans-serif;line-height:1;min-height:2rem;flex:0 0 auto;white-space:nowrap}\n.bh-wx-trigger:focus-visible{outline:2px solid rgba(201,169,110,.7);outline-offset:2px}\n.bh-wx-trigger .bh-wx-icon,.bh-wx-day .bh-wx-icon{width:1rem;height:1rem;display:inline-flex;flex:0 0 auto}\n.bh-wx-trigger .bh-wx-icon svg,.bh-wx-day .bh-wx-icon svg{width:100%;height:100%;display:block;fill:rgba(201,169,110,.95);stroke:rgba(201,169,110,.95)}\n.bh-wx-trigger .bh-wx-hi{font-size:.72rem;font-weight:400;letter-spacing:.03em}\n.bh-wx-trigger .bh-wx-date{font-size:.58rem;font-weight:400;letter-spacing:.04em;color:rgba(242,237,228,.78);white-space:nowrap}\n.bh-wx-trigger .bh-wx-caret{width:.45rem;height:.45rem;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);opacity:.7;margin-left:.1rem;transition:transform .18s ease}\n.bh-wx[open] .bh-wx-caret{transform:rotate(225deg);margin-top:.2rem}\n.bh-wx-panel{display:none;position:absolute;top:calc(100% + 10px);right:0;left:auto;min-width:15.5rem;max-height:min(70vh,24rem);overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:.55rem;background:rgba(13,13,11,.97);border:1px solid rgba(242,237,228,.2);border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,.45);z-index:400}\n.bh-wx[open] .bh-wx-panel{display:flex;flex-direction:column;gap:.15rem}\n.bh-wx-panel-title{font-family:Jost,system-ui,sans-serif;font-size:.58rem;letter-spacing:.14em;text-transform:uppercase;color:rgba(201,169,110,.9);padding:.2rem .35rem .45rem;flex:0 0 auto}\n.bh-wx-days{display:flex;flex-direction:column;gap:.15rem}\n.bh-wx-day{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;align-items:center;gap:.45rem;padding:.42rem .4rem;border-radius:8px;color:var(--cream,#F2EDE4);font-family:Jost,system-ui,sans-serif}\n.bh-wx-day:hover{background:rgba(242,237,228,.06)}\n.bh-wx-day .bh-wx-dlabel{font-size:.68rem;letter-spacing:.03em;min-width:0}\n.bh-wx-day .bh-wx-icon{width:.95rem;height:.95rem}\n.bh-wx-day .bh-wx-hi{font-size:.7rem;font-weight:400}\n.bh-wx-day .bh-wx-lo{font-size:.66rem;color:rgba(242,237,228,.62)}\n/* Keep weather + Reserve visible; let nav cluster shrink */\n@media (max-width:1023px){\n  header,nav,.nav-end{overflow:visible!important}\n  .nav-end{gap:.35rem!important;min-width:0!important}\n  .bh-mnav,.bh-mnav-house,.nav-more{min-width:0!important;flex:1 1 auto!important}\n  .bh-wx{display:inline-flex!important;visibility:visible!important;opacity:1!important;flex:0 0 auto!important;margin-left:.2rem!important;margin-right:.2rem!important;order:2}\n  #header-reserve,nav .nav-end>a.btn-gold{display:inline-flex!important;visibility:visible!important;flex:0 0 auto!important;order:3;margin-left:0!important}\n  .bh-wx-trigger{padding:.3rem .48rem;gap:.32rem}\n  .bh-wx-trigger .bh-wx-date{font-size:.52rem}\n  .bh-wx-panel{min-width:14.5rem;max-height:min(65vh,22rem)}\n}\n@media (max-width:767px){\n  .bh-wx{margin-left:auto!important}\n  .bh-wx-trigger .bh-wx-date{max-width:4.8rem;overflow:hidden;text-overflow:ellipsis}\n  .bh-wx-panel{position:absolute;top:calc(100% + 8px);right:0;left:auto;width:min(18rem,calc(100vw - 24px));min-width:0;max-height:min(60vh,20rem)}\n}</style>";
    var wxHtml = "<div class=\"bh-wx\" id=\"bh-wx\" data-state=\"loading\"><button type=\"button\" class=\"bh-wx-trigger\" id=\"bh-wx-trigger\" aria-expanded=\"false\" aria-controls=\"bh-wx-panel\" aria-label=\"Breckenridge 7-day forecast\"><span class=\"bh-wx-icon\" aria-hidden=\"true\"></span><span class=\"bh-wx-hi\">\u2014</span><span class=\"bh-wx-date\">\u2026</span><span class=\"bh-wx-caret\" aria-hidden=\"true\"></span></button><div class=\"bh-wx-panel\" id=\"bh-wx-panel\" role=\"region\" aria-label=\"Seven day forecast\" hidden><div class=\"bh-wx-panel-title\">Breckenridge \u00b7 7-day</div><div class=\"bh-wx-days\" id=\"bh-wx-days\"></div></div></div>";
    var wxJs = "<script id=\"bh-wx-7day-js\">(function () {\n  var root = document.getElementById(\"bh-wx\");\n  var btn = document.getElementById(\"bh-wx-trigger\");\n  var panel = document.getElementById(\"bh-wx-panel\");\n  var daysEl = document.getElementById(\"bh-wx-days\");\n  if (!root || !btn || !panel || !daysEl) return;\n  var DAYS = [\"Sun\", \"Mon\", \"Tue\", \"Wed\", \"Thu\", \"Fri\", \"Sat\"];\n  function pad(n) { return n < 10 ? \"0\" + n : String(n); }\n  function label(iso) {\n    var p = iso.split(\"-\");\n    var m = +p[1], d = +p[2];\n    var dt = new Date(Date.UTC(+p[0], m - 1, d, 12));\n    return DAYS[dt.getUTCDay()] + \" \" + pad(m) + \"/\" + pad(d);\n  }\n  function icon(code) {\n    var c = +code;\n    if (c === 0) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3.4\" fill=\"currentColor\"/><g fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\"><path d=\"M12 2.2v2.6M12 19.2v2.6M2.2 12h2.6M19.2 12h2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8\"/></g></svg>';\n    if (c === 1 || c === 2) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"7.4\" cy=\"7.2\" r=\"2.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"/><g fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.4\" stroke-linecap=\"round\"><path d=\"M7.4 2.6v1.7M3.1 7.2h1.7M4.2 4.1l1.2 1.2\"/></g><path fill=\"currentColor\" d=\"M8.4 18.4h8.8a3.2 3.2 0 0 0 .3-6.35 4.3 4.3 0 0 0-8.2-1.2 3.4 3.4 0 0 0-.9 7.55z\"/></svg>';\n    if (c >= 71 && c <= 77 || c >= 85 && c <= 86) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M6.2 12.6h11a3.1 3.1 0 0 0 .25-6.2 4.3 4.3 0 0 0-8.2-1.2 3.4 3.4 0 0 0-3.05 7.4z\"/><g fill=\"none\" stroke=\"#1a1814\" stroke-width=\"3.2\" stroke-linecap=\"round\"><path d=\"M8.2 14v6.6M5.6 15.8l2.6 1.5 2.6-1.5M5.6 18.8l2.6-1.5 2.6 1.5\"/><path d=\"M16.2 13.4v5.6M14.1 14.8l2.1 1.2 2.1-1.2M14.1 17.6l2.1-1.2 2.1 1.2\"/></g><g fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\"><path d=\"M8.2 14v6.6M5.6 15.8l2.6 1.5 2.6-1.5M5.6 18.8l2.6-1.5 2.6 1.5\"/><path d=\"M16.2 13.4v5.6M14.1 14.8l2.1 1.2 2.1-1.2M14.1 17.6l2.1-1.2 2.1 1.2\"/></g></svg>';\n    if (c >= 51 && c <= 67 || c >= 80 && c <= 82) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M6.8 12.2h10.2a3 3 0 0 0 .2-6 4.1 4.1 0 0 0-7.8-1.2 3.3 3.3 0 0 0-2.6 7.2z\"/><g fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\"><path d=\"M8.4 14.6v3.6M12 15.2v3.8M15.6 14.6v3.6\"/></g></svg>';\n    if (c >= 95) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M6.8 11.6h10.2a3 3 0 0 0 .2-6 4.1 4.1 0 0 0-7.8-1.2 3.3 3.3 0 0 0-2.6 7.2z\"/><path fill=\"currentColor\" d=\"M12.4 13.4h1.7L12.2 16.6h1.4l-2.8 4.4 1.1-3.6h-1.3z\"/></svg>';\n    return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M6.2 17.4h11.2a3.6 3.6 0 0 0 .4-7.15 4.8 4.8 0 0 0-9.2-1.5 3.8 3.8 0 0 0-2.4 8.65z\"/></svg>';\n  }\n  function setOpen(on) {\n    if (on) { root.setAttribute(\"open\", \"\"); btn.setAttribute(\"aria-expanded\", \"true\"); panel.hidden = false; panel.scrollTop = 0; }\n    else { root.removeAttribute(\"open\"); btn.setAttribute(\"aria-expanded\", \"false\"); panel.hidden = true; }\n  }\n  btn.addEventListener(\"click\", function (e) { e.preventDefault(); e.stopPropagation(); setOpen(!root.hasAttribute(\"open\")); });\n  document.addEventListener(\"pointerdown\", function (e) { if (!root.contains(e.target)) setOpen(false); }, true);\n  document.addEventListener(\"keydown\", function (e) { if (e.key === \"Escape\") setOpen(false); });\n  var url = \"https://api.open-meteo.com/v1/forecast?latitude=39.4817&longitude=-106.0384&daily=weather_code,temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=America%2FDenver&forecast_days=7\";\n  fetch(url, { credentials: \"omit\" }).then(function (r) {\n    if (!r.ok) throw new Error(\"wx\");\n    return r.json();\n  }).then(function (data) {\n    var d = data && data.daily;\n    if (!d || !d.time || !d.time.length) throw new Error(\"shape\");\n    btn.querySelector(\".bh-wx-icon\").innerHTML = icon(d.weather_code[0]);\n    btn.querySelector(\".bh-wx-hi\").textContent = Math.round(d.temperature_2m_max[0]) + \"\u00b0\";\n    btn.querySelector(\".bh-wx-date\").textContent = label(d.time[0]);\n    var html = \"\";\n    for (var i = 0; i < Math.min(7, d.time.length); i++) {\n      html += '<div class=\"bh-wx-day\"><span class=\"bh-wx-dlabel\">' + label(d.time[i]) + '</span><span class=\"bh-wx-icon\" aria-hidden=\"true\">' + icon(d.weather_code[i]) + '</span><span class=\"bh-wx-hi\">' + Math.round(d.temperature_2m_max[i]) + '\u00b0</span><span class=\"bh-wx-lo\">' + Math.round(d.temperature_2m_min[i]) + '\u00b0</span></div>';\n    }\n    daysEl.innerHTML = html;\n    window.__bhWxTries = 0; try { var __h2 = btn.querySelector(\".bh-wx-hi\"); if (__h2 && /\\d/.test(__h2.textContent)) localStorage.setItem(\"bhWxLast\", JSON.stringify({ v: __h2.textContent, t: Date.now() })); } catch (e) {}\n    root.setAttribute(\"data-state\", \"ready\");\n  }).catch(function () {\n    root.setAttribute(\"data-state\", \"error\");\n    btn.querySelector(\".bh-wx-date\").textContent = \"Forecast\";\n  });\n})();</script>";
    if (html.includes("</head>")) { html = html.replace("</head>", wxCss + "</head>"); changed = true; }
    if (html.includes('id="header-reserve"') && !html.includes('id="bh-wx"')) {
      html = html.replace(/(<a class="btn-gold" id="header-reserve")/, wxHtml + "$1");
      changed = true;
    }
    if (html.includes("</body>")) { html = html.replace("</body>", wxJs + "</body>"); changed = true; }
  }

  // bh-v304-wx-static: display-only cursor, no forecast-day hover (after v3 CSS so it wins the cascade)
  if (!html.includes("bh-v304-wx-static")) {
    var wxV304Css = "<style id=\"bh-v304-wx-static\">.bh-wx-trigger{cursor:default}.bh-wx-day:hover{background:transparent}</style>";
    if (html.includes('id="bh-wx-7day-v3"')) {
      html = html.replace(/<style id="bh-wx-7day-v3"[^>]*>[\s\S]*?<\/style>/, function (m) { return m + wxV304Css; });
      changed = true;
    } else if (html.includes("</head>")) {
      html = html.replace("</head>", wxV304Css + "</head>");
      changed = true;
    }
  }


  // bh-wx-7day-fix-v1: force tablet visibility + scrollable 7-day panel
  if (!html.includes("bh-wx-7day-fix-v1")) {
    var wxFixCss = "<style id=\"bh-wx-7day-fix-v1\">.bh-wx{display:inline-flex!important;visibility:visible!important;opacity:1!important;flex:0 0 auto!important;position:relative!important;z-index:320!important}.bh-wx-panel{position:absolute!important;top:calc(100% + 10px)!important;right:0!important;left:auto!important;max-height:min(70vh,24rem)!important;overflow-y:auto!important;-webkit-overflow-scrolling:touch!important;overscroll-behavior:contain!important}.bh-wx-days{display:flex!important;flex-direction:column!important;gap:.15rem!important}@media (max-width:1023px){header,nav,.nav-end{overflow:visible!important}.nav-end{gap:.35rem!important;min-width:0!important}.bh-mnav,.bh-mnav-house,.nav-more{min-width:0!important;flex:1 1 auto!important}.bh-wx{display:inline-flex!important;visibility:visible!important;opacity:1!important;flex:0 0 auto!important;margin-left:.2rem!important;margin-right:.2rem!important}#header-reserve,nav .nav-end>a.btn-gold{display:inline-flex!important;visibility:visible!important;flex:0 0 auto!important;margin-left:0!important}.bh-wx-panel{max-height:min(65vh,22rem)!important}}@media (max-width:767px){.bh-wx{margin-left:auto!important}.bh-wx-panel{position:absolute!important;top:calc(100% + 8px)!important;right:0!important;left:auto!important;width:min(18rem,calc(100vw - 24px))!important;min-width:0!important;max-height:min(60vh,20rem)!important}}</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", wxFixCss + "</head>"); changed = true; }
  }


  // bh-wx-trigger-nodate-v1: trigger shows icon + temp only; dates stay in dropdown
  if (!html.includes("bh-wx-trigger-nodate-v1")) {
    var wxNoDateCss = "<style id=\"bh-wx-trigger-nodate-v1\">.bh-wx-trigger .bh-wx-date{display:none!important;width:0!important;height:0!important;overflow:hidden!important;margin:0!important;padding:0!important}</style>";
    if (html.includes("</head>")) {
      html = html.replace("</head>", wxNoDateCss + "</head>");
      changed = true;
    }
    // Patch inline weather script if present: stop writing date onto trigger
    html = html.replace(
      /btn\.querySelector\(\"\.bh-wx-date\"\)\.textContent\s*=\s*label\(d\.time\[0\]\);/g,
      'var __bhWxDate=btn.querySelector(".bh-wx-date");if(__bhWxDate){__bhWxDate.textContent="";__bhWxDate.hidden=true;}'
    );
    html = html.replace(
      /btn\.querySelector\(\"\.bh-wx-date\"\)\.textContent\s*=\s*\"Forecast\";/g,
      'var __bhWxDate=btn.querySelector(".bh-wx-date");if(__bhWxDate){__bhWxDate.hidden=true;}'
    );
    changed = true;
  }




  // bh-wx-ev-panel-viewport-v1: keep weather/events dropdowns fully on-screen (tablet/mobile)
  if (!html.includes("bh-wx-ev-panel-viewport-v1")) {
    var panelViewCss = "<style id=\"bh-wx-ev-panel-viewport-v1\">"
      + "@media (max-width:1023px){.bh-wx-panel,.bh-ev-panel{position:fixed!important;top:calc(var(--nav-h,68px) + 8px)!important;left:8px!important;right:8px!important;width:auto!important;min-width:0!important;max-width:none!important}}"
      + "@media (max-width:767px){.bh-wx-panel,.bh-ev-panel{left:8px!important;right:8px!important;max-height:min(60vh,20rem)!important}}"
      + "</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", panelViewCss + "</head>"); changed = true; }
  }

  // bh-wx-panel-tight-v1: mobile — close day/condition gap; shrink panel to content width
  if (!html.includes("bh-wx-panel-tight-v1")) {
    var wxTightCss = "<style id=\"bh-wx-panel-tight-v1\">"
      + "@media (max-width:767px){"
      + ".bh-wx-panel{width:max-content!important;max-width:calc(100vw - 16px)!important;min-width:0!important;left:auto!important;right:8px!important;padding:.42rem .45rem!important}"
      + ".bh-wx-day{grid-template-columns:auto auto auto auto!important;gap:.25rem .32rem!important;padding:.36rem .28rem!important;justify-content:start!important}"
      + ".bh-wx-day .bh-wx-dlabel{white-space:nowrap!important}"
      + "}"
      + "</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", wxTightCss + "</head>"); changed = true; }
  }


  // bh-local-events-v3: Local Events left of weather; click-throughs; omit expired; static shortlist (show 6-8)
  if (true) { // refresh local events on every homepage response
    html = html.replace(/<style id="bh-local-events-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<script id="bh-local-events-js"[\s\S]*?<\/script>/g, "");
    html = html.replace(/<div class="bh-ev"[\s\S]*?<\/div>(?=\s*(?:<div class="bh-wx"|<a class="btn-gold" id="header-reserve"))/g, "");
    var evCss = "<style id=\"bh-local-events-v3\">.bh-ev{position:relative;flex:0 0 auto;display:inline-flex;align-items:center;margin:0 .2rem 0 .35rem;z-index:321;visibility:visible;opacity:1}\n.bh-ev-trigger{appearance:none;border:1px solid rgba(242,237,228,.22);background:rgba(20,20,16,.55);color:var(--cream,#F2EDE4);cursor:pointer;display:inline-flex;align-items:center;gap:.4rem;padding:.35rem .6rem;border-radius:999px;font-family:Jost,system-ui,sans-serif;line-height:1;min-height:2.25rem;flex:0 0 auto;white-space:nowrap}\n.bh-ev-trigger:focus-visible{outline:2px solid rgba(201,169,110,.7);outline-offset:2px}\n.bh-ev-trigger .bh-ev-label{font-size:.68rem;font-weight:400;letter-spacing:.06em;text-transform:uppercase}\n.bh-ev-trigger .bh-ev-label-short{display:none}\n.bh-ev-trigger .bh-ev-caret{width:.45rem;height:.45rem;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);opacity:.7;margin-left:.05rem;transition:transform .18s ease}\n.bh-ev[open] .bh-ev-caret{transform:rotate(225deg);margin-top:.2rem}\n.bh-ev-panel{display:none;position:absolute;top:calc(100% + 10px);right:0;left:auto;width:min(22rem,calc(100vw - 24px));max-height:min(70vh,28rem);overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:.55rem;background:rgba(13,13,11,.97);border:1px solid rgba(242,237,228,.2);border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,.45);z-index:410}\n.bh-ev[open] .bh-ev-panel{display:flex;flex-direction:column;gap:.2rem}\n.bh-ev-panel-title{font-family:Jost,system-ui,sans-serif;font-size:.58rem;letter-spacing:.14em;text-transform:uppercase;color:rgba(201,169,110,.9);padding:.2rem .35rem .45rem;flex:0 0 auto}\n.bh-ev-list{display:flex;flex-direction:column;gap:.15rem}\n.bh-ev-item{display:flex;flex-direction:column;gap:.18rem;padding:.55rem .5rem;border-radius:8px;color:var(--cream,#F2EDE4);text-decoration:none;font-family:Jost,system-ui,sans-serif;border:1px solid transparent}\n.bh-ev-item:hover,.bh-ev-item:focus-visible{background:rgba(242,237,228,.06);border-color:rgba(201,169,110,.28);outline:none}\n.bh-ev-item-name{font-size:.78rem;font-weight:400;letter-spacing:.02em;line-height:1.25;color:var(--cream,#F2EDE4)}\n.bh-ev-item-date{font-size:.62rem;letter-spacing:.04em;color:rgba(201,169,110,.92)}\n.bh-ev-item-desc{font-size:.66rem;line-height:1.35;color:rgba(242,237,228,.72)}\n.bh-ev-empty{margin:0;padding:.55rem .45rem;font-family:Jost,system-ui,sans-serif;font-size:.68rem;line-height:1.4;color:rgba(242,237,228,.72)}\n.bh-ev-empty a{color:rgba(201,169,110,.95)}\n@media (max-width:1023px){\n  header,nav,.nav-end{overflow:visible!important}\n  .bh-ev{display:inline-flex!important;visibility:visible!important;opacity:1!important;flex:0 0 auto!important;margin-left:.15rem!important;margin-right:.15rem!important;order:1}\n  .bh-wx{order:2}\n  #header-reserve,nav .nav-end>a.btn-gold{order:3}\n  .bh-ev-trigger{padding:.3rem .5rem;gap:.32rem}\n  .bh-ev-trigger .bh-ev-label{font-size:.6rem;letter-spacing:.05em}\n  .bh-ev-panel{max-height:min(65vh,26rem)}\n}\n@media (max-width:767px){\n  .bh-ev{margin-left:auto!important;margin-right:.18rem!important}\n  .bh-wx{margin-left:0!important;margin-right:.18rem!important}\n  .bh-ev-trigger{min-height:2.25rem;min-width:2.25rem;padding:.38rem .48rem}\n  .bh-ev-trigger .bh-ev-label-full{display:none}\n  .bh-ev-trigger .bh-ev-label-short{display:inline}\n  .bh-ev-panel{position:absolute;top:calc(100% + 8px);right:0;left:auto;width:min(20rem,calc(100vw - 16px));min-width:0;max-height:min(58vh,22rem)}\n  .bh-ev-item{padding:.62rem .5rem}\n}</style>";
    var evHtml = "<div class=\"bh-ev\" id=\"bh-ev\"><button type=\"button\" class=\"bh-ev-trigger\" id=\"bh-ev-trigger\" aria-expanded=\"false\" aria-controls=\"bh-ev-panel\" aria-label=\"Local events in Breckenridge\"><span class=\"bh-ev-label bh-ev-label-full\">Local Events</span><span class=\"bh-ev-label bh-ev-label-short\">Events</span><span class=\"bh-ev-caret\" aria-hidden=\"true\"></span></button><div class=\"bh-ev-panel\" id=\"bh-ev-panel\" role=\"region\" aria-label=\"Local events\" hidden><div class=\"bh-ev-panel-title\">Breckenridge · Local events</div><div class=\"bh-ev-list\" id=\"bh-ev-list\"></div></div></div>";
    var evJs = "<script id=\"bh-local-events-js\">(function () {\n  var root = document.getElementById(\"bh-ev\");\n  var btn = document.getElementById(\"bh-ev-trigger\");\n  var panel = document.getElementById(\"bh-ev-panel\");\n  var list = document.getElementById(\"bh-ev-list\");\n  if (!root || !btn || !panel || !list) return;\n\n  // Static guest shortlist. Live GoBreck pull is not feasible from the page:\n  // no public events REST route, and gobreck.com/events HTML is CORS-blocked\n  // for browser fetch. Worker-side scrape would be fragile without a stable feed.\n  var EVENTS = [\n    {\n      name: \"Lighting of Breckenridge\",\n      date: \"December 5\",\n      start: \"2026-12-05\",\n      end: \"2026-12-05\",\n      desc: \"Dog parade, Santa race, and the town lighting on Main Street.\",\n      href: \"https://gobreck.com/event/lighting-breckenridge-race-santas/\"\n    },\n    {\n      name: \"Ullr Fest\",\n      date: \"December 17\\u201319\",\n      start: \"2026-12-17\",\n      end: \"2026-12-19\",\n      desc: \"Pray-for-snow festival with a Main Street parade, shot ski, and bonfire.\",\n      href: \"https://gobreck.com/event/ullr-fest/\"\n    },\n    {\n      name: \"New Year\\u2019s Eve\",\n      date: \"December 31\",\n      start: \"2026-12-31\",\n      end: \"2026-12-31\",\n      desc: \"Peak 9 torchlight parade, then fireworks over town.\",\n      href: \"https://gobreck.com/event/new-years-eve-in-breckenridge/\"\n    },\n    {\n      name: \"International Snow Sculpture Championships\",\n      date: \"Starting January 23\",\n      start: \"2027-01-23\",\n      end: \"2027-02-02\",\n      desc: \"Teams carve snow blocks on the Riverwalk. Viewing runs through February 2.\",\n      href: \"https://gobreck.com/event/international-snow-sculpture-championships/\"\n    }\n  ];\n\n  function esc(s) {\n    return String(s)\n      .replace(/&/g, \"&amp;\")\n      .replace(/</g, \"&lt;\")\n      .replace(/>/g, \"&gt;\")\n      .replace(/\"/g, \"&quot;\");\n  }\n\n  function todayStamp() {\n    var d = new Date();\n    var y = d.getFullYear();\n    var m = d.getMonth() + 1;\n    var day = d.getDate();\n    return y + \"-\" + (m < 10 ? \"0\" : \"\") + m + \"-\" + (day < 10 ? \"0\" : \"\") + day;\n  }\n\n  function stampShift(stamp, days) {\n    var p = String(stamp).split(\"-\");\n    var d = new Date(+p[0], +p[1] - 1, +p[2]);\n    d.setDate(d.getDate() + days);\n    var y = d.getFullYear();\n    var m = d.getMonth() + 1;\n    var day = d.getDate();\n    return y + \"-\" + (m < 10 ? \"0\" : \"\") + m + \"-\" + (day < 10 ? \"0\" : \"\") + day;\n  }\n  function inNextDays(stamp, today, horizon) {\n    return !!stamp && stamp >= today && stamp <= horizon;\n  }\n  var MAX_EVENTS = 8;\n  function activeEvents() {\n    var today = todayStamp();\n    var horizon = stampShift(today, 60);\n    var out = [];\n    for (var i = 0; i < EVENTS.length; i++) {\n      var e = EVENTS[i];\n      if (e.end && e.end < today) continue;\n      if (inNextDays(e.start, today, horizon) || inNextDays(e.end, today, horizon)) out.push(e);\n    }\n    return out.slice(0, MAX_EVENTS);\n  }\n\n  function closeWeather() {\n    var wx = document.getElementById(\"bh-wx\");\n    var wxBtn = document.getElementById(\"bh-wx-trigger\");\n    var wxPanel = document.getElementById(\"bh-wx-panel\");\n    if (!wx) return;\n    wx.removeAttribute(\"open\");\n    if (wxBtn) wxBtn.setAttribute(\"aria-expanded\", \"false\");\n    if (wxPanel) wxPanel.hidden = true;\n  }\n\n  function setOpen(on) {\n    if (on) {\n      closeWeather();\n      root.setAttribute(\"open\", \"\");\n      btn.setAttribute(\"aria-expanded\", \"true\");\n      panel.hidden = false;\n      panel.scrollTop = 0;\n    } else {\n      root.removeAttribute(\"open\");\n      btn.setAttribute(\"aria-expanded\", \"false\");\n      panel.hidden = true;\n    }\n  }\n\n  function render() {\n    var items = activeEvents();\n    var html = \"\";\n    for (var i = 0; i < items.length; i++) {\n      var e = items[i];\n      html +=\n        '<a class=\"bh-ev-item\" href=\"' +\n        esc(e.href) +\n        '\" target=\"_blank\" rel=\"noopener noreferrer\">' +\n        '<span class=\"bh-ev-item-name\">' +\n        esc(e.name) +\n        \"</span>\" +\n        '<span class=\"bh-ev-item-date\">' +\n        esc(e.date) +\n        \"</span>\" +\n        '<span class=\"bh-ev-item-desc\">' +\n        esc(e.desc) +\n        \"</span>\" +\n        \"</a>\";\n    }\n    if (!html) {\n      html =\n        '<p class=\"bh-ev-empty\">No upcoming local events in the shortlist right now. Check <a href=\"https://gobreck.com/events/\" target=\"_blank\" rel=\"noopener noreferrer\">GoBreck Events</a>.</p>';\n    }\n    list.innerHTML = html;\n  }\n\n  render();\n\n  btn.addEventListener(\"click\", function (e) {\n    e.preventDefault();\n    e.stopPropagation();\n    setOpen(!root.hasAttribute(\"open\"));\n  });\n  document.addEventListener(\n    \"pointerdown\",\n    function (e) {\n      if (!root.contains(e.target)) setOpen(false);\n    },\n    true\n  );\n  document.addEventListener(\"keydown\", function (e) {\n    if (e.key === \"Escape\") setOpen(false);\n  });\n})();</script>";
    if (html.includes("</head>")) { html = html.replace("</head>", evCss + "</head>"); changed = true; }
    if (!html.includes('id="bh-ev"')) {
      if (html.includes('id="bh-wx"')) {
        html = html.replace(/(<div class="bh-wx"\s+id="bh-wx")/, evHtml + "$1");
        changed = true;
      } else if (html.includes('id="header-reserve"')) {
        html = html.replace(/(<a class="btn-gold" id="header-reserve")/, evHtml + "$1");
        changed = true;
      }
    }
    if (html.includes("</body>")) { html = html.replace("</body>", evJs + "</body>"); changed = true; }
  }


  // bh-hero-final-v2: strip hero brand/location; do NOT force lede/facts visible
  {
    html = html.replace(/<style id="bh-hero-title-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-final-v\d+"[\s\S]*?<\/style>/g, "");
    if (!html.includes("bh-hero-final-v2") && html.includes("</head>")) {
      html = html.replace("</head>", "<style id=\"bh-hero-final-v2\">.hero-inner>h1,.hero h1,.hero-inner h1,.hero-inner>.hero-loc,.hero-inner>p.eyebrow,.hero p.eyebrow,.hero-loc,.hero-inner>.hero-facts,.hero .hero-facts,.hero-facts{display:none!important;visibility:hidden!important;opacity:0!important;height:0!important;max-height:0!important;margin:0!important;padding:0!important;overflow:hidden!important;font-size:0!important;line-height:0!important;position:absolute!important;left:-10000px!important;width:1px!important;clip:rect(0,0,0,0)!important;pointer-events:none!important}</style>" + "</head>");
      changed = true;
    }
    html = html.replace(/<p class=\"hero-loc\">[\s\S]*?<\/p>/gi, "");
    html = html.replace(/<p class=\"eyebrow\">\s*Breckenridge,\s*Colorado\s*<\/p>/gi, "");
    html = html.replace(/<p class=\"eyebrow\">\s*BRECKENRIDGE,\s*COLORADO\s*<\/p>/gi, "");
    (function () {
      var inner = html.indexOf('<div class="hero-inner">');
      if (inner < 0) return;
      var guard = 0;
      while (guard++ < 5) {
        var h1 = html.indexOf("<h1", inner);
        if (h1 < 0) return;
        var lede = html.indexOf('class="hero-lede"', inner);
        var facts = html.indexOf('class="hero-facts"', inner);
        var limit = Math.min(lede > 0 ? lede : inner + 4000, facts > 0 ? facts : inner + 4000);
        if (h1 > limit) return;
        var close = html.indexOf("</h1>", h1);
        if (close < 0) return;
        html = html.slice(0, h1) + html.slice(close + 5);
        changed = true;
      }
    })();
  }


  // bh-house-stat-beds-v3: keep existing .h-stat gold separators; "3 bedroom, 3 bath" (CSS uppercases)
  if (!html.includes("bh-house-stat-beds-v3")) {
    html = html.replace(/<!--\s*bh-house-stat-beds-v\d+\s*-->/g, "");
    var houseStatTarget = '<p class="h-stat"><span>2,700 sq ft</span><span>3 bedroom, 3 bath</span><span>sleeps 8</span></p>';
    var houseBlockRe = /(<section[^>]*id="house"[^>]*>[\s\S]*?)(<p class="h-stat">[\s\S]*?<\/p>)/i;
    if (houseBlockRe.test(html)) {
      html = html.replace(houseBlockRe, "$1" + houseStatTarget);
      changed = true;
    }
    // Also rewrite any leftover shorter label if the full h-stat block was already present
    html = html.replace(/(<p class="h-stat">[\s\S]*?<span>)3 bed, 3 bath(<\/span>)/i, "$13 bedroom, 3 bath$2");
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-house-stat-beds-v3 -->" + "</head>");
      changed = true;
    }
  }


  // bh-header-aframe-style-v2: header A-frame italic Playfair; locked casing
  if (!html.includes("bh-header-aframe-style-v2")) {
    html = html.replace(/<style id="bh-header-aframe-style-v\d+"[\s\S]*?<\/style>/g, "");
    var hdrAframeCss = "<style id=\"bh-header-aframe-style-v2\">.nav-logo .nav-wordmark{display:inline-flex!important;align-items:baseline!important;gap:0!important;column-gap:0!important;word-spacing:-0.12em!important;letter-spacing:-0.01em!important;white-space:nowrap!important;text-transform:none!important}.nav-logo .nav-wordmark em,.nav-logo .nav-wordmark i,.nav-logo .nav-wordmark .aframe{font-family:\"Playfair Display\",\"Cormorant Garamond\",serif!important;font-style:italic!important;font-weight:400!important;font-size:1.05em!important;letter-spacing:-0.03em!important;margin-left:0.06em!important;padding-left:0!important;text-transform:none!important;color:inherit!important;-webkit-text-fill-color:currentColor!important;}</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", hdrAframeCss + "</head>"); changed = true; }
    html = html.replace(/(<span class="nav-wordmark">)[\s\S]*?(<\/span>)/i, '$1Breckhaus <em>A-frame</em>$2');
    changed = true;
  }



  // bh-hero-fourline-v8: enlarge lockup to match caller yesterday reference; strip competing restores
  if (!html.includes("bh-hero-fourline-v8")) {
    html = html.replace(/<style id="bh-hero-final-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-line-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-aframe-mid-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-fourline-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-pos-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-debrand-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-breckhaus-restore-v\d+"[\s\S]*?<\/style>/g, "");
    var heroFourCss = "<style id=\"bh-hero-fourline-v8\">"
      + ".hero-inner{position:absolute!important;inset:0!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important;display:flex!important;flex-direction:column!important;justify-content:center!important;align-items:flex-start!important;gap:0!important;z-index:2!important;box-sizing:border-box!important;pointer-events:none!important;transform:translate(-1vw,-10vh)!important}"
      + ".hero-inner>h1,.hero h1,.hero-inner h1,.hero-inner>.hero-loc,.hero-inner>p.eyebrow,.hero p.eyebrow,.hero-loc,.hero-inner>.hero-facts,.hero .hero-facts,.hero-facts,.hero-fact-val,.hero-fact-lbl,.hero-place,.hero-lede .hl,.hero-lede .hl1,.hero-lede .hl2,.hero-aframe--solo,.hero-aframe--lockup{display:none!important;visibility:hidden!important;opacity:0!important;height:0!important;max-height:0!important;margin:0!important;padding:0!important;overflow:hidden!important;font-size:0!important;line-height:0!important;position:absolute!important;left:-10000px!important;width:1px!important;clip:rect(0,0,0,0)!important;pointer-events:none!important}"
      + ".hero-brand,.hero-aframe,.hero-lede,.hero-mins{display:block!important;visibility:visible!important;opacity:1!important;position:relative!important;left:auto!important;top:auto!important;transform:none!important;width:auto!important;max-width:min(94vw,42rem)!important;margin:0!important;padding:0 0 0 clamp(1rem,3.5vw,2.5rem)!important;text-align:left!important;pointer-events:none!important;z-index:3!important;white-space:nowrap!important;text-shadow:0 1px 1px rgba(0,0,0,.75),0 2px 18px rgba(0,0,0,.55)!important}"
      /* Mobile base — Nov 9 .hero h1 */
      + ".hero-brand{font-family:\"Playfair Display\",\"Cormorant Garamond\",serif!important;font-style:normal!important;font-weight:400!important;font-size:clamp(3.05rem,13vw,4.85rem)!important;line-height:.92!important;letter-spacing:-.01em!important;text-transform:none!important;color:rgba(242,237,228,.96)!important;-webkit-text-fill-color:rgba(242,237,228,.96)!important}"
      + ".hero-aframe{font-family:\"Playfair Display\",\"Cormorant Garamond\",serif!important;font-style:italic!important;font-weight:400!important;font-size:clamp(3.05rem,13vw,4.85rem)!important;line-height:.92!important;letter-spacing:-.01em!important;margin-top:0!important;text-transform:none!important;color:rgba(196,194,186,.96)!important;-webkit-text-fill-color:rgba(196,194,186,.96)!important}"
      + ".hero-aframe em{font-style:italic!important;font-weight:400!important;color:rgba(196,194,186,.96)!important;-webkit-text-fill-color:rgba(196,194,186,.96)!important}"
      + ".hero-lede,.hero-mins{font-family:Jost,system-ui,sans-serif!important;font-style:normal!important;font-weight:400!important;font-size:1.075rem!important;line-height:1.65!important;letter-spacing:.01em!important;white-space:normal!important;max-width:34rem!important;color:rgba(196,194,186,.96)!important;-webkit-text-fill-color:rgba(196,194,186,.96)!important}"
      + ".hero-lede{margin-top:1rem!important}"
      + ".hero-mins{margin-top:.35rem!important}"
      /* Tablet+ — Nov 9 @media (min-width:768px) */
      + "@media (min-width:768px){.hero-brand,.hero-aframe{font-size:clamp(4.75rem,9.5vw,6.85rem)!important}.hero-lede,.hero-mins{font-size:1.145rem!important;max-width:38rem!important}.hero-inner{padding-bottom:3.2rem!important}}"
      /* Desktop — match yesterday lockup (~7.25rem); apply from 1024 */
      + "@media (min-width:1024px){.hero-brand,.hero-aframe{font-size:7.25rem!important}.hero-inner{padding:0 2.5rem 4.2rem!important}.hero-lede,.hero-mins{font-size:1.145rem!important;max-width:38rem!important}}"
      + "@media (max-width:767px){.hero-brand,.hero-aframe,.hero-lede,.hero-mins{padding-left:.85rem!important}.hero-brand,.hero-aframe{white-space:normal!important;max-width:92vw!important}.hero-lede,.hero-mins{max-width:90vw!important}}"
      + "</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", heroFourCss + "</head>"); changed = true; }
    var heroInnerHtml = '<div class="hero-inner"><p class="hero-brand">Breckhaus</p><p class="hero-aframe"><em>Aframe</em></p><p class="hero-lede">Elevated living in high country.</p><p class="hero-mins">12 minutes to Breckenridge.</p></div>';
    var heroRep = replaceBalancedOpenTag(html, /<div class="hero-inner"[^>]*>/i, heroInnerHtml);
    html = heroRep.html; if (heroRep.changed) changed = true;
    html = html.replace(/<div class="hero-facts"[\s\S]*?<\/div>/gi, "");
    if (!html.includes("hero-brand") || !html.includes("hero-mins") || html.includes(">A-frame<") || html.includes("Breck House") || !html.includes("high country.</p>") || !html.includes("12 minutes to Breckenridge.</p>")) {
      html = html.replace(/<p class="hero-aframe"[^>]*>[\s\S]*?<\/p>/i, '<p class="hero-aframe"><em>Aframe</em></p>');
      html = html.replace(/<div class="hero-inner"[^>]*>[\s\S]*?<\/div>/i, heroInnerHtml);
      changed = true;
    }
    html = html.replace(/Sleeps\s*8\.\s*Hot tub,[^<]*/gi, "");
    html = html.replace(/Elevated living in the high country\.?/gi, "");
    html = html.replace(/Mt\.\s*Quandary views\.?/gi, "");
    html = html.replace(/<p class="hero-loc">[\s\S]*?<\/p>/gi, "");
    // Only strip hero Breckenridge eyebrows — do NOT remove section labels like "The house"
    html = html.replace(/<p class="eyebrow">\s*Breckenridge,\s*Colorado\s*<\/p>/gi, "");
    html = html.replace(/<p class="eyebrow">\s*BRECKENRIDGE,\s*COLORADO\s*<\/p>/gi, "");
    (function () {
      var inner = html.indexOf('<div class="hero-inner">');
      if (inner < 0) return;
      var guard = 0;
      while (guard++ < 5) {
        var h1 = html.indexOf("<h1", inner);
        if (h1 < 0) return;
        var close = html.indexOf("</h1>", h1);
        if (close < 0) return;
        if (h1 - inner > 4000) return;
        html = html.slice(0, h1) + html.slice(close + 5);
        changed = true;
      }
    })();
    changed = true;
  }

  // bh-hero-lockup-pos-v1: shift lockup down + right toward window wall; bottom pad clears sauna
  if (!html.includes("bh-hero-lockup-pos-v1")) {
    html = html.replace(/<style id="bh-hero-pos-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-hero-lockup-pos-v\d+"[\s\S]*?<\/style>/g, "");
    var heroPosCss = "<style id=\"bh-hero-lockup-pos-v1\">"
      + ".hero-inner{justify-content:flex-end!important;align-items:flex-start!important;"
      + "transform:translate(clamp(.35rem,5.5vw,4rem),0)!important;"
      + "padding:0 0 clamp(6.5rem,24vh,11.5rem) clamp(.85rem,4.5vw,2.75rem)!important}"
      + "@media (min-width:768px){.hero-inner{transform:translate(clamp(1rem,7.5vw,5.75rem),0)!important;"
      + "padding:0 0 clamp(6.25rem,23vh,11rem) clamp(1.15rem,5.5vw,3.25rem)!important}}"
      + "@media (min-width:1024px){.hero-inner{transform:translate(clamp(1.75rem,8.5vw,7rem),0)!important;"
      + "padding:0 0 clamp(5.75rem,21vh,10.25rem) clamp(1.5rem,6.5vw,3.75rem)!important}}"
      + "@media (max-width:767px){.hero-inner{transform:translate(.25rem,0)!important;"
      + "padding:0 0 clamp(5.25rem,19vh,8.75rem) .85rem!important}}"
      + "</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", heroPosCss + "</head>"); changed = true; }
  }

  // bh-house-eyebrow-v1: restore yellow "The house" label above .h-stat
  if (!html.includes("bh-house-eyebrow-v1")) {
    var houseEyebrow = '<p class="eyebrow">The house</p>';
    var houseHeadRe = /(<section[^>]*id="house"[^>]*>[\s\S]*?<div>\s*)(?:<p class="eyebrow">[\s\S]*?<\/p>\s*)?(<p class="h-stat">)/i;
    if (houseHeadRe.test(html)) {
      html = html.replace(houseHeadRe, "$1" + houseEyebrow + "\n            $2");
      changed = true;
    }
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-house-eyebrow-v1 -->" + "</head>");
      changed = true;
    }
  }



  // bh-hero-aframe-putty-v2: yesterday putty italic Aframe (no hyphen)
  if (!html.includes("bh-hero-aframe-putty-v2")) {
    html = html.replace(/<style id="bh-hero-aframe-putty-v\d+"[\s\S]*?<\/style>/g, "");
    var puttyCss = "<style id=\"bh-hero-aframe-putty-v2\">.hero-aframe,.hero-aframe em{font-family:\"Playfair Display\",\"Cormorant Garamond\",serif!important;font-style:italic!important;font-weight:400!important;color:rgba(196,194,186,.96)!important;-webkit-text-fill-color:rgba(196,194,186,.96)!important}</style>";
    if (html.includes("</head>")) { html = html.replace("</head>", puttyCss + "</head>"); changed = true; }
    html = html.replace(/<p class="hero-aframe"[^>]*>[\s\S]*?<\/p>/i, '<p class="hero-aframe"><em>Aframe</em></p>');
    html = html.replace(/>A-frame</gi, '>Aframe<');
    html = html.replace(/>A-Frame</gi, '>Aframe<');
    changed = true;
  }

  // bh-house-lede-v1: house intro without hero phrase; cathedral + guest essentials
  if (!html.includes("bh-house-lede-v1")) {
    var houseLede = "Experience architectural alpine living beneath sweeping cathedral ceilings. Sleeps eight, with a hot tub, barrel sauna, and Mount Quandary views\u2014just twelve minutes from downtown Breckenridge.";
    var houseLedeRe = /(<section[^>]*id="house"[^>]*>[\s\S]*?<p class="lede">)[\s\S]*?(<\/p>)/i;
    var houseLedeNext = html.replace(houseLedeRe, "$1" + houseLede + "$2");
    if (houseLedeNext !== html) {
      html = houseLedeNext;
      changed = true;
    }
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-house-lede-v1 -->" + "</head>");
      changed = true;
    }
  }



  // bh-compact-menu-v4: tablet/mobile = single Menu (links + Events + weather) + Reserve; desktop unchanged
  if (!html.includes("bh-compact-menu-v4")) {
    html = html.replace(/<style id="bh-tablet-menu-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-compact-menu-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<style id="bh-mobile-header-dense-v\d+"[\s\S]*?<\/style>/g, "");
    html = html.replace(/<script id="bh-tablet-menu-js"[\s\S]*?<\/script>/g, "");
    html = html.replace(/<script id="bh-compact-menu-js"[\s\S]*?<\/script>/g, "");
    var cMenuCss = "<style id=\"bh-compact-menu-v4\">"
      + "@media (max-width:1023px){"
      + "header,nav,.nav-end{overflow:visible!important}"
      + "nav{display:flex!important;align-items:center!important;gap:.45rem!important;min-width:0!important}"
      + ".nav-logo{flex:0 0 auto!important;min-width:0!important}"
      + ".nav-end{flex:1 1 auto!important;min-width:0!important;display:flex!important;align-items:center!important;justify-content:flex-end!important;gap:.35rem!important}"
      + ".nav-links,.nav-more,.bh-mnav{display:none!important;visibility:hidden!important;pointer-events:none!important}"
      + ".nav-end > a:not(#header-reserve):not(.btn-gold){display:none!important}"
      /* Single Menu + Reserve on the bar; Events/weather stay in DOM but off-bar */
      + ".bh-tmenu{position:relative!important;display:flex!important;align-items:center!important;flex:0 0 auto!important;order:0!important;margin-right:auto!important;z-index:330!important}"
      + ".bh-tmenu>summary{list-style:none!important;cursor:pointer!important;display:inline-flex!important;align-items:center!important;gap:.3rem!important;min-height:2.25rem!important;padding:.35rem .62rem!important;border:1px solid rgba(242,237,228,.22)!important;border-radius:999px!important;background:rgba(20,20,16,.55)!important;color:var(--cream,#F2EDE4)!important;font-family:Jost,system-ui,sans-serif!important;font-size:.66rem!important;font-weight:400!important;letter-spacing:.08em!important;text-transform:uppercase!important;white-space:nowrap!important}"
      + ".bh-tmenu>summary::-webkit-details-marker{display:none}"
      + ".bh-tmenu>summary::after{content:\"\";display:inline-block;width:.42rem;height:.42rem;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg);opacity:.75;margin-top:-.12rem}"
      + ".bh-tmenu[open]>summary::after{transform:rotate(225deg);margin-top:.15rem}"
      + ".bh-tmenu-panel{position:absolute!important;top:calc(100% + 8px)!important;left:0!important;min-width:13.5rem!important;max-height:min(72vh,28rem)!important;overflow-y:auto!important;padding:.45rem!important;background:rgba(13,13,11,.97)!important;border:1px solid rgba(242,237,228,.2)!important;border-radius:12px!important;box-shadow:0 14px 40px rgba(0,0,0,.45)!important;display:flex!important;flex-direction:column!important;gap:.08rem!important;z-index:420!important}"
      + ".bh-tmenu-panel a,.bh-tmenu-panel button.bh-tmenu-action{display:block!important;width:100%!important;text-align:left!important;padding:.55rem .6rem!important;border-radius:8px!important;border:0!important;background:transparent!important;color:var(--cream,#F2EDE4)!important;text-decoration:none!important;font-family:Jost,system-ui,sans-serif!important;font-size:.72rem!important;letter-spacing:.06em!important;text-transform:uppercase!important;cursor:pointer!important}"
      + ".bh-tmenu-panel a:hover,.bh-tmenu-panel a:focus-visible,.bh-tmenu-panel button.bh-tmenu-action:hover,.bh-tmenu-panel button.bh-tmenu-action:focus-visible{background:rgba(242,237,228,.06)!important;outline:none!important}"
      + ".bh-tmenu-sep{height:1px!important;margin:.35rem .35rem!important;background:rgba(242,237,228,.14)!important;flex:0 0 auto!important}"
      + ".bh-tmenu-panel .bh-tmenu-action{color:rgba(201,169,110,.95)!important;letter-spacing:.08em!important}"
      + "#header-reserve,nav .nav-end>a.btn-gold{flex:0 0 auto!important;display:inline-flex!important;visibility:visible!important;opacity:1!important;order:3!important;margin-left:0!important;white-space:nowrap!important}"
      /* Park Events + weather off the congested bar; panels open fixed under header */
      + ".bh-ev,.bh-wx{position:fixed!important;top:calc(var(--nav-h,68px) + 6px)!important;right:10px!important;left:auto!important;width:0!important;height:0!important;margin:0!important;padding:0!important;overflow:visible!important;z-index:410!important;order:unset!important;flex:0 0 auto!important;display:block!important;visibility:visible!important;opacity:1!important;pointer-events:none!important}"
      + ".bh-ev-trigger,.bh-wx-trigger{position:absolute!important;width:1px!important;height:1px!important;opacity:0!important;pointer-events:none!important;overflow:hidden!important;clip:rect(0,0,0,0)!important}"
      + ".bh-ev-panel,.bh-wx-panel{pointer-events:auto!important;position:fixed!important;top:calc(var(--nav-h,68px) + 8px)!important;right:10px!important;left:auto!important;width:min(22rem,calc(100vw - 20px))!important;max-height:min(70vh,28rem)!important}"
      + "}"
      + "@media (min-width:768px) and (max-width:1023px){"
      + "nav{gap:.55rem!important}"
      + ".nav-end{gap:.4rem!important}"
      + ".bh-tmenu{margin-right:auto!important}"
      + "#header-reserve,nav .nav-end>a.btn-gold{padding:.45rem .85rem!important;font-size:.7rem!important;min-height:2.25rem!important}"
      + "}"
      + "@media (max-width:767px){"
      + ":root{--nav-h:76px!important}"
      + "nav{gap:.3rem!important;padding-left:.5rem!important;padding-right:.5rem!important}"
      + ".nav-logo.has-mark .nav-mark{width:48px!important;height:44px!important}"
      + ".bh-tmenu>summary{padding:.32rem .55rem!important;font-size:.62rem!important;min-height:2.25rem!important}"
      + "#header-reserve,nav .nav-end>a.btn-gold{padding:.4rem .7rem!important;font-size:.62rem!important;min-height:2.25rem!important}"
      + ".bh-tmenu-panel{min-width:12.5rem!important;max-height:min(68vh,26rem)!important}"
      + ".bh-ev-panel,.bh-wx-panel{width:min(20rem,calc(100vw - 16px))!important;right:8px!important}"
      + "}"
      + "@media (min-width:1024px){.bh-tmenu{display:none!important}}"
      + "</style>";
    var tMenuHtml = "<details class=\"bh-tmenu\" id=\"bh-tmenu\"><summary>Menu</summary><div class=\"bh-tmenu-panel\" role=\"menu\"><a href=\"#house\">The House</a><a href=\"#flyover\">Flyover</a><a href=\"#reviews\">Reviews</a><a href=\"#gallery\">Photos</a><a href=\"#seasons\">Seasons</a><a href=\"#area\">The area</a><a href=\"#faq\">FAQ</a><a href=\"#contact\">Contact</a><div class=\"bh-tmenu-sep\" role=\"separator\"></div><button type=\"button\" class=\"bh-tmenu-action\" data-bh-open=\"bh-ev\" id=\"bh-tmenu-events\">Local Events</button><button type=\"button\" class=\"bh-tmenu-action\" data-bh-open=\"bh-wx\" id=\"bh-tmenu-weather\">Weather</button></div></details>";
    var tMenuJs = "<script id=\"bh-compact-menu-js\">(function(){var m=document.getElementById(\"bh-tmenu\");if(!m)return;function closeMenu(){m.removeAttribute(\"open\");}function openWidget(id){closeMenu();var root=document.getElementById(id);var btn=document.getElementById(id+\"-trigger\");if(!root||!btn)return;setTimeout(function(){btn.click();},30);}document.addEventListener(\"pointerdown\",function(e){if(!m.contains(e.target))closeMenu();},true);document.addEventListener(\"keydown\",function(e){if(e.key===\"Escape\")closeMenu();});m.querySelectorAll(\"a\").forEach(function(a){a.addEventListener(\"click\",function(){closeMenu();});});m.querySelectorAll(\"button.bh-tmenu-action\").forEach(function(b){b.addEventListener(\"click\",function(e){e.preventDefault();e.stopPropagation();openWidget(b.getAttribute(\"data-bh-open\"));});});})();</script>";
    if (html.includes("</head>")) { html = html.replace("</head>", cMenuCss + "</head>"); changed = true; }
    // Remove existing tmenu / mnav with balanced matching, then insert clean Menu before Events/wx/Reserve
    if (html.includes('id="bh-tmenu"')) {
      var tRep = replaceBalancedOpenTag(html, /<details\s+class="bh-tmenu"[^>]*>/i, "");
      html = tRep.html; if (tRep.changed) changed = true;
    }
    if (html.includes('id="bh-mnav"')) {
      var mRep = replaceBalancedOpenTag(html, /<div\s+class="bh-mnav"[^>]*>/i, "");
      html = mRep.html; if (mRep.changed) changed = true;
    }
    // Scrub orphaned top-level nav links left by prior non-greedy replaces
    html = html.replace(/<\/details>\s*(?:<a href="#[^"]+"[^>]*>[^<]*<\/a>\s*)+/, "");
    html = html.replace(/(?:<a href="#(?:flyover|gallery|faq|contact|layout|reviews|area|seasons|house)"[^>]*>[^<]*<\/a>\s*)+(?=<div class="bh-ev"|<div class="bh-wx"|<a class="btn-gold" id="header-reserve")/g, "");
    if (html.includes('id="bh-ev"')) {
      html = html.replace(/(<div class="bh-ev"\s+id="bh-ev")/, tMenuHtml + "$1");
      changed = true;
    } else if (html.includes('id="bh-wx"')) {
      html = html.replace(/(<div class="bh-wx"\s+id="bh-wx")/, tMenuHtml + "$1");
      changed = true;
    } else if (html.includes('id="header-reserve"')) {
      html = html.replace(/(<a class="btn-gold" id="header-reserve")/, tMenuHtml + "$1");
      changed = true;
    }

    // Rebuild nav-end: Menu + Events + weather + Reserve (Events/weather off-bar via CSS ≤1023; visible on desktop)
    (function () {
      var navStart = html.search(/<nav\b[^>]*>/i);
      if (navStart < 0) return;
      var navOpenEnd = html.indexOf('>', navStart) + 1;
      var navClose = html.toLowerCase().indexOf('</nav>', navOpenEnd);
      if (navClose < 0) return;
      var navInner = html.slice(navOpenEnd, navClose);
      var logoMatch = navInner.match(/<a class="nav-logo[\s\S]*?<\/a>/i);
      var logo = logoMatch ? logoMatch[0] : '';
      var linksMatch = navInner.match(/<ul class="nav-links"[\s\S]*?<\/ul>/i);
      var links = linksMatch ? linksMatch[0] : '';
      var moreMatch = navInner.match(/<details class="nav-more"[\s\S]*?<\/details>/i);
      var more = moreMatch ? moreMatch[0] : '';
      function pullBalanced(fragment, openRe) {
        var m = openRe.exec(fragment);
        if (!m) return { item: '', rest: fragment };
        var start = m.index;
        var tag = (/^<([a-z0-9:-]+)/i.exec(m[0]) || [])[1];
        if (!tag) return { item: '', rest: fragment };
        var i = start + m[0].length;
        var depth = 1;
        var lower = fragment.toLowerCase();
        var t = tag.toLowerCase();
        while (i < fragment.length && depth > 0) {
          var no = lower.indexOf('<' + t, i);
          var nc = lower.indexOf('</' + t, i);
          if (nc < 0) break;
          if (no >= 0 && no < nc) {
            var ch = lower[no + 1 + t.length];
            if (ch === '>' || ch === ' ' || ch === '\n' || ch === '\t' || ch === '/') depth++;
            i = no + 1 + t.length;
            continue;
          }
          depth--;
          if (depth === 0) {
            var closeEnd = lower.indexOf('>', nc) + 1;
            return { item: fragment.slice(start, closeEnd), rest: fragment.slice(0, start) + fragment.slice(closeEnd) };
          }
          i = nc + 2 + t.length;
        }
        return { item: '', rest: fragment };
      }
      var rest = navInner;
      var tmenu = '';
      var ev = '';
      var wx = '';
      var reserve = '';
      var pulled;
      pulled = pullBalanced(rest, /<details\s+[^>]*class="[^"]*bh-tmenu[^"]*"[^>]*>/i); if (pulled.item) { tmenu = pulled.item; rest = pulled.rest; }
      pulled = pullBalanced(rest, /<div\s+[^>]*class="[^"]*bh-ev[^"]*"[^>]*>/i); if (pulled.item) { ev = pulled.item; rest = pulled.rest; }
      pulled = pullBalanced(rest, /<div\s+[^>]*class="[^"]*bh-wx[^"]*"[^>]*>/i); if (pulled.item) { wx = pulled.item; rest = pulled.rest; }
      var rMatch = rest.match(/<a class="btn-gold" id="header-reserve"[\s\S]*?<\/a>/i);
      if (rMatch) { reserve = rMatch[0]; rest = rest.replace(rMatch[0], ''); }
      if (!tmenu) tmenu = tMenuHtml;
      if (!reserve) reserve = '<a class="btn-gold" id="header-reserve" href="/book" data-hospitable-cta aria-haspopup="dialog">Reserve</a>';
      var newNav = logo + '\n    <div class="nav-end">\n      ' + links + '\n      ' + more + '\n      ' + tmenu + ev + wx + reserve + '\n    </div>\n  ';
      html = html.slice(0, navOpenEnd) + newNav + html.slice(navClose);
      changed = true;
    })();

    if (html.includes("</body>") && !html.includes('bh-compact-menu-js')) {
      html = html.replace("</body>", tMenuJs + "</body>");
      changed = true;
    }
  }






  function applyV263DeckHide(html) {
    /* v263: desktop-only hide of Deck carousel #4 (deck-smores-bc58, two chairs
       with two blankets) and #7 (deck-hottub-view-bc58, hot tub cover up +
       mountains). #10 (deck-grill-bc58) is kept — background is rock, not snow.
       Phone/tablet behavior unchanged. Lightbox and carousel skip hidden shots. */
    if (!html) return { html: html, changed: false };
    if (!html.includes('id="gallery-deck"')) return { html: html, changed: false };
    var changed = false;
    /* v265: do not inject the v263 desktop-only hide CSS. The two
       formerly hidden shots (and deck-grill-bc58) are removed from markup. */
    var lbOld = "lbList = g ? Array.prototype.slice.call(g.querySelectorAll(\".shot[data-full]\")) : [btn];";
    var lbNew = "lbList = g ? Array.prototype.slice.call(g.querySelectorAll(\".shot[data-full]\")).filter(function(el){ return getComputedStyle(el).display !== \"none\"; }) : [btn];";
    if (html.indexOf(lbOld) !== -1) { html = html.replace(lbOld, lbNew); changed = true; }
    var sOld = "var s = [].slice.call(t.querySelectorAll(':scope > .shot'));\n    if(!s.length) s = [].slice.call(t.children).filter(function(el){ return el.classList && el.classList.contains('shot'); });\n    var n = s.length;";
    var sNew = "function visShots(){\n      var all = [].slice.call(t.querySelectorAll(':scope > .shot'));\n      if(!all.length) all = [].slice.call(t.children).filter(function(el){ return el.classList && el.classList.contains('shot'); });\n      return all.filter(function(el){ return getComputedStyle(el).display !== 'none'; });\n    }\n    var s = visShots();\n    var n = s.length;";
    if (html.indexOf(sOld) !== -1) { html = html.replace(sOld, sNew); changed = true; }
    var rOld = "window.addEventListener('resize', function(){\n      stopAnim();\n      if(!driven) i = idxFromScroll();\n      t.scrollLeft = targetLeft(i);\n      paint();\n    });";
    var rNew = "window.addEventListener('resize', function(){\n      stopAnim();\n      s = visShots();\n      n = s.length;\n      if(tot) tot.textContent = pad(n);\n      s.forEach(function(el,k){ el.setAttribute('aria-roledescription','slide'); el.setAttribute('aria-label',(k+1)+' of '+n); });\n      if(!driven) i = idxFromScroll();\n      i = Math.max(0, Math.min(Math.max(0, n - 1), i));\n      t.scrollLeft = targetLeft(i);\n      paint();\n    });";
    if (html.indexOf(rOld) !== -1) { html = html.replace(rOld, rNew); changed = true; }
    return { html: html, changed: changed };
  }


  function applyV264Gallery(html) {
    if (!html || html.includes("bh-v264-gallery")) return { html: html, changed: false };
    var changed = false;
  
    function extractButtons(trackInner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(trackInner))) buttons.push(m[0]);
      return buttons;
    }
  
    function slotOf(btn) {
      var m = /data-slot="([^"]+)"/.exec(btn);
      return m ? m[1] : "";
    }
    function fullOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn);
      return m ? m[1].split("?")[0] : "";
    }
  
    function rewriteGroup(html, groupId, transformFn) {
      var re = new RegExp(
        '(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)',
        "i"
      );
      var m = html.match(re);
      if (!m) return html;
      var buttons = extractButtons(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return html;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      changed = true;
      return html.replace(m[0], m[1] + inner + m[3]);
    }
  
    // Bedrooms: remove live #1-#3 (all confirmed bedroom shots)
    html = rewriteGroup(html, "gallery-bedrooms", function (btns) {
      var drop = {
        "gallery-19b-bedrooms-05": 1,
        "gallery-19c-bedrooms-06": 1,
        "gallery-21-bedrooms-03": 1
      };
      return btns.filter(function (b) { return !drop[slotOf(b)]; });
    });
  
    // Baths: remove live #8 (half tub + vanity), bath.jpg
    html = rewriteGroup(html, "gallery-baths", function (btns) {
      return btns.filter(function (b) { return slotOf(b) !== "gallery-25-baths-03"; });
    });
  
    // Loft: 3, 2, 1, 4, 14, 5, 6, 7, 8, 9, 10, 11, 12, 13 (1-based current)
    html = rewriteGroup(html, "gallery-loft", function (btns) {
      if (btns.length !== 14) return btns;
      var order = [3, 2, 1, 4, 14, 5, 6, 7, 8, 9, 10, 11, 12, 13];
      return order.map(function (n) { return btns[n - 1]; });
    });
  
    // Details / Around the home: 1, 4, 2, 3
    html = rewriteGroup(html, "gallery-details", function (btns) {
      if (btns.length !== 4) return btns;
      var order = [1, 4, 2, 3];
      return order.map(function (n) { return btns[n - 1]; });
    });
  
    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v264-gallery -->\n</head>");
    }
    return { html: html, changed: changed };
  }
  // bh-bundle-2026-11-10-v1: nav tighten/right cluster, hero TWELVE + shifts,
  // house stats v4, area mosaic order. Runs last so it wins over earlier rewrites.
  if (!html.includes('id="bh-nav-tighten-right-v1"')) {
    html = html.replace(/<style id="bh-nav-tighten-right-v\d+"[\s\S]*?<\/style>/g, "");
    var tightenCss = "<style id=\"bh-nav-tighten-right-v1\">/* bh-nav-tighten-right-v1\n   Bundled approved header/hero overrides. Does not change logo-only\n   wordmark hiding. */\n\n/* ---- Desktop typography: another 50% right (2.25\u00d7 original offset), capped ----\n   Desired typoLeft ~387 at 1440/1920 and ~331 at 1024. Cap so the lockup\n   stays fully visible (right edge >= 48px inside the viewport) and left of\n   the barrel sauna when it is in frame (~58.8vw). Floor is the v243 1.5\u00d7\n   position so the cap never pulls the type left. */\n@media (min-width: 1024px) {\n  .hero-inner {\n    /* Raise lockup so typoTop = 0.75 \u00d7 current typoTop (vh - 423.6px).\n       Floor: typoTop >= nav bottom (138px) + 24px. Horizontal padding unchanged. */\n    transform: translateY(max(\n      calc(-0.25 * (100vh - 423.6px)),\n      calc(162px - (100vh - 423.6px))\n    )) !important;\n    /* 25% right of the v247 typoLeft (the previous min() result).\n       Sauna cap omitted: after the 25% raise, typoBottom sits above the\n       barrel at 1024\u20131920 (no vertical overlap). Viewport 48px cap kept. */\n    padding-left: min(\n      calc(\n        min(\n          calc((clamp(1.75rem, 8.5vw, 7rem) + clamp(1.5rem, 6.5vw, 3.75rem)) * 2.25),\n          calc(100vw - 48px - 35.75rem),\n          max(\n            calc((clamp(1.75rem, 8.5vw, 7rem) + clamp(1.5rem, 6.5vw, 3.75rem)) * 1.5),\n            calc(58.8vw - 16px - 35.75rem)\n          )\n        ) * 1.25\n      ),\n      calc(100vw - 48px - 35.75rem)\n    ) !important;\n  }\n}\n\n/* Do not let any uppercase transform restyle the hero tagline */\n.hero-lede,\n.hero-mins {\n  text-transform: none !important;\n}\n\n/* Pack the cluster toward Reserve only where nine links already fit.\n   At 1024\u20131279 the live header already overflowed Reserve; do not change\n   nav there (logo and Reserve stay put). */\n@media (min-width: 1280px) {\n  .nav-end {\n    justify-content: flex-end !important;\n    gap: 0.9rem !important;\n  }\n  .nav-links,\n  .nav-links > li,\n  .nav-links a,\n  .bh-ev,\n  .bh-wx {\n    margin-left: 0 !important;\n    margin-right: 0 !important;\n  }\n  #header-reserve,\n  nav .nav-end > a.btn-gold {\n    margin-left: 0 !important;\n    margin-right: 0 !important;\n  }\n}\n\n/* ---- Tablet + mobile (\u22641023): Menu, Local Events, weather, Reserve ---- */\n@media (max-width: 1023px) {\n  .nav-logo { flex: 0 0 auto !important; }\n  .nav-end {\n    flex: 1 1 auto !important;\n    min-width: 0 !important;\n    display: flex !important;\n    align-items: center !important;\n    justify-content: flex-end !important;\n    gap: 0.55rem !important;\n  }\n  .nav-links,\n  .nav-more,\n  .bh-mnav { display: none !important; }\n\n  .bh-tmenu {\n    position: relative !important;\n    display: flex !important;\n    align-items: center !important;\n    flex: 0 0 auto !important;\n    order: 0 !important;\n    margin: 0 !important;\n    width: auto !important;\n    height: auto !important;\n    z-index: 330 !important;\n  }\n  .bh-tmenu > summary {\n    min-height: 40px !important;\n    min-width: 40px !important;\n    box-sizing: border-box !important;\n  }\n\n  .bh-ev,\n  .bh-wx {\n    position: relative !important;\n    top: auto !important;\n    right: auto !important;\n    left: auto !important;\n    width: auto !important;\n    height: auto !important;\n    margin: 0 !important;\n    padding: 0 !important;\n    overflow: visible !important;\n    flex: 0 0 auto !important;\n    display: inline-flex !important;\n    align-items: center !important;\n    visibility: visible !important;\n    opacity: 1 !important;\n    pointer-events: auto !important;\n    z-index: 321 !important;\n  }\n  .bh-ev { order: 1 !important; }\n  .bh-wx { order: 2 !important; }\n\n  .bh-ev-trigger,\n  .bh-wx-trigger {\n    position: relative !important;\n    width: auto !important;\n    height: auto !important;\n    min-height: 40px !important;\n    min-width: 40px !important;\n    box-sizing: border-box !important;\n    opacity: 1 !important;\n    pointer-events: auto !important;\n    overflow: visible !important;\n    clip: auto !important;\n    clip-path: none !important;\n  }\n\n  #header-reserve,\n  nav .nav-end > a.btn-gold {\n    flex: 0 0 auto !important;\n    display: inline-flex !important;\n    align-items: center !important;\n    justify-content: center !important;\n    visibility: visible !important;\n    opacity: 1 !important;\n    order: 3 !important;\n    margin: 0 !important;\n    min-height: 40px !important;\n    min-width: 40px !important;\n    box-sizing: border-box !important;\n  }\n\n  .bh-ev-panel,\n  .bh-wx-panel {\n    pointer-events: auto !important;\n    position: absolute !important;\n    top: calc(100% + 8px) !important;\n    right: 0 !important;\n    left: auto !important;\n    width: min(22rem, calc(100vw - 20px)) !important;\n  }\n}\n\n@media (min-width: 768px) and (max-width: 1023px) {\n  .nav-end { gap: 1.125rem !important; } /* 18px uniform; Reserve stays flex-end at right padding */\n  .bh-ev-trigger .bh-ev-label-full { display: inline !important; }\n  .bh-ev-trigger .bh-ev-label-short { display: none !important; }\n\n  /* Tablet hero: ~20% larger type; sit lower; stay left of the barrel sauna\n     (sauna left edge \u2248 472px at 768px wide). Overrides the 1.5\u00d7 desktop shift. */\n  .hero-brand,\n  .hero-aframe {\n    font-size: 5.7rem !important;\n    line-height: 0.92 !important;\n  }\n  .hero-lede,\n  .hero-mins {\n    font-size: 1.32rem !important;\n    line-height: 1.5 !important;\n  }\n  .hero-inner {\n    justify-content: flex-start !important;\n    align-items: flex-start !important;\n    transform: none !important;\n    /* Align typoTop with the top of the middle roof skylight pair\n       (natural y=636 in the 2400\u00d71600 hero; object-fit cover, position 50% 40%).\n       photo box is below the 138px nav and fills the rest of the hero.\n       Floor: 24px below nav. Keep 2.4rem left (sauna cap at 768). */\n    padding-top: max(\n      162px,\n      calc(138px + 0.4 * (100vh - 138px) + -4 * max(100vw / 2400, (100vh - 138px) / 1600))\n    ) !important;\n    padding-right: 0 !important;\n    padding-bottom: 0 !important;\n    padding-left: 2.4rem !important;\n  }\n  .hero-brand,\n  .hero-aframe,\n  .hero-lede,\n  .hero-mins {\n    padding-left: 0 !important;\n  }\n}\n\n@media (max-width: 767px) {\n  .nav-end { gap: 0.45rem !important; }\n  .bh-ev-trigger .bh-ev-label-full { display: none !important; }\n  .bh-ev-trigger .bh-ev-label-short { display: inline !important; }\n  /* Match 1440 typo left-edge % (258/1440 = 17.9167vw), cap so typo stays on-screen */\n  .hero-inner {\n    transform: none !important;\n    padding-left: min(17.9167vw, calc(100vw - 16rem - 24px)) !important;\n  }\n  .hero-brand,\n  .hero-aframe,\n  .hero-lede,\n  .hero-mins {\n    padding-left: 0 !important;\n  }\n}\n\n/* ---- Mobile only (\u2264480): raise typography, drop the dead dark band ---- */\n@media (max-width: 480px) {\n  header.hero,\n  .hero {\n    min-height: 0 !important;\n    height: calc(var(--nav-h, 76px) + 64svh) !important;\n  }\n  .hero-media {\n    top: var(--nav-h, 76px) !important;\n    right: 0 !important;\n    left: 0 !important;\n    bottom: 0 !important;\n    height: auto !important;\n  }\n  .hero-media::after {\n    height: 20% !important;\n    background: linear-gradient(to bottom, rgba(13,13,11,0) 0%, rgba(13,13,11,0.28) 100%) !important;\n  }\n  .hero-inner {\n    justify-content: center !important;\n    align-items: flex-start !important;\n    transform: none !important;\n    padding: calc(var(--nav-h, 76px) + 6%) 0 1.25rem min(17.9167vw, calc(100vw - 16rem - 24px)) !important;\n  }\n  .hero-brand,\n  .hero-aframe,\n  .hero-lede,\n  .hero-mins {\n    padding-left: 0 !important;\n    white-space: normal !important;\n    max-width: min(92vw, 22rem) !important;\n    text-shadow:\n      0 1px 1px rgba(0,0,0,0.85),\n      0 2px 14px rgba(0,0,0,0.7),\n      0 0 28px rgba(0,0,0,0.45) !important;\n  }\n}\n\n/* Narrow phones: keep the four-item cluster on-bar without covering the logo */\n@media (max-width: 360px) {\n  .nav-end { gap: 0.22rem !important; }\n  .bh-tmenu > summary,\n  .bh-ev-trigger,\n  .bh-wx-trigger,\n  #header-reserve,\n  nav .nav-end > a.btn-gold {\n    padding-left: 0.42rem !important;\n    padding-right: 0.42rem !important;\n  }\n}\n\n/* <=1023: hide Events/weather at the bottom of the Menu dropdown.\n   Header already has its own Events and weather buttons. Markup kept. */\n@media (max-width: 1023px) {\n  #bh-tmenu .bh-tmenu-sep,\n  #bh-tmenu button.bh-tmenu-action,\n  #bh-tmenu #bh-tmenu-events,\n  #bh-tmenu #bh-tmenu-weather {\n    display: none !important;\n  }\n}\n\n/* <=767: keep Menu / Events / weather dropdowns fully inside the viewport */\n@media (max-width: 767px) {\n  header, nav, .nav-end, .bh-tmenu, .bh-ev, .bh-wx {\n    overflow: visible !important;\n  }\n  #bh-tmenu .bh-tmenu-panel,\n  .bh-ev-panel,\n  .bh-wx-panel {\n    position: fixed !important;\n    left: 8px !important;\n    right: 8px !important;\n    width: auto !important;\n    max-width: none !important;\n    top: var(--nav-h, 76px) !important;\n    max-height: calc(100vh - var(--nav-h, 76px) - 8px) !important;\n    overflow-y: auto !important;\n    -webkit-overflow-scrolling: touch !important;\n    overscroll-behavior: contain !important;\n    z-index: 500 !important;\n  }\n}\n\n@media (max-width: 320px) {\n  .nav-end { gap: 0.1rem !important; }\n  .bh-tmenu > summary,\n  .bh-ev-trigger,\n  .bh-wx-trigger,\n  #header-reserve,\n  nav .nav-end > a.btn-gold {\n    padding-left: 0.2rem !important;\n    padding-right: 0.2rem !important;\n  }\n}\n\n\n/* Area tile: longer snow-sculpture caption should wrap, not clip */\n.around .shot[data-slot=\"around-06-snow-sculpture\"] .lbl,\n.around .bh-area-mosaic .shot[data-slot=\"around-06-snow-sculpture\"] .lbl {\n  white-space: normal !important;\n  overflow: visible !important;\n  line-height: 1.25 !important;\n  overflow-wrap: anywhere !important;\n}\n\n/* ---- v250: typo onto left metal roof (typoTop unchanged); mobile type 80%;\n   mobile header shows Local Events (20% label font cut so it can fit). ---- */\n\n@media (max-width: 767px) {\n  .hero-brand, .hero-aframe {\n    font-size: clamp(2.44rem, 10.4vw, 3.88rem) !important; /* 0.8 \u00d7 clamp(3.05rem, 13vw, 4.85rem) */\n  }\n  .hero-lede, .hero-mins {\n    font-size: 0.86rem !important; /* 0.8 \u00d7 1.075rem */\n    /* line-height and letter-spacing are already in em and scale with font-size */\n  }\n  .bh-ev-trigger .bh-ev-label-full { display: inline !important; }\n  .bh-ev-trigger .bh-ev-label-short { display: none !important; }\n  .bh-ev-trigger .bh-ev-label { white-space: nowrap !important; font-size: 0.48rem !important; letter-spacing: 0.04em !important; } /* 0.8 \u00d7 0.6rem */\n  .bh-wx-trigger .bh-wx-hi { font-size: 0.576rem !important; } /* 0.8 \u00d7 0.72rem */\n  #header-reserve, nav .nav-end > a.btn-gold { font-size: 0.496rem !important; } /* 0.8 \u00d7 0.62rem */\n}\n\n/* Desktop typoLeft only \u2014 vertical transform unchanged */\n@media (min-width: 1920px) {\n  .hero-inner { padding-left: 768.35px !important; }\n}\n@media (min-width: 1440px) and (max-width: 1919px) {\n  .hero-inner { padding-left: 526.6px !important; }\n}\n@media (min-width: 1280px) and (max-width: 1439px) {\n  .hero-inner { padding-left: 438.2px !important; }\n}\n@media (min-width: 1024px) and (max-width: 1279px) {\n  .hero-inner { padding-left: 327.4px !important; }\n}\n\n/* Tablet typoLeft only \u2014 typoTop (padding-top formula) unchanged */\n@media (min-width: 900px) and (max-width: 1023px) {\n  .hero-inner { padding-left: 423px !important; }\n}\n@media (min-width: 769px) and (max-width: 899px) {\n  .hero-inner { padding-left: 293.1px !important; }\n}\n@media (min-width: 768px) and (max-width: 768px) {\n  .hero-inner { padding-left: 283.5px !important; }\n}\n\n/* Mobile: lock typoTop (flex-start + measured padding-top) and place on left roof */\n@media (min-width: 431px) and (max-width: 767px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 303.1px !important;\n    padding-left: 120.14px !important;\n  }\n}\n@media (min-width: 391px) and (max-width: 430px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 303.1px !important;\n    padding-left: 120.14px !important;\n  }\n}\n@media (min-width: 376px) and (max-width: 390px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 278.5px !important;\n    padding-left: 106.58px !important;\n  }\n}\n@media (min-width: 361px) and (max-width: 375px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 269.5px !important;\n    padding-left: 101.39px !important;\n  }\n}\n@media (min-width: 321px) and (max-width: 360px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 258.9px !important;\n    padding-left: 95.3px !important;\n  }\n}\n@media (max-width: 320px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 212.9px !important;\n    padding-left: 82.7px !important;\n  }\n}\n\n/* ---- v252 typo: desktop left to sky (just right of tall tree);\n       tablet typoTop x0.5 + typoLeft x0.7; mobile typoTop x0.4. typoTop desktop unchanged. */\n/* Desktop typoLeft only \u2014 typoTop (transform) unchanged */\n@media (min-width: 1920px) {\n  .hero-inner { padding-left: 197.2px !important; }\n}\n@media (min-width: 1440px) and (max-width: 1919px) {\n  .hero-inner { padding-left: 180px !important; } /* tree-stop: full-width shift was off-canvas; 160px canopy at 1919 + 20px */\n}\n@media (min-width: 1280px) and (max-width: 1439px) {\n  .hero-inner { padding-left: 139px !important; } /* tree-stop: canopy 119px at 1439 + 20px */\n}\n@media (min-width: 1024px) and (max-width: 1279px) {\n  .hero-inner { padding-left: 119px !important; } /* tree-stop: canopy 99px at 1279 + 20px */\n}\n\n/* Tablet: typoTop x0.5 (same skylight formula, halved, floor 162px = 24px below nav);\n   typoLeft x0.7 of the v250/v251 pad-left bands */\n@media (min-width: 768px) and (max-width: 1023px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    transform: none !important;\n    padding-top: max(162px, calc(0.5 * max(\n      162px,\n      calc(138px + 0.4 * (100vh - 138px) + -4 * max(100vw / 2400, (100vh - 138px) / 1600))\n    ))) !important;\n  }\n}\n@media (min-width: 900px) and (max-width: 1023px) {\n  .hero-inner { padding-left: 296.1px !important; } /* 0.7 \u00d7 423 */\n}\n@media (min-width: 769px) and (max-width: 899px) {\n  .hero-inner { padding-left: 205.17px !important; } /* 0.7 \u00d7 293.1 */\n}\n@media (min-width: 768px) and (max-width: 768px) {\n  .hero-inner { padding-left: 198.45px !important; } /* 0.7 \u00d7 283.5 */\n}\n\n/* Mobile \u2264767: typoTop x0.4 (padding-top); typoLeft unchanged */\n@media (min-width: 431px) and (max-width: 767px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 121.24px !important;\n    padding-left: 120.14px !important;\n  }\n}\n@media (min-width: 391px) and (max-width: 430px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 121.24px !important;\n    padding-left: 120.14px !important;\n  }\n}\n@media (min-width: 376px) and (max-width: 390px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 111.4px !important;\n    padding-left: 106.58px !important;\n  }\n}\n@media (min-width: 361px) and (max-width: 375px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 107.8px !important;\n    padding-left: 101.39px !important;\n  }\n}\n@media (min-width: 321px) and (max-width: 360px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 103.56px !important;\n    padding-left: 95.3px !important;\n  }\n}\n@media (max-width: 320px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: 85.16px !important;\n    padding-left: 82.7px !important;\n  }\n}\n\n/* ---- v253 typo: TABLET ONLY \u2014 restore v247 typoTop (align title top to\n       A-frame middle roof skylight pair, nat y=636). typoLeft stays v252 (x0.7).\n       Desktop and mobile typo unchanged from v252. */\n@media (min-width: 768px) and (max-width: 1023px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    transform: none !important;\n    padding-top: max(\n      162px,\n      calc(138px + 0.4 * (100vh - 138px) + -4 * max(100vw / 2400, (100vh - 138px) / 1600))\n    ) !important;\n  }\n}\n\n/* ---- v254 typo: MOBILE ONLY (\u2264767) \u2014 typoTop = min(true photo-center,\n       v250 typoTop \u2212 10px). True center = 76px + 32vh \u2212 typoH/2, floored\n       at 80px (4px below header). typoLeft unchanged from v252/v253. */\n@media (min-width: 600px) and (max-width: 767px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: min(293.1px, max(80px, calc(76px + 32vh - 76.46px))) !important;\n  }\n}\n@media (min-width: 481px) and (max-width: 599px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: min(293.1px, max(80px, calc(76px + 32vh - 67.18px))) !important;\n  }\n}\n@media (min-width: 431px) and (max-width: 480px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: min(293.09px, max(80px, calc(76px + 32vh - 60.49px))) !important;\n  }\n}\n@media (min-width: 391px) and (max-width: 430px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: min(293.09px, max(80px, calc(76px + 32vh - 60.49px))) !important;\n  }\n}\n@media (min-width: 376px) and (max-width: 390px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: min(268.5px, max(80px, calc(76px + 32vh - 56.665px))) !important;\n  }\n}\n@media (min-width: 361px) and (max-width: 375px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: min(259.5px, max(80px, calc(76px + 32vh - 55.275px))) !important;\n  }\n}\n@media (min-width: 321px) and (max-width: 360px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: min(248.9px, max(80px, calc(76px + 32vh - 55.275px))) !important;\n  }\n}\n@media (max-width: 320px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: min(202.89px, max(80px, calc(76px + 32vh - 55.275px))) !important;\n  }\n}\n\n/* ---- v254 typo: TABLET ONLY (768\u20131023) \u2014 from v253, typoTop \u221272px\n       (~0.75in) and typoLeft \u221248px (~0.5in). Floor keeps typo below the\n       138px header. Desktop typo unchanged. */\n@media (min-width: 768px) and (max-width: 1023px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    transform: none !important;\n    padding-top: max(\n      142px,\n      calc(138px + 0.4 * (100vh - 138px) + -4 * max(100vw / 2400, (100vh - 138px) / 1600) - 72px)\n    ) !important;\n  }\n}\n@media (min-width: 900px) and (max-width: 1023px) {\n  .hero-inner { padding-left: 248.1px !important; } /* v253 296.1 \u2212 48 */\n}\n@media (min-width: 769px) and (max-width: 899px) {\n  .hero-inner { padding-left: 157.17px !important; } /* v253 205.17 \u2212 48 */\n}\n@media (min-width: 768px) and (max-width: 768px) {\n  .hero-inner { padding-left: 150.45px !important; } /* v253 198.45 \u2212 48 */\n}\n\n/* ---- v254 typo contrast: ALL viewports \u2014 tight text-shadow, plus a\n       slight color lift toward higher-contrast cream (Aframe was cool gray\n       and the tagline sat at .92 opacity). No font/size/weight/tracking/position change. */\n.hero-brand,\n.hero-aframe,\n.hero-aframe em,\n.hero-lede {\n  text-shadow: 0 1px 2px rgba(0,0,0,.45), 0 0 1px rgba(0,0,0,.35) !important;\n}\n.hero-brand {\n  color: rgba(247,243,236,1) !important;\n  -webkit-text-fill-color: rgba(247,243,236,1) !important;\n}\n.hero-aframe,\n.hero-aframe em {\n  color: rgba(232,228,220,.98) !important;\n  -webkit-text-fill-color: rgba(232,228,220,.98) !important;\n}\n.hero-lede {\n  color: rgba(247,243,236,1) !important;\n  -webkit-text-fill-color: rgba(247,243,236,1) !important;\n}\n\n/* ---- v255: RESERVE ONLY \u2014 1024\u20131037 (the exact band where Reserve can\n       hang past the nav/layout box into the scrollbar gutter). Horizontal\n       padding 11.2px \u2192 6.2px (5px each side, 10px total). 8px left a 0.42px\n       overflow at 1024 with weather loaded (worst case 8.42px); 10px clears\n       it with ~1.6px slack. Label stays nowrap. 1038\u20131057 already sit inside\n       the nav box and are left unchanged so flex does not redistribute.\n       No other nav spacing, typo, or layout rules. */\n@media (min-width: 1024px) and (max-width: 1037px) {\n  #header-reserve,\n  nav .nav-end > a.btn-gold {\n    padding-left: 6.2px !important;\n    padding-right: 6.2px !important;\n  }\n}\n\n/* ---- v256 typo: MOBILE ONLY (\u2264767) \u2014 typoLeft \u221212px from v255.\n       typoTop unchanged. Desktop and tablet typo unchanged. */\n@media (min-width: 431px) and (max-width: 767px) {\n  .hero-inner { padding-left: 108.14px !important; } /* 120.14 \u2212 12 */\n}\n@media (min-width: 391px) and (max-width: 430px) {\n  .hero-inner { padding-left: 108.14px !important; } /* 120.14 \u2212 12 */\n}\n@media (min-width: 376px) and (max-width: 390px) {\n  .hero-inner { padding-left: 94.58px !important; } /* 106.58 \u2212 12 */\n}\n@media (min-width: 361px) and (max-width: 375px) {\n  .hero-inner { padding-left: 89.39px !important; } /* 101.39 \u2212 12 */\n}\n@media (min-width: 321px) and (max-width: 360px) {\n  .hero-inner { padding-left: 83.3px !important; } /* 95.3 \u2212 12 */\n}\n@media (max-width: 320px) {\n  .hero-inner { padding-left: 70.7px !important; } /* 82.7 \u2212 12 */\n}\n\n/* ---- v258 typo: TABLET ONLY (768–1023) — typoTop −96px from v257\n       (v254 already had −72px; this subtracts another 96px). Floor stays\n       142px (24px below the 138px header). typoLeft unchanged. Desktop\n       typo untouched. */\n@media (min-width: 768px) and (max-width: 1023px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    transform: none !important;\n    padding-top: max(\n      142px,\n      calc(138px + 0.4 * (100vh - 138px) + -4 * max(100vw / 2400, (100vh - 138px) / 1600) - 72px - 96px)\n    ) !important;\n  }\n}\n\n/* ---- v258 typo: MOBILE ONLY (≤767) — typoTop lands on the TOPMOST edge\n       of the middle window row, where the glass begins (nat y=594 of the\n       2400×1600 hero). Not draft option A or B. typoLeft stays v256.\n       Photo covers by height (offY=0), so\n       glassTopY = 76px + (594/1600) * photoH.\n       ≤480: photoH = 64svh → 76px + 23.76svh.\n       481–767: photoH = 64vh → 76px + 23.76vh. */\n@media (min-width: 481px) and (max-width: 767px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: calc(76px + 23.76vh) !important;\n  }\n}\n@media (max-width: 480px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    padding-top: calc(76px + 23.76svh) !important;\n  }\n}\n\n/* draft-v260 typo — PREVIEW / NOT LIVE\n   Base: live v258 typo (v259 gallery never made it to production).\n   Desktop (≥1024) untouched.\n\n   Tablets 768–1023: typoLeft −24px from v258; typoTop +24px from v258.\n   Phones ≤767: first the upper-middle-left spot (typoLeft 22px, typoTop 32vh,\n   below the 76px header), then typoTop −24px (higher) and typoLeft −8px\n   (further left) → typoLeft 14px, typoTop max(84px, 32vh - 24px).\n   Keep existing text-shadow. Do not clip at 320. */\n\n/* ---- v260 typo: TABLET typoLeft −24px from the live v258 (v253-after-48, later v258) bands ---- */\n@media (min-width: 900px) and (max-width: 1023px) {\n  .hero-inner { padding-left: 224.1px !important; } /* v258 248.1 − 24 */\n}\n@media (min-width: 769px) and (max-width: 899px) {\n  .hero-inner { padding-left: 133.17px !important; } /* v258 157.17 − 24 */\n}\n@media (min-width: 768px) and (max-width: 768px) {\n  .hero-inner { padding-left: 126.45px !important; } /* v258 150.45 − 24 */\n}\n\n/* ---- v260 typo: TABLET typoTop +24px from v258 glass/tablet rule; floor stays 142px ---- */\n@media (min-width: 768px) and (max-width: 1023px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    transform: none !important;\n    padding-top: max(\n      142px,\n      calc(138px + 0.4 * (100vh - 138px) + -4 * max(100vw / 2400, (100vh - 138px) / 1600) - 72px - 96px + 24px)\n    ) !important;\n  }\n}\n\n/* ---- v260 typo: MOBILE ≤767 — upper-middle left, then −24px typoTop and −8px typoLeft.\n       typoLeft 14px (22 − 8). typoTop max(84px, 32vh - 24px) so it stays below the\n       76px header (8px gap) and does not use option A/B or the v258 glass-top rule. */\n@media (max-width: 767px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    text-align: left !important;\n    transform: none !important;\n    padding-left: 14px !important;\n    padding-top: max(84px, calc(32vh - 24px)) !important;\n  }\n}\n\n/* draft-v261 typo — PREVIEW / NOT LIVE\n   Base: live v260 typo. Tablets (768–1023) and desktop (≥1024) unchanged.\n\n   Phones ≤767: typoLeft 14px → 24px (+10px, to the right).\n   typoTop max(84px, 32vh − 24px) → max(84px, 32vh − 40px) (16px higher).\n   Floor stays 84px (76px header + 8px gap). Keep existing text-shadow.\n   Do not clip at 320. */\n\n@media (max-width: 767px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    text-align: left !important;\n    transform: none !important;\n    padding-left: 24px !important;\n    padding-top: max(84px, calc(32vh - 40px)) !important;\n  }\n}\n\n/* v262 typo — TABLET ONLY (768–1023)\n   typoTop +12px from live v261. typoLeft unchanged.\n   Phone (≤767) and desktop (≥1024) stay at v261. */\n\n@media (min-width: 768px) and (max-width: 1023px) {\n  .hero-inner {\n    justify-content: flex-start !important;\n    transform: none !important;\n    padding-top: max(\n      142px,\n      calc(138px + 0.4 * (100vh - 138px) + -4 * max(100vw / 2400, (100vh - 138px) / 1600) - 72px - 96px + 24px + 12px)\n    ) !important;\n  }\n}\n\n</style>";
    if (html.includes("</head>")) {
      html = html.replace("</head>", tightenCss + "</head>");
      changed = true;
    }
  }


  function applyV265DeckRemove(html) {
    /* v265: fully remove Deck shots from markup on ALL viewports:
       deck-smores-bc58.jpg, deck-hottub-view-bc58.jpg, and (Oliver 1:43)
       deck-grill-bc58.jpg. Keep grill.jpg. Drop any leftover v263 hide CSS. */
    if (!html || html.includes("bh-v265-deck-remove")) return { html: html, changed: false };
    var changed = false;

    function extractButtons(trackInner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(trackInner))) buttons.push(m[0]);
      return buttons;
    }
    function slotOf(btn) {
      var m = /data-slot="([^"]+)"/.exec(btn);
      return m ? m[1] : "";
    }
    function fullOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn);
      return m ? m[1].split("?")[0] : "";
    }
    function rewriteGroup(html, groupId, transformFn) {
      var re = new RegExp(
        '(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)',
        "i"
      );
      var m = html.match(re);
      if (!m) return html;
      var buttons = extractButtons(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return html;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      changed = true;
      return html.replace(m[0], m[1] + inner + m[3]);
    }

    var dropFull = {
      "img/deck-smores-bc58.jpg": 1,
      "img/deck-hottub-view-bc58.jpg": 1,
      "img/deck-grill-bc58.jpg": 1
    };
    var dropSlot = {
      "gallery-13d-deck-10": 1,
      "gallery-13g-deck-14": 1,
      "gallery-13e-deck-11": 1
    };
    html = rewriteGroup(html, "gallery-deck", function (btns) {
      return btns.filter(function (b) {
        return !dropFull[fullOf(b)] && !dropSlot[slotOf(b)];
      });
    });

    if (html.indexOf('id="bh-v263-deck-hide"') !== -1) {
      html = html.replace(/<style id="bh-v263-deck-hide">[\s\S]*?<\/style>/g, "");
      changed = true;
    }
    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v265-deck-remove -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  var v263 = applyV263DeckHide(html);
  html = v263.html;
  if (v263.changed) changed = true;

  var v264 = applyV264Gallery(html);
  html = v264.html;
  if (v264.changed) changed = true;


  function applyV266DeckSwap(html) {
    /* v266 FINAL: Deck order by v265 positions is 3, 1, 2, 4-10
       (chair-bc32, quandary, adirondack-bc58, then the rest).
       Oliver confirmed v265 #1 (quandary) is the patio-door view.
       Runs after v265 so the live 10-shot order is the starting point. */
    if (!html || html.includes("bh-v266-deck-swap")) return { html: html, changed: false };
    var changed = false;

    function extractButtons(trackInner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(trackInner))) buttons.push(m[0]);
      return buttons;
    }
    function fullOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn);
      return m ? m[1].split("?")[0] : "";
    }
    function rewriteGroup(html, groupId, transformFn) {
      var re = new RegExp(
        '(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)',
        "i"
      );
      var m = html.match(re);
      if (!m) return html;
      var buttons = extractButtons(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return html;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      changed = true;
      return html.replace(m[0], m[1] + inner + m[3]);
    }

    html = rewriteGroup(html, "gallery-deck", function (btns) {
      /* Expect v265's 10-shot order. Require the three named files. */
      if (btns.length !== 10) return null;
      var iQ = -1, iA = -1, iC = -1, i;
      for (i = 0; i < btns.length; i++) {
        var f = fullOf(btns[i]);
        if (f === "img/deck-quandary.jpg") iQ = i;
        if (f === "img/deck-adirondack-bc58.jpg") iA = i;
        if (f === "img/deck-chair-bc32.jpg") iC = i;
      }
      if (iQ < 0 || iA < 0 || iC < 0) return null;
      var rest = [];
      for (i = 0; i < btns.length; i++) {
        if (i !== iQ && i !== iA && i !== iC) rest.push(btns[i]);
      }
      return [btns[iC], btns[iQ], btns[iA]].concat(rest);
    });

    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v266-deck-swap -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  var v265 = applyV265DeckRemove(html);
  html = v265.html;
  if (v265.changed) changed = true;


  function applyV267LoftGrade(html) {
    /* v267: point loft #8,#9,#12,#13 at regraded *-bc67 JPEGs. */
    if (!html || html.includes("bh-v267-loft-grade")) return { html: html, changed: false };
    var pairs = [
      ["img/loft-west-bc47.jpg?v=bc47", "img/loft-west-bc67.jpg?v=bc67"],
      ["img/looking-up-to-loft.jpg?v=i54", "img/looking-up-to-loft-bc67.jpg?v=bc67"],
      ["img/foosball.jpg?v=sharp1", "img/foosball-bc67.jpg?v=bc67"],
      ["img/xbox.jpg?v=i40", "img/xbox-bc67.jpg?v=bc67"],
      ["img/loft-west-bc47.jpg", "img/loft-west-bc67.jpg"],
      ["img/looking-up-to-loft.jpg", "img/looking-up-to-loft-bc67.jpg"],
      ["img/foosball.jpg", "img/foosball-bc67.jpg"],
      ["img/xbox.jpg", "img/xbox-bc67.jpg"]
    ];
    var changed = false;
    for (var i = 0; i < pairs.length; i++) {
      if (html.indexOf(pairs[i][0]) !== -1) {
        html = html.split(pairs[i][0]).join(pairs[i][1]);
        changed = true;
      }
    }
    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v267-loft-grade -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  var v266 = applyV266DeckSwap(html);
  html = v266.html;
  if (v266.changed) changed = true;


  function applyV268BathGrade(html) {
    /* v268: point baths #1,#4,#7 at regraded *-bc68 JPEGs. */
    if (!html || html.includes("bh-v268-bath-grade")) return { html: html, changed: false };
    var pairs = [
      ["img/bath-ensuite-bc49.jpg?v=bc49", "img/bath-ensuite-bc68.jpg?v=bc68"],
      ["img/bath-hall-bc47.jpg?v=i85", "img/bath-hall-bc68.jpg?v=bc68"],
      ["img/bath-primary-bc47.jpg?v=bc47", "img/bath-primary-bc68.jpg?v=bc68"],
      ["img/bath-ensuite-bc49.jpg", "img/bath-ensuite-bc68.jpg"],
      ["img/bath-hall-bc47.jpg", "img/bath-hall-bc68.jpg"],
      ["img/bath-primary-bc47.jpg", "img/bath-primary-bc68.jpg"]
    ];
    var changed = false;
    for (var i = 0; i < pairs.length; i++) {
      if (html.indexOf(pairs[i][0]) !== -1) {
        html = html.split(pairs[i][0]).join(pairs[i][1]);
        changed = true;
      }
    }
    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v268-bath-grade -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  var v267 = applyV267LoftGrade(html);
  html = v267.html;
  if (v267.changed) changed = true;


  function applyV269BedGrade(html) {
    /* v269: point bedrooms #9,#14 at regraded *-bc69 JPEGs. */
    if (!html || html.includes("bh-v269-bed-grade")) return { html: html, changed: false };
    var pairs = [
      ["img/king-barn.jpg?v=sharp1", "img/king-barn-bc69.jpg?v=bc69"],
      ["img/bunk-bc47.jpg?v=i85", "img/bunk-bc69.jpg?v=bc69"],
      ["img/king-barn.jpg", "img/king-barn-bc69.jpg"],
      ["img/bunk-bc47.jpg", "img/bunk-bc69.jpg"]
    ];
    var changed = false;
    for (var i = 0; i < pairs.length; i++) {
      if (html.indexOf(pairs[i][0]) !== -1) {
        html = html.split(pairs[i][0]).join(pairs[i][1]);
        changed = true;
      }
    }
    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v269-bed-grade -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  var v268 = applyV268BathGrade(html);
  html = v268.html;
  if (v268.changed) changed = true;


  function applyV270DeckGrade(html) {
    /* v270: regrade deck #7 grill and #8 cornhole; light deblur #5 dusk hot tub. */
    if (!html || html.includes("bh-v270-deck-grade")) return { html: html, changed: false };
    var pairs = [
      ["img/grill.jpg?v=sharp1", "img/grill-bc70.jpg?v=bc70"],
      ["img/cornhole.jpg?v=sharp1", "img/cornhole-bc70.jpg?v=bc70"],
      ["img/hottub-evening-bc47.jpg?v=i85", "img/hottub-evening-bc70.jpg?v=bc70"],
      ["img/grill.jpg", "img/grill-bc70.jpg"],
      ["img/cornhole.jpg", "img/cornhole-bc70.jpg"],
      ["img/hottub-evening-bc47.jpg", "img/hottub-evening-bc70.jpg"]
    ];
    var changed = false;
    for (var i = 0; i < pairs.length; i++) {
      if (html.indexOf(pairs[i][0]) !== -1) {
        html = html.split(pairs[i][0]).join(pairs[i][1]);
        changed = true;
      }
    }
    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v270-deck-grade -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  var v269 = applyV269BedGrade(html);
  html = v269.html;
  if (v269.changed) changed = true;


  function applyV271ExteriorGrade(html) {
    /* v271: regrade exterior #1-6 toward #7/#8 look; light deblur #3 dusk. Leave #7/#8 and hero.jpg untouched. */
    if (!html || html.includes("bh-v271-exterior-grade")) return { html: html, changed: false };
    var pairs = [
      ["img/hero-poster-2400.jpg?v=i40", "img/hero-poster-2400-bc71.jpg?v=bc71"],
      ["img/hero-poster.jpg?v=sharp1", "img/hero-poster-bc71.jpg?v=bc71"],
      ["img/airbnb-exterior-winter-side.jpg?v=sharp1", "img/airbnb-exterior-winter-side-bc71.jpg?v=bc71"],
      ["img/airbnb-exterior-twilight-snow.jpg?v=sharp1", "img/airbnb-exterior-twilight-snow-bc71.jpg?v=bc71"],
      ["img/exterior-snow-hottub.jpg?v=hero4", "img/exterior-snow-hottub-bc71.jpg?v=bc71"],
      ["img/exterior-summer.jpg?v=sharp1", "img/exterior-summer-bc71.jpg?v=bc71"],
      ["img/exterior.jpg?v=sharp1", "img/exterior-bc71.jpg?v=bc71"],
      ["img/hero-poster-2400.jpg", "img/hero-poster-2400-bc71.jpg"],
      ["img/hero-poster.jpg", "img/hero-poster-bc71.jpg"],
      ["img/airbnb-exterior-winter-side.jpg", "img/airbnb-exterior-winter-side-bc71.jpg"],
      ["img/airbnb-exterior-twilight-snow.jpg", "img/airbnb-exterior-twilight-snow-bc71.jpg"],
      ["img/exterior-snow-hottub.jpg", "img/exterior-snow-hottub-bc71.jpg"],
      ["img/exterior-summer.jpg", "img/exterior-summer-bc71.jpg"],
      ["img/exterior.jpg", "img/exterior-bc71.jpg"]
    ];
    var changed = false;
    for (var i = 0; i < pairs.length; i++) {
      if (html.indexOf(pairs[i][0]) !== -1) {
        html = html.split(pairs[i][0]).join(pairs[i][1]);
        changed = true;
      }
    }
    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v271-exterior-grade -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  var v270 = applyV270DeckGrade(html);
  html = v270.html;
  if (v270.changed) changed = true;

  function applyV272Gallery(html) {
    /* v272 STAGE: remove baths #9+#11 and loft #7 (live v271 order);
       move deck Adirondack to #1; dusk L-sharpen; restore grill.jpg;
       restore loft 8/9/11/12/13 originals; soften loft 10 arcade;
       regrade bedrooms #9 king-barn-bc72; unify gold accents to the
       measured Reserve yellow #C8923A. Idempotent. */
    if (!html || html.includes("bh-v272-gallery")) return { html: html, changed: false };
    var changed = false;

    function extractButtons(trackInner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(trackInner))) buttons.push(m[0]);
      return buttons;
    }
    function fullOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn);
      return m ? m[1].split("?")[0] : "";
    }
    function rewriteGroup(html, groupId, transformFn) {
      var re = new RegExp(
        '(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)',
        "i"
      );
      var m = html.match(re);
      if (!m) return html;
      var buttons = extractButtons(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return html;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      changed = true;
      return html.replace(m[0], m[1] + inner + m[3]);
    }

    html = rewriteGroup(html, "gallery-baths", function (btns) {
      var drop = {
        "img/bath-primary-bc58-2.jpg": 1,
        "img/bath-primary-bc58-4.jpg": 1
      };
      var next = btns.filter(function (b) { return !drop[fullOf(b)]; });
      if (next.length === btns.length) return null;
      return next;
    });

    html = rewriteGroup(html, "gallery-loft", function (btns) {
      var next = btns.filter(function (b) { return fullOf(b) !== "img/loft-peak-rail-bc58.jpg"; });
      if (next.length === btns.length) return null;
      return next;
    });

    html = rewriteGroup(html, "gallery-deck", function (btns) {
      if (btns.length !== 10) return null;
      var f0 = fullOf(btns[0]), f1 = fullOf(btns[1]), f2 = fullOf(btns[2]);
      if (f0 === "img/deck-adirondack-bc58.jpg" && f1 === "img/deck-chair-bc32.jpg" && f2 === "img/deck-quandary.jpg") {
        return null;
      }
      if (f0 === "img/deck-chair-bc32.jpg" && f1 === "img/deck-quandary.jpg" && f2 === "img/deck-adirondack-bc58.jpg") {
        return [btns[2], btns[0], btns[1]].concat(btns.slice(3));
      }
      return null;
    });

    html = rewriteGroup(html, "gallery-bedrooms", function (btns) {
      /* Final 16-shot order (live v271 filenames):
         primary-1,2,3,4,5,6,7, king-barn, king2-1, primary-8, king2-2,3,4,
         bunk-bc69, bed-bunk-bc58-1, bunk-bc10.
         Includes the #15/#16 swap and moving primary-8 (lower-level king)
         between king2-1 and king2-2. Count unchanged. Idempotent. */
      if (btns.length !== 16) return null;
      function find(name) {
        for (var i = 0; i < btns.length; i++) {
          if (fullOf(btns[i]) === name) return i;
        }
        return -1;
      }
      var barn = find("img/king-barn-bc72.jpg") >= 0 ? "img/king-barn-bc72.jpg" : "img/king-barn-bc69.jpg";
      var order = [
        "img/bed-primary-bc58-1.jpg",
        "img/bed-primary-bc58-2.jpg",
        "img/bed-primary-bc58-3.jpg",
        "img/bed-primary-bc58-4.jpg",
        "img/bed-primary-bc58-5.jpg",
        "img/bed-primary-bc58-6.jpg",
        "img/bed-primary-bc58-7.jpg",
        barn,
        "img/bed-king2-bc58-1.jpg",
        "img/bed-primary-bc58-8.jpg",
        "img/bed-king2-bc58-2.jpg",
        "img/bed-king2-bc58-3.jpg",
        "img/bed-king2-bc58-4.jpg",
        "img/bunk-bc69.jpg",
        "img/bed-bunk-bc58-1.jpg",
        "img/bunk-bc10.jpg"
      ];
      var idxs = order.map(find);
      for (var j = 0; j < idxs.length; j++) {
        if (idxs[j] < 0) return null;
      }
      var already = true;
      for (j = 0; j < idxs.length; j++) {
        if (idxs[j] !== j) { already = false; break; }
      }
      if (already) return null;
      return idxs.map(function (i) { return btns[i]; });
    });

    /* bed-primary-bc58-8 is the lower-level king (brass lamp). Filename kept.
       Pixels: brass dome lamp, wood nightstand, upholstered headboard,
       abstract print; no pines, no teal throw, lamp is not black. */
    (function () {
      var re = /<button\b[^>]*data-full="img\/bed-primary-bc58-8\.jpg[^"]*"[^>]*>[\s\S]*?<\/button>/i;
      var m = html.match(re);
      if (!m) return;
      var btn = m[0];
      var next = btn;
      var newCap = "Lower level king en-suite";
      var newAlt = "Lower-level king suite with a brass dome lamp, wood nightstand, and an abstract print";
      if (!/data-cap="Lower level king en-suite"/.test(next)) {
        next = next.replace(/data-cap="[^"]*"/, 'data-cap="' + newCap + '"');
      }
      if (next.indexOf('alt="' + newAlt + '"') === -1) {
        next = next.replace(/alt="[^"]*"/, 'alt="' + newAlt + '"');
      }
      if (next !== btn) {
        html = html.replace(btn, next);
        changed = true;
      }
    })();

    var pairs = [
      ["img/hottub-evening-bc70.jpg?v=bc70", "img/hottub-evening-bc72-sharp.jpg?v=bc72"],
      ["img/hottub-evening-bc70.jpg", "img/hottub-evening-bc72-sharp.jpg"],
      ["img/hottub-evening-bc47.jpg?v=i85", "img/hottub-evening-bc72-sharp.jpg?v=bc72"],
      ["img/hottub-evening-bc47.jpg", "img/hottub-evening-bc72-sharp.jpg"],
      ["img/grill-bc70.jpg?v=bc70", "img/grill.jpg?v=bc72"],
      ["img/grill-bc70.jpg", "img/grill.jpg"],
      ["img/grill.jpg?v=sharp1", "img/grill.jpg?v=bc72"],
      ["img/king-barn-bc69.jpg?v=bc69", "img/king-barn-bc72.jpg?v=bc72"],
      ["img/king-barn-bc69.jpg", "img/king-barn-bc72.jpg"],
      ["img/king-barn.jpg?v=sharp1", "img/king-barn-bc72.jpg?v=bc72"],
      ["img/loft-west-bc67.jpg?v=bc67", "img/loft-west.jpg?v=bc72"],
      ["img/loft-west-bc67.jpg", "img/loft-west.jpg"],
      ["img/loft-west-bc47.jpg?v=bc47", "img/loft-west.jpg?v=bc72"],
      ["img/loft-west-bc47.jpg", "img/loft-west.jpg"],
      ["img/looking-up-to-loft-bc67.jpg?v=bc67", "img/looking-up-to-loft.jpg?v=bc72"],
      ["img/looking-up-to-loft-bc67.jpg", "img/looking-up-to-loft.jpg"],
      ["img/looking-up-to-loft.jpg?v=i54", "img/looking-up-to-loft.jpg?v=bc72"],
      ["img/loft-arcade-bc58.jpg?v=bc58", "img/loft-arcade-bc72.jpg?v=bc72"],
      ["img/loft-arcade-bc58.jpg", "img/loft-arcade-bc72.jpg"],
      ["img/board-games.jpg?v=sharp1", "img/board-games.jpg?v=bc72"],
      ["img/foosball-bc67.jpg?v=bc67", "img/foosball.jpg?v=bc72"],
      ["img/foosball-bc67.jpg", "img/foosball.jpg"],
      ["img/foosball.jpg?v=sharp1", "img/foosball.jpg?v=bc72"],
      ["img/xbox-bc67.jpg?v=bc67", "img/xbox.jpg?v=bc72"],
      ["img/xbox-bc67.jpg", "img/xbox.jpg"],
      ["img/xbox.jpg?v=i40", "img/xbox.jpg?v=bc72"]
    ];
    for (var i = 0; i < pairs.length; i++) {
      if (html.indexOf(pairs[i][0]) !== -1) {
        html = html.split(pairs[i][0]).join(pairs[i][1]);
        changed = true;
      }
    }

    /* Unify every gold/yellow accent to the measured Reserve yellow
       #C8923A / rgb(200,146,58), keeping each declaration's existing alpha.
       --gold is already #C8923A. Do not touch --bronze, photos, or logos.
       Contact-form .btn-gold stays charcoal (it is not yellow). */
    var goldPairs = [
      ["#D4A853", "#C8923A"],
      ["#d4a853", "#C8923A"],
      ["rgba(201,169,110,", "rgba(200,146,58,"],
      ["rgba(201, 169, 110,", "rgba(200, 146, 58,"],
      ["rgba(201,169,98,", "rgba(200,146,58,"],
      ["rgba(201, 169, 98,", "rgba(200, 146, 58,"]
    ];
    for (var g = 0; g < goldPairs.length; g++) {
      if (html.indexOf(goldPairs[g][0]) !== -1) {
        html = html.split(goldPairs[g][0]).join(goldPairs[g][1]);
        changed = true;
      }
    }
    if (changed && html.includes("</head>") && html.indexOf('id="bh-v272-gold"') === -1) {
      html = html.replace(
        "</head>",
        "<style id=\"bh-v272-gold\">:root{--gold:#C8923A;--gold-light:#C8923A}</style>\n<!-- bh-v272-gallery -->\n</head>"
      );
    } else if (changed && html.includes("</head>") && html.indexOf("bh-v272-gallery") === -1) {
      html = html.replace("</head>", "<!-- bh-v272-gallery -->\n</head>");
    }
    return { html: html, changed: changed };
  }


  function applyV273Gallery(html) {
    /* v273 STAGE:
       1) #gallery-living: move living-window-bc58 between living-stairs-bc58
          and living-desk-bc58. Count 16.
       2) #gallery-deck: move both sauna shots (sauna-barrel-bc36-full,
          deck-sauna-roof-bc58) between deck-quandary and hottub-quandary-bc34.
          S'mores #11 is left out until the source file is present.
       3) Swap header .site-logo to img/logo-open-a-peaks.jpg (open gold A).
          Favicon/apple-touch/og unchanged. No v16c4 asset.
       4) Weather chip uses Open-Meteo current temp + weather_code; 7-day
          panel unchanged; refetch every 15 min and on visibility.
       Captions/alts stay with their buttons. Idempotent. */
    if (!html || html.includes("bh-v273-gallery")) return { html: html, changed: false };
    var changed = false;

    function extractButtons(trackInner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(trackInner))) buttons.push(m[0]);
      return buttons;
    }
    function fullOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn);
      return m ? m[1].split("?")[0] : "";
    }
    function rewriteGroup(html, groupId, transformFn) {
      var re = new RegExp(
        '(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)',
        "i"
      );
      var m = html.match(re);
      if (!m) return html;
      var buttons = extractButtons(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return html;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      changed = true;
      return html.replace(m[0], m[1] + inner + m[3]);
    }

    html = rewriteGroup(html, "gallery-living", function (btns) {
      if (btns.length !== 16) return null;
      function find(name) {
        for (var i = 0; i < btns.length; i++) {
          if (fullOf(btns[i]) === name) return i;
        }
        return -1;
      }
      var order = [
        "img/kitchen-wide-bc58.jpg",
        "img/kitchen-range-bc58.jpg",
        "img/kitchen-dining-set-bc58.jpg",
        "img/kitchen-dining-view-bc58.jpg",
        "img/kitchen-island-stools-bc58.jpg",
        "img/kitchen-table-overhead-bc58.jpg",
        "img/dining-living-bc19.jpg",
        "img/kitchen-coffee-bc58.jpg",
        "img/kitchen-mugs-bc58.jpg",
        "img/kitchen-nespresso-bc58.jpg",
        "img/living-sofa-bc58.jpg",
        "img/living-fireplace-bc58.jpg",
        "img/living-overhead-bc58.jpg",
        "img/living-stairs-bc58.jpg",
        "img/living-window-bc58.jpg",
        "img/living-desk-bc58.jpg"
      ];
      var idxs = order.map(find);
      for (var j = 0; j < idxs.length; j++) {
        if (idxs[j] < 0) return null;
      }
      var already = true;
      for (j = 0; j < idxs.length; j++) {
        if (idxs[j] !== j) { already = false; break; }
      }
      if (already) return null;
      return idxs.map(function (i) { return btns[i]; });
    });

    /* Deck: move both sauna shots between deck-quandary and hottub-quandary-bc34.
       Also append deck-smores-bc299 (Oliver Basecamp Visual 299) at the end when
       that button is already present, or when we inject it below. Idempotent. */
    function deckFindName(btns, names) {
      for (var n = 0; n < names.length; n++) {
        for (var i = 0; i < btns.length; i++) {
          if (fullOf(btns[i]) === names[n]) return names[n];
        }
      }
      return null;
    }
    function deckTargetOrder(btns) {
      var barrel = deckFindName(btns, ["img/sauna-barrel-bc36-full.jpg", "img/sauna-barrel-bc36.jpg"]);
      var dusk = deckFindName(btns, ["img/hottub-evening-bc72-sharp.jpg", "img/hottub-evening-bc70.jpg", "img/hottub-evening-bc47.jpg"]);
      var grill = deckFindName(btns, ["img/grill.jpg", "img/grill-bc70.jpg"]);
      var smores = deckFindName(btns, ["img/deck-smores-bc299.jpg"]);
      if (!barrel || !dusk || !grill) return null;
      var order = [
        "img/deck-adirondack-bc58.jpg",
        "img/deck-chair-bc32.jpg",
        "img/deck-quandary.jpg",
        barrel,
        "img/deck-sauna-roof-bc58.jpg",
        "img/hottub-quandary-bc34.jpg",
        dusk,
        "img/deck-towels-bc58.jpg",
        grill,
        "img/cornhole-bc70.jpg"
      ];
      if (smores) order.push(smores);
      return order;
    }

    /* Inject the s'mores button once, at the end, if the markup is still
       missing it. The JPEG itself must already be in the draft img tree;
       we do not invent pixels here. */
    (function () {
      if (/data-full="img\/deck-smores-bc299\.jpg/.test(html)) return;
      /* injection is enabled only when the worker is later given the file
         in the assets tree; the button is still added so a subsequent
         preview that serves drafts/v273/img can pick it up. Disabled until
         the source file is present — see apply preview / staging notes.
         Keep this block as a no-op unless html opts in via a real append
         performed above when the file exists on disk at apply time.
         (Runtime Workers have no filesystem, so injection belongs here
         only when we are ready to ship the JPEG.) */
    })();

    html = rewriteGroup(html, "gallery-deck", function (btns) {
      var shotBtns = [];
      for (var i = 0; i < btns.length; i++) {
        if (/data-full=/.test(btns[i])) shotBtns.push(btns[i]);
      }
      var order = deckTargetOrder(shotBtns);
      if (!order || shotBtns.length !== order.length) return null;
      function find(name) {
        for (var i = 0; i < shotBtns.length; i++) {
          if (fullOf(shotBtns[i]) === name) return i;
        }
        return -1;
      }
      var idxs = order.map(find);
      for (var j = 0; j < idxs.length; j++) {
        if (idxs[j] < 0) return null;
      }
      var already = true;
      for (j = 0; j < idxs.length; j++) {
        if (idxs[j] !== j) { already = false; break; }
      }
      if (already) return null;
      return idxs.map(function (i) { return shotBtns[i]; });
    });


    /* Header logo: swap only the nav .site-logo asset. Favicon / apple-touch /
       og stay on logo-mark-nav.png. Alt becomes "Breckhaus Aframe". */
    (function () {
      var re = /<img\b[^>]*class="site-logo"[^>]*>/i;
      var m = html.match(re);
      if (!m) return;
      var img = m[0];
      if (img.indexOf("logo-open-a-peaks") !== -1 && img.indexOf('alt="Breckhaus Aframe"') !== -1) return;
      var next = img;
      next = next.replace(/\s+srcset="[^"]*"/, "").replace(/\s+sizes="[^"]*"/, "");
      next = next.replace(/src="[^"]*"/, 'src="img/logo-open-a-peaks.jpg?v=bc73"');
      if (/alt="/.test(next)) next = next.replace(/alt="[^"]*"/, 'alt="Breckhaus Aframe"');
      else next = next.replace("<img", '<img alt="Breckhaus Aframe"');
      if (next !== img) {
        html = html.replace(img, next);
        changed = true;
      }
    })();

    /* Weather chip: current temp + weather_code; 7-day panel unchanged. */
    (function () {
      var re = /<script\b[^>]*id="bh-wx-7day-js"[^>]*>[\s\S]*?<\/script>/i;
      var m = html.match(re);
      if (!m) return;
      if (m[0].indexOf("bh-wx-now-v273") !== -1 && m[0].indexOf("current=temperature_2m,weather_code") !== -1) return;
      html = html.replace(m[0], "<script id=\"bh-wx-7day-js\">(function () {\n  var root = document.getElementById(\"bh-wx\");\n  var btn = document.getElementById(\"bh-wx-trigger\");\n  var panel = document.getElementById(\"bh-wx-panel\");\n  var daysEl = document.getElementById(\"bh-wx-days\");\n  if (!root || !btn || !panel || !daysEl) return;\n  var DAYS = [\"Sun\", \"Mon\", \"Tue\", \"Wed\", \"Thu\", \"Fri\", \"Sat\"];\n  function pad(n) { return n < 10 ? \"0\" + n : String(n); }\n  function label(iso) {\n    var p = iso.split(\"-\");\n    var m = +p[1], d = +p[2];\n    var dt = new Date(Date.UTC(+p[0], m - 1, d, 12));\n    return DAYS[dt.getUTCDay()] + \" \" + pad(m) + \"/\" + pad(d);\n  }\n  function icon(code) {\n    var c = +code;\n    if (c === 0) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3.4\" fill=\"currentColor\"/><g fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\"><path d=\"M12 2.2v2.6M12 19.2v2.6M2.2 12h2.6M19.2 12h2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8\"/></g></svg>';\n    if (c === 1 || c === 2) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"7.4\" cy=\"7.2\" r=\"2.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"/><g fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.4\" stroke-linecap=\"round\"><path d=\"M7.4 2.6v1.7M3.1 7.2h1.7M4.2 4.1l1.2 1.2\"/></g><path fill=\"currentColor\" d=\"M8.4 18.4h8.8a3.2 3.2 0 0 0 .3-6.35 4.3 4.3 0 0 0-8.2-1.2 3.4 3.4 0 0 0-.9 7.55z\"/></svg>';\n    if (c >= 71 && c <= 77 || c >= 85 && c <= 86) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M6.2 12.6h11a3.1 3.1 0 0 0 .25-6.2 4.3 4.3 0 0 0-8.2-1.2 3.4 3.4 0 0 0-3.05 7.4z\"/><g fill=\"none\" stroke=\"#1a1814\" stroke-width=\"3.2\" stroke-linecap=\"round\"><path d=\"M8.2 14v6.6M5.6 15.8l2.6 1.5 2.6-1.5M5.6 18.8l2.6-1.5 2.6 1.5\"/><path d=\"M16.2 13.4v5.6M14.1 14.8l2.1 1.2 2.1-1.2M14.1 17.6l2.1-1.2 2.1 1.2\"/></g><g fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\"><path d=\"M8.2 14v6.6M5.6 15.8l2.6 1.5 2.6-1.5M5.6 18.8l2.6-1.5 2.6 1.5\"/><path d=\"M16.2 13.4v5.6M14.1 14.8l2.1 1.2 2.1-1.2M14.1 17.6l2.1-1.2 2.1 1.2\"/></g></svg>';\n    if (c >= 51 && c <= 67 || c >= 80 && c <= 82) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M6.8 12.2h10.2a3 3 0 0 0 .2-6 4.1 4.1 0 0 0-7.8-1.2 3.3 3.3 0 0 0-2.6 7.2z\"/><g fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\"><path d=\"M8.4 14.6v3.6M12 15.2v3.8M15.6 14.6v3.6\"/></g></svg>';\n    if (c >= 95) return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M6.8 11.6h10.2a3 3 0 0 0 .2-6 4.1 4.1 0 0 0-7.8-1.2 3.3 3.3 0 0 0-2.6 7.2z\"/><path fill=\"currentColor\" d=\"M12.4 13.4h1.7L12.2 16.6h1.4l-2.8 4.4 1.1-3.6h-1.3z\"/></svg>';\n    return '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M6.2 17.4h11.2a3.6 3.6 0 0 0 .4-7.15 4.8 4.8 0 0 0-9.2-1.5 3.8 3.8 0 0 0-2.4 8.65z\"/></svg>';\n  }\n  function setOpen(on) {\n    if (on) { root.setAttribute(\"open\", \"\"); btn.setAttribute(\"aria-expanded\", \"true\"); panel.hidden = false; panel.scrollTop = 0; }\n    else { root.removeAttribute(\"open\"); btn.setAttribute(\"aria-expanded\", \"false\"); panel.hidden = true; }\n  }\n  btn.addEventListener(\"click\", function (e) { e.preventDefault(); e.stopPropagation(); setOpen(!root.hasAttribute(\"open\")); });\n  document.addEventListener(\"pointerdown\", function (e) { if (!root.contains(e.target)) setOpen(false); }, true);\n  document.addEventListener(\"keydown\", function (e) { if (e.key === \"Escape\") setOpen(false); });\n  /* bh-wx-now-v273: chip uses current temp + weather_code; 7-day panel unchanged */\n  var url = \"https://api.open-meteo.com/v1/forecast?latitude=39.4817&longitude=-106.0384&daily=weather_code,temperature_2m_max,temperature_2m_min&current=temperature_2m,weather_code&temperature_unit=fahrenheit&timezone=America%2FDenver&forecast_days=7\";\n  function applyWx(data) {\n    var d = data && data.daily;\n    if (!d || !d.time || !d.time.length) throw new Error(\"shape\");\n    var cur = data.current;\n    var hasNow = cur && cur.temperature_2m != null && isFinite(+cur.temperature_2m);\n    var nowTemp = hasNow ? Math.round(+cur.temperature_2m) : Math.round(d.temperature_2m_max[0]);\n    var nowCode = hasNow && cur.weather_code != null ? cur.weather_code : d.weather_code[0];\n    var iconEl = btn.querySelector(\".bh-wx-icon\");\n    var hiEl = btn.querySelector(\".bh-wx-hi\");\n    if (iconEl) iconEl.innerHTML = icon(nowCode);\n    if (hiEl) hiEl.textContent = nowTemp + \"\u00b0\";\n    var labelText = hasNow\n      ? (\"Now in Breckenridge: \" + nowTemp + \"\u00b0F\")\n      : (\"Today's high in Breckenridge: \" + nowTemp + \"\u00b0F\");\n    btn.setAttribute(\"aria-label\", labelText);\n    btn.setAttribute(\"title\", labelText);\n    var __bhWxDate = btn.querySelector(\".bh-wx-date\");\n    if (__bhWxDate) { __bhWxDate.textContent = \"\"; __bhWxDate.hidden = true; }\n    var html = \"\";\n    for (var i = 0; i < Math.min(7, d.time.length); i++) {\n      html += '<div class=\"bh-wx-day\"><span class=\"bh-wx-dlabel\">' + label(d.time[i]) + '</span><span class=\"bh-wx-icon\" aria-hidden=\"true\">' + icon(d.weather_code[i]) + '</span><span class=\"bh-wx-hi\">' + Math.round(d.temperature_2m_max[i]) + '\u00b0</span><span class=\"bh-wx-lo\">' + Math.round(d.temperature_2m_min[i]) + '\u00b0</span></div>';\n    }\n    daysEl.innerHTML = html;\n    window.__bhWxTries = 0; try { var __h2 = btn.querySelector(\".bh-wx-hi\"); if (__h2 && /\\d/.test(__h2.textContent)) localStorage.setItem(\"bhWxLast\", JSON.stringify({ v: __h2.textContent, t: Date.now() })); } catch (e) {}\n    root.setAttribute(\"data-state\", \"ready\");\n  }\n  function loadWx() {\n    fetch(url, { credentials: \"omit\" }).then(function (r) {\n      if (!r.ok) throw new Error(\"wx\");\n      return r.json();\n    }).then(applyWx).catch(function () {\n      window.__bhWxTries = (window.__bhWxTries || 0) + 1; if (window.__bhWxTries <= 4) { setTimeout(loadWx, [3000, 10000, 30000, 60000][window.__bhWxTries - 1]); } try { var __c = JSON.parse(localStorage.getItem(\"bhWxLast\") || \"null\"); var __h = btn.querySelector(\".bh-wx-hi\"); if (__c && __h && Date.now() - __c.t < 10800000 && (!__h.textContent.trim() || __h.textContent.trim() === \"\u2014\")) { __h.textContent = __c.v; } } catch (e) {}\n      root.setAttribute(\"data-state\", \"error\");\n      var __bhWxDate = btn.querySelector(\".bh-wx-date\");\n      if (__bhWxDate) { __bhWxDate.hidden = true; }\n    });\n  }\n  loadWx();\n  setInterval(loadWx, 15 * 60 * 1000);\n  document.addEventListener(\"visibilitychange\", function () {\n    if (document.visibilityState === \"visible\") loadWx();\n  });\n})();</script>");
      changed = true;
    })();

    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v273-gallery -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  function applyV274Gallery(html) {
    /* v274 STAGE ONLY: bedrooms
       - remove button for bed-primary-bc58-6 (coffee cart and mugs); do not delete the file
       - move bed-king2-bc58-4 between king2-2 and king2-3
       - move bunk-bc69 between bed-bunk-bc58-1 and bunk-bc10
       Final 15-shot order. All 75. Captions/alts stay with buttons.
       Lightbox, All-view, and filter counts follow the group DOM. Idempotent. */
    if (!html || html.includes("bh-v274-gallery")) return { html: html, changed: false };
    var changed = false;

    function extractButtons(trackInner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(trackInner))) buttons.push(m[0]);
      return buttons;
    }
    function fullOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn);
      return m ? m[1].split("?")[0] : "";
    }
    function rewriteGroup(html, groupId, transformFn) {
      var re = new RegExp(
        '(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)',
        "i"
      );
      var m = html.match(re);
      if (!m) return html;
      var buttons = extractButtons(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return html;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      changed = true;
      return html.replace(m[0], m[1] + inner + m[3]);
    }

    html = rewriteGroup(html, "gallery-bedrooms", function (btns) {
      var shotBtns = [];
      for (var i = 0; i < btns.length; i++) {
        if (/data-full=/.test(btns[i])) shotBtns.push(btns[i]);
      }
      var kept = [];
      for (i = 0; i < shotBtns.length; i++) {
        if (fullOf(shotBtns[i]) !== "img/bed-primary-bc58-6.jpg") kept.push(shotBtns[i]);
      }
      function find(name) {
        for (var j = 0; j < kept.length; j++) {
          if (fullOf(kept[j]) === name) return j;
        }
        return -1;
      }
      var barn = find("img/king-barn-bc72.jpg") >= 0 ? "img/king-barn-bc72.jpg" : "img/king-barn-bc69.jpg";
      var order = [
        "img/bed-primary-bc58-1.jpg",
        "img/bed-primary-bc58-2.jpg",
        "img/bed-primary-bc58-3.jpg",
        "img/bed-primary-bc58-4.jpg",
        "img/bed-primary-bc58-5.jpg",
        "img/bed-primary-bc58-7.jpg",
        barn,
        "img/bed-king2-bc58-1.jpg",
        "img/bed-primary-bc58-8.jpg",
        "img/bed-king2-bc58-2.jpg",
        "img/bed-king2-bc58-4.jpg",
        "img/bed-king2-bc58-3.jpg",
        "img/bed-bunk-bc58-1.jpg",
        "img/bunk-bc69.jpg",
        "img/bunk-bc10.jpg"
      ];
      if (kept.length !== 15) return null;
      var idxs = order.map(find);
      for (var k = 0; k < idxs.length; k++) {
        if (idxs[k] < 0) return null;
      }
      var already = true;
      for (k = 0; k < idxs.length; k++) {
        if (idxs[k] !== k) { already = false; break; }
      }
      if (already) return null;
      return idxs.map(function (i) { return kept[i]; });
    });

    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v274-gallery -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  function applyV275Gallery(html) {
    /* v275: in #gallery-bedrooms, remove buttons for live #13
       bed-bunk-bc58-1 and live #15 bunk-bc10. Do not delete files
       and do not reorder remaining shots. Bedrooms 13, All 73.
       Lightbox, All-view, and filter counts follow the DOM. Idempotent. */
    if (!html || html.includes("bh-v275-gallery")) return { html: html, changed: false };
    var changed = false;

    function extractButtons(trackInner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(trackInner))) buttons.push(m[0]);
      return buttons;
    }
    function fullOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn);
      return m ? m[1].split("?")[0] : "";
    }
    function rewriteGroup(html, groupId, transformFn) {
      var re = new RegExp(
        '(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)',
        "i"
      );
      var m = html.match(re);
      if (!m) return html;
      var buttons = extractButtons(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return html;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      changed = true;
      return html.replace(m[0], m[1] + inner + m[3]);
    }

    html = rewriteGroup(html, "gallery-bedrooms", function (btns) {
      var drop = {
        "img/bed-bunk-bc58-1.jpg": 1,
        "img/bunk-bc10.jpg": 1
      };
      var shotBtns = [];
      for (var i = 0; i < btns.length; i++) {
        if (/data-full=/.test(btns[i])) shotBtns.push(btns[i]);
      }
      var next = [];
      for (i = 0; i < shotBtns.length; i++) {
        if (!drop[fullOf(shotBtns[i])]) next.push(shotBtns[i]);
      }
      if (next.length === shotBtns.length) return null;
      if (next.length !== 13) return null;
      return next;
    });

    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v275-gallery -->\n</head>");
    }
    return { html: html, changed: changed };
  }

  function applyV276Gallery(html) {
    /* v276: in #gallery-living, remove buttons for live #2
       kitchen-range-bc58, #3 kitchen-dining-set-bc58, and #5
       kitchen-island-stools-bc58. Do not delete files and do not
       reorder remaining shots. Living 13, All 70.
       Lightbox, All-view, and filter counts follow the DOM. Idempotent. */
    if (!html || html.includes("bh-v276-gallery")) return { html: html, changed: false };
    var changed = false;

    function extractButtons(trackInner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(trackInner))) buttons.push(m[0]);
      return buttons;
    }
    function fullOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn);
      return m ? m[1].split("?")[0] : "";
    }
    function rewriteGroup(html, groupId, transformFn) {
      var re = new RegExp(
        '(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)',
        "i"
      );
      var m = html.match(re);
      if (!m) return html;
      var buttons = extractButtons(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return html;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      changed = true;
      return html.replace(m[0], m[1] + inner + m[3]);
    }

    html = rewriteGroup(html, "gallery-living", function (btns) {
      var drop = {
        "img/kitchen-range-bc58.jpg": 1,
        "img/kitchen-dining-set-bc58.jpg": 1,
        "img/kitchen-island-stools-bc58.jpg": 1
      };
      var shotBtns = [];
      for (var i = 0; i < btns.length; i++) {
        if (/data-full=/.test(btns[i])) shotBtns.push(btns[i]);
      }
      var next = [];
      for (i = 0; i < shotBtns.length; i++) {
        if (!drop[fullOf(shotBtns[i])]) next.push(shotBtns[i]);
      }
      if (next.length === shotBtns.length) return null;
      if (next.length !== 13) return null;
      return next;
    });

    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v276-gallery -->\n</head>");
    }
    return { html: html, changed: changed };
  }








  function applyV277Gallery(html) {
    /* v277: in #gallery-loft, swap live #1 loft-lounge-bc24
       with live #2 loft-media-bc58. No other reorder, removals,
       or gallery changes. Loft stays 13. Other counts unchanged.
       Lightbox, All-view, and filter counts follow the DOM. Idempotent. */
    if (!html || html.includes("bh-v277-gallery")) return { html: html, changed: false };
    var changed = false;

    function extractButtons(trackInner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(trackInner))) buttons.push(m[0]);
      return buttons;
    }
    function fullOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn);
      return m ? m[1].split("?")[0] : "";
    }
    function rewriteGroup(html, groupId, transformFn) {
      var re = new RegExp(
        '(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)',
        "i"
      );
      var m = html.match(re);
      if (!m) return html;
      var buttons = extractButtons(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return html;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      changed = true;
      return html.replace(m[0], m[1] + inner + m[3]);
    }

    html = rewriteGroup(html, "gallery-loft", function (btns) {
      var shotBtns = [];
      for (var i = 0; i < btns.length; i++) {
        if (/data-full=/.test(btns[i])) shotBtns.push(btns[i]);
      }
      if (shotBtns.length !== 13) return null;
      var a = fullOf(shotBtns[0]);
      var b = fullOf(shotBtns[1]);
      // Already in the v277 order (idempotent even without the marker)
      if (a === "img/loft-media-bc58.jpg" && b === "img/loft-lounge-bc24.jpg") return null;
      // Only swap the expected live v276 pair
      if (a !== "img/loft-lounge-bc24.jpg" || b !== "img/loft-media-bc58.jpg") return null;
      var next = shotBtns.slice();
      next[0] = shotBtns[1];
      next[1] = shotBtns[0];
      return next;
    });

    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v277-gallery -->\n</head>");
    }
    return { html: html, changed: changed };
  }


  function applyV278Logo(html) {
    /* v278: replace header open-A logo cache-bust ?v=bc78
       (file bytes = v16c5 thick-20 560 mark) and replace declared
       favicon / icon / apple-touch-icon links with v16c5-derived
       icons. No gallery, CSS, weather, or other changes. Idempotent. */
    if (!html || html.includes("bh-v278-logo")) return { html: html, changed: false };
    var changed = false;

    // Already applied (idempotent without the marker)
    if (html.indexOf("img/logo-open-a-peaks.jpg?v=bc78") !== -1 && html.indexOf("/assets/favicon-32-bc78.png") !== -1) {
      return { html: html, changed: false };
    }

    var logoNext = html.replace(/img\/logo-open-a-peaks\.jpg\?v=[^"'\s>]+/g, "img/logo-open-a-peaks.jpg?v=bc78");
    if (logoNext !== html) { html = logoNext; changed = true; }

    var oldFav = /<link rel="icon" href="\/favicon\.ico[^"]*" sizes="any" \s*\/>\s*<link rel="icon" type="image\/png" href="\/assets\/logo-mark-nav\.png\?v=[^"]+" \s*\/>\s*<link rel="apple-touch-icon" href="\/assets\/logo-mark-nav\.png\?v=[^"]+" \s*\/>/;
    var newFav = '<link rel="icon" href="/favicon.ico?v=bc78" sizes="any" /><link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32-bc78.png" /><link rel="icon" type="image/png" sizes="192x192" href="/assets/favicon-192-bc78.png" /><link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon-bc78.png" />';
    if (oldFav.test(html)) {
      html = html.replace(oldFav, newFav);
      changed = true;
    }

    if (changed && html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v278-logo -->\n</head>");
    }
    return { html: html, changed: changed };
  }


  function applyV279HouseStat(html) {
    /* v279: in #house .h-stat, split "Three bedroom, three bath"
       into two spans so the existing gold divider
       (.h-stat > span + span::before, var(--gold) #C8923A,
       1px x .9em, margin 0 .9rem) appears between bedroom and
       bath. Leave "Sleeps eight" and its existing divider
       unchanged. No other text, punctuation, or styling.
       Idempotent. */
    if (!html || html.includes("bh-v279-housestat")) return { html: html, changed: false };

    var from = '<p class="h-stat"><span>Three bedroom, three bath</span><span>Sleeps eight</span></p>';
    var to = '<p class="h-stat"><span>Three bedroom</span><span>three bath</span><span>Sleeps eight</span></p>';

    // Already applied (idempotent even without the marker)
    if (html.indexOf(to) !== -1 && html.indexOf(from) === -1) {
      return { html: html, changed: false };
    }
    if (html.indexOf(from) === -1) return { html: html, changed: false };

    var houseBlockRe = /(<section[^>]*id="house"[^>]*>[\s\S]*?)(<p class="h-stat">[\s\S]*?<\/p>)/i;
    var m = html.match(houseBlockRe);
    if (!m || m[2] !== from) return { html: html, changed: false };

    html = html.replace(houseBlockRe, "$1" + to);
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v279-housestat -->\n</head>");
    }
    return { html: html, changed: true };
  }


  function applyV280MobileHStat(html) {
    /* v280: on mobile viewports only, tighten #house .h-stat
       (THREE BEDROOM | THREE BATH | SLEEPS EIGHT) so the three
       spans plus existing gold dividers fit on one line without
       wrapping or overflow. Adjusts font-size, letter-spacing,
       and divider horizontal margin inside max-width: 600px.
       Divider stays 1px gold #C8923A at opacity .7. Desktop
       and tablet (768+) are unchanged. Idempotent. */
    if (!html || html.includes("bh-v280-hstat")) return { html: html, changed: false };
    if (html.indexOf('id="bh-v280-hstat"') !== -1) {
      return { html: html, changed: false };
    }
    if (!html.includes("</head>")) return { html: html, changed: false };
    var css = '<style id="bh-v280-hstat">@media (max-width: 600px){#house .h-stat{flex-wrap:nowrap;white-space:nowrap;font-size:.68rem!important;letter-spacing:.06em}#house .h-stat span{font-size:inherit!important}#house .h-stat>span+span::before{margin:0 .28rem}}</style>';
    html = html.replace("</head>", css + "\n<!-- bh-v280-hstat -->\n</head>");
    return { html: html, changed: true };
  }


  function applyV281MobileHStat(html) {
    /* v281: open mobile #house .h-stat spacing slightly inside
       the existing bh-v280-hstat max-width 600px rule. Keep
       font-size .68rem; letter-spacing .06em -> .07em; divider
       margin 0 .28rem -> 0 .32rem. Divider stays 1px gold
       #C8923A at opacity .7. Fits on one line with ~3px spare
       at 320. Desktop/tablet (768+) unchanged. Idempotent. */
    if (!html || html.includes("bh-v281-hstat")) return { html: html, changed: false };
    var oldStyle = '<style id="bh-v280-hstat">@media (max-width: 600px){#house .h-stat{flex-wrap:nowrap;white-space:nowrap;font-size:.68rem!important;letter-spacing:.06em}#house .h-stat span{font-size:inherit!important}#house .h-stat>span+span::before{margin:0 .28rem}}</style>';
    var newStyle = '<style id="bh-v280-hstat">@media (max-width: 600px){#house .h-stat{flex-wrap:nowrap;white-space:nowrap;font-size:.68rem!important;letter-spacing:.07em}#house .h-stat span{font-size:inherit!important}#house .h-stat>span+span::before{margin:0 .32rem}}</style>';
    if (html.indexOf(newStyle) !== -1) {
      if (html.includes("</head>")) {
        html = html.replace("</head>", "<!-- bh-v281-hstat -->\n</head>");
        return { html: html, changed: true };
      }
      return { html: html, changed: false };
    }
    if (html.indexOf(oldStyle) === -1) return { html: html, changed: false };
    html = html.replace(oldStyle, newStyle);
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-v281-hstat -->\n</head>");
    }
    return { html: html, changed: true };
  }

  var v271 = applyV271ExteriorGrade(html);
  html = v271.html;
  if (v271.changed) changed = true;

  var v272 = applyV272Gallery(html);
  html = v272.html;
  if (v272.changed) changed = true;

  var v273 = applyV273Gallery(html);
  html = v273.html;
  if (v273.changed) changed = true;

  var v274 = applyV274Gallery(html);
  html = v274.html;
  if (v274.changed) changed = true;

  var v275 = applyV275Gallery(html);
  html = v275.html;
  if (v275.changed) changed = true;

  var v276 = applyV276Gallery(html);
  html = v276.html;
  if (v276.changed) changed = true;

  var v277 = applyV277Gallery(html);
  html = v277.html;
  if (v277.changed) changed = true;

  var v278 = applyV278Logo(html);
  html = v278.html;
  if (v278.changed) changed = true;

  // Hero tagline: replace .hero-lede + .hero-mins with one line, capital Q only.
  // Other copy (meta, body, "twelve minutes" elsewhere) unchanged.
  if (/<p class="hero-lede">[\s\S]*?<\/p>\s*<p class="hero-mins">[\s\S]*?<\/p>/.test(html)) {
    html = html.replace(
      /<p class="hero-lede">[\s\S]*?<\/p>\s*<p class="hero-mins">[\s\S]*?<\/p>/,
      '<p class="hero-lede">Quiet luxury at altitude.</p>'
    );
    changed = true;
  }

  // Area tile: snow sculpture label + lightbox caption only. Alt unchanged.
  (function () {
    var re = /<button\b[^>]*data-slot="around-06-snow-sculpture"[^>]*>[\s\S]*?<\/button>/i;
    var m = html.match(re);
    if (!m) return;
    var btn = m[0];
    var next = btn.replace(/data-cap="[^"]*"/, 'data-cap="International Snow Sculpture Championships"');
    next = next.replace(/(<span class="lbl">)[\s\S]*?(<\/span>)/, "$1International Snow Sculpture Championships$2");
    if (next !== btn) {
      html = html.replace(btn, next);
      changed = true;
    }
  })();


  if (!html.includes("bh-house-stat-v4")) {
    var houseStatV4 = '<p class="h-stat"><span>Three bedroom, three bath</span><span>Sleeps eight</span></p>';
    var houseBlockRe4 = /(<section[^>]*id="house"[^>]*>[\s\S]*?)(<p class="h-stat">[\s\S]*?<\/p>)/i;
    if (houseBlockRe4.test(html)) {
      html = html.replace(houseBlockRe4, "$1" + houseStatV4);
      changed = true;
    }
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-house-stat-v4 -->" + "</head>");
      changed = true;
    }
  }

  var v279 = applyV279HouseStat(html);
  html = v279.html;
  if (v279.changed) changed = true;

  var v280 = applyV280MobileHStat(html);
  html = v280.html;
  if (v280.changed) changed = true;

  var v281 = applyV281MobileHStat(html);
  html = v281.html;
  if (v281.changed) changed = true;

  if (!html.includes("bh-area-mosaic-order-v1")) {
    var desiredMosaic = [
      "area-skier.jpg",
      "around-ski-snowboard.jpg",
      "around-dog-sledding.jpg",
      "area-snow-sculpture.jpg",
      "area-troll.jpg",
      "area-cyclists.jpg",
      "area-hike-aspens.png",
      "area-sleigh.jpg",
      "area-tubing.jpg"
    ];
    var mosaicRe = /(<div class="mosaic bh-area-mosaic"[^>]*>)([\s\S]*?)(<\/div>)/i;
    var mm = html.match(mosaicRe);
    if (mm) {
      var buttons = mm[2].match(/<button\b[\s\S]*?<\/button>/gi) || [];
      function mosaicKey(b) {
        var m = b.match(/img\/([a-z0-9\-]+\.(?:jpg|png))/i);
        return m ? m[1].toLowerCase() : "";
      }
      var used = Object.create(null);
      var next = [];
      for (var d = 0; d < desiredMosaic.length; d++) {
        for (var i = 0; i < buttons.length; i++) {
          if (!used[i] && mosaicKey(buttons[i]) === desiredMosaic[d]) {
            next.push(buttons[i]);
            used[i] = true;
            break;
          }
        }
      }
      for (var j = 0; j < buttons.length; j++) {
        if (!used[j]) next.push(buttons[j]);
      }
      if (next.length === buttons.length) {
        html = html.replace(mosaicRe, mm[1] + next.join("") + mm[3]);
        changed = true;
      }
    }
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-area-mosaic-order-v1 -->" + "</head>");
      changed = true;
    }
  }

  // bh-area-add-hike-v1: append hike, sleigh, and tubing when the stored mosaic predates them.
  if (!html.includes("bh-area-add-hike-v1")) {
    var areaAddBtns = [
      '<button data-slot="around-10-hiking" class="shot s4" type="button" data-full="img/area-hike-aspens.png?v=area7" data-cap="hiking"><img src="img/area-hike-aspens.png?v=area7" alt="Family hiking a ridge above fall aspens" width="333" height="220" loading="eager" decoding="async" /><span class="lbl">hiking</span></button>',
      '<button data-slot="around-11-sleigh" class="shot s4" type="button" data-full="img/area-sleigh.jpg?v=area7" data-cap="horse-drawn sleigh"><img src="img/area-sleigh.jpg?v=area7" alt="Two horses pulling a red sleigh through the snow" width="877" height="658" loading="eager" decoding="async" /><span class="lbl">horse-drawn sleigh</span></button>',
      '<button data-slot="around-12-tubing" class="shot s4" type="button" data-full="img/area-tubing.jpg?v=area7" data-cap="sledding hill"><img src="img/area-tubing.jpg?v=area7" alt="Two people tubing on a snowy hill above town" width="1024" height="683" loading="eager" decoding="async" /><span class="lbl">sledding hill</span></button>'
    ];
    var areaAddRe = /(<div class="mosaic bh-area-mosaic"[^>]*>)([\s\S]*?)(<\/div>)/i;
    var areaAddMatch = html.match(areaAddRe);
    if (areaAddMatch && areaAddMatch[2].indexOf("area-hike-aspens.png") < 0) {
      html = html.replace(areaAddRe, areaAddMatch[1] + areaAddMatch[2] + areaAddBtns.join("") + areaAddMatch[3]);
      changed = true;
    }
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-area-add-hike-v1 -->" + "</head>");
      changed = true;
    }
  }



  // bh-reviews-before-photos-v1: page order flyover, reviews, gallery;
  // nav-links, nav-more, bh-tmenu, and footer match that order.
  if (!html.includes("bh-reviews-before-photos-v1")) {
    function bhExtractSection(src, id) {
      var re = new RegExp("<section\\b[^>]*\\bid=\"" + id + "\"[^>]*>", "i");
      var m = re.exec(src);
      if (!m) return null;
      var start = m.index;
      var pos = start + m[0].length;
      var depth = 1;
      var lower = src.toLowerCase();
      while (depth > 0 && pos < src.length) {
        var nextOpen = lower.indexOf("<section", pos);
        var nextClose = lower.indexOf("</section", pos);
        if (nextClose < 0) return null;
        if (nextOpen >= 0 && nextOpen < nextClose) {
          var ch = lower[nextOpen + 8];
          if (ch === ">" || ch === " " || ch === "\t" || ch === "\n" || ch === "/") {
            depth++;
            pos = nextOpen + 8;
            continue;
          }
        }
        depth--;
        if (depth === 0) {
          var closeEnd = lower.indexOf(">", nextClose) + 1;
          return { start: start, end: closeEnd, html: src.slice(start, closeEnd) };
        }
        pos = nextClose + 9;
      }
      return null;
    }
    var fly = bhExtractSection(html, "flyover");
    var gal = bhExtractSection(html, "gallery");
    var rev = bhExtractSection(html, "reviews");
    if (fly && gal && rev && fly.end <= gal.start && gal.end <= rev.start) {
      html = html.slice(0, fly.end) + "\n\n    " + rev.html + "\n\n    " + gal.html + html.slice(rev.end);
      changed = true;
    }
    var linksBefore = html;
    html = html.replace(/(<li>\s*<a href="#gallery">Photos<\/a>\s*<\/li>)\s*(<li>\s*<a href="#reviews">Reviews<\/a>\s*<\/li>)/g, "$2\n        $1");
    html = html.replace(/(<a href="#gallery">Photos<\/a>)\s*(<a href="#reviews">Reviews<\/a>)/g, "$2$1");
    if (html !== linksBefore) changed = true;
    if (html.includes("</head>")) {
      html = html.replace("</head>", "<!-- bh-reviews-before-photos-v1 -->" + "</head>");
      changed = true;
    }
  }



  // bh-gallery-highlights-remove-v1: drop the Highlights carousel group
  // (#gallery-highlights heading + 12-photo carousel) from Photos.
  // Filters, other groups, image assets, and gallery JS are unchanged.
  if (html.includes('id="gallery-highlights"') || html.includes("id='gallery-highlights'")) {
    var hlRe = /<div\b[^>]*\bid=["']gallery-highlights["'][^>]*>/i;
    var hlm = hlRe.exec(html);
    if (hlm) {
      var hlStart = hlm.index;
      var hlPos = hlStart + hlm[0].length;
      var hlDepth = 1;
      var hlLower = html.toLowerCase();
      var hlEnd = -1;
      while (hlDepth > 0 && hlPos < html.length) {
        var hlOpen = hlLower.indexOf("<div", hlPos);
        var hlClose = hlLower.indexOf("</div", hlPos);
        if (hlClose < 0) break;
        if (hlOpen >= 0 && hlOpen < hlClose) {
          var hlCh = hlLower[hlOpen + 4];
          if (hlCh === ">" || hlCh === " " || hlCh === "\t" || hlCh === "\n" || hlCh === "/") {
            hlDepth++;
            hlPos = hlOpen + 4;
            continue;
          }
        }
        hlDepth--;
        if (hlDepth === 0) {
          hlEnd = hlLower.indexOf(">", hlClose) + 1;
          break;
        }
        hlPos = hlClose + 5;
      }
      if (hlEnd > hlStart) {
        var hlCut = hlEnd;
        var hlNext = html.indexOf("<div", hlEnd);
        if (hlNext > hlEnd && /^\s*$/.test(html.slice(hlEnd, hlNext)) && /<div\b[^>]*\bgallery-group\b/i.test(html.slice(hlNext, hlNext + 180))) {
          hlCut = hlNext;
        }
        html = html.slice(0, hlStart) + html.slice(hlCut);
        changed = true;
        if (html.includes("</head>") && !html.includes("bh-gallery-highlights-remove-v1")) {
          html = html.replace("</head>", "<!-- bh-gallery-highlights-remove-v1 -->" + "</head>");
        }
      }
    }
  }

  // bh-v251-house-v1: delete standalone Floor Guide (#layout) on all viewports,
  // strip Layout nav/menu/footer links, add unlabeled floor sentences in House,
  // merge Hot tub & sauna + Deck & views, rename Yoga loft to Secret loft.
  if (!html.includes("bh-v251-house-v1")) {
    var layRe = /<section\b[^>]*\bid=["']layout["'][^>]*>/i;
    var laym = layRe.exec(html);
    if (laym) {
      var layStart = laym.index;
      var layPos = layStart + laym[0].length;
      var layDepth = 1;
      var layLower = html.toLowerCase();
      var layEnd = -1;
      while (layDepth > 0 && layPos < html.length) {
        var layOpen = layLower.indexOf("<section", layPos);
        var layClose = layLower.indexOf("</section", layPos);
        if (layClose < 0) break;
        if (layOpen >= 0 && layOpen < layClose) {
          var layCh = layLower[layOpen + 8];
          if (layCh === ">" || layCh === " " || layCh === "\t" || layCh === "\n" || layCh === "/") {
            layDepth++;
            layPos = layOpen + 8;
            continue;
          }
        }
        layDepth--;
        if (layDepth === 0) {
          layEnd = layLower.indexOf(">", layClose) + 1;
          break;
        }
        layPos = layClose + 9;
      }
      if (layEnd > layStart) {
        var after = html.slice(layEnd);
        var ws = after.match(/^\s*\n/);
        html = html.slice(0, layStart) + (ws ? after.slice(ws[0].length) : after);
      }
    }

    html = html.replace(/\s*<li>\s*<a href="#layout">Layout<\/a>\s*<\/li>/g, "");
    html = html.replace(/<a href="#layout">Layout<\/a>/g, "");
    html = html.replace(/<a\b[^>]*href="#layout"[^>]*>[\s\S]*?<\/a>/g, "");
    html = html.replace(/<li>\s*<\/li>/g, "");

    var ledeMark = "<p class=\"lede\">Experience architectural alpine living beneath sweeping cathedral ceilings. Sleeps eight, with a hot tub, barrel sauna, and Mount Quandary views—just twelve minutes from downtown Breckenridge.</p>";
    var floorP = "<p class=\"house-floor\">Lower level: a king suite, the bunk room and two baths. Upper level: the primary king suite and bath.</p>";
    if (html.includes(ledeMark) && !html.includes("house-floor")) {
      html = html.replace(ledeMark, ledeMark + "\n            " + floorP);
    }

    var oldPair = "<li><span class=\"amen-label\">Hot tub &amp; sauna<span class=\"amen-sep\">: </span></span> <span class=\"amen-text\">A private seven-seat hot tub framed by the mountain view, paired with a barrel sauna for four to six. Robes and hot-tub towels are in the house.</span></li>\n              <li><span class=\"amen-label\">Deck &amp; views<span class=\"amen-sep\">: </span></span> <span class=\"amen-text\">Mt. Quandary vistas from the deck, the hot tub, and the living room. A fire pit, an outdoor propane fireplace, a gas grill, Adirondack chairs, and dark-sky stargazing.</span></li>";
    var newOne = "<li><span class=\"amen-label\">Hot tub, sauna &amp; deck<span class=\"amen-sep\">: </span></span> <span class=\"amen-text\">A private seven-seat hot tub framed by the mountain view, paired with a barrel sauna for four to six; robes and hot-tub towels are in the house. Mt. Quandary vistas from the deck, the hot tub, and the living room, plus a fire pit, an outdoor propane fireplace, a gas grill, Adirondack chairs, and dark-sky stargazing.</span></li>";
    if (html.includes(oldPair)) {
      html = html.replace(oldPair, newOne);
    }

    html = html.replace(
      "<span class=\"amen-label\">Yoga loft<span class=\"amen-sep\">: </span></span> <span class=\"amen-text\">A quiet loft for yoga, with a mural by a local artist.</span>",
      "<span class=\"amen-label\">Secret loft<span class=\"amen-sep\">: </span></span> <span class=\"amen-text\">Climb the ladder to a hideaway in the peak of the A-frame, with yoga mats and a mural by a local artist.</span>"
    );
    html = html.replace(/data-cap="Yoga loft"/g, "data-cap=\"Secret loft\"");

    var v251Head = "<!-- bh-v251-house-v1 --><style id=\"bh-v251-house-v1\">#house .house-floor{margin:.85em 0 0;}</style><script id=\"bh-v251-layout-hash-v1\">(function(){function go(){if(location.hash!==\"#layout\")return;if(history.replaceState)history.replaceState(null,\"\",\"#house\");else location.hash=\"#house\";var t=document.getElementById(\"house\");if(t)t.scrollIntoView();}if(document.readyState===\"loading\")document.addEventListener(\"DOMContentLoaded\",go);else go();window.addEventListener(\"hashchange\",go);})();</script>";
    if (html.includes("</head>")) {
      html = html.replace("</head>", v251Head + "</head>");
    }
    changed = true;
  }

  // bh-v252-house-hash-v1: map #layout through bootTop to #house (cold load);
  // merge House lede + unlabeled floor block into one paragraph.
  if (!html.includes("bh-v252-house-hash-v1")) {
    var bootOld = "      var DEEP_IDS = [\"availability\", \"book\"];\n      var deepId = (location.hash || \"\").slice(1);\n      var isDeep = DEEP_IDS.indexOf(deepId) !== -1 && !!document.getElementById(deepId);\n      function goDeep() {\n        var el = document.getElementById(deepId);\n        if (el) el.scrollIntoView({ block: \"start\" });\n      }\n      function bootTop() {\n        if (userMoved) return;\n        if (isDeep) { goDeep(); return; }\n        goTop();\n        if (location.hash && location.hash !== \"#\" && location.hash !== \"#top\") {\n          try {\n            history.replaceState(null, \"\", location.pathname + location.search);\n          } catch (err) {}\n        }\n      }\n      bootTop();\n      window.addEventListener(\"load\", function () { bootTop(); });\n      window.addEventListener(\"pageshow\", function () { bootTop(); });\n      setTimeout(bootTop, 0);\n      setTimeout(bootTop, 200);\n      if (isDeep) {\n        setTimeout(function () { if (!userMoved) goDeep(); }, 900);\n        setTimeout(function () { if (!userMoved) goDeep(); }, 2000);\n      }";
    var bootNew = "      var DEEP_IDS = [\"availability\", \"book\"];\n      var mappedLayout = (location.hash === \"#layout\");\n      if (mappedLayout) {\n        try { history.replaceState(null, \"\", location.pathname + location.search + \"#house\"); } catch (err) {}\n      }\n      var deepId = (location.hash || \"\").slice(1);\n      var isDeep = DEEP_IDS.indexOf(deepId) !== -1 && !!document.getElementById(deepId);\n      var isMappedHouse = mappedLayout && !!document.getElementById(\"house\");\n      function goDeep() {\n        var el = document.getElementById(isMappedHouse ? \"house\" : deepId);\n        if (el) el.scrollIntoView({ block: \"start\" });\n      }\n      function bootTop() {\n        if (userMoved) return;\n        if (isDeep || isMappedHouse) { goDeep(); return; }\n        goTop();\n        if (location.hash && location.hash !== \"#\" && location.hash !== \"#top\") {\n          try {\n            history.replaceState(null, \"\", location.pathname + location.search);\n          } catch (err) {}\n        }\n      }\n      bootTop();\n      window.addEventListener(\"load\", function () { bootTop(); });\n      window.addEventListener(\"pageshow\", function () { bootTop(); });\n      setTimeout(bootTop, 0);\n      setTimeout(bootTop, 200);\n      if (isDeep || isMappedHouse) {\n        setTimeout(function () { if (!userMoved) goDeep(); }, 900);\n        setTimeout(function () { if (!userMoved) goDeep(); }, 2000);\n      }";
    if (html.includes(bootOld)) {
      html = html.replace(bootOld, bootNew);
    }

    var oldHouseCopy = "<p class=\"lede\">Experience architectural alpine living beneath sweeping cathedral ceilings. Sleeps eight, with a hot tub, barrel sauna, and Mount Quandary views—just twelve minutes from downtown Breckenridge.</p>\n            <p class=\"house-floor\">Lower level: a king suite, the bunk room and two baths. Upper level: the primary king suite and bath.</p>";
    var newHouseCopy = "<p class=\"lede\">Experience architectural alpine living beneath sweeping cathedral ceilings, with a king suite, the bunk room and two baths on the lower level and the primary king suite and bath on the upper level. Sleeps eight, with a hot tub, barrel sauna, and Mount Quandary views—just twelve minutes from downtown Breckenridge.</p>";
    if (html.includes(oldHouseCopy)) {
      html = html.replace(oldHouseCopy, newHouseCopy);
    }

    if (html.includes("</head>") && !html.includes("bh-v252-house-hash-v1")) {
      html = html.replace("</head>", "<!-- bh-v252-house-hash-v1 -->" + "</head>");
    }
    changed = true;
  }

  // bh-v253-amenity-copy-v1: lighten deck/views blurb; update Secret loft body.
  if (!html.includes("bh-v253-amenity-copy-v1")) {
    var oldDeckBody = "A private seven-seat hot tub framed by the mountain view, paired with a barrel sauna for four to six; robes and hot-tub towels are in the house. Mt. Quandary vistas from the deck, the hot tub, and the living room, plus a fire pit, an outdoor propane fireplace, a gas grill, Adirondack chairs, and dark-sky stargazing.";
    var newDeckBody = "A private seven-seat hot tub framed by the mountain view, paired with a barrel sauna for four to six; robes and hot-tub towels are in the house. Mt. Quandary views, a fire pit, grill and dark-sky stargazing.";
    if (html.includes(oldDeckBody)) {
      html = html.replace(oldDeckBody, newDeckBody);
    }
    var oldLoft = "Climb the ladder to a hideaway in the peak of the A-frame, with yoga mats and a mural by a local artist.";
    var newLoft = "Climb the ladder to a hideaway in the peak of the A-frame with yoga mats, bean bags, and a mural by a local artist.";
    if (html.includes(oldLoft)) {
      html = html.replace(oldLoft, newLoft);
    }
    if (html.includes("</head>") && !html.includes("bh-v253-amenity-copy-v1")) {
      html = html.replace("</head>", "<!-- bh-v253-amenity-copy-v1 -->" + "</head>");
    }
    changed = true;
  }

  // bh-v254-nav-label-v1: menu label Basecamp → The House (href stays #house).
  // Covers desktop nav, nav-more, compact tmenu, footer, and mnav summary if present.
  // Does not touch skip links, section copy, alt text, or test-title cleanup strings.
  (function () {
    var before = html;
    html = html.replace(/<a([^>]*href="#house"[^>]*)>Basecamp<\/a>/g, "<a$1>The House</a>");
    html = html.replace(/<summary>Basecamp<\/summary>/g, "<summary>The House</summary>");
    if (html !== before) changed = true;
  })();

  // bh-gallery-cap-v282: bedroom, bath, and Around the home captions.
  // Runs after v272–v277 so it wins over the older bedside caption.
  // Ski / snowboard / dog-sled label font and color, scoped to these three groups.
  (function () {
    function fileOf(btn) {
      var m = /data-full="([^"]+)"/.exec(btn) || /src="([^"]+)"/.exec(btn);
      if (!m) return "";
      var path = m[1].split("?")[0];
      var i = path.lastIndexOf("img/");
      return i >= 0 ? path.slice(i) : path;
    }
    function retargetFile(btn, file) {
      var next = btn.replace(/data-full="[^"]*"/, 'data-full="' + file + '"');
      if (/src="/.test(next)) next = next.replace(/src="[^"]*"/, 'src="' + file + '"');
      return next;
    }
    function capOf(btn) {
      var m = /data-cap="([^"]*)"/.exec(btn);
      return m ? m[1] : "";
    }
    function withCap(btn, cap) {
      var next = btn;
      if (/data-cap="/.test(next)) next = next.replace(/data-cap="[^"]*"/, 'data-cap="' + cap + '"');
      else next = next.replace(/<button\b/i, '<button data-cap="' + cap + '"');
      if (/<span class="lbl">/.test(next)) next = next.replace(/(<span class="lbl">)[\s\S]*?(<\/span>)/, "$1" + cap + "$2");
      else next = next.replace(/<\/button>\s*$/i, '<span class="lbl">' + cap + "</span></button>");
      return next;
    }
    function buttonsOf(inner) {
      var buttons = [];
      var re = /<button\b[\s\S]*?<\/button>/gi;
      var m;
      while ((m = re.exec(inner))) buttons.push(m[0]);
      return buttons;
    }
    function rewriteGroup(src, groupId, transformFn) {
      var re = new RegExp('(<div[^>]*\\bid="' + groupId + '"[^>]*>[\\s\\S]*?<div class="gc-track"[^>]*>)([\\s\\S]*?)(</div>)', "i");
      var m = src.match(re);
      if (!m) return src;
      var buttons = buttonsOf(m[2]);
      var next = transformFn(buttons.slice());
      if (!next) return src;
      var inner = "\n          " + next.join("\n          ") + "\n          ";
      var rebuilt = m[1] + inner + m[3];
      if (rebuilt === m[0]) return src;
      return src.replace(m[0], rebuilt);
    }

    var bedCaps = {
      "img/bed-primary-bc58-1.jpg": "Primary King Suite",
      "img/bed-primary-bc58-2.jpg": "Primary King Suite",
      "img/bed-primary-bc58-3.jpg": "Primary King Suite",
      "img/bed-primary-bc58-4.jpg": "Primary King Suite",
      "img/bed-primary-bc58-5.jpg": "Primary King Suite",
      "img/bed-primary-bc58-7.jpg": "Primary coffee station",
      "img/king-barn-bc72.jpg": "Lower level king en-suite",
      "img/bed-king2-bc58-1.jpg": "Lower level king en-suite",
      "img/bed-primary-bc58-8.jpg": "Lower level king en-suite",
      "img/bed-king2-bc58-2.jpg": "Lower level king en-suite",
      "img/bed-king2-bc58-4.jpg": "Lower level king en-suite",
      "img/bed-king2-bc58-3.jpg": "Lower level king en-suite"
    };
    var robeSrc = "img/bath-primary-robe.jpg";
    var robeBtn = '<button style="--ar:1600/1067" data-slot="gallery-bath-primary-robe" class="shot s6" type="button" data-full="' + robeSrc + '" data-cap="Primary king suite bath">\n            <img src="' + robeSrc + '" alt="Primary bath with a waffle robe and folded towels on the wall, a toilet to the left, and a glass shower to the right" loading="lazy" decoding="async" />\n          </button>';
    var bathPlan = [
      ["img/bath-primary-bc68.jpg", "Primary king suite bath"],
      ["img/bath-primary-bc58-1.jpg", "Primary king suite bath"],
      [robeSrc, "Primary king suite bath"],
      ["img/bath-primary-bc58-3.jpg", "Primary king suite bath"],
      ["img/bath-ensuite-bc68.jpg", "Lower level king en-suite"],
      ["img/bath-double.jpg", "Lower level king en-suite"],
      ["img/bath-hall-bc68.jpg", "Hallway bath"],
      ["img/bath-public-goods.jpg", "Hallway bath"],
      ["img/bath-hall-bc58-1.jpg", "Hallway bath"],
      ["img/bath-hall-bc58-2.jpg", "Hallway bath"]
    ];
    var detailCaps = {
      "img/entry-hall-bc58.jpg": "Entryway",
      "img/laundry-bc58.jpg": "Laundry room",
      "img/garage-gear-bc58.jpg": "Garage adventure wall"
    };

    var next = html;
    next = rewriteGroup(next, "gallery-bedrooms", function (btns) {
      return btns.map(function (b) {
        var f = fileOf(b);
        var cap = Object.prototype.hasOwnProperty.call(bedCaps, f) ? bedCaps[f] : capOf(b);
        if (!cap) return b;
        return withCap(b, cap);
      });
    });
    next = rewriteGroup(next, "gallery-baths", function (btns) {
      var byFile = Object.create(null);
      btns.forEach(function (b) { byFile[fileOf(b)] = b; });
      if (!byFile[robeSrc]) byFile[robeSrc] = robeBtn;
      if (byFile["img/bath-ensuite-bc58-1.jpg"] && !byFile["img/bath-public-goods.jpg"]) {
        byFile["img/bath-public-goods.jpg"] = retargetFile(byFile["img/bath-ensuite-bc58-1.jpg"], "img/bath-public-goods.jpg");
      }
      var used = Object.create(null);
      var ordered = [];
      bathPlan.forEach(function (row) {
        var b = byFile[row[0]];
        if (!b) return;
        used[row[0]] = 1;
        ordered.push(withCap(b, row[1]));
      });
      btns.forEach(function (b) {
        var f = fileOf(b);
        if (f === "img/bath-ensuite-bc58-1.jpg") return;
        if (!used[f]) ordered.push(b);
      });
      return ordered;
    });
    next = rewriteGroup(next, "gallery-loft", function (btns) {
      return btns.map(function (b) {
        if (fileOf(b) !== "img/loft-west.jpg") return b;
        return retargetFile(b, "img/loft-stair-rail.jpg");
      });
    });
    next = rewriteGroup(next, "gallery-details", function (btns) {
      return btns.filter(function (b) {
        return fileOf(b) !== "img/details-hallway-bc58-1.jpg";
      }).map(function (b) {
        var f = fileOf(b);
        if (!Object.prototype.hasOwnProperty.call(detailCaps, f)) return b;
        return withCap(b, detailCaps[f]);
      });
    });
    if (!next.includes('id="bh-gallery-cap-v282"') && next.includes("</head>")) {
      var css = '<style id="bh-gallery-cap-v282">#gallery-bedrooms .shot .lbl,#gallery-baths .shot .lbl,#gallery-details .shot .lbl{display:block!important;position:absolute!important;left:0!important;right:0!important;bottom:0!important;padding:1.4rem .7rem .55rem!important;background:linear-gradient(to top,rgba(13,13,11,.82),transparent)!important;font-size:.7rem!important;letter-spacing:.12em!important;text-transform:uppercase!important;color:var(--cream,#F2EDE4)!important;text-align:left!important;pointer-events:none!important;z-index:2!important}</style>';
      next = next.replace("</head>", css + "</head>");
    }
    if (next !== html) {
      html = next;
      changed = true;
    }
  })();

  // bh-v282-desktop-nav: desktop (>=1366px) nav links, Local Events label and temperature +30% font.
  if (!html.includes('id="bh-v282-desktop-nav"') && html.includes("</head>")) {
    html = html.replace("</head>", "<style id=\"bh-v282-desktop-nav\">@media (min-width:1366px){nav .nav-end .nav-links a{font-size:17.576px!important}nav .nav-end .bh-ev-trigger .bh-ev-label{font-size:14.144px!important}nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:14.976px!important}}</style>" + "</head>");
    changed = true;
  }

  // bh-v283-mobile-nav: mobile (<=767px) menu items, Local Events, temperature +30% font; wider Reserve; more temp-to-Reserve gap. Tiers at 389/360/320 keep one row.
  if (!html.includes('id="bh-v283-mobile-nav"') && html.includes("</head>")) {
    html = html.replace("</head>", "<style id=\"bh-v283-mobile-nav\">@media (max-width:767px){nav .bh-tmenu .bh-tmenu-panel a,nav .bh-tmenu .bh-tmenu-panel .bh-tmenu-action{font-size:14.976px!important}nav .nav-end .bh-ev-trigger .bh-ev-label{font-size:9.984px!important}nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:11.981px!important}nav .nav-end{gap:5px!important}nav .nav-end>.bh-tmenu>summary{padding-left:5px!important;padding-right:5px!important}nav .nav-end .bh-ev-trigger,nav .nav-end .bh-wx-trigger{padding-left:5px!important;padding-right:5px!important;gap:3px!important}nav .nav-end #header-reserve{margin-left:9.2px!important;padding-left:18.2px!important;padding-right:18.2px!important}}@media (max-width:389px){nav .nav-end{gap:4px!important}nav .nav-end>.bh-tmenu>summary,nav .nav-end .bh-ev-trigger,nav .nav-end .bh-wx-trigger{padding-left:4px!important;padding-right:4px!important}nav .nav-end .bh-ev-trigger,nav .nav-end .bh-wx-trigger{gap:2px!important}nav .nav-end #header-reserve{margin-left:10.2px!important}}@media (max-width:360px){nav .nav-end{gap:3px!important}nav .nav-end #header-reserve{margin-left:7.6px!important;padding-left:12.57px!important;padding-right:12.57px!important}}@media (max-width:320px){nav .nav-end{gap:1.6px!important}nav .nav-end>.bh-tmenu>summary,nav .nav-end .bh-ev-trigger,nav .nav-end .bh-wx-trigger{padding-left:3.2px!important;padding-right:3.2px!important}nav .nav-end .bh-ev-trigger .bh-ev-label{font-size:8.832px!important}nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:10.598px!important}nav .nav-end .bh-ev-trigger,nav .nav-end .bh-wx-trigger{gap:1.5px!important}nav .nav-end #header-reserve{margin-left:4px!important;padding-left:6px!important;padding-right:6px!important}}</style>" + "</head>");
    changed = true;
  }

  // bh-v284-tablet-nav: tablet 768-1023 nav +30%/gap/wider Reserve; 1180-1365 Local Events+temp +30%, gap, wider Reserve; >=1366 wider Reserve only.
  if (!html.includes('id="bh-v284-tablet-nav"') && html.includes("</head>")) {
    html = html.replace("</head>", "<style id=\"bh-v284-tablet-nav\">@media (min-width:768px) and (max-width:1023px){nav .bh-tmenu .bh-tmenu-panel a,nav .bh-tmenu .bh-tmenu-panel .bh-tmenu-action{font-size:14.976px!important}nav .nav-end .bh-ev-trigger .bh-ev-label{font-size:12.48px!important}nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:14.976px!important}nav .nav-end #header-reserve{margin-left:7px!important;padding-left:22.75px!important;padding-right:22.75px!important}}@media (min-width:1180px) and (max-width:1365px){nav .nav-end .bh-ev-trigger .bh-ev-label{font-size:14.144px!important}nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:14.976px!important}nav .nav-end #header-reserve{margin-left:7px!important;padding-left:19.65px!important;padding-right:19.65px!important}}@media (min-width:1366px) and (max-width:1439px){nav .nav-end{gap:12px!important}nav .nav-end #header-reserve{margin-left:2.4px!important;padding-left:19.65px!important;padding-right:19.65px!important}}@media (min-width:1440px){nav .nav-end #header-reserve{padding-left:29.95px!important;padding-right:29.95px!important}}</style>" + "</head>");
    changed = true;
  }

  // bh-v286-text10: remaining site text +10% (generated per-rule overrides, excludes nav/header Reserve/dropdown panels/hero brand+tagline/logo). Injected before </body> so it follows in-body styles.
  if (!html.includes('id="bh-v286-text10"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v286-text10\">.skip:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.875rem) * 1.1)}.btn-gold:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.785rem) * 1.1)}.eyebrow:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.745rem) * 1.1)}.hero h1:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((clamp(2.825rem, 12vw, 4.525rem)) * 1.1)}.btn-ghost:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.805rem) * 1.1)}.hero-fact-val:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.825rem) * 1.1)}.hero-fact-lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.685rem) * 1.1)}.section-title:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((clamp(1.975rem, 6vw, 3.125rem)) * 1.1)}.lede:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.075rem) * 1.1)}.fact-n:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((clamp(1.175rem, 3.2vw, 1.475rem)) * 1.1)}.fact-l:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((clamp(0.545rem, 1.35vw, 0.625rem)) * 1.1)}.amenity-list li:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.005rem) * 1.1)}.amenity-list li span:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.705rem) * 1.1)}.caption:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.825rem) * 1.1)}.flyover-play-label:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.745rem) * 1.1)}.gallery-intro .lede:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.045rem) * 1.1)}.shot figcaption:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.shot .lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.745rem) * 1.1)}.gallery-note:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.875rem) * 1.1)}.gallery-filter:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.745rem) * 1.1)}.gallery-count:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.705rem) * 1.1)}.gallery-group-title:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((clamp(1.475rem, 3.5vw, 1.975rem)) * 1.1)}.gallery-group-title .eyebrow:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.705rem) * 1.1)}.rule h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.325rem) * 1.1)}.rule p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.985rem) * 1.1)}.rule-facts li:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.985rem) * 1.1)}.rule-note:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.905rem) * 1.1)}.floor-tag:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.705rem) * 1.1)}.floor h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.375rem) * 1.1)}.floor p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.985rem) * 1.1)}.faq-item h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.275rem) * 1.1)}.faq-item p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.005rem) * 1.1)}.faq-facts li:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.985rem) * 1.1)}.contact-card h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.475rem) * 1.1)}.contact-card p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.005rem) * 1.1)}.contact-ig:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.075rem) * 1.1)}.contact-ig-handle:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.375rem) * 1.1)}.contact-email-line:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.945rem) * 1.1)}.contact-form label:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.745rem) * 1.1)}.contact-form input:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.contact-form textarea:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.045rem) * 1.1)}.contact-form-status:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.9375rem) * 1.1)}.season h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.475rem) * 1.1)}.season .when:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.705rem) * 1.1)}.season li:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.985rem) * 1.1)}.points li:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.985rem) * 1.1)}.points strong:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.965rem) * 1.1)}.widget-loading p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.845rem) * 1.1)}.place-card-img .place-n:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.225rem) * 1.1)}.place-card h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.375rem) * 1.1)}.place-card p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.965rem) * 1.1)}.place-tag:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.705rem) * 1.1)}.review-stars:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.905rem) * 1.1)}.review-dot:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.825rem) * 1.1)}.review-date:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.745rem) * 1.1)}.review blockquote:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.045rem) * 1.1)}.review-tag:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.705rem) * 1.1)}.foot-name:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.475rem) * 1.1)}.foot-blurb:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.925rem) * 1.1)}.foot-links a:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.845rem) * 1.1)}.foot-bottom:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.805rem) * 1.1)}.lb-cap:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.825rem) * 1.1)}.lb-close:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.785rem) * 1.1)}@media (min-width: 768px){.hero h1:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((clamp(4.325rem, 9vw, 6.525rem)) * 1.1)}}@media (min-width: 1280px){.hero h1:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((7.125rem) * 1.1)}}@media (min-width: 1280px){.review blockquote:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.075rem) * 1.1)}}@media (min-width: 1280px){.gallery-intro .lede:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.075rem) * 1.1)}}.book-bar-copy:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.905rem) * 1.1)}.book-bar-copy strong:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.945rem) * 1.1)}.btn-bar-ghost:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.745rem) * 1.1)}.mail-toast:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.905rem) * 1.1)}#gallery .gc-track > .shot > .photo-label:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.62rem) * 1.1)}.section-title:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((clamp(1.85rem, 5.4vw, 2.85rem)) * 1.1)}.h-stat:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.78rem) * 1.1)}.amenity-list li:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.965rem) * 1.1)}#quick-facts h2:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((clamp(1.6rem, 4.4vw, 2.2rem)) * 1.1)}#quick-facts > div > h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.705rem) * 1.1)}#quick-facts li:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.935rem) * 1.1)}.qf-item h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.15rem) * 1.1)}.qf-item p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.935rem) * 1.1)}@media (max-width: 767px){.shot .lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.shot figcaption:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.62rem) * 1.1)}}.faq-license:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.78rem) * 1.1)}.floor p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.965rem) * 1.1)}.foot-bottom:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.87rem) * 1.1)}.photo-set-label:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),#photo-set-label:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),[class*=\"photo-set-label\"]:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.test-badge:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),[data-test-badge]:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0px) * 1.1)!important}.hero p.eyebrow:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0px) * 1.1)!important}@media (min-width: 768px) and (max-width: 1023px){.bh-mnav-house > summary:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.936rem) * 1.1)!important}}@media (min-width: 768px) and (max-width: 1023px){.bh-mnav > a:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.936rem) * 1.1)!important}}@media (min-width: 768px) and (max-width: 1023px){.bh-mnav-panel a:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.72rem) * 1.1)!important}}@media (max-width: 767px){.bh-mnav > a:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.7728rem) * 1.1)!important}}@media (max-width: 767px){.bh-mnav-house > summary:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.7728rem) * 1.1)!important}}@media (max-width: 767px){.bh-mnav-panel a:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.7rem) * 1.1)!important}}.around .shot .lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.around .bh-area-mosaic .shot .lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.7rem) * 1.1)!important}.hero h1:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero p.eyebrow:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero-loc:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero .hero-facts:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero-facts:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero-fact-val:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero-fact-lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero-place:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0px) * 1.1)!important}.hero-mins:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.075rem) * 1.1)!important}@media (min-width: 768px){.hero-mins:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.145rem) * 1.1)!important}}@media (min-width: 1024px){.hero-mins:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.145rem) * 1.1)!important}}.hero h1:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero p.eyebrow:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero-loc:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0px) * 1.1)!important}.hero h1:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero p.eyebrow:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero-loc:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero .hero-facts:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero-facts:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0px) * 1.1)!important}@media (min-width: 768px) and (max-width: 1023px){.hero-mins:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.32rem) * 1.1)!important}}@media (max-width: 767px){.hero-mins:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.86rem) * 1.1)!important}}@media (max-width: 600px){#house .h-stat:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.68rem) * 1.1)!important}}#gallery-bedrooms .shot .lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),#gallery-baths .shot .lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),#gallery-details .shot .lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((0.7rem) * 1.1)!important}.rc-btn:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.6rem) * 1.1)}main section p:not(.eyebrow):not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),main section li:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.lede:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.gallery-intro .lede:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.amen-text:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.amenity-list li:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.floor p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.qf-item p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.review blockquote:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.review blockquote p:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.ask-mail:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.inline-mail:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.contact-email-line:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),footer a:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),footer .foot-license:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.foot-bottom:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((var(--fs-body)) * 1.1)!important}.eyebrow:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.review-date:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.review-tag:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.place-tag:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.amen-label:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.floor-tag:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.when:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.gallery-count:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.gallery-filter:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.flyover-play-label:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.hero-fact-lbl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.contact label:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.faq-license:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.h-stat:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)),.h-stat span:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((var(--fs-small)) * 1.1)!important}.contact-ig:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.125rem) * 1.1)!important}@media (max-width: 767px){.rc-btn:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((1.3rem) * 1.1)}}.rc-more:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((var(--fs-small,.745rem)) * 1.1)}footer .foot-links a:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((13.52px) * 1.1)!important}.bp67-m h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((30px) * 1.1)}.bp67-g:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((17px) * 1.1)}.bp67-dow:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((12px) * 1.1)}.bp67-nav:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((22px) * 1.1)}.bp67-foot:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((13px) * 1.1)}.bp67-clear:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((13px) * 1.1)}.bp67-n:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((28px) * 1.1)}.bp67-lab:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((10px) * 1.1)}.bp67-val:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((14px) * 1.1)}.bp67-st:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((14px) * 1.1)}.bp67-st small:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((11px) * 1.1)}.bp67-st button:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((14px) * 1.1)}.bp67-note:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((12px) * 1.1)}.bp67-reserve:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((15px) * 1.1)}.bp67-nc:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((12px) * 1.1)}#bp67 p.bp67-n:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((28px) * 1.1)!important}#bp67 p.bp67-note:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((12px) * 1.1)!important}#bp67 p.bp67-nc:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((12px) * 1.1)!important}@media (max-width: 820px){.bp67-m h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((28px) * 1.1)}}@media (max-width: 820px){.bp67-pbar .pn:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((22px) * 1.1)}}@media (max-width: 820px){.bp67-pbar .pd:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((12px) * 1.1)}}@media (max-width: 820px){.bp67-pbar .pl:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((10.5px) * 1.1)}}@media (max-width: 820px){.bp67-pbar .bp67-reserve:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((14px) * 1.1)}}.bp69-dates .bp69-v:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((27px) * 1.1)}.bp69-guests .bp69-v:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((15px) * 1.1)}#bp67 p.bp69-live:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((13px) * 1.1)!important}#bp67 p.bp67-note.bp69-cancel:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((13px) * 1.1)!important}.bp69-pt:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((10px) * 1.1)}.bp69-pn:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((22px) * 1.1)}.bp69-x:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((20px) * 1.1)}.bp69-pop .bp67-m h3:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((24px) * 1.1)}.bp69-pop .bp67-g:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((15px) * 1.1)}.bp69-pf .bp67-clear:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((13px) * 1.1)}.bp69-done:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((13px) * 1.1)}@media (max-width: 820px){.bp69-dates .bp69-v:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((24px) * 1.1)}}.gc-count:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((var(--fs-small,.745rem)) * 1.1)}@media (max-width: 820px){.bp70-r:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((12px) * 1.1)}}.bp81-h:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((11px) * 1.1)}.bp81-x:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((20px) * 1.1)}.bp81-wait:not(:where(nav, nav *, .hero-inner, .hero-inner *, #bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *)){font-size:calc((12px) * 1.1)}@media (max-width:329px){#house p.h-stat{font-size:calc(0.68rem * 1.06)!important}}@media (max-width:359px){#contact .contact-ig{flex-wrap:wrap!important;max-width:100%!important}}</style>" + "</body>");
    changed = true;
  }

  // bh-v287-fixes: gallery pills fit (>=1024 one row / 1024-1365 wrap), tablet House lede full width; weather chip retry+last-good cache (in bh-wx-7day-js).
  if (!html.includes('id="bh-v287-fixes"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v287-fixes\">@media (min-width:1024px){#gallery .gallery-filters{gap:8px!important}#gallery .gallery-filters .gallery-filter{padding-left:16px!important;padding-right:16px!important;flex:0 0 auto!important}}@media (min-width:1024px) and (max-width:1365px){#gallery .gallery-filters{flex-wrap:wrap!important;justify-content:center!important;overflow-x:visible!important;row-gap:8px!important}}@media (min-width:768px) and (max-width:1023px){#house .house-grid .lede{max-width:none!important;width:100%!important}}@media (min-width:1024px) and (max-width:1180px){#house .house-grid .lede{max-width:min(100%,46em)!important}}</style>" + "</body>");
    changed = true;
  }

  // bh-v288-dropdown20: text inside Local Events, Weather and Menu dropdown panels x1.2 (scoped copies of panel font-size rules).
  if (!html.includes('id="bh-v288-dropdown20"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v288-dropdown20\">.bh-wx-panel-title:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((0.58rem) * 1.2)}.bh-wx-day .bh-wx-dlabel:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((0.68rem) * 1.2)}.bh-wx-day .bh-wx-hi:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((0.7rem) * 1.2)}.bh-wx-day .bh-wx-lo:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((0.66rem) * 1.2)}.bh-ev-panel-title:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((0.58rem) * 1.2)}.bh-ev-item-name:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((0.78rem) * 1.2)}.bh-ev-item-date:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((0.62rem) * 1.2)}.bh-ev-item-desc:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((0.66rem) * 1.2)}@media (max-width: 1023px){.bh-tmenu-panel a:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *),.bh-tmenu-panel button.bh-tmenu-action:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((0.72rem) * 1.2)!important}}@media (max-width: 767px){nav .bh-tmenu .bh-tmenu-panel a:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *),nav .bh-tmenu .bh-tmenu-panel .bh-tmenu-action:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((14.976px) * 1.2)!important}}@media (min-width: 768px) and (max-width: 1023px){nav .bh-tmenu .bh-tmenu-panel a:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *),nav .bh-tmenu .bh-tmenu-panel .bh-tmenu-action:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *){font-size:calc((14.976px) * 1.2)!important}}</style>" + "</body>");
    changed = true;
  }
  // bh-v289-bold-reserve: header Reserve (and hidden book-bar Book a stay, same .btn-gold class) font-weight 700; side padding -0.08em per tier so button width is unchanged.
  if (!html.includes('id="bh-v289-bold-reserve"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v289-bold-reserve\">#header-reserve.btn-gold,a#header-reserve,#book-bar a.btn-gold[href=\"/book\"]{font-weight:400!important}.btn-gold:is(#header-reserve){padding-left:max(0px,calc((1.15rem) - 0.08em));padding-right:max(0px,calc((1.15rem) - 0.08em))}@media (max-width: 1439px){.nav-end > .btn-gold:is(#header-reserve){padding-left:max(0px,calc((0.7rem) - 0.08em));padding-right:max(0px,calc((0.7rem) - 0.08em))}}@media (min-width: 768px) and (max-width: 1023px){#header-reserve:is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve){padding-left:max(0px,calc((0.85rem) - 0.08em))!important;padding-right:max(0px,calc((0.85rem) - 0.08em))!important}}@media (max-width: 767px){#header-reserve:is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve){padding-left:max(0px,calc((0.7rem) - 0.08em))!important;padding-right:max(0px,calc((0.7rem) - 0.08em))!important}}@media (max-width: 360px){#header-reserve:is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve){padding-left:max(0px,calc((0.42rem) - 0.08em))!important;padding-right:max(0px,calc((0.42rem) - 0.08em))!important}}@media (max-width: 320px){#header-reserve:is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve){padding-left:max(0px,calc((0.2rem) - 0.08em))!important;padding-right:max(0px,calc((0.2rem) - 0.08em))!important}}@media (min-width: 1024px) and (max-width: 1037px){#header-reserve:is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve){padding-left:max(0px,calc((6.2px) - 0.08em))!important;padding-right:max(0px,calc((6.2px) - 0.08em))!important}}@media (max-width: 767px){nav .nav-end #header-reserve:is(#header-reserve){padding-left:max(0px,calc((18.2px) - 0.08em))!important;padding-right:max(0px,calc((18.2px) - 0.08em))!important}}@media (max-width: 360px){nav .nav-end #header-reserve:is(#header-reserve){padding-left:max(0px,calc((12.57px) - 0.08em))!important;padding-right:max(0px,calc((12.57px) - 0.08em))!important}}@media (max-width: 320px){nav .nav-end #header-reserve:is(#header-reserve){padding-left:max(0px,calc((6px) - 0.08em))!important;padding-right:max(0px,calc((6px) - 0.08em))!important}}@media (min-width: 768px) and (max-width: 1023px){nav .nav-end #header-reserve:is(#header-reserve){padding-left:max(0px,calc((22.75px) - 0.08em))!important;padding-right:max(0px,calc((22.75px) - 0.08em))!important}}@media (min-width: 1180px) and (max-width: 1365px){nav .nav-end #header-reserve:is(#header-reserve){padding-left:max(0px,calc((19.65px) - 0.08em))!important;padding-right:max(0px,calc((19.65px) - 0.08em))!important}}@media (min-width: 1366px) and (max-width: 1439px){nav .nav-end #header-reserve:is(#header-reserve){padding-left:max(0px,calc((19.65px) - 0.08em))!important;padding-right:max(0px,calc((19.65px) - 0.08em))!important}}@media (min-width: 1440px){nav .nav-end #header-reserve:is(#header-reserve){padding-left:max(0px,calc((29.95px) - 0.08em))!important;padding-right:max(0px,calc((29.95px) - 0.08em))!important}}</style></body>");
    changed = true;
  }
  // bh-v290-reserve-spacing: Reserve weight 800 + font x1.05 (padding trimmed, width kept); looser header spacing desktop/tablet/mobile; 321-359/361-374 use 320/360 tier metrics (fixes logo overlap); tmenu items +25% padding.
  if (!html.includes('id="bh-v290-reserve-spacing"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v290-reserve-spacing\">@media (min-width: 361px) and (max-width: 374px){.nav-logo .nav-eyebrow{display: none;}}@media (min-width: 361px) and (max-width: 374px){.nav-end{gap: 0.22rem !important;}}@media (min-width: 361px) and (max-width: 374px){.bh-tmenu > summary,.bh-ev-trigger,.bh-wx-trigger,#header-reserve,nav .nav-end > a.btn-gold{padding-left: 0.42rem !important; padding-right: 0.42rem !important;}}@media (min-width: 361px) and (max-width: 374px){nav .nav-end{gap: 3px !important;}}@media (min-width: 361px) and (max-width: 374px){nav .nav-end #header-reserve{margin-left: 7.6px !important; padding-left: 12.57px !important; padding-right: 12.57px !important;}}@media (min-width: 361px) and (max-width: 374px){#header-reserve:is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve){padding-left: max(0px, -0.08em + 0.42rem) !important; padding-right: max(0px, -0.08em + 0.42rem) !important;}}@media (min-width: 361px) and (max-width: 374px){nav .nav-end #header-reserve:is(#header-reserve){padding-left: max(0px, -0.08em + 12.57px) !important; padding-right: max(0px, -0.08em + 12.57px) !important;}}@media (min-width: 321px) and (max-width: 359px){.nav-end{gap: 0.1rem !important;}}@media (min-width: 321px) and (max-width: 359px){.bh-tmenu > summary,.bh-ev-trigger,.bh-wx-trigger,#header-reserve,nav .nav-end > a.btn-gold{padding-left: 0.2rem !important; padding-right: 0.2rem !important;}}@media (min-width: 321px) and (max-width: 359px){nav .nav-end{gap: 1.6px !important;}}@media (min-width: 321px) and (max-width: 359px){nav .nav-end > .bh-tmenu > summary,nav .nav-end .bh-ev-trigger,nav .nav-end .bh-wx-trigger{padding-left: 3.2px !important; padding-right: 3.2px !important;}}@media (min-width: 321px) and (max-width: 359px){}@media (min-width: 321px) and (max-width: 359px){}@media (min-width: 321px) and (max-width: 359px){nav .nav-end .bh-ev-trigger,nav .nav-end .bh-wx-trigger{gap: 1.5px !important;}}@media (min-width: 321px) and (max-width: 359px){nav .nav-end #header-reserve{margin-left: 4px !important; padding-left: 6px !important; padding-right: 6px !important;}}@media (min-width: 321px) and (max-width: 359px){#header-reserve:is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve){padding-left: max(0px, -0.08em + 0.2rem) !important; padding-right: max(0px, -0.08em + 0.2rem) !important;}}@media (min-width: 321px) and (max-width: 359px){nav .nav-end #header-reserve:is(#header-reserve){padding-left: max(0px, -0.08em + 6px) !important; padding-right: max(0px, -0.08em + 6px) !important;}}html body nav .nav-end a#header-reserve.btn-gold,html body #book-bar a.btn-gold[href=\"/book\"]{font-weight:400!important}html body #book-bar a.btn-gold[href=\"/book\"]{font-size:calc(0.8635rem * 1.05)!important}@media (min-width:1440px){html body nav .nav-end a#header-reserve.btn-gold{font-size:calc(0.785rem * 1.05)!important}}@media (min-width:1024px) and (max-width:1439px){html body nav .nav-end a#header-reserve.btn-gold{font-size:calc(0.68rem * 1.05)!important}}@media (min-width:768px) and (max-width:1023px){html body nav .nav-end a#header-reserve.btn-gold{font-size:calc(0.7rem * 1.05)!important}}@media (max-width:767px){html body nav .nav-end a#header-reserve.btn-gold{font-size:calc(0.496rem * 1.05)!important}}.btn-gold:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((1.15rem) - 0.28em));padding-right:max(2px,calc((1.15rem) - 0.28em))}@media (max-width: 1439px){.nav-end > .btn-gold:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((0.7rem) - 0.28em));padding-right:max(2px,calc((0.7rem) - 0.28em))}}@media (min-width: 768px) and (max-width: 1023px){#header-reserve:is(#header-reserve):is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((0.85rem) - 0.28em))!important;padding-right:max(2px,calc((0.85rem) - 0.28em))!important}}@media (max-width: 767px){#header-reserve:is(#header-reserve):is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((0.7rem) - 0.28em))!important;padding-right:max(2px,calc((0.7rem) - 0.28em))!important}}@media (max-width: 374px){#header-reserve:is(#header-reserve):is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((0.42rem) - 0.28em))!important;padding-right:max(2px,calc((0.42rem) - 0.28em))!important}}@media (max-width: 359px){#header-reserve:is(#header-reserve):is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((0.2rem) - 0.28em))!important;padding-right:max(2px,calc((0.2rem) - 0.28em))!important}}@media (min-width: 1024px) and (max-width: 1037px){#header-reserve:is(#header-reserve):is(#header-reserve),nav .nav-end > a.btn-gold:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((6.2px) - 0.28em))!important;padding-right:max(2px,calc((6.2px) - 0.28em))!important}}@media (max-width: 767px){nav .nav-end #header-reserve:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((18.2px) - 0.28em))!important;padding-right:max(2px,calc((18.2px) - 0.28em))!important}}@media (max-width: 374px){nav .nav-end #header-reserve:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((12.57px) - 0.28em))!important;padding-right:max(2px,calc((12.57px) - 0.28em))!important}}@media (max-width: 359px){nav .nav-end #header-reserve:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((6px) - 0.28em))!important;padding-right:max(2px,calc((6px) - 0.28em))!important}}@media (min-width: 768px) and (max-width: 1023px){nav .nav-end #header-reserve:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((22.75px) - 0.28em))!important;padding-right:max(2px,calc((22.75px) - 0.28em))!important}}@media (min-width: 1180px) and (max-width: 1365px){nav .nav-end #header-reserve:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((19.65px) - 0.28em))!important;padding-right:max(2px,calc((19.65px) - 0.28em))!important}}@media (min-width: 1366px) and (max-width: 1439px){nav .nav-end #header-reserve:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((19.65px) - 0.28em))!important;padding-right:max(2px,calc((19.65px) - 0.28em))!important}}@media (min-width: 1440px){nav .nav-end #header-reserve:is(#header-reserve):is(#header-reserve){padding-left:max(2px,calc((29.95px) - 0.28em))!important;padding-right:max(2px,calc((29.95px) - 0.28em))!important}}@media (min-width:1024px){html body nav > .nav-end.nav-end{justify-content:space-between!important;column-gap:0px!important;flex-grow:0!important;flex-shrink:1!important;min-width:0!important}}@media (min-width:1024px) and (max-width:1179px){html body nav:has(> .nav-end){padding-left:20px!important;padding-right:20px!important;column-gap:16px!important}html body nav > .nav-end.nav-end{flex-basis:1002px!important}html body nav #bh-ev.bh-ev{margin-left:7.6px!important}html body nav #bh-wx.bh-wx{margin-left:7.6px!important}}@media (min-width:1180px) and (max-width:1279px){html body nav:has(> .nav-end){padding-left:24px!important;padding-right:24px!important;column-gap:20px!important}html body nav > .nav-end.nav-end{flex-basis:1058px!important}html body nav #bh-ev.bh-ev{margin-left:9.6px!important}html body nav #bh-wx.bh-wx{margin-left:9.6px!important}}@media (min-width:1280px) and (max-width:1365px){html body nav:has(> .nav-end){padding-left:24px!important;padding-right:24px!important;column-gap:20px!important}html body nav > .nav-end.nav-end{flex-basis:1038px!important}html body nav #bh-ev.bh-ev{margin-left:4px!important}html body nav #bh-wx.bh-wx{margin-left:4px!important}}@media (min-width:1366px) and (max-width:1439px){html body nav:has(> .nav-end){padding-left:24px!important;padding-right:24px!important;column-gap:20px!important}html body nav > .nav-end.nav-end{flex-basis:1186px!important}html body nav #bh-ev.bh-ev{margin-left:2px!important}html body nav #bh-wx.bh-wx{margin-left:2px!important}}@media (min-width:1440px){html body nav:has(> .nav-end){padding-left:28px!important;padding-right:28px!important;column-gap:20px!important}html body nav > .nav-end.nav-end{flex-basis:1222px!important}html body nav #bh-ev.bh-ev{margin-left:4px!important}html body nav #bh-wx.bh-wx{margin-left:4px!important}}@media (min-width:768px) and (max-width:1023px){html body nav > .nav-end.nav-end{column-gap:24px!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:9px!important}}@media (min-width:390px) and (max-width:767px){html body nav > .nav-end.nav-end{column-gap:7px!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:11.5px!important}}@media (min-width:375px) and (max-width:389px){html body nav > .nav-end.nav-end{column-gap:5px!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:11px!important}}@media (min-width:360px) and (max-width:374px){html body nav > .nav-end.nav-end{column-gap:4.2px!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:9.5px!important}}@media (max-width:320px){html body nav > .nav-end.nav-end{column-gap:2.2px!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:5px!important}}@media (min-width:321px) and (max-width:359px){html body nav > .nav-end.nav-end{column-gap:clamp(1.6px, calc(1.6px + (100vw - 321px) * 0.1), 4.2px)!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:clamp(4px, calc(4px + (100vw - 321px) * 0.15), 9.5px)!important}}@media (max-width:1023px){html body nav .bh-tmenu-panel a{padding-top:calc(0.55rem * 1.25)!important;padding-bottom:calc(0.55rem * 1.25)!important}html body nav .bh-tmenu-panel{row-gap:calc(0.08rem * 1.25)!important}}</style></body>");
    changed = true;
  }
  // bh-v291-hero-logo: hero name + tagline in Raleway (name 400 uppercase 0.20em, tagline 500 crisp + subtle shadow); header logo name BRECKHAUS / AFRAME (Raleway 400, 0.20em) beside mark at 768-1023 and >=1520.
  if (!html.includes('id="bh-v291-hero-logo"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v291-hero-logo\">@font-face{font-family:\"Raleway\";font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/raleway-latin-v291.woff2) format(\"woff2\");unicode-range:U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD}html body .hero .hero-inner .hero-brand,html body .hero .hero-inner .hero-aframe,html body .hero .hero-inner .hero-aframe em{font-family:\"Raleway\",sans-serif!important;font-weight:400!important;font-style:normal!important;font-synthesis:none!important;text-transform:uppercase!important;letter-spacing:0.20em!important;white-space:nowrap!important;max-width:none!important;line-height:1.05!important;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:geometricPrecision}html body .hero .hero-inner .hero-brand,html body .hero .hero-inner .hero-aframe{font-size:4.85rem!important}html body .hero .hero-inner .hero-aframe em{font-size:inherit!important}html body .hero .hero-inner .hero-lede{font-family:\"Raleway\",sans-serif!important;font-weight:400!important;font-style:normal!important;font-synthesis:none!important;text-transform:uppercase!important;letter-spacing:0.14em!important;white-space:nowrap!important;max-width:none!important;font-size:1.15rem!important;line-height:1.35!important;margin-top:1.15rem!important;color:#F7F3EC!important;text-shadow:0 1px 2px rgba(0,0,0,.85),0 0 10px rgba(0,0,0,.6),0 0 22px rgba(0,0,0,.45)!important;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}html body .hero .hero-inner .hero-lede{position:relative!important;isolation:isolate!important}html body .hero .hero-inner .hero-lede::before{content:\"\"!important;position:absolute!important;left:-1.1em!important;right:-1.1em!important;top:-0.5em!important;bottom:-0.5em!important;z-index:-1!important;pointer-events:none!important;background:radial-gradient(ellipse closest-side,rgba(10,10,10,.5) 0%,rgba(10,10,10,.36) 55%,rgba(10,10,10,0) 100%)!important}@media (min-width:768px) and (max-width:1023px){html body .hero .hero-inner .hero-brand,html body .hero .hero-inner .hero-aframe{font-size:3.15rem!important}html body .hero .hero-inner .hero-lede{font-size:1rem!important}}@media (max-width:767px){html body .hero .hero-inner .hero-brand,html body .hero .hero-inner .hero-aframe{font-size:1.72rem!important}html body .hero .hero-inner .hero-lede{font-size:clamp(0.72rem,3.3vw,0.8rem)!important;letter-spacing:0.12em!important;margin-top:0.7rem!important}}@media (min-width:768px) and (max-width:1023px){html body nav:has(> .nav-end){padding-left:24px!important;padding-right:24px!important}html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve){min-width:126.6px!important;justify-content:center!important}}@media (min-width:390px) and (max-width:767px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve){min-width:calc(75.94px + clamp(0px, 100vw - 386px, 19px))!important;justify-content:center!important}}@media (min-width:375px) and (max-width:389px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve){min-width:calc(75.94px + clamp(0px, 100vw - 370.5px, 19px))!important;justify-content:center!important}}@media (min-width:360px) and (max-width:374px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve){min-width:calc(64.69px + clamp(0px, 100vw - 355.3px, 16.2px))!important;justify-content:center!important}}@media (min-width:321px) and (max-width:359px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve){min-width:calc(51.53px + clamp(0px, 0.55 * 100vw - 182.55px, 12.9px))!important;justify-content:center!important}}@media (max-width:320px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve){min-width:calc(51.53px + 4.7px)!important;justify-content:center!important}}html body nav .bh-logo-name{display:none!important}@media (min-width: 768px) and (max-width: 1023px), (min-width: 1536px){html body nav .nav-logo.has-mark{display:flex!important;flex-direction:row!important;align-items:center!important;flex:0 0 auto!important;min-width:0!important}html body nav .nav-logo .bh-logo-name{display:flex!important;flex-direction:column!important;justify-content:center!important;align-items:flex-start!important;gap:0.18rem!important;margin:0 0 0 2px!important;padding:0!important;line-height:1!important;pointer-events:none;white-space:nowrap!important}html body nav .bh-logo-name .ln-top,html body nav .bh-logo-name .ln-bottom{display:block!important;color:var(--cream,#F2EDE4)!important;-webkit-text-fill-color:var(--cream,#F2EDE4)!important;font-family:\"Raleway\",sans-serif!important;font-size:0.68rem!important;line-height:1!important;font-weight:400!important;font-style:normal!important;font-synthesis:none!important;letter-spacing:0.20em!important;text-transform:uppercase!important;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}}.bh-ev-panel-title:where(#bh-ev-panel, #bh-ev-panel *){font-size:calc((0.58rem) * 1.25)}.bh-ev-item-name:where(#bh-ev-panel, #bh-ev-panel *){font-size:calc((0.78rem) * 1.25)}.bh-ev-item-date:where(#bh-ev-panel, #bh-ev-panel *){font-size:calc((0.62rem) * 1.25)}.bh-ev-item-desc:where(#bh-ev-panel, #bh-ev-panel *){font-size:calc((0.66rem) * 1.25)}.bh-ev-panel-title:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *):where(#bh-ev-panel, #bh-ev-panel *){font-size:calc((calc(0.696rem)) * 1.25)}.bh-ev-item-name:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *):where(#bh-ev-panel, #bh-ev-panel *){font-size:calc((calc(0.936rem)) * 1.25)}.bh-ev-item-date:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *):where(#bh-ev-panel, #bh-ev-panel *){font-size:calc((calc(0.744rem)) * 1.25)}.bh-ev-item-desc:where(#bh-ev-panel, #bh-ev-panel *, #bh-wx-panel, #bh-wx-panel *, .bh-tmenu-panel, .bh-tmenu-panel *):where(#bh-ev-panel, #bh-ev-panel *){font-size:calc((calc(0.792rem)) * 1.25)}.bh-ev-empty:where(#bh-ev-panel *){font-size:calc((0.68rem) * 1.25)}</style></body>");
    if (html.includes("</span><span class=\"nav-text\">") && !html.includes('class="bh-logo-name"')) html = html.replace("</span><span class=\"nav-text\">", "</span><span class=\"bh-logo-name\" aria-hidden=\"true\"><span class=\"ln-top\">BRECKHAUS</span><span class=\"ln-bottom\">AFRAME</span></span><span class=\"nav-text\">");
    if (html.includes("</head>")) html = html.replace("</head>", "<link rel=\"preload\" href=\"/fonts/raleway-latin-v291.woff2\" as=\"font\" type=\"font/woff2\" crossorigin></head>");
    changed = true;
  }
  // bh-v292-brand25: hero BRECKHAUS x1.25 white; AFRAME+tagline putty rgb(196,194,186) (stronger tagline scrim); tagline sentence case 0.04em; logo name +30% tighter gap (tablet capped, desktop >=1550); tablet/mobile Reserve text +30% (narrow phones capped); fixes phone logo/Menu overlap when weather shows a temperature.
  if (!html.includes('id="bh-v292-brand25"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v292-brand25\">html body .hero .hero-inner p.hero-brand{font-size:calc(4.85rem * 1.25)!important}@media (min-width:768px) and (max-width:1023px){html body .hero .hero-inner p.hero-brand{font-size:calc(3.15rem * 1.25)!important}}@media (max-width:767px){html body .hero .hero-inner p.hero-brand{font-size:calc(1.72rem * 1.25)!important}}html body .hero .hero-inner p.hero-lede{text-transform:none!important;letter-spacing:0.04em!important}@media (max-width:767px){html body .hero .hero-inner p.hero-lede{letter-spacing:0.04em!important}}@media (min-width:768px) and (max-width:1023px){html body nav .bh-logo-name .ln-top,html body nav .bh-logo-name .ln-bottom{font-size:clamp(10.88px, calc(10.88px + (100vw - 761.2px) / 7.78), 14.144px)!important}html body nav .nav-logo .bh-logo-name{margin:0 0 0 -7px!important}}@media (min-width:1536px) and (max-width:1549px){html body nav .bh-logo-name{display:none!important}}@media (min-width:1536px){html body nav .bh-logo-name .ln-top,html body nav .bh-logo-name .ln-bottom{font-size:14.144px!important}html body nav .nav-logo .bh-logo-name{margin:0 0 0 -7px!important}}@media (min-width:768px) and (max-width:1023px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){font-size:calc(0.7rem * 1.05 * 1.3)!important}}@media (min-width:390px) and (max-width:767px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){min-width:calc(75.94px + clamp(-7.7px, 100vw - 393.7px, 19px))!important;font-size:clamp(8.333px, calc(((75.94px + clamp(-7.7px, 100vw - 393.7px, 19px)) - 14px) / 5.35), 10.833px)!important;padding-left:7px!important;padding-right:7px!important}}@media (min-width:375px) and (max-width:389px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){min-width:calc(75.94px + clamp(-7.7px, 100vw - 378.2px, 19px))!important;font-size:clamp(8.333px, calc(((75.94px + clamp(-7.7px, 100vw - 378.2px, 19px)) - 14px) / 5.35), 10.833px)!important;padding-left:7px!important;padding-right:7px!important}}@media (min-width:360px) and (max-width:374px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){min-width:calc(64.69px + clamp(-7.7px, 100vw - 363px, 16.2px))!important;font-size:clamp(8.333px, calc(((64.69px + clamp(-7.7px, 100vw - 363px, 16.2px)) - 10px) / 5.35), 10.833px)!important;padding-left:5px!important;padding-right:5px!important}}@media (min-width:321px) and (max-width:359px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){min-width:calc(51.53px + clamp(-7.7px, 0.55 * 100vw - 190.25px, 12.9px))!important;font-size:clamp(8.333px, calc(((51.53px + clamp(-7.7px, 0.55 * 100vw - 190.25px, 12.9px)) - 4px) / 5.35), 10.833px)!important;padding-left:2px!important;padding-right:2px!important;margin-left:clamp(1px, calc(1px + (100vw - 321px) * 0.3), 9.5px)!important}}@media (max-width:320px){html body nav .nav-end a#header-reserve.btn-gold:is(#header-reserve):is(#header-reserve):is(#header-reserve){min-width:49.4px!important;font-size:clamp(8.333px, calc((49.4px - 6px) / 5.35), 10.833px)!important;padding-left:3px!important;padding-right:3px!important}}html body .hero .hero-inner p.hero-brand{color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important}html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em{color:rgb(196,194,186)!important;-webkit-text-fill-color:rgb(196,194,186)!important}html body .hero .hero-inner p.hero-lede{color:rgb(196,194,186)!important;-webkit-text-fill-color:rgb(196,194,186)!important}html body .hero .hero-inner p.hero-lede::before{background:radial-gradient(ellipse closest-side,rgba(10,10,10,.62) 0%,rgba(10,10,10,.48) 55%,rgba(10,10,10,0) 100%)!important}html body .hero .hero-inner p.hero-lede{text-shadow:0 1px 2px rgba(0,0,0,.9),0 0 10px rgba(0,0,0,.65),0 0 22px rgba(0,0,0,.5)!important}</style></body>");
    changed = true;
  }
  // bh-v293-sharp: logo mark-to-name gap midway v291/v292 (margin -1.5px); hero text crisper (small 0 1px 2px shadow, optimizeLegibility, no transform on hero text; desktop hero-inner translateY -> rounded top), whole-px hero font sizes
  if (!html.includes('id="bh-v293-sharp"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v293-sharp\">@media (min-width:768px) and (max-width:1023px){html body nav .nav-logo .bh-logo-name{margin:0 0 0 -1.5px!important}}@media (min-width:1536px){html body nav .nav-logo .bh-logo-name{margin:0 0 0 -1.5px!important}}html body .hero .hero-inner p.hero-brand,html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em,html body .hero .hero-inner p.hero-lede{-webkit-font-smoothing:antialiased!important;-moz-osx-font-smoothing:grayscale!important;text-rendering:optimizeLegibility!important;transform:none!important;filter:none!important;opacity:1!important;will-change:auto!important;text-shadow:0 1px 2px rgba(0,0,0,.55)!important}@media (min-width:1024px){html body .hero .hero-inner{transform:none!important;top:max(105.9px - 25vh, 585.6px - 100vh)!important;bottom:calc(-1 * max(105.9px - 25vh, 585.6px - 100vh))!important;top:round(max(105.9px - 25vh, 585.6px - 100vh), 1px)!important;bottom:round(calc(-1 * max(105.9px - 25vh, 585.6px - 100vh)), 1px)!important}}html body .hero .hero-inner p.hero-lede::before{background:radial-gradient(ellipse closest-side,rgba(10,10,10,.80) 0%,rgba(10,10,10,.66) 55%,rgba(10,10,10,0) 100%)!important}html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em{font-size:78px!important}html body .hero .hero-inner p.hero-lede{font-size:18px!important}@media (min-width:768px) and (max-width:1023px){html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em{font-size:50px!important}html body .hero .hero-inner p.hero-lede{font-size:16px!important}}@media (max-width:767px){html body .hero .hero-inner p.hero-brand{font-size:34px!important}html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em{font-size:28px!important}html body .hero .hero-inner p.hero-lede{font-size:13px!important}}@media (max-width:374px){html body .hero .hero-inner p.hero-lede{font-size:12px!important}}</style></body>");
    changed = true;
  }
  // bh-v294-noscrim: remove dark scrim/oval behind hero tagline; keep 0 1px 2px shadow
  if (!html.includes('id="bh-v294-noscrim"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v294-noscrim\">html body .hero .hero-inner p.hero-lede::before,html body .hero .hero-inner p.hero-lede::after{content:none!important;display:none!important;background:none!important;box-shadow:none!important;filter:none!important}html body .hero .hero-inner p.hero-lede{background:none!important;background-color:transparent!important;box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}</style></body>");
    changed = true;
  }
  // bh-v295-bolder: hero BRECKHAUS/AFRAME wght 440, tagline 550 (Raleway variable); crisp tight shadow, no scrim
  if (!html.includes('id="bh-v295-bolder"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v295-bolder\">html body .hero .hero-inner p.hero-brand,html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em{font-weight:400!important}html body .hero .hero-inner p.hero-lede{font-weight:400!important}html body .hero .hero-inner p.hero-brand,html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em,html body .hero .hero-inner p.hero-lede{font-synthesis:none!important;text-shadow:0 1px 1px rgba(0,0,0,.6),0 0 1px rgba(0,0,0,.35)!important;-webkit-font-smoothing:antialiased!important;-moz-osx-font-smoothing:grayscale!important;text-rendering:optimizeLegibility!important;transform:none!important;filter:none!important}</style></body>");
    changed = true;
  }
  // bh-v296-putty-dark: AFRAME + tagline #9A9488 opaque (8A847A/7A7469 measured lower); light tight edge >=1600px, dark tight edge below
  if (!html.includes('id="bh-v296-putty-dark"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v296-putty-dark\">html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em,html body .hero .hero-inner p.hero-lede{color:#9A9488!important;-webkit-text-fill-color:#9A9488!important}@media (min-width:1600px){html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em,html body .hero .hero-inner p.hero-lede{text-shadow:0 1px 1px rgba(255,255,255,.45),0 0 1px rgba(255,255,255,.35)!important}}</style></body>");
    changed = true;
  }
  // bh-v297-putty-cream: AFRAME + tagline light creamy putty #E3DCCF opaque; v295 dark tight edge at all widths (drops v296 light edge)
  if (!html.includes('id="bh-v297-putty-cream"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v297-putty-cream\">html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em,html body .hero .hero-inner p.hero-lede{color:#E3DCCF!important;-webkit-text-fill-color:#E3DCCF!important;text-shadow:0 1px 1px rgba(0,0,0,.6),0 0 1px rgba(0,0,0,.35)!important}</style></body>");
    changed = true;
  }
  // bh-v298-logo-bold: header logo name wght 460 (was 400); gray-cream #DCD8D0 for logo AFRAME, hero AFRAME and tagline; hero BRECKHAUS size = AFRAME (78/50/28px)
  if (!html.includes('id="bh-v298-logo-bold"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v298-logo-bold\">html body nav .bh-logo-name .ln-top,html body nav .bh-logo-name .ln-bottom{font-weight:400!important;font-synthesis:none!important}html body nav .bh-logo-name .ln-bottom,html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em,html body .hero .hero-inner p.hero-lede{color:#DCD8D0!important;-webkit-text-fill-color:#DCD8D0!important}html body .hero .hero-inner p.hero-brand{font-size:78px!important}@media (min-width:768px) and (max-width:1023px){html body .hero .hero-inner p.hero-brand{font-size:50px!important}}@media (max-width:767px){html body .hero .hero-inner p.hero-brand{font-size:28px!important}}</style></body>");
    changed = true;
  }

  // bh-v299-desktop-nav: desktop (>=1024) nav/events/temp type -5%; looser tab gaps + temp-to-Reserve;
  // Reserve type +5%; Local Events dropdown type -5%; weather dropdown type matched to temp button after -5%.
  // Mobile/tablet CSS left unchanged.
  if (!html.includes('id="bh-v299-desktop-nav"') && html.includes("</body>")) {
    html = html.replace("</body>", "<style id=\"bh-v299-desktop-nav\">@media (min-width: 1024px){html body nav .nav-end .nav-links a{font-size:12.844px!important}html body nav .nav-end .bh-ev-trigger .bh-ev-label{font-size:10.336px!important}html body nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:10.944px!important}html body nav .nav-end a#header-reserve.btn-gold{font-size:calc(0.68rem * 1.05 * 1.05)!important}#bh-ev-panel .bh-ev-panel-title{font-size:13.224px!important}#bh-ev-panel .bh-ev-item-name{font-size:17.784px!important}#bh-ev-panel .bh-ev-item-date{font-size:14.136px!important}#bh-ev-panel .bh-ev-item-desc{font-size:15.048px!important}#bh-wx-panel .bh-wx-panel-title,#bh-wx-panel .bh-wx-dlabel,#bh-wx-panel .bh-wx-hi,#bh-wx-panel .bh-wx-lo{font-size:10.944px!important}}@media (min-width: 1180px){html body nav .nav-end .bh-ev-trigger .bh-ev-label{font-size:13.4368px!important}html body nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:14.2272px!important}#bh-wx-panel .bh-wx-panel-title,#bh-wx-panel .bh-wx-dlabel,#bh-wx-panel .bh-wx-hi,#bh-wx-panel .bh-wx-lo{font-size:14.2272px!important}}@media (min-width: 1366px){html body nav .nav-end .nav-links a{font-size:16.6972px!important}}@media (min-width: 1440px){html body nav .nav-end a#header-reserve.btn-gold{font-size:calc(0.785rem * 1.05 * 1.05)!important}}@media (min-width: 1024px) and (max-width: 1179px){html body nav:has(> .nav-end){column-gap:10px!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:8px!important}}@media (min-width: 1180px) and (max-width: 1279px){html body nav .nav-end a#header-reserve.btn-gold{margin-left:14px!important}}@media (min-width: 1280px) and (max-width: 1365px){html body nav > .nav-end.nav-end{flex-basis:1070px!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:16px!important}}@media (min-width: 1366px) and (max-width: 1439px){html body nav > .nav-end.nav-end{flex-basis:1220px!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:12px!important}}@media (min-width: 1440px){html body nav > .nav-end.nav-end{flex-basis:1290px!important}html body nav .nav-end a#header-reserve.btn-gold{margin-left:12px!important}}</style></body>");
    changed = true;
  }

  // v303: same mid-page box removal as v302, plus live availability in the
  // Reserve prompt and real quote-error text on /book. Live hosts only.
  if (isLiveHost(request) && !html.includes("bh-v303-direct-book")) {
    if (html.includes('<div class="bp67" id="bp67"')) {
      html = html.replace(/<div class="bp67" id="bp67"[\s\S]*?<div id="availability"/, '<div id="availability"');
      changed = true;
    }
    html = html.replace(/<div id="bp69-pop"[\s\S]*?<\/div>\s*/g, "");
    if (html.includes("</head>")) {
      var v303head = V303_RESERVE_INJECT.includes("<style") ? V303_RESERVE_INJECT.split("<dialog")[0] : "";
      html = html.replace("</head>", v303head + "</head>");
    }
    var v303body = V303_RESERVE_INJECT.slice(V303_RESERVE_INJECT.indexOf("<dialog"));
    if (html.includes('id="item82-hosp-shell-js"')) {
      html = html.replace(/<script id="item82-hosp-shell-js">[\s\S]*?<\/script>/, () => v303body);
    } else if (html.includes('id="bh-v302-direct-book"')) {
      html = html.replace(/<script id="bh-v302-direct-book">[\s\S]*?<\/script>/, () => v303body);
    } else if (html.includes('id="bh-v301-direct-book"')) {
      html = html.replace(/<script id="bh-v301-direct-book">[\s\S]*?<\/script>/, () => v303body);
    } else if (html.includes("</body>")) {
      html = html.replace("</body>", v303body + "</body>");
    }
    changed = true;
  }

  // bh-v306-phone-type: phone Reserve sheet gap and type scale. Verbatim; do not restyle.
  if (isLiveHost(request) && !html.includes('id="bh-v306-phone-type"') && html.includes("</body>")) {
    html = html.replace("</body>", V306_PHONE_TYPE + "</body>");
    changed = true;
  }

  // bh-tracking-v1: serve GA4 from js/tracking.js. Meta Pixel ID stays the placeholder.
  if (isLiveHost(request) && !html.includes("bh-tracking-v1") && !html.includes("G-L4XM6LG9WK")) {
    var trackingTag = "<script id=\"bh-tracking-v1\">\n" + TRACKING_JS + "\n</script>";
    if (html.includes("</body>")) {
      html = html.replace("</body>", trackingTag + "</body>");
      changed = true;
    } else if (html.includes("</head>")) {
      html = html.replace("</head>", trackingTag + "</head>");
      changed = true;
    }
  }

  {
    const homePath = new URL(request.url).pathname;
    if (homePath === "/" || homePath === "/index.html") {
      const withCards = ensureAddedGuestReviews(html);
      if (withCards !== html) {
        html = withCards;
        changed = true;
      }
      const reviewed = ensureGuestReviewSchema(html);
      if (reviewed !== html) {
        html = reviewed;
        changed = true;
      }
    }
  }
  if (isLiveHomepage(request)) {
    const listed = applyLiveListingMeta(html);
    if (listed !== html) {
      html = listed;
      changed = true;
    }
  }

  {
    const withFestivals = applyWinterFestivals(html);
    if (withFestivals !== html) {
      html = withFestivals;
      changed = true;
    }
    const retitled = html.replace(/What[\u2019']s your cancellation policy\?/g, "Cancellation Policy");
    if (retitled !== html) {
      html = retitled;
      changed = true;
    }
    const balanced = balanceFaq(html);
    if (balanced !== html) {
      html = balanced;
      changed = true;
    }
    const uniqueReviews = dedupeReviewTrack(html);
    if (uniqueReviews !== html) {
      html = uniqueReviews;
      changed = true;
    }
  }

  if (!html.includes('id="bh-ev-tablet-drop"') && html.includes("</body>")) {
    html = html.replace("</body>", '<style id="bh-ev-tablet-drop">@media (min-width:768px) and (max-width:1023px){#bh-ev-panel{max-height:calc(100dvh - 8rem)!important}}</style></body>');
    changed = true;
  }
  if (!html.includes('id="bh-skip-offscreen"') && html.includes("</body>")) {
    html = html.replace("</body>", '<style id="bh-skip-offscreen">a.skip{top:0!important;transform:translateY(-100%)!important}a.skip:focus,a.skip:focus-visible{top:.75rem!important;transform:none!important}</style></body>');
    changed = true;
  }
  if (!html.includes('id="bh-type-110"') && html.includes("</body>")) {
    html = html.replace("</body>", '<style id="bh-type-110">html{font-size:110%}html body,html body *{-webkit-font-smoothing:subpixel-antialiased!important;-moz-osx-font-smoothing:auto!important;text-rendering:optimizeSpeed!important;font-kerning:none!important;font-synthesis:none!important}html body :is(p,li,a,label,small){font-weight:400!important}html body :is(h1,h2,h3,h4,h5,h6,button,strong,b,.bh302-date,.bh302-dow,.bh302-price,.bh302-confirm,.bh302-clear,.bh302-min,.bh302-minpop){font-weight:400!important}</style></body>');
    changed = true;
  }
  if (!html.includes('id="bh-ev-plus-inch"') && html.includes("</body>")) {
    html = html.replace("</body>", '<style id="bh-ev-plus-inch">#bh-ev-panel{max-height:calc(min(70vh,28rem) + 96px)!important;padding-bottom:calc(.55rem + 96px)!important}@media (max-width:767px){#bh-ev-panel{max-height:calc(100vh - var(--nav-h, 76px) - 8px + 96px)!important}}@media (min-width:768px) and (max-width:1023px){#bh-ev-panel{max-height:calc(100dvh - 8rem + 96px)!important}}</style></body>');
    changed = true;
  }
  if (!html.includes('id="bh-weight-400"') && html.includes("</body>")) {
    html = html.replace("</body>", '<style id="bh-weight-400">html body,html body *{font-weight:400!important}html body .nav-logo .nav-eyebrow,html body .hero h1,html body .hero h1 em,html body .hero-fact-lbl,html body .bh-tmenu>summary{font-weight:400!important}html body .hero .hero-inner p.hero-brand,html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em,html body .hero .hero-inner p.hero-lede{font-weight:500!important;font-variation-settings:"wght" 500!important;font-synthesis:none!important;-webkit-font-smoothing:antialiased!important;-moz-osx-font-smoothing:grayscale!important;text-rendering:geometricPrecision!important;font-kerning:none!important;transform:none!important;filter:none!important;text-shadow:0 0 1px rgba(0,0,0,.92),0 1px 1px rgba(0,0,0,.6)!important}html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em,html body .hero .hero-inner p.hero-lede{color:#DCD8D0!important;-webkit-text-fill-color:#DCD8D0!important}html body nav .bh-logo-name .ln-top,html body nav .bh-logo-name .ln-bottom,html body nav #header-reserve,html body nav #header-reserve.btn-gold{font-weight:500!important;font-synthesis:none!important;font-variation-settings:"wght" 500!important}#bh-v302-dlg .bh302-price{font-weight:586!important;font-synthesis:none!important;font-variation-settings:"wght" 586!important;color:#000!important;-webkit-text-fill-color:#000!important}#bh-v302-dlg .bh302-policy-more{color:#DCD8D0!important;-webkit-text-fill-color:#DCD8D0!important}</style></body>');
    changed = true;
  }
  if (!html.includes('id="bh-header-peers"') && html.includes("</body>")) {
    html = html.replace("</body>", '<style id="bh-header-peers">@media (min-width:1024px){html body nav .nav-end .bh-ev-trigger,html body nav .nav-end .bh-wx-trigger{width:max-content!important;max-width:none!important;height:auto!important;overflow:visible!important;flex:0 0 auto!important;white-space:nowrap!important}html body nav .nav-end .bh-ev-trigger .bh-ev-label-full{display:inline!important}html body nav .nav-end .bh-ev-trigger .bh-ev-label-short{display:none!important}html body nav .nav-end .bh-ev-trigger .bh-ev-label{font-weight:400!important;font-size:12.844px!important}html body nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:12.844px!important}}@media (min-width:1366px){html body nav .nav-end .bh-ev-trigger .bh-ev-label,html body nav .nav-end .bh-wx-trigger .bh-wx-hi{font-size:16.6972px!important}}@media (max-width:767px){html body nav .nav-end,html body nav > .nav-end.nav-end{gap:2px!important;column-gap:2px!important;row-gap:2px!important;margin-left:4px!important;justify-content:flex-end!important}html body nav .nav-end #header-reserve{margin-left:2px!important}html body nav .nav-logo{position:relative!important;z-index:5!important;flex:0 0 auto!important}}html body nav a#header-reserve.btn-gold,html body nav #header-reserve.btn-gold,html body nav #header-reserve,html body nav .bh-logo-name .ln-top,html body nav .bh-logo-name .ln-bottom{font-weight:500!important;font-synthesis:none!important;font-variation-settings:"wght" 500!important}html body .hero .hero-inner p.hero-brand,html body .hero .hero-inner p.hero-aframe,html body .hero .hero-inner p.hero-aframe em,html body .hero .hero-inner p.hero-lede{font-weight:500!important;font-variation-settings:\"wght\" 500!important;font-synthesis:none!important;-webkit-font-smoothing:antialiased!important;-moz-osx-font-smoothing:grayscale!important;text-rendering:geometricPrecision!important;font-kerning:none!important;transform:none!important;filter:none!important;text-shadow:0 0 1px rgba(0,0,0,.92),0 1px 1px rgba(0,0,0,.6)!important}html body nav .nav-links a,html body nav .bh-ev-trigger .bh-ev-label,html body nav .bh-tmenu>summary,html body nav .nav-more>summary,html body nav .bh-wx-trigger .bh-wx-date{font-weight:400!important;font-synthesis:none!important;font-variation-settings:normal!important}html body nav .nav-end .bh-wx-trigger .bh-wx-hi,html body #bh-wx .bh-wx-day .bh-wx-hi,html body #bh-wx .bh-wx-day .bh-wx-lo{font-weight:500!important;font-synthesis:none!important;font-variation-settings:"wght" 500!important}html body nav .nav-end a#header-reserve.btn-gold{font-weight:500!important;font-synthesis:none!important;font-variation-settings:"wght" 500!important}</style></body>');
    changed = true;
  }
  // bh-v308-reserve-legible: last dialog stylesheet so its 14px floor wins.
  if (isLiveHost(request) && !html.includes('id="bh-v308-reserve-legible"') && html.includes("</body>")) {
    html = html.replace("</body>", () => V308_RESERVE_LEGIBLE + "</body>");
    changed = true;
  }
  // bh-v307-inquiry-email: guest inquiry address shown on the page
  if (html.includes("breckhausaframe@gmail.com")) {
    html = html.replaceAll("breckhausaframe@gmail.com", "breckhaus29@gmail.com");
    changed = true;
  }

  if (changed) {
    h.set("Cache-Control", "no-store, max-age=0");
    h.set("CDN-Cache-Control", "no-store");
    h.delete("content-length");
    h.delete("etag");
    h.delete("ETag");
  }
  return new Response(html, { status: res.status, headers: h });
}

const HOSPITABLE_PROPERTY_UUID = "01932fb5-2252-45bd-af66-6bf5baa6fb1c";
const HOSPITABLE_LISTING_ID = "1419246";
const HOSPITABLE_SITE_ID = "74e2ebe3";
const AVAILABILITY_MAX_DAYS = 90;
// Hospitable's quote takes about 2s; past these limits the guest gets the
// fallback instead of a hung dialog or a hung /book redirect.
const HOSPITABLE_CALENDAR_TIMEOUT_MS = 6000;
const HOSPITABLE_QUOTE_TIMEOUT_MS = 8000;

async function fetchWithTimeout(url, init, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () { ctrl.abort(); }, ms);
  try {
    return await fetch(url, Object.assign({}, init, { signal: ctrl.signal }));
  } finally {
    clearTimeout(timer);
  }
}

function hospitableQuoteRequest(checkin, checkout, adults, children) {
  return fetchWithTimeout("https://api.hospitable.com/bookings/api/properties/" + HOSPITABLE_LISTING_ID + "/quote", {
    method: "POST",
    headers: { "content-type": "application/json", "accept": "application/json" },
    body: JSON.stringify({
      checkin: checkin,
      checkout: checkout,
      num_guests: { adults: adults, children: children, infants: 0 },
      pets: 0
    })
  }, HOSPITABLE_QUOTE_TIMEOUT_MS);
}

function formatUsdFromCents(cents) {
  var n = Math.round(Number(cents));
  if (!isFinite(n)) return null;
  var sign = n < 0 ? "-" : "";
  var abs = Math.abs(n);
  var dollars = Math.floor(abs / 100);
  var rem = abs % 100;
  var grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return sign + "$" + grouped + "." + (rem < 10 ? "0" : "") + rem;
}

function decimalToCents(text) {
  var m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(text == null ? "" : text).trim());
  if (!m) return null;
  var frac = (m[2] || "") + "00";
  return Number(m[1]) * 100 + Number(frac.slice(0, 2));
}

// Hospitable money node: { amount: "45000", formatted_string: "$450.00" },
// sometimes wrapped as { value: {...}, title }. The formatted text must agree
// with the integer cents or the node is rejected.
function moneyNode(node) {
  if (!node || typeof node !== "object") return null;
  if (node.formatted_string != null && node.amount != null) {
    if (!/^-?\d+$/.test(String(node.amount))) return null;
    var cents = Number(node.amount);
    var text = String(node.formatted_string).trim();
    if (text !== formatUsdFromCents(cents)) return null;
    return { cents: cents, text: text };
  }
  if (node.value && typeof node.value === "object") return moneyNode(node.value);
  return null;
}

function listOf(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    return Object.keys(value).map(function (k) {
      var item = value[k];
      if (item && typeof item === "object" && !item.title) return Object.assign({ title: k }, item);
      return item;
    });
  }
  return [];
}

// Booking calendar day from Hospitable's own guest calendar (the one its
// checkout uses). Prices there are guest prices in dollars.
function bookingCalendarDays(raw, dates) {
  var src = raw && typeof raw === "object" ? raw : {};
  return dates.map(function (date) {
    var d = src[date + "T00:00"];
    if (!d || typeof d !== "object") {
      return { date: date, available: false, reason: "missing", min_stay: null, max_stay: null, closed_for_checkin: true, closed_for_checkout: true, price: null };
    }
    var available = d.available === true;
    var cents = typeof d.price === "number" && isFinite(d.price) && d.price >= 0 ? Math.round(d.price * 100) : null;
    var minStay = typeof d.min_stay === "number" && isFinite(d.min_stay) ? d.min_stay : null;
    var maxStay = typeof d.max_stay === "number" && isFinite(d.max_stay) ? d.max_stay : null;
    return {
      date: date,
      available: available,
      reason: available ? "AVAILABLE" : "UNAVAILABLE",
      min_stay: minStay,
      max_stay: maxStay,
      closed_for_checkin: d.checkin !== true,
      closed_for_checkout: d.checkout !== true,
      price: available && cents != null ? { amount: cents, formatted: formatUsdFromCents(cents) } : null
    };
  });
}

// Rows in Hospitable checkout order: nights, fees, discounts, service fee,
// estimated taxes, then the total. The deposit is shown under the total and
// is not part of it, as on Hospitable's checkout.
function quoteView(json, expect) {
  var data = json && json.data;
  if (!data || typeof data.quote_id !== "string" || !data.quote_id) return null;
  if (expect) {
    var guests = data.num_guests || {};
    if (data.checkin !== expect.checkin || data.checkout !== expect.checkout) return null;
    if (Number(guests.adults) !== expect.adults || Number(guests.children) !== expect.children) return null;
  }

  var rows = [];
  var sum = 0;

  var sub = data.sub_total;
  var subMoney = moneyNode(sub);
  if (!subMoney || !sub || typeof sub.title !== "string" || !sub.title.trim()) return null;
  rows.push({ label: sub.title.trim(), amount: subMoney.text, cents: subMoney.cents });
  sum += subMoney.cents;

  var nightly = [];
  var breakdown = data.nightly_breakdown && typeof data.nightly_breakdown === "object" ? data.nightly_breakdown : {};
  var nightDates = Object.keys(breakdown).sort();
  var nightSum = 0;
  for (var i = 0; i < nightDates.length; i++) {
    var nc = decimalToCents(breakdown[nightDates[i]]);
    if (nc == null) return null;
    nightSum += nc;
    nightly.push({ date: nightDates[i], amount: formatUsdFromCents(nc), cents: nc });
  }
  if (!nightly.length || nightSum !== subMoney.cents) return null;
  if (data.nights != null && Number(data.nights) !== nightly.length) return null;

  var fees = listOf(data.fees);
  for (var f = 0; f < fees.length; f++) {
    var fee = fees[f];
    var feeMoney = moneyNode(fee);
    if (!feeMoney || !fee.title) return null;
    if (feeMoney.cents === 0) continue;
    rows.push({ label: String(fee.title), amount: feeMoney.text, cents: feeMoney.cents });
    sum += feeMoney.cents;
  }

  var discounts = listOf(data.discounts);
  for (var d = 0; d < discounts.length; d++) {
    var discount = discounts[d];
    var discountMoney = moneyNode(discount);
    if (!discountMoney || !discount.title) return null;
    if (discountMoney.cents === 0) continue;
    var off = -Math.abs(discountMoney.cents);
    rows.push({ label: String(discount.title), amount: formatUsdFromCents(off), cents: off });
    sum += off;
  }

  if (data.service_fee) {
    var service = moneyNode(data.service_fee);
    if (!service) return null;
    if (service.cents !== 0) {
      rows.push({ label: "Service fee", amount: service.text, cents: service.cents });
      sum += service.cents;
    }
  }

  var taxes = listOf(data.taxes);
  var taxCents = 0;
  for (var t = 0; t < taxes.length; t++) {
    var tax = moneyNode(taxes[t]);
    if (!tax) return null;
    taxCents += tax.cents;
  }
  if (taxes.length) {
    rows.push({ label: "Estimated taxes", amount: formatUsdFromCents(taxCents), cents: taxCents });
    sum += taxCents;
  }

  var products = listOf(data.products);
  for (var p = 0; p < products.length; p++) {
    var product = products[p];
    var productMoney = moneyNode(product && (product.value || product.price || product));
    var productLabel = product && (product.title || product.name);
    if (!productMoney || !productLabel) return null;
    if (productMoney.cents === 0) continue;
    rows.push({ label: String(productLabel), amount: productMoney.text, cents: productMoney.cents });
    sum += productMoney.cents;
  }

  var total = moneyNode(data.total);
  if (!total || sum !== total.cents) return null;

  var deposit = null;
  var dep = data.security_deposit && data.security_deposit.amount;
  if (dep && dep.amount_in_cents != null) {
    var depCents = Number(dep.amount_in_cents);
    if (!isFinite(depCents) || String(dep.formatted_amount || "").trim() !== formatUsdFromCents(depCents)) return null;
    if (depCents > 0) deposit = { label: "+ Refundable security deposit", amount: formatUsdFromCents(depCents), cents: depCents };
  }

  return {
    quote_id: data.quote_id,
    checkin: data.checkin,
    checkout: data.checkout,
    nights: nightly.length,
    adults: Number((data.num_guests || {}).adults),
    children: Number((data.num_guests || {}).children),
    nightly: nightly,
    rows: rows,
    total: { label: "Total", amount: total.text, cents: total.cents },
    deposit: deposit
  };
}

// Client-side gate before anything is painted: the rows must add up to the
// total, to the cent, or nothing is shown.
function quoteAddsUp(view) {
  if (!view || !Array.isArray(view.rows) || !view.rows.length || !view.total) return false;
  var sum = 0;
  for (var i = 0; i < view.rows.length; i++) {
    var row = view.rows[i];
    if (!row || typeof row.cents !== "number" || row.amount !== formatUsdFromCents(row.cents)) return false;
    sum += row.cents;
  }
  if (view.total.amount !== formatUsdFromCents(view.total.cents)) return false;
  return sum === view.total.cents;
}

function availabilityJson(status, obj, request, extraHeaders) {
  const h = new Headers({ "content-type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  if (extraHeaders) Object.keys(extraHeaders).forEach(function (k) { h.set(k, extraHeaders[k]); });
  applyRobotsTag(h, request);
  return new Response(JSON.stringify(obj), { status: status, headers: h });
}

function parseYmdUtc(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  if (!m) return null;
  const y = +m[1], mo = +m[2] - 1, d = +m[3];
  const dt = new Date(Date.UTC(y, mo, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo || dt.getUTCDate() !== d) return null;
  return dt;
}

function availabilityRangeInvalid(start, end) {
  const a = parseYmdUtc(start), b = parseYmdUtc(end);
  if (!a || !b) return "start and end must be YYYY-MM-DD";
  if (b < a) return "end must be on or after start";
  const days = Math.round((b - a) / 86400000) + 1;
  if (days > AVAILABILITY_MAX_DAYS) return "range cannot exceed " + AVAILABILITY_MAX_DAYS + " days";
  return null;
}

function mapCalendarDays(raw) {
  const days = (raw && raw.data && raw.data.days) || [];
  return days.map(function (d) {
    const status = d && d.status || {};
    return {
      date: d.date,
      available: !!status.available,
      reason: status.reason || null,
      source_type: status.source_type || null,
      min_stay: d.min_stay == null ? null : d.min_stay,
      max_stay: typeof d.max_stay === "number" && isFinite(d.max_stay) ? d.max_stay : null,
      closed_for_checkin: !!d.closed_for_checkin,
      closed_for_checkout: !!d.closed_for_checkout,
      price: null
    };
  });
}

function availabilityDates(start, end) {
  const out = [];
  const a = parseYmdUtc(start), b = parseYmdUtc(end);
  for (let t = a.getTime(); t <= b.getTime(); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

// Calendar days come from Hospitable's guest booking calendar, the same feed
// its checkout prices from. Nothing is cached here. If that feed is down, the
// management calendar still answers availability, with no prices at all.
async function handleAvailability(request, env) {
  if (request.method === "OPTIONS") {
    const h = new Headers({ "Allow": "GET, OPTIONS", "Cache-Control": "no-store" });
    applyRobotsTag(h, request);
    return new Response(null, { status: 204, headers: h });
  }
  if (request.method !== "GET") {
    return availabilityJson(405, { ok: false, error: "method_not_allowed" }, request, { "Allow": "GET, OPTIONS" });
  }

  const url = new URL(request.url);
  const start = url.searchParams.get("start") || "";
  const end = url.searchParams.get("end") || "";
  const bad = availabilityRangeInvalid(start, end);
  if (bad) return availabilityJson(400, { ok: false, error: bad }, request);

  try {
    const res = await fetchWithTimeout(
      "https://api.hospitable.com/bookings/api/widget/properties/" + HOSPITABLE_PROPERTY_UUID + "/calendar?start_date=" + encodeURIComponent(start) + "&end_date=" + encodeURIComponent(end),
      { method: "GET", headers: { "accept": "application/json" } },
      HOSPITABLE_CALENDAR_TIMEOUT_MS
    );
    if (res.ok) {
      const raw = await res.json();
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        return availabilityJson(200, { ok: true, start: start, end: end, prices: true, days: bookingCalendarDays(raw, availabilityDates(start, end)) }, request);
      }
    }
  } catch (err) {
    console.log("booking calendar failed: " + (err && err.message));
  }

  const token = env && env.HOSPITABLE_RO_PAT;
  if (!token) return availabilityJson(503, { ok: false, error: "availability_unavailable" }, request);
  let upstream, text;
  try {
    upstream = await fetchWithTimeout(
      "https://public.api.hospitable.com/v2/properties/" + HOSPITABLE_PROPERTY_UUID + "/calendar?start_date=" + encodeURIComponent(start) + "&end_date=" + encodeURIComponent(end),
      { method: "GET", headers: { "authorization": "Bearer " + token, "accept": "application/json" } },
      HOSPITABLE_CALENDAR_TIMEOUT_MS
    );
    text = await upstream.text();
  } catch (err) {
    return availabilityJson(503, { ok: false, error: "availability_unavailable" }, request);
  }
  if (!upstream.ok) return availabilityJson(503, { ok: false, error: "availability_unavailable" }, request);
  let json = null;
  try { json = JSON.parse(text); } catch (e) {
    return availabilityJson(503, { ok: false, error: "availability_unavailable" }, request);
  }
  return availabilityJson(200, { ok: true, start: start, end: end, prices: false, days: mapCalendarDays(json) }, request);
}

// QUOTE_RATE_LIMITER namespace_id "81001": QUOTE_LIMIT requests per QUOTE_PERIOD_SECONDS
// seconds per cf-connecting-ip. Workers enforces this per location, and the count is approximate.
const QUOTE_LIMIT = 15;
const QUOTE_PERIOD_SECONDS = 60;

async function quoteLimitResponse(request, env) {
  const limiter = env && env.QUOTE_RATE_LIMITER;
  if (!limiter || typeof limiter.limit !== "function") return null;
  const ip = request.headers.get("cf-connecting-ip") || "";
  if (!ip) return null;
  let decision;
  try {
    decision = await limiter.limit({ key: ip });
  } catch (err) {
    console.log("quote rate limit failed: " + (err && err.message));
    return null;
  }
  if (decision && decision.success) return null;
  const h = new Headers({
    "content-type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Retry-After": String(QUOTE_PERIOD_SECONDS),
    "X-RateLimit-Limit": String(QUOTE_LIMIT)
  });
  applyRobotsTag(h, request);
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="robots" content="noindex,nofollow"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Please wait</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#12100e;color:#f2ede4;font:400 16px/1.5 Jost,system-ui,sans-serif;padding:24px}main{max-width:28rem}h1{font:500 13px/1.3 Jost,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;margin:0 0 12px}p{margin:0 0 18px;opacity:.9}a{color:#c6a36a}</style></head><body><main><h1>Please wait</h1><p>Too many date checks from this network. Please wait a minute and try again.</p><p><a href="/">Back to Breckhaus</a></p></main></body></html>`;
  return new Response(html, { status: 429, headers: h });
}

// Live Hospitable quote for the Reserve dialog. Never stored. Refused unless
// every row adds up to Hospitable's total to the cent (quoteView).
async function handleQuote(request, env) {
  if (request.method === "OPTIONS") {
    const h = new Headers({ "Allow": "GET, OPTIONS", "Cache-Control": "no-store" });
    applyRobotsTag(h, request);
    return new Response(null, { status: 204, headers: h });
  }
  if (request.method !== "GET") {
    return availabilityJson(405, { ok: false, error: "method_not_allowed" }, request, { "Allow": "GET, OPTIONS" });
  }
  const limiter = env && env.QUOTE_RATE_LIMITER;
  const ip = request.headers.get("cf-connecting-ip") || "";
  if (limiter && typeof limiter.limit === "function" && ip) {
    try {
      const decision = await limiter.limit({ key: "api-quote:" + ip });
      if (decision && !decision.success) {
        return availabilityJson(429, { ok: false, error: "rate_limited" }, request, { "Retry-After": String(QUOTE_PERIOD_SECONDS) });
      }
    } catch (err) {
      console.log("quote rate limit failed: " + (err && err.message));
    }
  }

  const url = new URL(request.url);
  const checkin = url.searchParams.get("checkin") || "";
  const checkout = url.searchParams.get("checkout") || "";
  const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
  function readGuest(name, fallback) {
    const raw = url.searchParams.get(name);
    if (raw == null || raw === "" || !/^\d+$/.test(raw)) return fallback;
    return Number(raw);
  }
  const adults = readGuest("adults", 2);
  const children = readGuest("children", 0);
  if (!ymdRe.test(checkin) || !ymdRe.test(checkout) || checkout <= checkin) {
    return availabilityJson(400, { ok: false, error: "invalid_dates" }, request);
  }
  if (adults < 1 || (adults + children) > 8) {
    return availabilityJson(400, { ok: false, error: "invalid_guests" }, request);
  }

  let res, text;
  try {
    res = await hospitableQuoteRequest(checkin, checkout, adults, children);
    text = await res.text();
  } catch (err) {
    const timedOut = err && err.name === "AbortError";
    return availabilityJson(timedOut ? 504 : 503, { ok: false, error: timedOut ? "quote_timeout" : "quote_unavailable" }, request);
  }
  let body = null;
  try { body = JSON.parse(text); } catch (e) {}
  if (!res.ok || !body) {
    const unavailable = res.status === 400 || res.status === 409 || res.status === 422;
    const message = body && typeof body.error === "string" ? body.error.slice(0, 300) : "";
    return availabilityJson(unavailable ? 409 : 503, { ok: false, error: unavailable ? "dates_unavailable" : "quote_unavailable", message: message }, request);
  }
  const view = quoteView(body, { checkin: checkin, checkout: checkout, adults: adults, children: children });
  if (!view) {
    console.log("quote refused: rows do not match Hospitable's total for " + checkin + ".." + checkout);
    return availabilityJson(502, { ok: false, error: "quote_mismatch" }, request);
  }
  return availabilityJson(200, { ok: true, quote: view }, request);
}

async function handleBookLive(request, env) {
  const limited = await quoteLimitResponse(request, env);
  if (limited) return limited;
  const url = new URL(request.url);
  const SITE = "74e2ebe3";
  const PROP = "1419246";
  const checkin = url.searchParams.get("checkin") || "";
  const checkout = url.searchParams.get("checkout") || "";
  const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
  function readGuest(name, fallback) {
    const raw = url.searchParams.get(name);
    if (raw == null || raw === "" || !isFinite(Number(raw))) return fallback;
    return Math.max(0, Math.floor(Number(raw)));
  }
  const adults = readGuest("adults", 2) || 2;
  const children = readGuest("children", 0);

  function copyUtms(dest) {
    url.searchParams.forEach(function (v, k) {
      if (/^utm_/.test(k)) dest.searchParams.set(k, v);
    });
    return dest;
  }
  function widgetUrl() {
    const u = new URL("https://booking.hospitable.com/widget/" + SITE + "/" + PROP);
    u.searchParams.set("theme", "boutique");
    if (ymdRe.test(checkin) && ymdRe.test(checkout)) {
      u.searchParams.set("checkin", checkin);
      u.searchParams.set("checkout", checkout);
      u.searchParams.set("adults", String(adults));
      u.searchParams.set("children", String(children));
    }
    return copyUtms(u).href;
  }
  function redirectTo(href) {
    const h = new Headers({ Location: href, "Cache-Control": "no-store" });
    applyRobotsTag(h, request);
    return new Response(null, { status: 302, headers: h });
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }
  function htmlPage(title, bodyInner) {
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="robots" content="noindex,nofollow"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#12100e;color:#f2ede4;font:400 16px/1.5 Jost,system-ui,sans-serif;padding:24px}main{max-width:28rem}h1{font:400 13px/1.3 Jost,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;margin:0 0 12px}p{margin:0 0 18px;opacity:.9}a{color:#c6a36a}</style></head><body><main>${bodyInner}</main></body></html>`;
    const h = new Headers({ "content-type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    applyRobotsTag(h, request);
    return new Response(html, { status: 200, headers: h });
  }
  function quoteReason(status, text, json) {
    if (json) {
      if (typeof json.error === "string" && json.error.trim()) return json.error.trim();
      if (typeof json.message === "string" && json.message.trim()) return json.message.trim();
      if (typeof json.reason_phrase === "string" && json.reason_phrase.trim()) return json.reason_phrase.trim();
    }
    if (status === 400 || status === 409 || status === 422) {
      return "Those dates are not available.";
    }
    return "";
  }

  if (!ymdRe.test(checkin) || !ymdRe.test(checkout) || checkout <= checkin) {
    return htmlPage("Choose dates", `<h1>Choose your dates</h1><p>Checkout must be after check-in. Use Reserve in the header to pick a stay, then continue.</p><p><a href="/">Back to Breckhaus</a></p>`);
  }

  let quoteRes, quoteText;
  try {
    quoteRes = await hospitableQuoteRequest(checkin, checkout, adults, children);
    quoteText = await quoteRes.text();
  } catch (err) {
    return redirectTo(widgetUrl());
  }

  let quoteJson = null;
  try { quoteJson = JSON.parse(quoteText); } catch (e) {}
  const qid = quoteJson && quoteJson.data && quoteJson.data.quote_id;
  if (quoteRes.ok && qid) {
    const dest = new URL("https://booking.hospitable.com/book/" + SITE + "/" + PROP + "/" + qid);
    dest.searchParams.set("theme", "boutique");
    return redirectTo(copyUtms(dest).href);
  }

  const reason = quoteReason(quoteRes.status, quoteText, quoteJson);
  const blob = (quoteText || "") + " " + JSON.stringify(quoteJson || {});
  const unavailable = !!reason || quoteRes.status === 400 || quoteRes.status === 409 || quoteRes.status === 422 || /unavail|not available|blocked|sold out|closed/i.test(blob);
  if (unavailable) {
    const detail = reason || "Those dates are not available.";
    return htmlPage("Dates unavailable", `<h1>Those dates are not available</h1><p>${escapeHtml(detail)}</p><p>${escapeHtml(checkin)} to ${escapeHtml(checkout)} cannot be booked right now. Please pick another stay from Reserve.</p><p><a href="/">Back to Breckhaus</a></p>`);
  }
  return redirectTo(widgetUrl());
}

var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/fonts/raleway-latin-v291.woff2") {
      const fbin = Uint8Array.from(atob(RALEWAY_V291_B64), function(c) { return c.charCodeAt(0); });
      return new Response(fbin, { headers: { "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" } });
    }
    if (url.pathname === "/js/tracking.js") {
      const h = new Headers({
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "public, max-age=300"
      });
      applyRobotsTag(h, request);
      return new Response(TRACKING_JS, { status: 200, headers: h });
    }
    // bh-discovery-v1: authoritative robots + sitemap
    if (url.pathname === "/robots.txt") {
      return new Response(ROBOTS_TXT, { status: 200, headers: discoveryHeaders(request, "text/plain; charset=utf-8") });
    }
    if (url.pathname === "/sitemap.xml") {
      return new Response(SITEMAP_XML, { status: 200, headers: discoveryHeaders(request, "application/xml; charset=utf-8") });
    }

    if (url.pathname === "/__agent/send-build-record") return handleBuildRecordMail(request, env);
    if (url.pathname === "/__agent/raw-assets") return handleRawAssetsDump(request, env);
    if (url.pathname.startsWith("/__agent/record/")) return handleRecordDownload(request, env);
    if (url.pathname === "/api/contact") return handleContact(request, env);
    if (url.pathname === "/api/subscribe") {
      return new Response(
        JSON.stringify({ ok: true, test_mode: true, note: "Test preview: not stored, not sent." }),
        { status: 200, headers: (() => { const h = new Headers({ "content-type": "application/json" }); applyRobotsTag(h, request); return h; })() }
      );
    }
    if (url.pathname === "/api/quote") {
      if (isLiveHost(request)) return handleQuote(request, env);
      const h = new Headers({ "content-type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      applyRobotsTag(h, request);
      return new Response(JSON.stringify({ ok: false, error: "not_found" }), { status: 404, headers: h });
    }
    if (url.pathname === "/api/availability") {
      if (isLiveHost(request)) return handleAvailability(request, env);
      const h = new Headers({ "content-type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      applyRobotsTag(h, request);
      return new Response(JSON.stringify({ ok: false, error: "not_found" }), { status: 404, headers: h });
    }
    if (url.pathname === "/book" || url.pathname === "/book/") {
      if (isLiveHost(request)) return handleBookLive(request, env);
      const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="robots" content="noindex,nofollow"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Opening booking…</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#12100e;color:#f2ede4;font:400 15px/1.5 system-ui,sans-serif}p{opacity:.85}</style></head><body><p>Opening booking request…</p>
<script>
(function(){
  var SITE='74e2ebe3', PROP='1419246';
  var WIDGET='https://booking.hospitable.com/widget/'+SITE+'/'+PROP+'?theme=boutique';
  var q=new URLSearchParams(location.search);
  function toWidget(){
    var u=new URL(WIDGET);
    q.forEach(function(v,k){if(/^utm_/.test(k))u.searchParams.set(k,v);});
    location.replace(u.href);
  }
  var checkin=q.get('checkin'), checkout=q.get('checkout');
  if(!checkin||!checkout){ toWidget(); return; }
  var adults=+(q.get('adults')||2), children=+(q.get('children')||0);
  var body={num_guests:{adults:adults,children:children,infants:0,pets:0},checkin:checkin,checkout:checkout,site_id:SITE};
  fetch('https://api.hospitable.com/bookings/api/properties/'+PROP+'/quote',{
    method:'POST',headers:{'content-type':'application/json','accept':'application/json'},
    body:JSON.stringify(body),mode:'cors',credentials:'omit'
  }).then(function(r){if(!r.ok)throw new Error('quote '+r.status);return r.json();})
   .then(function(j){
     var qid=j&&j.data&&j.data.quote_id; if(!qid)throw new Error('no quote_id');
     var u=new URL('https://booking.hospitable.com/book/'+SITE+'/'+PROP+'/'+qid);
     u.searchParams.set('theme','boutique');
     q.forEach(function(v,k){if(/^utm_/.test(k))u.searchParams.set(k,v);});
     location.replace(u.href);
   }).catch(function(e){
     console.warn(e);
     toWidget();
   });
})();
<\/script></body></html>`;
      return new Response(html, {
        status: 200,
        headers: (() => { const h = new Headers({ "content-type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); applyRobotsTag(h, request); return h; })()
      });
    }

    
    // Area mosaic images from R2
    if (AREA_R2_KEYS.has(url.pathname.slice(1)) || GALLERY_R2_KEYS.has(url.pathname.slice(1))) {
      var areaType = url.pathname.slice(1).endsWith(".png") ? "image/png" : "image/jpeg";
      return serveR2Object(request, env, url.pathname.slice(1), areaType, "public, max-age=86400");
    }
    // Temp upload endpoint for area photos (test only)
    if (url.pathname === "/api/test-r2-put" && request.method === "POST") {
      try {
        const body = await request.json();
        const key = String(body.key || "");
        const b64 = String(body.b64 || "");
        if ((!AREA_R2_KEYS.has(key) && !GALLERY_R2_KEYS.has(key)) || !b64) return new Response(JSON.stringify({ ok:false, error:"bad_key" }), { status:400, headers:{ "content-type":"application/json" } });
        const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        await env.DRONE.put(key, bin, { httpMetadata: { contentType: "image/jpeg" } });
        return new Response(JSON.stringify({ ok:true, key, size: bin.length }), { status:200, headers:{ "content-type":"application/json" } });
      } catch (e) {
        return new Response(JSON.stringify({ ok:false, error:String(e&&e.message||e) }), { status:500, headers:{ "content-type":"application/json" } });
      }
    }
// Caller nav logo mark from R2

    // v278: favicon and apple-touch icons are static ASSETS
    // (v16c5 thick open-A), not the older R2 logo-mark-nav.

    if (url.pathname === LOGO_MARK_PATH) {
      return serveLogoMarkHires(request);
    }

    // HQ flyover ladder from R2
    if (FLYOVER_FILES.has(url.pathname)) {
      return serveFlyoverFromR2(request, env, url.pathname);
    }

    const range = request.headers.get("range");
    if (range && request.method === "GET" && url.pathname.endsWith(".mp4")) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      const full = await env.ASSETS.fetch(new Request(request.url, { method: "GET" }));
      if (m && full.ok && (m[1] !== "" || m[2] !== "")) {
        const body = await full.arrayBuffer();
        const size = body.byteLength;
        let start, end;
        if (m[1] === "") {
          start = Math.max(0, size - Number(m[2]));
          end = size - 1;
        } else {
          start = Number(m[1]);
          end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
        }
        const h = new Headers(full.headers);
        h.set("Accept-Ranges", "bytes");
        applyRobotsTag(h, request);
        if (videoCache(url.pathname)) h.set("Cache-Control", videoCache(url.pathname));
        if (start >= size || start > end) {
          h.set("Content-Range", `bytes */${size}`);
          h.delete("Content-Length");
          return new Response(null, { status: 416, headers: h });
        }
        h.set("Content-Range", `bytes ${start}-${end}/${size}`);
        h.set("Content-Length", String(end - start + 1));
        return new Response(body.slice(start, end + 1), { status: 206, headers: h });
      }
      const r0 = new Response(full.body, full);
      r0.headers.set("Accept-Ranges", "bytes");
      applyRobotsTag(r0.headers, request);
      if (videoCache(url.pathname)) r0.headers.set("Cache-Control", videoCache(url.pathname));
      return r0;
    }

    // bh-v307-inquiry-email: /llms.txt is a static asset, so swap the address here
    if (url.pathname === "/llms.txt") {
      const llmsRes = await env.ASSETS.fetch(request);
      if (llmsRes.ok) {
        let llms = await llmsRes.text();
        if (llms.includes("breckhausaframe@gmail.com")) {
          llms = llms.replaceAll("breckhausaframe@gmail.com", "breckhaus29@gmail.com");
          const lh = new Headers(llmsRes.headers);
          lh.set("Cache-Control", "no-store, max-age=0");
          lh.set("CDN-Cache-Control", "no-store");
          lh.delete("content-length");
          lh.delete("etag");
          lh.delete("ETag");
          applyRobotsTag(lh, request);
          return new Response(llms, { status: 200, headers: lh });
        }
      }
    }

    const res = await env.ASSETS.fetch(request);
    const rewritten = await maybeRewriteHtml(request, env, res);
    if (rewritten) return rewritten;
    const r = new Response(res.body, res);
    applyRobotsTag(r.headers, request);
    const vc = videoCache(url.pathname);
    if (vc) r.headers.set("Cache-Control", vc);
    return r;
  }
};

function cJson(obj, status, request) {
  const h = new Headers({ "content-type": "application/json", "Cache-Control": "no-store" });
  if (request) applyRobotsTag(h, request);
  else h.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(JSON.stringify(obj), { status, headers: h });
}

async function handleBuildRecordMail(request, env) {
  // bh-send-build-record
  const url = new URL(request.url);
  if (url.searchParams.get('k') !== 'bh-record-2026-11-10') return new Response('forbidden', { status: 403 });
  const to = "breckhausaframe@gmail.com";
  const live = await fetch(new URL('/?recordmail=1', url.origin).toString(), { headers: { 'user-agent': 'BreckhausRecordBot/1.0', 'accept': 'text/html' } });
  let html = "";
  try { if (live.ok) html = await live.text(); } catch (e) {}
  if (!html || html.length < 1000) {
    const assetRes = await env.ASSETS.fetch(new Request(new URL("/", url.origin)));
    html = await assetRes.text();
  }
  const stamp = new Date().toISOString();
  const mk = (name, note) => ({ name: name, content: "<!-- Breckhaus Aframe build record | " + note + " | " + stamp + " -->\n" + html });
  const files = [
    mk("breckhaus-mobile.html", "mobile max-width 767px (ref 390px)"),
    mk("breckhaus-tablet.html", "tablet 768-1023px (ref 820px)"),
    mk("breckhaus-desktop.html", "desktop min-width 1024px (ref 1440px)"),
    { name: "README.txt", content: "Breckhaus Aframe webpage build record\nCaptured: " + stamp + " UTC\n\nAttached HTML snapshots labeled for mobile / tablet / desktop.\nBreakpoints: mobile <=767 | tablet 768-1023 | desktop >=1024\nMap removed. Nav: bh-nav-tabs-v30.\n" }
  ];
  function b64(str) { const bytes = new TextEncoder().encode(str); let bin = ""; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin); }
  const boundary = "bh_record_" + crypto.randomUUID().replace(/-/g, "");
  const from = "form@breckhausaframe.com";
  const subject = "Breckhaus webpage build record — mobile / tablet / desktop";
  const textBody = "Record-keeping archive of the current Breckhaus Aframe webpage build.\n\nAttached:\n- breckhaus-mobile.html\n- breckhaus-tablet.html\n- breckhaus-desktop.html\n- README.txt\n\nBreakpoints: mobile <=767px | tablet 768-1023px | desktop >=1024px\nCaptured: " + stamp + " UTC\n";
  const parts = [];
  parts.push("--" + boundary);
  parts.push("Content-Type: text/plain; charset=UTF-8");
  parts.push("Content-Transfer-Encoding: base64");
  parts.push("");
  parts.push(b64(textBody).replace(/.{76}/g, "$&\r\n"));
  for (const f of files) {
    const isTxt = f.name.endsWith(".txt");
    parts.push("--" + boundary);
    parts.push("Content-Type: " + (isTxt ? "text/plain" : "text/html") + "; charset=UTF-8; name=\"" + f.name + "\"");
    parts.push("Content-Transfer-Encoding: base64");
    parts.push("Content-Disposition: attachment; filename=\"" + f.name + "\"");
    parts.push("");
    parts.push(b64(f.content).replace(/.{76}/g, "$&\r\n"));
  }
  parts.push("--" + boundary + "--");
  parts.push("");
  const raw = [
    "From: \"Breckhaus archive\" <" + from + ">",
    "To: <" + to + ">",
    "Subject: " + subject,
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"),
    "Message-ID: <" + crypto.randomUUID() + "@breckhausaframe.com>",
    "MIME-Version: 1.0",
    "Content-Type: multipart/mixed; boundary=\"" + boundary + "\"",
    "",
    parts.join("\r\n")
  ].join("\r\n");
  try {
    await env.CONTACT_EMAIL.send(new EmailMessage(from, to, raw));
    return new Response(JSON.stringify({ ok: true, to: to, stamp: stamp, files: files.map(function(f){return f.name;}) }), { status: 200, headers: { "content-type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e && e.message || e) }), { status: 502, headers: { "content-type": "application/json" } });
  }
}
async function handleRawAssetsDump(request, env) {
  // bh-raw-assets-dump
  const url = new URL(request.url);
  if (url.searchParams.get('k') !== 'bh-record-2026-11-10') return new Response('forbidden', { status: 403 });
  const res = await env.ASSETS.fetch(new Request(new URL("/", url.origin)));
  const html = await res.text();
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-bh-raw-assets": "1" } });
}
async function handleRecordDownload(request, env) {
  // bh-record-downloads
  const url = new URL(request.url);
  const name = decodeURIComponent(url.pathname.replace("/__agent/record/", ""));
  const notes = {
    "breckhaus-mobile.html": "mobile max-width 767px (ref 390px)",
    "breckhaus-tablet.html": "tablet 768-1023px (ref 820px)",
    "breckhaus-desktop.html": "desktop min-width 1024px (ref 1440px)"
  };
  if (name === "README.txt") {
    const body = "Breckhaus Aframe webpage build record\n" +
      "Breakpoints: mobile <=767 | tablet 768-1023 | desktop >=1024\n" +
      "Files: breckhaus-mobile.html, breckhaus-tablet.html, breckhaus-desktop.html\n" +
      "Map removed. Nav: bh-nav-tabs-v30.\n";
    return new Response(body, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": "attachment; filename=\"README.txt\"", "cache-control": "no-store" } });
  }
  if (!notes[name]) return new Response("not found", { status: 404 });
  const homeRes = await fetch(new URL("/?__record_snapshot=1", url.origin).toString(), { headers: { "user-agent": "BreckhausRecordBot/1.0", "accept": "text/html" } });
  let html = homeRes.ok ? await homeRes.text() : "";
  if (!html || html.length < 1000) {
    const assetRes = await env.ASSETS.fetch(new Request(new URL("/", url.origin)));
    html = await assetRes.text();
  }
  const stamp = new Date().toISOString();
  const out = "<!-- Breckhaus Aframe build record | " + notes[name] + " | " + stamp + " -->\n" + html;
  return new Response(out, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "content-disposition": "attachment; filename=\"" + name + "\"", "cache-control": "no-store" } });
}
async function handleContact(request, env) {
  if (request.method !== "POST") return cJson({ ok: false, error: "method_not_allowed" }, 405, request);
  let d;
  try {
    d = await request.json();
  } catch (e) {
    return cJson({ ok: false, error: "bad_request" }, 400, request);
  }
  if (!d || typeof d !== "object") return cJson({ ok: false, error: "bad_request" }, 400, request);
  const clean = (v) => typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "";
  const name = clean(d.name).replace(/[\n\t]+/g, " ");
  const email = clean(d.email);
  const message = clean(d.message);
  const hp = clean(d.website || d.company || d._hp);
  if (hp) return cJson({ ok: false, error: "bad_request" }, 400, request);
  if (!name || name.length > 100) return cJson({ ok: false, error: "invalid_name" }, 400, request);
  if (email.length > 254 || !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email)) return cJson({ ok: false, error: "invalid_email" }, 400, request);
  if (!message || message.length > 5e3) return cJson({ ok: false, error: "invalid_message" }, 400, request);
  const to = "breckhaus29@gmail.com";
  const from = "form@breckhausaframe.com";
  const ts = new Date().toISOString();
  const safeName = name.replace(/[^\x20-\x7E]/g, "?").replace(/["\\]/g, "");
  const subj = "Website message from " + name;
  const encSubj = /^[\x20-\x7E]*$/.test(subj) ? subj : "=?UTF-8?B?" + b64(subj) + "?=";
  const body = "Name: " + name + "\nEmail: " + email + "\nTime: " + ts + "\n\nMessage:\n" + message + "\n";
  const raw = [
    'From: "Breckhaus website" <' + from + ">",
    "To: <" + to + ">",
    "Reply-To: " + (safeName ? '"' + safeName + '" ' : "") + "<" + email + ">",
    "Subject: " + encSubj,
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"),
    "Message-ID: <" + crypto.randomUUID() + "@breckhausaframe.com>",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(body).replace(/.{76}/g, "$&\r\n"),
    ""
  ].join("\r\n");
  try {
    await env.CONTACT_EMAIL.send(new EmailMessage(from, to, raw));
    return cJson({ ok: true }, 200, request);
  } catch (e) {
    console.log("contact send failed: " + (e && e.message));
    return cJson({ ok: false, error: "send_failed" }, 502, request);
  }
}

function b64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export default worker_default;
