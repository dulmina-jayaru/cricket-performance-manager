/**
 * Database-Relative Cricket Player Rating Engine (db-relative-v2)
 *
 * Computes a simple, transparent 0-100 rating for every player by comparing
 * their runs, wickets, and fielding contributions against the entire database
 * of active players.
 *
 * Formula (for each player i with m_i matches):
 *   1. Database baseline (pooled median across players with matches > 0):
 *        r_prior = median(runs_j / m_j)
 *        w_prior = median(wickets_j / m_j)
 *        f_prior = median(fielding_j / m_j)
 *      where fielding = catches + run_outs + stumpings.
 *      Using the median (rather than the skew-sensitive mean) ensures untested
 *      0-match players never outrank players who have actually contributed.
 *
 *   2. Empirical-Bayes smoothed per-match rates (prior k = 2 matches):
 *        r_adj(i) = (runs_i + k * r_prior) / (m_i + k)
 *        w_adj(i) = (wickets_i + k * w_prior) / (m_i + k)
 *        f_adj(i) = (fielding_i + k * f_prior) / (m_i + k)
 *
 *   3. Database-relative Min-Max scaling (0 to 100):
 *        score(x_i) = 100 * (x_i - x_min) / (x_max - x_min)
 *      If all players have the same adjusted rate, score = 50.
 *      If a metric has zero total across the entire database, it is marked
 *      inactive and its weight is redistributed across active metrics.
 *
 *   4. Role-weighted overall rating (0 to 100):
 *        BATTER:        75% batting, 15% bowling, 10% fielding
 *        BOWLER:        15% batting, 75% bowling, 10% fielding
 *        ALL_ROUNDER:   45% batting, 45% bowling, 10% fielding
 *        WICKET_KEEPER: 65% batting,  5% bowling, 30% fielding
 */

export const RATING_MODEL_VERSION = 'db-relative-v2';

export const DEFAULT_SMOOTHING_MATCHES = 3;

export const ROLE_WEIGHTS = Object.freeze({
  BATTER: { batting: 0.75, bowling: 0.15, fielding: 0.10 },
  BOWLER: { batting: 0.15, bowling: 0.75, fielding: 0.10 },
  ALL_ROUNDER: { batting: 0.45, bowling: 0.45, fielding: 0.10 },
  WICKET_KEEPER: { batting: 0.65, bowling: 0.05, fielding: 0.30 },
  DEFAULT: { batting: 0.45, bowling: 0.45, fielding: 0.10 }
});

function nonNegativeNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function normalizeRole(role) {
  const key = String(role || 'ALL_ROUNDER').trim().toUpperCase();
  return ROLE_WEIGHTS[key] ? key : 'ALL_ROUNDER';
}

function medianOf(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function minMaxScore(value, min, max) {
  const span = max - min;
  if (span <= 1e-12) return 50;
  return Math.max(0, Math.min(100, ((value - min) / span) * 100));
}

/**
 * Rates all players relative to the full player pool provided.
 *
 * @param {Array<Object>} rawPlayers - Active players with aggregated stats from the DB.
 * @param {Object} [options]
 * @param {number} [options.smoothingMatches=2] - Prior matches k for Bayesian rate smoothing.
 * @returns {{ model_version: string, smoothing_matches: number, database_summary: Object, players: Array<Object> }}
 */
export function rateAllPlayers(rawPlayers = [], options = {}) {
  const k = Math.max(0, Number.isFinite(Number(options.smoothingMatches))
    ? Number(options.smoothingMatches)
    : DEFAULT_SMOOTHING_MATCHES);

  if (!Array.isArray(rawPlayers) || rawPlayers.length === 0) {
    return {
      model_version: RATING_MODEL_VERSION,
      smoothing_matches: k,
      database_summary: {
        total_players: 0,
        rated_players: 0,
        provisional_players: 0,
        avg_runs_per_match: 0,
        avg_wickets_per_match: 0,
        avg_fielding_per_match: 0,
        median_runs_per_match: 0,
        median_wickets_per_match: 0,
        median_fielding_per_match: 0,
        active_components: []
      },
      players: []
    };
  }

  // Step 1: Normalize raw player stats
  const normalized = rawPlayers.map((row) => {
    const rawMatches = nonNegativeNumber(row.matches_played);
    const totalRuns = nonNegativeNumber(row.total_runs);
    const totalWickets = nonNegativeNumber(row.total_wickets);
    const totalCatches = nonNegativeNumber(row.total_catches);
    const totalRunOuts = nonNegativeNumber(row.total_run_outs);
    const totalStumpings = nonNegativeNumber(row.total_stumpings);
    const totalFielding = totalCatches + totalRunOuts + totalStumpings;

    const hasPerformance = rawMatches > 0 || totalRuns > 0 || totalWickets > 0 || totalFielding > 0;
    const effectiveMatches = rawMatches > 0 ? rawMatches : (hasPerformance ? 1 : 0);

    return {
      id: String(row.id ?? row.player_id ?? ''),
      player_id: String(row.id ?? row.player_id ?? ''),
      full_name: String(row.full_name || 'Unknown Player'),
      player_code: row.player_code ?? null,
      primary_role: normalizeRole(row.primary_role),
      batting_style: row.batting_style ?? null,
      bowling_style: row.bowling_style ?? null,
      has_performance: hasPerformance,
      matches_played: effectiveMatches,
      total_runs: totalRuns,
      total_wickets: totalWickets,
      total_catches: totalCatches,
      total_run_outs: totalRunOuts,
      total_stumpings: totalStumpings,
      total_fielding: totalFielding
    };
  });

  // Step 2: Compute pooled averages (for reporting) and database medians (for robust smoothing prior)
  const totals = normalized.reduce(
    (acc, p) => {
      acc.matches += p.matches_played;
      acc.runs += p.total_runs;
      acc.wickets += p.total_wickets;
      acc.fielding += p.total_fielding;
      return acc;
    },
    { matches: 0, runs: 0, wickets: 0, fielding: 0 }
  );

  const dbAvgRuns = totals.matches > 0 ? totals.runs / totals.matches : 0;
  const dbAvgWickets = totals.matches > 0 ? totals.wickets / totals.matches : 0;
  const dbAvgFielding = totals.matches > 0 ? totals.fielding / totals.matches : 0;

  const activePlayed = normalized.filter((p) => p.matches_played > 0);
  const dbMedianRuns = medianOf(activePlayed.map((p) => p.total_runs / p.matches_played));
  const dbMedianWickets = medianOf(activePlayed.map((p) => p.total_wickets / p.matches_played));
  const dbMedianFielding = medianOf(activePlayed.map((p) => p.total_fielding / p.matches_played));

  // Conservative baseline: lower of database median and mean (falls back to half-mean if median is 0)
  const priorRuns = dbMedianRuns > 0 ? Math.min(dbMedianRuns, dbAvgRuns) : dbAvgRuns * 0.5;
  const priorWickets = dbMedianWickets > 0 ? Math.min(dbMedianWickets, dbAvgWickets) : dbAvgWickets * 0.5;
  const priorFielding = dbMedianFielding > 0 ? Math.min(dbMedianFielding, dbAvgFielding) : dbAvgFielding * 0.5;

  const hasBattingData = totals.runs > 0;
  const hasBowlingData = totals.wickets > 0;
  const hasFieldingData = totals.fielding > 0;

  // Step 3: Compute Empirical-Bayes smoothed per-match rates using median baseline
  const withAdjusted = normalized.map((p) => {
    const denom = p.matches_played + k;
    const adjRuns = denom > 0 ? (p.total_runs + k * priorRuns) / denom : priorRuns;
    const adjWickets = denom > 0 ? (p.total_wickets + k * priorWickets) / denom : priorWickets;
    const adjFielding = denom > 0 ? (p.total_fielding + k * priorFielding) / denom : priorFielding;
    return {
      ...p,
      adj_runs_per_match: adjRuns,
      adj_wickets_per_match: adjWickets,
      adj_fielding_per_match: adjFielding
    };
  });

  // Step 4: Find database min/max for each active component
  const bounds = (key) => {
    let min = Infinity;
    let max = -Infinity;
    for (const p of withAdjusted) {
      if (p[key] < min) min = p[key];
      if (p[key] > max) max = p[key];
    }
    return { min, max };
  };

  const batBounds = bounds('adj_runs_per_match');
  const bowlBounds = bounds('adj_wickets_per_match');
  const fieldBounds = bounds('adj_fielding_per_match');

  const activeComponents = [];
  if (hasBattingData) activeComponents.push('batting');
  if (hasBowlingData) activeComponents.push('bowling');
  if (hasFieldingData) activeComponents.push('fielding');

  // Step 5: Compute database-relative component scores and role-weighted overall rating
  const ratedPlayers = withAdjusted.map((p) => {
    const battingScore = hasBattingData
      ? minMaxScore(p.adj_runs_per_match, batBounds.min, batBounds.max)
      : null;
    const bowlingScore = hasBowlingData
      ? minMaxScore(p.adj_wickets_per_match, bowlBounds.min, bowlBounds.max)
      : null;
    const fieldingScore = hasFieldingData
      ? minMaxScore(p.adj_fielding_per_match, fieldBounds.min, fieldBounds.max)
      : null;

    const weights = ROLE_WEIGHTS[p.primary_role] || ROLE_WEIGHTS.DEFAULT;
    let weightedSum = 0;
    let activeWeightTotal = 0;

    if (battingScore !== null) {
      weightedSum += battingScore * weights.batting;
      activeWeightTotal += weights.batting;
    }
    if (bowlingScore !== null) {
      weightedSum += bowlingScore * weights.bowling;
      activeWeightTotal += weights.bowling;
    }
    if (fieldingScore !== null) {
      weightedSum += fieldingScore * weights.fielding;
      activeWeightTotal += weights.fielding;
    }

    const overallRating = activeWeightTotal > 0 ? weightedSum / activeWeightTotal : 50;

    return {
      id: p.id,
      player_id: p.player_id,
      full_name: p.full_name,
      player_code: p.player_code,
      primary_role: p.primary_role,
      batting_style: p.batting_style,
      bowling_style: p.bowling_style,
      rating_status: p.has_performance ? 'RATED' : 'PROVISIONAL',
      overall_rating: round1(overallRating),
      batting_score: battingScore === null ? null : round1(battingScore),
      bowling_score: bowlingScore === null ? null : round1(bowlingScore),
      fielding_score: fieldingScore === null ? null : round1(fieldingScore),
      stats: {
        matches_played: p.matches_played,
        total_runs: p.total_runs,
        total_wickets: p.total_wickets,
        total_catches: p.total_catches,
        total_run_outs: p.total_run_outs,
        total_stumpings: p.total_stumpings,
        total_fielding: p.total_fielding,
        runs_per_match: p.matches_played > 0 ? round2(p.total_runs / p.matches_played) : 0,
        wickets_per_match: p.matches_played > 0 ? round2(p.total_wickets / p.matches_played) : 0,
        fielding_per_match: p.matches_played > 0 ? round2(p.total_fielding / p.matches_played) : 0
      },
      weights_used: weights
    };
  });

  // Sort by overall_rating DESC, then runs DESC, wickets DESC, name ASC
  ratedPlayers.sort((a, b) => {
    if (b.overall_rating !== a.overall_rating) return b.overall_rating - a.overall_rating;
    if (b.stats.total_runs !== a.stats.total_runs) return b.stats.total_runs - a.stats.total_runs;
    if (b.stats.total_wickets !== a.stats.total_wickets) return b.stats.total_wickets - a.stats.total_wickets;
    return a.full_name.localeCompare(b.full_name);
  });

  const rankedPlayers = ratedPlayers.map((p, index) => ({
    rank: index + 1,
    ...p
  }));

  const ratedCount = rankedPlayers.filter((p) => p.rating_status === 'RATED').length;

  return {
    model_version: RATING_MODEL_VERSION,
    smoothing_matches: k,
    database_summary: {
      total_players: rankedPlayers.length,
      rated_players: ratedCount,
      provisional_players: rankedPlayers.length - ratedCount,
      avg_runs_per_match: round2(dbAvgRuns),
      avg_wickets_per_match: round2(dbAvgWickets),
      avg_fielding_per_match: round2(dbAvgFielding),
      median_runs_per_match: round2(dbMedianRuns),
      median_wickets_per_match: round2(dbMedianWickets),
      median_fielding_per_match: round2(dbMedianFielding),
      active_components: activeComponents
    },
    players: rankedPlayers
  };
}
