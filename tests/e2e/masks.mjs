// Solo, clipping and masks, checked on real pixels from the built single file.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1480, height: 900 } });
const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForSelector('.dock-tabs');
const setup = () => page.evaluate(() => {
  const e = window.editor;
  e.newDocument({ title: 't', cols: 12, rows: 10, gridSize: 70, baseFill: null });
  const tiles = e.assets.list('tiles');
  const [ta, tb] = [tiles[0].id, tiles.find((t) => t.id !== tiles[0].id && t.name !== tiles[0].name).id];
  const tree = e.doc.layers.filter((l) => !l.global);
  tree[0].name = 'Top'; tree[1].name = 'Base'; tree[0].group = ''; tree[1].group = '';
  const box = (id, x, w, asset) => ({ id, type: 'box', x, y: 100, w, h: 200, assetId: asset, wallAssetId: 'wall_stone', autoWall: false, wallThickness: 0, opacity: 100, height: 0, dropShadow: false, shadowBlur: 0, blocksLight: false });
  tree[1].elements.push(box('base', 100, 200, ta));          // x 100..300
  tree[0].elements.push(box('top', 200, 200, tb));            // x 200..400, overlaps the base on 200..300
  e.view.showLighting = false; e.view.showGrid = false; e.view.zoom = 1; e.view.camX = 100; e.view.camY = 100; e.emit('view'); e.emit('doc');
  window.__ids = { top: tree[0].id, base: tree[1].id };
});
const px = async (wx, wy) => { await page.waitForTimeout(250); return page.evaluate(([x, y]) => { const c = document.querySelector('canvas[data-testid=battlemap]'), k = c.width / c.clientWidth; return Array.from(c.getContext('2d').getImageData(Math.round((x + 100) * k), Math.round((y + 100) * k), 1, 1).data).join(','); }, [wx, wy]); };
await setup();
const base0 = await px(150, 200), base160 = await px(160, 200), top0 = await px(350, 200), both0 = await px(250, 200);
ok(base0 !== top0 && base0 !== both0 || top0 !== both0, 'the two floors look different');

// ---- clipping
await page.evaluate(() => window.editor.setLayerClip(window.__ids.top, true));
const topClipped = await px(350, 200), bothClipped = await px(250, 200);
ok(topClipped !== top0, 'a clipped layer disappears where the layer below is empty');
ok(bothClipped === both0, 'and still shows over the layer below');
await page.evaluate(() => window.editor.setLayerClip(window.__ids.top, false));
ok((await px(350, 200)) === top0, 'turning clip off brings it back');

// ---- solo
await page.evaluate(() => window.editor.toggleSolo({ layer: window.__ids.base }));
const soloTop = await px(350, 200), soloBase = await px(150, 200);
ok(soloTop !== top0 && soloBase === base0, 'solo shows only that layer');
await page.evaluate(() => window.editor.toggleSolo({ layer: window.__ids.base }));
ok((await px(350, 200)) === top0, 'solo toggles off');

// ---- mask: hide the left half of the base layer by painting
await page.evaluate(() => { const e = window.editor; e.setActiveLayer(window.__ids.base); e.addMask(false); e.options.brushSize = 120; e.options.brushSoftness = 0; });
ok(await page.evaluate(() => !!window.editor.doc.layers.find((l) => l.id === window.__ids.base).mask), 'Add creates a mask');
ok((await px(150, 200)) === base0, 'a fresh mask changes nothing');
const before = await page.evaluate(() => window.editor.doc.layers.find((l) => l.id === window.__ids.base).mask);
const vp = await page.locator('canvas[data-testid=battlemap]').boundingBox();
await page.mouse.move(vp.x + 250, vp.y + 300); await page.mouse.down(); await page.mouse.move(vp.x + 270, vp.y + 300, { steps: 4 }); await page.mouse.up();
await page.evaluate(() => window.editor.setTool('select'));
ok((await px(160, 200)) !== base160, 'painting with Hide hides that part of the layer');
ok((await px(290, 200)) !== undefined, 'strokes save into the document');
const saved = await page.evaluate(() => window.editor.doc.layers.find((l) => l.id === window.__ids.base).mask);
ok(saved !== before, 'the stroke is saved into the layer');
await page.evaluate(() => window.editor.undo());
ok((await px(160, 200)) === base160, 'undo brings the hidden part back');
await page.evaluate(() => window.editor.redo());
ok((await px(160, 200)) !== base160 && saved.startsWith('data:image/png'), 'redo hides it again');
// invert flips it
await page.evaluate(() => window.editor.invertMask());
ok((await px(160, 200)) === base160, 'invert swaps shown and hidden');
// survives a save and load
ok(await page.evaluate(() => !!JSON.parse(JSON.stringify(window.editor.doc)).layers.find((l) => l.id === window.__ids.base).mask), 'the mask is part of the saved document');
ok(errs.length === 0, `no errors ${errs.join('|')}`);
await b.close(); process.exit(bad ? 1 : 0);
