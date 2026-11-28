require('dotenv').config();
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const getDatabaseConfig = require('./database-config');

const app = express();
const port = Number(process.env.PORT || 3000);
const pool = mysql.createPool({
  ...getDatabaseConfig(),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true
});

app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));
app.use(session({
  name: 'cueclub.sid',
  secret: process.env.SESSION_SECRET || 'development-secret-change-before-deploying',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 8
  }
}));

const publicDirectory = path.join(__dirname, '..', 'public');
app.get('/login.html', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.session.user) {
    return res.redirect(req.session.user.role === 'admin' ? '/admin.html' : '/');
  }
  res.sendFile(path.join(publicDirectory, 'login.html'));
});
app.get(['/', '/index.html'], (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.session.user) return res.redirect('/login.html');
  if (req.session.user.role === 'admin') return res.redirect('/admin.html');
  res.sendFile(path.join(publicDirectory, 'index.html'));
});
app.get('/admin.html', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.session.user) return res.redirect('/login.html');
  if (req.session.user.role !== 'admin') return res.redirect('/');
  res.sendFile(path.join(publicDirectory, 'admin.html'));
});
app.get('/tournaments.html', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.session.user) return res.redirect('/login.html');
  res.sendFile(path.join(publicDirectory, 'tournaments.html'));
});
app.use(express.static(publicDirectory));

function sendError(res, status, message) {
  return res.status(status).json({ error: message });
}

function requireAuth(req, res, next) {
  if (!req.session.user) return sendError(res, 401, 'Please sign in to continue.');
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return sendError(res, 403, 'Administrator access is required.');
  }
  next();
}

function requireCsrf(req, res, next) {
  const expected = req.session.csrfToken;
  const supplied = req.get('X-CSRF-Token');
  const expectedBuffer = Buffer.from(expected || '');
  const suppliedBuffer = Buffer.from(supplied || '');
  if (!expectedBuffer.length || expectedBuffer.length !== suppliedBuffer.length ||
      !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    return sendError(res, 403, 'Your session token expired. Refresh the page and try again.');
  }
  next();
}

function newCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

function validEmail(value) {
  return typeof value === 'string' && value.length <= 190 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function parseDateTime(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const [datePart, timePart] = value.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day || check.getUTCHours() !== hour ||
      check.getUTCMinutes() !== minute) return null;
  return value.replace('T', ' ') + ':00';
}

app.get('/api/auth/csrf', (req, res) => {
  req.session.csrfToken = req.session.csrfToken || newCsrfToken();
  res.json({ csrfToken: req.session.csrfToken });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session.user) return sendError(res, 401, 'Not signed in.');
  res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
});

app.post('/api/auth/register', requireCsrf, async (req, res, next) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body.password;
    if (!name || name.length > 100 || !validEmail(email) ||
        typeof password !== 'string' || password.length < 8 || password.length > 72) {
      return sendError(res, 400, 'Enter a name, valid email, and password of 8–72 characters.');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.execute(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name, email, passwordHash, 'user']
    );
    const user = { id: result.insertId, name, email, role: 'user' };
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.user = user;
      req.session.csrfToken = newCsrfToken();
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        res.status(201).json({ user, csrfToken: req.session.csrfToken });
      });
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return sendError(res, 409, 'An account with that email already exists.');
    next(error);
  }
});

app.post('/api/auth/login', requireCsrf, async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body.password;
    if (!validEmail(email) || typeof password !== 'string') {
      return sendError(res, 400, 'Enter a valid email and password.');
    }

    const [rows] = await pool.execute(
      'SELECT id, name, email, password_hash, role FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
      return sendError(res, 401, 'Email or password is incorrect.');
    }

    const user = { id: rows[0].id, name: rows[0].name, email: rows[0].email, role: rows[0].role };
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.user = user;
      req.session.csrfToken = newCsrfToken();
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        res.json({ user, csrfToken: req.session.csrfToken });
      });
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/logout', requireAuth, requireCsrf, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('cueclub.sid', { httpOnly: true, sameSite: 'lax' });
    res.json({ ok: true });
  });
});

app.patch('/api/profile', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const currentPassword = req.body.currentPassword;
    const newPassword = req.body.newPassword;
    if (!name || name.length > 100 || !validEmail(email) ||
        typeof currentPassword !== 'string' || typeof newPassword !== 'string' ||
        (newPassword && (newPassword.length < 8 || newPassword.length > 72))) {
      return sendError(res, 400, 'Enter a valid name, email, current password, and optional new password of 8–72 characters.');
    }

    const [rows] = await pool.execute(
      'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
      [req.session.user.id]
    );
    if (!rows.length || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
      return sendError(res, 403, 'Your current password is incorrect.');
    }

    const updates = [name, email];
    let updateSql = 'UPDATE users SET name = ?, email = ?';
    if (newPassword) {
      updateSql += ', password_hash = ?';
      updates.push(await bcrypt.hash(newPassword, 12));
    }
    updateSql += ' WHERE id = ?';
    updates.push(req.session.user.id);
    await pool.execute(updateSql, updates);

    req.session.user.name = name;
    req.session.user.email = email;
    res.json({ user: req.session.user, message: 'Your profile settings have been saved.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return sendError(res, 409, 'An account with that email already exists.');
    next(error);
  }
});

app.post('/api/feedback', requireAuth, requireCsrf, async (req, res, next) => {
  const subject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
  const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
  if (!subject || subject.length > 120 || !message || message.length > 2000) {
    return sendError(res, 400, 'Enter a subject (up to 120 characters) and feedback (up to 2,000 characters).');
  }
  try {
    const [result] = await pool.execute(
      'INSERT INTO feedback (user_id, subject, message) VALUES (?, ?, ?)',
      [req.session.user.id, subject, message]
    );
    res.status(201).json({ feedbackId: result.insertId, message: 'Thank you. Your feedback has been sent to the club team.' });
  } catch (error) {
    next(error);
  }
});

app.get('/api/tables', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      'SELECT id, name, description FROM pool_tables WHERE is_active = 1 ORDER BY name'
    );
    res.json({ tables: rows });
  } catch (error) {
    next(error);
  }
});

app.get('/api/bookings/mine', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT b.id, b.start_time, b.end_time, b.status, b.created_at,
              t.name AS table_name
       FROM bookings b
       JOIN pool_tables t ON t.id = b.table_id
       WHERE b.user_id = ?
       ORDER BY b.start_time DESC`,
      [req.session.user.id]
    );
    res.json({ bookings: rows });
  } catch (error) {
    next(error);
  }
});

app.post('/api/bookings', requireAuth, requireCsrf, async (req, res, next) => {
  const tableId = Number(req.body.tableId);
  const startTime = parseDateTime(req.body.startTime);
  const endTime = parseDateTime(req.body.endTime);
  if (!Number.isSafeInteger(tableId) || tableId < 1 || !startTime || !endTime) {
    return sendError(res, 400, 'Choose a table and valid start and end times.');
  }
  const startDate = new Date(req.body.startTime);
  const endDate = new Date(req.body.endTime);
  const durationMinutes = (endDate.getTime() - startDate.getTime()) / 60000;
  if (durationMinutes < 30 || durationMinutes > 240 || startDate <= new Date()) {
    return sendError(res, 400, 'Bookings must be in the future and last between 30 minutes and 4 hours.');
  }

  let connection;
  let transactionStarted = false;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const [tableRows] = await connection.execute(
      'SELECT id FROM pool_tables WHERE id = ? AND is_active = 1 FOR UPDATE',
      [tableId]
    );
    if (!tableRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 404, 'That table is no longer available.');
    }

    const [conflicts] = await connection.execute(
      `SELECT id FROM bookings
       WHERE table_id = ? AND status IN ('pending', 'approved')
         AND start_time < ? AND end_time > ?
       LIMIT 1`,
      [tableId, endTime, startTime]
    );
    if (conflicts.length) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 409, 'That table already has a request or booking during this time.');
    }

    const [result] = await connection.execute(
      'INSERT INTO bookings (user_id, table_id, start_time, end_time) VALUES (?, ?, ?, ?)',
      [req.session.user.id, tableId, startTime, endTime]
    );
    await connection.commit();
    transactionStarted = false;
    res.status(201).json({ bookingId: result.insertId, message: 'Your request has been sent to the club.' });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/tournaments', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT t.id, t.name, t.description, t.start_at, t.player_limit,
              t.registration_open, t.fixtures_generated,
              (SELECT COUNT(*) FROM tournament_registrations r
               WHERE r.tournament_id = t.id) AS registered_count,
              EXISTS (SELECT 1 FROM tournament_registrations r
                      WHERE r.tournament_id = t.id AND r.user_id = ?) AS is_registered
       FROM tournaments t
       ORDER BY (t.start_at >= CURRENT_TIMESTAMP) DESC, t.start_at ASC, t.id DESC`,
      [req.session.user.id]
    );
    res.json({ tournaments: rows });
  } catch (error) {
    next(error);
  }
});

app.post('/api/tournaments/:id/register', requireAuth, requireCsrf, async (req, res, next) => {
  if (req.session.user.role !== 'user') {
    return sendError(res, 403, 'Only members can register for tournaments.');
  }
  const tournamentId = Number(req.params.id);
  if (!Number.isSafeInteger(tournamentId) || tournamentId < 1) {
    return sendError(res, 400, 'Invalid tournament.');
  }

  let connection;
  let transactionStarted = false;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const [tournamentRows] = await connection.execute(
      `SELECT id, player_limit, registration_open,
              start_at > CURRENT_TIMESTAMP AS has_not_started
       FROM tournaments WHERE id = ? FOR UPDATE`,
      [tournamentId]
    );
    if (!tournamentRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 404, 'Tournament not found.');
    }

    const tournament = tournamentRows[0];
    if (!Number(tournament.registration_open) || !Number(tournament.has_not_started)) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 409, 'Registration for this tournament is closed.');
    }

    const [countRows] = await connection.execute(
      'SELECT COUNT(*) AS registered_count FROM tournament_registrations WHERE tournament_id = ?',
      [tournamentId]
    );
    if (Number(countRows[0].registered_count) >= Number(tournament.player_limit)) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 409, 'This tournament has reached its player limit.');
    }

    await connection.execute(
      'INSERT INTO tournament_registrations (tournament_id, user_id) VALUES (?, ?)',
      [tournamentId, req.session.user.id]
    );
    await connection.commit();
    transactionStarted = false;
    res.status(201).json({ ok: true, message: 'You are registered for the tournament.' });
  } catch (error) {
    if (connection && transactionStarted) {
      await connection.rollback();
      transactionStarted = false;
    }
    if (error.code === 'ER_DUP_ENTRY') {
      return sendError(res, 409, 'You are already registered for this tournament.');
    }
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/tournaments/:id/fixtures', requireAuth, async (req, res, next) => {
  const tournamentId = Number(req.params.id);
  if (!Number.isSafeInteger(tournamentId) || tournamentId < 1) {
    return sendError(res, 400, 'Invalid tournament.');
  }
  try {
    const [rows] = await pool.execute(
      `SELECT m.id, m.round_number, m.match_number,
              p1.name AS player_one_name, p2.name AS player_two_name
       FROM tournament_matches m
       JOIN users p1 ON p1.id = m.player_one_id
       LEFT JOIN users p2 ON p2.id = m.player_two_id
       WHERE m.tournament_id = ?
       ORDER BY m.round_number, m.match_number`,
      [tournamentId]
    );
    res.json({ matches: rows });
  } catch (error) {
    next(error);
  }
});

app.get('/api/admin/tournaments/:id/players', requireAuth, requireAdmin, async (req, res, next) => {
  const tournamentId = Number(req.params.id);
  if (!Number.isSafeInteger(tournamentId) || tournamentId < 1) {
    return sendError(res, 400, 'Invalid tournament.');
  }
  try {
    const [rows] = await pool.execute(
      `SELECT u.id, u.name, r.registered_at
       FROM tournament_registrations r
       JOIN users u ON u.id = r.user_id
       WHERE r.tournament_id = ?
       ORDER BY r.registered_at, r.id`,
      [tournamentId]
    );
    res.json({ players: rows });
  } catch (error) {
    next(error);
  }
});

app.post('/api/admin/tournaments', requireAuth, requireAdmin, requireCsrf, async (req, res, next) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const startAt = parseDateTime(req.body.startAt);
  const startDate = new Date(req.body.startAt);
  const playerLimit = Number(req.body.playerLimit);
  if (!name || name.length > 120 || description.length > 2000 ||
      !startAt || Number.isNaN(startDate.getTime()) || startDate <= new Date() ||
      !Number.isSafeInteger(playerLimit) || playerLimit < 2 || playerLimit > 64) {
    return sendError(res, 400, 'Enter a tournament name, a future start date, and a player limit from 2 to 64.');
  }
  try {
    const [result] = await pool.execute(
      `INSERT INTO tournaments (name, description, start_at, player_limit)
       VALUES (?, ?, ?, ?)`,
      [name, description || null, startAt, playerLimit]
    );
    res.status(201).json({
      tournament: {
        id: result.insertId,
        name,
        description,
        start_at: startAt,
        player_limit: playerLimit,
        registration_open: 1,
        fixtures_generated: 0,
        registered_count: 0,
        is_registered: 0
      },
      message: 'Tournament created and published.'
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/admin/tournaments/:id/close-registration', requireAuth, requireAdmin, requireCsrf, async (req, res, next) => {
  const tournamentId = Number(req.params.id);
  if (!Number.isSafeInteger(tournamentId) || tournamentId < 1) {
    return sendError(res, 400, 'Invalid tournament.');
  }
  try {
    const [result] = await pool.execute(
      'UPDATE tournaments SET registration_open = 0 WHERE id = ? AND registration_open = 1',
      [tournamentId]
    );
    if (!result.affectedRows) {
      const [rows] = await pool.execute('SELECT id FROM tournaments WHERE id = ? LIMIT 1', [tournamentId]);
      if (!rows.length) return sendError(res, 404, 'Tournament not found.');
    }
    res.json({ ok: true, registration_open: 0 });
  } catch (error) {
    next(error);
  }
});

app.post('/api/admin/tournaments/:id/fixtures', requireAuth, requireAdmin, requireCsrf, async (req, res, next) => {
  const tournamentId = Number(req.params.id);
  if (!Number.isSafeInteger(tournamentId) || tournamentId < 1) {
    return sendError(res, 400, 'Invalid tournament.');
  }

  let connection;
  let transactionStarted = false;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const [tournamentRows] = await connection.execute(
      'SELECT id, registration_open, fixtures_generated FROM tournaments WHERE id = ? FOR UPDATE',
      [tournamentId]
    );
    if (!tournamentRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 404, 'Tournament not found.');
    }

    const tournament = tournamentRows[0];
    if (Number(tournament.registration_open)) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 409, 'Close registration before generating fixtures.');
    }
    if (Number(tournament.fixtures_generated)) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 409, 'Fixtures have already been generated.');
    }

    const [registrations] = await connection.execute(
      `SELECT user_id FROM tournament_registrations
       WHERE tournament_id = ? ORDER BY registered_at, id FOR UPDATE`,
      [tournamentId]
    );
    if (registrations.length < 2) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 409, 'At least two players must register before fixtures can be generated.');
    }

    const players = registrations.map((registration) => registration.user_id);
    if (players.length % 2 !== 0) players.push(null);
    const fixtures = [];
    const roundCount = players.length - 1;
    for (let round = 1; round <= roundCount; round += 1) {
      let matchNumber = 1;
      for (let pair = 0; pair < players.length / 2; pair += 1) {
        const playerOneId = players[pair];
        const playerTwoId = players[players.length - 1 - pair];
        if (playerOneId !== null || playerTwoId !== null) {
          fixtures.push([
            tournamentId,
            round,
            matchNumber,
            playerOneId === null ? playerTwoId : playerOneId,
            playerOneId === null || playerTwoId === null ? null : playerTwoId
          ]);
          matchNumber += 1;
        }
      }
      players.splice(1, 0, players.pop());
    }

    await connection.query(
      `INSERT INTO tournament_matches
         (tournament_id, round_number, match_number, player_one_id, player_two_id)
       VALUES ?`,
      [fixtures]
    );
    await connection.execute(
      'UPDATE tournaments SET fixtures_generated = 1 WHERE id = ?',
      [tournamentId]
    );
    await connection.commit();
    transactionStarted = false;
    const byeCount = fixtures.filter((fixture) => fixture[4] === null).length;
    res.status(201).json({
      ok: true,
      match_count: fixtures.length - byeCount,
      bye_count: byeCount
    });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/admin/tables', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      'SELECT id, name, description, is_active, created_at FROM pool_tables ORDER BY id DESC'
    );
    res.json({ tables: rows });
  } catch (error) {
    next(error);
  }
});

app.post('/api/admin/tables', requireAuth, requireAdmin, requireCsrf, async (req, res, next) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    if (!name || name.length > 80 || description.length > 255) {
      return sendError(res, 400, 'Enter a table name (up to 80 characters) and description (up to 255 characters).');
    }
    const [result] = await pool.execute(
      'INSERT INTO pool_tables (name, description) VALUES (?, ?)',
      [name, description || null]
    );
    res.status(201).json({ table: { id: result.insertId, name, description, is_active: 1 } });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return sendError(res, 409, 'A table with that name already exists.');
    next(error);
  }
});

app.delete('/api/admin/tables/:id', requireAuth, requireAdmin, requireCsrf, async (req, res, next) => {
  const tableId = Number(req.params.id);
  if (!Number.isSafeInteger(tableId) || tableId < 1) return sendError(res, 400, 'Invalid table.');
  try {
    const [result] = await pool.execute(
      'UPDATE pool_tables SET is_active = 0 WHERE id = ? AND is_active = 1',
      [tableId]
    );
    if (!result.affectedRows) return sendError(res, 404, 'Table not found or already removed.');
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/admin/tables/:id/permanent', requireAuth, requireAdmin, requireCsrf, async (req, res, next) => {
  const tableId = Number(req.params.id);
  if (!Number.isSafeInteger(tableId) || tableId < 1) return sendError(res, 400, 'Invalid table.');
  let connection;
  let transactionStarted = false;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    await connection.execute(
      'SELECT id FROM bookings WHERE table_id = ? FOR UPDATE',
      [tableId]
    );
    const [tableRows] = await connection.execute(
      'SELECT id FROM pool_tables WHERE id = ? AND is_active = 0 FOR UPDATE',
      [tableId]
    );
    if (!tableRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 404, 'Removed table not found.');
    }

    await connection.execute(
      `DELETE FROM bookings
       WHERE table_id = ?
         AND (status = 'rejected' OR (status = 'approved' AND end_time <= CURRENT_TIMESTAMP))`,
      [tableId]
    );
    const [result] = await connection.execute(
      'DELETE FROM pool_tables WHERE id = ? AND is_active = 0',
      [tableId]
    );
    if (!result.affectedRows) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 404, 'Removed table not found.');
    }

    await connection.commit();
    transactionStarted = false;
    res.json({ ok: true });
  } catch (error) {
    if (connection && transactionStarted) {
      await connection.rollback();
      transactionStarted = false;
    }
    if (error.code === 'ER_ROW_IS_REFERENCED_2') {
      return sendError(res, 409, 'This table still has pending or future approved bookings. Resolve them before permanently deleting it.');
    }
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/admin/bookings', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT b.id, b.start_time, b.end_time, b.status, b.created_at,
              u.name AS customer_name, u.email AS customer_email,
              t.name AS table_name
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       JOIN pool_tables t ON t.id = b.table_id
       ORDER BY FIELD(b.status, 'pending', 'approved', 'rejected'), b.start_time ASC`
    );
    res.json({ bookings: rows });
  } catch (error) {
    next(error);
  }
});

app.get('/api/admin/feedback', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT f.id, f.subject, f.message, f.is_read, f.created_at,
              u.name AS customer_name, u.email AS customer_email
       FROM feedback f
       JOIN users u ON u.id = f.user_id
       ORDER BY f.created_at DESC, f.id DESC`
    );
    res.json({ feedback: rows });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/admin/feedback/:id/read', requireAuth, requireAdmin, requireCsrf, async (req, res, next) => {
  const feedbackId = Number(req.params.id);
  if (!Number.isSafeInteger(feedbackId) || feedbackId < 1) {
    return sendError(res, 400, 'Invalid feedback message.');
  }
  try {
    const [result] = await pool.execute(
      'UPDATE feedback SET is_read = 1 WHERE id = ?',
      [feedbackId]
    );
    if (!result.affectedRows) {
      const [rows] = await pool.execute('SELECT id FROM feedback WHERE id = ? LIMIT 1', [feedbackId]);
      if (!rows.length) return sendError(res, 404, 'Feedback message not found.');
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/admin/bookings/:id', requireAuth, requireAdmin, requireCsrf, async (req, res, next) => {
  const bookingId = Number(req.params.id);
  const status = req.body.status;
  if (!Number.isSafeInteger(bookingId) || bookingId < 1 ||
      !['approved', 'rejected'].includes(status)) {
    return sendError(res, 400, 'Choose approve or reject for a valid booking.');
  }

  let connection;
  let transactionStarted = false;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const [bookingRows] = await connection.execute(
      'SELECT id, table_id, start_time, end_time, status FROM bookings WHERE id = ? FOR UPDATE',
      [bookingId]
    );
    if (!bookingRows.length) {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 404, 'Booking not found.');
    }
    const booking = bookingRows[0];
    if (booking.status !== 'pending') {
      await connection.rollback();
      transactionStarted = false;
      return sendError(res, 409, 'Only pending requests can be reviewed.');
    }

    await connection.execute('SELECT id FROM pool_tables WHERE id = ? FOR UPDATE', [booking.table_id]);
    if (status === 'approved') {
      const [conflicts] = await connection.execute(
        `SELECT id FROM bookings
         WHERE table_id = ? AND id <> ? AND status = 'approved'
           AND start_time < ? AND end_time > ?
         LIMIT 1`,
        [booking.table_id, bookingId, booking.end_time, booking.start_time]
      );
      if (conflicts.length) {
        await connection.rollback();
        transactionStarted = false;
        return sendError(res, 409, 'Another booking was approved for this time. Reject this request instead.');
      }
    }

    await connection.execute('UPDATE bookings SET status = ? WHERE id = ?', [status, bookingId]);
    await connection.commit();
    transactionStarted = false;
    res.json({ ok: true, status });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

app.use('/api', (req, res) => sendError(res, 404, 'API endpoint not found.'));
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

async function start() {
  if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET must be set in production.');
  }
  await pool.query('SELECT 1');
  app.listen(port, () => console.log(`Cue Club is running at http://localhost:${port}`));
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Could not start Cue Club. Check your MySQL connection and database setup.', error);
    process.exitCode = 1;
  });
}

module.exports = app;
