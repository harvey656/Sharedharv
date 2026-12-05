/** Tiny PDF writer: one JPEG per page, optional crop marks and a text label. */

export interface PdfPage { jpeg: Uint8Array; pxW: number; pxH: number; x: number; y: number; w: number; h: number; label?: string; marks?: boolean }

const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '?');
const num = (n: number) => (Math.round(n * 100) / 100).toString();

/** `pageW`/`pageH` and each page's x/y/w/h are in PDF points (1/72 in), origin bottom-left. */
export function buildPdf(pages: PdfPage[], pageW: number, pageH: number, title: string): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const push = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc.encode(b) : b; chunks.push(u); pos += u.length; };
  const obj = (id: number, body: () => void) => { offsets[id] = pos; push(`${id} 0 obj\n`); body(); push('\nendobj\n'); };

  // ids: 1 catalog, 2 pages tree, 3 font, 4 info; per page: page, content, image
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  const kids = pages.map((_, i) => `${5 + i * 3} 0 R`).join(' ');
  obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`));
  obj(3, () => push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'));
  obj(4, () => push(`<< /Title (${esc(title)}) /Producer (Dungeon Studio Pro) >>`));
  pages.forEach((p, i) => {
    const pid = 5 + i * 3, cid = pid + 1, iid = pid + 2;
    obj(pid, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pageW)} ${num(pageH)}] /Resources << /XObject << /Im0 ${iid} 0 R >> /Font << /F1 3 0 R >> >> /Contents ${cid} 0 R >>`));
    let c = `q ${num(p.w)} 0 0 ${num(p.h)} ${num(p.x)} ${num(p.y)} cm /Im0 Do Q\n`;
    if (p.marks) { // short corner ticks just outside the tile
      const t = 10, g = 3, x0 = p.x, y0 = p.y, x1 = p.x + p.w, y1 = p.y + p.h;
      c += '0.4 G 0.5 w\n';
      for (const [cx, cy, sx, sy] of [[x0, y0, -1, -1], [x1, y0, 1, -1], [x0, y1, -1, 1], [x1, y1, 1, 1]] as const) {
        c += `${num(cx + sx * g)} ${num(cy)} m ${num(cx + sx * (g + t))} ${num(cy)} l S ${num(cx)} ${num(cy + sy * g)} m ${num(cx)} ${num(cy + sy * (g + t))} l S\n`;
      }
    }
    if (p.label) c += `BT /F1 8 Tf 0.35 g ${num(p.x)} ${num(Math.max(10, p.y - 16))} Td (${esc(p.label)}) Tj ET\n`;
    obj(cid, () => { push(`<< /Length ${c.length} >>\nstream\n${c}endstream`); });
    obj(iid, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg); push('\nendstream');
    });
  });
  const xref = pos, count = 5 + pages.length * 3;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

export const PAPER: Record<string, { label: string; w: number; h: number }> = { // inches, portrait
  letter: { label: 'US Letter', w: 8.5, h: 11 }, legal: { label: 'US Legal', w: 8.5, h: 14 }, tabloid: { label: 'Tabloid 11×17', w: 11, h: 17 },
  a4: { label: 'A4', w: 8.268, h: 11.693 }, a3: { label: 'A3', w: 11.693, h: 16.535 },
};

export interface PrintLayout {
  paper: string; landscape: boolean; margin: number; ips: number;
}

/** How a map is cut into pages: whole squares per page so cuts land on grid lines. */
export function printGrid(cols: number, rows: number, o: PrintLayout) {
  const p = PAPER[o.paper] ?? PAPER.letter;
  const pw = o.landscape ? p.h : p.w, ph = o.landscape ? p.w : p.h;
  const usableW = pw - 2 * o.margin, usableH = ph - 2 * o.margin - 0.25; // quarter inch for the label
  const sqW = Math.max(1, Math.floor(usableW / o.ips)), sqH = Math.max(1, Math.floor(usableH / o.ips));
  return { pageWIn: pw, pageHIn: ph, sqW, sqH, pagesX: Math.ceil(cols / sqW), pagesY: Math.ceil(rows / sqH) };
}
