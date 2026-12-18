# STR Operator Command Tool

Operator tool for one property: Breckhaus Aframe in Summit County, Colorado. It is a separate app from the Breckhaus site worker. Do not deploy it onto the live site.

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

## What this build does

- Seeds Summit County and Breckhaus Aframe.
- Parses the sample rules, tax, and events files into setup fields. Each field keeps a source, a last-checked date, and a confidence label. Tax rates and license fees are not copied.
- Normalizes that sample, the sample calendar, and the sample competitor nights into one store. Grok is the prompt for that step. With no `XAI_API_KEY` stored, the call stays stubbed.
- Ranks a curated set of 7 sample competitors (the set allows 5 to 10) on town, square footage, proximity, bedrooms, bathrooms, amenities, view and elevation, year built or last renovation, hot tub or sauna, and pet policy. Closest matches are the ones within 3 percentage points of the best score. The owner can reorder the list, include or leave out a property, and force the closest flag.
- Builds one ranked move per open night in the sample week of December 14, 2026. The move says whether the closest matches are undercutting, sold out, or open on the same night. The running plan is deterministic. Model calls use Grok through `XAI_API_KEY` only, and only when you POST `/week/refresh`. OpenAI, Anthropic, Gemini, Cursor, and Grokbot are not called. Market discovery parses bundled sample docs locally when that key is absent.
- Drafts an Instagram post for each open night: a theme, a caption, hashtags, and a Mountain Time posting slot taken from the events calendar and the gap. Drafts only.
- Pulls the Hospitable calendar read-only when `HOSPITABLE_API_KEY` is stored and you sync or refresh. That replaces open/booked nights for the week while keeping asking rates already on file. Every sync diffs open/booked transitions (`open -> booked`, `booked -> open`, stalled opens) into the self-learning loop. No guest messages, no rate writes, no calendar writes.
- Pulls PriceLabs comps read-only when `PRICELABS_API_KEY` is stored (`GET /v1/neighborhood_data` and read-only lookup `POST /v1/listing_prices`) for nearby 3BR 25th/50th/75th/90th percentiles, median booked prices, market occupancy vs. STLY, and recommended prices. Never pushes rates or overrides.
- Runs a deterministic self-recursive learning loop (`GET /api/learning`, `GET /api/actions`, `POST /api/actions/:id/decide`, `POST /api/feedback`, `POST /feedback`) that tracks booking conversions across Hospitable syncs and decided Action Drafts, calibrates clearing spreads vs. PriceLabs P50 into bounded target prices and signal rank boosts, scores closest-comp outcome alignment, and surfaces concrete findings on the `/` one-pager brief (`GET /api/summary`). All modules under `src/engine/` are pure JavaScript (plain JSON in/out, zero DB/SQL/Node imports) with SQLite/D1 persistence isolated in `src/repo.js` and `src/store.js`, and routes accept rolling `?start=YYYY-MM-DD&days=7` windows and `property_id` parameters.
- Integrates Phase 1 and Phase 5 (guest vetting, copy-paste only) of the Breckhaus AI co-host roadmap (`GET /api/roadmap`): pricing guardrails (`floor_band`, `ceiling_band`, `unusual_change`, `weekend_gap`, `pricelabs_undercut`), a unified Approval queue on `/`, and Approve → owning-bot handoff documents (`GET /api/handoffs`). **Hard rule:** nothing automates PriceLabs or Hospitable pricing — suggestions under the owner's current ask never update rates without Oliver/Kristine Approve or an authorized manual ask edit; connectors never write rates externally. Phases 2–4 and 6 stay deferred. Phase 5 has no Hospitable message-read.
- Includes a compliant guest-vetting workbench (`GET /vetting`, `GET /api/vetting`, `POST /api/vetting/check`) plus a Heimdall-owned `guest_draft` in the Approval queue, with one standardized Airbnb screening template (trip purpose, headcount, visitors, house rules), booking-tied decline criteria, and a stateless Airbnb policy pushback linter that never sends messages and never stores guest PII.
- Lodging tax engine (`GET /api/tax`) with location-profile jurisdiction detection (US lodging → Avalara MyLodgeTax front-runner; Spain tourist IVA / EU VAT profiles ready). Sample/public Breckenridge stack when Avalara is not keyed; tax drafts sit in the Approval queue and never remitting.
- Demand signal layer (`GET /api/demand`) from events, weather, road closures, and flight trends — pre-stages min-stay, channel-mix, and off-market Action Drafts behind the same owner Approve/Dismiss pattern (never auto-writes calendars or prices).
- One-sheet dashboard on `/`: Owner authorize zone vs automated suggestions, tax + demand panels, jump links, and a credential bridge (`GET /api/credentials`).
- Keeps Touchstay empty and never fetches Airbnb, Vrbo, or Booking.com.

Sample competitor rates, ratings, distances, years, and elevations are fixtures. Breckhaus year and elevation are blank because they are not in the listing copy, so those fields are not scored.

## Hospitable sync

```bash
# With HOSPITABLE_API_KEY in the environment or .dev.vars:
curl -X POST http://127.0.0.1:8787/connectors/hospitable/sync
# or refresh the weekly plan (also allows a live model call when that key exists):
curl -X POST http://127.0.0.1:8787/week/refresh
```

The connector calls `GET https://public.api.hospitable.com/v2/properties/{uuid}/calendar` with a Bearer token, the same read path the site worker uses for availability.

## Secrets

Keys are read from the environment or from Wrangler’s secret store (`.dev.vars` locally, `wrangler secret put` when a worker is deployed later). Names are listed in `.dev.vars.example`. Values are not in source, and status responses only say whether a name is stored. Full bridge checklist: `GET /api/credentials` and the Connectors page.

### Credential bridge (what the owner must supply)

| Name | Need | Unlocks |
| --- | --- | --- |
| `HOSPITABLE_API_KEY` | Required | Read-only calendar sync + learning open→booked transitions |
| `PRICELABS_API_KEY` | Required | Read-only 3BR comps, occupancy, recommended prices (never pushes) |
| `AVALARA_MYLODGETAX_API_KEY` | Optional | Live daily Avalara MyLodgeTax owner lodging-tax rates (US) |
| `AVALARA_MYLODGETAX_LOCATION_ID` | Optional | Avalara location id for `ownertaxsummaries` / `ownertaxdetails` |
| `OPEN_METEO_ENABLED=1` | Optional | Keyless Open-Meteo weather hazards on the demand layer |
| `OPENWEATHER_API_KEY` | Optional | Alternate commercial weather |
| `CDOT_COTRIP_API_KEY` | Optional | Colorado road closures / pass status |
| `AVIATIONSTACK_API_KEY` | Optional | DEN/ASE flight booking trends |
| `FLIGHTAWARE_API_KEY` | Optional | Alternate flight-demand feed |
| `TICKETMASTER_API_KEY` | Optional | Live Discovery events beyond GoBreck samples |
| `TOUCHSTAY_API_KEY` | Optional | Reserved guidebook slot (still empty) |
| PriceLabs-Cortana MCP | Optional (Cursor chat) | Interactive PriceLabs account research — separate from the Worker API key |
| Composio / Keenable | Optional (Cursor chat) | Ad-hoc public page fetch for tax spot-checks — not required at runtime |

Never paste secret values into chat. Use `.dev.vars`, Wrangler secrets, or Cursor App Secrets.

## Curate comps and spot-check setup

On Competitors, clear or adopt sample fixtures, edit listing facts, add night signals, download `GET /api/competitors/export`, and paste that JSON back through Import. Keep 5 to 10 owner-curated properties. On Market setup, fill Breckhaus year/elevation if you have them, confirm fields/events individually or with Confirm all remaining setup items. On the weekly plan, set or clear asking rates for open nights. `GET /api/readiness` and the dashboard checklist report when the pass is ready.

## Next step

Curate 5–10 real Breckenridge comps, store `HOSPITABLE_API_KEY` and `PRICELABS_API_KEY`, optionally add Avalara + demand feed keys, and run `POST /week/refresh` (or click Refresh live data on `/`) to populate the operation sheet. Use the Owner authorize zone on `/` to Approve → handoff or Dismiss drafts (pricing, tax, demand, guest vetting). Listing sites stay unfetched. Phases 2–4 and 6 of the co-host roadmap stay deferred until a new yes.
