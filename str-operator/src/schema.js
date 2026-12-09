// D1-compatible schema. migrations/0001_init.sql must stay identical.
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS markets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  currency TEXT NOT NULL,
  language TEXT NOT NULL,
  hardcoded INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS properties (
  id TEXT PRIMARY KEY,
  market_id TEXT NOT NULL,
  name TEXT NOT NULL,
  town TEXT NOT NULL,
  sqft INTEGER,
  bedrooms REAL,
  bathrooms REAL,
  amenities_json TEXT NOT NULL,
  view_label TEXT,
  elevation_ft INTEGER,
  year_built INTEGER,
  year_renovated INTEGER,
  hot_tub INTEGER,
  sauna INTEGER,
  pet_policy TEXT,
  profile_source TEXT NOT NULL,
  profile_checked TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS setup_fields (
  id TEXT PRIMARY KEY,
  market_id TEXT NOT NULL,
  field_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  source TEXT NOT NULL,
  last_checked TEXT NOT NULL,
  confidence TEXT NOT NULL,
  provider TEXT NOT NULL,
  mode TEXT NOT NULL,
  UNIQUE (market_id, field_key)
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  market_id TEXT NOT NULL,
  name TEXT NOT NULL,
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  detail TEXT NOT NULL,
  source TEXT NOT NULL,
  last_checked TEXT NOT NULL,
  confidence TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nights (
  property_id TEXT NOT NULL,
  night TEXT NOT NULL,
  status TEXT NOT NULL,
  asking_cents INTEGER,
  source TEXT NOT NULL,
  PRIMARY KEY (property_id, night)
);

CREATE TABLE IF NOT EXISTS competitors (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL,
  name TEXT NOT NULL,
  town TEXT,
  sqft INTEGER,
  distance_miles REAL,
  bedrooms REAL,
  bathrooms REAL,
  amenities_json TEXT NOT NULL,
  view_label TEXT,
  elevation_ft INTEGER,
  year_built INTEGER,
  year_renovated INTEGER,
  hot_tub INTEGER,
  sauna INTEGER,
  pet_policy TEXT,
  rating REAL,
  review_count INTEGER,
  signal_source TEXT NOT NULL,
  signal_checked TEXT NOT NULL,
  confidence TEXT NOT NULL,
  included INTEGER NOT NULL DEFAULT 1,
  rank_override INTEGER,
  closest_override INTEGER,
  notes TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS comp_nights (
  competitor_id TEXT NOT NULL,
  night TEXT NOT NULL,
  availability TEXT NOT NULL,
  rate_cents INTEGER,
  source TEXT NOT NULL,
  last_checked TEXT NOT NULL,
  confidence TEXT NOT NULL,
  PRIMARY KEY (competitor_id, night)
);

CREATE TABLE IF NOT EXISTS connector_slots (
  vendor TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  read_only INTEGER NOT NULL DEFAULT 1,
  instructions TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL,
  week_start TEXT NOT NULL,
  created_at TEXT NOT NULL,
  provider TEXT NOT NULL,
  mode TEXT NOT NULL,
  plan_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback_log (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pricelabs_snapshots (
  property_id TEXT NOT NULL,
  night TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  pms TEXT NOT NULL,
  p25_cents INTEGER,
  p50_cents INTEGER,
  p75_cents INTEGER,
  p90_cents INTEGER,
  median_booked_cents INTEGER,
  rec_price_cents INTEGER,
  user_price_cents INTEGER,
  occupancy_pct REAL,
  stly_occupancy_pct REAL,
  new_bookings_pct REAL,
  demand_desc TEXT,
  listings_used INTEGER,
  neighborhood_source TEXT,
  synced_at TEXT NOT NULL,
  PRIMARY KEY (property_id, night)
);

CREATE TABLE IF NOT EXISTS sync_events (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL,
  vendor TEXT NOT NULL,
  week_start TEXT NOT NULL,
  week_end TEXT NOT NULL,
  ok INTEGER NOT NULL,
  written INTEGER NOT NULL DEFAULT 0,
  open_count INTEGER,
  booked_count INTEGER,
  transitions_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS learning_events (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL,
  night TEXT NOT NULL,
  event_type TEXT NOT NULL,
  action_draft_id TEXT,
  domain TEXT,
  owner_bot TEXT,
  status TEXT,
  decided_by TEXT,
  from_status TEXT,
  to_status TEXT,
  signal TEXT,
  action TEXT,
  asking_cents INTEGER,
  pricelabs_p50_cents INTEGER,
  pricelabs_rec_cents INTEGER,
  closest_min_cents INTEGER,
  closest_comp_ids_json TEXT,
  handoff_json TEXT,
  outcome TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
`;

export function sqlStatements(sql = SCHEMA_SQL) {
  return sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
}
