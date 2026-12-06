import type { MapElement, Material } from '../../core/types';
import { useEditor } from '../hooks';
import { Check, Select, Slider } from '../controls';
import { BLEND_CHOICES, LEVEL_CHOICES, isFloor, isWall, materialOf } from '../../core/material';

/** Collapsed "Material" group for floors and walls: blend, glow, light pass-through, stacking level. */
export function MaterialGroup({ el, edit }: { el: MapElement; edit: (fn: (e: MapElement) => void, commit?: boolean) => void }) {
  const ed = useEditor();
  const m = materialOf(el, ed.assets);
  const floor = isFloor(el), wall = isWall(el);
  const assetId = 'assetId' in el ? el.assetId : '';
  const asset = assetId ? ed.assets.get(assetId) : undefined;

  const set = (patch: Partial<Material>, commit = true) => edit((e) => {
    const next: Material = { ...e.mat, ...patch };
    for (const k of Object.keys(next) as (keyof Material)[]) if (next[k] === undefined) delete next[k];
    e.mat = Object.keys(next).length ? next : undefined;
  }, commit);

  return (
    <details class="more material">
      <summary>Material{el.mat ? ' •' : ''}</summary>
      <div class="form-grid">
        <Select label="Blend" value={m.blend ?? 'source-over'} width={140} options={BLEND_CHOICES} onChange={(v) => set({ blend: v === 'source-over' ? undefined : v })} />
        <Slider label="Glow" value={m.glow ?? 0} min={0} max={100} format={(v) => `${v}%`}
          onLive={(v) => set({ glow: v || undefined }, false)} onCommit={(v) => set({ glow: v || undefined })} />
        {wall && <Check checked={!!m.passLight} onChange={(v) => set({ passLight: v || undefined })} label="Light & sight pass through" />}
        {floor && <Select label="Level" value={m.level ?? 'layer'} width={140} options={LEVEL_CHOICES} onChange={(v) => set({ level: v === 'layer' ? undefined : v })} />}
        <div class="row">
          {el.mat && <button class="btn-mini" onClick={() => edit((e) => { e.mat = undefined; })}>Use asset default</button>}
          {asset && (
            <button class="btn-mini" title="Every new placement of this art starts with these settings"
              onClick={() => {
                const cur = { ...m, opacity: el.opacity !== 100 ? el.opacity : m.opacity };
                ed.assets.setMaterial(asset.id, cur);
                edit((e) => { e.mat = undefined; });
                ed.dirty = true; ed.emit('meta');
                ed.toast(`Saved as the default for “${asset.name}”`);
              }}>Save as asset default</button>
          )}
        </div>
      </div>
    </details>
  );
}
