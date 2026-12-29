-- The D1 tables of this edition. The Worker creates them by itself on first use (worker/src/index-core.js, same statements);
-- this file is what the backup tools load to check a backup can be restored (tools/d1-dump.mjs).
CREATE TABLE IF NOT EXISTS activity (
  day TEXT NOT NULL, person TEXT NOT NULL, action TEXT NOT NULL, count INTEGER NOT NULL, last_at TEXT NOT NULL,
  PRIMARY KEY (day, person, action)
);
CREATE TABLE IF NOT EXISTS door_calls (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, person TEXT NOT NULL, conn TEXT NOT NULL, client TEXT, tool TEXT NOT NULL, target TEXT, result TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS door_calls_at ON door_calls (at);
CREATE INDEX IF NOT EXISTS door_calls_conn ON door_calls (conn, at);
CREATE TABLE IF NOT EXISTS claims (
  item TEXT PRIMARY KEY, code TEXT NOT NULL, person TEXT NOT NULL, agent TEXT NOT NULL, until TEXT NOT NULL
);
