/** Loop maths shared by animated exports. A loop is one full `cycle` 0..1; frame k of N uses cycle k/N. */

const TAU = Math.PI * 2;

/** Stable 0..1 phase for an element id so different lights don't flicker in lockstep. */
export function phaseOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/**
 * Candle-like brightness multiplier around 1. Built only from whole-number harmonics of the loop,
 * so cycle 0 and cycle 1 give identical values: the loop cannot jump.
 */
export function flicker(cycle: number, phase: number, amount: number): number {
  if (amount <= 0) return 1;
  const s = 0.6 * Math.sin(TAU * (cycle + phase)) + 0.3 * Math.sin(TAU * (2 * cycle + phase * 7)) + 0.1 * Math.sin(TAU * (3 * cycle + phase * 13));
  return Math.max(0, 1 + amount * s);
}
