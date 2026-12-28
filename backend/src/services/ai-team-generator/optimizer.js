const clamp=(n,min=0,max=100)=>Math.max(min,Math.min(max,n));
const avg=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
function evaluate(assign,players){
 const a=players.filter(p=>assign.get(p.id)===0),b=players.filter(p=>assign.get(p.id)===1);
 if(Math.abs(a.length-b.length)>1)return Infinity;
 const sa=avg(a.map(p=>p.selection_score).filter(Number.isFinite));
 const sb=avg(b.map(p=>p.selection_score).filter(Number.isFinite));
 let cost=Math.abs((sa??50)-(sb??50))*1.5+Math.abs(a.length-b.length)*30;
 for(const role of ['BATTER','BOWLER','ALL_ROUNDER','WICKET_KEEPER']){
  const ca=a.filter(p=>p.primary_role===role).length,cb=b.filter(p=>p.primary_role===role).length;
  cost+=Math.abs(ca-cb)*(role==='WICKET_KEEPER'?12:4);
 }
 const bowlA=a.filter(p=>['BOWLER','ALL_ROUNDER'].includes(p.primary_role)).length;
 const bowlB=b.filter(p=>['BOWLER','ALL_ROUNDER'].includes(p.primary_role)).length;
 cost+=Math.abs(bowlA-bowlB)*4;
 const keepers=players.filter(p=>p.primary_role==='WICKET_KEEPER').length;
 if(keepers>=2&&!(a.some(p=>p.primary_role==='WICKET_KEEPER')&&b.some(p=>p.primary_role==='WICKET_KEEPER')))cost+=40;
 return cost;
}
export function optimizeTwoTeams(rows,iterations=4000){
 const players=rows.map(p=>({...p,id:String(p.id),selection_score:Number.isFinite(p.selection_score)?p.selection_score:null}));
 if(players.length<2)throw new Error('At least two active players are required.');
 let best=null,bestCost=Infinity;
 for(let r=0;r<iterations;r++){
  const ordered=[...players].sort(()=>Math.random()-.5).sort((a,b)=>(b.selection_score??-1)-(a.selection_score??-1));
  const assignment=new Map(),counts=[0,0],scores=[0,0],roles=[{},{}];
  for(const p of ordered){
   let team;
   if(counts[0]!==counts[1])team=counts[0]<counts[1]?0:1;
   else{
    const role=p.primary_role;
    const ca=scores[0]+(p.selection_score??0)+Math.abs((roles[0][role]||0)+1-(roles[1][role]||0))*4;
    const cb=scores[1]+(p.selection_score??0)+Math.abs((roles[1][role]||0)+1-(roles[0][role]||0))*4;
    team=ca<=cb?0:1;
   }
   assignment.set(p.id,team);counts[team]++;scores[team]+=p.selection_score??0;
   roles[team][p.primary_role]=(roles[team][p.primary_role]||0)+1;
  }
  const cost=evaluate(assignment,players);
  if(cost<bestCost){best=assignment;bestCost=cost;}
 }
 const summarize=list=>{
  const scored=list.map(p=>p.selection_score).filter(Number.isFinite);
  return {average_selection_score:avg(scored)===null?null:Math.round(avg(scored)*10)/10,
   average_mathematical_rating:avg(list.map(p=>p.mathematical_rating).filter(Number.isFinite)),
   average_ai_rating:avg(list.map(p=>p.ai_rating).filter(Number.isFinite)),
   average_ba_macr_rating:avg(list.map(p=>p.official_rating).filter(Number.isFinite)),
   scored_players:scored.length,unscored_players:list.length-scored.length};
 };
 const a=players.filter(p=>best.get(p.id)===0),b=players.filter(p=>best.get(p.id)===1);
 const warnings=[];
 const unscored=players.filter(p=>p.selection_score===null).length;
 const scored=players.length-unscored;
 const allCombined=players.every(p=>Number.isFinite(p.combined_selection_score));
 const selectionMode=scored===0?'ROLE_ONLY':unscored>0?'PARTIAL_EVIDENCE':allCombined?'RATING_BALANCED':'PROVISIONAL_RATINGS';
 if(unscored)warnings.push(unscored+' player(s) have no combined or mathematical score because evidence is missing or conflicting.');
 if(players.some(p=>p.mathematical_rating===null))warnings.push('Some mathematical ratings are unavailable; inspect the player evidence warnings.');
 if(!players.some(p=>p.ai_rating!==null))warnings.push('No AI ratings were available; teams use mathematical scores only where valid.');
 if(players.some(p=>p.ai_rating!==null&&p.mathematical_rating===null))warnings.push('Some players are balanced using provisional AI-only scores because mathematical evidence requirements were not met.');
 if(players.filter(p=>p.primary_role==='WICKET_KEEPER').length<2)warnings.push('Fewer than two designated wicketkeepers are available.');
 return {teamA:{info:{name:'Team A'},players:a,...summarize(a)},teamB:{info:{name:'Team B'},players:b,...summarize(b)},
  balance:{strength_difference:Math.abs((summarize(a).average_selection_score??0)-(summarize(b).average_selection_score??0)),
   player_count_difference:Math.abs(a.length-b.length),optimizer_score:Math.round(bestCost*100)/100,selection_mode:selectionMode,scored_players:scored,unscored_players:unscored,warnings}};
}
