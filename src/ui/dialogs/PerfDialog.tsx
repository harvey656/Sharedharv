import { useEffect, useState } from 'preact/hooks';
import { Modal } from '../controls';
import { uiStore } from '../ui-store';
import { perf, type Profile } from '../../core/perf';

const OPTS: { id: Profile; label: string; note: string }[] = [
  { id: 'auto', label: 'Auto', note: 'Picks for this device' },
  { id: 'low', label: 'Low', note: 'Least memory, smaller exports' },
  { id: 'balanced', label: 'Balanced', note: 'Good for most phones and tablets' },
  { id: 'high', label: 'High', note: 'Large art and exports' },
];

export function PerfDialog() {
  const [, set] = useState(0);
  useEffect(() => perf.subscribe(() => set((n) => n + 1)), []);
  const c = perf.caps;
  return (
    <Modal title="Performance" onClose={() => uiStore.close()} width={420} footer={<button class="btn primary" onClick={() => uiStore.close()}>Done</button>}>
      <div class="perf-opts" role="radiogroup">
        {OPTS.map((o) => (
          <button key={o.id} role="radio" aria-checked={perf.profile === o.id} class={`perf-opt ${perf.profile === o.id ? 'on' : ''}`} onClick={() => perf.set(o.id)}>
            <b>{o.label}{o.id === 'auto' ? ` (${perf.resolved})` : ''}</b><small class="dim">{o.note}</small>
          </button>
        ))}
      </div>
      <p class="dim mono perf-caps">Art {Math.round(c.imagePixels / 1e6)} MP · lighting {c.lighting} · export ≤ {c.exportSide}px</p>
    </Modal>
  );
}
