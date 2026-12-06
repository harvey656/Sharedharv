import type { Asset } from './asset';
import { mulberry32 } from './rng';
import type { Pt } from '../core/types';
import { FX_PRESETS, type SpriteShape } from '../core/fx-presets';

type Ctx = CanvasRenderingContext2D;

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: false })!];
}

/** Adds per-pixel luminance grain. Because it is per-pixel it tiles perfectly. */
function grain(c: HTMLCanvasElement, rng: () => number, amount: number) {
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Runs `fn` at (x,y) plus the wrapped copies needed so a feature crossing an edge still tiles. */
function wrapped(s: number, x: number, y: number, r: number, fn: (x: number, y: number) => void) {
  const xs = [x], ys = [y];
  if (x - r < 0) xs.push(x + s);
  if (x + r > s) xs.push(x - s);
  if (y - r < 0) ys.push(y + s);
  if (y + r > s) ys.push(y - s);
  for (const px of xs) for (const py of ys) fn(px, py);
}

function tile(seed: number, size: number, draw: (c: Ctx, s: number, rng: () => number) => void, grainAmt = 10): HTMLCanvasElement {
  const [c, ctx] = canvas(size, size);
  const rng = mulberry32(seed);
  draw(ctx, size, rng);
  if (grainAmt) grain(c, rng, grainAmt);
  return c;
}

function thumb(img: HTMLCanvasElement, size = 72): string {
  const [c, ctx] = canvas(size, size);
  const k = Math.min(size / img.width, size / img.height, 1);
  const w = img.width * k, h = img.height * k;
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  return c.toDataURL();
}

/** Rows of irregular blocks that always sum to exactly one tile width (so the texture tiles). */
function masonry(c: Ctx, s: number, rng: () => number, rows: number, base: [number, number, number], vary: number, mortar: string, bevel: boolean) {
  const rh = s / rows;
  c.fillStyle = mortar;
  c.fillRect(0, 0, s, s);
  for (let r = 0; r < rows; r++) {
    const n = 2 + Math.floor(rng() * 2);
    const cuts: number[] = [];
    for (let i = 0; i < n; i++) cuts.push(rng() * 0.6 + 0.7);
    const total = cuts.reduce((a, b) => a + b, 0);
    let x = (rng() * 0.5) * (s / n);
    for (let i = 0; i < n; i++) {
      const bw = (cuts[i] / total) * s;
      const shade = (rng() - 0.5) * vary;
      c.fillStyle = `rgb(${base[0] + shade},${base[1] + shade},${base[2] + shade * 1.1})`;
      for (const ox of [0, -s, s]) {
        const px = x + ox;
        if (px > s || px + bw < 0) continue;
        c.fillRect(px + 2, r * rh + 2, bw - 4, rh - 4);
        if (bevel) {
          c.strokeStyle = 'rgba(255,255,255,0.08)';
          c.lineWidth = 1.5;
          c.strokeRect(px + 3.5, r * rh + 3.5, bw - 7, rh - 7);
          c.strokeStyle = 'rgba(0,0,0,0.25)';
          c.beginPath(); c.moveTo(px + 2, r * rh + rh - 2.5); c.lineTo(px + bw - 2, r * rh + rh - 2.5); c.stroke();
        }
      }
      x += bw;
    }
  }
}

export function buildTileTextures(): { id: string; name: string; folder: string; category: 'tiles' | 'walls'; canvas: HTMLCanvasElement }[] {
  const S = 140;
  const out: { id: string; name: string; folder: string; category: 'tiles' | 'walls'; canvas: HTMLCanvasElement }[] = [];
  const add = (id: string, name: string, folder: string, category: 'tiles' | 'walls', canvas: HTMLCanvasElement) =>
    out.push({ id, name, folder, category, canvas });

  add('tile_cobble', 'Dungeon Flagstone', 'Core Dungeon Floors', 'tiles',
    tile(11, S, (c, s, rng) => masonry(c, s, rng, 4, [66, 69, 76], 18, '#1b1d20', true), 9));
  add('tile_wood', 'Tavern Oak Planks', 'Core Dungeon Floors', 'tiles',
    tile(12, S, (c, s, rng) => {
      const rows = 5, ph = s / rows;
      for (let i = 0; i < rows; i++) {
        const sh = (rng() - 0.5) * 22;
        c.fillStyle = `rgb(${102 + sh},${66 + sh * 0.7},${38 + sh * 0.5})`;
        c.fillRect(0, i * ph, s, ph);
        c.strokeStyle = 'rgba(255, 200, 140, 0.10)';
        c.lineWidth = 1;
        for (let g = 0; g < 3; g++) {
          const gy = i * ph + ph * (0.2 + g * 0.3);
          c.beginPath(); c.moveTo(0, gy); c.bezierCurveTo(s * 0.3, gy + (rng() - 0.5) * 4, s * 0.7, gy + (rng() - 0.5) * 4, s, gy); c.stroke();
        }
        c.strokeStyle = '#2b190c'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(0, i * ph); c.lineTo(s, i * ph); c.stroke();
        const jx = (i * 47 + 35) % s;
        c.beginPath(); c.moveTo(jx, i * ph); c.lineTo(jx, (i + 1) * ph); c.stroke();
        c.fillStyle = '#2b190c';
        for (const nx of [jx + 6, jx - 6]) { c.beginPath(); c.arc((nx + s) % s, i * ph + ph / 2, 1.3, 0, 7); c.fill(); }
      }
    }, 8));
  add('tile_marble', 'Sanctum Marble', 'Core Dungeon Floors', 'tiles',
    tile(13, S, (c, s, rng) => {
      const h = s / 2;
      for (let r = 0; r < 2; r++) for (let col = 0; col < 2; col++) {
        const light = (r + col) % 2 === 0;
        c.fillStyle = light ? '#d6d4cc' : '#2f333e';
        c.fillRect(col * h, r * h, h, h);
        c.strokeStyle = light ? 'rgba(90,90,110,0.35)' : 'rgba(170,180,210,0.28)';
        c.lineWidth = 1;
        for (let v = 0; v < 3; v++) {
          c.beginPath();
          const x0 = col * h + rng() * h, y0 = r * h;
          c.moveTo(x0, y0);
          c.bezierCurveTo(x0 + (rng() - 0.5) * 30, y0 + h * 0.3, x0 + (rng() - 0.5) * 30, y0 + h * 0.6, x0 + (rng() - 0.5) * 24, y0 + h);
          c.stroke();
        }
      }
      c.strokeStyle = '#555a68'; c.lineWidth = 2;
      c.strokeRect(1, 1, s - 2, s - 2);
      c.beginPath(); c.moveTo(h, 0); c.lineTo(h, s); c.moveTo(0, h); c.lineTo(s, h); c.stroke();
    }, 6));
  add('tile_grass', 'Forest Grass', 'Wilderness & Caverns', 'tiles',
    tile(14, S, (c, s, rng) => {
      c.fillStyle = '#2f5030'; c.fillRect(0, 0, s, s);
      const cols = ['#254724', '#3a6b37', '#44763f', '#2b5229'];
      for (let i = 0; i < 520; i++) {
        const x = rng() * s, y = rng() * s;
        c.strokeStyle = cols[i % cols.length]; c.lineWidth = 1.4;
        wrapped(s, x, y, 7, (px, py) => { c.beginPath(); c.moveTo(px, py); c.lineTo(px + (rng() - 0.5) * 5, py - 4 - rng() * 5); c.stroke(); });
      }
    }, 7));
  add('tile_dirt', 'Cavern Earth', 'Wilderness & Caverns', 'tiles',
    tile(15, S, (c, s, rng) => {
      c.fillStyle = '#4c3d2d'; c.fillRect(0, 0, s, s);
      for (let i = 0; i < 160; i++) {
        const x = rng() * s, y = rng() * s, r = 1.5 + rng() * 5;
        c.fillStyle = rng() > 0.5 ? '#3b2e21' : '#5f4b39';
        wrapped(s, x, y, r, (px, py) => { c.beginPath(); c.ellipse(px, py, r, r * (0.6 + rng() * 0.4), rng() * 3, 0, 7); c.fill(); });
      }
    }, 14));
  add('tile_water', 'Deep Canal Water', 'Wilderness & Caverns', 'tiles',
    tile(16, S, (c, s) => {
      c.fillStyle = '#1b4965'; c.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 28) {
        for (const yy of [y + 14, y + 14 - s]) {
          c.strokeStyle = 'rgba(140, 215, 255, 0.24)'; c.lineWidth = 2;
          c.beginPath(); c.moveTo(0, yy); c.bezierCurveTo(s * 0.3, yy - 8, s * 0.7, yy + 8, s, yy); c.stroke();
        }
      }
    }, 5));
  add('tile_lava', 'Magma Fissure', 'Wilderness & Caverns', 'tiles',
    tile(17, S, (c, s, rng) => {
      c.fillStyle = '#6e1a1a'; c.fillRect(0, 0, s, s);
      for (let i = 0; i < 34; i++) {
        const x = rng() * s, y = rng() * s, r = 4 + rng() * 11;
        wrapped(s, x, y, r + 4, (px, py) => {
          const g = c.createRadialGradient(px, py, 1, px, py, r + 4);
          g.addColorStop(0, '#fde047'); g.addColorStop(0.45, '#ea580c'); g.addColorStop(1, 'rgba(127,29,29,0)');
          c.fillStyle = g; c.beginPath(); c.arc(px, py, r + 4, 0, 7); c.fill();
        });
      }
    }, 6));
  add('tile_grate', 'Iron Grate', 'Core Dungeon Floors', 'tiles',
    (() => {
      const [cv, c] = canvas(S, S);
      c.strokeStyle = '#2a2d33'; c.lineWidth = 7; c.lineCap = 'round';
      for (let i = 0; i < 4; i++) { const p = 17.5 + i * 35; c.beginPath(); c.moveTo(p, 0); c.lineTo(p, S); c.stroke(); c.beginPath(); c.moveTo(0, p); c.lineTo(S, p); c.stroke(); }
      c.strokeStyle = '#6b7079'; c.lineWidth = 2;
      for (let i = 0; i < 4; i++) { const p = 17.5 + i * 35; c.beginPath(); c.moveTo(p - 1.5, 0); c.lineTo(p - 1.5, S); c.stroke(); c.beginPath(); c.moveTo(0, p - 1.5); c.lineTo(S, p - 1.5); c.stroke(); }
      return cv;
    })());
  add('tile_sand', 'Desert Sand', 'Wilderness & Caverns', 'tiles',
    tile(18, S, (c, s, rng) => {
      c.fillStyle = '#c9a96a'; c.fillRect(0, 0, s, s);
      c.strokeStyle = 'rgba(120,85,40,0.22)'; c.lineWidth = 1.5;
      for (let y = 10; y < s; y += 20) {
        const o = rng() * 6;
        c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(s * 0.25, y - 5 - o, s * 0.75, y + 5 + o, s, y); c.stroke();
      }
    }, 16));
  add('tile_snow', 'Packed Snow', 'Wilderness & Caverns', 'tiles',
    tile(19, S, (c, s, rng) => {
      c.fillStyle = '#e3eaf2'; c.fillRect(0, 0, s, s);
      for (let i = 0; i < 90; i++) {
        const x = rng() * s, y = rng() * s, r = 2 + rng() * 9;
        c.fillStyle = rng() > 0.5 ? 'rgba(170,190,215,0.35)' : 'rgba(255,255,255,0.7)';
        wrapped(s, x, y, r, (px, py) => { c.beginPath(); c.arc(px, py, r, 0, 7); c.fill(); });
      }
    }, 8));
  add('tile_carpet', 'Crimson Carpet', 'Core Dungeon Floors', 'tiles',
    tile(20, S, (c, s) => {
      c.fillStyle = '#7a1f2b'; c.fillRect(0, 0, s, s);
      c.strokeStyle = '#d4a63a'; c.lineWidth = 3; c.strokeRect(10, 10, s - 20, s - 20);
      c.strokeStyle = 'rgba(212,166,58,0.5)'; c.lineWidth = 1.5; c.strokeRect(18, 18, s - 36, s - 36);
      c.fillStyle = '#d4a63a';
      c.beginPath(); c.moveTo(s / 2, 34); c.lineTo(s - 34, s / 2); c.lineTo(s / 2, s - 34); c.lineTo(34, s / 2); c.closePath(); c.fill();
      c.fillStyle = '#7a1f2b';
      c.beginPath(); c.moveTo(s / 2, 52); c.lineTo(s - 52, s / 2); c.lineTo(s / 2, s - 52); c.lineTo(52, s / 2); c.closePath(); c.fill();
    }, 12));
  add('tile_brick', 'Red Brick Paving', 'Core Dungeon Floors', 'tiles',
    tile(21, S, (c, s, rng) => {
      c.fillStyle = '#2a1d1a'; c.fillRect(0, 0, s, s);
      const rh = s / 7, bw = s / 4;
      for (let r = 0; r < 7; r++) for (let i = 0; i < 4; i++) {
        const sh = (rng() - 0.5) * 30;
        c.fillStyle = `rgb(${128 + sh},${64 + sh * 0.5},${52 + sh * 0.4})`;
        const x = i * bw + (r % 2 ? bw / 2 : 0);
        for (const ox of [0, -s]) c.fillRect(x + ox + 1.5, r * rh + 1.5, bw - 3, rh - 3);
      }
    }, 12));

  add('wall_stone', 'Fortress Masonry Wall', 'Core Structural Walls', 'walls',
    tile(31, S, (c, s, rng) => masonry(c, s, rng, 4, [48, 51, 58], 16, '#0e0f11', true), 8));
  add('wall_timber', 'Reinforced Timber Wall', 'Core Structural Walls', 'walls',
    tile(32, S, (c, s, rng) => {
      const n = 4, pw = s / n;
      for (let i = 0; i < n; i++) {
        const sh = (rng() - 0.5) * 14;
        c.fillStyle = `rgb(${62 + sh},${38 + sh * 0.6},${22 + sh * 0.4})`;
        c.fillRect(i * pw, 0, pw, s);
        c.strokeStyle = '#150c05'; c.lineWidth = 3; c.strokeRect(i * pw, 0, pw, s);
        c.strokeStyle = 'rgba(255,200,140,0.07)'; c.lineWidth = 1;
        for (let g = 1; g < 4; g++) { c.beginPath(); c.moveTo(i * pw + (g * pw) / 4, 0); c.lineTo(i * pw + (g * pw) / 4 + (rng() - 0.5) * 3, s); c.stroke(); }
      }
    }, 8));
  add('wall_brick', 'Castle Brickwork', 'Core Structural Walls', 'walls',
    tile(33, S, (c, s, rng) => {
      c.fillStyle = '#17110f'; c.fillRect(0, 0, s, s);
      const rh = s / 8, bw = s / 3;
      for (let r = 0; r < 8; r++) for (let i = 0; i < 3; i++) {
        const sh = (rng() - 0.5) * 20;
        c.fillStyle = `rgb(${96 + sh},${52 + sh * 0.5},${44 + sh * 0.4})`;
        const x = i * bw + (r % 2 ? bw / 2 : 0);
        for (const ox of [0, -s]) c.fillRect(x + ox + 1.5, r * rh + 1.5, bw - 3, rh - 3);
      }
    }, 10));
  add('wall_cave', 'Rough Cavern Rock', 'Core Structural Walls', 'walls',
    tile(34, S, (c, s, rng) => {
      c.fillStyle = '#2b2824'; c.fillRect(0, 0, s, s);
      for (let i = 0; i < 70; i++) {
        const x = rng() * s, y = rng() * s, r = 5 + rng() * 14;
        c.fillStyle = `rgba(${rng() > 0.5 ? '255,255,255' : '0,0,0'},${0.05 + rng() * 0.1})`;
        wrapped(s, x, y, r, (px, py) => { c.beginPath(); c.ellipse(px, py, r, r * 0.7, rng() * 3, 0, 7); c.fill(); });
      }
    }, 18));
  return out;
}

// ------------------------------------------------------------------ object stamps

interface ObjDef {
  id: string; name: string; folder: string; w: number; h: number; height: number; blocks: boolean;
  shape: 'rect' | 'circle' | 'custom'; contour?: Pt[]; isDoor?: boolean;
  draw: (c: Ctx, w: number, h: number) => void;
}

const disc = (c: Ctx, x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };

const OBJECTS: ObjDef[] = [
  { id: 'obj_table', name: 'Banquet Oak Table', folder: 'Tavern & Furniture', w: 130, h: 66, height: 3, blocks: true, shape: 'rect',
    draw: (c, w, h) => {
      c.fillStyle = '#6e4726'; c.strokeStyle = '#2b190b'; c.lineWidth = 3;
      c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 6); c.fill(); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(8, h * 0.35); c.lineTo(w - 8, h * 0.35); c.moveTo(8, h * 0.65); c.lineTo(w - 8, h * 0.65); c.stroke();
      c.fillStyle = '#d6d3c9'; disc(c, 32, h * 0.5, 9); disc(c, w - 32, h * 0.5, 9);
      c.fillStyle = '#eab308'; disc(c, 65, h * 0.3, 5);
    } },
  { id: 'obj_roundtable', name: 'Round Table', folder: 'Tavern & Furniture', w: 84, h: 84, height: 3, blocks: true, shape: 'circle',
    draw: (c, w, h) => {
      c.fillStyle = '#74492a'; c.strokeStyle = '#2b190b'; c.lineWidth = 3; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 4, 0, 7); c.fill(); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 1.5; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 14, 0, 7); c.stroke();
      c.fillStyle = '#e5e7eb'; disc(c, w / 2 - 14, h / 2, 6); disc(c, w / 2 + 14, h / 2 - 4, 6);
    } },
  { id: 'obj_chair', name: 'Wooden Chair', folder: 'Tavern & Furniture', w: 36, h: 36, height: 2.5, blocks: false, shape: 'circle',
    draw: (c, w, h) => {
      c.fillStyle = '#5a3a20'; c.strokeStyle = '#24140a'; c.lineWidth = 2;
      c.beginPath(); c.roundRect(5, 7, w - 10, h - 11, 4); c.fill(); c.stroke();
      c.fillStyle = '#7a502d'; c.fillRect(5, 3, w - 10, 6); c.strokeRect(5, 3, w - 10, 6);
    } },
  { id: 'obj_chest', name: 'Gilded Treasure Chest', folder: 'Tavern & Furniture', w: 52, h: 36, height: 2.5, blocks: true, shape: 'rect',
    draw: (c, w, h) => {
      c.fillStyle = '#78350f'; c.strokeStyle = '#1c0f06'; c.lineWidth = 2.5;
      c.fillRect(4, 4, w - 8, h - 8); c.strokeRect(4, 4, w - 8, h - 8);
      c.fillStyle = '#f59e0b'; c.fillRect(4, 4, 6, h - 8); c.fillRect(w - 10, 4, 6, h - 8); c.fillRect(w / 2 - 4, h / 2 - 5, 8, 10);
    } },
  { id: 'obj_barrel', name: 'Ale Barrel', folder: 'Tavern & Furniture', w: 42, h: 42, height: 3.5, blocks: true, shape: 'circle',
    draw: (c, w, h) => {
      c.fillStyle = '#6b4226'; c.strokeStyle = '#241409'; c.lineWidth = 2.5; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 4, 0, 7); c.fill(); c.stroke();
      c.strokeStyle = '#52525b'; c.lineWidth = 2; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 8, 0, 7); c.stroke();
    } },
  { id: 'obj_crate', name: 'Wooden Crate', folder: 'Tavern & Furniture', w: 44, h: 44, height: 3, blocks: true, shape: 'rect',
    draw: (c, w, h) => {
      c.fillStyle = '#8a6a3c'; c.strokeStyle = '#2f200e'; c.lineWidth = 2.5; c.fillRect(3, 3, w - 6, h - 6); c.strokeRect(3, 3, w - 6, h - 6);
      c.strokeStyle = '#4a3418'; c.lineWidth = 3; c.beginPath(); c.moveTo(6, 6); c.lineTo(w - 6, h - 6); c.moveTo(w - 6, 6); c.lineTo(6, h - 6); c.stroke();
    } },
  { id: 'obj_bed', name: 'Adventurer Bedroll / Bed', folder: 'Tavern & Furniture', w: 60, h: 90, height: 2, blocks: false, shape: 'rect',
    draw: (c, w, h) => {
      c.fillStyle = '#57361c'; c.strokeStyle = '#26160a'; c.lineWidth = 3; c.fillRect(4, 4, w - 8, h - 8); c.strokeRect(4, 4, w - 8, h - 8);
      c.fillStyle = '#e5e7eb'; c.fillRect(10, 10, w - 20, 18); c.fillStyle = '#991b1b'; c.fillRect(8, 30, w - 16, h - 38);
    } },
  { id: 'obj_bookshelf', name: 'Bookshelf', folder: 'Tavern & Furniture', w: 120, h: 34, height: 6, blocks: true, shape: 'rect',
    draw: (c, w, h) => {
      c.fillStyle = '#4a2f18'; c.strokeStyle = '#1b0f06'; c.lineWidth = 2.5; c.fillRect(2, 2, w - 4, h - 4); c.strokeRect(2, 2, w - 4, h - 4);
      const cols = ['#8b2e2e', '#2e5c8b', '#3f7a3f', '#a67c1e', '#5a3a7a'];
      for (let x = 7, i = 0; x < w - 12; x += 7 + (i % 3), i++) { c.fillStyle = cols[i % cols.length]; c.fillRect(x, 7, 6, h - 14); }
    } },
  { id: 'obj_rug', name: 'Woven Rug', folder: 'Tavern & Furniture', w: 140, h: 100, height: 0, blocks: false, shape: 'rect',
    draw: (c, w, h) => {
      c.fillStyle = '#7a1f2b'; c.strokeStyle = '#d4a63a'; c.lineWidth = 4; c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 8); c.fill(); c.stroke();
      c.lineWidth = 2; c.strokeStyle = 'rgba(212,166,58,0.7)'; c.strokeRect(16, 16, w - 32, h - 32);
      c.fillStyle = '#d4a63a'; c.beginPath(); c.ellipse(w / 2, h / 2, 24, 16, 0, 0, 7); c.fill();
    } },
  { id: 'obj_cauldron', name: 'Bubbling Cauldron', folder: 'Tavern & Furniture', w: 54, h: 54, height: 3, blocks: true, shape: 'circle',
    draw: (c, w, h) => {
      c.fillStyle = '#1f2125'; c.strokeStyle = '#08090a'; c.lineWidth = 3; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 4, 0, 7); c.fill(); c.stroke();
      const g = c.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2 - 9); g.addColorStop(0, '#a3e635'); g.addColorStop(1, '#3f6212');
      c.fillStyle = g; disc(c, w / 2, h / 2, w / 2 - 9);
      c.fillStyle = 'rgba(255,255,255,0.5)'; disc(c, w / 2 - 6, h / 2 - 4, 3); disc(c, w / 2 + 7, h / 2 + 5, 2.5);
    } },
  { id: 'obj_pillar', name: 'Carved Stone Pillar', folder: 'Architecture & Monuments', w: 56, h: 56, height: 12, blocks: true, shape: 'circle',
    draw: (c, w, h) => {
      c.fillStyle = '#52565e'; c.strokeStyle = '#1b1d21'; c.lineWidth = 3; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 4, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#686d78'; c.beginPath(); c.arc(w / 2, h / 2, w / 3 - 2, 0, 7); c.fill(); c.stroke();
    } },
  { id: 'obj_door', name: 'Ironbound Dungeon Door', folder: 'Architecture & Monuments', w: 70, h: 20, height: 8, blocks: true, shape: 'rect', isDoor: true,
    draw: (c, w, h) => {
      c.fillStyle = '#42464d'; c.fillRect(0, 2, 10, h - 4); c.fillRect(w - 10, 2, 10, h - 4);
      c.fillStyle = '#7c4d25'; c.strokeStyle = '#221307'; c.lineWidth = 2; c.fillRect(10, 4, w - 20, h - 8); c.strokeRect(10, 4, w - 20, h - 8);
      c.fillStyle = '#c9a227'; disc(c, w / 2 + 10, h / 2, 2.5);
    } },
  { id: 'obj_stairs', name: 'Stone Descent Stairs', folder: 'Architecture & Monuments', w: 70, h: 140, height: 0, blocks: false, shape: 'rect',
    draw: (c, w, h) => {
      const steps = 7, sh = h / steps;
      for (let i = 0; i < steps; i++) {
        const v = 75 - i * 6;
        c.fillStyle = `rgb(${v},${v + 2},${v + 6})`; c.strokeStyle = '#18181b'; c.lineWidth = 2;
        c.fillRect(4, i * sh, w - 8, sh); c.strokeRect(4, i * sh, w - 8, sh);
      }
    } },
  { id: 'obj_brazier', name: 'Burning Iron Brazier', folder: 'Architecture & Monuments', w: 50, h: 50, height: 4, blocks: true, shape: 'circle',
    draw: (c, w, h) => {
      c.fillStyle = '#27272a'; c.strokeStyle = '#09090b'; c.lineWidth = 3; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 4, 0, 7); c.fill(); c.stroke();
      const g = c.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2 - 8);
      g.addColorStop(0, '#fef08a'); g.addColorStop(0.5, '#f97316'); g.addColorStop(1, '#991b1b');
      c.fillStyle = g; disc(c, w / 2, h / 2, w / 2 - 9);
    } },
  { id: 'obj_altar', name: 'Stone Altar', folder: 'Architecture & Monuments', w: 96, h: 56, height: 3.5, blocks: true, shape: 'rect',
    draw: (c, w, h) => {
      c.fillStyle = '#6b7080'; c.strokeStyle = '#1f2229'; c.lineWidth = 3; c.fillRect(4, 4, w - 8, h - 8); c.strokeRect(4, 4, w - 8, h - 8);
      c.fillStyle = '#8b90a0'; c.fillRect(10, 10, w - 20, h - 20);
      c.fillStyle = '#7f1d1d'; c.fillRect(w / 2 - 16, h / 2 - 8, 32, 16);
      c.fillStyle = '#facc15'; disc(c, w / 2 - 30, h / 2, 4); disc(c, w / 2 + 30, h / 2, 4);
    } },
  { id: 'obj_well', name: 'Stone Well', folder: 'Architecture & Monuments', w: 70, h: 70, height: 3, blocks: true, shape: 'circle',
    draw: (c, w, h) => {
      c.fillStyle = '#6a6e78'; c.strokeStyle = '#1d1f24'; c.lineWidth = 3; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 4, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#0f2b3d'; disc(c, w / 2, h / 2, w / 2 - 14);
      c.strokeStyle = 'rgba(140,215,255,0.35)'; c.lineWidth = 1.5; c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 20, 0, 7); c.stroke();
    } },
  { id: 'obj_statue', name: 'Winged Guardian Statue', folder: 'Architecture & Monuments', w: 76, h: 76, height: 10, blocks: true, shape: 'custom',
    contour: [{ x: 0, y: -0.42 }, { x: 0.44, y: -0.18 }, { x: 0.36, y: 0.08 }, { x: 0.18, y: 0.14 }, { x: 0.22, y: 0.4 }, { x: -0.22, y: 0.4 }, { x: -0.18, y: 0.14 }, { x: -0.36, y: 0.08 }, { x: -0.44, y: -0.18 }],
    draw: (c, w, h) => {
      c.translate(w / 2, h / 2);
      c.fillStyle = '#4b5563'; c.strokeStyle = '#1f2937'; c.lineWidth = 2.5; c.fillRect(-18, -18, 36, 36); c.strokeRect(-18, -18, 36, 36);
      c.fillStyle = '#9ca3af'; c.beginPath();
      c.moveTo(0, -30); c.lineTo(32, -12); c.lineTo(25, 6); c.lineTo(10, 4); c.lineTo(14, 26); c.lineTo(-14, 26); c.lineTo(-10, 4); c.lineTo(-25, 6); c.lineTo(-32, -12);
      c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#d1d5db'; c.beginPath(); c.arc(0, -8, 9, 0, 7); c.fill(); c.stroke();
    } },
  { id: 'obj_tree', name: 'Gnarled Canopy Tree', folder: 'Wilderness & Foliage', w: 110, h: 110, height: 18, blocks: true, shape: 'custom',
    contour: [{ x: 0, y: -0.44 }, { x: 0.28, y: -0.36 }, { x: 0.45, y: -0.12 }, { x: 0.42, y: 0.22 }, { x: 0.2, y: 0.44 }, { x: -0.15, y: 0.45 }, { x: -0.42, y: 0.25 }, { x: -0.45, y: -0.1 }, { x: -0.28, y: -0.38 }],
    draw: (c, w, h) => {
      const cx = w / 2, cy = h / 2;
      const lobes = [[cx, cy - 18, 26], [cx + 18, cy - 8, 24], [cx + 15, cy + 16, 25], [cx - 14, cy + 17, 25], [cx - 19, cy - 7, 24], [cx, cy, 28]];
      c.fillStyle = '#1e3f20'; c.strokeStyle = '#0f2210'; c.lineWidth = 3;
      for (const [x, y, r] of lobes) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.stroke(); }
      c.fillStyle = '#2d5a27';
      for (const [x, y, r] of lobes) { c.beginPath(); c.arc(x - 2, y - 2, r * 0.72, 0, 7); c.fill(); }
      c.fillStyle = '#3f7a37';
      for (const [x, y, r] of lobes) { c.beginPath(); c.arc(x - 5, y - 5, r * 0.34, 0, 7); c.fill(); }
    } },
  { id: 'obj_bush', name: 'Thorn Bush', folder: 'Wilderness & Foliage', w: 56, h: 56, height: 3, blocks: false, shape: 'circle',
    draw: (c, w, h) => {
      c.fillStyle = '#275427'; c.strokeStyle = '#0f2610'; c.lineWidth = 2.5;
      for (const [x, y, r] of [[w / 2, h / 2, 18], [w / 2 - 11, h / 2 + 4, 13], [w / 2 + 11, h / 2 + 3, 14], [w / 2, h / 2 - 11, 12]]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.stroke(); }
      c.fillStyle = '#b91c1c'; for (const [x, y] of [[20, 24], [34, 32], [28, 16], [38, 22]]) disc(c, x, y, 2);
    } },
  { id: 'obj_boulder', name: 'Boulder', folder: 'Wilderness & Foliage', w: 64, h: 60, height: 6, blocks: true, shape: 'custom',
    contour: [{ x: -0.3, y: -0.4 }, { x: 0.2, y: -0.42 }, { x: 0.45, y: -0.1 }, { x: 0.4, y: 0.3 }, { x: 0, y: 0.45 }, { x: -0.4, y: 0.3 }, { x: -0.46, y: -0.05 }],
    draw: (c, w, h) => {
      c.fillStyle = '#6d6a63'; c.strokeStyle = '#1f1e1b'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(w * 0.2, h * 0.12); c.lineTo(w * 0.7, h * 0.08); c.lineTo(w * 0.95, h * 0.4); c.lineTo(w * 0.9, h * 0.8); c.lineTo(w * 0.5, h * 0.95); c.lineTo(w * 0.1, h * 0.8); c.lineTo(w * 0.04, h * 0.42); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.14)'; c.beginPath(); c.moveTo(w * 0.22, h * 0.16); c.lineTo(w * 0.66, h * 0.12); c.lineTo(w * 0.5, h * 0.45); c.lineTo(w * 0.12, h * 0.42); c.closePath(); c.fill();
    } },
  { id: 'obj_campfire', name: 'Campfire', folder: 'Wilderness & Foliage', w: 60, h: 60, height: 2, blocks: false, shape: 'circle',
    draw: (c, w, h) => {
      c.fillStyle = '#57534e'; c.strokeStyle = '#1c1917'; c.lineWidth = 2;
      for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; c.beginPath(); c.arc(w / 2 + Math.cos(a) * 22, h / 2 + Math.sin(a) * 22, 6, 0, 7); c.fill(); c.stroke(); }
      c.strokeStyle = '#78350f'; c.lineWidth = 5; c.lineCap = 'round';
      c.beginPath(); c.moveTo(w / 2 - 14, h / 2 - 10); c.lineTo(w / 2 + 14, h / 2 + 10); c.moveTo(w / 2 + 14, h / 2 - 10); c.lineTo(w / 2 - 14, h / 2 + 10); c.stroke();
      const g = c.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, 13); g.addColorStop(0, '#fef08a'); g.addColorStop(0.55, '#f97316'); g.addColorStop(1, 'rgba(153,27,27,0)');
      c.fillStyle = g; disc(c, w / 2, h / 2, 13);
    } },
];

export function buildObjectAssets(): Asset[] {
  return OBJECTS.map((def) => {
    const [c, ctx] = canvas(def.w, def.h);
    def.draw(ctx, def.w, def.h);
    return {
      id: def.id, name: def.name, category: 'objects', folder: def.folder, builtin: true,
      w: def.w, h: def.h, defaultHeight: def.height, blocksLight: def.blocks, shadowShape: def.shape,
      contour: def.contour ?? null, isDoor: def.isDoor, image: c, thumbUrl: thumb(c),
    } satisfies Asset;
  });
}

export function buildTileAssets(): Asset[] {
  return buildTileTextures().map((t) => ({
    id: t.id, name: t.name, category: t.category, folder: t.folder, builtin: true,
    image: t.canvas, tileSize: t.canvas.width, thumbUrl: thumb(t.canvas),
    defaultHeight: t.category === 'walls' ? 10 : 0,
    ...(t.id === 'tile_grate' ? { material: { level: 'above' as const, passLight: true } } : {}),
    ...(t.id === 'tile_lava' ? { material: { glow: 45 } } : {}),
  }));
}

export function buildLightAssets(): Asset[] {
  const defs = [
    { id: 'light_torch', name: 'Warm Wall Torch', color: '#ff9838', radius: 280, size: 9 },
    { id: 'light_candle', name: 'Candle Glow', color: '#ffc46b', radius: 150, size: 4 },
    { id: 'light_arcane', name: 'Arcane Eldritch Glow', color: '#38bdf8', radius: 260, size: 12 },
    { id: 'light_necrotic', name: 'Necrotic Fel Brazier', color: '#4ade80', radius: 240, size: 14 },
    { id: 'light_hellfire', name: 'Crimson Hellfire', color: '#f43f5e', radius: 320, size: 18 },
    { id: 'light_moon', name: 'Pale Moonbeam', color: '#c7d2fe', radius: 380, size: 40 },
  ];
  return defs.map((d) => {
    const [c, ctx] = canvas(64, 64);
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 28);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, d.color); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return { id: d.id, name: d.name, category: 'lights', folder: 'Torches & Arcane Lights', builtin: true, color: d.color, radius: d.radius, lightSize: d.size, image: c, thumbUrl: c.toDataURL() } satisfies Asset;
  });
}

/** White, soft-edged particle sprites; the emitter tints them. */
function spriteFor(shape: SpriteShape): HTMLCanvasElement {
  const S = 64, [c, g] = canvas(S, S);
  const rng = mulberry32(shape.length * 977 + 13);
  const blob = (x: number, y: number, r: number, a: number) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.55, `rgba(255,255,255,${a * 0.45})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  switch (shape) {
    case 'soft': blob(32, 32, 30, 1); break;
    case 'mote': blob(32, 32, 14, 1); break;
    case 'smoke':
      for (let i = 0; i < 7; i++) blob(32 + (rng() - 0.5) * 22, 32 + (rng() - 0.5) * 22, 14 + rng() * 10, 0.5);
      break;
    case 'flame': { // teardrop pointing up
      const gr = g.createLinearGradient(0, 62, 0, 2);
      gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(32, 2); g.bezierCurveTo(48, 24, 56, 38, 32, 62); g.bezierCurveTo(8, 38, 16, 24, 32, 2); g.fill();
      blob(32, 44, 16, 0.6);
      break;
    }
    case 'spark':
      blob(32, 32, 9, 1);
      g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(32, 6); g.lineTo(32, 58); g.moveTo(6, 32); g.lineTo(58, 32); g.stroke();
      break;
    case 'ring':
      blob(32, 32, 12, 1);
      g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.beginPath(); g.arc(32, 32, 20, 0, Math.PI * 2); g.stroke();
      break;
    case 'drop': { // a streak pointing up (the emitter orients it along the fall)
      const gr = g.createLinearGradient(0, 4, 0, 60);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(32, 4); g.lineTo(37, 54); g.quadraticCurveTo(32, 64, 27, 54); g.closePath(); g.fill();
      break;
    }
    case 'flake': {
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 3.4; g.lineCap = 'round';
      for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3; g.beginPath(); g.moveTo(32 - Math.cos(a) * 26, 32 - Math.sin(a) * 26); g.lineTo(32 + Math.cos(a) * 26, 32 + Math.sin(a) * 26); g.stroke(); }
      blob(32, 32, 14, 0.9);
      break;
    }
    case 'leaf': {
      g.fillStyle = 'rgba(255,255,255,0.97)';
      g.beginPath(); g.moveTo(32, 4); g.bezierCurveTo(60, 20, 56, 48, 32, 60); g.bezierCurveTo(8, 48, 4, 20, 32, 4); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(32, 8); g.lineTo(32, 62); g.stroke();
      break;
    }
    case 'star': {
      blob(32, 32, 13, 0.9);
      const gr = g.createLinearGradient(0, 0, 64, 0);
      g.fillStyle = 'rgba(255,255,255,0.95)';
      for (const rot of [0, Math.PI / 2]) {
        g.save(); g.translate(32, 32); g.rotate(rot);
        g.beginPath(); g.moveTo(-30, 0); g.quadraticCurveTo(0, -3, 30, 0); g.quadraticCurveTo(0, 3, -30, 0); g.fill();
        g.restore();
      }
      void gr;
      break;
    }
    case 'rune': {
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineCap = 'round';
      g.lineWidth = 2.4; g.beginPath(); g.arc(32, 32, 29, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 1.6; g.beginPath(); g.arc(32, 32, 22, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 2;
      for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6, r1 = 22, r2 = 28; g.beginPath(); g.moveTo(32 + Math.cos(a) * r1, 32 + Math.sin(a) * r1); g.lineTo(32 + Math.cos(a + 0.12 * (i % 3)) * r2, 32 + Math.sin(a + 0.12 * (i % 3)) * r2); g.stroke(); }
      g.lineWidth = 1.8; g.beginPath();
      for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI * 2) / 5; const x = 32 + Math.cos(a) * 17, y = 32 + Math.sin(a) * 17; if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
      blob(32, 32, 9, 0.6);
      break;
    }
    case 'bolt': { // a jagged streak lying along x
      g.strokeStyle = 'rgba(255,255,255,0.98)'; g.lineWidth = 3.2; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(0, 32);
      for (let x = 6; x < 60; x += 6) g.lineTo(x, 32 + (rng() - 0.5) * 22);
      g.lineTo(64, 32); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 9; g.stroke();
      break;
    }
    case 'bubble': {
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 3; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.stroke();
      blob(32, 32, 24, 0.12);
      g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.ellipse(22, 22, 6, 3.5, -0.7, 0, Math.PI * 2); g.fill();
      break;
    }
    case 'splat': {
      g.fillStyle = 'rgba(255,255,255,1)';
      g.beginPath(); g.arc(32, 32, 13, 0, Math.PI * 2); g.fill();
      for (let i = 0; i < 9; i++) { const a = rng() * Math.PI * 2, d = 12 + rng() * 14, r = 2 + rng() * 6; g.beginPath(); g.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, r, 0, Math.PI * 2); g.fill(); }
      break;
    }
    case 'ripple': {
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2.2; g.beginPath(); g.ellipse(32, 32, 29, 29, 0, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 1.5; g.beginPath(); g.arc(32, 32, 21, 0, Math.PI * 2); g.stroke();
      break;
    }
    case 'beam': { // soft horizontal band, brightest in the middle
      const gr = g.createLinearGradient(0, 0, 0, 64);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      const gx = g.createLinearGradient(0, 0, 64, 0);
      gx.addColorStop(0, 'rgba(0,0,0,0)'); gx.addColorStop(0.12, 'rgba(0,0,0,1)'); gx.addColorStop(0.88, 'rgba(0,0,0,1)'); gx.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-in'; g.fillStyle = gx; g.fillRect(0, 0, 64, 64);
      break;
    }
  }
  return c;
}

export function buildFxAssets(): Asset[] {
  return FX_PRESETS.map((p) => {
    const c = spriteFor(p.shape);
    // The thumbnail is the sprite on a dark chip, tinted like the effect, so it reads in the panel.
    const [t, g] = canvas(64, 64);
    g.fillStyle = '#16181d'; g.fillRect(0, 0, 64, 64);
    g.globalAlpha = Math.min(1, p.params.alpha + 0.3); g.drawImage(c, 0, 0);
    g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.6; g.fillStyle = p.params.colorA; g.fillRect(0, 0, 64, 64);
    return { id: p.id, name: p.name, category: 'fx', folder: p.folder, builtin: true, image: c, thumbUrl: t.toDataURL(), fx: p.params } satisfies Asset;
  });
}

export function buildDefaultAssets(): Asset[] {
  return [...buildTileAssets(), ...buildObjectAssets(), ...buildLightAssets(), ...buildFxAssets()];
}
