function config(){
 const provider=String(process.env.AI_PROVIDER||'groq').toLowerCase();
 if(provider==='groq') return {provider,key:process.env.GROQ_API_KEY,model:process.env.GROQ_MODEL||'openai/gpt-oss-20b',url:'https://api.groq.com/openai/v1/chat/completions'};
 if(provider==='openrouter') return {provider,key:process.env.OPENROUTER_API_KEY,model:process.env.OPENROUTER_MODEL||'',url:'https://openrouter.ai/api/v1/chat/completions'};
 throw new Error('AI_PROVIDER must be groq or openrouter');
}
function parseResponse(content){
 const cleaned=String(content||'').trim().replace(/^\`\`\`(?:json)?\s*/i,'').replace(/\s*\`\`\`$/,'');
 const parsed=JSON.parse(cleaned);
 if(Array.isArray(parsed)) return parsed;
 if(Array.isArray(parsed?.players)) return parsed.players;
 if(parsed&&typeof parsed==='object'&&typeof parsed.label==='string') return [parsed];
 throw new Error('AI response did not contain player assessments');
}
function normalizePlayer(p,item){
 if(!p||p.label!==item.label) return null;
 const score=Number(p.score),confidence=Number(p.confidence);
 if(!Number.isFinite(score)||score<0||score>100||!Number.isFinite(confidence)||confidence<0||confidence>100) return null;
 const component=key=>p[key]===null||p[key]===undefined?null:(Number.isFinite(Number(p[key]))&&Number(p[key])>=0&&Number(p[key])<=100?Number(p[key]):null);
 return {id:item.id,ai_rating:Math.round(score*10)/10,ai_confidence:Math.round(confidence),
  ai_components:{batting:component('batting'),bowling:component('bowling'),fielding:component('fielding')},
  ai_assessment:typeof p.assessment==='string'?p.assessment.slice(0,700):'Provisional AI assessment.',
  ai_evidence_used:Array.isArray(p.evidence_used)?p.evidence_used.filter(x=>typeof x==='string').slice(0,6):[],
  ai_warnings:Array.isArray(p.warnings)?p.warnings.filter(x=>typeof x==='string').slice(0,6):[]};
}
function compactPlayer(p,label){
 const s=p.raw_sources||{},career=s.career_profile||{},matches=s.completed_match_records||{};
 return {label,role:p.primary_role||'UNKNOWN',batting_style:p.batting_style||s.batting_style||null,bowling_style:p.bowling_style||s.bowling_style||null,
  appearances:p.appearances??null,
  career:{matches:career.matches??null,runs:career.runs??null,balls:career.balls_faced??null,sr:career.strike_rate??null,
   wickets:career.wickets??null,runs_conceded:career.runs_conceded??null,catches:career.catches??null,run_outs:career.run_outs??null,stumpings:career.stumpings??null},
  match_records:{appearances:matches.appearances??null,runs:matches.runs??null,balls:matches.balls_faced??null,
   wickets:matches.wickets??null,legal_balls:matches.legal_balls_bowled??null,runs_conceded:matches.runs_conceded??null,
   catches:matches.catches??null,run_outs:matches.run_outs??null,stumpings:matches.stumpings??null},
  warnings:(p.warnings||[]).filter(x=>typeof x==='string').slice(0,4)};
}
async function requestBatch(c,format,players,signal){
 const prompt={format,players,policy:'Return exactly one assessment for every supplied label. Every player MUST receive a numeric score from 0 to 100, even with zero appearances or no recorded statistics. There are absolutely no minimum requirements for matches, balls, runs, wickets, or sample size. Missing evidence is unknown, never zero. Never invent or claim statistics. When evidence is absent, use a neutral provisional estimate informed only by the supplied playing role and clearly state that it is role-based, with very low confidence. When evidence conflicts, explain the conflict and reduce confidence. Do not omit any player.',
  output:{players:[{label:'PLAYER_1',score:50,confidence:5,batting:null,bowling:null,fielding:null,assessment:'Provisional role-based estimate; no verified performance evidence.',evidence_used:[],warnings:['No verified performance evidence']}] }};
 const response=await fetch(c.url,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json',
  ...(c.provider==='openrouter'?{'HTTP-Referer':process.env.APP_PUBLIC_URL||'https://cricket-performance-manager.vercel.app','X-Title':'Cricket Performance Manager'}:{})},
  body:JSON.stringify({model:c.model,messages:[
   {role:'system',content:'You are a cricket player evaluator. Assess every input player independently. Never apply sample-size gates and never omit labels. A numeric provisional score is mandatory even when evidence is absent. Do not fabricate statistics. Return valid JSON only.'},
   {role:'user',content:JSON.stringify(prompt)}
  ],temperature:0.1,max_completion_tokens:Math.max(350,players.length*180),response_format:{type:'json_object'}}),signal});
 const body=await response.json().catch(()=>({}));
 if(!response.ok) throw new Error((body?.error?.message||'AI provider HTTP '+response.status).slice(0,300));
 return parseResponse(body?.choices?.[0]?.message?.content);
}
function fallbackRating(p){
 const s=p.raw_sources||{},career=s.career_profile||{},m=s.completed_match_records||{};
 const role=String(p.primary_role||'OTHER').toUpperCase();
 const pick=(a,b)=>a!==null&&a!==undefined&&Number.isFinite(Number(a))?Number(a):(b!==null&&b!==undefined&&Number.isFinite(Number(b))?Number(b):null);
 const runs=pick(m.runs,career.runs), balls=pick(m.balls_faced,career.balls_faced);
 const wickets=pick(m.wickets,career.wickets), legal=pick(m.legal_balls_bowled,null);
 const conceded=pick(m.runs_conceded,career.runs_conceded);
 const catches=pick(m.catches,career.catches), runouts=pick(m.run_outs,career.run_outs), stumpings=pick(m.stumpings,career.stumpings);
 const parts=[];
 if(['BATTER','ALL_ROUNDER','WICKET_KEEPER'].includes(role)&&runs!==null&&balls!==null&&balls>0){
  const sr=runs*100/balls; parts.push(Math.max(0,Math.min(100,35+Math.min(30,runs/5)+Math.max(-15,Math.min(20,(sr-100)*.2)))));
 }
 if(['BOWLER','ALL_ROUNDER'].includes(role)&&wickets!==null&&legal!==null&&legal>0){
  const econ=conceded!==null?conceded/(legal/6):8;
  parts.push(Math.max(0,Math.min(100,40+wickets*5+(8-econ)*3)));
 }
 if(['WICKET_KEEPER','OTHER'].includes(role)&&(catches!==null||runouts!==null||stumpings!==null)){
  parts.push(Math.max(0,Math.min(100,35+(catches||0)*3+(runouts||0)*4+(stumpings||0)*5)));
 }
 const evidence=parts.length>0;
 const score=evidence?parts.reduce((a,b)=>a+b,0)/parts.length:50;
 return {id:p.id,ai_rating:Math.round(score*10)/10,ai_confidence:evidence?10:0,ai_source:'LOCAL_PROVISIONAL',
  ai_components:{batting:null,bowling:null,fielding:null},
  ai_assessment:evidence?'Provisional local estimate calculated from available recorded statistics; not a provider-generated AI assessment.':'Neutral role-based provisional score because no usable performance statistics are available; not a provider-generated AI assessment.',
  ai_evidence_used:evidence?['Available recorded statistics']:[],
  ai_warnings:['Fallback provisional score; confidence is low and this is not an AI-provider assessment.']};
}
export async function ratePlayers(assessments,format){
 let c;
 try{c=config();}catch(e){return {available:false,status:'misconfigured',message:e.message,ratings:assessments.map(fallbackRating)};}
 if(c.provider==='openrouter'&&!c.model.endsWith(':free')) return {available:false,status:'free_model_required',message:'OpenRouter model must end in :free; no paid model was called.',ratings:assessments.map(fallbackRating)};
 if(!c.key||!c.model) return {available:false,status:'not_configured',provider:c.provider,model:c.model||null,message:'Configure a free Groq or OpenRouter model on the backend.',ratings:assessments.map(fallbackRating)};
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),Number(process.env.AI_TIMEOUT_MS||90000));
 const ratingsById=new Map(),failures=[];
 try{
  const chunkSize=5;
  for(let offset=0;offset<assessments.length;offset+=chunkSize){
   const batch=assessments.slice(offset,offset+chunkSize);
   const expected=batch.map((p,i)=>({id:p.id,label:'PLAYER_'+(offset+i+1)}));
   const players=batch.map((p,i)=>compactPlayer(p,expected[i].label));
   try{
    const returned=await requestBatch(c,format,players,controller.signal);
    const byLabel=new Map(returned.filter(p=>p&&typeof p.label==='string').map(p=>[p.label,p]));
    for(const item of expected){const normalized=normalizePlayer(byLabel.get(item.label),item);if(normalized)ratingsById.set(item.id,normalized);}
   }catch(error){failures.push(error.message);}
   // Retry only missing labels as one-player requests. A malformed or truncated
   // five-player response must not erase the valid assessments already received.
   for(let i=0;i<batch.length;i++){
    const item=expected[i];if(ratingsById.has(item.id)) continue;
    try{
     const returned=await requestBatch(c,format,[compactPlayer(batch[i],item.label)],controller.signal);
     const normalized=normalizePlayer(returned.find(p=>p?.label===item.label),item);
     if(normalized) ratingsById.set(item.id,normalized);
     else failures.push(item.label+': AI returned no valid numeric score');
    }catch(error){failures.push(item.label+': '+error.message);}
   }
  }
  const ratings=assessments.map(p=>ratingsById.get(p.id)).filter(Boolean);
  const complete=ratings.length===assessments.length;
  return {available:complete,status:complete?'success':ratings.length?'partial':'unavailable',provider:c.provider,model:c.model,
   message:complete?null:('AI returned '+ratings.length+'/'+assessments.length+' valid ratings. '+failures.slice(0,3).join(' | ')),
   ratings};
 }catch(error){
  return {available:false,status:'unavailable',provider:c.provider,model:c.model,
   message:error.name==='AbortError'?'AI rating timed out':error.message,
   ratings:assessments.map(p=>ratingsById.get(p.id)||fallbackRating(p))};
 }finally{clearTimeout(timeout);}
}
