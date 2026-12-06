// Effects: placement modes, the grouped editor, per-setting overrides, asset defaults, density.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1480, height: 900 } });
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForSelector('.dock-tabs');
await page.evaluate(() => { window.editor.newDocument({ title: 't', cols: 20, rows: 14, gridSize: 70, baseFill: null }); });
const emitters = () => page.evaluate(() => window.editor.doc.layers.flatMap((l) => l.elements).filter((e) => e.type === 'emitter').map((e) => ({ id: e.id, asset: e.assetId, area: e.area ?? 'circle', size0: e.size0, ov: e.ov ?? [], layers: e.layers?.length ?? 0, pts: e.pts?.length ?? 0, aw: e.aw })));
const vp = await page.locator('.viewport canvas').first().boundingBox();
const at = (x, y) => [vp.x + x, vp.y + y];
const pickFx = (id) => page.evaluate((i) => { const a = window.editor.assets.get(i); window.editor.chooseAsset(a); }, id);

// ---- library has plenty of effects
const total = await page.evaluate(() => window.editor.assets.list('fx').length);
ok(total >= 20, `library has ${total} effects`);

// ---- point
await pickFx('fx_fire');
await page.mouse.click(...at(200, 200));
ok((await emitters()).length === 1, 'click places an effect');
// ---- area (rect)
await pickFx('fx_mist');
await page.evaluate(() => { window.editor.setOption('fxMode', 'area'); window.editor.setOption('fxShape', 'rect'); });
await page.mouse.move(...at(400, 200)); await page.mouse.down(); await page.mouse.move(...at(600, 320), { steps: 6 }); await page.mouse.up();
let list = await emitters();
ok(list.length === 2 && list[1].area === 'rect', 'drag places a rectangle area');
// ---- line
await pickFx('fx_lightning');
await page.evaluate(() => window.editor.setOption('fxMode', 'line'));
await page.mouse.move(...at(300, 500)); await page.mouse.down(); await page.mouse.move(...at(600, 560), { steps: 6 }); await page.mouse.up();
list = await emitters();
ok(list.length === 3 && list[2].area === 'line' && list[2].pts >= 2, 'drag draws a line effect');
// ---- fill room
const fill = await page.evaluate(() => {
  const e = window.editor; e.setOption('fxMode', 'point'); e.chooseAsset(e.assets.get('fx_fire'));
  const box = { id: 'b1', type: 'box', x: 700, y: 100, w: 300, h: 200, rotation: 0, assetId: e.assets.list('tiles')[0].id, opacity: 100, ...{} };
  return e.addElement(box) ? e.fillRoomsWithFx() : -1;
});
ok(fill === 1 && (await emitters()).length === 4, 'Fill room covers the selected floor');

// ---- editor sections + overrides
await page.evaluate(() => { const e = window.editor; e.setTool('select'); e.select([e.doc.layers.flatMap((l) => l.elements).find((x) => x.type === 'emitter').id]); });
await page.waitForSelector('.fx-editor');
ok(await page.locator('.fx-preview').count() === 1, 'live preview is shown');
ok(await page.locator('.fx-sect-h').count() >= 4, 'grouped sections');
const sizeRow = page.locator('.fx-sect', { hasText: 'Look' }).locator('.fx-row', { hasText: 'Size' }).first().locator('input[type=range]');
await sizeRow.evaluate((el) => { el.value = '77'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
list = await emitters();
ok(list[0].size0 === 77 && list[0].ov.includes('size0'), 'editing a setting marks it overridden');
ok(await page.locator('.ov-dot').count() >= 1, 'override dot appears');

// ---- defaults propagate to non-overridden effects, skipping overridden ones
await pickFx('fx_fire');
await page.evaluate(() => {
  const e = window.editor; const a = e.assets.get('fx_fire');
  const rec = { ...structuredClone(a.fx), count: 11, size0: 5 };
  e.setFxDefaults('fx_fire', rec);
});
const el0 = await page.evaluate(() => { const e = window.editor.doc.layers.flatMap((l) => l.elements).find((x) => x.type === 'emitter' && x.assetId === 'fx_fire'); return { count: e.count, size0: e.size0 }; });
ok(el0.count === 11 && el0.size0 === 77, 'asset defaults update count but keep the overridden size');
await page.click('.dock-tab:has-text("Assets")');
await page.click('.panel.assets [role=tab]:has-text("FX")');
await page.click('.active-asset button:has-text("Defaults")');
await page.waitForSelector('.modal .fx-editor');
ok(await page.locator('.modal button:has-text("Reset to factory")').count() === 1, 'edited built-in offers reset to factory');
await page.click('.modal button:has-text("Reset to factory")');
const back = await page.evaluate(() => window.editor.assets.get('fx_fire').fx.count);
ok(back !== 11, 'reset restores factory defaults');
await page.click('.modal button:has-text("Done")');

// ---- map density
await page.evaluate(() => window.editor.openSettings?.());
await page.screenshot({ path: path.join(root, 'tests/e2e/shots/fx.png') }).catch(() => {});
ok(problems.length === 0, `no console errors ${problems.join(' | ')}`);
await browser.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
