-- BA-MACR operational hardening. Additive and safe to re-run.
-- Existing legacy performance rows remain unverified; do not backfill tracking flags.

ALTER TABLE manual_performances
  ADD COLUMN IF NOT EXISTS source_match_status TEXT,
  ADD COLUMN IF NOT EXISTS source_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS batting_innings_scores JSONB,
  ADD COLUMN IF NOT EXISTS bowling_spells JSONB;

CREATE TABLE IF NOT EXISTS rating_recompute_queue (
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  format TEXT NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempt_at TIMESTAMPTZ,
  last_error TEXT,
  PRIMARY KEY (player_id, format)
);

CREATE INDEX IF NOT EXISTS idx_rating_recompute_queue_requested
  ON rating_recompute_queue(requested_at);

CREATE INDEX IF NOT EXISTS idx_manual_performances_player_match
  ON manual_performances(player_id, match_id);

CREATE INDEX IF NOT EXISTS idx_player_ratings_fingerprint
  ON player_ratings(player_id, format, model_version, input_fingerprint);

-- Preserve snapshot history while preventing duplicate snapshots for identical inputs.
CREATE UNIQUE INDEX IF NOT EXISTS uq_player_ratings_input_snapshot
  ON player_ratings(player_id, format, model_version, input_fingerprint);
