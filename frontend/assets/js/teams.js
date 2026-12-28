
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
// SKILL-BASED BALANCED TEAM GENERATOR
// ------------------------------------

function scoreLabel(value) {
  return value === null || value === undefined || !Number.isFinite(Number(value))
    ? '—' : Number(value).toFixed(1);
}

function renderGeneratedTeams(result) {
  function card(team) {
    const rows = team.players.map((p) => {
      const stats = p.stats || {};
      const statusTag = p.rating_status === 'PROVISIONAL' ? 'PROVISIONAL (DB AVG)' : `RANK #${p.rank}`;
      return (
        '<div class="generated-player"><div><strong>' + escapeHTML(p.full_name) + '</strong>' +
        '<small>' + escapeHTML((p.primary_role || 'Player').replaceAll('_', ' ')) + ' · ' + statusTag + '</small>' +
        '<small>Runs: ' + (stats.total_runs ?? 0) +
        ' · Wickets: ' + (stats.total_wickets ?? 0) +
        ' · Matches: ' + (stats.matches_played ?? 0) +
        ' · Bat ' + scoreLabel(p.batting_score) +
        ' / Bowl ' + scoreLabel(p.bowling_score) +
        '</small></div>' +
        '<span class="player-rating">' + scoreLabel(p.overall_rating) + '</span></div>'
      );
    }).join('');

    const roles = team.role_counts || {};
    const roleSummary =
      `BAT ${roles.BATTER || 0} · BOWL ${roles.BOWLER || 0} · AR ${roles.ALL_ROUNDER || 0} · WK ${roles.WICKET_KEEPER || 0}`;

    return (
      '<div class="generated-team-card"><div class="team-header"><div>' +
      '<span class="eyebrow">BALANCED SQUAD</span><h3>' + escapeHTML(team.name) + '</h3></div>' +
      '<span class="generated-team-score">Avg ' + scoreLabel(team.average_rating) + '</span></div>' +
      '<p class="muted">' + team.player_count + ' players · ' + roleSummary +
      ' · Bat avg ' + scoreLabel(team.average_batting) +
      ' · Bowl avg ' + scoreLabel(team.average_bowling) + '</p>' + rows + '</div>'
    );
  }

  const notes = (result.balance?.notes || []).map((x) => '<li>' + escapeHTML(x) + '</li>').join('');
  const db = result.database_summary || {};
  const summaryHtml =
    '<div class="balance-summary" style="grid-column:1/-1"><strong>Database-Relative Skill Balance</strong>' +
    '<p>Balance score: <strong>' + scoreLabel(result.balance?.balance_score) + ' / 100</strong>' +
    ' · Overall rating gap: ' + scoreLabel(result.balance?.rating_difference) +
    ' · Batting gap: ' + scoreLabel(result.balance?.batting_difference) +
    ' · Bowling gap: ' + scoreLabel(result.balance?.bowling_difference) +
    ' · Size gap: ' + Number(result.balance?.player_count_difference || 0) + '</p>' +
    '<p>Database pool (' + (db.total_players ?? result.players.length) + ' active players): ' +
    'Avg ' + Number(db.avg_runs_per_match || 0).toFixed(2) + ' runs/match · ' +
    Number(db.avg_wickets_per_match || 0).toFixed(2) + ' wickets/match.</p>' +
    (notes ? '<ul>' + notes + '</ul>' : '') +
    '<small>Suggestions do not overwrite saved team rosters. Ratings are computed live against the full active player database.</small></div>';

  generatedTeams.innerHTML = card(result.teamA) + card(result.teamB) + summaryHtml;
}

async function handleGenerateTeams() {
  generateTeamsBtn.disabled = true;
  generateTeamsBtn.textContent = 'Balancing teams...';
  generatorStatus.textContent = 'Calculating database-relative ratings and balancing teams...';
  generatedTeams.innerHTML = '';

  try {
    const format = document.getElementById('generatorFormat')?.value || 'ALL';
    const response = await fetch(API_BASE + '/teams/balanced', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format })
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Team generation failed');

    generatedResult = data;
    renderGeneratedTeams(data);
    generatorStatus.textContent =
      'Generated balanced teams from ' + data.players.length + ' active players (' + data.format +
      '). Rating difference: ' + scoreLabel(data.balance?.rating_difference) + '.';
  } catch (error) {
    console.error('Balanced team generator error:', error);
    generatorStatus.textContent = error.message;
    generatedTeams.innerHTML = '';
  } finally {
    generateTeamsBtn.disabled = false;
    generateTeamsBtn.textContent = '✦ Generate Balanced Teams';
  }
}

generateTeamsBtn.addEventListener('click', handleGenerateTeams);

loadTeams();
