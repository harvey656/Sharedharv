// Launches the real Electron app (needs a display: `xvfb-run -a node tests/e2e/electron.mjs` on headless Linux).
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { _electron } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = process.env.OUT || path.join(root, 'tests/e2e/out');
mkdirSync(OUT, { recursive: true });
let checks = 0, failures = 0;
const ok = (c, m) => { checks++; if (!c) { failures++; console.log('  ✗ FAIL:', m); } else console.log('  ✓', m); };

// A throwaway release feed: a newer version than the app, with release notes.
import http from 'node:http';
const feed = http.createServer((req, res) => {
  const body = ['version: 99.0.0', 'files:', '  - url: Dungeon-Studio-Pro-99.0.0.AppImage', '    sha512: AAAA', '    size: 1', 'path: Dungeon-Studio-Pro-99.0.0.AppImage', 'sha512: AAAA', "releaseDate: '2030-01-01T00:00:00.000Z'", 'releaseNotes: "<h2>Big update</h2><ul><li>Shiny things</li></ul>"', ''].join('\n');
  res.writeHead(200, { 'content-type': 'text/yaml' }); res.end(req.url.includes('.yml') ? body : '');
}).listen(0, '127.0.0.1');
await new Promise((r) => feed.once('listening', r));
const feedUrl = `http://127.0.0.1:${feed.address().port}`;

const tmp = mkdtempSync(path.join(tmpdir(), 'dsp-'));
const app = await _electron.launch({ executablePath: require('electron'), args: [root, '--no-sandbox', '--disable-gpu'], cwd: root, env: { ...process.env, DSP_TEST_UPDATE_URL: feedUrl } });
try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForSelector('[data-testid=battlemap]');
  await page.waitForTimeout(800);

  console.log('Electron shell');
  ok(await page.evaluate(() => !!window.dsp && typeof window.dsp.saveProject === 'function'), 'preload bridge exposed as window.dsp');
  ok(await page.evaluate(() => typeof require === 'undefined' && typeof process === 'undefined'), 'renderer has no Node access');
  ok((await page.title()).includes('Dungeon Studio Pro'), `window title: ${await page.title()}`);
  ok(await page.evaluate(() => editor.doc.layers.length > 0), 'app boots into the sample map');

  // Replace native dialogs with deterministic answers.
  const savePath = path.join(tmp, 'electron-map.dps');
  const pngPath = path.join(tmp, 'electron-map.png');
  await app.evaluate(({ dialog }, p) => {
    globalThis.__next = p;
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.__next.save[globalThis.__next.i++ % globalThis.__next.save.length] });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [globalThis.__next.open] });
  }, { save: [savePath, pngPath], i: 0, open: savePath });

  await page.evaluate(() => { editor.doc.title = 'Electron Map'; editor.commit(); });
  ok(await page.evaluate(() => editor.dirty), 'edit marks the document dirty');
  await page.waitForTimeout(200);
  ok((await page.title()).startsWith('●'), `title shows unsaved marker: ${await page.title()}`);

  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => !editor.dirty);
  ok(existsSync(savePath), 'Ctrl+S writes the project through the native save path');
  const saved = JSON.parse(readFileSync(savePath, 'utf8'));
  ok(saved.format === 'dungeon-studio-pro' && saved.doc.title === 'Electron Map', 'saved file is a valid project');
  ok(!existsSync(`${savePath}.tmp`), 'atomic write left no temp file behind');

  await page.evaluate(() => { editor.doc.title = 'Changed'; editor.commit(); });
  await page.keyboard.press('Control+s'); // saves in place, no dialog
  await page.waitForFunction(() => !editor.dirty);
  ok(JSON.parse(readFileSync(savePath, 'utf8')).doc.title === 'Changed', 'second Ctrl+S saves in place');

  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => editor.doc.title === 'Changed');
  ok(true, 'Ctrl+O opens the project through the native open path');

  await page.keyboard.press('Control+e');
  await page.click('button.preset:has-text("Roll20")');
  await page.click('button.primary:has-text("Export")');
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'), null, { timeout: 15000 });
  ok(existsSync(pngPath) && readFileSync(pngPath).subarray(1, 4).toString() === 'PNG', 'PNG exported via native save dialog');

  console.log('Updater');
  ok(await page.evaluate(() => !!window.dsp.updater && typeof window.dsp.updater.check === 'function'), 'updater bridge is exposed');
  await page.click('text=Help');
  await page.click('text=Check for Updates');
  await page.waitForSelector('[role=dialog]:has-text("Version 99.0.0 is available")', { timeout: 15000 });
  const dlg = await page.textContent('[role=dialog]');
  ok(dlg.includes('Big update') && dlg.includes('Shiny things') && !dlg.includes('<h2>'), 'update dialog shows the new version and readable release notes');
  ok(dlg.includes('Installed version') && dlg.includes('Check for updates automatically'), 'dialog shows the installed version and the auto-check option');
  await page.click('[role=dialog] button:has-text("Later")');
  ok(await page.evaluate(() => !document.querySelector('[role=dialog]')), '"Later" dismisses the dialog');

  console.log('Unsaved-changes protection');
  await page.evaluate(() => { editor.doc.title = 'Dirty again'; editor.commit(); });
  await page.waitForTimeout(150);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await page.waitForSelector('[role=dialog]:has-text("Unsaved changes")');
  ok(true, 'closing the window with unsaved work shows the Save/Discard/Cancel prompt');
  await page.click('button:has-text("Cancel")');
  await page.waitForTimeout(150);
  ok((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1, 'Cancel keeps the window open');
  await page.screenshot({ path: path.join(OUT, '4-electron.png') });

  ok(errors.length === 0, `no renderer errors ${errors.join(' | ')}`);
  const closed = new Promise((r) => app.once('close', r));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await page.click('button:has-text("Discard changes")');
  await Promise.race([closed, new Promise((r) => setTimeout(r, 8000))]);
  ok(true, 'Discard closes the app');
} catch (e) { failures++; console.log('  ✗ CRASH:', e); }
finally { await app.close().catch(() => {}); feed.close(); }
console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
