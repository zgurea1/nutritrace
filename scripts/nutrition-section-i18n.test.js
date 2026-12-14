import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const locales = Object.fromEntries(fs.readdirSync(new URL('../src/i18n/', import.meta.url)).filter(name => name.endsWith('.json')).map(name => [name, JSON.parse(fs.readFileSync(new URL('../src/i18n/' + name, import.meta.url)))]));
test('nutrition navigation and page headings agree while the food tab stays distinct in every catalogue', () => {
  for (const [name, locale] of Object.entries(locales)) {
    assert.ok(locale.nav.foods, name);
    assert.equal(locale.routes.foods.title, locale.nav.foods, name);
    assert.equal(locale.settings.foods.section, locale.nav.foods, name);
    assert.ok(locale.recipe_tabs.foods, name);
    assert.notEqual(locale.recipe_tabs.foods, locale.nav.foods, name);
  }
  assert.equal(locales['ro.json'].nav.foods, 'Alimentație');
  assert.equal(locales['ro.json'].recipe_tabs.foods, 'Alimente');
  assert.equal(locales['en.json'].recipe_tabs.foods, 'Foods');
});
