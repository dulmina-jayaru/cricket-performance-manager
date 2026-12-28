import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePlayerRating, parseOversToLegalBalls } from './index.js';

const completeBatter = {
  role: 'BATTER',
  runs: 540,
  ballsFaced: 380,
  dismissals: 12,
  inningsBatted: 15,
  fours: 50,
  sixes: 20,
  inningsScores: [12, 24, 35, 8, 41, 19, 27, 52, 6, 33, 44, 18, 29, 11, 38]
};

const completeBowler = {
  role: 'BOWLER',
  ballsBowledLegal: 120,
  wickets: 8,
  runsConceded: 150,
  bowlingSpells: [
    { wickets: 1, economy: 7.5 },
    { wickets: 2, economy: 6.5 },
    { wickets: 0, economy: 8.0 }
  ]
};

test('overs notation is parsed as cricket notation', () => {
  assert.equal(parseOversToLegalBalls('4.2').value, 26);
  assert.equal(parseOversToLegalBalls('4.6').state, 'INVALID_IMPLAUSIBLE');
  assert.equal(parseOversToLegalBalls('4.10').state, 'INVALID_IMPLAUSIBLE');
});

test('a complete batter receives a batting rating', () => {
  const result = calculatePlayerRating(completeBatter);
  assert.ok(result.components.batting.score !== null);
  assert.ok(result.overallRating !== null);
  assert.ok(result.confidence.score >= 0.20);
  assert.ok(['PROVISIONAL', 'MODERATE', 'RATED'].includes(result.ratingStatus));
});

test('a complete bowler receives a bowling rating', () => {
  const result = calculatePlayerRating(completeBowler);
  assert.ok(result.components.bowling.score !== null);
  assert.ok(result.overallRating !== null);
  assert.ok(result.confidence.score >= 0.20);
});

test('an all-rounder is rated only when both batting and bowling components are available', () => {
  const result = calculatePlayerRating({
    ...completeBatter,
    ...completeBowler,
    role: 'ALL_ROUNDER'
  });
  assert.ok(result.components.batting.score !== null);
  assert.ok(result.components.bowling.score !== null);
  assert.ok(result.overallRating !== null);
});

test('all-rounder with missing bowling evidence is not rated', () => {
  const result = calculatePlayerRating({
    ...completeBatter,
    role: 'ALL_ROUNDER',
    ballsBowledLegal: null,
    wickets: 4,
    runsConceded: 30
  });
  assert.equal(result.overallRating, null);
  assert.equal(result.ratingStatus, 'UNRATED_ROLE_INCOMPLETE');
  assert.ok(result.warnings.includes('ALL_ROUNDER_REQUIRES_BATTING_AND_BOWLING'));
});

test('verified zero wickets remains a valid bowling metric', () => {
  const result = calculatePlayerRating({
    role: 'BOWLER',
    ballsBowledLegal: 60,
    wickets: 0,
    runsConceded: 78
  });
  assert.equal(result.components.bowling.metrics.wicketsPerOver, 0);
  assert.ok(result.components.bowling.score !== null);
});

test('a batter rating does not require unrelated bowling statistics', () => {
  const result = calculatePlayerRating({
    ...completeBatter,
    ballsBowledLegal: null,
    wickets: null,
    runsConceded: null,
    coreDataSuspect: false
  });
  assert.ok(result.overallRating !== null);
  assert.ok(result.confidence.score >= 0.20);
});

test('a bowler rating does not require unrelated batting statistics', () => {
  const result = calculatePlayerRating({
    ...completeBowler,
    runs: null,
    ballsFaced: null,
    dismissals: null,
    inningsBatted: null,
    coreDataSuspect: false
  });
  assert.ok(result.overallRating !== null);
  assert.ok(result.confidence.score >= 0.20);
});

test('a wicketkeeper requires both batting and verified keeping evidence', () => {
  const result = calculatePlayerRating({
    ...completeBatter,
    role: 'WICKET_KEEPER',
    keepingTracked: true,
    inningsKept: 10,
    keeperCatches: 8,
    stumpings: 2
  });
  assert.ok(result.components.batting.score !== null);
  assert.ok(result.components.wicketkeeping.score !== null);
  assert.ok(result.overallRating !== null);
});

test('a wicketkeeper without verified keeping evidence is not rated', () => {
  const result = calculatePlayerRating({
    ...completeBatter,
    role: 'WICKET_KEEPER',
    keepingTracked: false,
    inningsKept: null,
    keeperCatches: null,
    stumpings: null
  });
  assert.equal(result.overallRating, null);
  assert.equal(result.ratingStatus, 'UNRATED_ROLE_INCOMPLETE');
});

test('adding unrelated player data cannot alter an existing player rating', () => {
  const original = calculatePlayerRating(completeBatter);
  // The rating engine is a single-player pure calculation: evaluating another
  // player's extreme statistics must not mutate or influence the first result.
  calculatePlayerRating({
    role: 'BOWLER',
    ballsBowledLegal: 6000,
    wickets: 900,
    runsConceded: 1000
  });
  const afterOtherPlayer = calculatePlayerRating(completeBatter);
  assert.deepEqual(afterOtherPlayer, original);
});

test('unknown role never receives an overall rating', () => {
  const result = calculatePlayerRating({
    role: 'UNKNOWN',
    runs: 20,
    ballsFaced: 20,
    dismissals: 1,
    inningsBatted: 1
  });
  assert.equal(result.overallRating, null);
});
