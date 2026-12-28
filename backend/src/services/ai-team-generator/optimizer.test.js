import test from 'node:test';
import assert from 'node:assert/strict';
import { assessPlayer } from './assessment.js';
import { optimizeTwoTeams } from './optimizer.js';

test('mathematical rating uses actual batting stats and remains separate from BA-MACR',()=>{
 const p=assessPlayer({id:'p1',full_name:'Batter',primary_role:'BATTER',appearances:4,batting_tracked_matches:4,batting_runs:120,batting_balls_faced:80,batting_fours:10,batting_sixes:3},'T20');
 assert.ok(p.mathematical_rating>0);
 assert.equal(p.data_quality,'AVAILABLE');
 assert.equal(p.ai_rating,undefined);
});
test('missing evidence is unavailable, never fabricated as 50',()=>{
 const p=assessPlayer({id:'p2',full_name:'Unknown',primary_role:'BATTER',appearances:2},'T20');
 assert.equal(p.mathematical_rating,null);
 assert.equal(p.mathematical_confidence,0);
 assert.equal(p.data_quality,'INSUFFICIENT');
});
test('career totals that disagree with match records are flagged and not scored',()=>{
 const p=assessPlayer({id:'p3',full_name:'Conflict',primary_role:'BATTER',appearances:2,batting_tracked_matches:2,batting_runs:8,batting_balls_faced:10,career_total_runs:30,career_total_balls_faced:10},'T20');
 assert.equal(p.mathematical_rating,null);
 assert.equal(p.data_quality,'CONFLICTED');
 assert.ok(p.warnings.length>0);
});
test('all-rounder needs batting and bowling evidence',()=>{
 const p=assessPlayer({id:'p4',full_name:'Allrounder',primary_role:'ALL_ROUNDER',appearances:4,batting_tracked_matches:4,batting_runs:100,batting_balls_faced:80},'T20');
 assert.equal(p.mathematical_rating,null);
});
test('bowling uses legal balls and never parses decimal overs',()=>{
 const p=assessPlayer({id:'p5',full_name:'Bowler',primary_role:'BOWLER',appearances:3,bowling_tracked_matches:3,bowling_wickets:5,bowling_runs_conceded:40,bowling_legal_balls:36},'T20');
 assert.ok(p.mathematical_rating>0);
 assert.equal(p.evidence.legal_balls_bowled,36);
});
test('optimizer allocates each player exactly once and balances sizes',()=>{
 const players=Array.from({length:10},(_,i)=>({id:'p'+i,full_name:'Player '+i,primary_role:['BATTER','BOWLER','ALL_ROUNDER','WICKET_KEEPER'][i%4],mathematical_rating:60+i,ai_rating:55+i,combined_selection_score:57.5+i,selection_score:57.5+i}));
 const r=optimizeTwoTeams(players,100);
 const all=[...r.teamA.players,...r.teamB.players];
 assert.equal(all.length,10);assert.equal(new Set(all.map(p=>p.id)).size,10);
 assert.ok(Math.abs(r.teamA.players.length-r.teamB.players.length)<=1);
});
test('optimizer keeps unscored players visibly unscored',()=>{
 const r=optimizeTwoTeams([{id:'a',primary_role:'BATTER',selection_score:null},{id:'b',primary_role:'BOWLER',selection_score:null}],20);
 assert.equal([...r.teamA.players,...r.teamB.players].filter(p=>p.selection_score===null).length,2);
});

test('wicketkeeper requires both batting and keeping or fielding evidence',()=>{
 const p=assessPlayer({id:'wk',full_name:'Keeper',primary_role:'WICKET_KEEPER',appearances:4,batting_tracked_matches:4,batting_runs:40,batting_balls_faced:35},'T20');
 assert.equal(p.mathematical_rating,null);
});
test('profile-only career appearance count is retained and marked provisional',()=>{
 const p=assessPlayer({id:'legacy',full_name:'Legacy',primary_role:'BATTER',appearances:0,career_matches_played:4,career_total_runs:80,career_total_balls_faced:70},'T20');
 assert.equal(p.appearances,4);
 assert.equal(p.data_quality,'PROVISIONAL');
 assert.ok(p.mathematical_rating!==null);
 assert.ok(p.mathematical_confidence<=35);
});

test('one ball faced is not enough to publish a mathematical or AI-eligible rating',()=>{
 const p=assessPlayer({id:'tiny',full_name:'Tiny sample',primary_role:'BATTER',appearances:1,batting_tracked_matches:1,batting_runs:0,batting_balls_faced:1,batting_fours:0,batting_sixes:0},'T20');
 assert.equal(p.mathematical_rating,null);
 assert.equal(p.data_quality,'INSUFFICIENT');
 assert.ok(p.warnings.some(x=>x.includes('INSUFFICIENT_BATTING_SAMPLE')));
});
test('one over of bowling is not enough to publish a T20 bowling rating',()=>{
 const p=assessPlayer({id:'short-bowler',full_name:'Short sample',primary_role:'BOWLER',appearances:1,bowling_tracked_matches:1,bowling_wickets:0,bowling_runs_conceded:4,bowling_legal_balls:6},'T20');
 assert.equal(p.mathematical_rating,null);
 assert.equal(p.data_quality,'INSUFFICIENT');
 assert.ok(p.warnings.some(x=>x.includes('INSUFFICIENT_BOWLING_SAMPLE')));
});
test('conflict in an unrelated component does not invalidate a batter rating',()=>{
 const p=assessPlayer({id:'bat-only',full_name:'Batter',primary_role:'BATTER',appearances:4,batting_tracked_matches:4,batting_runs:80,batting_balls_faced:60,batting_fours:8,batting_sixes:2,career_total_wickets:8,bowling_wickets:2},'T20');
 assert.ok(p.mathematical_rating!==null);
 assert.equal(p.data_quality,'AVAILABLE');
});
