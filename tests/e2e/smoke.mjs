// End-to-end smoke test: drives the built app in headless Chromium.
// Usage: npm run build && npm run test:e2e   (needs Playwright's Chromium; PORT/OUT env optional)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = process.env.OUT || path.join(root, 'tests/e2e/out');
const PORT = process.env.PORT || '4179';
mkdirSync(OUT, { recursive: true });

// Spawn vite directly (not via npx) so server.kill() really stops it.
const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', PORT, '--strictPort'], { cwd: root, stdio: 'ignore' });
let failures = 0, checks = 0;
// The asset list is virtualised, so find an asset through the search box like a user would.
async function clickAsset(page, id) {
  const name = await page.evaluate((i) => editor.assets.get(i).name, id);
  await page.fill('input[aria-label="Search assets"]', name);
  await page.click(`[data-asset=${id}]`);
  await page.fill('input[aria-label="Search assets"]', '');
}
const ok = (cond, msg) => { checks++; if (!cond) { failures++; console.log('  ✗ FAIL:', msg); } else console.log('  ✓', msg); };

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`http://localhost:${PORT}/`)).ok) return; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('preview server did not start');
}

try {
  await waitForServer();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  // Force the portable download/<input> code paths (native pickers cannot be driven headless).
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; window.showOpenFilePicker = undefined; });
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('[data-testid=battlemap]');
  await page.waitForTimeout(600);

  const ev = (fn, arg) => page.evaluate(fn, arg);
  const w2s = (x, y) => ev(([x, y]) => { const r = document.querySelector('canvas').getBoundingClientRect(); const s = editor.worldToScreen(x, y); return { x: r.left + s.x, y: r.top + s.y }; }, [x, y]);
  const G = 70;
  const sq = (c, r) => w2s(c * G, r * G);
  const drag = async (a, b, steps = 8, mods = []) => {
    for (const m of mods) await page.keyboard.down(m);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps }); await page.mouse.up();
    for (const m of mods) await page.keyboard.up(m);
  };
  const click = async (p) => { await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up(); };
  const count = () => ev(() => editor.doc.layers.reduce((n, l) => n + l.elements.length, 0));
  const tool = async (t) => { await page.click(`[data-tool=${t}]`); };

  console.log('Startup');
  ok(problems.length === 0, `no console errors on load ${problems.join(' | ')}`);
  ok((await count()) > 15, 'sample tavern map is loaded');
  const lit = await ev(() => { const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data; return d[0] + d[1] + d[2]; });
  ok(lit > 0, 'canvas has been painted');

  console.log('New map dialog');
  await page.click('text=File'); await page.click('text=New Map…');
  await page.waitForSelector('[role=dialog]');
  await page.fill('[role=dialog] input.ps-input >> nth=0', 'E2E Test Map');
  await page.click('button:has-text("Create Map")');
  await page.waitForTimeout(200);
  ok(await ev(() => editor.doc.title === 'E2E Test Map' && editor.doc.cols === 24 && editor.doc.rows === 16), 'created a 24x16 map titled E2E Test Map');
  ok(await ev(() => editor.doc.layers.length === 5 && editor.doc.layers.filter((l) => l.global).length === 3 && editor.doc.layers[4].elements.length === 1), 'new map has 3 global layers, 2 tree layers and a base floor');

  console.log('Drawing tools');
  await clickAsset(page, 'tile_wood');
  ok(await ev(() => editor.tool === 'box'), 'choosing a floor switches to the room box tool');
  await drag(await sq(3, 3), await sq(9, 7));
  ok(await ev(() => { const e = editor.primary; return e?.type === 'box' && e.w === 420 && e.h === 280 && e.assetId === 'tile_wood'; }), 'room box drawn 6x4 squares, snapped to grid');

  await tool('polygon');
  for (const [c, r] of [[12, 3], [16, 3], [17, 6], [14, 8], [11, 6]]) await click(await sq(c, r));
  await page.mouse.dblclick((await sq(11, 6)).x, (await sq(11, 6)).y);
  ok(await ev(() => editor.primary?.type === 'polygon' && editor.primary.points.length === 5), `polygon room finished with 5 corners (got ${await ev(() => editor.primary?.points?.length)})`);

  await clickAsset(page, 'tile_grass');
  await tool('terrain');
  const before = await count();
  await drag(await sq(3, 10), await sq(10, 12), 25);
  ok((await count()) === before + 1, 'terrain stroke added as a single element');
  ok(await ev(() => editor.doc.layers.flatMap((l) => l.elements).find((e) => e.type === 'terrain').points.length > 5), 'terrain stroke recorded many points');

  await page.click('[role=tab]:has-text("Walls")');
  await clickAsset(page, 'wall_stone');
  ok(await ev(() => editor.tool === 'wall'), 'choosing a wall switches to the wall tool');
  await drag(await sq(12, 11), await sq(18, 11));
  ok(await ev(() => editor.primary?.type === 'wall' && editor.primary.x2 - editor.primary.x1 === 420), 'wall segment drawn');
  await drag(await sq(12, 12), await sq(18, 14), 8, ['Shift']);
  await tool('wallbox');
  await drag(await sq(19, 3), await sq(23, 7));
  ok(await ev(() => editor.primary?.type === 'wallbox'), 'wall box drawn');

  await page.click('[role=tab]:has-text("Objects")');
  await clickAsset(page, 'obj_table');
  ok(await ev(() => editor.tool === 'stamp'), 'choosing an object switches to stamp tool');
  await click(await sq(6, 5));
  ok(await ev(() => editor.primary?.type === 'stamp' && editor.primary.x === 420 && editor.primary.y === 350), 'object stamped at snapped position');
  await page.click('[role=tab]:has-text("Lights")');
  await clickAsset(page, 'light_torch');
  await click(await sq(6, 4));
  ok(await ev(() => editor.primary?.type === 'light'), 'light placed');
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT, '1-drawn.png') });

  console.log('Smart snapping');
  const snapRes = await ev(() => {
    const b = editor.doc.layers.flatMap((l) => l.elements).find((e) => e.type === 'box');
    const edge = b.x + b.w;
    const near = editor.snapSmart({ x: edge + 3 / editor.view.zoom, y: b.y + 5.3 * editor.doc.gridSize });
    const guide = editor.guides?.x;
    const far = editor.snapSmart({ x: edge + 40 / editor.view.zoom, y: b.y - 500 });
    return { edge, nearX: near.x, guide, farGuide: editor.guides };
  });
  ok(snapRes.nearX === snapRes.edge && snapRes.guide === snapRes.edge, 'cursor snaps to a nearby room edge and shows a guide');
  ok(snapRes.farGuide === null, 'no guide when nothing is near');
  await ev(() => editor.setGuides(null));

  console.log('Select, move, resize, rotate');
  await tool('select');
  const stampPos = await sq(6, 5);
  await click(stampPos);
  ok(await ev(() => editor.primary?.type === 'stamp'), 'clicking selects the stamp (topmost)');
  const moved0 = await ev(() => ({ x: editor.primary.x, y: editor.primary.y }));
  const z = await ev(() => editor.view.zoom);
  await drag(stampPos, { x: stampPos.x + 2 * G * z, y: stampPos.y + G * z }, 6);
  const moved1 = await ev(() => ({ x: editor.primary.x, y: editor.primary.y }));
  ok(Math.abs(moved1.x - moved0.x - 2 * G) <= 8 / z + 1 && Math.abs(moved1.y - moved0.y - G) <= 8 / z + 1, `dragging moves the stamp by (2,1) squares (${moved1.x - moved0.x},${moved1.y - moved0.y})`);

  // resize via the south-east handle
  const hs = await ev(() => { const el = editor.primary; return { x: el.x + el.w / 2, y: el.y + el.h / 2, w: el.w, h: el.h }; });
  const se = await w2s(hs.x, hs.y);
  await drag(se, { x: se.x + 35 * z * 2, y: se.y + 35 * z * 2 }, 6);
  const sized = await ev(() => ({ w: editor.primary.w, h: editor.primary.h }));
  ok(sized.w > hs.w && sized.h > hs.h, `south-east handle enlarges the stamp (${hs.w}x${hs.h} -> ${sized.w}x${sized.h})`);

  // rotate via the rotate handle
  const cx = await ev(() => ({ x: editor.primary.x, y: editor.primary.y, h: editor.primary.h }));
  const rh = await w2s(cx.x, cx.y - cx.h / 2 - 28 / z);
  const target = await w2s(cx.x + 200, cx.y);
  await drag(rh, target, 8, ['Shift']);
  const rot = await ev(() => editor.primary.rotation);
  ok(rot === 90, `rotate handle with Shift snaps to 15° steps (got ${rot})`);

  console.log('Undo / redo');
  const n1 = await ev(() => editor.history.canUndo);
  ok(n1, 'history has steps');
  await page.keyboard.press('Control+z');
  ok(await ev(() => editor.primary.rotation !== 90), 'Ctrl+Z reverts the rotation');
  await page.keyboard.press('Control+Shift+z');
  ok(await ev(() => editor.primary.rotation === 90), 'Ctrl+Shift+Z re-applies it');

  console.log('Reshaping with handles');
  const pick = (type) => ev((t) => { const e = editor.doc.layers.flatMap((l) => l.elements).find((x) => x.type === t); editor.select([e.id]); return JSON.parse(JSON.stringify(e)); }, type);
  const wall0 = await pick('wall');
  const p2 = await w2s(wall0.x2, wall0.y2);
  await drag(p2, { x: p2.x + 2 * G * z, y: p2.y }, 6);
  ok(await ev((x2) => editor.primary.x2 === x2 + 2 * 70, wall0.x2), 'dragging a wall end-point lengthens the wall');
  const poly0 = await pick('polygon');
  const v0 = await w2s(poly0.points[0].x, poly0.points[0].y);
  await drag(v0, { x: v0.x + G * z, y: v0.y + G * z }, 6);
  const poly1 = await ev(() => JSON.parse(JSON.stringify(editor.primary)));
  ok(poly1.points[0].x === poly0.points[0].x + 70 && poly1.points[0].y === poly0.points[0].y + 70, 'dragging a polygon corner reshapes it (snapped)');
  const mid = await w2s((poly1.points[0].x + poly1.points[1].x) / 2, (poly1.points[0].y + poly1.points[1].y) / 2);
  await page.mouse.dblclick(mid.x, mid.y);
  ok((await ev(() => editor.primary.points.length)) === poly0.points.length + 1, 'double-clicking an edge inserts a corner');
  const v1 = await w2s(poly1.points[2].x, poly1.points[2].y);
  await page.mouse.click(v1.x, v1.y, { button: 'right' });
  ok((await ev(() => editor.primary.points.length)) === poly0.points.length, 'right-clicking a corner removes it');
  const light0 = await pick('light');
  const rh2 = await w2s(light0.x + light0.radius, light0.y);
  await drag(rh2, { x: rh2.x + 60 * z, y: rh2.y }, 6);
  ok((await ev(() => editor.primary.radius)) > light0.radius + 50, 'dragging the light handle changes its radius');
  await page.keyboard.press('ArrowRight');
  ok((await ev((x) => editor.primary.x === x + 7, light0.x)), 'arrow keys nudge by a tenth of a square');
  await ev((id) => editor.select([id]), (await ev(() => editor.doc.layers.flatMap((l) => l.elements).find((e) => e.type === 'stamp').id)));

  console.log('Selection, marquee, copy/paste, delete');
  const total = await count();
  await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v');
  ok((await count()) === total + 1, 'copy + paste adds one element');
  await page.keyboard.press('Control+z');
  ok((await count()) === total, 'undo removes the pasted element');
  await drag(await w2s(-20, -20), await w2s(24 * G + 20, 16 * G + 20), 10);
  const selected = await ev(() => editor.selection.length);
  ok(selected > 5, `marquee selects many elements (${selected})`);
  await page.keyboard.press('Delete');
  ok(await ev(() => editor.doc.layers.flatMap((l) => l.elements).length === 0), 'Delete removes the entire selection');
  await page.keyboard.press('Control+z');
  ok((await count()) === total, 'one undo restores everything');

  console.log('Layers');
  const layersBefore = await ev(() => editor.doc.layers.length);
  await page.click('button[aria-label="New layer"]');
  ok((await ev(() => editor.doc.layers.length)) === layersBefore + 1, 'new layer added');
  await page.click('.layer-row.active button[aria-label="Toggle layer lock"]');
  ok(await ev(() => editor.doc.layers.find((l) => l.id === editor.activeLayerId).locked), 'active layer locked');
  await tool('box');
  const c0 = await count();
  await drag(await sq(1, 1), await sq(2, 2));
  ok((await count()) === c0, 'drawing on a locked layer is refused');
  ok((await page.textContent('.toast')).toLowerCase().includes('locked'), 'user is told why');

  console.log('Layer reordering');
  const names = () => ev(() => editor.doc.layers.filter((l) => !l.global).map((l) => l.name));
  const order0 = await names();
  await page.dragAndDrop('.layer-row[draggable=true] >> nth=1', '.layer-row[draggable=true] >> nth=0', { targetPosition: { x: 60, y: 2 } });
  const order1 = await names();
  ok(order1[0] === order0[1] && order1[1] === order0[0] && order1.length === order0.length, `dragging a layer row above another reorders the stack (${order0.slice(0, 2)} -> ${order1.slice(0, 2)})`);
  await page.keyboard.press('Control+z');
  ok((await names())[0] === order0[0], 'undo restores the previous layer order');

  console.log('Lighting');
  await ev(() => { editor.doc.sunlight.enabled = true; editor.touch(); });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT, '2-sun.png') });
  await ev(() => { editor.doc.sunlight.enabled = false; editor.touch(); });

  console.log('Wall modes, portals, ruler, ellipse');
  await ev(() => { editor.doc.layers.forEach((l) => { l.locked = false; l.visible = true; }); editor.activeLayerId = editor.doc.layers.find((l) => !l.global).id; editor.emit('doc'); });
  const lastEl = () => ev(() => { const a = editor.activeLayer.elements; return JSON.parse(JSON.stringify(a[a.length - 1] ?? null)); });
  const lastOfType = async (t) => { const e = await lastEl(); return e?.type === t ? e : null; };
  await tool('wall');
  await ev(() => editor.setOption('wallMode', 'chain'));
  const c1 = await w2s(2 * G, 11 * G), c2 = await w2s(6 * G, 11 * G), c3 = await w2s(6 * G, 14 * G);
  await click(c1); await click(c2); await click(c3);
  await page.mouse.dblclick(c3.x, c3.y);
  const chain = await lastOfType('wallpath');
  ok(chain && chain.points.length === 3 && !chain.smooth, `chain wall places a 3-point wall path (${chain?.points?.length})`);
  await ev(() => editor.setOption('wallMode', 'curve'));
  const k = [[8, 11], [10, 12.5], [12, 11], [14, 12.5]].map(([x, y]) => w2s(x * G, y * G));
  for (const q of await Promise.all(k)) await click(q);
  await page.keyboard.press('Enter');
  const curve = await lastOfType('wallpath');
  ok(curve && curve.smooth && curve.points.length === 4, 'curve wall is a smooth 4-point path');
  const n0 = await count();
  await page.keyboard.press('Escape');
  await ev(() => editor.setOption('wallMode', 'line'));
  await click(await w2s(16 * G, 11 * G)); await page.mouse.move((await w2s(20 * G, 11 * G)).x, (await w2s(20 * G, 11 * G)).y); await click(await w2s(20 * G, 11 * G));
  const seg = await lastOfType('wall');
  ok((await count()) === n0 + 1 && seg && Math.abs(seg.x2 - seg.x1 - 4 * G) < 1, `line wall supports click-click placement (${seg?.x1},${seg?.x2})`);

  await tool('portal');
  await ev(() => { editor.setOption('portalKind', 'door'); editor.setOption('portalWidth', 1); });
  const doorAt = await w2s(3 * G, 11 * G + 4); // near the first chain segment (y = 11 squares)
  await page.mouse.move(doorAt.x, doorAt.y); await page.mouse.move(doorAt.x + 1, doorAt.y);
  await click(doorAt);
  const door = await lastOfType('portal');
  ok(door && Math.abs(door.y - 11 * G) < 1 && Math.abs(door.rotation) < 0.1 && door.w === G && door.thickness === 14, `door snaps onto the wall (y=${door?.y}, rot=${door?.rotation})`);
  const cutsBefore = await ev(() => editor.doc.layers.flatMap((l) => l.elements).filter((e) => e.type === 'portal' && e.cutsWall).length);
  ok(cutsBefore >= 1, 'door cuts the wall');
  await tool('select');
  const dp = await w2s(door.x, door.y);
  await click(dp);
  ok(await ev(() => editor.primary?.type === 'portal'), 'portal can be selected');
  await page.mouse.dblclick(dp.x, dp.y);
  ok(await ev(() => editor.primary.open === true), 'double-click toggles a door open');
  await page.keyboard.press('Control+z');
  ok(await ev(() => editor.primary?.open === false), 'door toggle is undoable');
  // drag the door along the wall: it must stay glued to it
  await drag(dp, { x: dp.x + 1.4 * G * (await ev(() => editor.view.zoom)), y: dp.y + 25 }, 6);
  const moved = await ev(() => ({ y: editor.primary.y, x: editor.primary.x }));
  ok(Math.abs(moved.y - 11 * G) < 1 && moved.x > door.x + 50, `dragged door stays on the wall (${moved.x},${moved.y})`);

  await tool('ruler');
  await drag(await w2s(2 * G, 3 * G), await w2s(5 * G, 3 * G), 5);
  await page.waitForTimeout(100);
  ok(true, 'ruler draws without error');
  await page.keyboard.press('Escape');

  await tool('ellipse');
  const e0 = await count();
  await drag(await w2s(16 * G, 2 * G), await w2s(20 * G, 5 * G), 6);
  const ell = await lastEl();
  ok((await count()) === e0 + 1 && ell.type === 'polygon' && ell.points.length === 48, 'ellipse tool creates a 48-point polygon room');
  await tool('select');
  console.log('Labels');
  await ev(() => { editor.doc.layers.forEach((l) => { l.locked = false; l.visible = true; }); editor.activeLayerId = editor.doc.layers.find((l) => !l.global).id; editor.emit('doc'); });
  await tool('label');
  const l0 = await count();
  await click(await w2s(10 * G, 8 * G));
  await page.waitForSelector('textarea.label-edit');
  await page.waitForFunction(() => document.activeElement?.classList.contains('label-edit'));
  await page.keyboard.type('Armoury');
  await page.keyboard.press('Enter');
  const lab = await ev(() => { const a = editor.activeLayer.elements; return JSON.parse(JSON.stringify(a[a.length - 1])); });
  ok((await count()) === l0 + 1 && lab.type === 'label' && lab.text === 'Armoury', `label tool places typed text (${lab.text})`);
  ok((await page.locator('textarea.label-edit').count()) === 0, 'editor closes on Enter');
  await tool('select');
  const lp = await w2s(lab.x, lab.y);
  await page.mouse.dblclick(lp.x, lp.y);
  await page.waitForSelector('textarea.label-edit');
  await page.keyboard.press('Control+a'); await page.keyboard.type('Cellar'); await page.keyboard.press('Enter');
  ok(await ev(() => editor.primary.text === 'Cellar'), 'double-click re-edits a label');
  await ev(() => editor.undo());
  ok(await ev(() => editor.primary?.text === 'Armoury'), 'label edit is undoable');
  await tool('label');
  await click(await w2s(12 * G, 8 * G));
  await page.waitForSelector('textarea.label-edit');
  await page.keyboard.press('Control+a'); await page.keyboard.press('Delete'); await page.keyboard.press('Enter');
  ok((await count()) === l0 + 1, 'emptying a new label removes it');
  await tool('select');

  const totalSaved = await count();

  console.log('Save → reopen');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const savePath = path.join(OUT, dl.suggestedFilename());
  await dl.saveAs(savePath);
  ok(/E2E_Test_Map\.dps$/.test(dl.suggestedFilename()), `save downloads ${dl.suggestedFilename()}`);
  const saved = JSON.parse(readFileSync(savePath, 'utf8'));
  ok(saved.format === 'dungeon-studio-pro' && saved.version === 2 && saved.doc.layers.length === layersBefore + 1, 'project file has format header and layers');
  ok(!(await ev(() => editor.dirty)), 'document is clean after saving');

  await page.click('text=File'); await page.click('text=Load Sample Tavern');
  ok(await ev(() => editor.doc.title === 'The Sunken Tavern'), 'loaded sample');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
  await chooser.setFiles(savePath);
  await page.waitForFunction(() => editor.doc.title === 'E2E Test Map');
  ok((await count()) === totalSaved, 'reopened project has all elements back');

  console.log('Import custom art');
  const mkPng = (w, h, draw) => ev(([w, h, draw]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); new Function('x', 'w', 'h', draw)(x, w, h); return c.toDataURL().split(',')[1]; }, [w, h, draw]);
  const tile = path.join(OUT, 'my-tile.png'), prop = path.join(OUT, 'my-prop.png');
  writeFileSync(tile, Buffer.from(await mkPng(64, 64, 'x.fillStyle="#7a3"; x.fillRect(0,0,w,h); x.fillStyle="#fff"; x.fillRect(0,0,32,32);'), 'base64'));
  writeFileSync(prop, Buffer.from(await mkPng(80, 60, 'x.fillStyle="#c33"; x.beginPath(); x.arc(40,30,26,0,7); x.fill();'), 'base64'));
  await page.keyboard.press('Control+i');
  await page.waitForSelector('[role=dialog]');
  const [fc1] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Add files")')]);
  await fc1.setFiles([tile]);
  await page.click('[role=dialog] .btn.primary:not([disabled])');
  await page.waitForFunction(() => editor.assets.custom().length === 1);
  const a1 = await ev(() => editor.assets.custom()[0]);
  ok(a1.category === 'tiles' && a1.tileSize === 140, `imported tile (category ${a1.category}, covers ${a1.tileSize}px)`);
  await page.keyboard.press('Control+i');
  await page.selectOption('[role=dialog] select', 'objects');
  const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Add files")')]);
  await fc2.setFiles([prop]);
  await page.click('[role=dialog] .btn.primary:not([disabled])');
  await page.waitForFunction(() => editor.assets.custom().length === 2);
  const a2 = await ev(() => editor.assets.custom().find((a) => a.category === 'objects'));
  ok(a2 && a2.shadowShape === 'custom' && a2.contour?.length === 20, 'imported object gets a traced shadow silhouette');
  ok(await ev(() => editor.tool === 'stamp'), 'importing an object selects the stamp tool');
  await click(await sq(5, 2));
  ok(await ev(() => editor.primary?.assetId === editor.assets.custom().find((a) => a.category === 'objects').id), 'imported object can be stamped');

  console.log('Imported art survives save/load');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')]);
  const save2 = path.join(OUT, 'with-assets.dps');
  await dl2.saveAs(save2);
  const embedded = JSON.parse(readFileSync(save2, 'utf8')).assets;
  const usedProp = await ev(() => editor.primary?.assetId);
  ok(embedded.length >= 1 && embedded.length <= 2 && embedded.some((a) => a.id === usedProp), `project embeds the imported art it uses (${embedded.length} of 2)`);
  await page.click('text=File'); await page.click('text=Load Sample Tavern');
  ok(await ev(() => editor.dirty === false), 'sample loads without a prompt when saved');
  // (loading the sample removes nothing from the library until a project replaces it)
  const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
  await chooser2.setFiles(save2);
  await page.waitForFunction(() => editor.assets.custom().length === 2 && editor.doc.title === 'E2E Test Map');
  ok(true, 'imported art restored from the project file');


  // Minimal readers used to check exported archives and GIFs without extra dependencies.
  const zlib = require('node:zlib');
  const zipEntries = (buf) => {
    let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
    const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = {};
    for (let i = 0; i < n; i++) {
      const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
      const name = buf.subarray(p + 46, p + 46 + nl).toString(); p += 46 + nl + xl + cl;
      const ds = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28); const raw = buf.subarray(ds, ds + csize);
      out[name] = method === 8 ? zlib.inflateRawSync(raw) : raw;
    }
    return out;
  };
  const gifInfo = (b) => {
    let p = 13 + (b[10] & 0x80 ? 3 * (1 << ((b[10] & 7) + 1)) : 0); const info = { frames: 0, delays: [], loops: 0, ok: b.subarray(0, 6).toString() === 'GIF89a' };
    const skip = () => { while (b[p]) p += b[p] + 1; p++; };
    while (p < b.length && b[p] !== 0x3b) {
      if (b[p] === 0x21) { const l = b[p + 1]; if (l === 0xf9) info.delays.push(b.readUInt16LE(p + 4)); if (l === 0xff && b.subarray(p + 3, p + 14).toString() === 'NETSCAPE2.0') info.loops++; p += 2; skip(); }
      else if (b[p] === 0x2c) { p += 10; p++; skip(); info.frames++; }
      else { info.ok = false; break; }
    }
    return info;
  };
  console.log('Opened from disk');
  {
    // Double-clicking dist/index.html (file://) must work with no server.
    const fp = await ctx.newPage();
    const errs = []; fp.on('pageerror', (e) => errs.push(e.message));
    await fp.goto('file://' + path.join(root, 'dist/index.html'));
    await fp.waitForFunction(() => !!window.editor && !!document.querySelector('canvas'), null, { timeout: 15000 }).catch(() => {});
    ok(await fp.evaluate(() => !!window.editor && !!document.querySelector('canvas')) && !errs.length, 'app renders when index.html is opened straight from disk');
    await fp.close();
  }

  console.log('Export');
  await page.keyboard.press('Control+e');
  await page.waitForSelector('text=Export Map');
  await page.click('button.preset:has-text("Roll20")');
  const [dl3] = await Promise.all([page.waitForEvent('download'), page.click('button.primary:has-text("Export")')]);
  const pngPath = path.join(OUT, dl3.suggestedFilename());
  await dl3.saveAs(pngPath);
  const png = readFileSync(pngPath);
  ok(png.subarray(1, 4).toString() === 'PNG', 'PNG export is a PNG');
  ok(png.readUInt32BE(16) === 24 * 70 && png.readUInt32BE(20) === 16 * 70, `PNG is ${png.readUInt32BE(16)}x${png.readUInt32BE(20)} (expected 1680x1120)`);
  await page.keyboard.press('Control+e');
  await page.click('button.preset:has-text("Universal VTT")');
  const [dl4] = await Promise.all([page.waitForEvent('download'), page.click('button.primary:has-text("Export")')]);
  const uvPath = path.join(OUT, dl4.suggestedFilename());
  await dl4.saveAs(uvPath);
  const uv = JSON.parse(readFileSync(uvPath, 'utf8'));
  ok(uv.format === 0.3 && uv.resolution.pixels_per_grid === 140 && uv.resolution.map_size.x === 24, 'dd2vtt has format + resolution');
  ok(uv.line_of_sight.length >= 2 && uv.lights.length === 1 && uv.image.length > 1000, `dd2vtt has ${uv.line_of_sight.length} wall paths, ${uv.lights.length} light and an embedded image`);
  await ev(() => { editor.doc.cols = 60; editor.doc.rows = 60; editor.touch(); });
  await page.keyboard.press('Control+e');
  await page.fill('[role=dialog] input[type=number]', '400');
  ok(await page.isDisabled('button.primary:has-text("Export")'), 'oversized exports (24000px) are blocked');
  ok((await page.textContent('.summary')).includes('too large'), 'and the dialog explains why');
  await page.keyboard.press('Escape');
  await ev(() => { editor.doc.cols = 24; editor.doc.rows = 16; editor.touch(); });


  console.log('Export formats');
  {
    const run = async (preset, setup) => {
      await page.keyboard.press('Control+e');
      await page.waitForSelector('text=Export Map');
      await page.click(`button.preset:has-text("${preset}")`);
      if (setup) await setup();
      const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('button.primary:has-text("Export")')]);
      const f = path.join(OUT, d.suggestedFilename()); await d.saveAs(f);
      return { file: f, name: d.suggestedFilename(), buf: readFileSync(f) };
    };
    const g = await run('Looping GIF', async () => { await page.fill('[role=dialog] input[type=number]', '20'); });
    const gi = gifInfo(g.buf);
    ok(gi.ok && gi.loops === 1 && gi.frames === 30 && gi.delays.length === 30 && gi.delays.every((d) => d === 10), `GIF loops forever with ${gi.frames} equal-length frames`);
    const pdf = await run('Print at table size');
    ok(pdf.buf.subarray(0, 8).toString().startsWith('%PDF-1.4') && pdf.buf.includes(Buffer.from('/Count 8')), 'print PDF tiles the map across 8 pages');
    const fd = await run('Foundry VTT scene');
    const fz = zipEntries(fd.buf);
    const sceneName = Object.keys(fz).find((n) => n.endsWith('_foundry_scene.json'));
    const scene = sceneName && JSON.parse(fz[sceneName].toString());
    ok(scene && scene.grid.size === 100 && scene.width === 2400 && scene.walls.length > 4 && scene.walls.some((w) => w.door === 1) && Object.keys(fz).some((n) => n.endsWith('.webp')),
      `Foundry scene has ${scene?.walls.length} walls, doors, lights and a WebP`);
    const layers = await run('Roll20', async () => {
      await page.click('label:has-text("Light map") input');
      await page.click('label:has-text("Labels only") input');
    });
    const lz = zipEntries(layers.buf);
    ok(Object.keys(lz).length === 3 && Object.keys(lz).some((n) => n.includes('_lightmap_')) && Object.keys(lz).some((n) => n.includes('_labels_')), `layer passes export as ${Object.keys(lz).length} files in one ZIP`);
    const small = await run('Owlbear Rodeo');
    ok(small.buf.subarray(8, 12).toString() === 'WEBP', 'Owlbear preset exports WebP');
  }

  console.log('Stairs');
  {
    await page.keyboard.press('s');
    ok((await ev(() => editor.tool)) === 'stairs', 'S selects the stairs tool');
    const a = await sq(4, 9), b = await sq(4, 7);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
    const st = await ev(() => { const e = editor.selectedElements()[0]; return e && { type: e.type, rot: e.rotation, dir: e.dir }; });
    ok(st && st.type === 'stairs' && st.dir === 'up' && Math.abs(((st.rot % 360) + 360) % 360) < 1, 'drag places stairs aimed along the drag');
    await ev(() => { editor.mutateSelected((e) => { e.dir = 'down'; }); editor.commit(); });
    await page.keyboard.press('Control+z');
    ok((await ev(() => editor.selectedElements()[0]?.dir)) === 'up', 'stairs direction edit is undoable');
    await page.keyboard.press('v');
  }

  console.log('Effects & custom art');
  {
    await page.keyboard.press('x');
    ok((await ev(() => editor.tool)) === 'fx', 'X selects the effects tool');
    const a = await sq(10, 10);
    await page.mouse.click(a.x, a.y);
    const em = await ev(() => { const e = editor.selectedElements()[0]; return e && { type: e.type, asset: e.assetId, n: e.count }; });
    ok(em && em.type === 'emitter' && em.asset === 'fx_fire' && em.n > 0, 'click places the selected effect');
    await ev(() => { editor.mutateSelected((e) => { e.count = 77; e.colorB = '#00ff00'; }); editor.commit(); });
    await page.fill('input[aria-label="Preset name"]', 'Green Blaze');
    await page.click('button:has-text("Save preset")');
    await page.waitForFunction(() => editor.assets.all().some((x) => x.name === 'Green Blaze'));
    const pre = await ev(async () => { const a = editor.assets.all().find((x) => x.name === 'Green Blaze'); return a && { cat: a.category, n: a.fx.count, b: a.fx.colorB, custom: !a.builtin, ser: (await editor.assets.serializeCustom()).some((s) => s.name === 'Green Blaze' && s.fx.count === 77) }; });
    ok(pre && pre.cat === 'fx' && pre.n === 77 && pre.b === '#00ff00' && pre.custom && pre.ser, 'tweaked effect saves as a reusable preset');
    const res = await ev(async () => {
      const mk = async (name) => { const c = document.createElement('canvas'); c.width = 40; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(8, 8, 24, 24); const b = await new Promise((r) => c.toBlob(r)); return new File([b], name + '.png', { type: 'image/png' }); };
      const out = {};
      for (const cat of ['fx', 'portals', 'stairs']) {
        const r = await editor.assets.importEntries([{ file: await mk(cat), path: [] }], { category: cat, folder: '', autoDetect: false, blocksLight: false, tileSquares: 2, gridSize: 70 });
        const a = r.added[0]; out[cat] = !!a && a.category === cat && (cat === 'fx' ? !!a.fx : !!a.w);
      }
      const ser = await editor.assets.serializeCustom();
      out.saved = ser.some((s) => s.category === 'fx' && s.fx);
      return out;
    });
    ok(res.fx && res.portals && res.stairs, 'custom FX, door and stairs art import with the right defaults');
    ok(res.saved, 'custom effect recipes are saved with the project');
    await page.keyboard.press('v');
  }

  console.log('Pack import');
  {
    // A tiny Dungeondraft-style archive built in the page (stored ZIP) so the test needs no fixture files.
    const zipPath = path.join(OUT, 'dd.zip');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
    const files = [['Rustic/pack.json', Buffer.from('{"id":"rus","name":"Rustic Pack"}')], ['Rustic/textures/objects/Furniture/chair.png', png], ['Rustic/textures/walls/brick.png', png]];
    const loc = [], cen = []; let off = 0;
    for (const [n, d] of files) {
      const nb = Buffer.from(n), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc(d), 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(nb.length, 26);
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc(d), 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
      loc.push(h, nb, d); cen.push(c, nb); off += 30 + nb.length + d.length;
    }
    const cd = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
    writeFileSync(zipPath, Buffer.concat([...loc, cd, e]));
    const before = await ev(() => editor.assets.custom().length);
    await page.keyboard.press('Control+i');
    await page.waitForSelector('[role=dialog]');
    const [fcz] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Add files")')]);
    await fcz.setFiles([zipPath]);
    await page.click('[role=dialog] .btn.primary:not([disabled])');
    await page.waitForFunction((n) => editor.assets.custom().length === n + 2, before);
    const got = await ev(() => editor.assets.custom().slice(-2).map((a) => ({ n: a.name, c: a.category, f: a.folder, w: a.w })).sort((a, b) => a.c.localeCompare(b.c)));
    ok(got[0].c === 'objects' && got[0].f === 'Rustic Pack/Furniture' && got[1].c === 'walls', `Dungeondraft zip sorts into categories (${got.map((g) => g.c + ':' + g.f)})`);
    await page.keyboard.press('Control+i');
    await page.waitForSelector('[role=dialog]');
    const [dlp] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export asset pack")')]);
    const zp = path.join(OUT, 'pack-out.zip'); await dlp.saveAs(zp);
    const zbuf = readFileSync(zp);
    ok(zbuf.includes(Buffer.from('pack.json')) && zbuf.includes(Buffer.from('objects/Rustic Pack/Furniture/')) && zbuf.subarray(0, 2).toString() === 'PK', 'asset pack exports as a .zip with a manifest');
    await page.keyboard.press('Escape');
  }

  console.log('Levels');
  const lv0 = await count();
  await page.click('.level-add');
  ok(await ev(() => editor.levelIndex === 1 && editor.doc.levels.length === 2), 'new level is created and active');
  ok((await count()) === 0 && (await page.locator('.level-tab').count()) === 2, 'new level is empty and shows two tabs');
  await tool('box');
  await drag(await w2s(3 * G, 3 * G), await w2s(6 * G, 6 * G), 6);
  ok((await count()) === 1, 'can draw on the second level');
  await page.click('.level-tab >> nth=0');
  ok((await count()) === lv0 && (await ev(() => editor.levelIndex)) === 0, 'switching back restores the first level');
  await page.keyboard.press('PageUp');
  ok((await ev(() => editor.levelIndex)) === 1 && (await count()) === 1, 'PageUp goes to the level above');
  await page.keyboard.press('PageDown');
  ok((await ev(() => editor.levelIndex)) === 0, 'PageDown goes to the level below');
  await page.keyboard.press('PageUp');
  await page.dblclick('.level-tab >> nth=1');
  await page.fill('.level-input', 'Cellar'); await page.keyboard.press('Enter');
  ok(await ev(() => editor.doc.levels[1].name === 'Cellar'), 'level can be renamed');
  await ev(() => editor.undo()); // undo the rename
  await ev(() => editor.undo()); // undo the box
  ok(await ev(() => editor.levelIndex === 1 && editor.doc.layers.flatMap((l) => l.elements).length === 0), 'undo works inside a level');
  await ev(() => editor.redo()); await ev(() => editor.redo());
  const [lvDl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const lvPath = path.join(OUT, 'levels.dps'); await lvDl.saveAs(lvPath);
  const lvFile = JSON.parse(readFileSync(lvPath, 'utf8'));
  ok(lvFile.doc.levels.length === 2 && lvFile.doc.levels[1].layers.length === 0 && lvFile.doc.activeLevel === 1, 'saved file stores both levels without duplicating the active one');
  await page.click('text=File'); await page.click('text=Load Sample Tavern');
  const [lvChooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
  await lvChooser.setFiles(lvPath);
  await page.waitForFunction(() => editor.doc.levels?.length === 2);
  ok((await ev(() => editor.levelIndex)) === 1 && (await count()) === 1, 'reopened project restores levels and the active level');
  await page.click('.level-tab >> nth=0');
  ok((await count()) === lv0, 'first level content survived save and reopen');
  await ev(() => { editor.deleteLevel(1); });
  ok(await ev(() => !editor.doc.levels && editor.doc.layers.flatMap((l) => l.elements).length > 0), 'deleting the extra level returns to a single-level map');
  await ev(() => { editor.doc.cols = 24; editor.doc.rows = 16; editor.touch(); });

  console.log('Crash recovery');
  await ev(() => { editor.doc.title = 'Recovery Probe'; editor.commit(); });
  await page.waitForTimeout(1900); // autosave debounce
  await page.reload();
  await page.waitForSelector('[data-testid=battlemap]');
  await page.waitForFunction(() => editor.doc.title === 'Recovery Probe', null, { timeout: 5000 });
  ok(true, 'unsaved work is recovered after a reload');

  await page.screenshot({ path: path.join(OUT, '3-final.png') });
  ok(problems.length === 0, `no console/page errors during the whole run ${problems.join(' | ')}`);
  await browser.close();
} catch (e) {
  failures++; console.log('  ✗ CRASH:', e);
} finally {
  server.kill();
}
console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
