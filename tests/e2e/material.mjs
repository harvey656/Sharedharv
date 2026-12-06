// Floor/wall materials: Inspector group, stacking order, glow, wall pass-through.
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
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForFunction(() => !!window.editor && !!document.querySelector('canvas'));

const r = await page.evaluate(async () => {
  const ed = window.editor;
  const grate = ed.assets.get('tile_grate');
  const out = { grateDefaults: grate?.material };
  const mk = (o) => ({ id: 'e' + Math.random().toString(36).slice(2), type: 'box', wallAssetId: 'wall_stone', autoWall: false, wallThickness: 14, opacity: 100, height: 0, dropShadow: false, shadowBlur: 16, blocksLight: false, ...o });
  const f = ed.addElement(mk({ x: 0, y: 0, w: 140, h: 140, assetId: 'tile_grate' }));
  out.opacityFromDefault = f.opacity;
  out.hasMat = !!f.mat;
  return out;
});
ok(r.grateDefaults?.level === 'above' && r.grateDefaults?.passLight === true, 'Iron Grate ships with level=above, pass-through');
ok(r.hasMat === false, 'placing from asset stores no per-element override');

// Select it and open the Material group
await page.evaluate(() => { const ed = window.editor; const el = ed.doc.layers.flatMap((l) => l.elements).find((e) => e.assetId === 'tile_grate'); ed.selectOnly?.(el.id); });
await page.waitForSelector('details.material', { timeout: 5000 }).catch(() => {});
ok(!!(await page.$('details.material')), 'Material group shown for floors');
await page.click('details.material > summary');
const sel = await page.$$eval('details.material select', (s) => s.length);
ok(sel >= 2, 'Material group has blend + level selects');
ok(errs.length === 0, 'no page errors ' + errs.join('|'));
await browser.close();
process.exit(failures ? 1 : 0);
