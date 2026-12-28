const clamp=(n,min=0,max=100)=>Math.max(min,Math.min(max,n));
const num=v=>v===null||v===undefined||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
const round=n=>Math.round(n*10)/10;

/** Simple deterministic score from recorded runs, wickets and appearances. */
export function assessPlayer(row,format='T20'){
 const role=String(row.primary_role||'OTHER').toUpperCase();
 const appearances=Math.max(0,num(row.appearances)??num(row.career_matches_played)??0);
 const trackedBat=Number(row.batting_tracked_matches||0)>0;
 const trackedBowl=Number(row.bowling_tracked_matches||0)>0;
 const profileRuns=num(row.career_total_runs),profileWickets=num(row.career_total_wickets);
 const matchRuns=num(row.batting_runs),matchWickets=num(row.bowling_wickets);
 const runs=trackedBat?(matchRuns??0):profileRuns;
 const wickets=trackedBowl?(matchWickets??0):profileWickets;
 const hasRuns=runs!==null,hasWickets=wickets!==null;
 const targets={T10:{runs:12,wickets:.7},T20:{runs:20,wickets:1},ODI:{runs:30,wickets:1.2},TEST:{runs:35,wickets:1.5},CUSTOM:{runs:20,wickets:1}};
 const target=targets[String(format).toUpperCase()]||targets.T20;
 const matches=Math.max(1,appearances);
 const batting=hasRuns?clamp(Math.max(0,runs)/(target.runs*matches)*100):null;
 const bowling=hasWickets?clamp(Math.max(0,wickets)/(target.wickets*matches)*100):null;
 let weights={batting:.5,bowling:.5};
 if(role==='BATTER')weights={batting:.85,bowling:.15};
 else if(role==='BOWLER')weights={batting:.2,bowling:.8};
 else if(role==='WICKET_KEEPER')weights={batting:.8,bowling:.2};
 const available=[];
 if(batting!==null)available.push({value:batting,weight:weights.batting});
 if(bowling!==null)available.push({value:bowling,weight:weights.bowling});
 const weightTotal=available.reduce((s,x)=>s+x.weight,0);
 const score=weightTotal?available.reduce((s,x)=>s+x.value*x.weight,0)/weightTotal:50;
 const evidenceCount=Number(hasRuns)+Number(hasWickets);
 const confidence=evidenceCount===2?Math.min(90,Math.round(25+Math.min(appearances,10)*6)):evidenceCount===1?Math.min(45,Math.round(10+Math.min(appearances,5)*5)):0;
 const warnings=[];
 if(!hasRuns)warnings.push('No recorded run total; batting component unavailable.');
 if(!hasWickets)warnings.push('No recorded wicket total; bowling component unavailable.');
 if(!evidenceCount)warnings.push('Neutral provisional score because no usable runs or wickets are recorded.');
 if(!trackedBat&&profileRuns!==null)warnings.push('Runs use career profile total; it may include multiple formats.');
 if(!trackedBowl&&profileWickets!==null)warnings.push('Wickets use career profile total; it may include multiple formats.');
 return {id:String(row.id),full_name:row.full_name,primary_role:role,appearances,
  mathematical_rating:round(clamp(score)),mathematical_confidence:confidence,
  data_quality:evidenceCount===0?'NO_STATS_PROVISIONAL':(warnings.length?'PROVISIONAL':'AVAILABLE'),
  components:{batting:batting===null?null:round(batting),bowling:bowling===null?null:round(bowling)},
  evidence:{runs,wickets,appearances},
  sources:{runs:trackedBat?'COMPLETED_MATCHES':(hasRuns?'CAREER_PROFILE':'MISSING'),wickets:trackedBowl?'COMPLETED_MATCHES':(hasWickets?'CAREER_PROFILE':'MISSING')},warnings};
}
