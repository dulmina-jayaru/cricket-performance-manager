import test from 'node:test';
import assert from 'node:assert/strict';
import { rateAllPlayers, RATING_MODEL_VERSION } from './player-rating.js';

test('rates players relative to the whole database using runs, wickets, and fielding', () => {
  const players = [
    { id: 'p1', full_name: 'Top Batter', primary_role: 'BATTER', matches_played: 10, total_runs: 500, total_wickets: 0, total_catches: 5, total_run_outs: 1, total_stumpings: 0 },
    { id: 'p2', full_name: 'Top Bowler', primary_role: 'BOWLER', matches_played: 10, total_runs: 40, total_wickets: 25, total_catches: 3, total_run_outs: 0, total_stumpings: 0 },
    { id: 'p3', full_name: 'Elite All-Rounder', primary_role: 'ALL_ROUNDER', matches_played: 10, total_runs: 380, total_wickets: 18, total_catches: 6, total_run_outs: 2, total_stumpings: 0 },
    { id: 'p4', full_name: 'Struggling Batter', primary_role: 'BATTER', matches_played: 10, total_runs: 80, total_wickets: 0, total_catches: 1, total_run_outs: 0, total_stumpings: 0 }
  ];

  const result = rateAllPlayers(players);

  assert.equal(result.model_version, RATING_MODEL_VERSION);
  assert.equal(result.database_summary.total_players, 4);
  assert.equal(result.database_summary.rated_players, 4);
  assert.equal(result.players.length, 4);

  const byId = new Map(result.players.map((p) => [p.id, p]));
  assert.equal(byId.get('p1').batting_score, 100);
  assert.equal(byId.get('p2').bowling_score, 100);
  assert.ok(byId.get('p1').overall_rating > byId.get('p4').overall_rating);
  assert.ok(byId.get('p3').overall_rating > 65);
  assert.equal(result.players[0].rank, 1);
  assert.equal(result.players[3].rank, 4);
});

test('prevents a 1-match outlier from outranking a consistent 10-match top performer', () => {
  const players = [
    { id: 'p1', full_name: 'Consistent Star', primary_role: 'BATTER', matches_played: 10, total_runs: 450, total_wickets: 0 },
    { id: 'p2', full_name: 'One Match Wonder', primary_role: 'BATTER', matches_played: 1, total_runs: 50, total_wickets: 0 },
    { id: 'p3', full_name: 'Average Batter', primary_role: 'BATTER', matches_played: 10, total_runs: 150, total_wickets: 0 }
  ];

  const result = rateAllPlayers(players);
  const byId = new Map(result.players.map((p) => [p.id, p]));

  assert.ok(
    byId.get('p1').overall_rating > byId.get('p2').overall_rating,
    `Expected Consistent Star (${byId.get('p1').overall_rating}) > One Match Wonder (${byId.get('p2').overall_rating})`
  );
  assert.ok(byId.get('p2').overall_rating > byId.get('p3').overall_rating);
});

test('gives provisional players with 0 matches a database-average rating without crashing', () => {
  const players = [
    { id: 'p1', full_name: 'High Scorer', primary_role: 'BATTER', matches_played: 5, total_runs: 250, total_wickets: 0 },
    { id: 'p2', full_name: 'Low Scorer', primary_role: 'BATTER', matches_played: 5, total_runs: 25, total_wickets: 0 },
    { id: 'p3', full_name: 'New Player', primary_role: 'BATTER', matches_played: 0, total_runs: 0, total_wickets: 0 }
  ];

  const result = rateAllPlayers(players);
  const byId = new Map(result.players.map((p) => [p.id, p]));

  assert.equal(byId.get('p3').rating_status, 'PROVISIONAL');
  assert.ok(byId.get('p3').overall_rating > byId.get('p2').overall_rating);
  assert.ok(byId.get('p3').overall_rating < byId.get('p1').overall_rating);
  assert.equal(result.database_summary.provisional_players, 1);
});

test('redistributes weights cleanly when no fielding or bowling data exists in the database', () => {
  const players = [
    { id: 'p1', full_name: 'Batter A', primary_role: 'BATTER', matches_played: 4, total_runs: 200, total_wickets: 0 },
    { id: 'p2', full_name: 'Batter B', primary_role: 'BATTER', matches_played: 4, total_runs: 40, total_wickets: 0 }
  ];

  const result = rateAllPlayers(players);
  const byId = new Map(result.players.map((p) => [p.id, p]));

  assert.equal(byId.get('p1').bowling_score, null);
  assert.equal(byId.get('p1').fielding_score, null);
  assert.equal(byId.get('p1').overall_rating, 100);
  assert.equal(byId.get('p2').overall_rating, 0);
});

test('handles empty database and all-zero database safely', () => {
  const empty = rateAllPlayers([]);
  assert.equal(empty.players.length, 0);

  const zeroStats = rateAllPlayers([
    { id: 'p1', full_name: 'A', primary_role: 'BATTER', matches_played: 0, total_runs: 0, total_wickets: 0 },
    { id: 'p2', full_name: 'B', primary_role: 'BOWLER', matches_played: 0, total_runs: 0, total_wickets: 0 }
  ]);
  assert.equal(zeroStats.players[0].overall_rating, 50);
  assert.equal(zeroStats.players[1].overall_rating, 50);
});
