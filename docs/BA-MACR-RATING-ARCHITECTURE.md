# BA-MACR v1 — Rating Architecture

Status: design baseline on an implementation branch; not yet implemented or deployed.

## Goals
- Fixed format/tier benchmarks: adding a player must never change existing ratings.
- Performance quality (0–100) is separate from confidence (0–1). Matches played never directly add rating points.
- Missing, verified-zero, suspect-default-zero and invalid values remain distinct.
- Role-specific ratings require essential disciplines. All-rounders need both batting and bowling; wicketkeepers need batting and verified keeping evidence.
- Pure deterministic engine; database, worker, API and UI are adapters.
- Team generator consumes snapshots and confidence-adjusted strengths without changing profile ratings.

## Repository audit
### Manager repository
- frontend/assets/js/teams.js currently calculates ratings in the browser. Its number helper maps absent values to zero; batting uses cumulative runs; all-rounders average whichever disciplines exist; team optimization considers total strength and squad size only.
- backend/src/routes/teams.js exposes /api/teams/smart-generator/players. It uses GREATEST(match aggregates, career overrides), which hides source conflicts, and derives bowling balls from overs_bowled.
- database/schema.sql already contains players, matches, manual_performances, deliveries, wickets, match_squads and integration_events. Match format exists. manual_performances has UNIQUE(match_id, player_id), but stat fields are NOT NULL DEFAULT 0.
- database/migrations/004_editable_career_statistics.sql adds nullable career override fields. These are overrides, not a second additive source.
- backend/src/server.js mounts routes. Add rating routes there after implementation.
- Keep Score Bug scoring behavior unchanged.

### Separate sync-worker repository
- src/services/sync.js fetches /api/live, not a complete historical career feed.
- Its numeric helper maps missing/invalid values to zero.
- It calculates exact bowlBalls but stores overs_bowled as bowlBalls / 6. New canonical data should retain integer legal balls.
- Do not assume a live directory sync proves historical performance completeness. Keep worker deployment independent.

## Corrections to the submitted BA-MACR proposal
1. Treat initial anchors as draft club/school heuristics, not validated universal cricket standards. Name the first profile T20_CLUB_DRAFT and tune against audited scorecards.
2. Never score cumulative runs or wickets directly. Use normalized rates and per-opportunity indicators; totals are context and sample evidence.
3. Require essential metrics as well as the 0.50 available-weight gate. Batting requires valid batting output evidence and valid strike-rate evidence (or an explicitly configured format exception). Bowling requires legal balls plus verified conceded runs and wickets context.
4. If dismissals > 0, batting average = runs / dismissals. If dismissals = 0 and innings batted > 0, use a separately named runs-per-innings fallback, not official average.
5. The six-runs-per-ball check is a diagnostic only after confirming runs means batter runs and balls faced means legal balls. Unusual extras/overthrows/source semantics can invalidate a simplistic hard rejection.
6. Resolve confidence policy consistently: missing required role component => null headline rating. Confidence <0.20 => suppress headline rating; 0.20–0.44 provisional; 0.45–0.74 moderate; >=0.75 rated.
7. Existing zero-default fields cannot be assumed verified zeros. Add tracking/provenance; legacy zeros without evidence are suspect where material.
8. Store exact integer legal balls. Parse overs notation (4.2 => 26; 4.6 invalid); never treat decimal overs as a real decimal fraction.
9. Do not reconcile career totals and match totals using GREATEST. Prefer complete deduplicated match logs, otherwise explicitly verified career overrides. If both disagree, warn and penalize integrity; never add them.
10. The current worker source is a live feed. Do not claim historical completeness or rate incomplete snapshots as complete careers.

## Target pipeline
Raw sources -> provenance-aware ingestion -> canonical player/format stats -> validation and missingness classification -> safe derived metrics -> fixed benchmark scores -> component scores -> role rating -> confidence and diagnostics -> versioned snapshot -> profile and team generator.

Suggested manager modules:
- backend/src/services/rating/normalize-input.js
- backend/src/services/rating/derive-metrics.js
- backend/src/services/rating/benchmark-scoring.js
- backend/src/services/rating/components.js
- backend/src/services/rating/roles.js
- backend/src/services/rating/confidence.js
- backend/src/services/rating/explain.js
- backend/src/services/rating/index.js
- backend/src/routes/ratings.js
Initially keep the engine in the manager backend. Extract a shared package only if another consumer requires it.

## Canonical input contract
Each metric carries value (number|null), state (VALID_VALUE, VALID_ZERO, MISSING, SUSPECT_DEFAULT_ZERO, INVALID_IMPLAUSIBLE), source (BALL_BY_BALL, MATCH_SCORECARD, MANUAL, CAREER_OVERRIDE, LEGACY_UNKNOWN), tracked flag and coverage metadata.
Format-specific fields: role, format, benchmark profile; batting runs, balls faced, innings batted, dismissals, not-outs, fours, sixes and innings scores; bowling legal balls, credited wickets, bowler runs conceded and spells; fielding catches/run-outs/stumpings and tracking coverage; keeping innings, keeper-attributed dismissals and designated-keeper evidence; source IDs, match IDs, timestamps, deduplication keys and completeness.
A zero is valid only when tracking context is confirmed. Legacy zero-default fields without provenance are suspect, not verified zeros.

## Derived metrics
Batting: average = runs/dismissals when dismissals > 0; otherwise labelled runs-per-innings fallback when innings exist. Strike rate = 100*runs/balls faced with valid denominator and format minimum. Boundary run percentage = (4*fours+6*sixes)/runs only when runs meet minimum and boundary tracking is complete; reject if boundary runs exceed runs. Consistency is optional and requires at least 3 valid innings.
Bowling: legal balls = 6*completed overs + balls in partial over. Economy = 6*conceded runs/legal balls. Wickets per over = 6*credited wickets/legal balls. Do not score bowling average and bowling strike rate alongside economy and wickets-per-over; they are algebraically dependent. Consistency requires at least 3 valid spells.
Fielding/keeping: do not combine generic dismissals into keeper score. Non-keeper fielding needs known tracking coverage. Keeper score requires confirmed innings kept and keeper-attributed catches/stumpings. Verified zeros are low outcomes; missing tracking is null.

## Benchmark scoring
Use asymmetric logistic mapping with fixed anchors: higher-is-better maps x20/m/x80 to scores 20/50/80; lower-is-better maps x80/m/x20 to 80/50/20. Validate anchor ordering and finite positive slopes at config load. Clamp only for numeric safety.
Initial T20 weights from proposal: batting average .40, strike rate .35, consistency .15, boundary run percentage .10; bowling wickets-per-over .45, economy .40, consistency .15. Store weights and anchors in versioned JSON config. Do not silently apply T20 benchmarks to unknown formats.
Within a component require available metric weight >=.50 AND essential metric gates. Missing values are never converted to zero or hidden by renormalization.

## Role aggregation
- Batter: batting required; optional fielding contributes at most 5%.
- Bowler: bowling required; optional fielding contributes at most 5%.
- All-rounder: batting and bowling both required. Dual score = .30*arithmetic_mean + .70*geometric_mean; optional fielding max 5%. If either discipline is null, overall is null.
- Wicketkeeper: batting and wicketkeeping required; initial blend 65% batting / 35% keeping. Missing keeper tracking means no role rating.
- Unknown role: expose available components, no overall rating.

## Confidence
Confidence = completeness * sample_sufficiency * integrity. Completeness is valid configured metric weight / required role metric weight. Sample sufficiency uses saturating exponential based on balls faced, legal balls bowled or innings kept; all-rounders use harmonic mean of batting and bowling sufficiency. Integrity starts at 1 and applies documented anomaly deductions from a stable anomaly set (not once per poll). Matches played are context only.
Display: missing required component => UNRATED_ROLE_INCOMPLETE/null. Confidence <.20 => INSUFFICIENT_EVIDENCE/null headline. .20–.44 PROVISIONAL integer; .45–.74 MODERATE integer; >=.75 RATED one decimal. Component estimates may still be shown with warnings.

## Database migration plan
Add additive migrations only; preserve historical records.
- manual_performances: balls_bowled_legal INTEGER NULL; tracking flags for batting/bowling/fielding/keeping; source payload hash and schema version. Add innings_batted, dismissals, not_outs, innings_bowled and innings_kept only when a source can populate them; otherwise NULL.
- rating_benchmarks: profile key, format, tier, version, config JSONB, active flag and timestamps.
- player_ratings: player, format, role, model version, benchmark version, status, overall and component scores, confidence breakdown, explanation/warnings JSONB, input fingerprint and computed timestamp. Preserve historical snapshots.
- Prefer complete deduplicated match records for a format. Otherwise use explicitly verified career overrides. If both conflict, warn; never GREATEST or sum them.
- Back up Neon before migration. Do not retroactively classify legacy zeros as verified. Backfill legal balls only from validated notation. Include rollback/restore instructions.

## APIs
- GET /api/players/:id/rating?format=T20: latest snapshot, components, confidence, explanation and warnings.
- GET /api/ratings/benchmarks?format=T20: active profile metadata.
- POST /api/ratings/recompute: protected worker/admin endpoint, idempotent and rate-limited.
- Existing GET /api/teams/smart-generator/players should return snapshots and discipline strengths, not calculate ratings in browser.
Do not add unauthenticated recompute or benchmark mutation. Follow existing auth conventions; if none is secure, keep recompute worker-only.

## Worker integration
Worker marks affected player/format records dirty only after committed data changes. Use durable outbox/dirty-player table, not in-memory events. Recompute only when input fingerprint changes; bounded retries; do not mark partial live snapshots complete. Recompute failure must not roll back committed scoring sync; dirty work remains queued. Keep 5-second polling for sync, not full rating recalculation.

## Team generator
Effective balancing strength = confidence*rating + (1-confidence)*50. If role rating is null, neutral 50 is only a balancing prior; UI must still label the player UNRATED. Shrink batting and bowling discipline strengths independently. Enforce role-count difference <=1 where composition permits. Optimize total, batting, bowling, squad-size and strength-dispersion differences. Use deterministic seeded search. Show actual rating, confidence and effective strength separately; report infeasible parity.

## Tests and acceptance
Implement the 24 supplied scenarios plus: exact 20/50/80 logistic anchors both directions; invalid anchor config; overs 4.2=>26 and 4.6 rejected; legacy zero is suspect; career-vs-match conflict warns rather than GREATEST; repeated poll is idempotent; new player leaves existing ratings unchanged; model version creates auditable snapshot; incomplete all-rounder/keeper has null overall; no NaN/Infinity; deterministic team split.
Use the repository's established test runner (inspect scripts before adding dependencies). Run shadow calculations before UI/team-generator rollout.

## Rollout
1. Migration and canonical data contract. 2. Worker provenance hardening. 3. Pure engine and tests. 4. Shadow ratings and coach review of benchmark calibration. 5. Profile snapshot UI. 6. Team generator snapshot integration. 7. Monitor mismatch rate, unrated rate, confidence distribution and recompute lag.

## Acceptance criteria
Same input/model/config => same output; new player does not change existing ratings; missing never becomes verified zero; incomplete role disciplines never yield full rating; every snapshot includes provenance, confidence, benchmark version and diagnostics; Score Bug behavior unchanged; worker remains separately deployed; no production migration/deployment without approval and verified backup.