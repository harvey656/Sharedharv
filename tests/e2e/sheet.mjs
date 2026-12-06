// Sprite-sheet importer: irregular packed sheet, keyed background, grid with empty slots, merge/split, import.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'tests/e2e/out'); mkdirSync(OUT, { recursive: true });
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1480, height: 950 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForFunction(() => !!window.editor && !!document.querySelector('canvas'));

// make two sheets in the page and save as PNGs
const sheets = await page.evaluate(async () => {
  const mk = (w, h, bg, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } draw(g); return c.toDataURL('image/png'); };
  const irregular = mk(400, 300, '#ff00ff', (g) => { g.fillStyle = '#c33'; g.fillRect(10, 10, 60, 40); g.fillStyle = '#3c3'; g.fillRect(120, 20, 30, 90); g.fillStyle = '#33c'; g.fillRect(200, 150, 100, 100); g.fillRect(20, 200, 20, 20); });
  const gridded = mk(256, 128, null, (g) => { g.fillStyle = '#e90'; for (const [c, r] of [[0, 0], [1, 0], [3, 0], [0, 1], [2, 1]]) g.fillRect(c * 64 + 8, r * 64 + 8, 48, 48); });
  return { irregular, gridded };
});
for (const [k, v] of Object.entries(sheets)) writeFileSync(path.join(OUT, `${k}.png`), Buffer.from(v.split(',')[1], 'base64'));

async function openSheet(name) {
  await page.evaluate(() => window.editor && document.querySelector('.menu') );
  await page.keyboard.press('Control+i');
  await page.waitForSelector('.modal');
  await page.setInputFiles('input[type=file][accept="image/*"]:not([multiple])', path.join(OUT, name));
  await page.waitForSelector('.sheet-dlg');
  await page.waitForFunction(() => document.querySelectorAll('.sheet-row').length > 0, null, { timeout: 5000 });
}
const rows = () => page.$$eval('.sheet-row', (r) => r.map((x) => ({ off: x.classList.contains('off'), size: x.lastElementChild.textContent })));

await openSheet('irregular.png');
let r = await rows();
ok(r.length === 4 && r.every((x) => !x.off), `irregular sheet: 4 sprites auto-detected with magenta background keyed (${r.map((x) => x.size)})`);
ok(r[0].size === '60×40' && r[1].size === '30×90', 'sizes follow reading order');
// merge first two
await page.click('.sheet-row >> nth=0');
await page.click('.sheet-row >> nth=1', { modifiers: ['Control'] });
await page.click('button:has-text("Merge")');
r = await rows();
ok(r.length === 3, 'merge joins two sprites');
// split the merged sprite 2x1
await page.click('.sheet-row >> nth=0');
await page.click('button:has-text("Split")');
r = await rows();
ok(r.length === 6, 'split 2×2 replaces the merged sprite with 4 cells');
await page.click('.modal-foot button.primary, footer button.primary');
await page.waitForFunction(() => !document.querySelector('.sheet-dlg'), null, { timeout: 15000 });
const n1 = await page.evaluate(() => window.editor.assets.custom().length);
ok(n1 >= 1, `imported sprites become assets (${n1})`);
const folder = await page.evaluate(() => window.editor.assets.custom().map((a) => a.folder)[0]);
ok(/irregular/i.test(folder), `folder named after sheet (${folder})`);

await openSheet('gridded.png');
// switch to grid 4x2: empty cells should be off
await page.click('button:has-text("Grid")');
await page.waitForFunction(() => document.querySelectorAll('.sheet-row').length === 16 || true);
await page.waitForTimeout(400);
r = await rows();
ok(r.length === 16, `default grid 4×4 gives ${r.length} cells`);
await page.screenshot({ path: path.join(OUT, 'sheet-dialog.png') });
// set rows to 2
const rowsInput = page.locator('label.ctl:has-text("Rows") input').first();
await rowsInput.fill('2'); await rowsInput.press('Enter');
await page.waitForTimeout(400);
r = await rows();
ok(r.length === 8 && r.filter((x) => !x.off).length === 5, `4×2 grid: 8 cells, 5 filled, empty slots skipped (${r.filter((x) => !x.off).length})`);
ok(errs.length === 0, 'no page errors ' + errs.join('|'));
await browser.close();
process.exit(failures ? 1 : 0);
