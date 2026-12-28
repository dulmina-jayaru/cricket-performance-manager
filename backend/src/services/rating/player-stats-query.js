import { pool } from '../../config/db.js';

export const SUPPORTED_FORMATS = new Set(['ALL', 'T10', 'T20', 'ODI', 'TEST', 'CUSTOM']);

export function normalizeFormat(rawFormat = 'ALL') {
  const value = String(rawFormat || 'ALL').trim().toUpperCase();
  return SUPPORTED_FORMATS.has(value) ? value : null;
}

/**
 * Loads all active players with their aggregated performance statistics.
 *
 * - When format === 'ALL': uses career profile overrides when set, otherwise
 *   aggregates all rows in manual_performances (consistent with /api/performances/player/:id/stats).
 * - When a specific format ('T10', 'T20', 'ODI', 'TEST', 'CUSTOM') is requested:
 *   aggregates manual_performances joined with matches matching that format.
 */
export async function fetchActivePlayersWithStats(format = 'ALL') {
  const normalizedFormat = normalizeFormat(format);
  if (!normalizedFormat) {
    throw new Error(`Unsupported match format: ${format}`);
  }

  if (normalizedFormat === 'ALL') {
    const result = await pool.query(`
      SELECT
        p.id,
        p.full_name,
        p.player_code,
        p.primary_role,
        p.batting_style,
        p.bowling_style,
        COALESCE(p.career_matches_played, a.matches_played)::INTEGER AS matches_played,
        COALESCE(p.career_total_runs, a.total_runs)::INTEGER AS total_runs,
        COALESCE(p.career_total_balls_faced, a.total_balls_faced)::INTEGER AS total_balls_faced,
        COALESCE(p.career_total_wickets, a.total_wickets)::INTEGER AS total_wickets,
        COALESCE(p.career_total_runs_conceded, a.total_runs_conceded)::INTEGER AS total_runs_conceded,
        COALESCE(p.career_total_catches, a.total_catches)::INTEGER AS total_catches,
        COALESCE(p.career_total_run_outs, a.total_run_outs)::INTEGER AS total_run_outs,
        COALESCE(p.career_total_stumpings, a.total_stumpings)::INTEGER AS total_stumpings
      FROM public.players p
      CROSS JOIN LATERAL (
        SELECT
          COUNT(*)::INTEGER AS matches_played,
          COALESCE(SUM(runs_scored), 0)::INTEGER AS total_runs,
          COALESCE(SUM(balls_faced), 0)::INTEGER AS total_balls_faced,
          COALESCE(SUM(wickets_taken), 0)::INTEGER AS total_wickets,
          COALESCE(SUM(runs_conceded), 0)::INTEGER AS total_runs_conceded,
          COALESCE(SUM(catches), 0)::INTEGER AS total_catches,
          COALESCE(SUM(run_outs), 0)::INTEGER AS total_run_outs,
          COALESCE(SUM(stumpings), 0)::INTEGER AS total_stumpings
        FROM public.manual_performances mp
        WHERE mp.player_id = p.id
      ) a
      WHERE p.is_active = TRUE
      ORDER BY p.full_name ASC
    `);
    return result.rows;
  }

  const result = await pool.query(
    `
      SELECT
        p.id,
        p.full_name,
        p.player_code,
        p.primary_role,
        p.batting_style,
        p.bowling_style,
        COUNT(mp.id)::INTEGER AS matches_played,
        COALESCE(SUM(mp.runs_scored), 0)::INTEGER AS total_runs,
        COALESCE(SUM(mp.balls_faced), 0)::INTEGER AS total_balls_faced,
        COALESCE(SUM(mp.wickets_taken), 0)::INTEGER AS total_wickets,
        COALESCE(SUM(mp.runs_conceded), 0)::INTEGER AS total_runs_conceded,
        COALESCE(SUM(mp.catches), 0)::INTEGER AS total_catches,
        COALESCE(SUM(mp.run_outs), 0)::INTEGER AS total_run_outs,
        COALESCE(SUM(mp.stumpings), 0)::INTEGER AS total_stumpings
      FROM public.players p
      LEFT JOIN public.manual_performances mp
        ON mp.player_id = p.id
        AND EXISTS (
          SELECT 1
          FROM public.matches m
          WHERE m.id = mp.match_id
            AND m.match_format = $1
        )
      WHERE p.is_active = TRUE
      GROUP BY p.id
      ORDER BY p.full_name ASC
    `,
    [normalizedFormat]
  );

  return result.rows;
}
