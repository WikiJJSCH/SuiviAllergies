const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const webPush = require('web-push');
const { appointmentFeed } = require('./calendar');
const { reminderDate } = require('./reminders');

const required = name => {
  const value = process.env[name];
  if (!value) throw new Error(`Variable manquante : ${name}`);
  return value;
};
const publicUrl = required('PUBLIC_API_URL').replace(/\/$/, '');
if (!publicUrl.startsWith('https://') && !publicUrl.startsWith('http://localhost')) throw new Error('PUBLIC_API_URL doit utiliser HTTPS');
const cookiePath = new URL(publicUrl).pathname || '/';
const secureCookie = publicUrl.startsWith('https://');
const allowedOrigin = required('ALLOWED_ORIGIN');
const registrationCode = required('REGISTRATION_CODE');
const vapidPublicKey = required('VAPID_PUBLIC_KEY');
webPush.setVapidDetails(required('VAPID_SUBJECT'), vapidPublicKey, required('VAPID_PRIVATE_KEY'));

const pool = mysql.createPool({
  host: required('DB_HOST'), port: Number(process.env.DB_PORT || 3306),
  user: required('DB_USER'), password: required('DB_PASSWORD'), database: required('DB_NAME'),
  waitForConnections: true, connectionLimit: 5, charset: 'utf8mb4',
});
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (['POST', 'PUT', 'DELETE'].includes(req.method) && req.headers.origin && req.headers.origin !== allowedOrigin) return res.sendStatus(403);
  if (req.headers.origin === allowedOrigin) {
    res.set('Access-Control-Allow-Origin', allowedOrigin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(req.headers.origin === allowedOrigin ? 204 : 403);
  next();
});

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const parseData = row => JSON.parse(row.data_json);
const emptyData = () => ({ profile: { nom: '', allergene: '', dose: '', heure: '', medecin: '', telephone: '', email: '', adresse: '', rappelActif: false, rappelMinutes: 60, timezone: 'Europe/Paris' }, jours: {} });
const safe = action => (req, res, next) => Promise.resolve(action(req, res)).catch(next);

function validData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || !data.profile || typeof data.profile !== 'object' || !data.jours || typeof data.jours !== 'object' || Array.isArray(data.jours)) return false;
  if (Object.keys(data.jours).length > 5000 || JSON.stringify(data).length > 900_000) return false;
  if (data.profile.rappelActif) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.profile.heure || '') || !Number.isInteger(data.profile.rappelMinutes) || data.profile.rappelMinutes < 5 || data.profile.rappelMinutes > 1440) return false;
  }
  try { new Intl.DateTimeFormat('fr', { timeZone: data.profile.timezone || 'Europe/Paris' }); } catch { return false; }
  return Object.entries(data.jours).every(([date, day]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && day && typeof day === 'object' && !Array.isArray(day));
}

async function auth(req, res, next) {
  const cookie = /(?:^|;\s*)sa_session=([A-Za-z0-9_-]+)/.exec(req.get('Cookie') || '');
  if (!cookie) return res.status(401).json({ error: 'Connexion nécessaire' });
  try {
    const tokenHash = hash(cookie[1]);
    const [rows] = await pool.execute('SELECT u.id, u.username FROM sa_sessions s JOIN sa_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP()', [tokenHash]);
    if (!rows.length) return res.status(401).json({ error: 'Session expirée' });
    req.user = rows[0];
    req.tokenHash = tokenHash;
    next();
  } catch (error) { next(error); }
}

async function initSchema() {
  await pool.query(`CREATE TABLE IF NOT EXISTS sa_users (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(80) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    data_json LONGTEXT NOT NULL,
    version BIGINT UNSIGNED NOT NULL DEFAULT 0,
    reminder_enabled TINYINT(1) NOT NULL DEFAULT 0,
    reminder_hour CHAR(5) NOT NULL DEFAULT '08:00',
    reminder_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 60,
    timezone VARCHAR(80) NOT NULL DEFAULT 'Europe/Paris'
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS sa_sessions (
    token_hash CHAR(64) PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    expires_at DATETIME NOT NULL,
    INDEX (user_id),
    FOREIGN KEY (user_id) REFERENCES sa_users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS sa_push_subscriptions (
    endpoint_hash CHAR(64) PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    subscription_json TEXT NOT NULL,
    INDEX (user_id),
    FOREIGN KEY (user_id) REFERENCES sa_users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS sa_calendar_feeds (
    token_hash CHAR(64) PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    INDEX (user_id),
    FOREIGN KEY (user_id) REFERENCES sa_users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS sa_reminder_deliveries (
    user_id BIGINT UNSIGNED NOT NULL,
    treatment_date DATE NOT NULL,
    sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, treatment_date),
    FOREIGN KEY (user_id) REFERENCES sa_users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

app.get('/health', safe(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true });
}));
app.get('/config', (_req, res) => res.json({ vapidPublicKey, registrationEnabled: registrationCode !== 'disabled' }));

const attempts = new Map();
function rateLimit(req, res, next) {
  const key = req.ip;
  const now = Date.now();
  const recent = (attempts.get(key) || []).filter(t => now - t < 15 * 60_000);
  if (recent.length >= 10) return res.status(429).json({ error: 'Trop de tentatives. Réessayez plus tard.' });
  recent.push(now);
  attempts.set(key, recent);
  next();
}
const issueSession = async (res, userId) => {
  const value = token();
  await pool.execute('INSERT INTO sa_sessions (token_hash,user_id,expires_at) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 30 DAY))', [hash(value), userId]);
  res.cookie('sa_session', value, { httpOnly: true, secure: secureCookie, sameSite: 'strict', path: cookiePath, maxAge: 30 * 24 * 60 * 60_000 });
};
app.post('/auth/register', rateLimit, safe(async (req, res) => {
  const { username, password, code } = req.body || {};
  if (registrationCode === 'disabled') return res.status(403).json({ error: 'Inscriptions fermées' });
  if (typeof code !== 'string' || hash(code) !== hash(registrationCode)) return res.status(403).json({ error: 'Code d’inscription incorrect' });
  if (typeof username !== 'string' || !/^[\w.@-]{3,80}$/.test(username) || typeof password !== 'string' || password.length < 12 || password.length > 200) return res.status(400).json({ error: 'Identifiant ou mot de passe invalide (12 caractères minimum)' });
  try {
    const [result] = await pool.execute('INSERT INTO sa_users (username,password_hash,data_json) VALUES (?,?,?)', [username.toLowerCase(), await bcrypt.hash(password, 12), JSON.stringify(emptyData())]);
    await issueSession(res, result.insertId);
    res.status(201).json({ username: username.toLowerCase() });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Cet identifiant existe déjà' });
    throw error;
  }
}));
app.post('/auth/login', rateLimit, safe(async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'Identifiants invalides' });
  const [rows] = await pool.execute('SELECT id, username, password_hash FROM sa_users WHERE username=?', [username.toLowerCase()]);
  if (!rows.length || !await bcrypt.compare(password, rows[0].password_hash)) return res.status(401).json({ error: 'Identifiants invalides' });
  await issueSession(res, rows[0].id);
  res.json({ username: rows[0].username });
}));
app.post('/auth/logout', auth, safe(async (req, res) => {
  await pool.execute('DELETE FROM sa_sessions WHERE token_hash=?', [req.tokenHash]);
  res.clearCookie('sa_session', { path: cookiePath, httpOnly: true, secure: secureCookie, sameSite: 'strict' });
  res.sendStatus(204);
}));
app.get('/data', auth, safe(async (req, res) => {
  const [rows] = await pool.execute('SELECT data_json,version FROM sa_users WHERE id=?', [req.user.id]);
  res.json({ username: req.user.username, data: parseData(rows[0]), version: Number(rows[0].version) });
}));
app.put('/data', auth, safe(async (req, res) => {
  const { data, version } = req.body || {};
  if (!Number.isSafeInteger(version) || version < 0 || !validData(data)) return res.status(400).json({ error: 'Données invalides' });
  const profile = data.profile;
  const [result] = await pool.execute(`UPDATE sa_users SET data_json=?,version=version+1,reminder_enabled=?,reminder_hour=?,reminder_minutes=?,timezone=? WHERE id=? AND version=?`, [
    JSON.stringify(data), profile.rappelActif ? 1 : 0, profile.heure || '08:00', profile.rappelMinutes || 60, profile.timezone || 'Europe/Paris', req.user.id, version,
  ]);
  if (!result.affectedRows) return res.status(409).json({ error: 'Le journal a changé sur un autre appareil. Rechargez-le avant de modifier ces données.' });
  res.json({ version: version + 1 });
}));
app.post('/push/subscription', auth, safe(async (req, res) => {
  const sub = req.body;
  if (typeof sub?.endpoint !== 'string' || !sub.endpoint.startsWith('https://') || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string') return res.status(400).json({ error: 'Abonnement invalide' });
  let endpointHost;
  try { endpointHost = new URL(sub.endpoint).hostname; } catch { return res.status(400).json({ error: 'Abonnement invalide' }); }
  if (!endpointHost.endsWith('.push.apple.com') && endpointHost !== 'fcm.googleapis.com' && endpointHost !== 'updates.push.services.mozilla.com') return res.status(400).json({ error: 'Service de notifications non pris en charge' });
  await pool.execute('REPLACE INTO sa_push_subscriptions (endpoint_hash,user_id,subscription_json) VALUES (?,?,?)', [hash(sub.endpoint), req.user.id, JSON.stringify(sub)]);
  res.sendStatus(204);
}));
app.delete('/push/subscription', auth, safe(async (req, res) => {
  if (typeof req.body?.endpoint !== 'string') return res.status(400).json({ error: 'Abonnement invalide' });
  await pool.execute('DELETE FROM sa_push_subscriptions WHERE endpoint_hash=? AND user_id=?', [hash(req.body.endpoint), req.user.id]);
  res.sendStatus(204);
}));
app.post('/calendar/link', auth, safe(async (req, res) => {
  const feedToken = token();
  await pool.execute('INSERT INTO sa_calendar_feeds (token_hash,user_id) VALUES (?,?)', [hash(feedToken), req.user.id]);
  const url = `${publicUrl}/calendar/${feedToken}.ics`;
  res.json({ url: url.replace(/^https:/, 'webcal:') });
}));
app.delete('/calendar/links', auth, safe(async (req, res) => {
  await pool.execute('DELETE FROM sa_calendar_feeds WHERE user_id=?', [req.user.id]);
  res.sendStatus(204);
}));
app.get('/calendar/:token.ics', safe(async (req, res) => {
  const [rows] = await pool.execute('SELECT u.data_json FROM sa_calendar_feeds f JOIN sa_users u ON u.id=f.user_id WHERE f.token_hash=?', [hash(req.params.token)]);
  if (!rows.length) return res.sendStatus(404);
  res.type('text/calendar; charset=utf-8').set('Content-Disposition', 'inline; filename="rendez-vous.ics"').send(appointmentFeed(parseData(rows[0])));
}));
app.use(express.static(path.resolve(__dirname, '../../dist'), { index: 'index.html' }));

let reminderRunning = false;
async function sendReminders() {
  if (reminderRunning) return;
  reminderRunning = true;
  try {
    const [users] = await pool.query('SELECT id,data_json,reminder_hour,reminder_minutes,timezone FROM sa_users WHERE reminder_enabled=1');
    for (const user of users) {
      let date;
      try { date = reminderDate(new Date(), user.timezone, user.reminder_hour, user.reminder_minutes); } catch { continue; }
      if (!date) continue;
      const data = parseData(user);
      if (data.jours?.[date]?.prise) continue;
      const [subs] = await pool.execute('SELECT endpoint_hash,subscription_json FROM sa_push_subscriptions WHERE user_id=?', [user.id]);
      if (!subs.length) continue;
      const [inserted] = await pool.execute('INSERT IGNORE INTO sa_reminder_deliveries (user_id,treatment_date) VALUES (?,?)', [user.id, date]);
      if (!inserted.affectedRows) continue;
      let delivered = false;
      for (const sub of subs) {
        try {
          await webPush.sendNotification(JSON.parse(sub.subscription_json), JSON.stringify({ type: 'treatment-reminder' }), { TTL: 3600 });
          delivered = true;
        } catch (error) {
          if (error.statusCode === 404 || error.statusCode === 410) await pool.execute('DELETE FROM sa_push_subscriptions WHERE endpoint_hash=?', [sub.endpoint_hash]);
          else console.error('Échec envoi notification', error.statusCode || error.message);
        }
      }
      if (!delivered) await pool.execute('DELETE FROM sa_reminder_deliveries WHERE user_id=? AND treatment_date=?', [user.id, date]);
    }
  } catch (error) { console.error('Échec vérification des rappels', error); }
  finally { reminderRunning = false; }
}

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Erreur du serveur' });
});

async function start() {
  await initSchema();
  const port = Number(process.env.PORT || 4100);
  app.listen(port, '127.0.0.1', () => console.log(`API Suivi Allergies sur 127.0.0.1:${port}`));
  void sendReminders();
  setInterval(() => { void sendReminders(); }, 60_000).unref();
  setInterval(() => { void pool.query('DELETE FROM sa_sessions WHERE expires_at<UTC_TIMESTAMP()').catch(console.error); }, 3_600_000).unref();
}

if (require.main === module) start().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { app, start, validData };
