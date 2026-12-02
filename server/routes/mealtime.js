import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import db from '../db.js';
import { requireAuth, userMgmtActive } from '../middleware/auth.js';
import { wrap } from '../logger.js';
import { makeRateLimiter } from '../middleware/rate-limit.js';
import { inspectArchive } from '../lib/mealtime/archive.js';
import { privateRoot, planNotebook, notebookSummary, applyNotebook } from '../lib/mealtime/import.js';
import { libraryOwnerId, ensureLibrary, libraryGrantIds, setLibraryGrants, libraryRevision } from '../lib/mealtime/library.js';
import { canRead } from '../lib/sharing.js';
const router = Router();
router.use(requireAuth);
const limit = makeRateLimiter({ max: 5, windowMs: 60000, label: 'mealtime-import' });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 2 } });
function owner(req) { return userMgmtActive() ? req.user.id : null; }
router.post('/import', limit, (req, res, next) => upload.single('file')(req, res, err => {
  if (err) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: 'Invalid or oversized archive' });
  next();
}), wrap((req, res) => {
  const rows = inspectArchive(req.file?.buffer);
  const uid = owner(req);
  const plan = planNotebook(uid, rows);
  const summary = notebookSummary(plan);
  if (req.body.apply !== 'true') return res.json({ ...summary, dryRun: true });
  if (req.body.rightsConfirmed !== 'true') return res.status(400).json({ error: 'Confirm your rights to import this content' });
  if (summary.conflicts) return res.status(409).json({ error: 'Existing recipes differ; no recipes were replaced', ...summary });
  applyNotebook(uid, plan);
  res.json({ ...summary, dryRun: false });
}));
router.get('/images/:name', wrap((req, res) => {
  const name = req.params.name;
  if (!/^[a-f0-9]{64}\.(jpg|png)$/.test(name)) return res.sendStatus(404);
  const uid = owner(req);
  // Image access follows the same owner and explicit-recipient checks as recipes.
  const linked = db.prepare("SELECT * FROM meals WHERE source_app='mealtime' AND img_url=? AND deleted_at IS NULL").all('/api/mealtime/images/' + name).some(row => uid != null ? canRead(row, uid, 'meal_shares', 'meal_id') : row.user_id == null);
  if (!linked) return res.sendStatus(404);
  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(path.join(privateRoot(), name));
}));
router.get('/access', wrap((req, res) => {
  const uid = owner(req), ownerId = libraryOwnerId();
  if (!uid || uid !== ownerId) return res.json({ owner: false });
  const state = ensureLibrary();
  res.json({ owner: true, ...state, allowed: libraryGrantIds(), revision: libraryRevision(), users: db.prepare('SELECT id,username,full_name FROM users WHERE id!=? ORDER BY username').all(uid) });
}));
router.put('/access', limit, wrap((req, res) => {
  if (!owner(req) || owner(req) !== libraryOwnerId()) return res.status(403).json({ error: 'Only the library owner can manage access' });
  if (!/^[a-f0-9]{64}$/.test(req.body.expectedRevision || '')) return res.status(400).json({ error: 'Access revision required' });
  setLibraryGrants(req.body.userIds, req.body.expectedRevision);
  res.json({ ok: true, allowed: libraryGrantIds(), revision: libraryRevision() });
}));
export default router;
