/** Minimal ZIP reader/writer (no dependencies). Reads stored + deflate entries; writes stored or deflated. */

export interface ZipEntry { path: string; size: number; data(): Promise<Uint8Array> }

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function pipe(data: Uint8Array, stream: { writable: WritableStream; readable: ReadableStream }): Promise<Uint8Array> {
  const w = stream.writable.getWriter();
  void w.write(data as unknown as BufferSource).then(() => w.close()).catch(() => {});
  const chunks: Uint8Array[] = [];
  const r = stream.readable.getReader();
  for (;;) { const { done, value } = await r.read(); if (done) break; chunks.push(value); }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Lists a ZIP's files. Throws a readable error for encrypted / ZIP64 / corrupt archives. */
export async function readZip(blob: Blob): Promise<ZipEntry[]> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (u32(buf, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a ZIP archive');
  const count = u16(buf, eocd + 10);
  let p = u32(buf, eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('ZIP64 archives are not supported');
  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (u32(buf, p) !== 0x02014b50) throw new Error('corrupt ZIP directory');
    const flags = u16(buf, p + 8), method = u16(buf, p + 10), csize = u32(buf, p + 20), size = u32(buf, p + 24);
    const nlen = u16(buf, p + 28), xlen = u16(buf, p + 30), clen = u16(buf, p + 32), local = u32(buf, p + 42);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error('encrypted ZIP archives are not supported');
    out.push({
      path: name, size,
      async data() {
        const lh = local + 30 + u16(buf, local + 26) + u16(buf, local + 28);
        const raw = buf.subarray(lh, lh + csize);
        if (method === 0) return raw;
        if (method === 8) return pipe(raw, new DecompressionStream('deflate-raw') as unknown as { writable: WritableStream; readable: ReadableStream });
        throw new Error(`unsupported ZIP compression (${method})`);
      },
    });
  }
  return out;
}

let table: Uint32Array | null = null;
export function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const ALREADY_PACKED = /\.(png|jpe?g|webp|gif|avif|zip)$/i;

export async function writeZip(files: { path: string; data: Uint8Array }[]): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const hdr = (n: number) => new DataView(new ArrayBuffer(n));
  for (const f of files) {
    const name = enc.encode(f.path), crc = crc32(f.data);
    let method = 0, body = f.data;
    if (!ALREADY_PACKED.test(f.path) && typeof CompressionStream !== 'undefined' && f.data.length > 64) {
      const z = await pipe(f.data, new CompressionStream('deflate-raw') as unknown as { writable: WritableStream; readable: ReadableStream });
      if (z.length < f.data.length) { method = 8; body = z; }
    }
    const l = hdr(30);
    l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); l.setUint16(8, method, true);
    l.setUint32(14, crc, true); l.setUint32(18, body.length, true); l.setUint32(22, f.data.length, true); l.setUint16(26, name.length, true);
    parts.push(new Uint8Array(l.buffer), name, body);
    const c = hdr(46);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true);
    c.setUint32(16, crc, true); c.setUint32(20, body.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const e = hdr(22);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)] as BlobPart[], { type: 'application/zip' });
}
