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

  const allIds = [...result.teamA.players, ...result.teamB.players].map((p) => p.id);
  assert.equal(new Set(allIds).size, 12);

  assert.equal(result.teamA.role_counts.WICKET_KEEPER, 1);
  assert.equal(result.teamB.role_counts.WICKET_KEEPER, 1);
  assert.equal(result.teamA.role_counts.ALL_ROUNDER, 1);
  assert.equal(result.teamB.role_counts.ALL_ROUNDER, 1);

  assert.ok(result.balance.rating_difference <= 5);
  assert.ok(result.balance.top_core_difference <= 5);
});

test('prevents star-stacking and splits provisional players evenly on skewed pools', () => {
  const skewedPool = [
    { id: '1', full_name: 'Star One', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 120, total_wickets: 5 },
    { id: '2', full_name: 'Star Two', primary_role: 'BATTER', matches_played: 1, total_runs: 70, total_wickets: 3 },
    { id: '3', full_name: 'Star Three', primary_role: 'ALL_ROUNDER', matches_played: 1, total_runs: 70, total_wickets: 2 },
    { id: '4', full_name: 'Star Four', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 21, total_wickets: 7 },
    { id: '5', full_name: 'Star Five', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 17, total_wickets: 7 },
    { id: '6', full_name: 'Mid One', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 27, total_wickets: 5 },
    { id: '7', full_name: 'Mid Two', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 65, total_wickets: 2 },
    { id: '8', full_name: 'Prov One', primary_role: 'BOWLER', matches_played: 0, total_runs: 0, total_wickets: 0 },
    { id: '9', full_name: 'Prov Two', primary_role: 'BATTER', matches_played: 0, total_runs: 0, total_wickets: 0 },
    { id: '10', full_name: 'Active Mid', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 26, total_wickets: 2 },
    { id: '11', full_name: 'Low One', primary_role: 'BATTER', matches_played: 1, total_runs: 0, total_wickets: 0 },
    { id: '12', full_name: 'Low Two', primary_role: 'BOWLER', matches_played: 2, total_runs: 0, total_wickets: 0 },
    { id: '13', full_name: 'Low Three', primary_role: 'BATTER', matches_played: 1, total_runs: 1, total_wickets: 0 },
    { id: '14', full_name: 'Low Four', primary_role: 'BATTER', matches_played: 1, total_runs: 0, total_wickets: 0 },
    { id: '15', full_name: 'Low Five', primary_role: 'BOWLER', matches_played: 1, total_runs: 0, total_wickets: 0 },
    { id: '16', full_name: 'Low Six', primary_role: 'BATTER', matches_played: 2, total_runs: 0, total_wickets: 0 }
  ];

  const { players } = rateAllPlayers(skewedPool);
  const byId = new Map(players.map((p) => [p.id, p]));

  // Active player with 26 runs & 2 wickets outranks 0-match provisional batter and has higher batting score
  assert.ok(byId.get('10').overall_rating > byId.get('9').overall_rating);
  assert.ok(byId.get('10').batting_score > byId.get('8').batting_score);

  const result = buildBalancedTeams(players);

  // Rank #1 and Rank #2 must be on opposite teams
  const aIds = new Set(result.teamA.players.map((p) => p.id));
  const bIds = new Set(result.teamB.players.map((p) => p.id));
  assert.notEqual(aIds.has('1'), aIds.has('2'));
  assert.notEqual(bIds.has('1'), bIds.has('2'));

  // Provisional players split 1 vs 1
  assert.equal(result.teamA.provisional_count, 1);
  assert.equal(result.teamB.provisional_count, 1);

  // Top-4 core strength gap stays tight
  assert.ok(
    result.balance.top_core_difference <= 4,
    `Expected top_core_difference <= 4, got ${result.balance.top_core_difference}`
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

test('respects locked players when dragged across teams and automatically rebalances unlocked players', () => {
  const rawPlayers = [
    { id: '1', full_name: 'Sithum', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 120, total_wickets: 5 },
    { id: '2', full_name: 'Menula', primary_role: 'BATTER', matches_played: 1, total_runs: 70, total_wickets: 3 },
    { id: '3', full_name: 'Vidusha', primary_role: 'ALL_ROUNDER', matches_played: 1, total_runs: 70, total_wickets: 2 },
    { id: '4', full_name: 'Vihaga', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 21, total_wickets: 7 },
    { id: '5', full_name: 'Arunalu', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 17, total_wickets: 7 },
    { id: '6', full_name: 'Dulmina', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 27, total_wickets: 5 },
    { id: '7', full_name: 'Senith', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 65, total_wickets: 2 },
    { id: '8', full_name: 'Thenuja', primary_role: 'ALL_ROUNDER', matches_played: 2, total_runs: 26, total_wickets: 2 },
    { id: '9', full_name: 'Oshada', primary_role: 'BATTER', matches_played: 1, total_runs: 10, total_wickets: 0 },
    { id: '10', full_name: 'Vethuja', primary_role: 'BOWLER', matches_played: 2, total_runs: 13, total_wickets: 1 }
  ];

  const { players } = rateAllPlayers(rawPlayers);
  const initial = buildBalancedTeams(players);

  // Move Sithum (#1) to whichever team he is NOT currently on
  const sithumOnA = initial.teamA.players.some((p) => p.id === '1');
  const rebalanced = buildBalancedTeams(
    players,
    sithumOnA ? { lockedTeamB: ['1'] } : { lockedTeamA: ['1'] }
  );

  // Sithum must now be locked on his destination team
  const targetTeam = sithumOnA ? rebalanced.teamB : rebalanced.teamA;
  const otherTeam = sithumOnA ? rebalanced.teamA : rebalanced.teamB;
  assert.ok(targetTeam.players.some((p) => p.id === '1' && p.is_locked === true));

  // Menula (#2) should automatically adjust to the opposite team to keep skills balanced
  assert.ok(otherTeam.players.some((p) => p.id === '2'));
  assert.equal(rebalanced.balance.player_count_difference, 0);
  assert.ok(
    rebalanced.balance.rating_difference <= 4,
    `Expected rebalanced rating_difference <= 4, got ${rebalanced.balance.rating_difference}`
  );
  assert.ok(
    rebalanced.balance.top_core_difference <= 5,
    `Expected rebalanced top_core_difference <= 5, got ${rebalanced.balance.top_core_difference}`
  );
});
