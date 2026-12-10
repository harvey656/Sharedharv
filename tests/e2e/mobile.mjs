// Phone and tablet layouts with real touch input (CDP touch events), from the built single file.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = process.env.OUT || path.join(root, 'tests/e2e/out');
mkdirSync(OUT, { recursive: true });
let failures = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { failures++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };
const url = pathToFileURL(path.join(root, 'dist/index.html')).href;
const browser = await chromium.launch();
const problems = [];

async function open(viewport, label) {
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${label}: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${label}: ${m.text()}`); });
  await page.goto(url);
  await page.waitForSelector('.viewport canvas');
  const cdp = await ctx.newCDPSession(page);
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i, force: 0.5 })) });
  const drag = async (a, b, steps = 8) => {
    await touch('touchStart', [a]);
    for (let i = 1; i <= steps; i++) await touch('touchMove', [{ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps }]);
    await touch('touchEnd', []);
    // Chromium's synthetic touch stream swallows the first click after a drag; a throwaway tap on the title clears it.
    await touch('touchStart', [{ x: 150, y: 24 }]); await touch('touchEnd', []);
    await page.waitForTimeout(150);
  };
  const tap = async (sel) => {
    const loc = page.locator(sel).first();
    await loc.waitFor({ state: 'visible' });
    const b = await loc.boundingBox();
    await touch('touchStart', [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }]);
    await touch('touchEnd', []);
    await page.waitForTimeout(60);
  };
  return { ctx, page, cdp, touch, drag, tap };
}

// ------------------------------------------------------------ phone, portrait
console.log('\nphone portrait 390x844');
{
  const { ctx, page, touch, drag, tap } = await open({ width: 390, height: 844 }, 'phone');
  ok(await page.locator('.m-app').count() === 1, 'phone shell is shown');
  ok(await page.locator('.menubar').count() === 0, 'desktop menu bar is not');
  const vp = await page.locator('.viewport').boundingBox();
  ok(vp.width > 380 && vp.height > 450, `map fills the screen (${Math.round(vp.width)}×${Math.round(vp.height)})`);
  const tb = await page.locator('.m-tools').boundingBox();
  ok(tb.y + tb.height > 800, 'tool bar sits at the bottom');
  const btn = await page.locator('.m-tool').first().boundingBox();
  ok(btn.height >= 44 && btn.width >= 44, `tool buttons are touch-sized (${btn.width}×${btn.height})`);

  // draw a room with one finger
  await page.evaluate(() => { window.editor.newDocument({ title: 'T', cols: 20, rows: 14, gridSize: 70, baseFill: null }); });
  await tap('.m-tool[data-tool="box"]');
  const before = await page.evaluate(() => window.editor.doc.layers.flatMap((l) => l.elements).length);
  await drag({ x: 100, y: 250 }, { x: 260, y: 380 });
  const after = await page.evaluate(() => window.editor.doc.layers.flatMap((l) => l.elements).length);
  ok(after === before + 1, 'one-finger drag draws with the active tool');
  await page.screenshot({ path: path.join(OUT, 'phone-draw.png') });

  // undo/redo from the top bar
  await tap('button[aria-label="Undo"]');
  { const n = await page.evaluate(() => window.editor.doc.layers.flatMap((l) => l.elements).length); ok(n === before, `top-bar undo (${n} vs ${before})`); }
  await tap('button[aria-label="Redo"]');
  ok(await page.evaluate(() => window.editor.doc.layers.flatMap((l) => l.elements).length) === after, 'top-bar redo');

  // two-finger pan + pinch
  const z0 = await page.evaluate(() => window.editor.view.zoom), cam0 = await page.evaluate(() => window.editor.view.camX);
  await touch('touchStart', [{ x: 150, y: 400 }, { x: 250, y: 400 }]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: 150 - i * 8, y: 400 }, { x: 250 + i * 8, y: 400 }]);
  await touch('touchEnd', []);
  const z1 = await page.evaluate(() => window.editor.view.zoom);
  ok(z1 > z0 * 1.4, `pinch zooms (${z0.toFixed(2)} → ${z1.toFixed(2)})`);
  ok(await page.evaluate(() => window.editor.doc.layers.flatMap((l) => l.elements).length) === after, 'two-finger gesture does not draw');

  // three-finger tap = undo
  await touch('touchStart', [{ x: 120, y: 300 }, { x: 190, y: 300 }, { x: 260, y: 300 }]);
  await touch('touchEnd', []);
  await page.waitForTimeout(100);
  ok(await page.evaluate(() => window.editor.doc.layers.flatMap((l) => l.elements).length) === before, 'three-finger tap undoes');

  // select + action bar
  await tap('button[aria-label="Redo"]');
  await page.evaluate(() => window.editor.fitToScreen());
  await tap('.m-tool[data-tool="select"]');
  const el = await page.evaluate(() => { const e = window.editor, b = e.doc.layers.flatMap((l) => l.elements)[0]; const c = e.worldToScreen(b.x + b.w / 2, b.y + b.h / 2); const r = document.querySelector('.viewport').getBoundingClientRect(); return { x: c.x + r.left, y: c.y + r.top }; });
  await touch('touchStart', [el]); await touch('touchEnd', []);
  await page.waitForTimeout(80);
  ok(await page.locator('.action-bar').count() === 1, 'tapping an element selects it and shows the action bar');
  await tap('.action-bar button[aria-label="Duplicate"]');
  ok(await page.evaluate(() => window.editor.doc.layers.flatMap((l) => l.elements).length) === after + 1, 'action bar duplicates');
  await tap('.action-bar button[aria-label="Nudge"]');
  ok(await page.locator('.nudge-pad').count() === 1, 'nudge pad opens');
  const x0 = await page.evaluate(() => window.editor.selectedElements()[0].x);
  await tap('.nudge-pad button[aria-label="Right"]');
  ok(await page.evaluate(() => window.editor.selectedElements()[0].x) === x0 + 35, 'nudge moves by half a square');
  await page.screenshot({ path: path.join(OUT, 'phone-select.png') });
  await tap('.nudge-pad button[aria-label="Close nudge pad"]');
  await tap('.action-bar button[aria-label="Delete"]');

  // long-press on empty map opens the context menu
  await touch('touchStart', [{ x: 60, y: 600 }]);
  await page.waitForTimeout(700);
  await touch('touchEnd', []);
  ok(await page.locator('.ctx-menu').count() === 1, 'long-press opens the context menu');
  await page.screenshot({ path: path.join(OUT, 'phone-context.png') });
  await tap('.ctx-menu button:has-text("Fit map")');

  // panels sheet with tabs
  await tap('button[aria-label="Panels"]');
  ok(await page.locator('.m-sheet').count() === 1, 'panels open as a bottom sheet');
  ok(await page.locator('.m-tabs button').count() === 4, 'sheet has four tabs');
  await tap('.m-tabs button:has-text("Layers")');
  ok(await page.locator('.m-sheet .panel.layers').isVisible(), 'Layers tab shows the layers panel');
  await page.screenshot({ path: path.join(OUT, 'phone-sheet.png') });
  await tap('.m-tabs button:has-text("World")');
  await page.screenshot({ path: path.join(OUT, 'phone-world.png') });
  await tap('.m-sheet button[aria-label="Close"]');

  // menu sheet + library
  await tap('button[aria-label="Menu"]');
  await tap('.m-menu-head:has-text("File")');
  await page.screenshot({ path: path.join(OUT, 'phone-menu.png') });
  await tap('.m-menu-item:has-text("Save")');
  await page.waitForTimeout(500);
  await tap('button[aria-label="Menu"]');
  await tap('.m-menu-head:has-text("File")');
  await tap('.m-menu-item:has-text("My Projects")');
  await page.waitForSelector('.lib-card');
  ok(await page.locator('.lib-card').count() === 1, 'saved map appears in My Projects');
  ok(await page.locator('.lib-thumb img').count() === 1, '…with a thumbnail');
  await page.screenshot({ path: path.join(OUT, 'phone-library.png') });
  await ctx.close();
}

console.log('\nphone mask brush');
{
  const { ctx, page, drag, tap } = await open({ width: 390, height: 844 }, 'phone-mask');
  await page.evaluate(() => { const e = window.editor; e.loadDemo(); const l = e.doc.layers.find((x) => !x.global && x.elements.length); e.setActiveLayer(l.id); });
  await page.locator('.m-tool[data-tool="mask"]').scrollIntoViewIfNeeded();
  await tap('.m-tool[data-tool="mask"]');
  ok(await page.locator('.mask-dock').count() === 1, 'the mask dock appears with the Mask brush');
  ok(await page.locator('.mask-dock button:has-text("Add mask")').count() === 1, 'it offers Add mask when the layer has none');
  const mb = await page.locator('.mask-dock button:has-text("Add mask")').boundingBox();
  ok(mb.height >= 36 && mb.width >= 44, `dock buttons are touch-sized (${mb.width}×${mb.height})`);
  await tap('.mask-dock button:has-text("Add mask")');
  ok(await page.evaluate(() => !!window.editor.maskTarget()?.src), 'Add mask creates a mask on the active layer');
  ok(await page.locator('.mask-dock button:has-text("Reveal")').count() === 1, 'then shows Hide / Reveal / Invert');
  const m0 = await page.evaluate(() => window.editor.maskTarget().src);
  await drag({ x: 120, y: 300 }, { x: 240, y: 340 });
  ok((await page.evaluate(() => window.editor.maskTarget().src)) !== m0, 'a one-finger drag paints the mask');
  await tap('.mask-dock button:has-text("Reveal")');
  ok(await page.evaluate(() => window.editor.options.maskMode) === 'reveal', 'Reveal switches the brush mode without Alt');
  await page.screenshot({ path: path.join(OUT, 'phone-mask.png') });
  await tap('.mask-dock button:has-text("Done")');
  ok(await page.evaluate(() => window.editor.tool) === 'select' && await page.locator('.mask-dock').count() === 0, 'Done leaves the mask brush');
  // solo chip
  await page.evaluate(() => { const e = window.editor; e.toggleSolo({ layer: e.activeLayerId }); });
  await page.waitForSelector('.solo-chip');
  await tap('.solo-chip');
  ok(await page.evaluate(() => !window.editor.view.solo) && await page.locator('.solo-chip').count() === 0, 'the Solo chip exits solo');
  await ctx.close();
}

// ------------------------------------------------------------ phone, landscape
console.log('\nphone landscape 844x390');
{
  const { ctx, page, tap } = await open({ width: 844, height: 390 }, 'landscape');
  ok(await page.locator('.m-app').count() === 1, 'phone shell in landscape');
  const t = await page.locator('.m-tools').boundingBox();
  ok(t.x < 10 && t.height > 250, 'tools run down the left edge');
  const vp = await page.locator('.viewport').boundingBox();
  ok(vp.width > 600, `map keeps most of the width (${Math.round(vp.width)})`);
  await tap('button[aria-label="Panels"]');
  const sh = await page.locator('.m-sheet').boundingBox();
  ok(sh.x > 300 && sh.height > 250, 'panels dock to the right in landscape');
  await page.screenshot({ path: path.join(OUT, 'phone-landscape.png') });
  await ctx.close();
}

// ------------------------------------------------------------ tablet
console.log('\ntablet 820x1180');
{
  const { ctx, page, drag } = await open({ width: 820, height: 1180 }, 'tablet');
  ok(await page.locator('.sidebar.right').count() === 1, 'tablet keeps docked side panels');
  ok(await page.locator('.m-app').count() === 0, 'tablet does not use the phone shell');
  const tool = await page.locator('.tool-btn').first().boundingBox();
  ok(tool.width >= 44, `tools are touch-sized (${tool.width})`);
  await page.screenshot({ path: path.join(OUT, 'tablet.png') });
  await ctx.close();
}

ok(problems.length === 0, `no errors ${problems.join(' | ')}`);
await browser.close();
console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
