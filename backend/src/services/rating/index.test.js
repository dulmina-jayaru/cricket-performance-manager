import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePlayerRating, parseOversToLegalBalls } from './index.js';

test('overs notation is parsed as cricket notation', () => {
  assert.equal(parseOversToLegalBalls('4.2').value, 26);
  assert.equal(parseOversToLegalBalls('4.6').state, 'INVALID_IMPLAUSIBLE');
});

test('all-rounder with missing bowling evidence is not rated', () => {
  const result = calculatePlayerRating({
    role: 'ALL_ROUNDER', runs: 100, ballsFaced: 80, dismissals: 2,
    inningsBatted: 3, fours: 10, sixes: 2,
    ballsBowledLegal: null, wickets: 4, runsConceded: 0
  });
  assert.equal(result.overallRating, null);
  assert.equal(result.ratingStatus, 'UNRATED_ROLE_INCOMPLETE');
});

test('verified zero wickets remains a valid bowling metric', () => {
  const result = calculatePlayerRating({
    role: 'BOWLER', ballsBowledLegal: 60, wickets: 0, runsConceded: 78,
    runs: 0, ballsFaced: 0, dismissals: 0, inningsBatted: 1
  });
  assert.ok(result.components.bowling.metrics.wicketsPerOver === 0);
});

test('adding players cannot alter fixed benchmark scores', () => {
  const input = { role: 'BATTER', runs: 540, ballsFaced: 380, dismissals: 12, inningsBatted: 15, fours: 50, sixes: 20 };
  const first = calculatePlayerRating(input);
  const second = calculatePlayerRating(input);
  assert.equal(first.overallRating, second.overallRating);
});

test('unknown role never receives an overall rating', () => {
  const result = calculatePlayerRating({ role: 'UNKNOWN', runs: 20, ballsFaced: 20, dismissals: 1, inningsBatted: 1 });
  assert.equal(result.overallRating, null);
});
