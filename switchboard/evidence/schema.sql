-- Evidence store. Prompt and answer text is never stored.
CREATE TABLE IF NOT EXISTS evidence (
  id INTEGER PRIMARY KEY, created TEXT NOT NULL, filename TEXT NOT NULL, sha256 TEXT NOT NULL UNIQUE,
  source TEXT, licence TEXT, synthetic INTEGER NOT NULL DEFAULT 0, rows INTEGER NOT NULL, report TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS run (
  id INTEGER PRIMARY KEY, evidence_id INTEGER NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
  run_key TEXT NOT NULL, model TEXT NOT NULL, lineage TEXT, provider TEXT, checkpoint TEXT, run_date TEXT,
  UNIQUE (evidence_id, run_key)
) STRICT;
CREATE TABLE IF NOT EXISTS item (
  id INTEGER PRIMARY KEY, evidence_id INTEGER NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL, task TEXT NOT NULL, prompt_hash TEXT, UNIQUE (evidence_id, item_key)
) STRICT;
CREATE TABLE IF NOT EXISTS outcome (
  run_id INTEGER NOT NULL REFERENCES run(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  status TEXT NOT NULL, score REAL, input_tokens INTEGER, output_tokens INTEGER, cost REAL,
  PRIMARY KEY (run_id, item_id),
  -- A failed call can never carry a score, so it can never be read as a wrong answer.
  -- SQLite accepts a CHECK that comes out as NULL, so a missing score is refused explicitly.
  CHECK (score IS NOT NULL OR status IN ('failed_call', 'empty', 'missing')),
  CHECK ((status = 'correct' AND score = 1) OR (status IN ('incorrect', 'unparsed') AND score = 0)
      OR (status = 'partial' AND score > 0 AND score < 1) OR (status IN ('failed_call', 'empty', 'missing') AND score IS NULL)),
  CHECK (input_tokens >= 0 AND output_tokens >= 0 AND cost >= 0)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS outcome_item ON outcome(item_id);
CREATE INDEX IF NOT EXISTS item_hash ON item(evidence_id, prompt_hash) WHERE prompt_hash IS NOT NULL;
-- Databases made by 1.0.0 keep their old table, so the same rule is also a trigger.
CREATE TRIGGER IF NOT EXISTS outcome_insert_needs_score BEFORE INSERT ON outcome WHEN NEW.score IS NULL AND NEW.status NOT IN ('failed_call', 'empty', 'missing') BEGIN SELECT RAISE(ABORT, 'a scored answer needs a score'); END;
CREATE TRIGGER IF NOT EXISTS outcome_update_needs_score BEFORE UPDATE ON outcome WHEN NEW.score IS NULL AND NEW.status NOT IN ('failed_call', 'empty', 'missing') BEGIN SELECT RAISE(ABORT, 'a scored answer needs a score'); END;
CREATE TABLE IF NOT EXISTS prior (
  id INTEGER PRIMARY KEY, created TEXT NOT NULL, evidence_id INTEGER NOT NULL REFERENCES evidence(id) ON DELETE RESTRICT,
  sha256 TEXT NOT NULL UNIQUE, engine_version TEXT NOT NULL, body TEXT NOT NULL, validation TEXT NOT NULL, usable INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS decision (
  id INTEGER PRIMARY KEY, created TEXT NOT NULL, engine_version TEXT NOT NULL, input_sha256 TEXT NOT NULL, prior_sha256 TEXT,
  request TEXT NOT NULL, result TEXT NOT NULL
) STRICT;
CREATE TRIGGER IF NOT EXISTS decision_no_update BEFORE UPDATE ON decision BEGIN SELECT RAISE(ABORT, 'decisions are never edited'); END;
CREATE TRIGGER IF NOT EXISTS decision_no_delete BEFORE DELETE ON decision BEGIN SELECT RAISE(ABORT, 'decisions are never deleted'); END;
CREATE TRIGGER IF NOT EXISTS prior_no_update BEFORE UPDATE ON prior BEGIN SELECT RAISE(ABORT, 'priors are never edited'); END;
CREATE TABLE IF NOT EXISTS challenge_round (
  id TEXT PRIMARY KEY, created TEXT NOT NULL, case_id TEXT NOT NULL, settings TEXT NOT NULL, spent INTEGER NOT NULL DEFAULT 0, choice TEXT
) STRICT;
