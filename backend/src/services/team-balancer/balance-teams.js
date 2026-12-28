/**
 * Deterministic Skill-Based Balanced Team Generator (v2)
 *
 * Splits a pool of rated players into two balanced teams (Team A and Team B)
 * while explicitly preventing star-stacking and provisional clustering:
 *   1. Balances overall average rating.
 *   2. Balances Top-K core strength (top 4 players on each side) and paired
 *      top-tier ranks (#1 vs #1, #2 vs #2, ...) so superstars are split evenly.
 *   3. Balances top-3 batting and top-3 bowling firepower.
 *   4. Splits PROVISIONAL (0-match) players evenly across both teams.
 *   5. Balances role counts (WK, ALL_ROUNDER, BOWLER, BATTER) and team sizes.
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

function topKValues(players, selector, k) {
  return players
    .map(selector)
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => b - a)
    .slice(0, k);
}

function topKAverage(players, selector, k) {
  const top = topKValues(players, selector, k);
  if (!top.length) return null;
  return top.reduce((sum, v) => sum + v, 0) / top.length;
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

function countProvisional(players) {
  return players.filter((p) => p.rating_status === 'PROVISIONAL').length;
}

function computeBalanceCost(teamA, teamB) {
  if (Math.abs(teamA.length - teamB.length) > 1) return Infinity;

  const coreK = Math.min(4, Math.min(teamA.length, teamB.length));
  const skillK = Math.min(3, Math.min(teamA.length, teamB.length));

  // 1. Overall rating average gap
  const avgA = averageOf(teamA, (p) => p.overall_rating) ?? 50;
  const avgB = averageOf(teamB, (p) => p.overall_rating) ?? 50;
  let cost = Math.abs(avgA - avgB) * 3.0;

  // 2. Top-K core strength gap & paired top-tier gap (prevents star-stacking)
  if (coreK > 0) {
    const topA = topKValues(teamA, (p) => p.overall_rating, coreK);
    const topB = topKValues(teamB, (p) => p.overall_rating, coreK);
    const coreAvgA = topA.reduce((s, v) => s + v, 0) / topA.length;
    const coreAvgB = topB.reduce((s, v) => s + v, 0) / topB.length;
    cost += Math.abs(coreAvgA - coreAvgB) * 3.5;

    for (let i = 0; i < Math.min(topA.length, topB.length); i += 1) {
      cost += Math.abs(topA[i] - topB[i]) * 0.8;
    }
  }

  // 3. Overall & top-3 batting/bowling strength gaps
  const batA = averageOf(teamA, (p) => p.batting_score);
  const batB = averageOf(teamB, (p) => p.batting_score);
  const bowlA = averageOf(teamA, (p) => p.bowling_score);
  const bowlB = averageOf(teamB, (p) => p.bowling_score);
  if (batA !== null && batB !== null) cost += Math.abs(batA - batB) * 1.0;
  if (bowlA !== null && bowlB !== null) cost += Math.abs(bowlA - bowlB) * 1.0;

  if (skillK > 0) {
    const topBatA = topKAverage(teamA, (p) => p.batting_score, skillK);
    const topBatB = topKAverage(teamB, (p) => p.batting_score, skillK);
    const topBowlA = topKAverage(teamA, (p) => p.bowling_score, skillK);
    const topBowlB = topKAverage(teamB, (p) => p.bowling_score, skillK);
    if (topBatA !== null && topBatB !== null) cost += Math.abs(topBatA - topBatB) * 1.2;
    if (topBowlA !== null && topBowlB !== null) cost += Math.abs(topBowlA - topBowlB) * 1.2;
  }

  // 4. Split provisional (unplayed) players evenly
  const provDiff = Math.abs(countProvisional(teamA) - countProvisional(teamB));
  cost += provDiff * 15;

  // 5. Role parity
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

function summarizeTeam(name, players, coreK) {
  const sorted = [...players].sort((a, b) => {
    if (b.overall_rating !== a.overall_rating) return b.overall_rating - a.overall_rating;
    return a.full_name.localeCompare(b.full_name);
  });

  const avgOverall = averageOf(sorted, (p) => p.overall_rating);
  const avgCore = topKAverage(sorted, (p) => p.overall_rating, coreK);
  const avgBatting = averageOf(sorted, (p) => p.batting_score);
  const avgBowling = averageOf(sorted, (p) => p.bowling_score);
  const avgFielding = averageOf(sorted, (p) => p.fielding_score);

  return {
    name,
    player_count: sorted.length,
    provisional_count: countProvisional(sorted),
    average_rating: avgOverall === null ? null : round1(avgOverall),
    top_core_average: avgCore === null ? null : round1(avgCore),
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

  // Phase 1: Deterministic rating-first snake draft (splits top stars immediately)
  const ordered = [...players].sort((a, b) => {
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

    const tryA = [...teamA, player];
    const tryB = [...teamB, player];

    if (Math.abs(tryA.length - teamB.length) > 1) {
      teamB.push(player);
      continue;
    }
    if (Math.abs(teamA.length - tryB.length) > 1) {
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

  while (improved && passes < 60) {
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
          teamB[j] = teamA[i];
          teamA[i] = tempA;
        }
      }
    }
  }

  const coreK = Math.min(4, Math.min(teamA.length, teamB.length));
  const summaryA = summarizeTeam('Team A', teamA, coreK);
  const summaryB = summarizeTeam('Team B', teamB, coreK);

  const ratingDiff = round1(Math.abs((summaryA.average_rating ?? 0) - (summaryB.average_rating ?? 0)));
  const topCoreDiff = summaryA.top_core_average !== null && summaryB.top_core_average !== null
    ? round1(Math.abs(summaryA.top_core_average - summaryB.top_core_average))
    : null;
  const battingDiff = summaryA.average_batting !== null && summaryB.average_batting !== null
    ? round1(Math.abs(summaryA.average_batting - summaryB.average_batting))
    : null;
  const bowlingDiff = summaryA.average_bowling !== null && summaryB.average_bowling !== null
    ? round1(Math.abs(summaryA.average_bowling - summaryB.average_bowling))
    : null;

  // Intuitive 0-100 balance score based on measurable team-to-team gaps
  const roleGap = ROLE_ORDER.reduce(
    (sum, role) => sum + Math.abs(summaryA.role_counts[role] - summaryB.role_counts[role]),
    0
  );
  const provGap = Math.abs(summaryA.provisional_count - summaryB.provisional_count);
  const penalty =
    ratingDiff * 2.5 +
    (topCoreDiff ?? 0) * 2.0 +
    (battingDiff ?? 0) * 0.6 +
    (bowlingDiff ?? 0) * 0.6 +
    roleGap * 3.0 +
    provGap * 5.0;
  const balanceScore = round1(Math.max(0, Math.min(100, 100 - penalty)));

  const notes = [];
  const provisionalTotal = summaryA.provisional_count + summaryB.provisional_count;
  if (provisionalTotal > 0) {
    notes.push(
      `${provisionalTotal} unplayed (provisional) player(s) were rated at the database median and split across teams (${summaryA.provisional_count} vs ${summaryB.provisional_count}).`
    );
  }
  const totalKeepers = summaryA.role_counts.WICKET_KEEPER + summaryB.role_counts.WICKET_KEEPER;
  if (totalKeepers === 1) {
    notes.push('Only 1 wicketkeeper is in the selected pool, so only one team has a designated keeper.');
  }

  return {
    teamA: summaryA,
    teamB: summaryB,
    balance: {
      core_size: coreK,
      rating_difference: ratingDiff,
      top_core_difference: topCoreDiff,
      batting_difference: battingDiff,
      bowling_difference: bowlingDiff,
      player_count_difference: Math.abs(summaryA.player_count - summaryB.player_count),
      balance_score: balanceScore,
      notes
    }
  };
}
