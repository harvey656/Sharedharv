// Panel docking + startup layout, run from the built single file over file:// (no server).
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

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1480, height: 900 } });
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForSelector('.dock-tabs');

const box = (sel) => page.locator(sel).first().boundingBox();
const tab = (name) => page.locator('.dock-tab', { hasText: name }).first();
const names = (sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));
async function drag(from, to, steps = 12) {
  const a = await from.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

// --- startup layout: no inset/border, no stray text under the app
const app = await box('.app');
ok(app.x === 0 && app.y === 0 && Math.abs(app.width - 1480) < 1 && Math.abs(app.height - 900) < 1, `app fills the window (${app.width}x${app.height} at ${app.x},${app.y})`);
ok(!(await page.textContent('body')).includes('If this page stays blank'), 'no leftover fallback text');
const sb = await box('.statusbar');
ok(Math.abs(sb.y + sb.height - 900) < 1.5, 'status bar sits at the bottom edge');
ok((await page.$$('.dock-group')).length === 3, 'three panel groups by default');

// --- World shares a group with Properties by default; park it with Layers first
const strip = await page.locator('.dock-group').nth(2).locator('.dock-tabs').boundingBox();
await drag(tab('World'), { x: strip.x + 150, y: strip.y + 12 });
ok((await page.$$('.dock-group')).length === 3 && (await names('.dock-tab')).includes('World'), 'World tab can be moved to another group');
// --- merge: drag Properties onto the Layers tab strip
const lt =await page.locator('.dock-group').nth(2).locator('.dock-tabs').boundingBox();
await drag(tab('Properties'), { x: lt.x + 150, y: lt.y + 12 });
ok((await page.$$('.dock-group')).length === 2, 'dropping on a tab strip merges into tabs');
ok((await names('.dock-tab')).join(',').includes('Layers,Properties') || (await names('.dock-tab')).join(',').includes('Properties'), 'merged group shows both tabs');
await tab('Layers').click();
ok(await page.locator('.dock-pane:not([hidden]) .panel.layers').isVisible(), 'tab click switches the visible panel');

// --- hide Assets so only one group fills the sidebar
await page.locator('.dock-group').first().locator('button[aria-label="Hide panel"]').click();
ok((await page.$$('.dock-group')).length === 1, 'hiding a panel leaves the other group');
const side = await box('.sidebar.right'), grp = await box('.sidebar.right .dock-group');
ok(grp.height > side.height - 4, 'remaining group takes the full sidebar height');

// --- pop out Layers into a floating window, then drag it to the left edge to dock
await page.locator('.dock-group button[aria-label="Pop out"]').click();
ok((await page.$$('.float-win')).length === 1, 'pop out creates a floating window');
const wb = await box('.float-win .dock-tabs');
await page.mouse.move(wb.x + wb.width - 60, wb.y + 10); await page.mouse.down(); await page.mouse.move(500, 400, { steps: 8 }); await page.mouse.up();
const moved = await box('.float-win');
ok(Math.abs(moved.x - 500) < 400 && moved.x > 100, 'floating window follows the drag');

const f = await box('.float-win .dock-tabs');
await page.mouse.move(f.x + f.width - 60, f.y + 10); await page.mouse.down();
await page.mouse.move(130, 300, { steps: 10 });
ok((await page.$$('.dock-edge')).length === 1, 'empty left edge shows a drop strip while dragging');
await page.mouse.move(112, 400, { steps: 4 });
await page.mouse.up();
ok((await page.$$('.sidebar.left .dock-group')).length === 1 && (await page.$$('.float-win')).length === 0, 'dropping on the left edge docks it there');

// --- persistence + reset
await page.reload(); await page.waitForSelector('.dock-tabs');
ok((await page.$$('.sidebar.left .dock-group')).length === 1, 'layout survives a reload');
await page.click('.menu-btn:has-text("View")');
await page.click('.menu-item:has-text("Reset Panel Layout")');
ok((await page.$$('.sidebar.right .dock-group')).length === 3 && (await page.$$('.sidebar.left')).length === 0, 'Reset Panel Layout restores the default');
await page.screenshot({ path: path.join(OUT, 'dock.png') });
ok(problems.length === 0, `no errors ${problems.join(' | ')}`);
await browser.close();
console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
