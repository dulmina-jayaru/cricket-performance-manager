
const API_BASE = window.APP_CONFIG.API_BASE_URL;

const teamsGrid = document.getElementById('teamsGrid');
const teamStatus = document.getElementById('teamStatus');
const generateTeamsBtn = document.getElementById('generateTeamsBtn');
const generatedTeams = document.getElementById('generatedTeams');
const generatorStatus = document.getElementById('generatorStatus');

let teams = [];
let players = [];
let performancePlayers = [];
let generatedResult = null;

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[char]);
}

async function loadTeams() {
  try {
    const [teamResponse, playerResponse] = await Promise.all([
      fetch(`${API_BASE}/teams`),
      fetch(`${API_BASE}/players`)
    ]);

    if (!teamResponse.ok || !playerResponse.ok) {
      throw new Error('Could not retrieve data from API');
    }

    const teamData = await teamResponse.json();
    const playerData = await playerResponse.json();

    teams = teamData.teams || [];
    players = (playerData.players || []).filter(
      player => player.is_active
    );

    renderTeams();

  } catch (error) {
    console.error('Load teams error:', error);

    teamsGrid.innerHTML = `
      <p class="empty-team">
        Could not load teams. Check the API server.
      </p>
    `;
  }
}

function renderTeams() {
  teamsGrid.innerHTML = '';

  const assignedPlayerIds = teams.flatMap(team =>
    (team.players || []).map(player => player.id)
  );

  teams.forEach(team => {
    const teamPlayers = team.players || [];

    const availablePlayers = players.filter(player =>
      !assignedPlayerIds.includes(player.id)
    );

    const card = document.createElement('div');
    card.className = 'team-card';

    card.innerHTML = `
      <div class="team-header">
        <div>
          <span class="eyebrow">CRICKET SQUAD</span>
          <h2>${escapeHTML(team.name)}</h2>
        </div>
        <span class="team-count">
          ${teamPlayers.length} Players
        </span>
      </div>

      <div class="assign-controls">
        <select class="player-select">
          <option value="">Select a player</option>
          ${availablePlayers.map(player => `
            <option value="${escapeHTML(player.id)}">
              ${escapeHTML(player.full_name)}
            </option>
          `).join('')}
        </select>

        <button class="primary-btn assign-btn">
          + Assign
        </button>
      </div>

      <div class="team-player-list">
        ${
          teamPlayers.length
            ? teamPlayers.map(player => `
              <div class="team-player">
                <div>
                  <strong>${escapeHTML(player.full_name)}</strong>
                  <small>
                    ${escapeHTML(player.primary_role || 'Player')} · ${escapeHTML(player.strengthSource)}
                  </small>
                </div>

                <button
                  class="remove-btn"
                  data-player-id="${escapeHTML(player.id)}"
                >
                  Remove
                </button>
              </div>
            `).join('')
            : '<div class="empty-team">No players assigned yet.</div>'
        }
      </div>
    `;

    const select = card.querySelector('.player-select');
    const assignButton = card.querySelector('.assign-btn');

    assignButton.addEventListener('click', () => {
      assignPlayer(team.id, select.value);
    });

    card.querySelectorAll('.remove-btn').forEach(button => {
      button.addEventListener('click', () => {
        removePlayer(team.id, button.dataset.playerId);
      });
    });

    teamsGrid.appendChild(card);
  });
}

async function assignPlayer(teamId, playerId) {
  if (!playerId) {
    showStatus('Please select a player.', true);
    return;
  }

  try {
    const response = await fetch(
      `${API_BASE}/teams/${teamId}/players`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ player_id: playerId })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Assignment failed');
    }

    showStatus('Player assigned successfully!');
    await loadTeams();

  } catch (error) {
    showStatus(error.message, true);
  }
}

async function removePlayer(teamId, playerId) {
  if (!confirm('Remove this player from the team?')) return;

  try {
    const response = await fetch(
      `${API_BASE}/teams/${teamId}/players/${playerId}`,
      { method: 'DELETE' }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Could not remove player');
    }

    showStatus('Player removed successfully!');
    await loadTeams();

  } catch (error) {
    showStatus(error.message, true);
  }
}

function showStatus(message, isError = false) {
  teamStatus.textContent = message;
  teamStatus.style.color = isError ? '#ff8585' : '#72e0bb';
}

// ------------------------------------
// SMART TEAM GENERATOR
// ------------------------------------

async function loadPerformancePlayers() {
  const response = await fetch(
    `${API_BASE}/teams/smart-generator/players`
  );

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.error || 'Could not load player performances');
  }

  // Keep one entry per database player ID; do not merge different players
  // merely because they share a name. The API returns active players only.
  performancePlayers = [...new Map(
    (data.players || []).map(player => [String(player.id), player])
  ).values()].filter(player => player.is_active !== false);
}

function scoreLabel(value) {
  return value === null || value === undefined || !Number.isFinite(Number(value))
    ? '—' : Number(value).toFixed(1);
}

function renderGeneratedTeams(result) {
  function card(team) {
    const rows = team.players.map(p => {
      const warnings = p.warnings || [];
      const provisional = p.data_quality === 'NO_STATS_PROVISIONAL';
      return '<div class="generated-player"><div><strong>' + escapeHTML(p.full_name) +
        '</strong><small>' + escapeHTML(p.primary_role || 'Player') + ' · ' +
        (provisional ? 'NEUTRAL PROVISIONAL' : 'RUNS + WICKETS SCORE') + ' · ' +
        escapeHTML(p.selection_score_source || 'Mathematical score') + '</small>' +
        '<small>BA-MACR: ' + scoreLabel(p.official_rating) +
        ' · Runs: ' + scoreLabel(p.evidence?.runs) +
        ' · Wickets: ' + scoreLabel(p.evidence?.wickets) +
        ' · Appearances: ' + scoreLabel(p.appearances) +
        ' · Confidence: ' + scoreLabel(p.mathematical_confidence) + '%' +
        '</small>' +
        (warnings.length ? '<small>' + escapeHTML(warnings.join('; ')) + '</small>' : '') +
        '</div><span class="player-rating">' + scoreLabel(p.selection_score) + '</span></div>';
    }).join('');
    const label = team.players.some(p => p.data_quality === 'NO_STATS_PROVISIONAL')
      ? 'RATING-BASED SQUAD · PROVISIONAL DATA INCLUDED' : 'RATING-OPTIMIZED SQUAD';
    return '<div class="generated-team-card"><div class="team-header"><div><span class="eyebrow">' + label + '</span><h3>' +
      escapeHTML(team.info.name) + '</h3></div><span class="generated-team-score">Selection avg ' +
      scoreLabel(team.average_selection_score) + '</span></div><p class="muted">' +
      team.players.length + ' players · ' + Number(team.scored_players || 0) +
      ' scored · ' + Number(team.unscored_players || 0) + ' unscored</p>' + rows + '</div>';
  }
  const warnings = (result.balance?.warnings || []).map(x => '<li>' + escapeHTML(x) + '</li>').join('');
  const rated = result.players.filter(p => Number.isFinite(Number(p.selection_score))).length;
  const playerSummary = '<div class="balance-summary" style="grid-column:1/-1"><strong>Simple rating system</strong>' +
    '<p>Every player receives a 0–100 score calculated locally from recorded runs, wickets and appearances. Batters are weighted toward runs, bowlers toward wickets, and all-rounders use both equally. No AI provider, API key, sample-size gate or BA-MACR modification is involved.</p>' +
    '<p>Scores available: ' + rated + '/' + result.players.length +
    ' · Mathematical rating only · BA-MACR remains separate and read-only.</p>' +
    '<p>Selection score difference: ' + scoreLabel(result.balance?.strength_difference) +
    ' · Player count difference: ' + Number(result.balance?.player_count_difference || 0) + '</p>' +
    (warnings ? '<strong>Team warnings</strong><ul>' + warnings + '</ul>' : '') +
    '<small>Players without recorded runs or wickets receive a neutral provisional 50 with 0% confidence; this is not represented as measured performance. Team suggestions do not change saved squad memberships.</small></div>';
  generatedTeams.innerHTML = card(result.teamA) + card(result.teamB) + playerSummary;
}

async function handleGenerateTeams() {
  generateTeamsBtn.disabled = true;
  generateTeamsBtn.textContent = 'Analyzing players...';
  generatorStatus.textContent = 'Reconciling match records, calculating independent ratings and optimizing teams...';
  generatedTeams.innerHTML = '';

  try {
    const format = document.getElementById('generatorFormat')?.value || 'T20';
    const response = await fetch(API_BASE + '/ai-teams/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format })
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Team generation failed');

    generatedResult = data;
    renderGeneratedTeams(data);
    const rated = data.players.filter(player => Number.isFinite(Number(player.selection_score))).length;
    generatorStatus.textContent = 'Generated teams from ' + data.players.length +
      ' active players for ' + data.format + '. Scores calculated for ' + rated +
      '/' + data.players.length + ' players using the local runs-and-wickets system.';
  } catch (error) {
    console.error('AI team generator error:', error);
    generatorStatus.textContent = error.message;
    generatedTeams.innerHTML = '';
  } finally {
    generateTeamsBtn.disabled = false;
    generateTeamsBtn.textContent = '✦ Generate Balanced Teams';
  }
}

generateTeamsBtn.addEventListener('click', handleGenerateTeams);

loadTeams();
