// One-time transfer run by the operator from inside the NutriTrace server.
import { parseArgs } from 'node:util';
import Database from 'better-sqlite3';

const OWNER_KEY = 'mealtime_library_owner_id_v1';

try {
  const { values } = parseArgs({
    options: { from: { type: 'string' }, to: { type: 'string' }, apply: { type: 'boolean' } },
  });
  const from = values.from?.trim().toLowerCase();
  const to = values.to?.trim().toLowerCase();
  if (!from || !to || from === to) {
    throw new Error('Usage: node scripts/transfer-mealtime.js --from USER --to USER [--apply]');
  }
  if (!process.env.DB_PATH) throw new Error('Set DB_PATH to the existing NutriTrace database.');

  const db = new Database(process.env.DB_PATH, { fileMustExist: true, readonly: !values.apply });
  try {
    const transfer = db.transaction(() => {
      const findUser = db.prepare('SELECT id FROM users WHERE username = ?');
      const source = findUser.get(from);
      const target = findUser.get(to);
      if (!source || !target) throw new Error('Both user accounts must already exist.');

      const owner = db.prepare('SELECT value FROM app_config WHERE key = ?').get(OWNER_KEY)?.value;
      const count = db.prepare(`SELECT count(*) AS total,
        count(CASE WHEN deleted_at IS NULL AND is_recipe = 1 THEN 1 END) AS recipes
        FROM meals WHERE user_id = ? AND source_app = 'mealtime'`);
      const sourceRows = count.get(source.id);
      const targetRows = count.get(target.id);
      if (owner === String(target.id) && !sourceRows.total && targetRows.recipes) {
        return { alreadyTransferred: true, owner: to, recipes: targetRows.recipes };
      }
      if (owner !== String(source.id) || !sourceRows.recipes) {
        throw new Error('The source account does not own an installed library.');
      }
      if (targetRows.total) {
        throw new Error('The target account already has MealTime rows. No merge was performed.');
      }
      if (values.apply) {
        db.prepare(`DELETE FROM meal_shares WHERE user_id = ? AND meal_id IN (
          SELECT id FROM meals WHERE user_id = ? AND source_app = 'mealtime'
        )`).run(target.id, source.id);
        db.prepare(`UPDATE meals SET user_id = ?, updated_at = datetime('now'),
          visibility = CASE WHEN EXISTS (
            SELECT 1 FROM meal_shares s WHERE s.meal_id = meals.id
          ) THEN 'specific' ELSE 'private' END
          WHERE user_id = ? AND source_app = 'mealtime'`).run(target.id, source.id);
        db.prepare('UPDATE app_config SET value = ? WHERE key = ?').run(String(target.id), OWNER_KEY);
      }
      return { dryRun: !values.apply, from, to, recipes: sourceRows.recipes };
    });
    console.log(JSON.stringify(values.apply ? transfer.immediate() : transfer()));
  } finally {
    db.close();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
