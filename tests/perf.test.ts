import { describe, expect, it } from 'vitest';

describe('perf profiles', () => {
  it('keeps limits ordered low < balanced < high', async () => {
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    (globalThis as { navigator?: unknown }).navigator ??= { hardwareConcurrency: 8 };
    const { perf } = await import('../src/core/perf');
    const caps = (['low', 'balanced', 'high'] as const).map((p) => { perf.set(p); return { ...perf.caps }; });
    for (const k of ['imagePixels', 'importWorkers', 'exportSide', 'exportArea', 'animPixels'] as const) {
      expect(caps[0][k]).toBeLessThan(caps[1][k]);
      expect(caps[1][k]).toBeLessThan(caps[2][k]);
    }
  });
});
