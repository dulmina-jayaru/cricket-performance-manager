const clamp = (value, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const numeric = value => value === null || value === undefined || value === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null;

function componentCoverage(trackedMatches, appearances) {
  if (!appearances || appearances <= 0) return 0;
  return clamp((trackedMatches || 0) / appearances, 0, 1);
}

function buildPlayerStrength(row) {
  const appearances = Number(row.appearances || 0);
  const battingTracked = Number(row.batting_tracked_matches || 0);
  const bowlingTracked = Number(row.bowling_tracked_matches || 0);
  const fieldingTracked = Number(row.fielding_tracked_matches || 0);
  const keepingTracked = Number(row.keeping_tracked_matches || 0);

  const runs = numeric(row.batting_runs);
  const ballsFaced = numeric(row.batting_balls_faced);
  const wickets = numeric(row.bowling_wickets);
  const legalBalls = numeric(row.bowling_legal_balls);
  const runsConceded = numeric(row.bowling_runs_conceded);
  const dismissals = numeric(row.fielding_dismissals);
  const stumpings = numeric(row.keeping_stumpings);

  let battingScore = null;
  let bowlingScore = null;
  let fieldingScore = null;
  let keepingScore = null;

  if (battingTracked > 0 && runs !== null && ballsFaced !== null && ballsFaced > 0) {
    const strikeRate = runs * 100 / ballsFaced;
    const volumeScore = clamp(runs / 200 * 100);
    const rateScore = clamp(strikeRate / 160 * 100);
    battingScore = clamp(volumeScore * 0.35 + rateScore * 0.65);
  }

  if (bowlingTracked > 0 && wickets !== null && legalBalls !== null && legalBalls > 0 && runsConceded !== null) {
    const overs = legalBalls / 6;
    const economy = runsConceded / overs;
    const wicketsPerOver = wickets / overs;
    const wicketScore = clamp(wicketsPerOver / 1.5 * 100);
    const economyScore = clamp(100 - Math.max(0, economy - 5) * 10);
    bowlingScore = clamp(wicketScore * 0.60 + economyScore * 0.40);
  }

  if (fieldingTracked > 0 && dismissals !== null) {
    fieldingScore = clamp(dismissals * 12);
  }

  if (keepingTracked > 0 && stumpings !== null) {
    keepingScore = clamp(stumpings * 18 + (dismissals || 0) * 5);
  }

  const role = String(row.primary_role || 'ALL_ROUNDER').toUpperCase();
  const available = [];
  if (role === 'BATTER') {
    if (battingScore !== null) available.push({ score: battingScore, coverage: componentCoverage(battingTracked, appearances) });
  } else if (role === 'BOWLER') {
    if (bowlingScore !== null) available.push({ score: bowlingScore, coverage: componentCoverage(bowlingTracked, appearances) });
  } else if (role === 'WICKET_KEEPER') {
    if (battingScore !== null) available.push({ score: battingScore, coverage: componentCoverage(battingTracked, appearances), weight: 0.65 });
    if (keepingScore !== null) available.push({ score: keepingScore, coverage: componentCoverage(keepingTracked, appearances), weight: 0.35 });
    if (!available.length && fieldingScore !== null) available.push({ score: fieldingScore, coverage: componentCoverage(fieldingTracked, appearances), weight: 1 });
  } else {
    if (battingScore !== null) available.push({ score: battingScore, coverage: componentCoverage(battingTracked, appearances) });
    if (bowlingScore !== null) available.push({ score: bowlingScore, coverage: componentCoverage(bowlingTracked, appearances) });
    if (available.length === 2) {
      // An all-rounder must show evidence in both disciplines; one component
      // cannot masquerade as a complete all-round performance.
      available[0].weight = 0.5;
      available[1].weight = 0.5;
    }
  }

  let observedStrength = 50;
  let evidenceCoverage = 0;
  if (available.length) {
    const totalWeight = available.reduce((sum, item) => sum + (item.weight || 1), 0);
    observedStrength = available.reduce((sum, item) => sum + item.score * (item.weight || 1), 0) / totalWeight;
    evidenceCoverage = available.reduce((sum, item) => sum + item.coverage * (item.weight || 1), 0) / totalWeight;
  }

  // Composite roles require evidence coverage across their defining skills.
  // A batter-only record must not create high-confidence all-rounder strength.
  if (role === 'ALL_ROUNDER') {
    evidenceCoverage = (
      componentCoverage(battingTracked, appearances) +
      componentCoverage(bowlingTracked, appearances)
    ) / 2;
  } else if (role === 'WICKET_KEEPER') {
    const keepingCoverage = keepingTracked > 0
      ? componentCoverage(keepingTracked, appearances)
      : componentCoverage(fieldingTracked, appearances);
    evidenceCoverage = (
      componentCoverage(battingTracked, appearances) +
      keepingCoverage
    ) / 2;
  }

  // Shrink small or incomplete samples towards a neutral baseline. This is a
  // team-balancing estimate only, never an official BA-MACR rating.
  const sampleFactor = appearances > 0 ? 0.45 + 0.55 * clamp(appearances / 8, 0, 1) : 0;
  const estimateConfidence = clamp(evidenceCoverage * sampleFactor, 0, 0.90);

  const officialRating = numeric(row.official_rating);
  const officialConfidence = clamp(Number(row.official_confidence || 0), 0, 1);
  let strength = 50 + (observedStrength - 50) * estimateConfidence;
  let strengthSource = available.length ? 'Verified statistics · confidence-shrunk estimate' : 'Neutral baseline · insufficient verified evidence';

  if (officialRating !== null) {
    strength = officialRating * officialConfidence + strength * (1 - officialConfidence);
    strengthSource = 'BA-MACR snapshot + available evidence (read-only)';
  }

  const confidence = Math.max(estimateConfidence, officialRating !== null ? officialConfidence : 0);
  return {
    id: String(row.id),
    full_name: row.full_name,
    primary_role: role,
    batting_style: row.batting_style || null,
    bowling_style: row.bowling_style || null,
    matches_played: appearances,
    strength: Math.round(clamp(strength) * 10) / 10,
    confidence: Math.round(confidence * 100),
    strengthSource,
    evidence: {
      batting: battingScore === null ? 'INSUFFICIENT' : 'AVAILABLE',
      bowling: bowlingScore === null ? 'INSUFFICIENT' : 'AVAILABLE',
      fielding: fieldingScore === null ? 'INSUFFICIENT' : 'AVAILABLE',
      keeping: keepingScore === null ? 'INSUFFICIENT' : 'AVAILABLE'
    },
    stats: {
      runs: runs,
      balls_faced: ballsFaced,
      wickets: wickets,
      legal_balls_bowled: legalBalls,
      runs_conceded: runsConceded,
      dismissals: dismissals,
      stumpings: stumpings
    }
  };
}

function evaluate(assignment, players) {
  const a = players.filter(player => assignment.get(player.id) === 0);
  const b = players.filter(player => assignment.get(player.id) === 1);
  if (a.length !== b.length && Math.abs(a.length - b.length) > 1) return Infinity;

  const sum = team => team.reduce((total, player) => total + player.strength, 0);
  const avgA = a.length ? sum(a) / a.length : 0;
  const avgB = b.length ? sum(b) / b.length : 0;
  const roleNames = ['BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER'];
  let rolePenalty = 0;
  for (const role of roleNames) {
    const countA = a.filter(player => player.primary_role === role).length;
    const countB = b.filter(player => player.primary_role === role).length;
    rolePenalty += Math.abs(countA - countB) * (role === 'WICKET_KEEPER' ? 9 : 3);
  }
  const bowlingA = a.filter(player => ['BOWLER', 'ALL_ROUNDER'].includes(player.primary_role)).length;
  const bowlingB = b.filter(player => ['BOWLER', 'ALL_ROUNDER'].includes(player.primary_role)).length;
  const bowlingPenalty = Math.abs(bowlingA - bowlingB) * 4;
  const keeperTotal = players.filter(player => player.primary_role === 'WICKET_KEEPER').length;
  const keeperPenalty = keeperTotal >= 2
    ? (a.some(player => player.primary_role === 'WICKET_KEEPER') && b.some(player => player.primary_role === 'WICKET_KEEPER') ? 0 : 40)
    : 0;
  const confidenceA = a.reduce((total, player) => total + player.confidence, 0) / Math.max(1, a.length);
  const confidenceB = b.reduce((total, player) => total + player.confidence, 0) / Math.max(1, b.length);
  const confidencePenalty = Math.abs(confidenceA - confidenceB) * 0.20;
  const sizePenalty = Math.abs(a.length - b.length) * 25;
  return Math.abs(avgA - avgB) * 1.4 + rolePenalty + bowlingPenalty + keeperPenalty + confidencePenalty + sizePenalty;
}

function optimizeTwoTeams(rows, iterations = 3500) {
  const players = rows.map(buildPlayerStrength);
  if (players.length < 2) throw new Error('At least two active players are required.');
  const roleCounts = players.reduce((acc, player) => {
    acc[player.primary_role] = (acc[player.primary_role] || 0) + 1;
    return acc;
  }, {});

  let bestAssignment = null;
  let bestCost = Infinity;
  for (let run = 0; run < iterations; run++) {
    const ordered = [...players];
    for (let index = ordered.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [ordered[index], ordered[swapIndex]] = [ordered[swapIndex], ordered[index]];
    }
    ordered.sort((a, b) => b.strength - a.strength);
    const assignment = new Map();
    const sums = [0, 0];
    const counts = [0, 0];
    const roles = [{}, {}];

    for (const player of ordered) {
      const role = player.primary_role;
      const roleDiffA = Math.abs((roles[0][role] || 0) + 1 - (roles[1][role] || 0));
      const roleDiffB = Math.abs((roles[1][role] || 0) + 1 - (roles[0][role] || 0));
      let team;
      if (counts[0] < counts[1]) team = 0;
      else if (counts[1] < counts[0]) team = 1;
      else {
        const costA = sums[0] + player.strength + roleDiffA * 3;
        const costB = sums[1] + player.strength + roleDiffB * 3;
        team = costA <= costB ? 0 : 1;
        if (Math.abs(costA - costB) < 0.01 && Math.random() < 0.5) team = 1 - team;
      }
      assignment.set(player.id, team);
      sums[team] += player.strength;
      counts[team]++;
      roles[team][role] = (roles[team][role] || 0) + 1;
    }

    const cost = evaluate(assignment, players);
    if (cost < bestCost) {
      bestCost = cost;
      bestAssignment = assignment;
    }
  }

  const teamAPlayers = players.filter(player => bestAssignment.get(player.id) === 0);
  const teamBPlayers = players.filter(player => bestAssignment.get(player.id) === 1);
  const summarize = list => ({
    total_strength: Math.round(list.reduce((sum, player) => sum + player.strength, 0) * 10) / 10,
    average_strength: Math.round((list.reduce((sum, player) => sum + player.strength, 0) / Math.max(1, list.length)) * 10) / 10,
    average_confidence: Math.round(list.reduce((sum, player) => sum + player.confidence, 0) / Math.max(1, list.length))
  });
  const teamA = summarize(teamAPlayers);
  const teamB = summarize(teamBPlayers);
  const warnings = [];
  const noEvidence = players.filter(player => player.confidence === 0).length;
  if (noEvidence) warnings.push(noEvidence + ' player(s) have no usable verified evidence; they were assigned a neutral provisional baseline.');
  if (roleCounts.WICKET_KEEPER === 1) warnings.push('Only one designated wicketkeeper is available, so both teams cannot have a designated wicketkeeper.');
  if (roleCounts.WICKET_KEEPER === 0) warnings.push('No designated wicketkeeper is available in the selected player pool.');
  if (players.some(player => player.confidence < 35)) warnings.push('Several player estimates have low evidence confidence; the strength comparison is provisional.');

  return {
    teamA: { info: { name: 'Team A' }, players: teamAPlayers, ...teamA },
    teamB: { info: { name: 'Team B' }, players: teamBPlayers, ...teamB },
    balance: {
      strength_difference: Math.round(Math.abs(teamA.average_strength - teamB.average_strength) * 10) / 10,
      player_count_difference: Math.abs(teamAPlayers.length - teamBPlayers.length),
      optimizer_score: Math.round(bestCost * 100) / 100,
      warnings
    }
  };
}
export { buildPlayerStrength, optimizeTwoTeams };
