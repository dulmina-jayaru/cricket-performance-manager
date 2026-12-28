-- BA-MACR v1 additive migration. Legacy zero-default values are deliberately NOT marked as verified.
ALTER TABLE manual_performances
  ADD COLUMN IF NOT EXISTS balls_bowled_legal INTEGER NULL CHECK (balls_bowled_legal IS NULL OR balls_bowled_legal >= 0),
  ADD COLUMN IF NOT EXISTS batting_tracked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS bowling_tracked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS fielding_tracked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS keeping_tracked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS innings_batted INTEGER NULL CHECK (innings_batted IS NULL OR innings_batted >= 0),
  ADD COLUMN IF NOT EXISTS dismissals INTEGER NULL CHECK (dismissals IS NULL OR dismissals >= 0),
  ADD COLUMN IF NOT EXISTS innings_kept INTEGER NULL CHECK (innings_kept IS NULL OR innings_kept >= 0),
  ADD COLUMN IF NOT EXISTS source_payload_hash TEXT NULL,
  ADD COLUMN IF NOT EXISTS source_schema_version TEXT NULL;

CREATE TABLE IF NOT EXISTS rating_benchmarks (
  id BIGSERIAL PRIMARY KEY,
  profile_key TEXT NOT NULL,
  format TEXT NOT NULL,
  version TEXT NOT NULL,
  config JSONB NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(profile_key, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_rating_benchmark_active_profile
  ON rating_benchmarks(profile_key) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS player_ratings (
  id BIGSERIAL PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  format TEXT NOT NULL,
  role TEXT NOT NULL,
  model_version TEXT NOT NULL,
  benchmark_profile TEXT NOT NULL,
  rating_status TEXT NOT NULL,
  overall_rating NUMERIC(5,2),
  batting_score NUMERIC(5,2),
  bowling_score NUMERIC(5,2),
  fielding_score NUMERIC(5,2),
  wicketkeeping_score NUMERIC(5,2),
  confidence_score NUMERIC(4,3) NOT NULL,
  confidence_band TEXT NOT NULL,
  explanation_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  warnings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  input_fingerprint TEXT NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_player_ratings_latest
  ON player_ratings(player_id, format, computed_at DESC);
CREATE INDEX IF NOT EXISTS idx_player_ratings_model
  ON player_ratings(player_id, format, model_version, benchmark_profile);
