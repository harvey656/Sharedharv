import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1480, height: 900 } });
const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForSelector('.dock-tabs');
await page.evaluate(() => window.editor.loadDemo());
const groups = () => page.evaluate(() => [...new Set(window.editor.doc.layers.filter((l) => !l.global).map((l) => l.group))]);
ok((await groups()).includes('Architecture'), 'demo has the Architecture group');
// new group inside the selected group
await page.click('.group-row:has-text("Architecture") .tree-name');
await page.click('button[aria-label="New group"]');
ok((await groups()).some((g) => g.startsWith('Architecture/Group')), 'New group nests inside the selected group');
ok(await page.locator('.group-row').count() >= 3, 'nested group row is shown');
// group opacity changes the render
const px = () => page.evaluate(() => { const c = document.querySelector('.viewport canvas'); const x = c.getContext('2d'); return Array.from(x.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data).join(','); });
await page.evaluate(() => { const e = window.editor; e.view.showLighting = false; e.emit('view'); });
await page.waitForTimeout(200);
const before = await px();
await page.click('.group-row:has-text("Architecture") .tree-name');
await page.evaluate(() => window.editor.patchGroup('Architecture', { opacity: 20 }));
await page.waitForTimeout(300);
ok((await px()) !== before, 'group opacity changes the picture');
// hide a group hides its layers
await page.click('.group-row:has-text("Architecture") button[aria-label="Toggle group visibility"]');
ok(await page.evaluate(() => window.editor.doc.layers.filter((l) => l.group.startsWith('Architecture')).every((l) => !l.visible)), 'hiding a group hides every layer inside');
await page.evaluate(() => window.editor.undo());
// drag a layer into another group
const moved = await page.evaluate(() => { const e = window.editor; const l = e.doc.layers.find((x) => x.group === 'Environment'); e.moveItem({ layer: l.id }, { group: 'Architecture', pos: 'into' }); return e.doc.layers.find((x) => x.id === l.id).group; });
ok(moved === 'Architecture', 'moveItem puts a layer into a group');
// save and reload keeps the nesting and look
const back = await page.evaluate(async () => { const e = window.editor; e.patchGroup('Architecture', { opacity: 60 }); const j = JSON.parse(JSON.stringify(e.doc)); return { g: j.groups, n: j.layers.filter((l) => l.group.includes('/')).length }; });
ok(back.g?.Architecture?.opacity === 60 && back.n >= 1, 'groups and nesting are in the saved document');
ok(errs.length === 0, `no page errors ${errs.join('|')}`);
await b.close(); process.exit(bad ? 1 : 0);
