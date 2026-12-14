// Invoked by the isolated import test. All account/recipe data belongs to its temp DB.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, symlink, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
export async function checkMealTimeBrowser({ token, recipeId, archive, db, realRecipeId }) {
  assert.ok(process.env.DB_PATH.includes('nutritrace-mealtime-'));
  const socket = createServer(); socket.listen(0, '127.0.0.1'); await once(socket, 'listening');
  const port = socket.address().port; await new Promise(r => socket.close(r));
  const linkedDist = !existsSync('server/dist');
  if (linkedDist) await symlink('../dist', 'server/dist', 'dir');
  const child = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), LOG_LEVEL: 'error' }, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = ''; child.stderr.on('data', b => stderr += b);
  let browser;
  const origin = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (await fetch(origin + '/api/auth/status').then(r => r.ok).catch(() => false)) { ready = true; break; }
      await delay(100);
    }
    assert.ok(ready, 'Temporary app server did not start: ' + stderr);
    if (process.env.MEALTIME_OFF_LIVE === '1') {
      const target = 'https://world.openfoodfacts.org/api/v3/product/6111035000058?fields=code,product_name,nutriments';
      const response = await fetch(origin + '/api/proxy?url=' + encodeURIComponent(target));
      assert.equal(response.status, 200);
      const product = await response.json();
      assert.equal(product.code, '6111035000058'); assert.ok(product.product?.product_name);
      console.log('PASS real NutriTrace proxy → Open Food Facts: barcode 6111035000058. No user food or diary written.');
    }
    const { chromium } = await import(process.env.MEALTIME_PLAYWRIGHT_MODULE || 'playwright');
    browser = await chromium.launch({ headless: true, ...(process.env.MEALTIME_CHROME_BIN ? { executablePath: process.env.MEALTIME_CHROME_BIN } : {}) });
    const publicContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    const recoveryPage = await publicContext.newPage();
    for (const width of [390, 1440]) {
      await recoveryPage.setViewportSize({ width, height: 844 });
      for (const route of ['/forgot-password', '/reset-password?token=invalid-test-token', '/accept-invite?token=invalid-test-token']) {
        await recoveryPage.goto(origin + '/#' + route);
        await recoveryPage.locator('h1').waitFor();
        assert.equal(await recoveryPage.locator('nav, .app-topbar, .sidebar').count(), 0, route + ' must be standalone at ' + width);
      }
    }
    let validationAttempt = 0;
    await recoveryPage.route('**/api/auth/validate-token?**', route => {
      validationAttempt++;
      return validationAttempt === 1 ? route.fulfill({ status: 503, contentType: 'text/html', body: '<h1>Unavailable</h1>' }) : route.fulfill({ json: { ok: true, username: '<img src=x onerror="window.__security_xss=1">' } });
    });
    await recoveryPage.goto(origin + '/#/reset-password?token=browser-test-token');
    await recoveryPage.getByRole('alert').waitFor();
    assert.equal(await recoveryPage.getByText('Invalid or expired reset link', { exact: true }).count(), 0);
    await recoveryPage.getByRole('button', { name: 'Retry', exact: true }).click();
    await recoveryPage.locator('input[type="password"]').first().waitFor();
    assert.equal(validationAttempt, 2);
    assert.equal(await recoveryPage.locator('img[src="x"]').count(),0,'reset username must be plain text');
    assert.equal(await recoveryPage.evaluate(() => window.__security_xss),undefined,'injected HTML never executes');
    await publicContext.close();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
    await context.addCookies([{ name: 'nt_token', value: token, url: origin, sameSite: 'Lax' }]);
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/#/foods');
    await page.evaluate(id => { location.hash = '/meal-editor/' + id; }, recipeId);
    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    assert.equal(await page.locator('input:visible, textarea:visible').count(), 0);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('textbox', { name: 'Ingredients — one per line' }).waitFor();
    const input = page.getByLabel('Total cooked weight (g), when measured');
    assert.equal(await input.inputValue(), '');
    await page.getByText('1 serving', { exact: true }).waitFor();
    const image = page.locator('img.photo-preview-img');
    await image.waitFor(); assert.ok(await image.evaluate(i => i.complete && i.naturalWidth > 0));
    const servings = page.locator('input[type="number"][min="1"]').first();
    await servings.fill('2');
    await page.getByRole('textbox', { name: 'Ingredients — one per line' }).fill('100 g cheese\nOne egg');
    await page.getByRole('textbox', { name: 'Pas 1', exact: true }).fill('Mix.\n\nBake.');
    await page.getByRole('textbox', { name: 'Notes', exact: true }).fill('Browser diary note');
    // Set csrf from the authenticated endpoint, just as normal login does.
    const me = await context.request.get(origin + '/api/auth/me');
    const account = await me.json();
    await page.evaluate(account => { if (account.csrf) localStorage.setItem('nt:csrf', account.csrf); }, account);
    const response = page.waitForResponse(r => r.url().endsWith('/api/meals/' + recipeId) && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal((await response).status(), 200);
    await page.waitForURL('**/#/foods');
    let row = db.prepare('SELECT * FROM meals WHERE id=?').get(recipeId);
    assert.equal(JSON.parse(row.nutrition).calories, 189); assert.equal(row.unit, 'serving');
    await page.evaluate(id => { location.hash = '/meal-editor/' + id; }, recipeId);
    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    assert.equal(await page.locator('input:visible, textarea:visible').count(), 0);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('textbox', { name: 'Ingredients — one per line' }).waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Ingredients — one per line' }).inputValue(), '100 g cheese\nOne egg');
    const again = page.waitForResponse(r => r.url().endsWith('/api/meals/' + recipeId) && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal((await again).status(), 200);
    await page.waitForURL('**/#/foods');
    row = db.prepare('SELECT * FROM meals WHERE id=?').get(recipeId);
    assert.equal(JSON.parse(row.nutrition).calories, 189);
    const { pinLibraryOwner } = await import('../server/lib/mealtime/library.js');
    pinLibraryOwner(db.prepare("SELECT user_id FROM meals WHERE id=?").get(recipeId).user_id);
    await page.evaluate(() => { location.hash = '/settings/importExport'; });
    await page.getByRole('heading', { name: 'MealTime recipe access' }).waitFor();
    assert.equal(await page.locator('input[type=file][accept=".zip,application/zip"]').count(), 0);
    await page.getByRole('button', { name: 'Save access', exact: true }).waitFor();
    await mkdir('.local/qa', { recursive: true });
    await page.getByRole('heading', { name: 'MealTime recipe access' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: '.local/qa/mealtime-access-390.png', fullPage: true });
    await page.evaluate(id => { location.hash = '/meal-editor/' + id; }, realRecipeId);
    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    await mkdir('.local/qa', { recursive: true });
    await page.screenshot({ path: '.local/qa/mealtime-reading-390.png', fullPage: true });
    assert.ok(await page.locator('.recipe-reading-ingredients li').count() > 0);
    assert.ok(await page.locator('.recipe-reading-steps li').count() > 0);

    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    assert.equal(await page.locator('input:visible, textarea:visible').count(), 0);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('textbox', { name: 'Ingredients — one per line' }).waitFor();
    await delay(400);
    await page.locator('img.photo-preview-img').evaluate(i => i.decode());
    await page.screenshot({ path: '.local/qa/mealtime-recipe-390.png', fullPage: true });
    await page.getByRole('textbox', { name: 'Ingredients — one per line' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: '.local/qa/mealtime-ingredients-390.png', fullPage: true });
    await page.evaluate(() => { location.hash = '/foods?pick=1&meal=0&date=2026-11-25'; });
    await page.getByText('Recipes', { exact: true }).first().click();
    await page.getByRole('button', { name: 'Lunch', exact: true }).click();
    assert.equal(await page.getByText(row.name, { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Lunch', exact: true }).click();
    await page.getByText(row.name, { exact: true }).first().click();
    await page.getByText('Browser diary note', { exact: true }).waitFor();
    assert.equal(await page.getByText('nutritrace-mealtime:v1', { exact: false }).count(), 0);
    await page.getByRole('button', { name: 'Grams', exact: true }).click();
    await page.getByRole('textbox', { name: 'Grams' }).fill('150');
    const logButton = page.getByRole('button', { name: 'Add to Diary', exact: true });
    assert.equal(await logButton.isDisabled(), true);
    await page.getByRole('textbox', { name: 'Weight of one cooked serving (g)' }).fill('300');
    await logButton.click();
    const deadline = Date.now() + 5000;
    let diaryItem;
    while (Date.now() < deadline && !diaryItem) {
      const entry = db.prepare('SELECT items FROM diary WHERE date=?').get('2026-11-25');
      if (entry) diaryItem = JSON.parse(entry.items).find(item => item.name === row.name);
      if (!diaryItem) await delay(50);
    }
    assert.equal(diaryItem?.portion, 150);
    assert.equal(diaryItem?.unit, 'g');
    assert.equal(diaryItem?.nutrition.calories, 94.5);
    assert.equal(diaryItem?.notes, 'Browser diary note');
    const knownRecipe = db.prepare("SELECT * FROM meals WHERE user_id=? AND source_app='mealtime' AND unit='g' LIMIT 1").get(row.user_id);
    assert.ok(knownRecipe?.portion > 0);
    await page.evaluate(() => { location.hash = '/foods?pick=1&meal=0&date=2026-11-26'; });
    await page.getByText('Recipes', { exact: true }).first().click();
    for (const name of [knownRecipe.name, row.name]) {
      await page.locator('li.food-item').filter({ has: page.getByText(name, { exact: true }) })
        .getByRole('button', { name: 'Select', exact: true }).click();
    }
    await page.locator('.pick-confirm-btn').click();
    const knownRow = page.locator('.multi-portion-item').filter({ hasText: knownRecipe.name });
    const unknownRow = page.locator('.multi-portion-item').filter({ hasText: row.name });
    await knownRow.getByRole('button', { name: 'servings', exact: true }).click();
    await knownRow.getByRole('textbox', { name: 'Number of Servings', exact: false }).fill('0.5');
    await unknownRow.getByRole('button', { name: 'Grams', exact: true }).click();
    await unknownRow.getByRole('textbox', { name: 'Grams' }).fill('150');
    const addBatch = page.getByRole('button', { name: 'Add 2 Items to Diary', exact: true });
    assert.equal(await addBatch.isDisabled(), true);
    await unknownRow.getByRole('textbox', { name: 'Weight of one cooked serving (g)' }).fill('300');
    await addBatch.click();
    const batchDeadline = Date.now() + 5000;
    let logged = [];
    while (Date.now() < batchDeadline && logged.length < 2) {
      const entry = db.prepare('SELECT items FROM diary WHERE date=?').get('2026-11-26');
      if (entry) logged = JSON.parse(entry.items);
      if (logged.length < 2) await delay(50);
    }
    assert.equal(logged.length, 2);
    const knownItem = logged.find(item => item.name === knownRecipe.name);
    const unknownItem = logged.find(item => item.name === row.name);
    assert.equal(knownItem?.portion, knownRecipe.portion / 2);
    assert.equal(knownItem?.nutrition.calories, JSON.parse(knownRecipe.nutrition).calories / 2);
    assert.equal(unknownItem?.portion, 150);
    assert.equal(unknownItem?.unit, 'g');
    assert.equal(unknownItem?.nutrition.calories, 94.5);
    const peppers = db.prepare("SELECT name FROM meals WHERE user_id=? AND source_external_id='pranz_28'").get(row.user_id);
    await page.evaluate(() => { location.hash = '/foods?pick=1&meal=0&date=2026-11-27'; });
    await page.getByText('Recipes', { exact: true }).first().click();
    const pepperRow = page.locator('li.food-item').filter({ has: page.getByText(peppers.name, { exact: true }) });
    await pepperRow.getByRole('button', { name: 'Select', exact: true }).click();
    await page.locator('.pick-confirm-btn').click();
    const quantity = page.getByRole('textbox', { name: 'Grams', exact: true });
    await quantity.waitFor();
    assert.equal(await quantity.inputValue(), '320');
    await quantity.focus();
    await page.evaluate(() => {
      Object.defineProperty(window.visualViewport, 'height', { value: 400, configurable: true });
      window.visualViewport.dispatchEvent(new Event('resize'));
    });
    await page.waitForFunction(() => {
      const field = document.activeElement.getBoundingClientRect();
      const panel = document.activeElement.closest('.sheet-panel').getBoundingClientRect();
      return panel.bottom <= 400 && field.top >= panel.top && field.bottom <= 400;
    });
    await page.evaluate(() => {
      delete window.visualViewport.height;
      window.visualViewport.dispatchEvent(new Event('resize'));
    });

    assert.equal(await page.getByRole('textbox', { name: 'Weight of one cooked serving (g)' }).count(), 0);
    await quantity.fill('160');
    await page.getByRole('button', { name: 'Add to Diary', exact: true }).click();
    const selectedDeadline = Date.now() + 5000;
    let selectedItem;
    while (Date.now() < selectedDeadline && !selectedItem) {
      const entry = db.prepare('SELECT items FROM diary WHERE date=?').get('2026-11-27');
      if (entry) selectedItem = JSON.parse(entry.items).find(item => item.name === peppers.name);
      if (!selectedItem) await delay(50);
    }
    assert.equal(selectedItem?.portion, 160);
    assert.equal(selectedItem?.nutrition.calories, 202.5);
    await page.evaluate(() => { location.hash = '/settings/regional'; });
    await page.locator('select').filter({ has: page.locator('option[value="ro"]') }).selectOption('ro');
    await page.getByText('Limbă și formate', { exact: true }).waitFor();
    await page.reload();
    await page.getByText('Limbă și formate', { exact: true }).waitFor();
    assert.equal(await page.locator('select').filter({ has: page.locator('option[value="ro"]') }).inputValue(), 'ro');
    await page.evaluate(() => { location.hash = '/foods'; });
    await page.evaluate(() => { location.hash = '/foods/edit'; });
    const units = page.locator('.unit-picker select');
    await units.waitFor();
    assert.equal(await page.locator('.unit-picker input').count(), 0);
    assert.equal(await units.locator('option[value="l"]').textContent().then(s => s.trim()), 'litru (l)');
    await units.selectOption('l');
    assert.equal(await units.inputValue(), 'l');
    await units.selectOption('g');
    assert.equal(await units.inputValue(), 'g');
    await page.evaluate(() => { location.hash = '/foods'; });
    assert.deepEqual(await page.locator('.foods-tabs [role="tab"]').allTextContents().then(labels => labels.map(label => label.trim())), ['Alimente', 'Rețete', 'Mesele mele']);
    await page.getByRole('tab', { name: 'Mesele mele', exact: true }).click();
    assert.equal(await page.getByRole('tab', { name: 'Mesele mele', exact: true }).getAttribute('aria-selected'), 'true');
    await page.getByText('Rețete', { exact: true }).first().click();
    const filterBounds = await page.locator('.recipe-meal-filters').boundingBox();
    const searchBounds = await page.locator('.foods-search').boundingBox();
    assert.ok(filterBounds.y >= searchBounds.y + searchBounds.height - 1);
    const chipBounds = await page.locator('.recipe-meal-filters button').evaluateAll(buttons => buttons.map(button => { const r = button.getBoundingClientRect(); return { left: r.left, right: r.right }; }));
    assert.ok(Math.abs((chipBounds[0].left + chipBounds.at(-1).right) / 2 - (filterBounds.x + filterBounds.width / 2)) < 2);

    await page.getByText(peppers.name, { exact: true }).first().click();
    await page.getByRole('button', { name: 'Editează', exact: true }).waitFor();
    await page.getByText('Mod de preparare', { exact: true }).waitFor();
    await page.getByText(/Calorii\s*\(pe porție\)/).waitFor();
    const { default: AdmZip } = await import('../server/node_modules/adm-zip/adm-zip.js');
    const { writeFile, readFile } = await import('node:fs/promises');
    const archiveRecipes = JSON.parse(new AdmZip(archive).readAsText('manifest.json')).recipes;
    const translations = process.env.MEALTIME_TRANSLATIONS_TEST ? JSON.parse(await readFile(process.env.MEALTIME_TRANSLATIONS_TEST, 'utf8')) : { format: 'nutritrace-mealtime-translations-v1', recipes: archiveRecipes.map(recipe => ({
      sourceId: recipe.sourceId,
      source: { title: recipe.title, ingredients: recipe.ingredients, instructions: recipe.instructions },
      en: { title: 'English ' + recipe.sourceId, ingredients: recipe.ingredients.map(text => 'English ' + text), instructions: recipe.instructions.map(text => 'English ' + text) },
      ru: { title: 'Русский ' + recipe.sourceId, ingredients: recipe.ingredients.map(text => 'Русский ' + text), instructions: recipe.instructions.map(text => 'Русский ' + text) },
    })) };
    const peppersText = translations.recipes.find(recipe => recipe.sourceId === 'pranz_28');
    await writeFile(process.env.UPLOADS_PATH + '/mealtime-private/translations.json', JSON.stringify(translations));
    const { readRecipe } = await import('../src/lib/mealtime/recipe.js');
    const translatedRows = await (await context.request.get(origin + '/api/meals?recipes=1')).json();
    for (const expected of translations.recipes) {
      const actual = translatedRows.find(food => readRecipe(food.notes)?.recipe.sourceId === expected.sourceId);
      assert.ok(actual, expected.sourceId);
      assert.deepEqual(actual.recipe_translations, { en: expected.en, ru: expected.ru }, expected.sourceId);
    }

    await page.evaluate(() => { location.hash = '/settings/regional'; });
    await page.locator('select').filter({ has: page.locator('option[value="en"]') }).selectOption('en');
    await page.evaluate(() => { location.hash = '/foods'; });
    await page.getByText('Recipes', { exact: true }).first().click();
    await page.getByText(peppersText.en.title, { exact: true }).click();
    await page.getByRole('heading', { name: peppersText.en.title, exact: true }).waitFor();
    assert.equal(await page.locator('.recipe-reading-ingredients').innerText(), translations.recipes.find(recipe => recipe.sourceId === 'pranz_28').en.ingredients.join('\n'));
    await page.evaluate(() => { location.hash = '/settings/regional'; });
    await page.locator('select').filter({ has: page.locator('option[value="ru"]') }).selectOption('ru');
    await page.evaluate(() => { location.hash = '/foods'; });
    await page.getByText('Рецепты', { exact: true }).first().click();
    await page.getByText(peppersText.ru.title, { exact: true }).click();
    await page.getByRole('heading', { name: peppersText.ru.title, exact: true }).waitFor();
    assert.equal(await page.locator('.recipe-reading-steps').innerText(), peppersText.ru.instructions.join('\n'));
    await page.locator('.recipe-reading-photo').evaluate(image => image.decode());
    await delay(400); // Finish the existing route transition before visual capture.
    await page.screenshot({ path: '.local/qa/mealtime-russian-390.png', fullPage: true });
    // Automatic food search: local matches remain usable while the external
    // provider is pending, and provider rows are appended without source chips.
    const foodOwner = db.prepare('SELECT user_id FROM meals WHERE id=?').get(realRecipeId).user_id;
    db.prepare('INSERT INTO foods (user_id,name,nutrition) VALUES (?,?,?)').run(foodOwner, 'Autosearch local', '{"calories":100}');
    let releaseExternal;
    const externalGate = new Promise(resolve => { releaseExternal = resolve; });
    let requestedExternal;
    const externalRequest = new Promise(resolve => { requestedExternal = resolve; });
    await page.route('**/api/proxy?**', async route => {
      requestedExternal();
      await externalGate;
      await route.fulfill({ json: { count: 1, products: [{ code: '1234567890123', product_name: 'Autosearch external', nutriments: { 'energy-kcal_100g': 200 } }] } });
    });
    await page.evaluate(() => { location.hash = '/foods?pick=1&meal=0&date=2026-11-25'; });
    await page.locator('.foods-tabs button').first().click();
    const foodSearch = page.locator('input[type="search"]').first();
    await foodSearch.fill('Autosearch');
    await page.getByText('Autosearch local', { exact: true }).waitFor();
    await Promise.race([externalRequest, delay(5000).then(() => { throw Error('Automatic external search was not requested'); })]);
    assert.equal(await page.getByText('Autosearch external', { exact: true }).count(), 0);
    assert.equal(await page.locator('button.source-chip, button.source-chip-caret').count(), 0);
    releaseExternal();
    await page.getByText('Autosearch external', { exact: true }).waitFor();
    const names = await page.locator('.food-list .food-name').allTextContents();
    assert.ok(names.findIndex(name => name.includes('Autosearch local')) < names.findIndex(name => name.includes('Autosearch external')));
    await delay(200);
    await page.screenshot({ path: '.local/qa/automatic-food-search-390.png', fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal(await page.locator('button.source-chip, button.source-chip-caret').count(), 0);
    assert.equal(await page.locator('.foods-filter-rail').count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await foodSearch.fill('');
    await page.getByText('Autosearch local', { exact: true }).waitFor();
    assert.equal(await page.getByText('Autosearch external', { exact: true }).count(), 0);
    // A personal recipe uses the same category filter as the private notebook.
    const personalId = Number(db.prepare('INSERT INTO meals (user_id,name,is_recipe,items,nutrition,portion,unit,servings,notes) VALUES (?,?,1,?,?,100,?,1,?)')
      .run(foodOwner, 'Category browser recipe', JSON.stringify([{ name: 'Ingredient', portion: 100, unit: 'g', nutrition: { calories: 100 } }]), '{"calories":100}', 'g', 'Personal recipe notes').lastInsertRowid);
    await page.evaluate(() => { location.hash = '/foods'; });
    await page.reload();
    await page.locator('.foods-tabs [role="tab"]').nth(1).click();
    await page.getByText('Category browser recipe', { exact: true }).first().click();
    const categorySelect = page.locator('#recipe-meal-category');
    await categorySelect.selectOption('pranz');
    const savedCategory = page.waitForResponse(response => response.url().endsWith('/api/meals/' + personalId) && response.request().method() === 'PUT');
    await page.locator('.editor-header .btn-primary').click();
    assert.equal((await savedCategory).status(), 200);
    await page.waitForURL('**/#/foods');
    assert.match(db.prepare('SELECT notes FROM meals WHERE id=?').get(personalId).notes, /nutritrace-recipe-category:v1 pranz/);
    await page.locator('.recipe-meal-filters button').nth(1).click();
    await page.getByText('Category browser recipe', { exact: true }).first().waitFor();
    await page.locator('.recipe-meal-filters button').nth(0).click();
    assert.equal(await page.getByText('Category browser recipe', { exact: true }).count(), 0);
    await page.locator('.recipe-meal-filters button').nth(1).click();
    await page.getByText('Category browser recipe', { exact: true }).first().click();
    assert.equal(await page.locator('#recipe-meal-category').inputValue(), 'pranz');
    assert.ok((await page.locator('textarea').evaluateAll(elements => elements.map(element => element.value))).includes('Personal recipe notes'));
    await page.evaluate(() => { location.hash = '/foods'; });
    await page.locator('.foods-tabs [role="tab"]').first().click();
    // Permission denied is deliberate: verify the scanner UI without real hardware.
    await page.evaluate(() => {
      localStorage.setItem('wl_scanEngine', 'quagga2');
      localStorage.setItem('wl_scanCamId', 'old-front-camera');
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        configurable: true, value: async constraints => {
          window.__scanConstraints = constraints;
          throw new DOMException('Test permission denied', 'NotAllowedError');
        },
      });
    });
    await page.locator('.btn-scan-inline').click();
    await page.locator('.scanner-viewport').waitFor();
    await page.waitForFunction(() => !!window.__scanConstraints);
    assert.deepEqual(await page.evaluate(() => window.__scanConstraints), { video: { facingMode: { ideal: 'environment' } } });
    assert.equal(await page.locator('.scanner-modal select, .scanner-controls').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS Chromium 390px: private photo, full ingredients/preparation, no invented grams, repeat saves preserve declared nutrition, owner access, and independent gram/serving selection in a mixed recipe batch.');
  } finally {
    await browser?.close();
    if (child.exitCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; }
    if (linkedDist) await unlink('server/dist');
  }
}
