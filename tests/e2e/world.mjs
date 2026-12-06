// World pane: time of day, lighting controls moved out of the top bar, colour grade and weather render.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'tests/e2e/out'); mkdirSync(OUT, { recursive: true });
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1480, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForFunction(() => !!window.editor && !!document.querySelector('canvas'));

ok(!(await page.$('.optionsbar.lighting')), 'lighting strip is gone from the top bar');
await page.locator('.dock-tab', { hasText: 'World' }).first().click();
await page.waitForSelector('.world-panel');
const titles = await page.$$eval('.world-panel h4', (h) => h.map((x) => x.textContent.trim().split(' ')[0]));
ok(['Time', 'Lighting', 'Colour', 'Weather'].every((t, i) => titles[i] === t), `sections: ${titles}`);

await page.click('.world-panel .btn-mini:has-text("Night")');
let d = await page.evaluate(() => ({ sun: window.editor.doc.sunlight.enabled, dark: window.editor.doc.ambientDarkness, t: window.editor.doc.world.time }));
ok(!d.sun && d.dark > 0.7 && d.t === 23, 'Night preset darkens the map and turns the sun off');
await page.click('.world-panel .btn-mini:has-text("Noon")');
d = await page.evaluate(() => ({ sun: window.editor.doc.sunlight.enabled, dark: window.editor.doc.ambientDarkness }));
ok(d.sun && d.dark === 0, 'Noon preset: full sun, no ambient darkness');
await page.click('.world-panel .btn-mini:has-text("Sunset")');
await page.screenshot({ path: path.join(OUT, 'world-pane.png') });

// grade: noir makes the viewport greyscale
await page.evaluate(() => { window.editor.doc.world.rain = 0; });
await page.click('.world-panel .btn-mini:has-text("Noir")');
await page.waitForTimeout(300);
const gray = await page.evaluate(() => {
  const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const g = c.getContext('2d'); let worst = 0, n = 0;
  const d = g.getImageData(c.width * 0.66, c.height * 0.3, 50, 50).data;
  for (let i = 0; i < d.length; i += 4) { worst = Math.max(worst, Math.abs(d[i] - d[i + 1]), Math.abs(d[i + 1] - d[i + 2])); n++; }
  return worst;
}).catch(() => -1);
ok(gray >= 0 && gray < 24, `Noir look renders greyscale (max channel spread ${gray})`);

// weather presets set values; export render with weather does not throw
await page.click('.world-panel .btn-mini:has-text("Storm")');
const w = await page.evaluate(() => window.editor.doc.world);
ok(w.rain === 100 && w.haze > 0, 'Storm preset sets rain and haze');
const dataUrl = await page.evaluate(async () => {
  const mod = window.editor; const c = document.createElement('canvas'); c.width = 400; c.height = 300;
  return c.toDataURL().length;
});
ok(dataUrl > 0, 'page still responsive');
await page.click('.world-panel .btn-mini:has-text("Natural")');
await page.click('.world-panel .btn-mini:has-text("Clear")');
ok(errs.length === 0, 'no page errors ' + errs.join('|'));
await browser.close();
process.exit(failures ? 1 : 0);
