import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeRecipeCategory, encodeRecipeCategory, recipeCategory } from '../src/lib/mealtime/recipe-category.js';
test('recipe category survives notes serialization without modifying personal notes', () => {
  const notes = 'My preparation notes\nKeep refrigerated.\n';
  for (const category of ['mic', 'pranz', 'cina']) {
    assert.deepEqual(decodeRecipeCategory(encodeRecipeCategory(notes, category)), { notes, category });
  }
  const encoded = encodeRecipeCategory(notes, 'mic');
  assert.equal(encodeRecipeCategory(encoded, 'cina'), encodeRecipeCategory(notes, 'cina'));
  assert.equal(encodeRecipeCategory(encoded, ''), notes);
  assert.equal(encodeRecipeCategory(notes, 'invalid'), notes);
});
test('category filters recognize decoded and serialized user recipes', () => {
  assert.equal(recipeCategory({ recipe_category: 'mic', notes: 'My notes' }), 'Mic dejun');
  assert.equal(recipeCategory({ notes: encodeRecipeCategory('My notes', 'pranz') }), 'Prânz');
  assert.equal(recipeCategory({ notes: encodeRecipeCategory('', 'cina') }), 'Cină');
  assert.equal(recipeCategory({ notes: 'Other text' }), '');
});
