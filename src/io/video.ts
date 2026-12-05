/** Records pre-rendered frames to a WebM using MediaRecorder (real time). Returns null when unsupported. */
export async function recordWebm(frames: HTMLCanvasElement[], fps: number, loops = 1): Promise<Blob | null> {
  if (typeof MediaRecorder === 'undefined' || !frames.length) return null;
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) return null;
  const w = frames[0].width, h = frames[0].height;
  const stage = document.createElement('canvas'); stage.width = w; stage.height = h;
  const g = stage.getContext('2d')!;
  g.drawImage(frames[0], 0, 0);
  const stream = stage.captureStream(0);
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.min(40_000_000, Math.max(2_000_000, w * h * fps * 0.15)) });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>((res) => { rec.onstop = () => res(); });
  rec.start();
  const total = frames.length * loops;
  const t0 = performance.now();
  for (let i = 0; i < total; i++) {
    g.drawImage(frames[i % frames.length], 0, 0);
    track.requestFrame?.();
    const wait = t0 + ((i + 1) * 1000) / fps - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
  rec.stop();
  await done;
  return new Blob(chunks, { type: 'video/webm' });
}
