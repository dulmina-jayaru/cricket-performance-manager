const API=window.APP_CONFIG.API_BASE_URL.replace(/\/$/,'');
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
async function load(){
  const format=$('format').value,role=$('role').value;
  $('rows').innerHTML='<tr><td colspan="7">Loading...</td></tr>';
  try{
    const q=new URLSearchParams({format,limit:'100'});
    if(role)q.set('role',role);
    const r=await fetch(API+'/ratings/leaderboard?'+q);
    const d=await r.json();
    if(!r.ok)throw Error(d.error||'Unable to load ratings');
    const players=Array.isArray(d.players)?d.players:[];
    $('rows').innerHTML=players.length?players.map(p=>{
      const rated=p.overall_rating!==null&&p.overall_rating!==undefined;
      const rank=rated?(p.rank??'—'):'—';
      const rating=rated?Number(p.overall_rating).toFixed(1):'—';
      const confidence=Math.round(Number(p.confidence_score||0)*100)+'% · '+(p.confidence_band||'INSUFFICIENT');
      const components='B '+(p.batting_score==null?'—':Number(p.batting_score).toFixed(0))+' / W '+(p.bowling_score==null?'—':Number(p.bowling_score).toFixed(0));
      return '<tr><td>'+rank+'</td><td><a style="color:#72aaff;text-decoration:none;font-weight:700" href="player-profile.html?id='+encodeURIComponent(p.player_id)+'">'+esc(p.full_name)+'</a></td><td>'+esc((p.primary_role||'').replaceAll('_',' '))+'</td><td class="rating-score">'+rating+'</td><td>'+esc((p.rating_status||'NOT CALCULATED').replaceAll('_',' '))+'</td><td class="confidence">'+esc(confidence)+'</td><td>'+components+'</td></tr>';
    }).join(''):'<tr><td colspan="7" class="muted">No players found for this format and role.</td></tr>';
    $('status').textContent=(d.ratedCount??d.count??0)+' rated · '+(d.unratedCount??0)+' unrated · '+(d.totalPlayers??players.length)+' players · '+format+' · '+new Date().toLocaleString();
  }catch(e){
    $('rows').innerHTML='<tr><td colspan="7">'+esc(e.message)+'</td></tr>';
    $('status').textContent='Unable to load player ratings.';
  }
}
$('refresh').addEventListener('click',load);
$('format').addEventListener('change',load);
$('role').addEventListener('change',load);
load();
