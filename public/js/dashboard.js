const bookingForm = document.getElementById('booking-form');
const bookingList = document.getElementById('my-bookings');
const tableSelect = document.getElementById('table-id');
const pageMessage = document.getElementById('page-message');
const logoutButton = document.getElementById('logout-button');
const feedbackForm = document.getElementById('feedback-form');
const profileForm = document.getElementById('profile-form');

function localDateTime(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function dateLabel(value, options) {
  const normalized = value.replace(' ', 'T');
  return new Date(normalized).toLocaleString(undefined, options);
}

function showMessage(text, kind) {
  pageMessage.textContent = text;
  pageMessage.className = `alert alert-${kind} mt-4`;
  pageMessage.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderTables(tables) {
  tableSelect.replaceChildren();
  if (!tables.length) {
    tableSelect.add(new Option('No tables available right now', ''));
    tableSelect.disabled = true;
    bookingForm.querySelector('button[type="submit"]').disabled = true;
    return;
  }
  tableSelect.disabled = false;
  tableSelect.add(new Option('Select a table', ''));
  tables.forEach((table) => {
    const option = new Option(table.name, table.id);
    if (table.description) option.textContent = `${table.name} · ${table.description}`;
    tableSelect.add(option);
  });
}

function renderBookings(bookings) {
  document.getElementById('booking-count').textContent =
    `${bookings.length} ${bookings.length === 1 ? 'session' : 'sessions'}`;
  bookingList.replaceChildren();
  if (!bookings.length) {
    const empty = element('div', 'empty-state');
    empty.append(element('div', 'empty-icon', '◷'));
    empty.append(element('strong', '', 'Your next session starts here'));
    empty.append(element('p', '', 'Once you send a request, you can follow its progress here.'));
    bookingList.append(empty);
    return;
  }

  bookings.forEach((booking) => {
    const row = element('article', 'booking-row');
    const calendar = element('div', 'booking-date-icon');
    const start = new Date(booking.start_time.replace(' ', 'T'));
    calendar.append(element('span', '', start.toLocaleDateString(undefined, { month: 'short' }).toUpperCase()));
    calendar.append(element('strong', '', start.toLocaleDateString(undefined, { day: '2-digit' })));
    const details = element('div', 'booking-details');
    details.append(element('strong', '', booking.table_name));
    details.append(element('span', '', `${dateLabel(booking.start_time, { weekday: 'short', month: 'short', day: 'numeric' })} · ${dateLabel(booking.start_time, { hour: 'numeric', minute: '2-digit' })} – ${dateLabel(booking.end_time, { hour: 'numeric', minute: '2-digit' })}`));
    const status = element('span', `status-pill status-${booking.status}`, booking.status);
    row.append(calendar, details, status);
    bookingList.append(row);
  });
}

async function loadDashboard() {
  try {
    const { user } = await api('/api/auth/me');
    if (user.role === 'admin') {
      window.location.replace('/admin.html');
      return;
    }
    document.getElementById('member-name').textContent = user.name.split(' ')[0];
    document.getElementById('profile-name').value = user.name;
    document.getElementById('profile-email').value = user.email;
    const [tableData, bookingData] = await Promise.all([
      api('/api/tables'),
      api('/api/bookings/mine')
    ]);
    renderTables(tableData.tables);
    renderBookings(bookingData.bookings);
  } catch (error) {
    if (error.status === 401) {
      window.location.replace('/login.html');
      return;
    }
    showMessage(error.message, 'danger');
  }
}

feedbackForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = feedbackForm.querySelector('button[type="submit"]');
  const values = new FormData(feedbackForm);
  button.disabled = true;
  pageMessage.classList.add('d-none');
  try {
    const result = await api('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({
        subject: values.get('subject'),
        message: values.get('message')
      })
    });
    showMessage(result.message, 'success');
    feedbackForm.reset();
  } catch (error) {
    showMessage(error.message, 'danger');
  } finally {
    button.disabled = false;
  }
});

profileForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = profileForm.querySelector('button[type="submit"]');
  const values = new FormData(profileForm);
  button.disabled = true;
  pageMessage.classList.add('d-none');
  try {
    const result = await api('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        name: values.get('name'),
        email: values.get('email'),
        currentPassword: values.get('currentPassword'),
        newPassword: values.get('newPassword')
      })
    });
    document.getElementById('member-name').textContent = result.user.name.split(' ')[0];
    document.getElementById('profile-current-password').value = '';
    document.getElementById('profile-new-password').value = '';
    showMessage(result.message, 'success');
  } catch (error) {
    showMessage(error.message, 'danger');
  } finally {
    button.disabled = false;
  }
});

bookingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = bookingForm.querySelector('button[type="submit"]');
  button.disabled = true;
  pageMessage.classList.add('d-none');
  const values = new FormData(bookingForm);

  try {
    const result = await api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({
        tableId: values.get('tableId'),
        startTime: values.get('startTime'),
        endTime: values.get('endTime')
      })
    });
    showMessage(result.message, 'success');
    bookingForm.reset();
    setDefaultBookingTimes();
    await loadDashboard();
  } catch (error) {
    showMessage(error.message, 'danger');
  } finally {
    button.disabled = tableSelect.disabled;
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
  api('/api/auth/me').then(({ user }) => {
    if (user.role === 'admin') window.location.replace('/admin.html');
  }).catch((error) => {
    if (error.status === 401) {
      window.location.replace('/login.html');
      return;
    }
    showMessage(error.message, 'danger');
  });
});

const startInput = document.getElementById('start-time');
const endInput = document.getElementById('end-time');

function setDefaultBookingTimes() {
  const firstStart = new Date();
  firstStart.setMinutes(Math.ceil((firstStart.getMinutes() + 1) / 30) * 30, 0, 0);
  firstStart.setHours(firstStart.getHours() + 1);
  startInput.min = localDateTime(new Date());
  startInput.value = localDateTime(firstStart);
  endInput.min = localDateTime(new Date(firstStart.getTime() + 30 * 60000));
  endInput.value = localDateTime(new Date(firstStart.getTime() + 60 * 60000));
}

setDefaultBookingTimes();
startInput.addEventListener('change', () => {
  const start = new Date(startInput.value);
  if (Number.isNaN(start.getTime())) return;
  const minimumEnd = new Date(start.getTime() + 30 * 60000);
  endInput.min = localDateTime(minimumEnd);
  if (!endInput.value || new Date(endInput.value) < minimumEnd) {
    endInput.value = localDateTime(new Date(start.getTime() + 60 * 60000));
  }
});

document.getElementById('year').textContent = new Date().getFullYear();
loadDashboard();
