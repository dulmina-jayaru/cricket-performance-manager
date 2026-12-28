export const MODEL_VERSION = '1.0.0';
export const DEFAULT_PROFILE = 'T20_CLUB_DRAFT';

export const BENCHMARKS = {
  T20_CLUB_DRAFT: {
    format: 'T20',
    minBatBalls: 10,
    minBowlBalls: 12,
    sampleBatBalls: 120,
    sampleBowlBalls: 120,
    sampleKeeperInnings: 10,
    batting: {
      weights: { average: 0.40, strikeRate: 0.35, consistency: 0.15, boundaryPct: 0.10 },
      metrics: {
        average: { direction: 'up', x20: 10, median: 24, x80: 40 },
        strikeRate: { direction: 'up', x20: 95, median: 125, x80: 155 },
        consistency: { direction: 'up', x20: 20, median: 50, x80: 80 },
        boundaryPct: { direction: 'up', x20: 25, median: 50, x80: 72 }
      }
    },
    bowling: {
      weights: { wicketsPerOver: 0.45, economy: 0.40, consistency: 0.15 },
      metrics: {
        wicketsPerOver: { direction: 'up', x20: 0.12, median: 0.30, x80: 0.55 },
        economy: { direction: 'down', x80: 6.0, median: 7.8, x20: 10.5 },
        consistency: { direction: 'up', x20: 20, median: 50, x80: 80 }
      }
    },
    fielding: { weights: { impactRate: 1 }, metrics: { impactRate: { direction: 'up', x20: 0.15, median: 0.45, x80: 0.85 } } },
    wicketkeeping: { weights: { keeperRate: 1 }, metrics: { keeperRate: { direction: 'up', x20: 0.30, median: 0.85, x80: 1.50 } } }
  }
};

const finite = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
const n = value => finite(value) ? Number(value) : null;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const stateOf = metric => metric?.state || (metric?.value === null || metric?.value === undefined ? 'MISSING' : 'VALID_VALUE');
const usable = metric => metric && finite(metric.value) && ['VALID_VALUE', 'VALID_ZERO'].includes(stateOf(metric));
const metric = (value, state, reason = null) => ({ value, state, reason });

export function parseOversToLegalBalls(value) {
  if (value === null || value === undefined || value === '') return metric(null, 'MISSING');
  const raw = String(value).trim();
  const match = /^(\d+)(?:\.(\d))?$/.exec(raw);
  if (!match) return metric(null, 'INVALID_IMPLAUSIBLE', 'INVALID_OVERS');
  const overs = Number(match[1]);
  const balls = match[2] === undefined ? 0 : Number(match[2]);
  if (balls > 5) return metric(null, 'INVALID_IMPLAUSIBLE', 'INVALID_OVERS');
  return metric(overs * 6 + balls, 'VALID_VALUE');
}

function scoreMetric(value, anchor) {
  if (!finite(value)) return null;
  const { direction, x20, median, x80 } = anchor;
  if (![x20, median, x80].every(Number.isFinite)) throw new Error('Benchmark anchors must be finite numbers.');
  let slope;
  let exponent;
  if (direction === 'up') {
    if (!(x20 < median && median < x80)) throw new Error('Higher-is-better anchors must satisfy x20 < median < x80.');
    slope = value < median ? Math.log(4) / (median - x20) : Math.log(4) / (x80 - median);
    exponent = -slope * (value - median);
  } else if (direction === 'down') {
    if (!(x80 < median && median < x20)) throw new Error('Lower-is-better anchors must satisfy x80 < median < x20.');
    slope = value <= median ? Math.log(4) / (median - x80) : Math.log(4) / (x20 - median);
    exponent = slope * (value - median);
  } else throw new Error('Unknown benchmark direction.');
  return clamp(100 / (1 + Math.exp(clamp(exponent, -700, 700))), 0, 100);
}

function componentScore(values, config, requiredMetrics = []) {
  const totalWeight = Object.values(config.weights).reduce((a, b) => a + b, 0);
  const valid = [];
  const used = [];
  const missing = [];
  for (const [key, weight] of Object.entries(config.weights)) {
    const value = values[key];
    if (finite(value)) {
      const score = scoreMetric(value, config.metrics[key]);
      valid.push({ score, weight });
      used.push(key);
    } else missing.push(key);
  }
  const availableWeight = valid.reduce((sum, item) => sum + item.weight, 0);
  const requiredMissing = requiredMetrics.filter(key => !finite(values[key]));
  if (availableWeight < totalWeight * 0.50 || requiredMissing.length) {
    return { score: null, status: 'INSUFFICIENT_DATA', availableWeight, metricsUsed: used, missingMetrics: missing, requiredMissing };
  }
  const score = valid.reduce((sum, item) => sum + item.score * item.weight, 0) / availableWeight;
  return { score: Number(score.toFixed(2)), status: 'VALID', availableWeight, metricsUsed: used, missingMetrics: missing, requiredMissing: [] };
}

function battingMetrics(input, profile, warnings, rejected) {
  const runs = n(input.runs);
  const balls = n(input.ballsFaced);
  const dismissals = n(input.dismissals);
  const innings = n(input.inningsBatted);
  const fours = n(input.fours);
  const sixes = n(input.sixes);
  const out = { average: null, strikeRate: null, consistency: null, boundaryPct: null, runsPerInnings: null };
  if (runs === null) rejected.push('MISSING_BATTING_RUNS');
  if (runs !== null && dismissals !== null && dismissals > 0) out.average = runs / dismissals;
  else if (runs !== null && innings !== null && innings > 0 && dismissals === 0) {
    out.runsPerInnings = runs / innings;
    out.average = out.runsPerInnings;
    warnings.push('ALL_NOT_OUTS_RUNS_PER_INNINGS_USED_NOT_OFFICIAL_AVERAGE');
  }
  if (runs !== null && balls !== null && balls >= profile.minBatBalls) {
    const rate = runs / balls;
    if (rate > 6.5) warnings.push('STRIKE_RATE_IMPLAUSIBLE_REVIEW_SOURCE_SEMANTICS');
    else out.strikeRate = 100 * rate;
  }
  if (runs !== null && runs >= 20 && fours !== null && sixes !== null) {
    const boundaryRuns = 4 * fours + 6 * sixes;
    if (boundaryRuns <= runs) out.boundaryPct = 100 * boundaryRuns / runs;
    else rejected.push('BOUNDARY_RUNS_EXCEED_TOTAL_RUNS');
  }
  const scores = Array.isArray(input.inningsScores) ? input.inningsScores.filter(finite).map(Number) : [];
  if (scores.length >= 3) {
    const threshold = 20;
    const sorted = [...scores].sort((a, b) => a - b);
    const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    out.consistency = 100 * (0.6 * scores.filter(v => v >= threshold).length / scores.length + 0.4 * Math.min(1, median / threshold));
  }
  return out;
}

function bowlingMetrics(input, profile, warnings, rejected) {
  const balls = n(input.ballsBowledLegal);
  const wickets = n(input.wickets);
  const conceded = n(input.runsConceded);
  const out = { wicketsPerOver: null, economy: null, consistency: null };
  if (balls === null || balls < profile.minBowlBalls) {
    rejected.push('MISSING_OR_INSUFFICIENT_LEGAL_BALLS_BOWLED');
    return out;
  }
  if (wickets !== null && wickets >= 0) out.wicketsPerOver = wickets * 6 / balls;
  if (conceded !== null && conceded >= 0) out.economy = conceded * 6 / balls;
  else warnings.push('RUNS_CONCEDED_UNVERIFIED');
  const spells = Array.isArray(input.bowlingSpells) ? input.bowlingSpells : [];
  if (spells.length >= 3) {
    const par = 7.8;
    out.consistency = 100 * spells.filter(s => finite(s.wickets) && Number(s.wickets) >= 1 || finite(s.economy) && Number(s.economy) <= par).length / spells.length;
  }
  return out;
}

function confidenceFor(role, components, input, profile, integrity) {
  const required = role === 'ALL_ROUNDER' ? ['batting', 'bowling'] :
    role === 'WICKET_KEEPER' ? ['batting', 'wicketkeeping'] :
    role === 'BOWLER' ? ['bowling'] : ['batting'];
  const completeness = required.length
    ? required.reduce((sum, key) => sum + (components[key]?.availableWeight || 0), 0) /
      required.reduce((sum, key) => sum + (key === 'batting' ? 1 : key === 'bowling' ? 1 : 1), 0)
    : 0;
  const batSample = n(input.ballsFaced) === null ? 0 : 1 - Math.exp(-Number(input.ballsFaced) / profile.sampleBatBalls);
  const bowlSample = n(input.ballsBowledLegal) === null ? 0 : 1 - Math.exp(-Number(input.ballsBowledLegal) / profile.sampleBowlBalls);
  const wkSample = n(input.inningsKept) === null ? 0 : 1 - Math.exp(-Number(input.inningsKept) / profile.sampleKeeperInnings);
  let sample = role === 'ALL_ROUNDER'
    ? (batSample + bowlSample > 0 ? 2 * batSample * bowlSample / (batSample + bowlSample) : 0)
    : role === 'BOWLER' ? bowlSample : role === 'WICKET_KEEPER'
      ? (batSample + wkSample > 0 ? 2 * batSample * wkSample / (batSample + wkSample) : 0) : batSample;
  const score = clamp(completeness * sample * integrity, 0, 1);
  return { score: Number(score.toFixed(3)), band: score >= .75 ? 'HIGH' : score >= .45 ? 'MODERATE' : score >= .20 ? 'LOW' : 'INSUFFICIENT', completeness: Number(completeness.toFixed(3)), sampleSufficiency: Number(sample.toFixed(3)), integrity: Number(integrity.toFixed(3)) };
}

export function calculatePlayerRating(input, options = {}) {
  const profileName = options.profile || DEFAULT_PROFILE;
  const profile = BENCHMARKS[profileName];
  if (!profile) throw new Error('Unsupported rating benchmark profile: ' + profileName);
  const role = String(input.role || '').toUpperCase();
  const warnings = [];
  const rejected = [];
  let integrity = 1;
  if (input.dataConflict) { warnings.push('CAREER_MATCH_DATA_CONFLICT'); integrity *= 0.85; }
  if (input.duplicateRecords) { warnings.push('DUPLICATE_MATCH_RECORDS_DETECTED'); integrity *= 0.70; }
  if (input.coreDataSuspect) { warnings.push('CORE_METRIC_DATA_PROVENANCE_UNVERIFIED'); integrity *= 0.50; }

  const batRaw = battingMetrics(input, profile, warnings, rejected);
  const bowlRaw = bowlingMetrics(input, profile, warnings, rejected);
  const batting = componentScore(batRaw, profile.batting, ['average', 'strikeRate']);
  const bowling = componentScore(bowlRaw, profile.bowling, ['wicketsPerOver', 'economy']);

  const fieldingAvailable = input.fieldingTracked === true && finite(input.catches) && finite(input.runOuts) && finite(input.fieldingMatches) && Number(input.fieldingMatches) > 0;
  const fieldingRate = fieldingAvailable ? (Number(input.catches) + 1.25 * Number(input.runOuts)) / Number(input.fieldingMatches) : null;
  const fielding = componentScore({ impactRate: fieldingRate }, profile.fielding, ['impactRate']);

  const keepingAvailable = input.keepingTracked === true && finite(input.inningsKept) && Number(input.inningsKept) > 0 && finite(input.keeperCatches) && finite(input.stumpings);
  const keeperRate = keepingAvailable ? (Number(input.keeperCatches) + 1.5 * Number(input.stumpings)) / Number(input.inningsKept) : null;
  const wicketkeeping = componentScore({ keeperRate }, profile.wicketkeeping, ['keeperRate']);

  const components = {
    batting: { ...batting, metrics: batRaw },
    bowling: { ...bowling, metrics: bowlRaw },
    fielding: { ...fielding, metrics: { impactRate: fieldingRate } },
    wicketkeeping: { ...wicketkeeping, metrics: { keeperRate } }
  };
  let roleRating = null;
  let status = 'UNRATED';
  if (role === 'BATTER' && batting.score !== null) {
    roleRating = fielding.score === null ? batting.score : .95 * batting.score + .05 * fielding.score;
  } else if (role === 'BOWLER' && bowling.score !== null) {
    roleRating = fielding.score === null ? bowling.score : .95 * bowling.score + .05 * fielding.score;
  } else if (role === 'ALL_ROUNDER' && batting.score !== null && bowling.score !== null) {
    const dual = .30 * ((batting.score + bowling.score) / 2) + .70 * Math.sqrt(batting.score * bowling.score);
    roleRating = fielding.score === null ? dual : .95 * dual + .05 * fielding.score;
  } else if (role === 'WICKET_KEEPER' && batting.score !== null && wicketkeeping.score !== null) {
    roleRating = .65 * batting.score + .35 * wicketkeeping.score;
  } else {
    warnings.push(role === 'ALL_ROUNDER' ? 'ALL_ROUNDER_REQUIRES_BATTING_AND_BOWLING' :
      role === 'WICKET_KEEPER' ? 'WICKETKEEPER_REQUIRES_VERIFIED_KEEPING_DATA' : 'REQUIRED_ROLE_COMPONENT_UNAVAILABLE');
  }

  const confidence = confidenceFor(role, components, input, profile, integrity);
  if (roleRating === null) status = 'UNRATED_ROLE_INCOMPLETE';
  else if (confidence.score < .20) { status = 'INSUFFICIENT_EVIDENCE'; roleRating = null; }
  else if (confidence.score < .45) status = 'PROVISIONAL';
  else if (confidence.score < .75) status = 'MODERATE';
  else status = 'RATED';

  return {
    playerId: input.playerId || null, modelVersion: MODEL_VERSION, benchmarkProfile: profileName,
    format: profile.format, role, ratingStatus: status,
    overallRating: roleRating === null ? null : Number(roleRating.toFixed(2)),
    roleRating: roleRating === null ? null : Number(roleRating.toFixed(2)),
    components, confidence, warnings: [...new Set(warnings)], rejectedMetrics: [...new Set(rejected)]
  };
}
