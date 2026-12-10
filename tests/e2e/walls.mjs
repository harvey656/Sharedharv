import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1480, height: 900 } });
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForSelector('.dock-tabs');
const r = await page.evaluate(() => {
  const e = window.editor; e.newDocument({ title: 't', cols: 20, rows: 14, gridSize: 70, baseFill: null });
  e.setOption('autoWall', true); e.setTool('box');
  const room = e.addElement({ id: 'r1', type: 'box', x: 140, y: 140, w: 420, h: 280, assetId: e.assets.list('tiles')[0].id, wallAssetId: e.assets.list('walls')[0].id, autoWall: true, wallThickness: 14, opacity: 100, height: 10, dropShadow: true, shadowBlur: 16, blocksLight: true });
  const n = e.separateWalls();
  const els = e.doc.layers.flatMap((l) => l.elements);
  return { n, types: els.map((x) => x.type), sel: e.selectedElements().map((x) => x.type), room: !!room };
});
ok(r.n === 1 && r.types.includes('wallbox') && r.sel[0] === 'wallbox', 'Separate walls creates a selectable wall box');
await b.close(); process.exit(bad ? 1 : 0);
