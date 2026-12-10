// Diagnostics: off by default and free; once on it records frames, phases, slow elements, errors, and builds a report.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'tests/e2e/out'); mkdirSync(OUT, { recursive: true });
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1480, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href);
await page.waitForFunction(() => !!window.editor && window.__viewport);

ok(!(await page.$('.diag-hud')), 'overlay hidden by default');
await page.click('.menubar >> text=Help');
await page.click('text=Diagnostics…');
await page.waitForSelector('.modal');
ok(await page.isVisible('text=Off. Turn on'), 'dialog explains it is off');
await page.check('label:has-text("Record diagnostics") input');
await page.check('label:has-text("Show overlay") input');
await page.evaluate(() => { for (let i = 0; i < 6; i++) window.__viewport.paint(); window.editor.commit(); });
await page.waitForSelector('.diag-grid');
ok(await page.isVisible('.diag-stat:has-text("Frame avg")'), 'frame stats shown');
await page.waitForSelector('.diag-row:has-text("commit")');
ok((await page.$$('.diag-stat')).length > 10, 'render phases shown');
ok(await page.isVisible('.diag-row:has-text("commit")'), 'timed operations listed');
const rep = await page.evaluate(async () => { window.dispatchEvent(new ErrorEvent('error', { message: 'test boom' })); return null; });
await page.waitForTimeout(700);
ok(await page.isVisible('.diag-line.error:has-text("test boom")'), 'errors are captured in the log');
await page.screenshot({ path: path.join(OUT, 'diag.png') });
await page.keyboard.press('Escape');
ok(!!(await page.$('.diag-hud')), 'overlay shows after closing');
{
  const g = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); const h = r('.diag-hud'), t = r('.toolbar'), s = r('.statusbar'); return { hl: h.left, hb: h.bottom, tr: t.right, st: s.top, tw: t.width }; });
  ok(g.hl >= g.tr + 4 && g.hb <= g.st - 4, `overlay sits inside the map, clear of the toolbar and status bar (left ${Math.round(g.hl)} vs ${Math.round(g.tr)}, bottom ${Math.round(g.hb)} vs ${Math.round(g.st)})`);
  ok(g.tw <= 90, `tool strip is slimmer (${Math.round(g.tw)}px)`);
}
await page.reload();
await page.waitForFunction(() => !!window.editor);
ok(!!(await page.$('.diag-hud')), 'setting persists across reload');
ok(errs.length === 0, 'no page errors ' + errs.join('|'));
await browser.close();
process.exit(failures ? 1 : 0);
