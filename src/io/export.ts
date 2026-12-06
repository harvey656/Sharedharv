import type { MapDoc } from '../core/types';
import type { AssetLibrary } from '../assets/library';
import { renderScene, type ScenePass } from '../render/scene';

import { perf } from '../core/perf';

export const MAX_SIDE = 16384;
export const MAX_AREA = 200_000_000;

export interface ExportOptions {
  ppi: number; grid: boolean; lighting: boolean; labels?: boolean;
  pass?: ScenePass; cycle?: number; flicker?: number; live?: boolean;
}

export function exportSize(doc: MapDoc, ppi: number) {
  return { w: Math.round(doc.cols * ppi), h: Math.round(doc.rows * ppi) };
}

/** Returns an error message if the image would exceed what browsers can allocate. */
export function exportProblem(doc: MapDoc, ppi: number): string | null {
  const { w, h } = exportSize(doc, ppi);
  if (!(ppi >= 10)) return 'Pixels per square must be at least 10.';
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_AREA) return `${w}×${h}px is too large to render. Lower the pixels per square.`;
  const c = perf.caps;
  if (w > c.exportSide || h > c.exportSide || w * h > c.exportArea) {
    const safe = Math.max(10, Math.floor(Math.min(c.exportSide / doc.cols, c.exportSide / doc.rows, Math.sqrt(c.exportArea / (doc.cols * doc.rows)))));
    return `${w}×${h}px is too large for this device (${perf.resolved} performance profile). Use ${safe} pixels per square or less, or raise the profile in View ▸ Performance.`;
  }
  return null;
}

export function renderToCanvas(doc: MapDoc, assets: AssetLibrary, o: ExportOptions): HTMLCanvasElement {
  const problem = exportProblem(doc, o.ppi);
  if (problem) throw new Error(problem);
  const { w, h } = exportSize(doc, o.ppi);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const k = o.ppi / doc.gridSize;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  renderScene(ctx, doc, assets, { showGrid: o.grid, showLighting: o.lighting, backdrop: false, live: o.live ?? false, labels: o.labels === false ? 'none' : 'public', pass: o.pass, cycle: o.cycle, flicker: o.flicker });
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode image.'))), type));
}

export const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_').slice(0, 80) || 'battlemap';
