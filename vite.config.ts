import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { createHash } from 'node:crypto';

// base './' lets the same build run from a web server, from file:// and inside Electron.
// Strict CSP for production builds only (the dev server needs inline scripts for hot reload).
//
// The production build is ONE self-contained index.html (script and styles inlined). Browsers refuse to load
// module scripts and stylesheets from file:// (CORS), which showed up as a blank white page when the file was
// double-clicked on Windows. Inline code has no such restriction. The CSP allows exactly that script by hash.
const singleFile = {
  name: 'single-file-csp',
  apply: 'build' as const,
  enforce: 'post' as const,
  generateBundle(_: unknown, bundle: Record<string, { type: string; fileName: string; code?: string; source?: string | Uint8Array; isEntry?: boolean }>) {
    const html = Object.values(bundle).find((f) => f.type === 'asset' && f.fileName === 'index.html');
    const js = Object.values(bundle).find((f) => f.type === 'chunk' && f.isEntry);
    if (!html || !js || typeof html.source !== 'string' || !js.code) return;
    const css = Object.values(bundle).filter((f) => f.type === 'asset' && f.fileName.endsWith('.css'));
    const code = js.code.replace(/\/\/# sourceMappingURL=.*$/m, '').replace(/<\/script/gi, '<\\/script');
    const hash = createHash('sha256').update(code).digest('base64');
    let out = html.source
      .replace(/<script type="module"[^>]*src="[^"]*"[^>]*><\/script>\s*/, '')
      .replace(/<link rel="stylesheet"[^>]*>\s*/g, '')
      .replace(/<link rel="modulepreload"[^>]*>\s*/g, '');
    const styles = css.map((c) => `<style>${String(c.source)}</style>`).join('\n');
    out = out
      .replace('<head>', () => `<head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'sha256-${hash}'; connect-src 'self' data: blob: https://api.github.com; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'" />`)
      .replace('</head>', () => `${styles}\n  </head>`)
      .replace('</body>', () => `<script type="module">${code}</script>\n  </body>`);
    html.source = out;
    for (const f of [js, ...css]) delete bundle[f.fileName];
    for (const k of Object.keys(bundle)) if (k.endsWith('.map')) delete bundle[k];
  },
};

import { readFileSync } from 'node:fs';
const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version as string;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  base: './',
  plugins: [preact(), singleFile],
  build: { target: 'es2022', sourcemap: false, cssCodeSplit: false, modulePreload: false, rollupOptions: { output: { inlineDynamicImports: true } } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
