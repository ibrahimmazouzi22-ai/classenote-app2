// Comptes enseignants : mots de passe hachés (scrypt) + sessions par cookie httpOnly
const crypto = require('crypto');
const { db } = require('./db');

const COOKIE = 'cn_session';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 jours

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}
function verifyPassword(password, hash, salt) {
  const a = Buffer.from(crypto.scryptSync(password, salt, 64).toString('hex'));
  const b = Buffer.from(hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userId);
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${MAX_AGE}${secure}`);
}
function destroySession(req, res) {
  const t = parseCookies(req)[COOKIE];
  if (t) db.prepare('DELETE FROM sessions WHERE token = ?').run(t);
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}
function requireAuth(req, res, next) {
  const t = parseCookies(req)[COOKIE];
  const row = t && db.prepare(
    `SELECT u.id, u.nom, u.prenom, u.grade, u.email FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.created_at > datetime('now', '-30 days')`).get(t);
  if (!row) return res.status(401).json({ error: 'Session expirée. Reconnectez-vous.' });
  req.user = row;
  next();
}

module.exports = { hashPassword, verifyPassword, createSession, destroySession, requireAuth };
