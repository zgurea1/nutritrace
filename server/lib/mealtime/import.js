import fs from 'node:fs';
import path from 'node:path';
import db from '../../db.js';
import { encodeRecipe, recipePortion } from '../../../src/lib/mealtime/recipe.js';
export const privateRoot = () => path.resolve(process.env.UPLOADS_PATH || './uploads', 'mealtime-private');
export function planNotebook(uid, rows, automatic = false) {
  return rows.map(row => {
    const old = db.prepare(`SELECT * FROM meals WHERE user_id IS ? AND source_app=? AND source_external_id=? ${automatic ? '' : 'AND deleted_at IS NULL'} LIMIT 1`).get(uid, 'mealtime', row.recipe.sourceId);
    return { ...row, old, action: !old ? 'create' : old.source_url === 'mealtime-sha256:' + row.digest || automatic ? 'skip' : 'conflict' };
  });
}
export function notebookSummary(plan) {
  return { recipes: plan.length, create: plan.filter(p => p.action === 'create').length, skipped: plan.filter(p => p.action === 'skip').length, conflicts: plan.filter(p => p.action === 'conflict').length };
}
export function applyNotebook(uid, plan) {
  if (plan.some(p => p.action === 'conflict')) throw Object.assign(Error('Existing recipes differ; no recipes were replaced'), { status: 409 });
  const written = [];
  try {
    fs.mkdirSync(privateRoot(), { recursive: true, mode: 0o700 });
    db.transaction(() => {
      for (const row of plan) {
        if (row.action !== 'create') continue;
        const r = row.recipe, p = recipePortion(r, 1);
        const img = `${row.digest}.${row.ext}`;
        const file = path.join(privateRoot(), img);
        if (!fs.existsSync(file)) { fs.writeFileSync(file, row.image, { flag: 'wx', mode: 0o600 }); written.push(file); }
        db.prepare(`INSERT INTO meals (user_id,name,nutrition,items,img_url,notes,is_recipe,portion,unit,servings,visibility,source_app,source_external_id,source_url,updated_at)
          VALUES (?,?,?,?,?,?,1,?,?,1,'private','mealtime',?,?,datetime('now'))`).run(
          uid, r.title, JSON.stringify(p.nutrition), '[]', `/api/mealtime/images/${img}`, encodeRecipe(r), p.portion, p.unit, r.sourceId, 'mealtime-sha256:' + row.digest);
      }
    })();
  } catch (error) { for (const f of written) fs.rmSync(f, { force: true }); throw error; }
  return notebookSummary(plan);
}
