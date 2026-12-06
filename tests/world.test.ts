import { describe, expect, it } from 'vitest';
import { applyLook, applyTimeOfDay, defaultWorld, isNeutral, normalizeWorld, timeLabel } from '../src/core/world';
import { normalizeLayout } from '../src/ui/dock/model';
import { createDoc, normalizeDoc } from '../src/core/doc';

describe('world', () => {
  it('neutral by default, and clamps bad input', () => {
    expect(isNeutral(defaultWorld())).toBe(true);
    const w = normalizeWorld({ brightness: 9999, rain: -4, hazeColor: 'nope', sepia: 'x' })!;
    expect(w.brightness).toBe(200); expect(w.rain).toBe(0); expect(w.hazeColor).toBe('#cfd8e3'); expect(w.sepia).toBe(0);
    expect(normalizeWorld(null)).toBeUndefined();
  });
  it('time of day drives sun and ambient', () => {
    const d = createDoc();
    applyTimeOfDay(d, 12);
    expect(d.sunlight.enabled).toBe(true); expect(d.sunlight.intensity).toBe(1); expect(d.ambientDarkness).toBe(0);
    applyTimeOfDay(d, 23);
    expect(d.sunlight.enabled).toBe(false); expect(d.ambientDarkness).toBeGreaterThan(0.7);
    applyTimeOfDay(d, 10.5);
    expect(d.sunlight.intensity).toBeGreaterThan(0.8); expect(d.world!.time).toBe(10.5);
    expect(timeLabel(18.5)).toBe('18:30');
  });
  it('looks reset then apply; survive a save round trip', () => {
    const d = createDoc(); d.world = defaultWorld();
    applyLook(d.world, 'noir'); expect(d.world.gray).toBe(100);
    applyLook(d.world, 'warm'); expect(d.world.gray).toBe(0); expect(d.world.temperature).toBeGreaterThan(0);
    const back = normalizeDoc(JSON.parse(JSON.stringify(d)));
    expect(back.world?.temperature).toBe(d.world.temperature);
    expect(normalizeDoc(JSON.parse(JSON.stringify(createDoc()))).world).toBeUndefined();
  });
  it('old layouts gain a World tab beside Properties', () => {
    const old = { left: [], right: [{ id: 'a', tabs: ['assets'], active: 'assets', weight: 1 }, { id: 'b', tabs: ['inspector', 'layers'], active: 'layers', weight: 1 }], floats: [], leftW: 280, rightW: 300 };
    const l = normalizeLayout(old);
    expect(l.right[1].tabs).toContain('world'); expect(l.v).toBe(2);
    expect(normalizeLayout(JSON.parse(JSON.stringify(l))).right[1].tabs.filter((t) => t === 'world')).toHaveLength(1);
  });
});
