import fs from 'node:fs';
import path from 'node:path';
import db from '../../db.js';
import { inspectArchive, sha256 } from './archive.js';
import { applyNotebook, planNotebook, privateRoot } from './import.js';
const OWNER_KEY = 'mealtime_library_owner_id_v1';
let loaded = '';
export function libraryOwnerId() {
  const saved = db.prepare('SELECT value FROM app_config WHERE key=?').get(OWNER_KEY)?.value;
  const value = Number(saved);
  return Number.isSafeInteger(value) && value > 0 && db.prepare('SELECT id FROM users WHERE id=?').get(value) ? value : null;
}
export function pinLibraryOwner(id) {
  if (!Number.isSafeInteger(id) || !db.prepare('SELECT id FROM users WHERE id=?').get(id)) throw Error('Existing account required');
  const saved = db.prepare('SELECT value FROM app_config WHERE key=?').get(OWNER_KEY);
  if (saved && saved.value !== String(id)) throw Error('Library owner is already pinned; no automatic reassignment');
  db.prepare('INSERT OR IGNORE INTO app_config (key,value) VALUES (?,?)').run(OWNER_KEY, String(id));
}
export const libraryFile = () => process.env.MEALTIME_NOTEBOOK_FILE || path.join(privateRoot(), 'notebook.zip');
export function libraryReady() {
  const owner = libraryOwnerId();
  return !!owner && !!db.prepare("SELECT id FROM meals WHERE user_id=? AND source_app='mealtime' AND deleted_at IS NULL LIMIT 1").get(owner);
}
export function libraryGrantIds() {
  const owner = libraryOwnerId(); if (!owner) return [];
  return db.prepare("SELECT DISTINCT s.user_id FROM meal_shares s JOIN meals m ON m.id=s.meal_id WHERE m.user_id=? AND m.source_app='mealtime' AND m.deleted_at IS NULL").all(owner).map(r => r.user_id);
}
export const libraryRevision = () => sha256(Buffer.from(JSON.stringify(libraryGrantIds().sort((a,b) => a-b))));
export function setLibraryGrants(ids, expectedRevision) {
  if (expectedRevision !== undefined && expectedRevision !== libraryRevision()) throw Object.assign(Error('Access changed; reload before saving'), { status: 409 });
  const owner = libraryOwnerId(); if (!owner || !libraryReady()) throw Object.assign(Error('Private library is not installed'), { status: 503 });
  if (!Array.isArray(ids) || ids.length > 500 || ids.some(id => !Number.isSafeInteger(id) || id === owner || !db.prepare('SELECT id FROM users WHERE id=?').get(id))) throw Object.assign(Error('Invalid existing account selection'), { status: 400 });
  db.transaction(() => {
    const meals = db.prepare("SELECT id,deleted_at FROM meals WHERE user_id=? AND source_app='mealtime'").all(owner);
    for (const meal of meals) {
      db.prepare('DELETE FROM meal_shares WHERE meal_id=?').run(meal.id);
      if (meal.deleted_at) continue;
      for (const id of new Set(ids)) db.prepare('INSERT INTO meal_shares (meal_id,user_id) VALUES (?,?)').run(meal.id, id);
      db.prepare("UPDATE meals SET visibility=?,updated_at=datetime('now') WHERE id=?").run(ids.length ? 'specific' : 'private', meal.id);
    }
  })();
}
export function ensureLibrary() {
  const owner = libraryOwnerId(); if (!owner) return { ready: false, reason: 'owner_not_configured' };
  const file = libraryFile();
  if (!fs.existsSync(file)) return { ready: libraryReady(), reason: libraryReady() ? null : 'private_bundle_missing' };
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 25 * 1024 * 1024) throw Error('Invalid private notebook file');
  const key = `${owner}:${file}:${stat.size}:${stat.mtimeMs}`;
  if (loaded !== key) {
    const grants = libraryGrantIds();
    const rows = inspectArchive(fs.readFileSync(file));
    if (rows.length !== 110) throw Error('Expected the complete 110-recipe notebook');
    applyNotebook(owner, planNotebook(owner, rows, true));
    if (grants.length) setLibraryGrants(grants);
    loaded = key;
  }
  return { ready: libraryReady(), reason: null };
}
export function allowedLibraryRows(uid) {
  const owner = libraryOwnerId();
  if (!owner || !uid || uid === owner) return [];
  return db.prepare("SELECT m.* FROM meals m JOIN meal_shares s ON s.meal_id=m.id AND s.user_id=? WHERE m.user_id=? AND m.source_app='mealtime' AND m.visibility='specific' AND m.deleted_at IS NULL ORDER BY m.name").all(uid, owner).map(row => ({ ...row, _shared_by: 'MealTime', mealtime_library: true }));
}
