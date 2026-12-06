import { useEffect, useState } from 'preact/hooks';
import type { AssetCategory } from '../core/types';
import { collectDropped } from '../assets/importing';
import { stageEntries } from './importer';
import { useEditor } from './hooks';

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

/** Drop files, folders or archives anywhere in the window: they are added to the import batch. */
export function DropOverlay() {
  const ed = useEditor();
  const [on, setOn] = useState(false);
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setOn(true); } };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setOn(false); } };
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0; setOn(false);
      if (!e.dataTransfer) return;
      // Dropping on a panel or tool imports into what it shows; elsewhere the dialog's default applies.
      const panel = (e.target as Element | null)?.closest?.('[data-import-cat]') as HTMLElement | null;
      let cat = panel?.dataset.importCat as AssetCategory | undefined;
      if (!cat && (ed.tool === 'wall' || ed.tool === 'wallbox')) cat = 'walls';
      if (!cat && ed.tool === 'stamp') cat = 'objects';
      void stageEntries(await collectDropped(e.dataTransfer), cat);
    };
    window.addEventListener('dragenter', enter); window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop); };
  }, [ed]);
  return on ? <div class="drop-overlay"><span>Drop to import</span></div> : null;
}
