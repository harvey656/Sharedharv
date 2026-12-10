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
// Use the viewport itself: zoom 1, no lighting, then sample world x = 250 (outside the wall's outer face at 270)
const sample = async (clipRoom) => {
  await page.evaluate((clipRoom) => {
    const e = window.editor;
    e.newDocument({ title: 't', cols: 12, rows: 10, gridSize: 70, baseFill: null });
    e.addElement({ id: 'wb', type: 'wallbox', x: 280, y: 140, w: 280, h: 280, thickness: 20, assetId: e.assets.list('walls')[0].id, opacity: 100, height: 10, dropShadow: false, shadowBlur: 0, blocksLight: false });
    e.addElement({ id: 'st', type: 'stamp', x: 300, y: 280, w: 120, h: 120, rotation: 0, assetId: e.assets.list('objects')[0].id, shadowShape: 'rect', opacity: 100, height: 3, dropShadow: false, shadowBlur: 0, blocksLight: false, ...(clipRoom ? {} : { clipRoom: false }) });
    e.view.showLighting = false; e.view.showGrid = false; e.view.zoom = 1; e.view.camX = 100; e.view.camY = 100; e.emit('view');
  }, clipRoom);
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const c = document.querySelector('.viewport canvas'), x = c.getContext('2d'), k = c.width / c.clientWidth;
    const px = (wx, wy) => Array.from(x.getImageData(Math.round((wx + 100) * k), Math.round((wy + 100) * k), 1, 1).data).join(',');
    return { outside: px(250, 280), inside: px(330, 280), empty: px(100, 500) };
  });
};
const on = await sample(true), off = await sample(false);
ok(on.outside === on.empty, `with the default, nothing pokes out past the wall (${on.outside} vs ${on.empty})`);
ok(off.outside !== off.empty, 'with "Keep inside room" off the object overlaps the wall');
ok(on.inside === off.inside, 'the part inside the room is drawn either way');
ok(errs.length === 0, `no page errors ${errs.join('|')}`);
await b.close(); process.exit(bad ? 1 : 0);
