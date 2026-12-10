// Generate / Import Map: built-in generators and importing other tools' files.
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
await page.waitForFunction(() => !!window.editor && window.__viewport);
const counts = () => page.evaluate(() => { const by = {}; for (const l of window.editor.doc.layers) for (const e of l.elements) by[e.type] = (by[e.type] ?? 0) + 1; return by; });
const open = async () => { await page.click('.menubar >> text=File'); await page.click('text=Generate / Import Map…'); await page.waitForSelector('.mapgen'); };

await open();
await page.screenshot({ path: path.join(OUT, 'mapgen.png') });
await page.click('.modal-foot button.primary');
await page.waitForFunction(() => !document.querySelector('.mapgen'));
let c = await counts();
ok(c.box > 3 && c.wall > 10 && c.portal > 2 && c.stairs === 2 && c.label > 3, `generated dungeon has floors, walls, doors, stairs and numbers (${JSON.stringify(c)})`);
ok(await page.evaluate(() => window.editor.history.canUndo), 'creation is one undoable step');

// donjon file → add to the open map
const donjon = { cells: [[0, 0, 0, 0, 0, 0], [0, 2 | (1 << 6), 0x20000, 4, 4, 0], [0, 0, 0, 0, 0, 0]], rooms: [null, { id: 1, row: 1, col: 1, width: 1, height: 1 }] };
writeFileSync(path.join(OUT, 'donjon.json'), JSON.stringify(donjon));
const before = await page.evaluate(() => window.editor.doc.layers.length);
await open();
await page.click('button:has-text("Import file")');
await page.setInputFiles('.mapgen input[type=file]', path.join(OUT, 'donjon.json'));
await page.waitForSelector('.modal-foot:has-text("Donjon")');
await page.selectOption('label.ctl:has-text("Put it in") select', 'add');
await page.click('.modal-foot button.primary');
await page.waitForFunction(() => !document.querySelector('.mapgen'));
ok((await page.evaluate(() => window.editor.doc.layers.length)) === before + 2, 'adding puts two new tree layers into the open map (props and lights go to the global layers)');

// picture → traced floors
const png = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 480; c.height = 336; const g = c.getContext('2d');
  g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, 480, 336);
  g.fillStyle = '#9c9a94'; g.fillRect(72, 72, 144, 96); g.fillRect(288, 144, 120, 120);
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; for (let x = 0; x <= 480; x += 24) { g.beginPath(); g.moveTo(x + .5, 0); g.lineTo(x + .5, 336); g.stroke(); } for (let y = 0; y <= 336; y += 24) { g.beginPath(); g.moveTo(0, y + .5); g.lineTo(480, y + .5); g.stroke(); }
  return c.toDataURL('image/png').split(',')[1];
});
writeFileSync(path.join(OUT, 'traced.png'), Buffer.from(png, 'base64'));
await open();
await page.click('button:has-text("Import file")');
await page.setInputFiles('.mapgen input[type=file]', path.join(OUT, 'traced.png'));
await page.waitForSelector('.modal-foot:has-text("Image")');
await page.screenshot({ path: path.join(OUT, 'mapgen-trace.png') });
await page.click('.modal-foot button.primary');
await page.waitForFunction(() => !document.querySelector('.mapgen'));
c = await counts();
ok(c.box === 2 && c.wall >= 8, `picture traced into 2 floors with walls (${JSON.stringify(c)})`);
ok(errs.length === 0, 'no page errors ' + errs.join('|'));
await browser.close();
process.exit(failures ? 1 : 0);
