# Database-Relative Player Rating & Balanced Team System

## Overview

All legacy rating code (BA-MACR snapshots, recompute queues, worker secrets, and AI-hybrid team raters) has been removed and replaced with a single, transparent mathematical rating engine computed live from the database.

## Player Rating Formula (`db-relative-v1`)

Implemented in `backend/src/services/rating/player-rating.js`:

1. **Database Pooled Averages** (across all active players):
   - `r_db = sum(total_runs) / sum(matches_played)`
   - `w_db = sum(total_wickets) / sum(matches_played)`
   - `f_db = sum(catches + run_outs + stumpings) / sum(matches_played)`

2. **Empirical-Bayes Smoothed Per-Match Rates** (prior `k = 3` matches):
   - `r_adj(i) = (runs_i + 3 * r_db) / (matches_i + 3)`
   - `w_adj(i) = (wickets_i + 3 * w_db) / (matches_i + 3)`
   - `f_adj(i) = (fielding_i + 3 * f_db) / (matches_i + 3)`

   Why smoothing? A 1-match fluke cannot distort the leaderboard or break team balancing, and a new player with 0 recorded matches automatically receives the database average (`PROVISIONAL`).

3. **Database-Relative Min–Max Scaling (0–100)**:
   - For each active metric: `score_i = 100 * (x_i - x_min) / (x_max - x_min)`.
   - If a metric has zero total across the entire database (for example, no fielding records yet), it is marked inactive and its weight is redistributed proportionally across active metrics.

4. **Role-Weighted Overall Rating (0–100)**:

| Role | Batting | Bowling | Fielding |
| :--- | :---: | :---: | :---: |
| `BATTER` | 75% | 15% | 10% |
| `BOWLER` | 15% | 75% | 10% |
| `ALL_ROUNDER` | 45% | 45% | 10% |
| `WICKET_KEEPER` | 65% | 5% | 30% |

## Skill-Based Balanced Team Generator

Implemented in `backend/src/services/team-balancer/balance-teams.js`:

- Always rates players against the **full active database** first, then balances either all active players or a chosen `playerIds` subset.
- Uses a deterministic **role-grouped greedy draft** followed by **2-opt swap refinement** to minimize:
  - Overall average rating gap (`Team A` vs `Team B`)
  - Batting and bowling strength gaps
  - Role count imbalance (batters, bowlers, all-rounders, wicketkeepers)
  - Squad size difference (`<= 1`)

## API Endpoints

- `GET /api/ratings/model` — formula metadata and role weights.
- `GET /api/ratings/leaderboard?format=ALL&role=&limit=100` — live database-relative leaderboard (`format`: `ALL`, `T10`, `T20`, `ODI`, `TEST`, `CUSTOM`).
- `GET /api/ratings/players/:id?format=ALL` — single player's rating, rank, and database summary.
- `POST /api/teams/balanced` — body `{ "format": "ALL", "playerIds": [...] }` (both optional). Returns `teamA`, `teamB`, and `balance` metrics.

## Database Cleanup

Run `database/migrations/005_drop_legacy_rating_tables.sql` if your existing database had the old BA-MACR tables (`player_ratings`, `rating_benchmarks`, `rating_recompute_queue`). No player or performance data is modified.
