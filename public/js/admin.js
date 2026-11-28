const adminMessage = document.getElementById('admin-message');
const bookingsContainer = document.getElementById('admin-bookings');
const tablesContainer = document.getElementById('table-list');
const feedbackContainer = document.getElementById('admin-feedback');
let currentBookings = [];
let currentTables = [];

function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function showMessage(text, kind) {
  adminMessage.textContent = text;
  adminMessage.className = `alert alert-${kind}`;
  adminMessage.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function formatTime(value, options) {
  return new Date(value.replace(' ', 'T')).toLocaleString(undefined, options);
}

function renderBookings() {
  const filter = document.getElementById('booking-filter').value;
  const visible = filter === 'all' ? currentBookings : currentBookings.filter((item) => item.status === filter);
  bookingsContainer.replaceChildren();

  if (!visible.length) {
    const empty = node('div', 'empty-state admin-empty');
    empty.append(node('div', 'empty-icon', '✓'));
    empty.append(node('strong', '', filter === 'pending' ? 'All caught up' : 'Nothing to show'));
    empty.append(node('p', '', filter === 'pending' ? 'New booking requests will appear here.' : 'There are no bookings in this view.'));
    bookingsContainer.append(empty);
    return;
  }

  visible.forEach((booking) => {
    const row = node('article', 'admin-booking-row');
    const main = node('div', 'admin-booking-main');
    const title = node('div', 'admin-booking-title');
    title.append(node('strong', '', booking.customer_name));
    title.append(node('span', `status-pill status-${booking.status}`, booking.status));
    main.append(title);
    main.append(node('div', 'admin-booking-meta', `${booking.table_name} · ${formatTime(booking.start_time, { weekday: 'short', month: 'short', day: 'numeric' })}`));
    main.append(node('div', 'admin-booking-meta', `${formatTime(booking.start_time, { hour: 'numeric', minute: '2-digit' })} – ${formatTime(booking.end_time, { hour: 'numeric', minute: '2-digit' })} · ${booking.customer_email}`));
    row.append(main);

    if (booking.status === 'pending') {
      const actions = node('div', 'booking-actions');
      const approve = node('button', 'btn btn-sm btn-approve', 'Approve');
      approve.type = 'button';
      approve.setAttribute('aria-label', `Approve booking from ${booking.customer_name}`);
      approve.addEventListener('click', () => updateBooking(booking.id, 'approved'));
      const reject = node('button', 'btn btn-sm btn-reject', 'Decline');
      reject.type = 'button';
      reject.setAttribute('aria-label', `Decline booking from ${booking.customer_name}`);
      reject.addEventListener('click', () => updateBooking(booking.id, 'rejected'));
      actions.append(approve, reject);
      row.append(actions);
    }
    bookingsContainer.append(row);
  });
}

function renderTables() {
  tablesContainer.replaceChildren();
  const activeCount = currentTables.filter((table) => Number(table.is_active) === 1).length;
  document.getElementById('active-table-count').textContent = activeCount;
  document.getElementById('table-total').textContent = `${activeCount} active`;

  if (!currentTables.length) {
    tablesContainer.append(node('p', 'table-empty', 'No tables added yet.'));
    return;
  }

  currentTables.forEach((table) => {
    const active = Number(table.is_active) === 1;
    const row = node('div', `managed-table${active ? '' : ' table-inactive'}`);
    const icon = node('span', 'table-mini-icon');
    icon.append(node('i', 'bi bi-circle-fill'));
    const details = node('div', 'managed-table-details');
    details.append(node('strong', '', table.name));
    details.append(node('span', '', table.description || (active ? 'Ready for bookings' : 'Not visible to members')));
    row.append(icon, details);

    if (active) {
      const remove = node('button', 'table-remove', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${table.name} from member bookings`);
      remove.addEventListener('click', () => removeTable(table));
      row.append(remove);
    } else {
      row.append(node('span', 'removed-label', 'Removed'));
      const deleteButton = node('button', 'table-delete', 'Delete');
      deleteButton.type = 'button';
      deleteButton.setAttribute('aria-label', `Permanently delete ${table.name}`);
      deleteButton.addEventListener('click', () => deleteRemovedTable(table));
      row.append(deleteButton);
    }
    tablesContainer.append(row);
  });
}

function renderFeedback(feedback) {
  document.getElementById('feedback-count').textContent =
    `${feedback.length} ${feedback.length === 1 ? 'message' : 'messages'}`;
  feedbackContainer.replaceChildren();
  if (!feedback.length) {
    const empty = node('div', 'empty-state admin-empty');
    empty.append(node('div', 'empty-icon', '♡'));
    empty.append(node('strong', '', 'No feedback yet'));
    empty.append(node('p', '', 'Feedback submitted by members will appear here.'));
    feedbackContainer.append(empty);
    return;
  }

  feedback.forEach((item) => {
    const card = node('article', 'admin-feedback-item');
    const header = node('div', 'admin-feedback-heading');
    header.append(node('strong', '', item.subject));
    header.append(node('time', 'admin-feedback-date', formatTime(item.created_at, {
      month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
    })));
    card.append(header);
    const feedbackStatus = Number(item.is_read) === 1 ? 'Read' : 'Unread';
    card.classList.toggle('feedback-read', feedbackStatus === 'Read');
    card.append(node('span', `feedback-status${feedbackStatus === 'Read' ? ' feedback-status-read' : ''}`, feedbackStatus));
    card.append(node('p', 'admin-feedback-message', item.message));
    card.append(node('div', 'admin-booking-meta', `${item.customer_name} · ${item.customer_email}`));
    if (feedbackStatus === 'Unread') {
      const markRead = node('button', 'btn btn-sm btn-approve feedback-mark-read', 'Mark as read');
      markRead.type = 'button';
      markRead.addEventListener('click', () => markFeedbackRead(item.id));
      card.append(markRead);
    }
    feedbackContainer.append(card);
  });
}

async function updateBooking(id, status) {
  adminMessage.classList.add('d-none');
  try {
    await api(`/api/admin/bookings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });
    showMessage(`Booking ${status}.`, 'success');
    await loadData();
  } catch (error) {
    showMessage(error.message, 'danger');
  }
}

async function removeTable(table) {
  if (!window.confirm(`Remove ${table.name} from the member booking list? Existing booking history will be kept.`)) return;
  try {
    await api(`/api/admin/tables/${table.id}`, { method: 'DELETE' });
    showMessage(`${table.name} was removed from member bookings.`, 'success');
    await loadData();
  } catch (error) {
    showMessage(error.message, 'danger');
  }
}

async function deleteRemovedTable(table) {
  if (!window.confirm(`Permanently delete ${table.name} and its completed/rejected booking history? Pending or future approved bookings must be resolved first.`)) return;
  try {
    await api(`/api/admin/tables/${table.id}/permanent`, { method: 'DELETE' });
    showMessage(`${table.name} and its completed/rejected booking history were permanently deleted.`, 'success');
    await loadData();
  } catch (error) {
    showMessage(error.message, 'danger');
  }
}

async function markFeedbackRead(id) {
  try {
    await api(`/api/admin/feedback/${id}/read`, { method: 'PATCH' });
    await loadData();
  } catch (error) {
    showMessage(error.message, 'danger');
  }
}

async function loadData() {
  try {
    const [bookingData, tableData, feedbackData] = await Promise.all([
      api('/api/admin/bookings'),
      api('/api/admin/tables'),
      api('/api/admin/feedback')
    ]);
    currentBookings = bookingData.bookings;
    currentTables = tableData.tables;
    document.getElementById('pending-count').textContent = currentBookings.filter((item) => item.status === 'pending').length;
    document.getElementById('approved-count').textContent = currentBookings.filter((item) => item.status === 'approved').length;
    renderBookings();
    renderTables();
    renderFeedback(feedbackData.feedback);
  } catch (error) {
    if (error.status === 401) {
      window.location.replace('/login.html');
      return;
    }
    if (error.status === 403) {
      window.location.replace('/');
      return;
    }
    showMessage(error.message, 'danger');
  }
}

document.getElementById('add-table-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = form.querySelector('button[type="submit"]');
  const values = new FormData(form);
  submitButton.disabled = true;
  try {
    await api('/api/admin/tables', {
      method: 'POST',
      body: JSON.stringify({
        name: values.get('name'),
        description: values.get('description')
      })
    });
    form.reset();
    showMessage('Table added and available for member requests.', 'success');
    await loadData();
  } catch (error) {
    showMessage(error.message, 'danger');
  } finally {
    submitButton.disabled = false;
  }
});

document.getElementById('booking-filter').addEventListener('change', renderBookings);
document.getElementById('logout-button').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await api('/api/auth/logout', { method: 'POST' });
    window.location.replace('/login.html');
  } catch (error) {
    showMessage(error.message, 'danger');
    button.disabled = false;
  }
});

api('/api/auth/me').then(({ user }) => {
  if (user.role !== 'admin') {
    window.location.replace('/');
    return;
  }
  document.getElementById('admin-name').textContent = user.name.split(' ')[0];
  document.getElementById('admin-first-name').textContent = user.name.split(' ')[0];
  loadData();
}).catch((error) => {
  if (error.status === 401) {
    window.location.replace('/login.html');
    return;
  }
  showMessage(error.message, 'danger');
});

window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  api('/api/auth/me').then(({ user }) => {
    if (user.role !== 'admin') window.location.replace('/');
  }).catch((error) => {
    if (error.status === 401) {
      window.location.replace('/login.html');
      return;
    }
    showMessage(error.message, 'danger');
  });
});

document.getElementById('today-label').textContent =
  new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
document.getElementById('year').textContent = new Date().getFullYear();
