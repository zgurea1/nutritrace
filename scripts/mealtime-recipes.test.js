import assert from 'node:assert/strict';
import test from 'node:test';
import { diaryRecipeAmount, encodeRecipe, readRecipe, recipeDisplayNotes, recipePortion } from '../src/lib/mealtime/recipe.js';
const recipe = { version: 1, sourceId: 'breakfast_01', title: 'Test recipe', ingredients: ['Cheese 100 g', 'One egg'], instructions: ['Mix.', 'Bake.'], category: 'Breakfast', reference: 'Authorized test fixture', cookedYieldG: null, nutrition: { calories: 378, proteins: 30.2, fat: 24.3, carbohydrates: 9.1 } };
test('declared nutrition scales from the immutable whole recipe on every edit', () => {
  const notes = encodeRecipe(recipe, 'Personal notes');
  assert.deepEqual(readRecipe(notes).recipe, recipe);
  assert.equal(readRecipe(notes).userNotes, 'Personal notes');
  const a = recipePortion(readRecipe(notes).recipe, 2);
  assert.equal(a.nutrition.calories, 189);
  assert.deepEqual(recipePortion(readRecipe(notes).recipe, 2), a);
  assert.equal(a.portion, 1); assert.equal(a.unit, 'serving');
  assert.equal(recipePortion({ ...recipe, cookedYieldG: 280 }, 2).portion, 140);
  assert.equal(recipePortion({ ...recipe, cookedYieldG: 280 }, 2).unit, 'g');
  assert.throws(() => recipePortion(recipe, 0));
  assert.throws(() => recipePortion(recipe, 1.5));
  assert.equal(readRecipe('Ordinary recipe notes'), null);
  assert.equal(readRecipe(notes.replace('"version":1', '"version":2')), null);
  assert.ok(!Object.hasOwn(a.nutrition, 'fiber'));
  assert.throws(() => encodeRecipe(recipe, 'x'.repeat(150000)), /too long/);
  assert.throws(() => encodeRecipe({ ...recipe, ingredients: Array(30).fill('x'.repeat(5000)) }), /too long/);
});

test('diary scales MealTime recipes by grams only when a cooked serving weight is known', () => {
  const food = { id: 42, unit: 'g', portion: 300, nutrition: { calories: 360, proteins: 18, fiber: null } };
  const known = diaryRecipeAmount(food, 'g', 150);
  assert.equal(known.id, 42);
  assert.equal(known.portion, 150);
  assert.equal(known.unit, 'g');
  assert.deepEqual(known.nutrition, { calories: 180, proteins: 9, fiber: null });
  assert.equal(diaryRecipeAmount(food, 'serving', 0.5).portion, 150);

  const unknown = { ...food, unit: 'serving', portion: 1 };
  assert.equal(diaryRecipeAmount(unknown, 'g', 150), null);
  assert.equal(diaryRecipeAmount(unknown, 'g', 150, 0), null);
  assert.equal(diaryRecipeAmount(unknown, 'g', 150, 300).nutrition.calories, 180);
  assert.equal(diaryRecipeAmount(unknown, 'serving', 0.5).unit, 'serving');
  assert.equal(food.nutrition.calories, 360);
});

test('diary notes show personal text and omit MealTime metadata', () => {
  assert.equal(recipeDisplayNotes(encodeRecipe(recipe)), '');
  assert.equal(recipeDisplayNotes(encodeRecipe(recipe, 'Personal notes')), 'Personal notes');
  assert.equal(recipeDisplayNotes('Ordinary notes'), 'Ordinary notes');
  assert.equal(recipeDisplayNotes('<!-- nutritrace-mealtime:v1 broken'), '');
});

test('source portions sum midpoint weights and preserve declared nutrition', async () => {
  const { sourcePortionWeight, resolveRecipeWeight } = await import('../src/lib/mealtime/recipe.js');
  const plate = { ...recipe, reference: 'Confirmed 16.11.2026. 1 porție: ardei ~280-300 g iaurt ~30 g' };
  assert.equal(sourcePortionWeight(plate).grams, 320);
  const food = { notes: encodeRecipe(plate), servings: 1, unit: 'serving', portion: 1 };
  const resolved = resolveRecipeWeight(food);
  assert.equal(resolved.portion, 320);
  assert.equal(resolved.unit, 'g');
  assert.equal(resolved.nutrition.calories, recipe.nutrition.calories);
  assert.equal(resolved.weight_approximate, true);
  assert.equal(resolveRecipeWeight(resolved).portion, 320);
});
