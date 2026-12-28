-- Removes legacy BA-MACR rating tables safely without touching player or match performance data.
-- Safe to run on both fresh and existing databases.

DROP TABLE IF EXISTS rating_recompute_queue;
DROP TABLE IF EXISTS player_ratings;
DROP TABLE IF EXISTS rating_benchmarks;
