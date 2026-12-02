import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import AdmZip from '../server/node_modules/adm-zip/adm-zip.js';
const temp = mkdtempSync(join(tmpdir(), 'nutritrace-library-'));
process.env.DB_PATH = join(temp, 'test.db'); process.env.UPLOADS_PATH = join(temp, 'uploads');
process.env.NODE_ENV = 'test'; process.env.JWT_SECRET = 'library-test-only';
const { default: db } = await import('../server/db.js');
const { default: express } = await import('../server/node_modules/express/index.js');
const { default: meals } = await import('../server/routes/meals.js');
const { default: library } = await import('../server/routes/mealtime.js');
const { authenticate, signToken } = await import('../server/middleware/auth.js');
const { pinLibraryOwner, libraryOwnerId, libraryFile, ensureLibrary } = await import('../server/lib/mealtime/library.js');
const { sha256 } = await import('../server/lib/mealtime/archive.js');
const app = express(); app.use(express.json()); app.use(authenticate); app.use('/api/meals', meals); app.use('/api/mealtime', library);
app.use((e, req, res, next) => res.status(e.status || 500).json({ error: e.message }));
const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => { await new Promise(r => server.close(r)); db.close(); rmSync(temp, { recursive: true, force: true }); });
function user(name, role) { const id = Number(db.prepare('INSERT INTO users (username,password_hash,role,email) VALUES (?,?,?,?)').run(name, 'test-only', role, name + '@example.invalid').lastInsertRowid); return { id, token: signToken({ id, username: name, role }) }; }
const owner = user('owner', 'admin'), guest = user('guest', 'user'), outsider = user('another-admin', 'admin');
async function api(path, who = owner, method = 'GET', body) { return fetch(base + path, { method, headers: { ...(who ? { Authorization: 'Bearer ' + who.token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64');
function archive() {
 const zip = new AdmZip(), recipes = [];
 for (let i = 0; i < 110; i++) { const image = `images/fixture_${i}.png`; zip.addFile(image, png); recipes.push({ version: 1, sourceId: 'fixture_' + i, title: 'Fixture ' + i, category: '', reference: '', ingredients: ['An ingredient'], instructions: ['Prepare.'], cookedYieldG: null, nutrition: { calories: 100, proteins: 10, fat: 5, carbohydrates: 2 }, image, imageSha256: sha256(png) }); }
 zip.addFile('manifest.json', Buffer.from(JSON.stringify({ format: 'nutritrace-mealtime-v1', recipes }))); return zip.toBuffer();
}
let rows;
test('automatic provisioning waits for pinned identity and private file, never guesses the owner', async () => {
 assert.equal(ensureLibrary().reason, 'owner_not_configured');
 assert.equal((await (await api('/api/meals?recipes=1')).json()).length, 0);
 pinLibraryOwner(owner.id); assert.equal(ensureLibrary().reason, 'private_bundle_missing');
 mkdirSync(join(process.env.UPLOADS_PATH, 'mealtime-private'), { recursive: true }); writeFileSync(libraryFile(), archive(), { mode: 0o600 });
 rows = await (await api('/api/meals?recipes=1')).json(); assert.equal(rows.length, 110);
 assert.equal((await (await api('/api/meals?recipes=1')).json()).length, 110);
 assert.equal(db.prepare('SELECT count(*) n FROM meals').get().n, 110);
 assert.equal((await (await api('/api/meals?recipes=1', outsider)).json()).length, 0);
 assert.equal((await api('/api/meals/' + rows[0].id, outsider)).status, 403);
 assert.equal((await api(rows[0].img_url, outsider)).status, 404);
});
test('only owner grants explicit accounts, updates conflict and revocation applies to rows and photos', async () => {
 const state = await (await api('/api/mealtime/access')).json(); assert.equal(state.owner, true);
 assert.deepEqual(await (await api('/api/mealtime/access', outsider)).json(), { owner: false });
 assert.equal((await api('/api/mealtime/access', outsider, 'PUT', { userIds: [guest.id], expectedRevision: state.revision })).status, 403);
 const grant = await api('/api/mealtime/access', owner, 'PUT', { userIds: [guest.id], expectedRevision: state.revision }); assert.equal(grant.status, 200);
 const permitted = await (await api('/api/meals?recipes=1', guest)).json(); assert.equal(permitted.length, 110); assert.ok(permitted.every(r => r.mealtime_library && r._shared_by));
 assert.equal((await api(rows[0].img_url, guest)).status, 200);
 assert.equal((await api('/api/meals/' + rows[0].id, guest, 'PUT', { name: 'Changed' })).status, 403);
 assert.equal((await api('/api/meals/' + rows[0].id, guest, 'DELETE')).status, 403);
 assert.equal((await api('/api/mealtime/access', owner, 'PUT', { userIds: [], expectedRevision: state.revision })).status, 409);
 const updated = await (await api('/api/mealtime/access')).json();
 const revoke = await api('/api/mealtime/access', owner, 'PUT', { userIds: [], expectedRevision: updated.revision }); assert.equal(revoke.status, 200);
 assert.equal((await (await api('/api/meals?recipes=1', guest)).json()).length, 0);
 assert.equal((await api('/api/meals/' + rows[0].id, guest)).status, 403);
 assert.equal((await api(rows[0].img_url, guest)).status, 404);
 assert.equal(db.prepare('SELECT role FROM users WHERE id=?').get(guest.id).role, 'user');
});
test('identity cannot transfer by email edits and repeat provisioning preserves edits and tombstones', () => {
 db.prepare('UPDATE users SET email=? WHERE id=?').run('changed@example.invalid', owner.id);
 db.prepare('UPDATE users SET email=? WHERE id=?').run('owner@example.invalid', outsider.id);
 assert.equal(libraryOwnerId(), owner.id); assert.throws(() => pinLibraryOwner(outsider.id));
 db.prepare('UPDATE meals SET name=? WHERE id=?').run('Edited', rows[0].id);
 db.prepare("UPDATE meals SET deleted_at=datetime('now') WHERE id=?").run(rows[1].id);
 utimesSync(libraryFile(), new Date(), new Date(Date.now() + 1000)); ensureLibrary();
 assert.equal(db.prepare('SELECT name FROM meals WHERE id=?').get(rows[0].id).name, 'Edited');
 assert.ok(db.prepare('SELECT deleted_at FROM meals WHERE id=?').get(rows[1].id).deleted_at);
 assert.equal(db.prepare('SELECT count(*) n FROM meals').get().n, 110);
});

test('operator installer requires an existing DB and dry-run never pins or creates recipes', () => {
 const script = fileURLToPath(new URL('../server/scripts/install-mealtime.js', import.meta.url));
 const absent = spawnSync(process.execPath, [script, '--file', libraryFile(), '--owner-email', 'changed@example.invalid'], { env: { ...process.env, DB_PATH: join(temp, 'absent.db') }, encoding: 'utf8' });
 assert.notEqual(absent.status, 0); assert.match(absent.stderr, /DB_PATH must point/);
 const before = db.prepare('SELECT count(*) n FROM meals').get().n;
 const dry = spawnSync(process.execPath, [script, '--file', libraryFile(), '--owner-email', 'changed@example.invalid'], { env: process.env, encoding: 'utf8' });
 assert.equal(dry.status, 0, dry.stderr); assert.match(dry.stdout, /"dryRun":true/);
 assert.equal(db.prepare('SELECT count(*) n FROM meals').get().n, before);
 assert.equal(libraryOwnerId(), owner.id);
});
