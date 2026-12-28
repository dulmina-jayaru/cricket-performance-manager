const clamp = (n, lo=0, hi=100) => Math.max(lo, Math.min(hi, n));
const num = v => v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null;
const round = n => n === null ? null : Math.round(n * 10) / 10;
const close = (a,b) => a !== null && b !== null && Math.abs(a-b) <= Math.max(2, Math.abs(b)*0.05);

function reconcile(profile, tracked, field, warnings) {
  const p = num(profile);
  const t = num(tracked);
  if (p !== null && t !== null && !close(p,t)) {
    warnings.push(field + ' profile total differs from match-record total');
    return { value: null, source: 'CONFLICT', conflict: true };
  }
  if (t !== null) return { value:t, source:'MATCH_RECORDS', conflict:false };
  if (p !== null) return { value:p, source:'CAREER_PROFILE', conflict:false };
  return { value:null, source:'MISSING', conflict:false };
}

export function assessPlayer(row, format='T20') {
  const warnings=[];
  const role=String(row.primary_role || 'OTHER').toUpperCase();
  const appearances = (num(row.appearances) || num(row.career_matches_played) || 0);
  const runs = reconcile(row.career_total_runs,row.batting_runs,'Runs',warnings);
  const balls = reconcile(row.career_total_balls_faced,row.batting_balls_faced,'Balls faced',warnings);
  const fours = reconcile(row.career_total_fours,row.batting_fours,'Fours',warnings);
  const sixes = reconcile(row.career_total_sixes,row.batting_sixes,'Sixes',warnings);
  const wickets = reconcile(row.career_total_wickets,row.bowling_wickets,'Wickets',warnings);
  const conceded = reconcile(row.career_total_runs_conceded,row.bowling_runs_conceded,'Runs conceded',warnings);
  const catches = reconcile(row.career_total_catches,row.fielding_catches,'Catches',warnings);
  const runouts = reconcile(row.career_total_run_outs,row.fielding_run_outs,'Run-outs',warnings);
  const stumpings = reconcile(row.career_total_stumpings,row.keeping_stumpings,'Stumpings',warnings);
  const legalBalls = num(row.bowling_legal_balls);
  const hasConflict = [runs,balls,fours,sixes,wickets,conceded,catches,runouts,stumpings].some(x=>x.conflict);
  const usedUnscopedProfile = [runs,balls,wickets,conceded,catches,runouts,stumpings].some(x=>x.source==='CAREER_PROFILE');
  if (usedUnscopedProfile) warnings.push('Some career profile totals are not format-scoped; verify they belong to ' + format + '.');
  const trackedBat = Number(row.batting_tracked_matches||0)>0;
  const trackedBowl = Number(row.bowling_tracked_matches||0)>0;
  const battingConflict = runs.conflict || balls.conflict;
  const bowlingConflict = wickets.conflict || conceded.conflict;
  const battingValid = !battingConflict && runs.value !== null && balls.value !== null && balls.value > 0 && runs.value >= 0;
  const bowlingValid = !bowlingConflict && wickets.value !== null && conceded.value !== null && legalBalls !== null && legalBalls > 0;
  const formatKey = String(format).toUpperCase();
  const anchors = ({T10:{sr:150,econ:8.5,rpo:1.25,runs:100},T20:{sr:140,econ:8,rpo:1.1,runs:200},ODI:{sr:90,econ:5.8,rpo:.55,runs:500},TEST:{sr:60,econ:3.5,rpo:.25,runs:800},CUSTOM:{sr:140,econ:8,rpo:1.1,runs:200}})[formatKey] || {sr:140,econ:8,rpo:1.1,runs:200};
  let batting=null, bowling=null, fielding=null, keeping=null;
  if (battingValid) {
    const sr=runs.value*100/balls.value;
    const boundaryRuns=(fours.value||0)*4+(sixes.value||0)*6;
    const boundaryShare=runs.value>0?clamp(boundaryRuns/runs.value,0,1):0;
    batting=clamp(35*clamp(runs.value/anchors.runs,0,1)+40*clamp(sr/anchors.sr,0,1.5)/1.5+25*boundaryShare);
  }
  if (bowlingValid) {
    const overs=legalBalls/6;
    const econ=conceded.value/overs;
    const wicketsPerOver=wickets.value/overs;
    bowling=clamp(55*clamp(wicketsPerOver/anchors.rpo,0,1.5)/1.5+45*clamp((anchors.econ*1.7-econ)/(anchors.econ*1.2),0,1));
  }
  const fieldDismissals=(catches.value||0)+(runouts.value||0);
  if (catches.value!==null || runouts.value!==null) fielding=clamp(fieldDismissals*10);
  if (stumpings.value!==null) keeping=clamp(stumpings.value*18+fieldDismissals*5);
  let components=[];
  if(role==='BATTER' && batting!==null) components=[batting];
  else if(role==='BOWLER' && bowling!==null) components=[bowling];
  else if(role==='WICKET_KEEPER') {
    if(batting!==null && (keeping!==null || fielding!==null)) {
      components.push({score:batting,weight:.65});
      components.push({score:keeping??fielding,weight:.35});
    }
  } else if(role==='ALL_ROUNDER') {
    if(batting!==null && bowling!==null) components=[{score:batting,weight:.5},{score:bowling,weight:.5}];
  } else {
    if(batting!==null) components.push({score:batting,weight:1});
    if(bowling!==null) components.push({score:bowling,weight:1});
  }
  const normalized=components.map(x=>typeof x==='number'?{score:x,weight:1}:x);
  const totalWeight=normalized.reduce((s,x)=>s+x.weight,0);
  const mathematicalRating=totalWeight?round(normalized.reduce((s,x)=>s+x.score*x.weight,0)/totalWeight):null;
  const dataQuality=hasConflict?'CONFLICTED':mathematicalRating===null?'INSUFFICIENT':usedUnscopedProfile?'PROVISIONAL':'AVAILABLE';
  const coverageParts=[];
  if(['BATTER','ALL_ROUNDER','WICKET_KEEPER'].includes(role)) coverageParts.push(Number(row.batting_tracked_matches||0)/Math.max(1,appearances));
  if(['BOWLER','ALL_ROUNDER'].includes(role)) coverageParts.push(Number(row.bowling_tracked_matches||0)/Math.max(1,appearances));
  if(role==='WICKET_KEEPER') coverageParts.push(Number(row.keeping_tracked_matches||row.fielding_tracked_matches||0)/Math.max(1,appearances));
  let confidence=mathematicalRating===null?0:Math.round(clamp((coverageParts.length?coverageParts.reduce((a,b)=>a+clamp(b,0,1),0)/coverageParts.length:.45)*Math.min(1,appearances/5)*100,5,95));
  if(usedUnscopedProfile) confidence=Math.min(confidence,35);
  return {
    id:String(row.id),full_name:row.full_name,primary_role:role,appearances,
    mathematical_rating:mathematicalRating,mathematical_confidence:confidence,data_quality:dataQuality,
    components:{batting:round(batting),bowling:round(bowling),fielding:round(fielding),keeping:round(keeping)},
    evidence:{runs:runs.value,balls_faced:balls.value,fours:fours.value,sixes:sixes.value,wickets:wickets.value,runs_conceded:conceded.value,legal_balls_bowled:legalBalls,catches:catches.value,run_outs:runouts.value,stumpings:stumpings.value},
    sources:{runs:runs.source,balls_faced:balls.source,wickets:wickets.source,runs_conceded:conceded.source},
    warnings
  };
}
