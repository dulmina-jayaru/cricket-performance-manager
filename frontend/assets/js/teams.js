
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

const playerSelectorGrid = document.getElementById('playerSelectorGrid');
const selectorCount = document.getElementById('selectorCount');
const selectAllPlayersBtn = document.getElementById('selectAllPlayersBtn');
const selectPlayedOnlyBtn = document.getElementById('selectPlayedOnlyBtn');
const clearPlayersBtn = document.getElementById('clearPlayersBtn');
const generatorFormatSelect = document.getElementById('generatorFormat');

let selectablePlayers = [];
let selectedPlayerIds = new Set();

function scoreLabel(value) {
  return value === null || value === undefined || !Number.isFinite(Number(value))
    ? '—' : Number(value).toFixed(1);
}

function updateSelectorCount() {
  if (!selectorCount) return;
  selectorCount.textContent = `${selectedPlayerIds.size} / ${selectablePlayers.length} selected`;
}

function renderPlayerSelector() {
  if (!playerSelectorGrid) return;
  if (!selectablePlayers.length) {
    playerSelectorGrid.innerHTML = '<p class="muted">No active players found.</p>';
    updateSelectorCount();
    return;
  }

  playerSelectorGrid.innerHTML = selectablePlayers.map((p) => {
    const id = String(p.player_id || p.id);
    const checked = selectedPlayerIds.has(id) ? 'checked' : '';
    const roleShort = {
      BATTER: 'BAT',
      BOWLER: 'BOWL',
      ALL_ROUNDER: 'AR',
      WICKET_KEEPER: 'WK'
    }[p.primary_role] || 'AR';
    const provMark = p.rating_status === 'PROVISIONAL' ? ' · NEW' : '';
    return (
      `<label class="selector-chip" title="${escapeHTML(p.full_name)} (${escapeHTML(p.primary_role)})">` +
      `<span class="selector-chip-left">` +
      `<input type="checkbox" data-player-id="${escapeHTML(id)}" ${checked}>` +
      `<span class="selector-chip-name">${escapeHTML(p.full_name)}</span>` +
      `</span>` +
      `<span class="selector-chip-score">${roleShort}${provMark} · ${scoreLabel(p.overall_rating)}</span>` +
      `</label>`
    );
  }).join('');

  playerSelectorGrid.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const id = e.target.getAttribute('data-player-id');
      if (e.target.checked) selectedPlayerIds.add(id);
      else selectedPlayerIds.delete(id);
      updateSelectorCount();
    });
  });

  updateSelectorCount();
}

async function loadSelectablePlayers(preserveSelection = false) {
  const format = generatorFormatSelect?.value || 'ALL';
  try {
    const response = await fetch(`${API_BASE}/ratings/leaderboard?format=${encodeURIComponent(format)}&limit=200`);
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Could not load players');

    selectablePlayers = Array.isArray(data.players) ? data.players : [];
    const validIds = new Set(selectablePlayers.map((p) => String(p.player_id || p.id)));

    if (!preserveSelection || selectedPlayerIds.size === 0) {
      selectedPlayerIds = new Set(validIds);
    } else {
      selectedPlayerIds = new Set([...selectedPlayerIds].filter((id) => validIds.has(id)));
    }
    renderPlayerSelector();
  } catch (error) {
    if (selectorCount) selectorCount.textContent = 'Could not load player pool';
    console.error('Load selectable players error:', error);
  }
}

if (selectAllPlayersBtn) {
  selectAllPlayersBtn.addEventListener('click', () => {
    selectedPlayerIds = new Set(selectablePlayers.map((p) => String(p.player_id || p.id)));
    renderPlayerSelector();
  });
}

if (selectPlayedOnlyBtn) {
  selectPlayedOnlyBtn.addEventListener('click', () => {
    selectedPlayerIds = new Set(
      selectablePlayers
        .filter((p) => p.rating_status !== 'PROVISIONAL')
        .map((p) => String(p.player_id || p.id))
    );
    renderPlayerSelector();
  });
}

if (clearPlayersBtn) {
  clearPlayersBtn.addEventListener('click', () => {
    selectedPlayerIds.clear();
    renderPlayerSelector();
  });
}

if (generatorFormatSelect) {
  generatorFormatSelect.addEventListener('change', () => loadSelectablePlayers(true));
}

function renderGeneratedTeams(result) {
  const coreSize = result.balance?.core_size || 4;
  function card(team) {
    const rows = team.players.map((p) => {
      const stats = p.stats || {};
      const statusTag = p.rating_status === 'PROVISIONAL' ? 'PROVISIONAL (DB MEDIAN)' : `RANK #${p.rank}`;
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
      '<span class="generated-team-score">Avg ' + scoreLabel(team.average_rating) +
      ' · Top-' + coreSize + ' ' + scoreLabel(team.top_core_average) + '</span></div>' +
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
    ' · Overall gap: ' + scoreLabel(result.balance?.rating_difference) +
    ' · Top-' + coreSize + ' core gap: ' + scoreLabel(result.balance?.top_core_difference) +
    ' · Batting gap: ' + scoreLabel(result.balance?.batting_difference) +
    ' · Bowling gap: ' + scoreLabel(result.balance?.bowling_difference) +
    ' · Size gap: ' + Number(result.balance?.player_count_difference || 0) + '</p>' +
    '<p>Database pool (' + (db.total_players ?? result.players.length) + ' active players): ' +
    'Median ' + Number(db.median_runs_per_match || 0).toFixed(2) + ' runs/match · ' +
    Number(db.median_wickets_per_match || 0).toFixed(2) + ' wickets/match ' +
    '(Avg ' + Number(db.avg_runs_per_match || 0).toFixed(2) + ' runs · ' +
    Number(db.avg_wickets_per_match || 0).toFixed(2) + ' wkts).</p>' +
    (notes ? '<ul>' + notes + '</ul>' : '') +
    '<small>Suggestions do not overwrite saved team rosters. Ratings are always computed against the full active database before balancing your selected match-day pool.</small></div>';

  generatedTeams.innerHTML = card(result.teamA) + card(result.teamB) + summaryHtml;
}

async function handleGenerateTeams() {
  const chosenIds = [...selectedPlayerIds];
  if (selectablePlayers.length > 0 && chosenIds.length < 2) {
    generatorStatus.textContent = 'Select at least 2 players from the Match-Day Player Pool.';
    return;
  }

  generateTeamsBtn.disabled = true;
  generateTeamsBtn.textContent = 'Balancing teams...';
  generatorStatus.textContent = 'Calculating database-relative ratings and balancing teams...';
  generatedTeams.innerHTML = '';

  try {
    const format = generatorFormatSelect?.value || 'ALL';
    const payload = { format };
    if (chosenIds.length >= 2 && chosenIds.length < selectablePlayers.length) {
      payload.playerIds = chosenIds;
    }

    const response = await fetch(API_BASE + '/teams/balanced', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Team generation failed');

    generatedResult = data;
    renderGeneratedTeams(data);
    generatorStatus.textContent =
      'Generated balanced teams from ' + data.players.length + ' selected players (' + data.format +
      '). Overall gap: ' + scoreLabel(data.balance?.rating_difference) +
      ' · Top-' + (data.balance?.core_size || 4) + ' gap: ' + scoreLabel(data.balance?.top_core_difference) + '.';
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
loadSelectablePlayers(false);
