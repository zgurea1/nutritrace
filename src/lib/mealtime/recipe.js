// A versioned envelope in the existing notes field survives web/native sync and
// backups without adding a second recipe model or changing the SQLite schema.
const PREFIX = '<!-- nutritrace-mealtime:v1\n';
const END = '\n-->\n';
export const MACROS = ['calories', 'proteins', 'fat', 'carbohydrates'];
export function validateRecipe(value) {
  if (!value || value.version !== 1 || !/^[a-z0-9_-]{1,100}$/i.test(value.sourceId || '')) throw Error('Invalid MealTime recipe identity');
  if (typeof value.title !== 'string' || !value.title.trim() || value.title.length > 300) throw Error('Invalid recipe title');
  for (const key of ['ingredients', 'instructions']) {
    if (!Array.isArray(value[key]) || !value[key].length || value[key].length > 150 || value[key].some(s => typeof s !== 'string' || !s.trim() || s.length > 5000)) throw Error('Invalid recipe text');
  }
  if (value.cookedYieldG !== null && (!Number.isFinite(value.cookedYieldG) || value.cookedYieldG <= 0 || value.cookedYieldG > 100000)) throw Error('Invalid cooked yield');
  if (!value.nutrition || MACROS.some(k => !Number.isFinite(value.nutrition[k]) || value.nutrition[k] < 0)) throw Error('Invalid declared nutrition');
  const normalized = {
    version: 1, sourceId: value.sourceId, title: value.title.trim(),
    category: String(value.category || '').slice(0, 300),
    reference: String(value.reference || '').slice(0, 2000),
    cookedYieldG: value.cookedYieldG,
    ingredients: [...value.ingredients], instructions: [...value.instructions],
    nutrition: Object.fromEntries(MACROS.map(k => [k, value.nutrition[k]])),
  };
  if (JSON.stringify(normalized).length > 120000) throw Error('Recipe text is too long');
  return normalized;
}
export function encodeRecipe(recipe, userNotes = '') {
  const notes = PREFIX + JSON.stringify(validateRecipe(recipe)) + END + String(userNotes || '');
  if (notes.length > 150000) throw Error('Recipe notes are too long');
  return notes;
}
export function readRecipe(notes) {
  if (typeof notes !== 'string' || !notes.startsWith(PREFIX) || notes.length > 150000) return null;
  const end = notes.indexOf(END, PREFIX.length);
  if (end < 0) return null;
  try { return { recipe: validateRecipe(JSON.parse(notes.slice(PREFIX.length, end))), userNotes: notes.slice(end + END.length) }; }
  catch { return null; }
}
export function recipeDisplayNotes(notes) {
  if (typeof notes !== 'string') return '';
  if (notes.startsWith('<!-- nutritrace-mealtime:')) return readRecipe(notes)?.userNotes ?? '';
  return notes;
}
export function recipePortion(recipe, servings) {
  if (!Number.isSafeInteger(servings) || servings < 1 || servings > 1000) throw Error('Invalid servings');
  const r = validateRecipe(recipe);
  return {
    nutrition: Object.fromEntries(MACROS.map(k => [k, r.nutrition[k] / servings])),
    portion: r.cookedYieldG === null ? 1 : r.cookedYieldG / servings,
    unit: r.cookedYieldG === null ? 'serving' : 'g', servings,
  };
}

// Stored nutrition describes one serving, even when its mass is unknown.
export function diaryRecipeAmount(food, mode, amount, measuredServingGrams) {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const gramsPerServing = Number(food.unit === 'g' ? food.portion : measuredServingGrams);
  const hasWeight = Number.isFinite(gramsPerServing) && gramsPerServing > 0;
  if (mode === 'g' && !hasWeight) return null;
  const servings = mode === 'g' ? amount / gramsPerServing : amount;
  const portion = mode === 'g' ? amount : hasWeight ? gramsPerServing * servings : servings;
  if (!Number.isFinite(portion) || !Number.isFinite(servings)) return null;
  return {
    ...food,
    portion,
    unit: hasWeight ? 'g' : 'serving',
    nutrition: Object.fromEntries(Object.entries(food.nutrition || {}).map(([key, value]) => [
      key, typeof value === 'number' ? value * servings : value,
    ])),
  };
}

// Portion descriptions belong to the cooked plate. Ranges use their midpoint.
// ml portions are approximate at 1 g/ml, explicitly labelled as estimates.
export function sourcePortionWeight(recipe) {
  const text = recipe.reference.split('16.11.2026.').slice(1).join('16.11.2026.').trim();
  if (!text) return null;
  const amounts = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:[-–]\s*(\d+(?:[.,]\d+)?))?\s*(g|ml)\b/gi)];
  if (!amounts.length) {
    // This source's soup portion omits the unit after 320.
    if (recipe.sourceId === 'cina_43' && /supă-cremă\s*~320/.test(text)) {
      return { grams: 320, approximate: true };
    }
    return null;
  }
  const number = value => Number(value.replace(',', '.'));
  const grams = amounts.reduce((total, match) => total + (number(match[1]) + number(match[2] || match[1])) / 2, 0);
  return { grams: Math.round(grams * 10) / 10, approximate: /[~≈–-]/.test(text) || amounts.length > 1 || amounts.some(m => m[3].toLowerCase() === 'ml') };
}

export function resolveRecipeWeight(food) {
  const imported = readRecipe(food?.notes);
  if (!imported) return food;
  const recipe = imported.recipe;
  if (recipe.cookedYieldG !== null) return food;
  const weight = sourcePortionWeight(recipe);
  if (!weight) return food;
  const servings = Number.isSafeInteger(food.servings) && food.servings > 0 ? food.servings : 1;
  const updated = { ...recipe, cookedYieldG: weight.grams };
  return { ...food, ...recipePortion(updated, servings), notes: encodeRecipe(updated, imported.userNotes), weight_approximate: weight.approximate };
}

// Translations are display data. Editing and nutrition always use the source.
export function localizedRecipe(food, language) {
  const recipe = readRecipe(food?.notes)?.recipe;
  if (!recipe) return null;
  const code = String(language || 'ro').split(/[-_]/)[0];
  const translated = food.recipe_translations?.[code];
  if (!translated) return recipe;
  return { ...recipe, title: translated.title, ingredients: translated.ingredients, instructions: translated.instructions };
}

export function translationSource(recipe) {
  return { title: recipe.title, ingredients: recipe.ingredients, instructions: recipe.instructions };
}

// Local edits can be ahead of sync; never overlay text from an older source.
export function matchingRecipeTranslations(local, remote) {
  const a = readRecipe(local?.notes)?.recipe;
  const b = readRecipe(remote?.notes)?.recipe;
  if (!a || !b || a.sourceId !== b.sourceId ||
      JSON.stringify(translationSource(a)) !== JSON.stringify(translationSource(b))) return undefined;
  return remote.recipe_translations;
}
