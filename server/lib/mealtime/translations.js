import fs from 'node:fs';
import path from 'node:path';
import { privateRoot } from './import.js';
import { readRecipe } from '../../../src/lib/mealtime/recipe.js';

let cacheKey = '';
let translations = new Map();

export function translationSource(recipe) {
  return { title: recipe.title, ingredients: recipe.ingredients, instructions: recipe.instructions };
}

function validText(value, maximum) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
}

export function validateTranslations(value) {
  if (value?.format !== 'nutritrace-mealtime-translations-v1' || !Array.isArray(value.recipes) || value.recipes.length !== 110) {
    throw Error('Expected translations for all 110 recipes');
  }
  const rows = new Map();
  for (const row of value.recipes) {
    if (!/^[a-z0-9_-]{1,100}$/i.test(row.sourceId || '') || rows.has(row.sourceId)) throw Error('Invalid recipe identity');
    for (const language of ['source', 'en', 'ru']) {
      const text = row[language];
      if (!validText(text?.title, 300)) throw Error('Invalid translated title');
      for (const field of ['ingredients', 'instructions']) {
        if (!Array.isArray(text[field]) || !text[field].length || text[field].length > 150 ||
            text[field].some(line => !validText(line, 5000))) throw Error('Invalid translated recipe text');
        if (language !== 'source' && text[field].length !== row.source[field].length) throw Error('Recipe text counts differ');
        if (language !== 'source') {
          for (const [index, line] of text[field].entries()) {
            const numbers = value => [...value.matchAll(/\d+(?:[.,]\d+)?/g)].map(match => match[0].replace(',', '.')).sort().join('|');
            if (numbers(line) !== numbers(row.source[field][index])) throw Error('Translation changes recipe numbers');
          }
        }
      }
    }
    rows.set(row.sourceId, row);
  }
  return rows;
}

export function recipeTranslations(food) {
  const recipe = readRecipe(food.notes)?.recipe;
  if (!recipe || food.source_app !== 'mealtime') return undefined;
  const file = path.join(privateRoot(), 'translations.json');
  if (!fs.existsSync(file)) return undefined;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 3 * 1024 * 1024) return undefined;
    const key = file + ':' + stat.size + ':' + stat.mtimeMs;
    if (key !== cacheKey) {
      translations = validateTranslations(JSON.parse(fs.readFileSync(file, 'utf8')));
      cacheKey = key;
    }
    const row = translations.get(recipe.sourceId);
    if (!row || JSON.stringify(row.source) !== JSON.stringify(translationSource(recipe))) return undefined;
    return { en: row.en, ru: row.ru };
  } catch {
    return undefined;
  }
}
