# STR Operator Command Tool

First pass for one property: Breckhaus Aframe in Summit County, Colorado. It is a separate app from the Breckhaus site worker. Do not deploy it onto the live site.

The page is a weekly plan. Each open night gets one suggested move, a competitor read, and an Instagram draft. Nothing is posted, priced, or written back.

## Run it locally

```bash
cd str-operator
npm test
npm run dev
```

Open http://127.0.0.1:8787 . The Node server uses an in-memory SQLite database with the same schema as Cloudflare D1.

To run the Worker locally instead:

```bash
npm install
npm run dev:worker
```

That uses Wrangler’s local D1. It does not create a remote database and it does not deploy.

## What this pass actually does

- Seeds Summit County and Breckhaus Aframe.
- Parses the sample rules, tax, and events files into setup fields. Each field keeps a source, a last-checked date, and a confidence label. Tax rates and license fees are not copied.
- Normalizes that sample, the sample calendar, and the sample competitor nights into one store. OpenAI is the prompt for that step. With no key stored, the call stays stubbed.
- Ranks a curated set of 7 sample competitors (the set allows 5 to 10) on town, square footage, proximity, bedrooms, bathrooms, amenities, view and elevation, year built or last renovation, hot tub or sauna, and pet policy. Closest matches are the ones within 3 percentage points of the best score. The owner can reorder the list, include or leave out a property, and force the closest flag.
- Builds one ranked move per open night in the sample week of December 14, 2026. The move says whether the closest matches are undercutting, sold out, or open on the same night. Claude is the prompt for that step. The running plan is deterministic. A stored key is not called unless you POST `/week/refresh`.
- Drafts an Instagram post for each open night: a theme, a caption, hashtags, and a Mountain Time posting slot taken from the events calendar and the gap. Drafts only.
- Leaves Hospitable, PriceLabs, and Touchstay as empty read-only slots. PriceLabs comps come back empty. Airbnb, Vrbo, and Booking.com are not fetched.
- Leaves the feedback log stubbed. POST `/api/feedback` returns 501 and writes nothing.

Sample rates, ratings, distances, years, and elevations are fixtures. Breckhaus year and elevation are blank because they are not in the listing copy, so those fields are not scored.

## Secrets

Keys are read from the environment or from Wrangler’s secret store (`.dev.vars` locally, `wrangler secret put` when a worker is deployed later). Names are listed in `.dev.vars.example`. Values are not in source, and status responses only say whether a name is stored.

## Next step

Replace the sample competitor set with 5 to 10 properties the owner curates, and spot-check the rules and tax fields before treating the market as live. The next build is a read-only Hospitable connector that uses the owner’s own key. PriceLabs stays an empty comp slot until that connector is deliberately built, and listing sites stay unfetched.
