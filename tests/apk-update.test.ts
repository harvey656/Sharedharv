import { describe, expect, it, vi } from 'vitest';
vi.stubGlobal('__APP_VERSION__', '1.0.14');

describe('apk update version compare', () => {
  it('orders versions numerically', async () => {
    const { isNewer } = await import('../src/io/apk-update');
    expect(isNewer('v1.0.15', '1.0.14')).toBe(true);
    expect(isNewer('1.0.14', '1.0.14')).toBe(false);
    expect(isNewer('1.0.9', '1.0.14')).toBe(false);
    expect(isNewer('1.1.0', '1.0.14')).toBe(true);
  });
});
