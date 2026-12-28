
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

function number(value) {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}


function calculatePlayerStrength(player) {
  if (player.effective_rating !== null && player.effective_rating !== undefined) {
    return Math.round(Math.max(0, Math.min(100, number(player.effective_rating))));
  }
  const runs = number(player.total_runs);
  const ballsFaced = number(player.total_balls_faced);
  const fours = number(player.total_fours);
  const sixes = number(player.total_sixes);
  const wickets = number(player.total_wickets);
  const ballsBowled = number(player.total_balls_bowled);
  const runsConceded = number(player.total_runs_conceded);
  const dismissals = number(player.total_catches) +
    number(player.total_run_outs) + number(player.total_stumpings);

  const hasBatting = runs > 0 || ballsFaced > 0 || fours > 0 || sixes > 0;
  const hasBowling = wickets > 0 || ballsBowled > 0 || runsConceded > 0;
  const hasFielding = dismissals > 0;

  const strikeRate = ballsFaced > 0 ? runs * 100 / ballsFaced : 0;
  const boundaryRuns = fours * 4 + sixes * 6;
  const boundaryRate = runs > 0 ? Math.min(1, boundaryRuns / runs) : 0;

  // Fixed cricket benchmarks: ratings no longer change when another player
  // is added to or removed from the generator's player pool.
  const battingScore = Math.min(100,
    40 * (1 - Math.exp(-runs / 150)) +
    (ballsFaced > 0 ? 35 * Math.min(strikeRate, 200) / 200 : 0) +
    (runs > 0 ? 25 * Math.min(boundaryRate / 0.60, 1) : 0)
  );

  const economy = ballsBowled > 0 ? runsConceded * 6 / ballsBowled : 0;
  const wicketsPerOver = ballsBowled > 0 ? wickets * 6 / ballsBowled : 0;
  const bowlingScore = Math.min(100,
    45 * (1 - Math.exp(-wickets / 15)) +
    (ballsBowled > 0 ? 30 * Math.max(0, Math.min(1, (12 - economy) / 10)) : 0) +
    (ballsBowled > 0 ? 25 * Math.min(wicketsPerOver / 2, 1) : 0)
  );

  const fieldingScore = Math.min(100, dismissals * 12);
  const role = String(player.primary_role || '').toUpperCase();

  let score = 0;
  if (role === 'BATTER') {
    score = battingScore;
  } else if (role === 'BOWLER') {
    score = bowlingScore;
  } else if (role === 'ALL_ROUNDER') {
    const components = [];
    if (hasBatting) components.push(battingScore);
    if (hasBowling) components.push(bowlingScore);
    score = components.length
      ? components.reduce((sum, value) => sum + value, 0) / components.length
      : 0;
  } else if (role === 'WICKET_KEEPER') {
    const components = [];
    if (hasBatting) components.push({ value: battingScore, weight: 0.6 });
    if (hasFielding) components.push({ value: fieldingScore, weight: 0.4 });
    const weight = components.reduce((sum, item) => sum + item.weight, 0);
    score = weight
      ? components.reduce((sum, item) => sum + item.value * item.weight, 0) / weight
      : 0;
  } else {
    const components = [];
    if (hasBatting) components.push(battingScore);
    if (hasBowling) components.push(bowlingScore);
    if (hasFielding) components.push(fieldingScore);
    score = components.length
      ? components.reduce((sum, value) => sum + value, 0) / components.length
      : 0;
  }

  return Math.round(Math.max(0, Math.min(100, score)));
}

function preparePlayerRatings(list) {
  return list.map(player => ({
    ...player,
    strength: calculatePlayerStrength(player),
    strengthSource: player.effective_rating !== null && player.effective_rating !== undefined
      ? 'BA-MACR · confidence-adjusted' : 'Legacy estimate · no verified BA-MACR rating'
  }));
}

function generateBalancedTeams() {
  if (performancePlayers.length < 2) {
    throw new Error('At least two active players are required.');
  }

  const ratedPlayers = preparePlayerRatings(performancePlayers);
  const roleOrder = ['BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER', 'OTHER'];
  const buckets = new Map(roleOrder.map(role => [role, []]));

  for (const player of ratedPlayers) {
    const role = String(player.primary_role || '').toUpperCase();
    buckets.get(buckets.has(role) ? role : 'OTHER').push(player);
  }

  let best = null;
  let bestCost = Infinity;

  for (let iteration = 0; iteration < 5000; iteration++) {
    const teamA = [];
    const teamB = [];
    let strengthA = 0;
    let strengthB = 0;

    for (const role of roleOrder) {
      const shuffled = [...buckets.get(role)].sort(() => Math.random() - 0.5);
      shuffled.sort((x, y) => y.strength - x.strength);
      if (Math.random() < 0.5) shuffled.reverse();

      let countA = 0;
      let countB = 0;
      for (const player of shuffled) {
        let putInA;
        if (countA < countB) putInA = true;
        else if (countB < countA) putInA = false;
        else putInA = strengthA <= strengthB;

        if (putInA) {
          teamA.push(player);
          countA++;
          strengthA += player.strength;
        } else {
          teamB.push(player);
          countB++;
          strengthB += player.strength;
        }
      }
    }

    const totalStrength = Math.max(1, strengthA + strengthB);
    const strengthDifference = Math.abs(strengthA - strengthB) / totalStrength * 100;
    const sizeDifference = Math.abs(teamA.length - teamB.length) * 2;
    const cost = strengthDifference + sizeDifference;

    if (cost < bestCost) {
      bestCost = cost;
      best = { teamA: [...teamA], teamB: [...teamB], strengthA, strengthB };
    }
  }

  return {
    teamA: { info: { name: 'Team A' }, players: best.teamA, strength: best.strengthA },
    teamB: { info: { name: 'Team B' }, players: best.teamB, strength: best.strengthB }
  };
}

function renderGeneratedTeams(result) {
  const { teamA, teamB } = result;

  const difference = Math.abs(teamA.strength - teamB.strength);
  const totalA = teamA.players.length;
  const totalB = teamB.players.length;

  function renderCard(team) {
    const average = team.players.length
      ? Math.round(team.strength / team.players.length)
      : 0;

    return `
      <div class="generated-team-card">
        <div class="team-header">
          <div>
            <span class="eyebrow">GENERATED SQUAD</span>
            <h3>${escapeHTML(team.info.name)}</h3>
          </div>
          <span class="generated-team-score">
            Strength ${average}/100
          </span>
        </div>

        <p class="muted">
          ${team.players.length} players
        </p>

        ${team.players.map(player => `
          <div class="generated-player">
            <div>
              <strong>${escapeHTML(player.full_name)}</strong>
              <small>
                ${escapeHTML(player.primary_role || 'Player')}

              </small>
            </div>
            <span class="player-rating">
              ${player.strength}/100
            </span>
          </div>
        `).join('')}
      </div>
    `;
  }

  generatedTeams.innerHTML = `
    ${renderCard(teamA)}
    ${renderCard(teamB)}

    <div class="balance-summary" style="grid-column:1/-1">
      <strong>Team Balance Analysis</strong>
      <p>
        ${escapeHTML(teamA.info.name)}: ${totalA} players ·
        ${escapeHTML(teamB.info.name)}: ${totalB} players
      </p>
      <p>
        Total strength difference: ${difference} points
      </p>
      <p>
        This is a performance-based suggestion, not a guaranteed
        prediction of match results.
      </p>
    </div>
  `;
}

async function handleGenerateTeams() {
  generateTeamsBtn.disabled = true;
  generateTeamsBtn.textContent = 'Analyzing performances...';

  generatorStatus.textContent = 'Loading player performance data...';
  generatedTeams.innerHTML = '';

  try {
    await loadPerformancePlayers();

    generatedResult = generateBalancedTeams();

    renderGeneratedTeams(generatedResult);

    generatorStatus.textContent =
      `Successfully analyzed ${performancePlayers.length} active players.`;

  } catch (error) {
    console.error('Smart generator error:', error);
    generatorStatus.textContent = error.message;
    generatedTeams.innerHTML = '';
  } finally {
    generateTeamsBtn.disabled = false;
    generateTeamsBtn.textContent = '✦ Generate Balanced Teams';
  }
}

generateTeamsBtn.addEventListener('click', handleGenerateTeams);

loadTeams();
