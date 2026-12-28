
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

function renderGeneratedTeams(result) {
  const teamA = result.teamA;
  const teamB = result.teamB;
  const balance = result.balance || {};
  const analysis = result.analysis;
  const providerStatus = result.provider_status || {};

  function renderCard(team) {
    const playersHtml = team.players.map(player =>
      '<div class="generated-player"><div><strong>' + escapeHTML(player.full_name) +
      '</strong><small>' + escapeHTML(player.primary_role || 'Player') + ' · ' +
      escapeHTML(player.strengthSource || 'Provisional estimate') + ' · ' +
      Number(player.confidence || 0) + '% evidence confidence</small></div><span class="player-rating">' +
      Number(player.strength || 50).toFixed(1) + '</span></div>'
    ).join('');
    return '<div class="generated-team-card"><div class="team-header"><div><span class="eyebrow">OPTIMIZED SQUAD</span><h3>' +
      escapeHTML(team.info.name) + '</h3></div><span class="generated-team-score">Estimate ' +
      Number(team.average_strength || 50).toFixed(1) + '/100</span></div><p class="muted">' +
      team.players.length + ' players · average evidence confidence ' +
      Number(team.average_confidence || 0) + '%</p>' + playersHtml + '</div>';
  }

  const warnings = (balance.warnings || []).map(item => '<li>' + escapeHTML(item) + '</li>').join('');
  let aiPanel = '';
  if (analysis) {
    aiPanel = '<div class="balance-summary" style="grid-column:1/-1"><strong>AI Cricket Analysis · ' +
      escapeHTML(providerStatus.provider || 'AI provider') + '</strong><p>' +
      escapeHTML(analysis.overall_assessment) + '</p><strong>Team A strengths</strong><ul>' +
      analysis.team_a_strengths.map(item => '<li>' + escapeHTML(item) + '</li>').join('') +
      '</ul><strong>Team B strengths</strong><ul>' +
      analysis.team_b_strengths.map(item => '<li>' + escapeHTML(item) + '</li>').join('') +
      '</ul><strong>Balance observations</strong><ul>' +
      analysis.balance_observations.map(item => '<li>' + escapeHTML(item) + '</li>').join('') +
      '</ul><strong>Evidence limitations</strong><ul>' +
      analysis.evidence_limitations.map(item => '<li>' + escapeHTML(item) + '</li>').join('') +
      '</ul></div>';
  }

  generatedTeams.innerHTML = renderCard(teamA) + renderCard(teamB) +
    '<div class="balance-summary" style="grid-column:1/-1"><strong>Mathematical Balance Report</strong><p>Average estimated-strength difference: ' +
    Number(balance.strength_difference || 0).toFixed(1) + ' points · Player-count difference: ' +
    Number(balance.player_count_difference || 0) + '</p>' +
    (warnings ? '<strong>Warnings</strong><ul>' + warnings + '</ul>' : '<p>No role or evidence warnings detected.</p>') +
    '<p>' + escapeHTML(result.message || '') + '</p>' +
    (!analysis && providerStatus.message ? '<p>' + escapeHTML(providerStatus.message) + '</p>' : '') +
    '<small>Team strength is a provisional selection estimate, not an official BA-MACR rating or a prediction of match results.</small></div>' +
    aiPanel;
}

async function handleGenerateTeams() {
  generateTeamsBtn.disabled = true;
  generateTeamsBtn.textContent = 'Analyzing players...';
  generatorStatus.textContent = 'Reading verified career evidence and optimizing team combinations...';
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
    const aiStatus = data.provider_status?.available
      ? 'AI analysis completed.'
      : 'Optimizer completed; AI analysis is not configured or currently unavailable.';
    generatorStatus.textContent = 'Generated teams from ' +
      (data.teamA.players.length + data.teamB.players.length) +
      ' active players for ' + data.format + '. ' + aiStatus;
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
