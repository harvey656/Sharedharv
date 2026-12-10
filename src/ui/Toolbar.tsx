import type { ToolId } from '../core/types';
import { useEditor, useTopics } from './hooks';
import { Contrast, Footprints, Sparkles, BrickWall, Circle, DoorOpen, Eraser, Flame, Hand, MousePointer2, Paintbrush, Pentagon, Ruler, Square, Stamp, Minus, Type } from './icons';
import type { ComponentType } from 'preact';

export const TOOLS: { id: ToolId; label: string; key: string; Icon: ComponentType<{ size?: number }> }[] = [
  { id: 'select', label: 'Select / Move / Transform', key: 'V', Icon: MousePointer2 },
  { id: 'box', label: 'Room Box', key: 'B', Icon: Square },
  { id: 'ellipse', label: 'Ellipse Room', key: 'C', Icon: Circle },
  { id: 'polygon', label: 'Polygon Room', key: 'P', Icon: Pentagon },
  { id: 'terrain', label: 'Terrain Brush', key: 'T', Icon: Paintbrush },
  { id: 'wall', label: 'Wall', key: 'W', Icon: Minus },
  { id: 'wallbox', label: 'Wall Box', key: 'R', Icon: BrickWall },
  { id: 'portal', label: 'Door / Window', key: 'D', Icon: DoorOpen },
  { id: 'fx', label: 'Effects (smoke, fire, dust)', key: 'X', Icon: Sparkles },
  { id: 'stairs', label: 'Stairs', key: 'S', Icon: Footprints },
  { id: 'stamp', label: 'Object Stamp', key: 'O', Icon: Stamp },
  { id: 'light', label: 'Light', key: 'L', Icon: Flame },
  { id: 'label', label: 'Label', key: 'A', Icon: Type },
  { id: 'ruler', label: 'Measure', key: 'M', Icon: Ruler },
  { id: 'eraser', label: 'Eraser', key: 'E', Icon: Eraser },
  { id: 'mask', label: 'Mask brush (layer or group mask)', key: 'K', Icon: Contrast },
  { id: 'pan', label: 'Pan', key: 'H', Icon: Hand },
];

export function Toolbar() {
  const ed = useEditor();
  useTopics(ed, 'tool');
  return (
    <nav class="toolbar" aria-label="Tools">
      {TOOLS.map(({ id, label, key, Icon }, i) => (
        <>
          {(i === 1 || i === 5 || i === 10) && <div class="tool-sep" />}
          <button
            key={id} class={`tool-btn ${ed.tool === id ? 'active' : ''}`} title={`${label} (${key})`} aria-label={label}
            aria-pressed={ed.tool === id} data-tool={id} onClick={() => ed.setTool(id)}
          ><Icon size={18} /></button>
        </>
      ))}
    </nav>
  );
}
