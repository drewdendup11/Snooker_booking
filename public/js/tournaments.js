const tournamentList = document.getElementById('tournament-list-items');
const tournamentMessage = document.getElementById('tournament-message');
const createPanel = document.getElementById('tournament-create-panel');
const tournamentForm = document.getElementById('tournament-form');
const logoutButton = document.getElementById('logout-button');
let isAdmin = false;

function element(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function showMessage(text, kind) {
  tournamentMessage.textContent = text;
  tournamentMessage.className = `alert alert-${kind} mt-4`;
  tournamentMessage.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function formatStart(value) {
  return new Date(value.replace(' ', 'T')).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function actionButton(text, className, action) {
  const button = element('button', `btn btn-sm ${className}`, text);
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}

function renderRoster(container, players) {
  container.replaceChildren();
  if (!players.length) {
    container.append(element('p', 'tournament-empty-detail', 'No players have registered yet.'));
    return;
  }
  const list = element('ol', 'tournament-roster');
  players.forEach((player) => list.append(element('li', '', player.name)));
  container.append(list);
}

function renderFixtures(container, matches) {
  container.replaceChildren();
  if (!matches.length) {
    container.append(element('p', 'tournament-empty-detail', 'No fixtures are available.'));
    return;
  }
  const rounds = new Map();
  matches.forEach((match) => {
    if (!rounds.has(match.round_number)) rounds.set(match.round_number, []);
    rounds.get(match.round_number).push(match);
  });
  rounds.forEach((roundMatches, roundNumber) => {
    const round = element('section', 'fixture-round');
    round.append(element('h4', '', `Round ${roundNumber}`));
    const list = element('ul', 'fixture-list');
    roundMatches.forEach((match) => {
      list.append(element(
        'li',
        '',
        match.player_two_name
          ? `${match.player_one_name} vs ${match.player_two_name}`
          : `${match.player_one_name} has a bye`
      ));
    });
    round.append(list);
    container.append(round);
  });
}

async function loadRoster(tournament, container, button) {
  button.disabled = true;
  try {
    const { players } = await api(`/api/admin/tournaments/${tournament.id}/players`);
    renderRoster(container, players);
    container.hidden = false;
    button.textContent = 'Hide players';
  } catch (error) {
    showMessage(error.message, 'danger');
  } finally {
    button.disabled = false;
  }
}

async function loadFixtures(tournament, container, button) {
  button.disabled = true;
  try {
    const { matches } = await api(`/api/tournaments/${tournament.id}/fixtures`);
    renderFixtures(container, matches);
    container.hidden = false;
    button.textContent = 'Hide fixtures';
  } catch (error) {
    showMessage(error.message, 'danger');
  } finally {
    button.disabled = false;
  }
}

async function registerForTournament(tournament, button) {
  button.disabled = true;
  try {
    const result = await api(`/api/tournaments/${tournament.id}/register`, {
      method: 'POST',
      body: JSON.stringify({})
    });
    showMessage(result.message, 'success');
    await loadTournaments();
  } catch (error) {
    showMessage(error.message, 'danger');
    button.disabled = false;
  }
}

function renderTournaments(tournaments) {
  tournamentList.replaceChildren();
  if (!tournaments.length) {
    const empty = element('div', 'empty-state tournament-empty');
    empty.append(element('div', 'empty-icon', '🏆'));
    empty.append(element('strong', '', 'No tournaments yet'));
    empty.append(element('p', '', 'New club tournaments will appear here when they are published.'));
    tournamentList.append(empty);
    return;
  }

  tournaments.forEach((tournament) => {
    const registeredCount = Number(tournament.registered_count);
    const playerLimit = Number(tournament.player_limit);
    const registrationOpen = Number(tournament.registration_open) === 1;
    const fixturesGenerated = Number(tournament.fixtures_generated) === 1;
    const hasStarted = new Date(tournament.start_at.replace(' ', 'T')) <= new Date();
    const isFull = registeredCount >= playerLimit;
    const card = element('article', 'panel-card tournament-card');
    const header = element('div', 'tournament-card-heading');
    const heading = element('div');
    heading.append(element('h3', '', tournament.name));
    heading.append(element(
      'span',
      `tournament-status${registrationOpen && !isFull && !hasStarted ? ' tournament-status-open' : ''}`,
      fixturesGenerated ? 'Fixtures ready' :
        registrationOpen && !hasStarted && !isFull ? 'Registration open' :
          isFull ? 'Full' : 'Registration closed'
    ));
    header.append(heading);
    card.append(header);
    card.append(element('p', 'tournament-start', formatStart(tournament.start_at)));
    card.append(element('p', 'tournament-description', tournament.description || 'A Cue Club snooker tournament.'));
    card.append(element(
      'p',
      'tournament-player-count',
      `${registeredCount} of ${playerLimit} players registered`
    ));

    const actions = element('div', 'tournament-actions');
    if (isAdmin) {
      const rosterContainer = element('div', 'tournament-detail-panel');
      rosterContainer.hidden = true;
      const rosterButton = actionButton('View players', 'btn-outline-secondary', () => {
        if (rosterContainer.hidden) {
          loadRoster(tournament, rosterContainer, rosterButton);
        } else {
          rosterContainer.hidden = true;
          rosterButton.textContent = 'View players';
        }
      });
      actions.append(rosterButton);

      if (registrationOpen) {
        actions.append(actionButton('Close registration', 'btn-outline-danger', async (event) => {
          if (!window.confirm(`Close registration for ${tournament.name}?`)) return;
          const button = event.currentTarget;
          button.disabled = true;
          try {
            await api(`/api/admin/tournaments/${tournament.id}/close-registration`, { method: 'POST' });
            showMessage('Tournament registration is closed.', 'success');
            await loadTournaments();
          } catch (error) {
            showMessage(error.message, 'danger');
            button.disabled = false;
          }
        }));
      } else if (!fixturesGenerated) {
        const generateButton = actionButton('Generate round-robin fixtures', 'btn-club', async (event) => {
          if (!window.confirm(`Generate round-robin fixtures for ${tournament.name}?`)) return;
          const button = event.currentTarget;
          button.disabled = true;
          try {
            const result = await api(`/api/admin/tournaments/${tournament.id}/fixtures`, { method: 'POST' });
            const byeMessage = result.bye_count ? ` ${result.bye_count} bye${result.bye_count === 1 ? '' : 's'} included.` : '';
            showMessage(`${result.match_count} tournament matches generated.${byeMessage}`, 'success');
            await loadTournaments();
          } catch (error) {
            showMessage(error.message, 'danger');
            button.disabled = false;
          }
        });
        generateButton.disabled = registeredCount < 2;
        actions.append(generateButton);
      }

      card.append(actions, rosterContainer);
    } else {
      if (Number(tournament.is_registered) === 1) {
        const registered = element('span', 'tournament-registered', 'You are registered');
        actions.append(registered);
      } else if (registrationOpen && !hasStarted && !isFull) {
        actions.append(actionButton('Register', 'btn-club', (event) => {
          registerForTournament(tournament, event.currentTarget);
        }));
      }
      if (fixturesGenerated) {
        const fixtureContainer = element('div', 'tournament-detail-panel');
        fixtureContainer.hidden = true;
        const fixtureButton = actionButton('View fixtures', 'btn-outline-secondary', () => {
          if (fixtureContainer.hidden) {
            loadFixtures(tournament, fixtureContainer, fixtureButton);
          } else {
            fixtureContainer.hidden = true;
            fixtureButton.textContent = 'View fixtures';
          }
        });
        actions.append(fixtureButton);
        card.append(actions, fixtureContainer);
      } else {
        card.append(actions);
      }
    }

    if (isAdmin && fixturesGenerated) {
      const fixtureContainer = element('div', 'tournament-detail-panel');
      fixtureContainer.hidden = true;
      const fixtureButton = actionButton('View fixtures', 'btn-outline-secondary', () => {
        if (fixtureContainer.hidden) {
          loadFixtures(tournament, fixtureContainer, fixtureButton);
        } else {
          fixtureContainer.hidden = true;
          fixtureButton.textContent = 'View fixtures';
        }
      });
      actions.append(fixtureButton);
      card.append(fixtureContainer);
    }
    tournamentList.append(card);
  });
}

async function loadTournaments() {
  try {
    const { tournaments } = await api('/api/tournaments');
    renderTournaments(tournaments);
  } catch (error) {
    if (error.status === 401) {
      window.location.replace('/login.html');
      return;
    }
    showMessage(error.message, 'danger');
  }
}

tournamentForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = tournamentForm.querySelector('button[type="submit"]');
  const values = new FormData(tournamentForm);
  button.disabled = true;
  try {
    const result = await api('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify({
        name: values.get('name'),
        description: values.get('description'),
        startAt: values.get('startAt'),
        playerLimit: values.get('playerLimit')
      })
    });
    tournamentForm.reset();
    document.getElementById('tournament-limit').value = '16';
    showMessage(result.message, 'success');
    await loadTournaments();
  } catch (error) {
    showMessage(error.message, 'danger');
  } finally {
    button.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    await api('/api/auth/logout', { method: 'POST' });
    window.location.replace('/login.html');
  } catch (error) {
    showMessage(error.message, 'danger');
    logoutButton.disabled = false;
  }
});

window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  api('/api/auth/me').catch((error) => {
    if (error.status === 401) {
      window.location.replace('/login.html');
      return;
    }
    showMessage(error.message, 'danger');
  });
});

document.getElementById('year').textContent = new Date().getFullYear();
api('/api/auth/me').then(({ user }) => {
  isAdmin = user.role === 'admin';
  document.getElementById('tournament-user-name').textContent = user.name.split(' ')[0];
  if (isAdmin) {
    createPanel.classList.remove('d-none');
    document.getElementById('dashboard-home').href = '/admin.html';
    document.getElementById('dashboard-link').href = '/admin.html';
    const dashboardLink = document.getElementById('dashboard-link');
    dashboardLink.replaceChildren(element('i', 'bi bi-speedometer2'), document.createTextNode(' Admin dashboard'));
  }
  loadTournaments();
}).catch((error) => {
  if (error.status === 401) {
    window.location.replace('/login.html');
    return;
  }
  showMessage(error.message, 'danger');
});
