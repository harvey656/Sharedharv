// Multi-import, category override, and the Recent tab (built single file over file://).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let failures = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { failures++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEklEQVR4nGP8z8Dwn4EIwDiqEAAZ/QL/2kXnJwAAAABJRU5ErkJggg==', 'base64');
const tmp = mkdtempSync(path.join(tmpdir(), 'dsp-imp-'));
for (const [d, files] of Object.entries({ Fire: ['ember.png', 'coals.png'], Torches: ['torch_a.png'], 'Pack One/Walls': ['brick.png'] })) {
  mkdirSync(path.join(tmp, d), { recursive: true });
  for (const f of files) writeFileSync(path.join(tmp, d, f), PNG);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1480, height: 900 } });
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForSelector('.dock-tabs');
const cats = () => page.evaluate(() => editor.assets.custom().map((a) => `${a.name}:${a.category}`).sort());

// Open the import dialog from the Floors tab, add two folders one after the other.
await page.locator('.tab', { hasText: 'Floors' }).click();
await page.locator('.panel.assets .btn-mini', { hasText: 'Import' }).click();
await page.waitForSelector('.dropzone');
const dirInput = page.locator('input[type=file][webkitdirectory]');
await dirInput.setInputFiles(path.join(tmp, 'Fire'));
await page.waitForSelector('.stage-row');
await dirInput.setInputFiles(path.join(tmp, 'Torches'));
await page.waitForFunction(() => document.querySelectorAll('.stage-row').length === 2);
ok(true, 'two folders can be staged before importing');
ok((await page.textContent('.primary')).includes('3 files') || (await page.textContent('.btn.primary')).includes('3 files'), 'Import button totals every staged file');

// Default category is Floors (explicit), so a folder named "Fire" must stay a floor.
await page.locator('.btn.primary', { hasText: 'Import 3' }).click();
await page.waitForFunction(() => editor.assets.custom().length === 3);
const got = await cats();
ok(got.every((c) => c.endsWith(':tiles')), `explicit Floors wins over folder names (${got.join(', ')})`);

// Per-group override + auto-detect preview.
await page.keyboard.press('Control+i');
await page.waitForSelector('.dropzone');
await dirInput.setInputFiles(path.join(tmp, 'Fire'));
await page.waitForSelector('.stage-row');
await page.selectOption('select[aria-label="Category for Fire"]', 'auto');
ok((await page.textContent('.stage-row')).includes('FX 2'), 'auto-detect preview shows where a group would go');
await page.selectOption('select[aria-label="Category for Fire"]', 'skip');
ok(await page.locator('.btn.primary').isDisabled(), 'skipping every group disables Import');
await page.selectOption('select[aria-label="Category for Fire"]', 'auto');
await page.locator('.btn.primary').click();
await page.waitForFunction(() => editor.assets.custom().filter((a) => a.category === 'fx').length === 2);
ok(true, 'auto-detect still turns a Fire folder into FX when asked');

// The library persists across reloads (and projects) without being part of any map file.
await page.waitForTimeout(2500); // autosave of the library is debounced
const before = await page.evaluate(() => editor.assets.custom().length);
await page.reload(); await page.waitForSelector('.dock-tabs');
await page.waitForFunction((n) => editor.assets.custom().length === n, before, { timeout: 10000 });
ok(before >= 5, `imported library survives a reload (${before} assets)`);

// Recent tab: newest few per type.
await page.locator('.tab', { hasText: 'Recent' }).click();
const heads = await page.$$eval('.recent-head', (e) => e.map((x) => x.textContent));
ok(heads.includes('FX'), `Recent tab groups by type (${heads.join(', ')})`);
const n = await page.$$eval('.asset-grid.recent .asset-card', (e) => e.length);
ok(n >= 1, 'Recent tab shows recently used assets');
await page.locator('.recent-head:has-text("FX") + .asset-grid .asset-btn').first().click();
ok(await page.evaluate(() => editor.tool === 'fx'), 'selecting from Recent activates that asset and its tool');

// Drop a folder anywhere (simulate with a DataTransfer carrying files): overlay appears, dialog opens.
await page.keyboard.press('Escape');
await page.evaluate(() => { if (document.querySelector('.modal')) document.querySelector('.modal-head button')?.click(); });
await page.evaluate(() => {
  const dt = new DataTransfer();
  dt.items.add(new File([new Uint8Array([1])], 'x.png', { type: 'image/png' }));
  window.dispatchEvent(Object.assign(new Event('dragenter', { bubbles: true }), { dataTransfer: dt }));
});
ok(await page.locator('.drop-overlay').isVisible(), 'dragging files over the window shows the drop overlay');
await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('dragleave', { bubbles: true }), { dataTransfer: new DataTransfer() })));
ok(problems.length === 0, `no errors ${problems.join(' | ')}`);
await browser.close();
console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
