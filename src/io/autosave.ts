import { kvDelete, kvGet, kvPut } from '../assets/store';

/** Crash-safe session recovery in IndexedDB (the open map only; imported art has its own persistent library). */
const KEY = 'autosave';

export interface AutosaveRecord { text: string; dirty: boolean; fileName: string | null; savedAt: number }

export const writeAutosave = (rec: AutosaveRecord): Promise<void> => kvPut(KEY, rec);
export const readAutosave = (): Promise<AutosaveRecord | null> => kvGet<AutosaveRecord>(KEY);
export const clearAutosave = (): Promise<void> => kvDelete(KEY);
