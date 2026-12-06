import { useState } from 'preact/hooks';
import type { FxRecipe } from '../../core/types';
import { useEditor, useUI } from '../hooks';
import { Modal } from '../controls';
import { uiStore } from '../ui-store';
import { FxEditor, type FxData } from '../panels/FxEditor';

/** Edits an FX asset's defaults. Placed copies follow, except for the settings each one overrides. */
export function FxDefaultsDialog() {
  const ed = useEditor();
  const ui = useUI();
  const id = ui.fxAssetId;
  const asset = id ? ed.assets.get(id) : undefined;
  const [draft, setDraft] = useState<FxData | null>(() => (asset?.fx ? { ...structuredClone(asset.fx), assetId: asset.id } : null));
  if (!asset || !draft) return null;

  const save = (d: FxData) => {
    const { assetId: _a, seed: _s, ...recipe } = d as FxData & Record<string, unknown>;
    void _a; void _s;
    const n = ed.setFxDefaults(asset.id, recipe as FxRecipe);
    if (n) ed.toast(`Updated ${n} placed`);
  };
  const reset = () => {
    const f = ed.assets.resetFxDefaults(asset.id);
    if (f) { setDraft({ ...structuredClone(f), assetId: asset.id }); ed.setFxDefaults(asset.id, f); }
  };

  return (
    <Modal title={`${asset.name} defaults`} width={340} onClose={() => uiStore.close()}
      footer={<>{asset.builtin && ed.assets.isFxEdited(asset.id) && <button class="btn" onClick={reset}>Reset to factory</button>}<button class="btn primary" onClick={() => uiStore.close()}>Done</button></>}>
      <div class="form">
        <FxEditor data={draft} assets={ed.assets} fixedSprite
          onEdit={(fn, _keys, commit) => { const next = structuredClone(draft); fn(next); setDraft(next); if (commit) save(next); }} />
      </div>
    </Modal>
  );
}
