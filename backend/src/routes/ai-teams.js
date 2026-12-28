import { Router } from 'express';
import { pool } from '../config/db.js';
import { assessPlayer } from '../services/ai-team-generator/assessment.js';
import { ratePlayers } from '../services/ai-team-generator/ai-player-rater.js';
import { optimizeTwoTeams } from '../services/ai-team-generator/optimizer.js';

const router=Router();
const formats=new Set(['T10','T20','ODI','TEST','CUSTOM']);
const rateLimits=new Map();
function allow(ip){
 const now=Date.now(); const x=rateLimits.get(ip);
 if(!x||now-x.start>60000){rateLimits.set(ip,{start:now,count:1});return true;}
 x.count++;return x.count<=8;
}
router.post('/generate',async(req,res)=>{
 const ip=req.ip||'unknown'; if(!allow(ip)) return res.status(429).json({success:false,error:'Too many requests. Wait one minute.'});
 const format=String(req.body?.format||'T20').toUpperCase();
 if(!formats.has(format)) return res.status(400).json({success:false,error:'Unsupported format.'});
 const ids=Array.isArray(req.body?.playerIds)?[...new Set(req.body.playerIds.map(String))]:null;
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(ids&&(ids.length<2||ids.length>60||ids.some(x=>!uuid.test(x)))) return res.status(400).json({success:false,error:'Select 2–60 valid unique player IDs.'});
 try{
  const result=await pool.query(`
   SELECT p.id,p.full_name,p.primary_role,p.batting_style,p.bowling_style,
    COUNT(DISTINCT mp.match_id)::int AS appearances,
    COUNT(DISTINCT mp.match_id) FILTER(WHERE mp.batting_tracked)::int AS batting_tracked_matches,
    SUM(mp.runs_scored) FILTER(WHERE mp.batting_tracked) AS batting_runs,
    SUM(mp.balls_faced) FILTER(WHERE mp.batting_tracked) AS batting_balls_faced,
    SUM(mp.fours) FILTER(WHERE mp.batting_tracked) AS batting_fours,
    SUM(mp.sixes) FILTER(WHERE mp.batting_tracked) AS batting_sixes,
    COUNT(DISTINCT mp.match_id) FILTER(WHERE mp.bowling_tracked)::int AS bowling_tracked_matches,
    SUM(mp.wickets_taken) FILTER(WHERE mp.bowling_tracked) AS bowling_wickets,
    SUM(mp.balls_bowled_legal) FILTER(WHERE mp.bowling_tracked) AS bowling_legal_balls,
    SUM(mp.runs_conceded) FILTER(WHERE mp.bowling_tracked) AS bowling_runs_conceded,
    COUNT(DISTINCT mp.match_id) FILTER(WHERE mp.fielding_tracked)::int AS fielding_tracked_matches,
    SUM(mp.catches) FILTER(WHERE mp.fielding_tracked) AS fielding_catches,
    SUM(mp.run_outs) FILTER(WHERE mp.fielding_tracked) AS fielding_run_outs,
    COUNT(DISTINCT mp.match_id) FILTER(WHERE mp.keeping_tracked)::int AS keeping_tracked_matches,
    SUM(mp.stumpings) FILTER(WHERE mp.keeping_tracked) AS keeping_stumpings,
    p.career_matches_played,p.career_total_runs,p.career_total_balls_faced,p.career_strike_rate,
    p.career_total_fours,p.career_total_sixes,p.career_total_wickets,p.career_total_runs_conceded,
    p.career_total_catches,p.career_total_run_outs,p.career_total_stumpings,
    latest.overall_rating AS official_rating,latest.confidence_score AS official_confidence,latest.rating_status AS official_rating_status
   FROM players p
   LEFT JOIN manual_performances mp ON mp.player_id=p.id AND EXISTS(
    SELECT 1 FROM matches mx WHERE mx.id=mp.match_id AND mx.match_format=$1 AND mx.status='COMPLETED'
   )
   LEFT JOIN LATERAL (
    SELECT pr.overall_rating,pr.confidence_score,pr.rating_status FROM player_ratings pr
    WHERE pr.player_id=p.id AND pr.format=$1 ORDER BY pr.computed_at DESC,pr.id DESC LIMIT 1
   ) latest ON TRUE
   WHERE p.is_active=TRUE AND ($2::uuid[] IS NULL OR p.id=ANY($2::uuid[]))
   GROUP BY p.id,latest.overall_rating,latest.confidence_score,latest.rating_status ORDER BY p.full_name
  `,[format,ids]);
  if(ids&&result.rowCount!==ids.length) return res.status(400).json({success:false,error:'A selected player is missing or inactive.'});
  if(result.rowCount<2) return res.status(400).json({success:false,error:'At least two active players are required.'});
  const mathematical=result.rows.map(row=>assessPlayer(row,format));
  // Supply both raw sources to the AI so it can reason about discrepancies
  // without receiving a reconciled null as though it were the only evidence.
  const aiInput=mathematical.map((player,index)=>{
   const row=result.rows[index];
   return {...player,raw_sources:{
    batting_style:row.batting_style,bowling_style:row.bowling_style,career_profile:{matches:row.career_matches_played,runs:row.career_total_runs,balls_faced:row.career_total_balls_faced,strike_rate:row.career_strike_rate,fours:row.career_total_fours,sixes:row.career_total_sixes,wickets:row.career_total_wickets,runs_conceded:row.career_total_runs_conceded,catches:row.career_total_catches,run_outs:row.career_total_run_outs,stumpings:row.career_total_stumpings},
    completed_match_records:{appearances:row.appearances,batting_tracked_matches:row.batting_tracked_matches,runs:row.batting_runs,balls_faced:row.batting_balls_faced,fours:row.batting_fours,sixes:row.batting_sixes,bowling_tracked_matches:row.bowling_tracked_matches,wickets:row.bowling_wickets,legal_balls_bowled:row.bowling_legal_balls,runs_conceded:row.bowling_runs_conceded,fielding_tracked_matches:row.fielding_tracked_matches,catches:row.fielding_catches,run_outs:row.fielding_run_outs,keeping_tracked_matches:row.keeping_tracked_matches,stumpings:row.keeping_stumpings}
   }};
  });
  const ai=await ratePlayers(aiInput,format);
  const aiById=new Map(ai.ratings.map(x=>[x.id,x]));
  const evaluated=mathematical.map((p,index)=>{
   const raw=result.rows[index];
   const a=aiById.get(p.id)||null;
   // AI assessment is deliberately independent of mathematical eligibility. Every
   // player receives an AI score when the provider returns a valid full response.
   // Evidence warnings reduce AI confidence but never suppress the assessment.
   const usableAi=a;
   const combined=p.mathematical_rating!==null&&usableAi
    ?Math.round((p.mathematical_rating*.5+usableAi.ai_rating*.5)*10)/10:null;
   const selectionScore=combined??p.mathematical_rating??usableAi?.ai_rating??null;
   const selectionSource=combined!==null?'50% Mathematical + 50% AI':p.mathematical_rating!==null?(usableAi?.ai_source==='LOCAL_PROVISIONAL'?'Mathematical only · AI provider unavailable':'Mathematical only · AI unavailable'):usableAi?.ai_source==='LOCAL_PROVISIONAL'?'Local provisional score · AI provider unavailable':usableAi?'AI only · mathematical rating unavailable':'Not scored';
   const aiWarnings=[...(usableAi?.ai_warnings||[]),...p.warnings];
   return {...p,official_rating:raw.official_rating===null?null:Number(raw.official_rating),official_confidence:raw.official_confidence===null?null:Number(raw.official_confidence),official_rating_status:raw.official_rating_status||'NOT_CALCULATED',ai_rating:usableAi?.ai_rating??null,ai_confidence:usableAi?.ai_confidence??null,
    ai_components:usableAi?.ai_components??null,ai_assessment:usableAi?.ai_assessment??null,ai_source:usableAi?.ai_source||'AI_PROVIDER',
    ai_evidence_used:usableAi?.ai_evidence_used??[],ai_warnings:aiWarnings.slice(0,10),
    combined_selection_score:combined,
    selection_score:selectionScore,
    selection_score_source:selectionSource
   };
  });
  const teams=optimizeTwoTeams(evaluated);
  return res.json({success:true,format,mode:'INDEPENDENT_MATH_AI',generated_at:new Date().toISOString(),
   rating_policy:{mathematical:'Independent fixed-format cricket benchmark calculation',ai:'Groq/OpenRouter assessment when available; otherwise a clearly labelled local provisional score ensures every player has a 0–100 value. Mathematical score is excluded from AI input.',combined:'50% mathematical + 50% AI only when both scores are valid; otherwise the separate AI or mathematical score may be used for provisional team balancing',ba_macr:'Displayed separately; read-only and excluded from the combined score'},
   provider_status:{available:ai.available,status:ai.status,provider:ai.provider||process.env.AI_PROVIDER||'groq',model:ai.model||null,message:ai.message||null},
   players:evaluated,teamA:teams.teamA,teamB:teams.teamB,balance:teams.balance,
   message:ai.available?'AI assessment returned for every selected player.':'Every player has a 0–100 provisional score; provider failures are clearly distinguished from provider-generated AI assessments.'
  });
 }catch(error){
  console.error('Independent team generator error:',error);
  if(error.code==='42P01'||error.code==='42703') return res.status(503).json({success:false,error:'Required performance columns are missing. Confirm migrations 004–006 are applied.'});
  return res.status(500).json({success:false,error:'Could not calculate player ratings and teams.'});
 }
});
export default router;
