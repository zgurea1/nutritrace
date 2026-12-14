const NATIVE_ORIGINS = new Set(['https://localhost', 'http://localhost', 'https://app.nutritrace.local']);
export function allowedOrigin(origin, req) {
  if (typeof origin !== 'string') return false;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  if (parsed.origin !== origin || !['https:', 'http:'].includes(parsed.protocol)) return false;
  if (NATIVE_ORIGINS.has(origin)) return true;
  if (process.env.PUBLIC_URL) {
    try { return parsed.origin === new URL(process.env.PUBLIC_URL).origin; } catch { return false; }
  }
  // Forwarded headers are interpreted only by Express's explicitly trusted proxies.
  return origin === `${req.protocol || 'http'}://${req.get?.('host') || req.headers?.host}`;
}
export function corsProtection(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next();
  res.vary('Origin');
  // IdP form_post callbacks use their own one-use state validation, not CORS.
  if (!allowedOrigin(origin, req) && /^\/api\/(?:auth\/oidc|wellness\/(?:fitbit|google-health|withings|garmin))\/callback(?:\/[^/]+)?$/.test(req.path)) return next();
  if (!allowedOrigin(origin, req)) return res.status(403).json({ error: 'Origin not allowed' });
  res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-CSRF-Token, X-Request-ID',
    'Access-Control-Expose-Headers': 'X-Request-ID' });
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
}
export function securityHeaders(req, res, next) {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()',
    'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
    // Observe broader restrictions before enforcing: scanner/worker/native integrations vary.
    'Content-Security-Policy-Report-Only': "default-src 'self'; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; connect-src 'self' https: wss:; worker-src 'self' blob:; font-src 'self'; media-src 'self' blob: data:" });
  if (process.env.PUBLIC_URL?.startsWith('https://')) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}
