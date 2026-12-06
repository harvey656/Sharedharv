import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useState } from 'preact/hooks';
import type { Editor, Topic } from '../core/editor';
import { uiStore } from './ui-store';

export const EditorContext = createContext<Editor>(null as unknown as Editor);
export const useEditor = (): Editor => useContext(EditorContext);

/** Re-render when any of the given editor topics fire. */
export function useTopics(ed: Editor, ...topics: Topic[]): void {
  const [, set] = useState(0);
  const bump = useCallback(() => set((n) => n + 1), []);
  useEffect(() => ed.on(topics, bump), [ed]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useUI(): typeof uiStore {
  const [, set] = useState(0);
  useEffect(() => uiStore.subscribe(() => set((n) => n + 1)), []);
  return uiStore;
}

import { device } from './device';
export function useDevice(): typeof device {
  const [, set] = useState(0);
  useEffect(() => device.subscribe(() => set((n) => n + 1)), []);
  return device;
}
