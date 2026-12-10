import type { ToolId } from '../core/types';
import { useEditor, useTopics } from './hooks';
import { Contrast, Footprints, Sparkles, BrickWall, Circle, DoorOpen, Eraser, Flame, Hand, MousePointer2, Paintbrush, Pentagon, Ruler, Square, Stamp, Minus, Type } from './icons';
import type { ComponentType } from 'preact';

export const TOOLS: { id: ToolId; short: string; label: string; key: string; Icon: ComponentType<{ size?: number }> }[] = [
  { id: 'select', short: 'Select', label: 'Select / Move / Transform', key: 'V', Icon: MousePointer2 },
  { id: 'box', short: 'Room', label: 'Room Box', key: 'B', Icon: Square },
  { id: 'ellipse', short: 'Ellipse', label: 'Ellipse Room', key: 'C', Icon: Circle },
  { id: 'polygon', short: 'Polygon', label: 'Polygon Room', key: 'P', Icon: Pentagon },
  { id: 'terrain', short: 'Terrain', label: 'Terrain Brush', key: 'T', Icon: Paintbrush },
  { id: 'wall', short: 'Wall', label: 'Wall', key: 'W', Icon: Minus },
  { id: 'wallbox', short: 'Wall Box', label: 'Wall Box', key: 'R', Icon: BrickWall },
  { id: 'portal', short: 'Door', label: 'Door / Window', key: 'D', Icon: DoorOpen },
  { id: 'fx', short: 'Effects', label: 'Effects (smoke, fire, dust)', key: 'X', Icon: Sparkles },
  { id: 'stairs', short: 'Stairs', label: 'Stairs', key: 'S', Icon: Footprints },
  { id: 'stamp', short: 'Object', label: 'Object Stamp', key: 'O', Icon: Stamp },
  { id: 'light', short: 'Light', label: 'Light', key: 'L', Icon: Flame },
  { id: 'label', short: 'Label', label: 'Label', key: 'A', Icon: Type },
  { id: 'ruler', short: 'Measure', label: 'Measure', key: 'M', Icon: Ruler },
  { id: 'eraser', short: 'Eraser', label: 'Eraser', key: 'E', Icon: Eraser },
  { id: 'mask', short: 'Mask', label: 'Mask brush (layer or group mask)', key: 'K', Icon: Contrast },
  { id: 'pan', short: 'Pan', label: 'Pan', key: 'H', Icon: Hand },
];

/** Tool groups: pointer, floors and rooms, walls and doors, props and effects, helpers. */
const GROUPS: ToolId[][] = [['select', 'pan'], ['box', 'ellipse', 'polygon', 'terrain'], ['wall', 'wallbox', 'portal', 'stairs'], ['stamp', 'fx', 'light', 'label'], ['eraser', 'mask', 'ruler']];

export function Toolbar() {
  const ed = useEditor();
  useTopics(ed, 'tool');
  return (
    <nav class="toolbar" aria-label="Tools">
      {GROUPS.map((g, gi) => (
        <div class="tool-group" key={gi}>
          {g.map((id) => {
            const t = TOOLS.find((x) => x.id === id)!;
            return (
              <button
                key={id} class={`tool-btn ${ed.tool === id ? 'active' : ''}`} title={`${t.label} (${t.key})`} aria-label={t.label}
                aria-pressed={ed.tool === id} data-tool={id} onClick={() => ed.setTool(id)}
              ><t.Icon size={22} /><span>{t.short}</span></button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
