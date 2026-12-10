import { perf } from '../core/perf';
import type { MapDoc } from '../core/types';
import type { AssetLibrary } from '../assets/library';
import { levelCount, levelDoc, levelName } from '../core/levels';
import type { ScenePass } from '../render/scene';
import { writeZip } from '../core/zip';
import { preloadMasks } from '../render/masks';
import { allGroups } from '../core/groups';
import { exportProblem, exportSize, renderToCanvas, safeName } from './export';
import { FORMAT_INFO, encodeImage, type ImageFormat } from './image';
import { buildUvtt } from './uvtt';
import { buildFoundryScene } from './foundry';
import { encodeGif } from './gif';
import { buildPdf, PAPER, printGrid, type PdfPage } from './pdf';
import { recordWebm } from './video';

export type ExportKind = 'image' | 'gif' | 'webm' | 'pdf' | 'uvtt' | 'foundry' | 'bundle';

export interface ExportSettings {
  kind: ExportKind;
  level: number;               // -1 = all levels
  ppi: number; grid: boolean; lighting: boolean; labels: boolean;
  image: ImageFormat; quality: number; maxMB: number;
  passes: string[];            // 'full' | 'base' | 'lightmap' | 'effects' | 'labels' | 'grid' | 'group:<name>'
  fps: number; seconds: number; flicker: number;
  paper: string; landscape: boolean; margin: number; ips: number; dpi: number;
  foundryPath: string;
  bundleUvtt: boolean; bundleFoundry: boolean; bundlePdf: boolean;
}

export const DEFAULT_EXPORT: ExportSettings = {
  kind: 'image', level: 0, ppi: 70, grid: false, lighting: true, labels: true,
  image: 'png', quality: 0.9, maxMB: 0, passes: ['full'],
  fps: 10, seconds: 3, flicker: 0.12,
  paper: 'letter', landscape: false, margin: 0.5, ips: 1, dpi: 150,
  foundryPath: '', bundleUvtt: true, bundleFoundry: false, bundlePdf: false,
};

export interface OutFile { name: string; blob: Blob; label: string; ext: string }

export const PASS_LABEL: Record<string, string> = {
  full: 'Finished map', base: 'Art only (no lighting, effects or labels)', lightmap: 'Light map (multiply over the art)',
  effects: 'Effects only (transparent)', labels: 'Labels only (transparent)', grid: 'Grid only (transparent)',
};
export const passLabel = (p: string) => PASS_LABEL[p] ?? `Layer group: ${p.replace(/^group:/, '')}`;
const toPass = (p: string): ScenePass => (p.startsWith('group:') ? { group: p.slice(6) } : (p as ScenePass));
const passSuffix = (p: string) => (p === 'full' ? '' : `_${safeName(p.replace(/^group:/, ''))}`);

export function groupsOf(doc: MapDoc): string[] {
  return allGroups(doc.layers);
}

export const maxAnimPixels = () => perf.caps.animPixels; // frames × width × height, to keep memory sane

export function frameCount(s: ExportSettings) { return Math.max(2, Math.round(s.fps * s.seconds)); }

/** Why these settings cannot be exported, or null. */
export function settingsProblem(doc: MapDoc, s: ExportSettings): string | null {
  if (s.kind === 'pdf') {
    const g = printGrid(doc.cols, doc.rows, s);
    if (s.ips < 0.25 || s.ips > 4) return 'Inches per square must be between 0.25 and 4.';
    if (s.margin < 0 || s.margin > 2) return 'Margin must be between 0 and 2 inches.';
    return exportProblem(doc, Math.round(s.dpi * s.ips)) ?? (g.pagesX * g.pagesY > 400 ? 'That would be more than 400 pages.' : null);
  }
  const p = exportProblem(doc, s.ppi);
  if (p) return p;
  if (s.kind === 'gif' || s.kind === 'webm') {
    const { w, h } = exportSize(doc, s.ppi);
    if (frameCount(s) * w * h > maxAnimPixels()) return `${frameCount(s)} frames of ${w}×${h}px is too much memory. Lower the pixels per square, length or frame rate.`;
  }
  if ((s.kind === 'image' || s.kind === 'bundle') && !s.passes.length) return 'Choose at least one layer to export.';
  return null;
}

type Progress = (msg: string) => void;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

async function imageFiles(ld: MapDoc, assets: AssetLibrary, s: ExportSettings, stem: string, dir: string, say: Progress): Promise<OutFile[]> {
  const out: OutFile[] = [];
  const info = FORMAT_INFO[s.image];
  for (const p of s.passes) {
    say(`Rendering ${passLabel(p).toLowerCase()}…`); await tick();
    const canvas = renderToCanvas(ld, assets, { ppi: s.ppi, grid: s.grid, lighting: s.lighting, labels: s.labels, pass: toPass(p) });
    const e = await encodeImage(canvas, s.image, s.quality, s.maxMB * 1024 * 1024);
    out.push({ name: `${dir}${stem}${passSuffix(p)}_${e.width}x${e.height}.${info.ext}`, blob: e.blob, label: `${info.label} image`, ext: info.ext });
  }
  return out;
}

async function animatedFrames(ld: MapDoc, assets: AssetLibrary, s: ExportSettings, say: Progress): Promise<HTMLCanvasElement[]> {
  const n = frameCount(s), frames: HTMLCanvasElement[] = [];
  for (let k = 0; k < n; k++) {
    say(`Rendering frame ${k + 1} of ${n}…`); await tick();
    // Frame k shows cycle k/n; frame n would equal frame 0, so playing frames 0..n-1 on repeat has no seam.
    frames.push(renderToCanvas(ld, assets, { ppi: s.ppi, grid: s.grid, lighting: s.lighting, labels: s.labels, cycle: k / n, flicker: s.flicker, live: true }));
  }
  return frames;
}

async function pdfFile(ld: MapDoc, assets: AssetLibrary, s: ExportSettings, stem: string, dir: string, say: Progress): Promise<OutFile> {
  const ppi = Math.round(s.dpi * s.ips);
  say('Rendering map…'); await tick();
  const full = renderToCanvas(ld, assets, { ppi, grid: s.grid, lighting: s.lighting, labels: s.labels });
  const lay = printGrid(ld.cols, ld.rows, s);
  const pageW = lay.pageWIn * 72, pageH = lay.pageHIn * 72;
  const pages: PdfPage[] = [];
  const total = lay.pagesX * lay.pagesY;
  for (let py = 0; py < lay.pagesY; py++) for (let px = 0; px < lay.pagesX; px++) {
    const sx = px * lay.sqW, sy = py * lay.sqH;
    const cw = Math.min(lay.sqW, ld.cols - sx), ch = Math.min(lay.sqH, ld.rows - sy);
    say(`Page ${pages.length + 1} of ${total}…`); await tick();
    const tile = document.createElement('canvas');
    tile.width = Math.round(cw * ppi); tile.height = Math.round(ch * ppi);
    tile.getContext('2d')!.drawImage(full, Math.round(sx * ppi), Math.round(sy * ppi), tile.width, tile.height, 0, 0, tile.width, tile.height);
    const jpeg = new Uint8Array(await (await new Promise<Blob>((r, j) => tile.toBlob((b) => (b ? r(b) : j(new Error('Could not encode page'))), 'image/jpeg', 0.92))).arrayBuffer());
    const w = cw * s.ips * 72, h = ch * s.ips * 72;
    pages.push({
      jpeg, pxW: tile.width, pxH: tile.height, w, h, x: s.margin * 72, y: pageH - s.margin * 72 - h,
      marks: total > 1, label: `${ld.title}  ·  page ${pages.length + 1} of ${total}${total > 1 ? `  ·  column ${px + 1}, row ${py + 1}` : ''}  ·  1 square = ${s.ips} in`,
    });
  }
  void PAPER;
  return { name: `${dir}${stem}_print.pdf`, blob: buildPdf(pages, pageW, pageH, ld.title), label: 'PDF', ext: 'pdf' };
}

/** Renders everything the settings ask for. Several files are returned when levels or passes multiply. */
export async function buildExport(doc: MapDoc, assets: AssetLibrary, s: ExportSettings, levels: number[], say: Progress): Promise<OutFile[]> {
  const out: OutFile[] = [];
  say('Loading art…');
  await assets.preloadFor(JSON.stringify(doc)); // imported art loads on demand; exporting draws synchronously
  await preloadMasks(doc);
  const multi = levelCount(doc) > 1;
  for (const i of levels) {
    const ld = levelDoc(doc, i);
    const stem = safeName(ld.title) + (multi ? `_${safeName(levelName(doc, i))}` : '');
    const dir = s.kind === 'bundle' ? `${safeName(doc.title)}/${multi ? safeName(levelName(doc, i)) + '/' : ''}` : '';
    const info = FORMAT_INFO[s.image];
    switch (s.kind) {
      case 'image': out.push(...await imageFiles(ld, assets, s, stem, dir, say)); break;
      case 'gif': case 'webm': {
        const frames = await animatedFrames(ld, assets, s, say);
        const w = frames[0].width, h = frames[0].height;
        if (s.kind === 'gif') {
          say('Encoding GIF…'); await tick();
          const data = frames.map((c) => ({ data: c.getContext('2d')!.getImageData(0, 0, w, h).data }));
          out.push({ name: `${stem}_${w}x${h}.gif`, blob: encodeGif(data, w, h, Math.round(100 / s.fps)), label: 'Animated GIF', ext: 'gif' });
        } else {
          say('Recording video (real time)…'); await tick();
          const blob = await recordWebm(frames, s.fps);
          if (!blob) throw new Error('This browser cannot record WebM video. Use the GIF export instead.');
          out.push({ name: `${stem}_${w}x${h}.webm`, blob, label: 'WebM video', ext: 'webm' });
        }
        break;
      }
      case 'pdf': out.push(await pdfFile(ld, assets, s, stem, dir, say)); break;
      case 'uvtt': case 'foundry': case 'bundle': {
        const wantsUvtt = s.kind === 'uvtt' || (s.kind === 'bundle' && s.bundleUvtt);
        const wantsFoundry = s.kind === 'foundry' || (s.kind === 'bundle' && s.bundleFoundry);
        if (s.kind === 'bundle') out.push(...await imageFiles(ld, assets, s, stem, dir, say));
        if (wantsUvtt || wantsFoundry) {
          say('Rendering map…'); await tick();
          const canvas = renderToCanvas(ld, assets, { ppi: s.ppi, grid: s.grid, lighting: s.lighting, labels: s.labels });
          if (wantsUvtt) {
            const b64 = canvas.toDataURL('image/png').split(',')[1];
            out.push({ name: `${dir}${stem}.dd2vtt`, blob: new Blob([JSON.stringify(buildUvtt(ld, assets, s.ppi, b64, s.lighting))], { type: 'application/json' }), label: 'Universal VTT', ext: 'dd2vtt' });
          }
          if (wantsFoundry) {
            const fmt: ImageFormat = s.image === 'png' ? 'webp' : s.image;
            const e = await encodeImage(canvas, fmt, s.quality, s.maxMB * 1024 * 1024);
            const file = `${stem}.${FORMAT_INFO[fmt].ext}`;
            const path = (s.foundryPath.trim() || `maps/${file}`).replace(/\/+$/, '').replace(/^\//, '');
            const scene = buildFoundryScene(ld, assets, { imagePath: path, ppi: s.ppi * (e.width / canvas.width), bakedLighting: s.lighting });
            out.push({ name: `${dir}${stem}_foundry_scene.json`, blob: new Blob([JSON.stringify(scene, null, 1)], { type: 'application/json' }), label: 'Foundry scene', ext: 'json' });
            out.push({ name: `${dir}${file}`, blob: e.blob, label: `${FORMAT_INFO[fmt].label} image`, ext: FORMAT_INFO[fmt].ext });
          }
        }
        if (s.kind === 'bundle' && s.bundlePdf) out.push(await pdfFile(ld, assets, s, stem, dir, say));
        void info;
        break;
      }
    }
  }
  return out;
}

/** One file as-is, or everything in a single ZIP. */
export async function packOutputs(files: OutFile[], zipName: string): Promise<OutFile> {
  if (files.length === 1) return files[0];
  const entries = await Promise.all(files.map(async (f) => ({ path: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })));
  return { name: `${zipName}.zip`, blob: await writeZip(entries), label: 'ZIP archive', ext: 'zip' };
}
