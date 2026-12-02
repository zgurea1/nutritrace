// Trusted operator, one-time installation. Never runs at signup or in the browser.
import 'dotenv/config';
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { inspectArchive, sha256 } from '../lib/mealtime/archive.js';
const { values } = parseArgs({ options: { file: { type: 'string' }, 'owner-email': { type: 'string' }, apply: { type: 'boolean', default: false } } });
let db;
try {
  if (!values.file || !values['owner-email']) throw Error('Usage: node server/scripts/install-mealtime.js --file /private/notebook.zip --owner-email OWNER_EMAIL [--apply]');
  if (!process.env.DB_PATH || !fs.existsSync(process.env.DB_PATH)) throw Error('DB_PATH must point to the existing NutriTrace database');
  if (!process.env.UPLOADS_PATH) throw Error('UPLOADS_PATH must point to the existing private uploads volume');
  ({ default: db } = await import('../db.js'));
  const { libraryOwnerId, pinLibraryOwner, libraryFile, ensureLibrary } = await import('../lib/mealtime/library.js');
  const email = values['owner-email'].trim().toLowerCase();
  const users = db.prepare('SELECT id,username FROM users WHERE LOWER(email)=? OR LOWER(username)=?').all(email, email);
  if (users.length !== 1) throw Error('Exactly one existing account must match. No account is created.');
  const user = users[0];
  const stat = fs.statSync(values.file);
  if (stat.size > 25 * 1024 * 1024) throw Error('Private archive exceeds limit');
  const bytes = fs.readFileSync(values.file), rows = inspectArchive(bytes);
  if (rows.length !== 110) throw Error('Expected all 110 recipes');
  const existingOwner = libraryOwnerId();
  if (existingOwner && existingOwner !== user.id) throw Error('Owner is already pinned to another account');
  const target = libraryFile();
  if (fs.existsSync(target) && sha256(fs.readFileSync(target)) !== sha256(bytes)) throw Error('A different installed bundle exists; no replacement performed');
  console.log(JSON.stringify({ dryRun: !values.apply, ownerId: user.id, recipes: rows.length }));
  if (values.apply) {
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    if (!fs.existsSync(target)) {
      const temporary = target + '.pending-' + process.pid;
      fs.writeFileSync(temporary, bytes, { mode: 0o600, flag: 'wx' });
      try { fs.linkSync(temporary, target); } finally { fs.unlinkSync(temporary); }
    }
    pinLibraryOwner(user.id);
    const state = ensureLibrary();
    if (!state.ready) throw Error('Library installation was not confirmed');
    console.log(JSON.stringify({ ready: true, ownerId: user.id, automatic: true }));
  }
} finally { db?.close(); }
