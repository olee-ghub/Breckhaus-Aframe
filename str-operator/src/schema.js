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
