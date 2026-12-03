-- Work record: the single-row "current role in depth" page (headline figures,
-- a month-by-month chart, and the wider contributions), plus per-entry CV
-- bullets on the timeline, plus a ledger of one-off content packs.

-- CV bullets for a timeline entry, one per line.
ALTER TABLE experiences ADD COLUMN highlights TEXT NOT NULL DEFAULT '';

-- A single row (id = 1). List-shaped fields are stored as JSON text.
CREATE TABLE IF NOT EXISTS work_record (
  id               INTEGER PRIMARY KEY CHECK (id = 1),
  title            TEXT NOT NULL,
  meta             TEXT NOT NULL DEFAULT '',
  lede             TEXT NOT NULL DEFAULT '',
  figures          TEXT NOT NULL DEFAULT '[]',
  chart_title      TEXT NOT NULL DEFAULT '',
  chart_subtitle   TEXT NOT NULL DEFAULT '',
  months           TEXT NOT NULL DEFAULT '[]',
  chart_note       TEXT NOT NULL DEFAULT '',
  built_intro      TEXT NOT NULL DEFAULT '',
  project_category TEXT NOT NULL DEFAULT '',
  beyond_intro     TEXT NOT NULL DEFAULT '',
  beyond_items     TEXT NOT NULL DEFAULT '[]',
  source_note      TEXT NOT NULL DEFAULT '',
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Content packs applied by the seeder. A pack is applied at most once, so
-- re-running the seed never overwrites what was edited in the admin panel.
CREATE TABLE IF NOT EXISTS content_packs (
  name       TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);
