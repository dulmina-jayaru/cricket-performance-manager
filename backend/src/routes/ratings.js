import { Router } from 'express';
import { rateAllPlayers, RATING_MODEL_VERSION, ROLE_WEIGHTS } from '../services/rating/player-rating.js';
import { fetchActivePlayersWithStats, normalizeFormat } from '../services/rating/player-stats-query.js';

const router = Router();

// GET /api/ratings/model
// Returns the transparent formula metadata and role weights.
router.get('/model', (_req, res) => {
  return res.json({
    success: true,
    model_version: RATING_MODEL_VERSION,
    role_weights: ROLE_WEIGHTS,
    description:
      'Database-relative 0-100 rating comparing each player\'s smoothed runs, wickets, and fielding per match against all active players in the database.'
  });
});

// GET /api/ratings/leaderboard?format=ALL&role=&limit=100
router.get('/leaderboard', async (req, res) => {
  try {
    const format = normalizeFormat(req.query.format || 'ALL');
    if (!format) {
      return res.status(400).json({
        success: false,
        error: 'Unsupported format. Use ALL, T10, T20, ODI, TEST, or CUSTOM.'
      });
    }

    const roleFilter = req.query.role ? String(req.query.role).trim().toUpperCase() : null;
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit || '100', 10) || 100));

    // Always rate across the full active database first so every score is database-relative
    const rawPlayers = await fetchActivePlayersWithStats(format);
    const rated = rateAllPlayers(rawPlayers);

    let players = rated.players;
    if (roleFilter) {
      players = players
        .filter((p) => p.primary_role === roleFilter)
        .map((p, index) => ({ ...p, role_rank: index + 1 }));
    }

    const sliced = players.slice(0, limit);

    return res.json({
      success: true,
      format,
      role: roleFilter,
      model_version: rated.model_version,
      database_summary: rated.database_summary,
      count: sliced.length,
      total_players: players.length,
      players: sliced
    });
  } catch (error) {
    console.error('Rating leaderboard error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to calculate player ratings.'
    });
  }
});

// GET /api/ratings/players/:id?format=ALL
router.get('/players/:id', async (req, res) => {
  try {
    const format = normalizeFormat(req.query.format || 'ALL');
    if (!format) {
      return res.status(400).json({
        success: false,
        error: 'Unsupported format. Use ALL, T10, T20, ODI, TEST, or CUSTOM.'
      });
    }

    const rawPlayers = await fetchActivePlayersWithStats(format);
    const rated = rateAllPlayers(rawPlayers);
    const playerRating = rated.players.find((p) => p.player_id === String(req.params.id));

    if (!playerRating) {
      return res.status(404).json({
        success: false,
        error: 'Active player not found.'
      });
    }

    return res.json({
      success: true,
      format,
      model_version: rated.model_version,
      database_summary: rated.database_summary,
      rating: playerRating
    });
  } catch (error) {
    console.error('Read player rating error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to calculate player rating.'
    });
  }
});

export default router;
