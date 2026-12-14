import { AsyncLocalStorage } from 'node:async_hooks';
import db from '../db.js';
import { canRead } from './sharing.js';
export const uploadContext = new AsyncLocalStorage();
export function uploadName(url) {
  if (typeof url !== 'string') return null;
  const match = /^\/uploads\/([a-zA-Z0-9][a-zA-Z0-9._-]*)$/.exec(url);
  return match && !match[1].includes('..') ? match[1] : null;
}
export function registerUpload(url, explicitUserId) {
  const name = uploadName(url); if (!name) return;
  const userId = explicitUserId === undefined ? uploadContext.getStore()?.userId : explicitUserId;
  if (userId === undefined) return; // background jobs must explicitly supply ownership
  db.prepare('INSERT OR IGNORE INTO upload_owners(filename,user_id) VALUES (?,?)').run(name, userId ?? 0);
}
export function migrateUploadOwners() {
  if (db.prepare("SELECT 1 FROM app_config WHERE key='security_upload_owners_v1'").get()) return;
  db.transaction(() => {
    for (const table of ['foods', 'meals']) for (const row of db.prepare(`SELECT user_id,img_url FROM ${table}`).all()) registerUpload(row.img_url, row.user_id);
    for (const row of db.prepare('SELECT id,avatar_url FROM users').all()) registerUpload(row.avatar_url,row.id);
    // Preserve historical images as well as the current source record.
    for (const row of db.prepare('SELECT user_id,items FROM diary').all()) {
      for (const match of String(row.items || '').matchAll(/\/uploads\/[a-zA-Z0-9][a-zA-Z0-9._-]*/g)) registerUpload(match[0], row.user_id);
    }
    db.prepare("INSERT INTO app_config(key,value) VALUES ('security_upload_owners_v1','1')").run();
  })();
}
export function canReadUpload(filename, userId) {
  const owners = db.prepare('SELECT user_id FROM upload_owners WHERE filename=?').all(filename).map(r=>r.user_id);
  if (owners.includes(userId ?? 0)) return true;
  if (userId == null || owners.length === 0) return false;
  // Arbitrarily copying a private URL into another user's record never grants access.
  for (const [table, shares, col] of [['foods','food_shares','food_id'],['meals','meal_shares','meal_id']]) {
    const rows = db.prepare(`SELECT * FROM ${table} WHERE img_url=? AND deleted_at IS NULL`).all('/uploads/'+filename);
    if (rows.some(row => owners.includes(row.user_id ?? 0) && canRead(row,userId,shares,col))) return true;
  }
  return false;
}
