import { Router } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pool } from '../config/db.js';
import { calculatePlayerRating, DEFAULT_PROFILE, MODEL_VERSION } from '../services/rating/index.js';

const router = Router();

function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function authorizedWorker(req) {
  const expected = process.env.RATING_WORKER_SECRET;
  const supplied = req.get('x-rating-worker-secret') || '';
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

router.get('/benchmarks', (_req, res) => {
  res.json({
    success: true,
    modelVersion: MODEL_VERSION,
    profiles: [{ key: DEFAULT_PROFILE, format: 'T20', status: 'DRAFT_HEURISTIC' }]
  });
});

router.get('/players/:id', async (req, res) => {
  try {
    const format = String(req.query.format || 'T20').toUpperCase();
    const result = await pool.query(
      `SELECT * FROM player_ratings
       WHERE player_id = $1 AND format = $2
       ORDER BY computed_at DESC LIMIT 1`,
      [req.params.id, format]
    );
    if (!result.rowCount) return res.status(404).json({ success: false, error: 'No rating snapshot exists for this player and format yet.' });
    return res.json({ success: true, rating: result.rows[0] });
  } catch (error) {
    if (error.code === '42P01') return res.status(503).json({ success: false, error: 'Rating database migration has not been applied.' });
    console.error('Read player rating error:', error);
    return res.status(500).json({ success: false, error: 'Failed to retrieve player rating.' });
  }
});

router.post('/recompute/:id', async (req, res) => {
  if (!authorizedWorker(req)) return res.status(401).json({ success: false, error: 'Worker authorization required.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const playerResult = await client.query(
      'SELECT id, primary_role, career_total_runs, career_total_balls_faced, career_total_wickets, career_total_runs_conceded FROM players WHERE id = $1 FOR UPDATE',
      [req.params.id]
    );
    if (!playerResult.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Player not found.' }); }
    const p = playerResult.rows[0];
    const logs = await client.query(
      `SELECT
        COALESCE(SUM(runs_scored),0)::int AS runs,
        COALESCE(SUM(balls_faced),0)::int AS balls_faced,
        COALESCE(SUM(fours),0)::int AS fours,
        COALESCE(SUM(sixes),0)::int AS sixes,
        COALESCE(SUM(wickets_taken),0)::int AS wickets,
        SUM(balls_bowled_legal)::int AS balls_bowled_legal,
        SUM(runs_conceded)::int AS runs_conceded,
        SUM(innings_batted)::int AS innings_batted,
        SUM(dismissals)::int AS dismissals,
        BOOL_AND(batting_tracked) FILTER (WHERE batting_tracked IS NOT NULL) AS batting_tracked,
        BOOL_AND(bowling_tracked) FILTER (WHERE bowling_tracked IS NOT NULL) AS bowling_tracked,
        BOOL_OR(fielding_tracked) AS fielding_tracked,
        BOOL_OR(keeping_tracked) AS keeping_tracked,
        SUM(catches)::int AS catches, SUM(run_outs)::int AS run_outs,
        SUM(stumpings)::int AS stumpings, SUM(innings_kept)::int AS innings_kept,
        COUNT(*)::int AS record_count
       FROM manual_performances mp
       JOIN matches m ON m.id = mp.match_id
       WHERE mp.player_id = $1 AND m.match_format = 'T20'
       GROUP BY mp.player_id`,
      [p.id]
    );
    const row = logs.rows[0] || {};
    const trackedBat = row.batting_tracked === true;
    const trackedBowl = row.bowling_tracked === true;
    const input = {
      playerId: p.id, role: p.primary_role,
      runs: trackedBat ? row.runs : null,
      ballsFaced: trackedBat ? row.balls_faced : null,
      fours: trackedBat ? row.fours : null, sixes: trackedBat ? row.sixes : null,
      inningsBatted: trackedBat ? row.innings_batted : null,
      dismissals: trackedBat ? row.dismissals : null,
      ballsBowledLegal: trackedBowl ? row.balls_bowled_legal : null,
      wickets: trackedBowl ? row.wickets : null,
      runsConceded: trackedBowl ? row.runs_conceded : null,
      fieldingTracked: row.fielding_tracked === true,
      catches: row.catches, runOuts: row.run_outs, fieldingMatches: row.record_count,
      keepingTracked: row.keeping_tracked === true,
      keeperCatches: row.catches, stumpings: row.stumpings, inningsKept: row.innings_kept,
      coreDataSuspect: !trackedBat || !trackedBowl
    };
    const rating = calculatePlayerRating(input);
    const inputFingerprint = fingerprint({ input, modelVersion: MODEL_VERSION, profile: DEFAULT_PROFILE });
    const inserted = await client.query(
      `INSERT INTO player_ratings
       (player_id,format,role,model_version,benchmark_profile,rating_status,overall_rating,
        batting_score,bowling_score,fielding_score,wicketkeeping_score,confidence_score,
        confidence_band,explanation_json,warnings_json,input_fingerprint)
       VALUES ($1,'T20',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15)
       RETURNING *`,
      [p.id,p.primary_role,MODEL_VERSION,DEFAULT_PROFILE,rating.ratingStatus,rating.overallRating,
       rating.components.batting.score,rating.components.bowling.score,rating.components.fielding.score,
       rating.components.wicketkeeping.score,rating.confidence.score,rating.confidence.band,
       JSON.stringify(rating),JSON.stringify(rating.warnings),inputFingerprint]
    );
    await client.query('COMMIT');
    return res.json({ success: true, rating: inserted.rows[0], diagnostics: rating });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Recompute player rating error:', error);
    if (error.code === '42P01') return res.status(503).json({ success: false, error: 'Rating database migration has not been applied.' });
    return res.status(500).json({ success: false, error: 'Failed to compute player rating.' });
  } finally {
    client.release();
  }
});

export default router;
