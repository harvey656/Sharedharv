import type { ToolId } from '../core/types';
import { drawTools } from './draw';
import { createSelectTool } from './select';
import type { Tool } from './types';

export function createTools(): Record<ToolId, Tool> {
  return { select: createSelectTool(), ...drawTools() };
}
export type { Tool, Pointer } from './types';
