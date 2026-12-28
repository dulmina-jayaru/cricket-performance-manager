import { Router } from 'express';
import { pool } from '../config/db.js';
import { rateAllPlayers } from '../services/rating/player-rating.js';
import { fetchActivePlayersWithStats, normalizeFormat } from '../services/rating/player-stats-query.js';
import { buildBalancedTeams } from '../services/team-balancer/balance-teams.js';

const router = Router();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// GET /api/teams
// Get all teams with their assigned players
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        t.id,
        t.name,
        t.short_name,
        t.description,
        t.is_active,
        COUNT(p.id)::int AS player_count,
        COALESCE(
          json_agg(
            json_build_object(
              'id', p.id,
              'full_name', p.full_name,
              'player_code', p.player_code,
              'primary_role', p.primary_role,
              'batting_style', p.batting_style
            )
          ) FILTER (WHERE p.id IS NOT NULL),
          '[]'::json
        ) AS players
      FROM teams t
      LEFT JOIN team_members tm ON tm.team_id = t.id
      LEFT JOIN players p
        ON p.id = tm.player_id
        AND p.is_active = TRUE
      GROUP BY t.id
      ORDER BY t.created_at ASC
    `);

    res.json({
      success: true,
      count: result.rowCount,
      teams: result.rows
    });
  } catch (error) {
    console.error('Get teams error:', error.message);
    res.status(500).json({ error: 'Failed to retrieve teams' });
  }
});

// POST /api/teams/balanced
// Rate all active players against the full database and split into two skill-balanced teams
router.post('/balanced', async (req, res) => {
  try {
    const format = normalizeFormat(req.body?.format || 'ALL');
    if (!format) {
      return res.status(400).json({
        success: false,
        error: 'Unsupported format. Use ALL, T10, T20, ODI, TEST, or CUSTOM.'
      });
    }

    const playerIds = Array.isArray(req.body?.playerIds)
      ? [...new Set(req.body.playerIds.map(String))]
      : null;

    if (playerIds && (playerIds.length < 2 || playerIds.length > 60 || playerIds.some((id) => !UUID_REGEX.test(id)))) {
      return res.status(400).json({
        success: false,
        error: 'Select between 2 and 60 valid unique player IDs.'
      });
    }

    // Always compute ratings against the entire active database first
    const allRawPlayers = await fetchActivePlayersWithStats(format);
    const rated = rateAllPlayers(allRawPlayers);

    let poolToBalance = rated.players;
    if (playerIds) {
      const idSet = new Set(playerIds);
      poolToBalance = rated.players.filter((p) => idSet.has(p.player_id));
      if (poolToBalance.length !== playerIds.length) {
        return res.status(400).json({
          success: false,
          error: 'One or more selected players were not found or are inactive.'
        });
      }
    }

    if (poolToBalance.length < 2) {
      return res.status(400).json({
        success: false,
        error: 'At least two active players are required to generate balanced teams.'
      });
    }

    const lockedTeamA = Array.isArray(req.body?.lockedTeamA)
      ? [...new Set(req.body.lockedTeamA.map(String))]
      : [];
    const lockedTeamB = Array.isArray(req.body?.lockedTeamB)
      ? [...new Set(req.body.lockedTeamB.map(String))]
      : [];

    if (
      lockedTeamA.some((id) => !UUID_REGEX.test(id)) ||
      lockedTeamB.some((id) => !UUID_REGEX.test(id))
    ) {
      return res.status(400).json({
        success: false,
        error: 'Locked player IDs must be valid UUIDs.'
      });
    }

    const lockedASet = new Set(lockedTeamA);
    if (lockedTeamB.some((id) => lockedASet.has(id))) {
      return res.status(400).json({
        success: false,
        error: 'A player cannot be locked to both Team A and Team B.'
      });
    }

    const maxLocksPerTeam = Math.ceil(poolToBalance.length / 2);
    if (lockedTeamA.length > maxLocksPerTeam || lockedTeamB.length > maxLocksPerTeam) {
      return res.status(400).json({
        success: false,
        error: `Cannot pin more than ${maxLocksPerTeam} players to a single team.`
      });
    }

    const balanced = buildBalancedTeams(poolToBalance, { lockedTeamA, lockedTeamB });

    return res.json({
      success: true,
      format,
      model_version: rated.model_version,
      generated_at: new Date().toISOString(),
      database_summary: rated.database_summary,
      players: poolToBalance,
      teamA: balanced.teamA,
      teamB: balanced.teamB,
      balance: balanced.balance
    });
  } catch (error) {
    console.error('Balanced team generation error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to generate balanced teams.'
    });
  }
});

// POST /api/teams/:teamId/players
// Assign a player to a team
router.post('/:teamId/players', async (req, res) => {
  try {
    const { teamId } = req.params;
    const { player_id } = req.body;

    if (!player_id) {
      return res.status(400).json({
        error: 'Player ID is required'
      });
    }

    const team = await pool.query(
      'SELECT id FROM teams WHERE id = $1 AND is_active = TRUE',
      [teamId]
    );

    if (!team.rowCount) {
      return res.status(404).json({ error: 'Team not found' });
    }

    const player = await pool.query(
      'SELECT id FROM players WHERE id = $1 AND is_active = TRUE',
      [player_id]
    );

    if (!player.rowCount) {
      return res.status(404).json({ error: 'Active player not found' });
    }

    const result = await pool.query(
      `INSERT INTO team_members (team_id, player_id)
       VALUES ($1, $2)
       RETURNING *`,
      [teamId, player_id]
    );

    res.status(201).json({
      success: true,
      message: 'Player assigned successfully',
      membership: result.rows[0]
    });
  } catch (error) {
    console.error('Assign player error:', error.message);

    if (error.code === '23505') {
      return res.status(409).json({
        error: 'This player is already assigned to a team'
      });
    }

    if (error.code === '23503') {
      return res.status(400).json({
        error: 'Invalid team or player ID'
      });
    }

    res.status(500).json({ error: 'Failed to assign player' });
  }
});

// GET /api/teams/smart-generator/players
// Get active players with their overall career performance
router.get('/smart-generator/players', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        p.id,
        p.full_name,
        p.player_code,
        p.primary_role,
        p.batting_style,
        p.bowling_style,
        COALESCE(p.career_matches_played, COUNT(mp.id)::INTEGER) AS matches_played,
        COALESCE(p.career_total_runs, COALESCE(SUM(mp.runs_scored), 0)::INTEGER) AS total_runs,
        COALESCE(p.career_total_balls_faced, COALESCE(SUM(mp.balls_faced), 0)::INTEGER) AS total_balls_faced,
        COALESCE(p.career_total_fours, COALESCE(SUM(mp.fours), 0)::INTEGER) AS total_fours,
        COALESCE(p.career_total_sixes, COALESCE(SUM(mp.sixes), 0)::INTEGER) AS total_sixes,
        COALESCE(p.career_total_wickets, COALESCE(SUM(mp.wickets_taken), 0)::INTEGER) AS total_wickets,
        COALESCE(p.career_total_runs_conceded, COALESCE(SUM(mp.runs_conceded), 0)::INTEGER) AS total_runs_conceded,
        COALESCE(SUM(
          FLOOR(COALESCE(mp.overs_bowled, 0)) * 6 +
          ROUND((COALESCE(mp.overs_bowled, 0) - FLOOR(COALESCE(mp.overs_bowled, 0))) * 10)
        ), 0)::INTEGER AS total_balls_bowled,
        COALESCE(p.career_total_catches, COALESCE(SUM(mp.catches), 0)::INTEGER) AS total_catches,
        COALESCE(p.career_total_run_outs, COALESCE(SUM(mp.run_outs), 0)::INTEGER) AS total_run_outs,
        COALESCE(p.career_total_stumpings, COALESCE(SUM(mp.stumpings), 0)::INTEGER) AS total_stumpings,
        COALESCE(
          p.career_strike_rate,
          CASE
            WHEN COALESCE(SUM(mp.balls_faced), 0) > 0
            THEN ROUND(SUM(mp.runs_scored)::NUMERIC * 100 / SUM(mp.balls_faced), 2)
            ELSE 0
          END
        ) AS strike_rate,
        CASE
          WHEN COALESCE(SUM(mp.overs_bowled), 0) > 0
          THEN ROUND(SUM(mp.runs_conceded)::NUMERIC / SUM(mp.overs_bowled), 2)
          ELSE 0
        END AS bowling_economy
      FROM public.players p
      LEFT JOIN public.manual_performances mp
        ON mp.player_id = p.id
      WHERE p.is_active = TRUE
      GROUP BY p.id
      ORDER BY p.full_name ASC
    `);

    res.json({
      success: true,
      count: result.rowCount,
      players: result.rows
    });
  } catch (error) {
    console.error('Smart generator players error:', error.message);

    res.status(500).json({
      error: 'Failed to retrieve player performance data'
    });
  }
});

// DELETE /api/teams/:teamId/players/:playerId
// Remove a player from a team
router.delete('/:teamId/players/:playerId', async (req, res) => {
  try {
    const { teamId, playerId } = req.params;

    const result = await pool.query(
      `DELETE FROM team_members
       WHERE team_id = $1 AND player_id = $2
       RETURNING *`,
      [teamId, playerId]
    );

    if (!result.rowCount) {
      return res.status(404).json({
        error: 'Player assignment not found'
      });
    }

    res.json({
      success: true,
      message: 'Player removed from team successfully'
    });
  } catch (error) {
    console.error('Remove player error:', error.message);
    res.status(500).json({
      error: 'Failed to remove player from team'
    });
  }
});

export default router;
