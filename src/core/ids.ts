let counter = 0;
const salt = Math.random().toString(36).slice(2, 6);

/** Collision-free ids (the original used Date.now(), which collides on rapid duplicates). */
export function uid(prefix = 'el'): string {
  counter = (counter + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}${salt}${counter.toString(36)}`;
}
