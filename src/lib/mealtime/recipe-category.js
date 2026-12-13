import { readRecipe } from './recipe.js';
export const RECIPE_CATEGORIES = [
  { value: 'mic', label: 'Mic dejun' },
  { value: 'pranz', label: 'Prânz' },
  { value: 'cina', label: 'Cină' },
];
const marker = /\n<!-- nutritrace-recipe-category:v1 (mic|pranz|cina) -->$/;
export function decodeRecipeCategory(notes) {
  const text = typeof notes === 'string' ? notes : '';
  const match = text.match(marker);
  return { notes: match ? text.slice(0, match.index) : text, category: match?.[1] || '' };
}
export function encodeRecipeCategory(notes, category) {
  const clean = decodeRecipeCategory(notes).notes;
  return RECIPE_CATEGORIES.some(item => item.value === category)
    ? clean + `\n<!-- nutritrace-recipe-category:v1 ${category} -->` : clean;
}
export function recipeCategory(meal) {
  const category = meal?.recipe_category || decodeRecipeCategory(meal?.notes).category;
  return RECIPE_CATEGORIES.find(item => item.value === category)?.label || readRecipe(meal?.notes)?.recipe.category || '';
}
