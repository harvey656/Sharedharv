import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const { capabilities, plainNotes, isNewer } = createRequire(import.meta.url)('../electron/updater.cjs') as {
  capabilities: (env: Record<string, string>, platform: string) => boolean;
  plainNotes: (n: unknown) => string;
  isNewer: (a: string, b: string) => boolean;
};

describe('updater', () => {
  it('only installs in place where electron-updater can', () => {
    expect(capabilities({}, 'win32')).toBe(true);
    expect(capabilities({ PORTABLE_EXECUTABLE_DIR: 'C:\\x' }, 'win32')).toBe(false);
    expect(capabilities({ APPIMAGE: '/x.AppImage' }, 'linux')).toBe(true);
    expect(capabilities({}, 'linux')).toBe(false); // .deb
    expect(capabilities({}, 'darwin')).toBe(false); // unsigned
  });

  it('compares versions numerically', () => {
    expect(isNewer('1.10.0', '1.9.0')).toBe(true);
    expect(isNewer('1.0.1', '1.0.0')).toBe(true);
    expect(isNewer('v2.0.0', '1.9.9')).toBe(true);
    expect(isNewer('1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('0.9.0', '1.0.0')).toBe(false);
  });

  it('turns release-note HTML into readable text', () => {
    expect(plainNotes('<h2>New</h2><ul><li>Stairs &amp; lights</li><li>Fixes</li></ul>')).toBe('New\n\n• Stairs & lights\n• Fixes'.replace('New\n\n', 'New\n'));
    expect(plainNotes([{ version: '1.1.0', note: '<p>Hi</p>' }])).toContain('1.1.0');
    expect(plainNotes(null)).toBe('');
    expect(plainNotes('x'.repeat(5000)).length).toBe(2000);
  });
});
