import type { AssetLookup } from './elements';
import type { BlendMode, FloorLevel, Material, MapElement } from './types';

export const isFloor = (el: MapElement): boolean => el.type === 'box' || el.type === 'polygon' || el.type === 'terrain';
export const isWall = (el: MapElement): boolean => el.type === 'wall' || el.type === 'wallbox' || el.type === 'wallpath';
export const hasMaterial = (el: MapElement): boolean => isFloor(el) || isWall(el);

/** The asset's defaults with this element's overrides on top. */
export function materialOf(el: MapElement, assets: AssetLookup): Material {
  const id = 'assetId' in el ? el.assetId : undefined;
  const base = id ? assets.get(id)?.material : undefined;
  if (!base && !el.mat) return NONE;
  return { ...base, ...el.mat };
}
const NONE: Material = Object.freeze({});

export const floorLevel = (el: MapElement, assets: AssetLookup): FloorLevel => (isFloor(el) ? materialOf(el, assets).level ?? 'layer' : 'layer');

export const BLEND_CHOICES: { value: BlendMode; label: string }[] = [
  { value: 'source-over', label: 'Normal' }, { value: 'multiply', label: 'Multiply' }, { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' }, { value: 'soft-light', label: 'Soft light' }, { value: 'lighten', label: 'Lighten' }, { value: 'darken', label: 'Darken' },
];
export const LEVEL_CHOICES: { value: FloorLevel; label: string }[] = [
  { value: 'below', label: 'Below everything' }, { value: 'layer', label: 'With its layer' }, { value: 'above', label: 'Above everything' },
];
