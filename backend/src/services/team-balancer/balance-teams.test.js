import test from 'node:test';
import assert from 'node:assert/strict';
import { rateAllPlayers } from '../rating/player-rating.js';
import { buildBalancedTeams } from './balance-teams.js';

test('allocates every player exactly once with balanced sizes, roles, and ratings', () => {
  const rawPlayers = [
    { id: '1', full_name: 'WK One', primary_role: 'WICKET_KEEPER', matches_played: 10, total_runs: 320, total_wickets: 0, total_catches: 10, total_stumpings: 4 },
    { id: '2', full_name: 'WK Two', primary_role: 'WICKET_KEEPER', matches_played: 10, total_runs: 260, total_wickets: 0, total_catches: 8, total_stumpings: 2 },
    { id: '3', full_name: 'Bat Star', primary_role: 'BATTER', matches_played: 10, total_runs: 520, total_wickets: 1, total_catches: 5 },
    { id: '4', full_name: 'Bat Two', primary_role: 'BATTER', matches_played: 10, total_runs: 410, total_wickets: 0, total_catches: 4 },
    { id: '5', full_name: 'Bat Three', primary_role: 'BATTER', matches_played: 10, total_runs: 290, total_wickets: 0, total_catches: 3 },
    { id: '6', full_name: 'Bat Four', primary_role: 'BATTER', matches_played: 10, total_runs: 180, total_wickets: 0, total_catches: 2 },
    { id: '7', full_name: 'AR One', primary_role: 'ALL_ROUNDER', matches_played: 10, total_runs: 340, total_wickets: 16, total_catches: 6 },
    { id: '8', full_name: 'AR Two', primary_role: 'ALL_ROUNDER', matches_played: 10, total_runs: 260, total_wickets: 14, total_catches: 5 },
    { id: '9', full_name: 'Bowl Star', primary_role: 'BOWLER', matches_played: 10, total_runs: 50, total_wickets: 24, total_catches: 3 },
    { id: '10', full_name: 'Bowl Two', primary_role: 'BOWLER', matches_played: 10, total_runs: 40, total_wickets: 19, total_catches: 2 },
    { id: '11', full_name: 'Bowl Three', primary_role: 'BOWLER', matches_played: 10, total_runs: 30, total_wickets: 13, total_catches: 2 },
    { id: '12', full_name: 'Bowl Four', primary_role: 'BOWLER', matches_played: 10, total_runs: 20, total_wickets: 9, total_catches: 1 }
  ];

  const { players } = rateAllPlayers(rawPlayers);
  const result = buildBalancedTeams(players);

  assert.equal(result.teamA.player_count, 6);
  assert.equal(result.teamB.player_count, 6);
  assert.equal(result.balance.player_count_difference, 0);

  // Every player assigned exactly once
  const allIds = [...result.teamA.players, ...result.teamB.players].map((p) => p.id);
  assert.equal(new Set(allIds).size, 12);

  // Each team gets 1 wicketkeeper and balanced roles
  assert.equal(result.teamA.role_counts.WICKET_KEEPER, 1);
  assert.equal(result.teamB.role_counts.WICKET_KEEPER, 1);
  assert.equal(result.teamA.role_counts.ALL_ROUNDER, 1);
  assert.equal(result.teamB.role_counts.ALL_ROUNDER, 1);

  // Rating difference should be very small
  assert.ok(
    result.balance.rating_difference <= 5,
    `Expected rating_difference <= 5, got ${result.balance.rating_difference}`
  );
});

test('is deterministic across repeated invocations', () => {
  const rawPlayers = Array.from({ length: 8 }, (_, idx) => ({
    id: `p${idx + 1}`,
    full_name: `Player ${idx + 1}`,
    primary_role: ['BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER'][idx % 4],
    matches_played: 5,
    total_runs: (idx + 1) * 40,
    total_wickets: (8 - idx) * 2
  }));

  const { players } = rateAllPlayers(rawPlayers);
  const run1 = buildBalancedTeams(players);
  const run2 = buildBalancedTeams(players);

  assert.deepEqual(
    run1.teamA.players.map((p) => p.id),
    run2.teamA.players.map((p) => p.id)
  );
  assert.deepEqual(
    run1.teamB.players.map((p) => p.id),
    run2.teamB.players.map((p) => p.id)
  );
});

test('rejects pools with fewer than 2 players', () => {
  assert.throws(() => buildBalancedTeams([{ id: 'p1', full_name: 'Solo', primary_role: 'BATTER', overall_rating: 50 }]));
});
