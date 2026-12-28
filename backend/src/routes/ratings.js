import { Router } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pool } from '../config/db.js';
import { calculatePlayerRating, DEFAULT_PROFILE, MODEL_VERSION } from '../services/rating/index.js';

const router = Router();

function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function authorizedWorker(req) {
  const expected = process.env.RATING_WORKER_SECRET || '';
  const supplied = req.get('x-rating-worker-secret') || '';
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

router.get('/benchmarks', (_req, res) => res.json({
  success: true, modelVersion: MODEL_VERSION,
  profiles: [{ key: DEFAULT_PROFILE, format: 'T20', status: 'DRAFT_HEURISTIC' }]
}));

router.get('/leaderboard', async (req, res) => {
  try {
    const format = String(req.query.format || 'T20').toUpperCase();
    const role = req.query.role ? String(req.query.role).toUpperCase() : null;
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit || '100', 10) || 100));
    const result = await pool.query(
      `SELECT
          p.id AS player_id, p.full_name, p.player_code, p.primary_role,
          r.overall_rating, COALESCE(r.rating_status, 'NOT_CALCULATED') AS rating_status,
          COALESCE(r.confidence_score, 0)::numeric AS confidence_score,
          COALESCE(r.confidence_band, 'INSUFFICIENT') AS confidence_band,
          r.batting_score, r.bowling_score, r.fielding_score, r.wicketkeeping_score,
          r.model_version, r.benchmark_profile, r.computed_at,
          r.explanation_json, r.warnings_json
       FROM players p
       LEFT JOIN LATERAL (
         SELECT pr.*
         FROM player_ratings pr
         WHERE pr.player_id = p.id AND pr.format = $1
         ORDER BY pr.computed_at DESC, pr.id DESC
         LIMIT 1
       ) r ON TRUE
       WHERE p.is_active = TRUE
         AND ($2::text IS NULL OR COALESCE(r.role, p.primary_role) = $2)
       ORDER BY
         (r.overall_rating IS NOT NULL) DESC,
         r.overall_rating DESC NULLS LAST,
         p.full_name ASC
       LIMIT $3`,
      [format, role, limit]
    );
    const players = result.rows.map((row, index) => ({
      ...row,
      rank: row.overall_rating === null ? null : index + 1
    }));
    const ratedCount = players.filter(row => row.overall_rating !== null).length;
    return res.json({
      success: true, format, count: ratedCount,
      totalPlayers: players.length, ratedCount,
      unratedCount: players.length - ratedCount, players
    });
  } catch (error) {
    if (error.code === '42P01') return res.status(503).json({ success: false, error: 'Rating database migration has not been applied.' });
    console.error('Rating leaderboard error:', error);
    return res.status(500).json({ success: false, error: 'Failed to retrieve rating leaderboard.' });
  }
});

router.get('/players/:id', async (req, res) => {
  try {
    const format = String(req.query.format || 'T20').toUpperCase();
    const result = await pool.query(
      `SELECT * FROM player_ratings WHERE player_id = $1 AND format = $2
       ORDER BY computed_at DESC LIMIT 1`, [req.params.id, format]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, error: 'No rating snapshot exists for this player and format yet.' });
    return res.json({ success: true, rating: result.rows[0] });
  } catch (error) {
    if (error.code === '42P01') return res.status(503).json({ success: false, error: 'Rating database migration has not been applied.' });
    console.error('Read player rating error:', error);
    return res.status(500).json({ success: false, error: 'Failed to retrieve player rating.' });
  }
});

async function recomputePlayer(client, playerId, format) {
  const playerResult = await client.query(
    'SELECT id, primary_role FROM players WHERE id = $1 FOR UPDATE', [playerId]
  );
  if (!playerResult.rowCount) return null;
  const player = playerResult.rows[0];

  const logs = await client.query(
    `SELECT
       COUNT(*)::int AS record_count,
       SUM(runs_scored) FILTER (WHERE batting_tracked)::int AS runs,
       SUM(balls_faced) FILTER (WHERE batting_tracked)::int AS balls_faced,
       SUM(fours) FILTER (WHERE batting_tracked)::int AS fours,
       SUM(sixes) FILTER (WHERE batting_tracked)::int AS sixes,
       SUM(innings_batted) FILTER (WHERE batting_tracked)::int AS innings_batted,
       SUM(dismissals) FILTER (WHERE batting_tracked)::int AS dismissals,
       BOOL_AND(batting_tracked) AS batting_complete,
       SUM(balls_bowled_legal) FILTER (WHERE bowling_tracked)::int AS balls_bowled_legal,
       SUM(wickets_taken) FILTER (WHERE bowling_tracked)::int AS wickets,
       SUM(runs_conceded) FILTER (WHERE bowling_tracked)::int AS runs_conceded,
       BOOL_AND(bowling_tracked) AS bowling_complete,
       BOOL_AND(fielding_tracked) AS fielding_complete,
       SUM(catches) FILTER (WHERE fielding_tracked)::int AS catches,
       SUM(run_outs) FILTER (WHERE fielding_tracked)::int AS run_outs,
       BOOL_AND(keeping_tracked) AS keeping_complete,
       SUM(stumpings) FILTER (WHERE keeping_tracked)::int AS stumpings,
       SUM(innings_kept) FILTER (WHERE keeping_tracked)::int AS innings_kept,
       COALESCE(jsonb_agg(mp.batting_innings_scores) FILTER (WHERE mp.batting_innings_scores IS NOT NULL), '[]'::jsonb) AS innings_scores,
       COALESCE(jsonb_agg(mp.bowling_spells) FILTER (WHERE mp.bowling_spells IS NOT NULL), '[]'::jsonb) AS bowling_spells
     FROM manual_performances mp
     JOIN matches m ON m.id = mp.match_id
     WHERE mp.player_id = $1 AND m.match_format = $2`,
    [playerId, format]
  );
  const row = logs.rows[0] || {};
  const role = String(player.primary_role || '').toUpperCase();
  const needsBat = ['BATTER', 'ALL_ROUNDER', 'WICKET_KEEPER'].includes(role);
  const needsBowl = ['BOWLER', 'ALL_ROUNDER'].includes(role);
  const trackedBat = row.record_count > 0 && row.batting_complete === true;
  const trackedBowl = row.record_count > 0 && row.bowling_complete === true;
  const input = {
    playerId: player.id, role,
    runs: needsBat && trackedBat ? row.runs : null,
    ballsFaced: needsBat && trackedBat ? row.balls_faced : null,
    fours: needsBat && trackedBat ? row.fours : null,
    sixes: needsBat && trackedBat ? row.sixes : null,
    inningsBatted: needsBat && trackedBat ? row.innings_batted : null,
    dismissals: needsBat && trackedBat ? row.dismissals : null,
    inningsScores: needsBat && trackedBat ? row.innings_scores.flat(Infinity).map(Number).filter(Number.isFinite) : [],
    ballsBowledLegal: needsBowl && trackedBowl ? row.balls_bowled_legal : null,
    wickets: needsBowl && trackedBowl ? row.wickets : null,
    runsConceded: needsBowl && trackedBowl ? row.runs_conceded : null,
    bowlingSpells: needsBowl && trackedBowl ? row.bowling_spells.flat(Infinity) : [],
    fieldingTracked: row.record_count > 0 && row.fielding_complete === true,
    catches: row.catches, runOuts: row.run_outs, fieldingMatches: row.record_count,
    keepingTracked: role === 'WICKET_KEEPER' && row.record_count > 0 && row.keeping_complete === true,
    keeperCatches: row.catches, stumpings: row.stumpings, inningsKept: row.innings_kept,
    coreDataSuspect: (needsBat && !trackedBat) || (needsBowl && !trackedBowl)
  };

  const rating = calculatePlayerRating(input);
  const inputFingerprint = fingerprint({ input, modelVersion: MODEL_VERSION, profile: DEFAULT_PROFILE, format });
  const inserted = await client.query(
    `INSERT INTO player_ratings
      (player_id,format,role,model_version,benchmark_profile,rating_status,overall_rating,
       batting_score,bowling_score,fielding_score,wicketkeeping_score,confidence_score,
       confidence_band,explanation_json,warnings_json,input_fingerprint)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16)
     ON CONFLICT (player_id,format,model_version,input_fingerprint) DO NOTHING
     RETURNING *`,
    [player.id,format,role,MODEL_VERSION,DEFAULT_PROFILE,rating.ratingStatus,rating.overallRating,
     rating.components.batting.score,rating.components.bowling.score,rating.components.fielding.score,
     rating.components.wicketkeeping.score,rating.confidence.score,rating.confidence.band,
     JSON.stringify(rating),JSON.stringify(rating.warnings),inputFingerprint]
  );
  if (inserted.rowCount) return { snapshot: inserted.rows[0], diagnostics: rating };
  const existing = await client.query(
    `SELECT * FROM player_ratings WHERE player_id=$1 AND format=$2
     AND model_version=$3 AND input_fingerprint=$4`,
    [player.id,format,MODEL_VERSION,inputFingerprint]
  );
  return { snapshot: existing.rows[0], diagnostics: rating, unchanged: true };
}

router.post('/recompute/:id', async (req, res) => {
  if (!authorizedWorker(req)) return res.status(401).json({ success: false, error: 'Worker authorization required.' });
  const format = String(req.body?.format || 'T20').toUpperCase();
  if (format !== 'T20') return res.status(400).json({ success: false, error: 'BA-MACR benchmark profile is currently configured for T20 only.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await recomputePlayer(client, req.params.id, format);
    if (!result) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Player not found.' }); }
    await client.query('DELETE FROM rating_recompute_queue WHERE player_id=$1 AND format=$2', [req.params.id, format]);
    await client.query('COMMIT');
    return res.json({ success: true, rating: result.snapshot, diagnostics: result.diagnostics, unchanged: Boolean(result.unchanged) });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Recompute player rating error:', error);
    if (error.code === '42P01') return res.status(503).json({ success: false, error: 'Rating database migration has not been applied.' });
    return res.status(500).json({ success: false, error: 'Failed to compute player rating.' });
  } finally { client.release(); }
});

// Historical backfill: recalculates each player from every stored performance in the selected format.
// It is worker-secret protected and idempotent; it never changes source performance rows.
router.post('/recompute-all', async (req, res) => {
  if (!authorizedWorker(req)) return res.status(401).json({ success: false, error: 'Worker authorization required.' });
  const format = String(req.body?.format || 'T20').toUpperCase();
  if (format !== 'T20') return res.status(400).json({ success: false, error: 'BA-MACR benchmark profile is currently configured for T20 only.' });
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.body?.limit || '50', 10) || 50));
  const afterId = req.body?.afterId ? String(req.body.afterId) : null;
  const results = { processed: 0, rated: 0, unrated: 0, failed: 0, unchanged: 0, failedPlayerIds: [] };
  let nextCursor = null;
  try {
    const players = await pool.query(
      `SELECT id FROM players
       WHERE ($1::uuid IS NULL OR id > $1::uuid)
       ORDER BY id
       LIMIT $2`,
      [afterId, limit]
    );
    for (const player of players.rows) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await recomputePlayer(client, player.id, format);
        await client.query('DELETE FROM rating_recompute_queue WHERE player_id=$1 AND format=$2', [player.id, format]);
        await client.query('COMMIT');
        results.processed++;
        if (result?.snapshot?.overall_rating !== null && result?.snapshot?.overall_rating !== undefined) results.rated++;
        else results.unrated++;
        if (result?.unchanged) results.unchanged++;
        nextCursor = player.id;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        results.failed++;
        results.failedPlayerIds.push(player.id);
        console.error('Historical rating backfill failure for player:', player.id, error.message);
        nextCursor = player.id;
      } finally {
        client.release();
      }
    }
    const hasMore = players.rows.length === limit;
    return res.json({
      success: results.failed === 0, format, ...results,
      hasMore, nextCursor: hasMore ? nextCursor : null
    });
  } catch (error) {
    console.error('Historical rating backfill error:', error);
    return res.status(500).json({ success: false, error: 'Historical rating backfill failed.' });
  }
});

export default router;
