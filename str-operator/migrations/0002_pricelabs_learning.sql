-- Incremental D1 migration for existing databases that already applied 0001_init.sql.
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
