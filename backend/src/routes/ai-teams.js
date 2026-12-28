import { Router } from 'express';
import { pool } from '../config/db.js';
import { assessPlayer } from '../services/ai-team-generator/assessment.js';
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
  const evaluated=result.rows.map(row=>{
   const p=assessPlayer(row,format);
   return {...p,
    official_rating:row.official_rating===null?null:Number(row.official_rating),
    official_confidence:row.official_confidence===null?null:Number(row.official_confidence),
    official_rating_status:row.official_rating_status||'NOT_CALCULATED',
    ai_rating:null,ai_confidence:null,ai_components:null,ai_assessment:null,
    ai_source:'DISABLED',
    combined_selection_score:null,
    selection_score:p.mathematical_rating,
    selection_score_source:p.data_quality==='NO_STATS_PROVISIONAL'?'Neutral provisional score · no recorded runs/wickets':'Simple runs + wickets mathematical score'
   };
  });
  const teams=optimizeTwoTeams(evaluated);
  return res.json({success:true,format,mode:'SIMPLE_RUNS_WICKETS',generated_at:new Date().toISOString(),
   rating_policy:{mathematical:'Simple 0–100 score from recorded runs and wickets, adjusted for appearances and playing role. No minimum sample requirements.',ai:'Disabled; team generation does not call an external AI provider.',combined:'Not used; the simple mathematical score is the selection score.',ba_macr:'Displayed separately; read-only and unchanged.'},
   provider_status:{available:false,status:'disabled',provider:'none',model:null,message:'AI provider removed from team generation. Scores are calculated locally.'},
   players:evaluated,teamA:teams.teamA,teamB:teams.teamB,balance:teams.balance,
   message:'Calculated a 0–100 runs-and-wickets score for every active player and balanced the two teams.'
  });
 }catch(error){
  console.error('Independent team generator error:',error);
  if(error.code==='42P01'||error.code==='42703') return res.status(503).json({success:false,error:'Required performance columns are missing. Confirm migrations 004–006 are applied.'});
  return res.status(500).json({success:false,error:'Could not calculate player ratings and teams.'});
 }
});
export default router;
