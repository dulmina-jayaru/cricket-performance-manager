/**
 * Deterministic Skill-Based Balanced Team Generator
 *
 * Splits a pool of rated players into two balanced teams (Team A and Team B)
 * using:
 *   1. Role-grouped greedy draft (distributing wicketkeepers, all-rounders,
 *      bowlers, and batters evenly while minimizing rating gap).
 *   2. Deterministic 2-opt swap refinement (swapping pairs across teams
 *      whenever doing so strictly improves balance).
 */

const ROLE_ORDER = ['WICKET_KEEPER', 'ALL_ROUNDER', 'BOWLER', 'BATTER'];

function round1(value) {
  return Math.round(value * 10) / 10;
}

function averageOf(players, selector) {
  const values = players.map(selector).filter((v) => Number.isFinite(v));
  if (!values.length) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function countRoles(players) {
  const counts = {
    BATTER: 0,
    BOWLER: 0,
    ALL_ROUNDER: 0,
    WICKET_KEEPER: 0
  };
  for (const p of players) {
    const role = counts[p.primary_role] !== undefined ? p.primary_role : 'ALL_ROUNDER';
    counts[role] += 1;
  }
  return counts;
}

function computeBalanceCost(teamA, teamB) {
  if (Math.abs(teamA.length - teamB.length) > 1) return Infinity;

  const avgA = averageOf(teamA, (p) => p.overall_rating) ?? 50;
  const avgB = averageOf(teamB, (p) => p.overall_rating) ?? 50;
  const batA = averageOf(teamA, (p) => p.batting_score);
  const batB = averageOf(teamB, (p) => p.batting_score);
  const bowlA = averageOf(teamA, (p) => p.bowling_score);
  const bowlB = averageOf(teamB, (p) => p.bowling_score);

  let cost = Math.abs(avgA - avgB) * 3.0;
  if (batA !== null && batB !== null) cost += Math.abs(batA - batB) * 1.0;
  if (bowlA !== null && bowlB !== null) cost += Math.abs(bowlA - bowlB) * 1.0;

  const rolesA = countRoles(teamA);
  const rolesB = countRoles(teamB);

  for (const role of ROLE_ORDER) {
    const diff = Math.abs(rolesA[role] - rolesB[role]);
    cost += diff * (role === 'WICKET_KEEPER' ? 14 : 4);
  }

  const bowlingOptionsA = rolesA.BOWLER + rolesA.ALL_ROUNDER;
  const bowlingOptionsB = rolesB.BOWLER + rolesB.ALL_ROUNDER;
  cost += Math.abs(bowlingOptionsA - bowlingOptionsB) * 3;

  return cost;
}

function summarizeTeam(name, players) {
  const sorted = [...players].sort((a, b) => {
    if (b.overall_rating !== a.overall_rating) return b.overall_rating - a.overall_rating;
    return a.full_name.localeCompare(b.full_name);
  });

  const avgOverall = averageOf(sorted, (p) => p.overall_rating);
  const avgBatting = averageOf(sorted, (p) => p.batting_score);
  const avgBowling = averageOf(sorted, (p) => p.bowling_score);
  const avgFielding = averageOf(sorted, (p) => p.fielding_score);

  return {
    name,
    player_count: sorted.length,
    average_rating: avgOverall === null ? null : round1(avgOverall),
    average_batting: avgBatting === null ? null : round1(avgBatting),
    average_bowling: avgBowling === null ? null : round1(avgBowling),
    average_fielding: avgFielding === null ? null : round1(avgFielding),
    role_counts: countRoles(sorted),
    players: sorted
  };
}

/**
 * Generates two skill-balanced teams from rated players.
 *
 * @param {Array<Object>} ratedPlayers - Output player objects from rateAllPlayers().
 * @returns {{ teamA: Object, teamB: Object, balance: Object }}
 */
export function buildBalancedTeams(ratedPlayers = []) {
  if (!Array.isArray(ratedPlayers) || ratedPlayers.length < 2) {
    throw new Error('At least two active players are required to generate balanced teams.');
  }

  const players = ratedPlayers.map((p) => ({
    ...p,
    id: String(p.id ?? p.player_id),
    overall_rating: Number.isFinite(Number(p.overall_rating)) ? Number(p.overall_rating) : 50,
    batting_score: p.batting_score === null || p.batting_score === undefined ? null : Number(p.batting_score),
    bowling_score: p.bowling_score === null || p.bowling_score === undefined ? null : Number(p.bowling_score),
    fielding_score: p.fielding_score === null || p.fielding_score === undefined ? null : Number(p.fielding_score)
  }));

  // Phase 1: Role-grouped greedy draft (deterministic)
  const ordered = [...players].sort((a, b) => {
    const roleIdxA = ROLE_ORDER.indexOf(a.primary_role);
    const roleIdxB = ROLE_ORDER.indexOf(b.primary_role);
    const ra = roleIdxA === -1 ? 99 : roleIdxA;
    const rb = roleIdxB === -1 ? 99 : roleIdxB;
    if (ra !== rb) return ra - rb;
    if (b.overall_rating !== a.overall_rating) return b.overall_rating - a.overall_rating;
    return a.full_name.localeCompare(b.full_name);
  });

  const maxSizeA = Math.ceil(players.length / 2);
  const maxSizeB = Math.floor(players.length / 2);
  const teamA = [];
  const teamB = [];

  for (const player of ordered) {
    if (teamA.length >= maxSizeA) {
      teamB.push(player);
      continue;
    }
    if (teamB.length >= maxSizeB) {
      teamA.push(player);
      continue;
    }

    // Evaluate tentative placement on Team A vs Team B
    const tryA = [...teamA, player];
    const tryB = [...teamB, player];

    const sizeDiffA = Math.abs(tryA.length - teamB.length);
    const sizeDiffB = Math.abs(teamA.length - tryB.length);

    // Keep sizes within 1 at every step when possible
    if (sizeDiffA > 1) {
      teamB.push(player);
      continue;
    }
    if (sizeDiffB > 1) {
      teamA.push(player);
      continue;
    }

    const costA = computeBalanceCost(tryA, teamB);
    const costB = computeBalanceCost(teamA, tryB);

    if (costA <= costB) {
      teamA.push(player);
    } else {
      teamB.push(player);
    }
  }

  // Phase 2: Deterministic 2-opt swap refinement
  let improved = true;
  let passes = 0;
  let bestCost = computeBalanceCost(teamA, teamB);

  while (improved && passes < 50) {
    improved = false;
    passes += 1;

    for (let i = 0; i < teamA.length; i += 1) {
      for (let j = 0; j < teamB.length; j += 1) {
        const tempA = teamA[i];
        teamA[i] = teamB[j];
        teamB[j] = tempA;

        const candidateCost = computeBalanceCost(teamA, teamB);
        if (candidateCost + 1e-9 < bestCost) {
          bestCost = candidateCost;
          improved = true;
        } else {
          // Revert swap
          teamB[j] = teamA[i];
          teamA[i] = tempA;
        }
      }
    }
  }

  const summaryA = summarizeTeam('Team A', teamA);
  const summaryB = summarizeTeam('Team B', teamB);

  const ratingDiff = round1(Math.abs((summaryA.average_rating ?? 0) - (summaryB.average_rating ?? 0)));
  const battingDiff = summaryA.average_batting !== null && summaryB.average_batting !== null
    ? round1(Math.abs(summaryA.average_batting - summaryB.average_batting))
    : null;
  const bowlingDiff = summaryA.average_bowling !== null && summaryB.average_bowling !== null
    ? round1(Math.abs(summaryA.average_bowling - summaryB.average_bowling))
    : null;

  // Intuitive 0-100 balance score (100 = perfectly matched ratings and roles)
  const balanceScore = round1(Math.max(0, Math.min(100, 100 - bestCost * 0.8)));

  const notes = [];
  if (players.some((p) => p.rating_status === 'PROVISIONAL')) {
    const provisionalCount = players.filter((p) => p.rating_status === 'PROVISIONAL').length;
    notes.push(`${provisionalCount} player(s) have no recorded performances yet and were rated at the database average.`);
  }
  const totalKeepers = summaryA.role_counts.WICKET_KEEPER + summaryB.role_counts.WICKET_KEEPER;
  if (totalKeepers === 1) {
    notes.push('Only 1 wicketkeeper is in the selected pool, so only one team has a designated keeper.');
  }

  return {
    teamA: summaryA,
    teamB: summaryB,
    balance: {
      rating_difference: ratingDiff,
      batting_difference: battingDiff,
      bowling_difference: bowlingDiff,
      player_count_difference: Math.abs(summaryA.player_count - summaryB.player_count),
      balance_score: balanceScore,
      notes
    }
  };
}
