import type { MapDoc } from './types';
import { relinkActive, stripActive } from './levels';

/**
 * Snapshot history. Snapshots are JSON strings: cheap to compare (so no-op commits are dropped),
 * immutable by construction, and memory is capped by total size as well as entry count.
 */
export class History {
  private stack: string[] = [];
  private index = -1;
  private bytes = 0;

  constructor(private maxEntries = 150, private maxBytes = 96 * 1024 * 1024) {}

  reset(doc: MapDoc): void {
    this.stack = [JSON.stringify(stripActive(doc))];
    this.index = 0;
    this.bytes = this.stack[0].length;
  }

  /** Returns false when the doc is identical to the current snapshot. */
  push(doc: MapDoc): boolean {
    const s = JSON.stringify(stripActive(doc));
    if (this.index >= 0 && this.stack[this.index] === s) return false;
    for (let i = this.stack.length - 1; i > this.index; i--) this.bytes -= this.stack.pop()!.length;
    this.stack.push(s);
    this.bytes += s.length;
    this.index = this.stack.length - 1;
    while (this.stack.length > 1 && (this.stack.length > this.maxEntries || this.bytes > this.maxBytes)) {
      this.bytes -= this.stack.shift()!.length;
      this.index--;
    }
    return true;
  }

  get canUndo(): boolean { return this.index > 0; }
  get canRedo(): boolean { return this.index < this.stack.length - 1; }

  undo(): MapDoc | null {
    if (!this.canUndo) return null;
    return relinkActive(JSON.parse(this.stack[--this.index]) as MapDoc);
  }
  redo(): MapDoc | null {
    if (!this.canRedo) return null;
    return relinkActive(JSON.parse(this.stack[++this.index]) as MapDoc);
  }
}
