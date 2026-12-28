const API = window.APP_CONFIG.API_BASE_URL.replace(/\/$/, '');
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));
const fmt = (v, digits = 1) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(digits));

async function load() {
  const format = $('format').value;
  const role = $('role').value;
  $('rows').innerHTML = '<tr><td colspan="9" class="muted">Calculating ratings...</td></tr>';

  try {
    const q = new URLSearchParams({ format, limit: '200' });
    if (role) q.set('role', role);

    const r = await fetch(`${API}/ratings/leaderboard?${q}`);
    const d = await r.json();
    if (!r.ok || !d.success) throw Error(d.error || 'Unable to load ratings');

    const summary = d.database_summary || {};
    $('sumPlayers').textContent = summary.total_players ?? 0;
    $('sumRuns').textContent = fmt(summary.avg_runs_per_match, 2);
    $('sumWickets').textContent = fmt(summary.avg_wickets_per_match, 2);
    $('sumFielding').textContent = fmt(summary.avg_fielding_per_match, 2);

    const players = Array.isArray(d.players) ? d.players : [];
    $('rows').innerHTML = players.length
      ? players.map((p) => {
          const stats = p.stats || {};
          const components =
            `B ${fmt(p.batting_score, 0)} / W ${fmt(p.bowling_score, 0)} / F ${fmt(p.fielding_score, 0)}`;
          const displayRank = role ? (p.role_rank ?? p.rank) : p.rank;
          return (
            `<tr>` +
            `<td class="num">#${displayRank}</td>` +
            `<td><a style="color:#72aaff;text-decoration:none;font-weight:700" href="player-profile.html?id=${encodeURIComponent(p.player_id)}">${esc(p.full_name)}</a></td>` +
            `<td>${esc((p.primary_role || '').replaceAll('_', ' '))}</td>` +
            `<td class="rating-score">${fmt(p.overall_rating, 1)}</td>` +
            `<td class="num">${components}</td>` +
            `<td class="num">${stats.matches_played ?? 0}</td>` +
            `<td class="num">${stats.total_runs ?? 0}</td>` +
            `<td class="num">${stats.total_wickets ?? 0}</td>` +
            `<td>${esc(p.rating_status || 'RATED')}</td>` +
            `</tr>`
          );
        }).join('')
      : '<tr><td colspan="9" class="muted">No active players found for this filter.</td></tr>';

    $('status').textContent =
      `${summary.rated_players ?? 0} rated · ${summary.provisional_players ?? 0} provisional · ` +
      `${summary.total_players ?? players.length} total players · Format: ${format} · Updated ${new Date().toLocaleString()}`;
  } catch (e) {
    $('rows').innerHTML = `<tr><td colspan="9">${esc(e.message)}</td></tr>`;
    $('status').textContent = 'Unable to load player ratings.';
  }
}

$('refresh').addEventListener('click', load);
$('format').addEventListener('change', load);
$('role').addEventListener('change', load);
load();
