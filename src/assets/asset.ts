import type { AssetCategory, FxParams, Pt, ShadowShape } from '../core/types';

export type AssetImage = HTMLCanvasElement | HTMLImageElement;

export interface Asset {
  id: string;
  name: string;
  category: AssetCategory;
  /** Folder path, '/'-separated (e.g. "Imports/Dungeon/Floors"). */
  folder: string;
  builtin: boolean;
  image: AssetImage;
  thumbUrl: string;
  /** Objects: natural placement size in world px. */
  w?: number; h?: number;
  defaultHeight?: number;
  blocksLight?: boolean;
  shadowShape?: ShadowShape;
  contour?: Pt[] | null;
  isDoor?: boolean;
  /** Tiles & walls: world px covered by one repeat of the texture. */
  tileSize?: number;
  /** Lights. */
  color?: string; radius?: number; lightSize?: number;
  /** FX: default recipe for an emitter using this sprite. */
  fx?: FxParams;
  /** Imported assets keep their source data URL so projects are self-contained. */
  src?: string;
}

/** The JSON form stored inside .dps files. */
export interface SerializedAsset {
  id: string; name: string; category: AssetCategory; folder: string; src: string;
  w?: number; h?: number; defaultHeight?: number; blocksLight?: boolean; shadowShape?: ShadowShape;
  contour?: Pt[] | null; isDoor?: boolean; tileSize?: number; color?: string; radius?: number; lightSize?: number; fx?: FxParams;
}
