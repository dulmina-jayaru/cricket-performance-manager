# BA-MACR deployment and operations

## Scope
The Cricket Score Bug repository and deployment are read-only dependencies. This implementation changes only the Player Manager and its separate sync worker.

## Current rating coverage
- The active benchmark profile is `T20_CLUB_DRAFT` (model version `1.0.0`).
- It is explicitly a draft heuristic, not a scientifically validated ranking model.
- T10, ODI and custom formats are not rated until format-specific benchmark profiles are defined and tested.
- Unknown, incomplete or unverified legacy values are not converted into verified zeroes.
- All-rounders require both batting and bowling evidence. Wicketkeepers require batting and verified keeping evidence.
- The scorecard adapter can only use fields actually returned by the existing Score Bug API. It does not reconstruct unavailable dismissals, keeper innings or per-over bowling spells.

## Database migration order
Apply these migrations to the existing Neon database, in order, after taking a backup:
1. `005_ba_macr_rating_system.sql`
2. `006_ba_macr_operational_hardening.sql`

Both are additive. Migration 005 adds rating/provenance columns and the snapshot tables. Migration 006 adds the durable recompute queue and source provenance fields. Do not mark old records as tracked merely because legacy columns contain zero.

## Player Manager backend environment
Set `RATING_WORKER_SECRET` in the Player Manager backend environment to a new long random secret. Do not put it in frontend files or commit it.

The worker calls the API origin (without a trailing `/api` path), for example:
`RATING_MANAGER_API_BASE_URL=https://cricket-performance-manager.vercel.app`

Confirm this is the same public origin that serves `/api/ratings` in the deployed environment.

## Sync worker environment
Set:
- `RATING_MANAGER_API_BASE_URL` to the Player Manager API origin (no `/api` suffix).
- `RATING_WORKER_SECRET` to exactly the same secret configured on the backend.
- Keep the existing Score Bug API credentials in the worker's private environment only.

The worker writes the performance snapshot and recompute queue in one database transaction. After commit, it calls the protected rating endpoint. If the callback fails, the queue row remains; subsequent polling re-queues and retries it. Rating failure never rolls back imported scorecard data.

## Verification
Player Manager backend:
```bash
cd backend
npm install
npm test
node --check src/routes/ratings.js
node --check src/server.js
```

Sync worker:
```bash
npm install
npm test
npm run check
```

API checks after deployment:
- `GET /api/ratings/benchmarks`
- `GET /api/ratings/leaderboard?format=T20`
- `GET /api/ratings/players/{playerId}?format=T20`

The recompute endpoint is worker-secret protected; do not expose the secret to a browser. The worker should call it automatically for changed T20 performance records.

## Rollout
1. Back up Neon.
2. Deploy the Player Manager backend and apply migrations 005 then 006.
3. Configure the backend secret and verify the ratings routes.
4. Deploy the worker branch and configure the same secret plus manager API origin.
5. Confirm the worker logs successful rating callbacks and check the queue is draining.
6. Review several player profiles and the leaderboard. Investigate warnings and low confidence before using ratings for selection.
7. Only then enable ratings as an input to the team generator.

## Important limitation
The existing live feed is not a full historical delivery archive. This system rates only what it can verify from available snapshots. Missing batting dismissals may result in a clearly warned runs-per-innings proxy, not an official batting average. Missing fielding/keeping evidence remains unavailable. Do not manually upgrade a provisional or unrated result to a confirmed rating.
