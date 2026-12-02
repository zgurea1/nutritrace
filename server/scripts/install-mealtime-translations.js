// Install a private, prepared translation file in the existing uploads volume.
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const { values } = parseArgs({ options: { file: { type: 'string' }, apply: { type: 'boolean' } } });
let db;
try {
  if (!values.file || !process.env.DB_PATH || !fs.existsSync(process.env.DB_PATH) || !process.env.UPLOADS_PATH) {
    throw Error('Set DB_PATH and UPLOADS_PATH, then use --file /private/translations.json [--apply]');
  }
  const stat = fs.statSync(values.file);
  if (stat.size > 3 * 1024 * 1024) throw Error('Translation file is too large');
  const bytes = fs.readFileSync(values.file);
  const { validateTranslations, translationSource } = await import('../lib/mealtime/translations.js');
  const { privateRoot } = await import('../lib/mealtime/import.js');
  const { libraryOwnerId } = await import('../lib/mealtime/library.js');
  const { readRecipe } = await import('../../src/lib/mealtime/recipe.js');
  ({ default: db } = await import('../db.js'));
  const rows = validateTranslations(JSON.parse(bytes));
  const ownerId = libraryOwnerId();
  if (!ownerId) throw Error('Install and configure the private library first');
  const recipes = db.prepare("SELECT notes FROM meals WHERE user_id=? AND source_app='mealtime' AND deleted_at IS NULL").all(ownerId);
  let matched = 0;
  for (const food of recipes) {
    const recipe = readRecipe(food.notes)?.recipe;
    if (recipe && JSON.stringify(rows.get(recipe.sourceId)?.source) === JSON.stringify(translationSource(recipe))) matched++;
  }
  if (!matched) throw Error('No translations match this installed library');
  console.log(JSON.stringify({ dryRun: !values.apply, recipes: rows.size, matched, languages: ['en', 'ru'] }));
  if (values.apply) {
    fs.mkdirSync(privateRoot(), { recursive: true, mode: 0o700 });
    const target = path.join(privateRoot(), 'translations.json');
    const temporary = target + '.pending-' + process.pid;
    try {
      fs.writeFileSync(temporary, bytes, { mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, target);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
    console.log(JSON.stringify({ ready: true, matched }));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db?.close();
}
