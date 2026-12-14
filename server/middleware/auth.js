import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import db from '../db.js';

import { sessionSigningKey, legacyEncryptionSeed } from '../lib/session-signing-key.js';
export const JWT_SECRET = sessionSigningKey();
// Existing encrypted integration secrets must survive a session-key upgrade.
export const TOKEN_ENCRYPTION_SEED = legacyEncryptionSeed(process.env);

/** Returns true if user management is active (at least one user exists) */
export function userMgmtActive() {
  return db.prepare('SELECT 1 FROM users LIMIT 1').get() != null;
}

// Sessions are bounded and tied to the current account credentials and role.
const DEFAULT_SESSION_HOURS = 720;
const configuredMax = Number(process.env.MAX_SESSION_HOURS || 720);
const MAX_SESSION_HOURS = Number.isFinite(configuredMax) && configuredMax > 0
  ? Math.min(configuredMax, 8760) : DEFAULT_SESSION_HOURS;
function sessionHours() {
  const value = db.prepare("SELECT value FROM app_config WHERE key = 'session_hours'").get()?.value;
  const hours = Number(value);
  return Math.min(Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SESSION_HOURS, MAX_SESSION_HOURS);
}
export function invalidateAllSessions() {
  db.prepare("INSERT OR REPLACE INTO app_config(key,value) VALUES ('security_session_epoch',?)").run(crypto.randomBytes(32).toString('hex'));
}
function accountStamp(user) {
  return crypto.createHmac('sha256', JWT_SECRET)
    .update(JSON.stringify([user.id, user.username, user.password_hash, user.role, user.created_at, db.prepare("SELECT value FROM app_config WHERE key='security_session_epoch'").get()?.value || 'initial'])).digest('hex');
}
const tokenHash = token => crypto.createHash('sha256').update(token).digest('hex');
export function signToken(user) {
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  if (!current) throw new Error('Account no longer exists');
  return jwt.sign({ id: current.id, username: current.username, role: current.role,
    sv: accountStamp(current), csrf: crypto.randomBytes(16).toString('hex'),
    jti: crypto.randomUUID() }, JWT_SECRET, { expiresIn: `${sessionHours()}h` });
}
export function sessionMaxAge() { return sessionHours() * 60 * 60 * 1000; }
export function revokeSession(token) {
  if (typeof token !== 'string') return;
  try {
    const claims = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    if (!claims.exp) return;
    db.prepare('INSERT OR REPLACE INTO revoked_sessions (token_hash, expires_at) VALUES (?,?)')
      .run(tokenHash(token), claims.exp);
    db.prepare('DELETE FROM revoked_sessions WHERE expires_at <= ?').run(Math.floor(Date.now()/1000));
  } catch { /* Unverifiable tokens are already unusable. */ }
}
function currentSession(token) {
  const claims = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  if (!claims.exp || !claims.sv || !claims.csrf || claims.scope) return null;
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(claims.id);
  if (!current || claims.sv !== accountStamp(current)) return null;
  if (db.prepare('SELECT 1 FROM revoked_sessions WHERE token_hash = ?').get(tokenHash(token))) return null;
  return { ...claims, sessionHash: tokenHash(token), username: current.username, role: current.role };
}

// This capability can read authorized image routes only, never other APIs.
export function signImageTicket(user) {
  const current = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
  if (!current || !user.sessionHash) return null;
  return jwt.sign({ id: current.id, sv: accountStamp(current), scope: 'images', parent: user.sessionHash },
    JWT_SECRET, { expiresIn: Math.min(3600, Math.max(1, user.exp - Math.floor(Date.now()/1000))) });
}
export function imageTicketUser(token) {
  if (typeof token !== 'string') return null;
  try {
    const claims = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(claims.id);
    if (claims.scope !== 'images' || !claims.parent || !user || claims.sv !== accountStamp(user)) return null;
    if (db.prepare('SELECT 1 FROM revoked_sessions WHERE token_hash=?').get(claims.parent)) return null;
    return { id: user.id, role: user.role };
  } catch { return null; }
}

// A bearer token is ours when its signature verifies with our secret,
// expired or not: { user } (null once expired). Anything else (an API
// token, a reverse proxy's or identity provider's token) isn't: null.
// jsonwebtoken checks the signature before the times, so an expiry error
// means the signature held.
function _ourBearer(token) {
  try { return { user: currentSession(token) }; } catch (e) {
    return e?.name === 'TokenExpiredError' || e?.name === 'NotBeforeError' ? { user: null } : null;
  }
}

/** Attach req.user from our bearer token or the session cookie (non-blocking).
 *  req.authVia says which one decided: 'bearer', 'cookie' or null. */
export function authenticate(req, res, next) {
  // Our token in the Authorization header decides: the Android app sends
  // the signed-in account's token there, and its HTTP layer can also carry
  // a cookie an earlier account's sign-in left behind. Expired, it is no
  // session, never the cookie's. A bearer that isn't ours (a reverse proxy
  // in front of the web app can add its own) is left alone, and the web
  // signs in with its cookie as before.
  const auth = req.headers.authorization;
  const ours = auth?.startsWith('Bearer ') ? _ourBearer(auth.slice(7)) : null;
  if (ours) { req.user = ours.user; req.authVia = 'bearer'; return next(); }
  const cookie = req.cookies?.nt_token;
  req.user = null;
  if (cookie) { try { req.user = currentSession(cookie); } catch { /* no session */ } }
  req.authVia = req.user ? 'cookie' : null;
  next();
}

/** Require a logged-in user when user management is active; pass through otherwise */
export function requireAuth(req, res, next) {
  if (!userMgmtActive()) return next();           // single-user mode — always allow
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  next();
}

/** Require admin role. When user management is off the whole admin/non-admin
 *  distinction is meaningless (the single user IS the owner), so pass through
 *  in that mode — mirrors requireAuth above. Without this, admin-gated routes
 *  like POST /api/full-backup are unreachable from single-user installs even
 *  though the frontend correctly identifies them as effectively-admin. */
export function requireAdmin(req, res, next) {
  if (!userMgmtActive()) return next();  // single-user mode = effectively admin
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}
