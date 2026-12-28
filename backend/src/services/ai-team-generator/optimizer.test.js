import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlayerStrength, optimizeTwoTeams } from './optimizer.js';

test('players without verified evidence receive a neutral provisional estimate', () => {
  const player = buildPlayerStrength({
    id: 'p1', full_name: 'Unknown', primary_role: 'BATTER',
    appearances: 3, batting_tracked_matches: 0
  });
  assert.equal(player.strength, 50);
  assert.equal(player.confidence, 0);
  assert.match(player.strengthSource, /Neutral baseline/);
});

test('verified batting evidence produces a separate provisional strength', () => {
  const player = buildPlayerStrength({
    id: 'p1', full_name: 'Batter', primary_role: 'BATTER',
    appearances: 4, batting_tracked_matches: 4,
    batting_runs: 120, batting_balls_faced: 80
  });
  assert.ok(player.strength > 50);
  assert.ok(player.confidence > 0);
  assert.equal(player.evidence.batting, 'AVAILABLE');
});

test('all-rounder with only batting evidence does not receive a complete two-discipline profile', () => {
  const player = buildPlayerStrength({
    id: 'p1', full_name: 'Allrounder', primary_role: 'ALL_ROUNDER',
    appearances: 4, batting_tracked_matches: 4,
    batting_runs: 120, batting_balls_faced: 80,
    bowling_tracked_matches: 0
  });
  assert.equal(player.evidence.batting, 'AVAILABLE');
  assert.equal(player.evidence.bowling, 'INSUFFICIENT');
  assert.ok(player.confidence < 50, 'one discipline must not create high-confidence all-rounder evidence');
});

test('optimizer allocates every player once and keeps team sizes within one', () => {
  const rows = Array.from({ length: 20 }, (_, index) => ({
    id: 'p' + index,
    full_name: 'Player ' + index,
    primary_role: ['BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER'][index % 4],
    appearances: 5,
    batting_tracked_matches: 0,
    bowling_tracked_matches: 0,
    fielding_tracked_matches: 0,
    keeping_tracked_matches: 0
  }));
  const result = optimizeTwoTeams(rows, 100);
  const ids = [...result.teamA.players, ...result.teamB.players].map(player => player.id);
  assert.equal(ids.length, 20);
  assert.equal(new Set(ids).size, 20);
  assert.ok(Math.abs(result.teamA.players.length - result.teamB.players.length) <= 1);
});

test('official BA-MACR snapshot is read-only input and confidence shrinks its effect', () => {
  const player = buildPlayerStrength({
    id: 'p1', full_name: 'Rated', primary_role: 'BATTER',
    appearances: 2, batting_tracked_matches: 0,
    official_rating: 90, official_confidence: 0.5
  });
  assert.equal(player.strength, 70);
  assert.match(player.strengthSource, /BA-MACR/);
});
