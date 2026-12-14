import { userMgmtActive } from './auth.js';

const SAFE_METHODS  = new Set(['GET', 'HEAD', 'OPTIONS']);
// Login/logout/register don't need CSRF — they're how you get a token in the first place.
// Wellness OAuth callbacks are exempt because OAuth providers redirect users back to us
// via a top-level navigation that can't carry our CSRF header — those endpoints validate
// their own state token (CSRF-equivalent) via the oauth_state DB table.
const PUBLIC_AUTH = new Set(['/api/auth/login', '/api/auth/forgot-password', '/api/auth/reset-password', '/api/auth/accept-invite', '/api/auth/recover']);
const OAUTH_CALLBACK = /^\/api\/(?:auth\/oidc|wellness\/(?:fitbit|google-health|withings|garmin))\/callback(?:\/[^/]+)?$/;
const BEARER_ONLY = ['/api/v1', '/api/mcp'];

/**
 * CSRF protection for cookie-based (PWA) sessions.
 *
 * Strategy: synchronizer token embedded in the JWT.
 * - Requests signed in by our bearer token are CSRF-safe (attacker can't set headers via HTML form/img).
 *   A cookie session is checked even when the request also carries someone else's bearer.
 * - Single-user mode has no auth cookies, so CSRF isn't relevant.
 * - Legacy sessions must reauthenticate; there is no indefinite CSRF bypass.
 */
export function csrfProtect(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (PUBLIC_AUTH.has(req.path)) return next();
  if (req.path === '/api/auth/register' && !userMgmtActive()) return next();
  // Allow OAuth callback paths (e.g. /api/wellness/fitbit/callback) — they validate
  // their own state tokens, and the cross-origin redirect can't carry our CSRF header.
  if (OAUTH_CALLBACK.test(req.path)) return next();
  if (!userMgmtActive()) return next();                         // single-user mode
  // Signed in by our bearer token: CSRF-safe (a page can't set the header).
  // A session from the cookie is checked even when the request carries
  // someone else's bearer (a reverse proxy can add one).
  if (req.authVia === 'bearer') return next();
  // The API (/api/v1, /api/mcp) signs in by its own API token only, never
  // the cookie, and its clients send no CSRF token.
  if (BEARER_ONLY.some(p => req.path === p || req.path.startsWith(p + '/')) && req.headers.authorization?.startsWith('Bearer ')) return next();
  if (!req.user) return next(); // requireAuth will reject unauthenticated writes.
  if (!req.user.csrf) return res.status(403).json({ error: 'Sign in again to refresh this session' });

  const header = req.headers['x-csrf-token'];
  if (!header || header !== req.user.csrf) {
    return res.status(403).json({ error: 'Invalid CSRF token' });
  }
  next();
}
