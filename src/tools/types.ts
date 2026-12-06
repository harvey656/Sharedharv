import type { Editor } from '../core/editor';
import type { Pt, ToolId } from '../core/types';

export interface Pointer {
  screen: Pt;
  /** Unsnapped world position. */
  raw: Pt;
  /** Snapped world position (equals raw when snapping is off or bypassed). */
  world: Pt;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  /** Ctrl/Cmd held: bypass grid snapping. */
  free: boolean;
  button: number;
  pressure: number;
  /** Stylus input (pressure is meaningful). */
  pen?: boolean;
}

export interface Tool {
  id: ToolId;
  cursor(ed: Editor): string;
  down(ed: Editor, p: Pointer): void;
  move(ed: Editor, p: Pointer): void;
  up(ed: Editor, p: Pointer): void;
  dblclick?(ed: Editor, p: Pointer): void;
  /** Return true if the key was handled. */
  key?(ed: Editor, e: KeyboardEvent): boolean;
  cancel?(ed: Editor): void;
  /** Tool-specific overlay in world coordinates; `s` = screen pixels per world unit. */
  overlay?(ed: Editor, ctx: CanvasRenderingContext2D, s: number): void;
}
