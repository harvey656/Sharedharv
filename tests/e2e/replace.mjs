// Replace-asset (Properties slot + double-click) and collapse-all buttons, from the built single file.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let failures = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { failures++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1480, height: 900 } });
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForSelector('.dock-tabs');
await page.evaluate(() => window.editor.loadDemo());

// ---- collapse all: assets
await page.click('.panel.assets button[aria-label="Collapse all"]');
ok(await page.locator('.panel.assets .tree-toggle[aria-expanded="true"]').count() === 0, 'Collapse all closes every asset folder');
ok(await page.locator('.panel.assets button[aria-label="Expand all"]').count() === 1, 'button flips to Expand all');
await page.click('.panel.assets button[aria-label="Expand all"]');
ok(await page.locator('.panel.assets .tree-toggle[aria-expanded="false"]').count() === 0, 'Expand all reopens them');

// ---- collapse all: layers
await page.click('.panel.layers button[aria-label="Expand all"]').catch(() => {});
await page.click('.panel.layers button[aria-label="Collapse all"]');
ok(await page.locator('.panel.layers .tree-toggle[aria-expanded="true"]').count() === 0, 'Collapse all closes layer groups');
await page.click('.panel.layers button[aria-label="Expand all"]');

// ---- replace via Properties
const stamp = await page.evaluate(() => { const e = window.editor; const s = e.doc.layers.flatMap((l) => l.elements).find((x) => x.type === 'stamp'); e.select([s.id]); return { id: s.id, asset: s.assetId }; });
await page.locator('.panel.inspector').waitFor();
await page.click('.asset-slot .slot-btn');
const target = await page.evaluate((cur) => window.editor.assets.list('objects').find((a) => a.id !== cur).id, stamp.asset);
await page.click(`.slot-pop .slot-item[data-asset="${target}"]`);
const after = await page.evaluate((id) => window.editor.doc.layers.flatMap((l) => l.elements).find((x) => x.id === id).assetId, stamp.id);
ok(after === target, 'Properties slot replaces the asset');
ok(await page.locator('.slot-pop').count() === 0, 'picker closes after choosing');

// ---- replace via double-click in the library
await page.evaluate(() => window.editor.setTool('select'));
await page.click('.dock-tab:has-text("Assets")');
await page.click('.panel.assets [role=tab]:has-text("Objects")');
const other = await page.evaluate((cur) => window.editor.assets.list('objects').filter((a) => a.id !== cur)[1].id, target);
await page.fill('.panel.assets input[placeholder*="earch"]', await page.evaluate((id) => window.editor.assets.get(id).name, other));
await page.dblclick(`.panel.assets .asset-btn[data-asset="${other}"]`);
const st = await page.evaluate((id) => ({ a: window.editor.doc.layers.flatMap((l) => l.elements).find((x) => x.id === id).assetId, tool: window.editor.tool }), stamp.id);
ok(st.a === other, 'double-click replaces the selected object\'s asset');
ok(st.tool === 'select', 'tool stays on Select');

// ---- a different type does nothing
await page.click('.panel.assets [role=tab]:has-text("Floors")');
const floor = await page.evaluate(() => window.editor.assets.list('tiles')[0].id);
await page.fill('.panel.assets input[placeholder*="earch"]', await page.evaluate((id) => window.editor.assets.get(id).name, floor));
await page.dblclick(`.panel.assets .asset-btn[data-asset="${floor}"]`);
const st2 = await page.evaluate((id) => window.editor.doc.layers.flatMap((l) => l.elements).find((x) => x.id === id).assetId, stamp.id);
ok(st2 === other, 'double-clicking a floor leaves a selected object alone');

ok(problems.length === 0, `no errors ${problems.join(' | ')}`);
await browser.close();
console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
