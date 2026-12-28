import { Router } from 'express';
import { pool } from '../config/db.js';
import { optimizeTwoTeams } from '../services/ai-team-generator/optimizer.js';
import { analyseTeams } from '../services/ai-team-generator/ai-analyst.js';

const router = Router();
const allowedFormats = new Set(['T10', 'T20', 'ODI', 'TEST', 'CUSTOM']);
const requestsByIp = new Map();

function allowRequest(ip) {
  const now = Date.now();
  if (requestsByIp.size > 1000) {
    for (const [key, value] of requestsByIp) {
      if (now - value.startedAt > 60_000) requestsByIp.delete(key);
    }
  }
  const entry = requestsByIp.get(ip);
  if (!entry || now - entry.startedAt > 60_000) {
    requestsByIp.set(ip, { startedAt: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= 10;
}

// POST /api/ai-teams/generate
// Read-only: retrieves player evidence, creates a mathematical allocation,
// then optionally asks Groq/OpenRouter for a structured analysis.
router.post('/generate', async (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  if (!allowRequest(ip)) {
    return res.status(429).json({ success: false, error: 'Too many generation requests. Please wait one minute.' });
  }

  const format = String(req.body?.format || 'T20').toUpperCase();
  if (!allowedFormats.has(format)) {
    return res.status(400).json({ success: false, error: 'Unsupported match format.' });
  }

  const requestedIds = Array.isArray(req.body?.playerIds)
    ? [...new Set(req.body.playerIds.map(String))]
    : null;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (requestedIds && requestedIds.some(id => !uuidPattern.test(id))) {
    return res.status(400).json({ success: false, error: 'One or more player IDs are invalid.' });
  }
  if (requestedIds && (requestedIds.length < 2 || requestedIds.length > 60)) {
    return res.status(400).json({ success: false, error: 'Select between 2 and 60 unique players.' });
  }

  try {
    const query = await pool.query(
      `SELECT
         p.id,
         p.full_name,
         p.primary_role,
         p.batting_style,
         p.bowling_style,
         COUNT(DISTINCT mp.match_id)::int AS appearances,
         COUNT(DISTINCT mp.match_id) FILTER (WHERE mp.batting_tracked = TRUE)::int AS batting_tracked_matches,
         SUM(mp.runs_scored) FILTER (WHERE mp.batting_tracked = TRUE) AS batting_runs,
         SUM(mp.balls_faced) FILTER (WHERE mp.batting_tracked = TRUE) AS batting_balls_faced,
         COUNT(DISTINCT mp.match_id) FILTER (WHERE mp.bowling_tracked = TRUE)::int AS bowling_tracked_matches,
         SUM(mp.wickets_taken) FILTER (WHERE mp.bowling_tracked = TRUE) AS bowling_wickets,
         SUM(mp.balls_bowled_legal) FILTER (WHERE mp.bowling_tracked = TRUE) AS bowling_legal_balls,
         SUM(mp.runs_conceded) FILTER (WHERE mp.bowling_tracked = TRUE) AS bowling_runs_conceded,
         COUNT(DISTINCT mp.match_id) FILTER (WHERE mp.fielding_tracked = TRUE)::int AS fielding_tracked_matches,
         SUM(COALESCE(mp.catches, 0) + COALESCE(mp.run_outs, 0)) FILTER (WHERE mp.fielding_tracked = TRUE) AS fielding_dismissals,
         COUNT(DISTINCT mp.match_id) FILTER (WHERE mp.keeping_tracked = TRUE)::int AS keeping_tracked_matches,
         SUM(mp.stumpings) FILTER (WHERE mp.keeping_tracked = TRUE) AS keeping_stumpings,
         latest.overall_rating AS official_rating,
         latest.confidence_score AS official_confidence,
         latest.rating_status AS official_rating_status
       FROM public.players p
       LEFT JOIN public.manual_performances mp
         ON mp.player_id = p.id
        AND EXISTS (
          SELECT 1 FROM public.matches mx
          WHERE mx.id = mp.match_id AND mx.match_format = $1 AND mx.status = 'COMPLETED'
        )
       LEFT JOIN LATERAL (
         SELECT pr.overall_rating, pr.confidence_score, pr.rating_status
         FROM public.player_ratings pr
         WHERE pr.player_id = p.id AND pr.format = $1
         ORDER BY pr.computed_at DESC
         LIMIT 1
       ) latest ON TRUE
       WHERE p.is_active = TRUE
         AND ($2::uuid[] IS NULL OR p.id = ANY($2::uuid[]))
       GROUP BY p.id, p.full_name, p.primary_role, p.batting_style, p.bowling_style,
                latest.overall_rating, latest.confidence_score, latest.rating_status
       ORDER BY p.full_name ASC`,
      [format, requestedIds]
    );

    if (requestedIds && query.rowCount !== requestedIds.length) {
      return res.status(400).json({ success: false, error: 'One or more selected players are missing or inactive.' });
    }
    if (query.rowCount < 2) {
      return res.status(400).json({ success: false, error: 'At least two active players are required.' });
    }

    const result = optimizeTwoTeams(query.rows);
    const ai = await analyseTeams(result, format);

    return res.json({
      success: true,
      mode: 'HYBRID_AI',
      format,
      generated_at: new Date().toISOString(),
      provider_status: ai,
      teamA: result.teamA,
      teamB: result.teamB,
      balance: result.balance,
      analysis: ai.analysis || null,
      message: ai.available
        ? 'Teams optimized and reviewed by AI.'
        : 'Teams optimized successfully. AI analysis is currently unavailable; the mathematical optimizer completed the allocation.'
    });
  } catch (error) {
    console.error('AI team generation error:', error);
    if (error.code === '42P01' || error.code === '42703') {
      return res.status(503).json({
        success: false,
        error: 'AI team generation requires BA-MACR evidence columns and rating tables. Verify migrations 005 and 006 are applied.'
      });
    }
    return res.status(500).json({ success: false, error: 'Could not generate teams. Please check the server logs.' });
  }
});

export default router;
