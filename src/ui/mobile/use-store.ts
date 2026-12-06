import { useEffect, useState } from 'preact/hooks';

export function useStore(s: { subscribe: (fn: () => void) => () => void }): void {
  const [, set] = useState(0);
  useEffect(() => s.subscribe(() => set((n) => n + 1)), [s]);
}
