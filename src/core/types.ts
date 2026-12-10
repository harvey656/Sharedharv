// Data model. Everything in MapDoc is plain JSON so it can be cloned, diffed and saved as-is.

export interface Pt { x: number; y: number }

export type BlendMode = 'source-over' | 'multiply' | 'screen' | 'overlay' | 'lighten' | 'darken' | 'soft-light';
export type BrushTip = 'soft' | 'hard' | 'splatter' | 'stipple' | 'chalk';
export type ShadowShape = 'auto' | 'circle' | 'rect' | 'custom';
export type AssetCategory = 'tiles' | 'walls' | 'objects' | 'lights' | 'fx' | 'portals' | 'stairs';

/** Recipe for a frozen particle plume (smoke, fire, dust…). Presets are assets; placed emitters carry their own copy. */
export interface FxParams {
  count: number;
  radius: number;        // spawn area
  length: number;        // how far the plume drifts
  angle: number;         // drift direction in degrees (-90 = up the map)
  size0: number; size1: number;   // particle size at birth / end of life
  alpha: number;
  fade: number;          // 0 = constant opacity, higher = fades sooner
  colorA: string; colorB: string; // birth -> end tint
  tint: boolean;         // recolour the sprite (off keeps imported art as-is)
  blend: FxBlend;
  emissive: boolean;     // drawn after lighting so it glows in the dark
  orient: boolean;       // sprites point along the drift (flames, sparks)
  turbulence: number;    // 0..1 lateral scatter
  lightRadius: number;   // >0 also lights the area
  lightColor: string;
  // ---- v2 (all optional; absent = the original behaviour)
  colorM?: string;       // mid-life colour: a third gradient stop between colorA and colorB
  gravity?: number;      // px pulled down (+) or up (-) by end of life
  wind?: number;         // px pushed sideways (+ = right) by end of life
  swirl?: number;        // turns around the emitter over a particle's life
  spin?: number;         // sprite turns over life (negative = counter-clockwise)
  speedVar?: number;     // 0..1 random variation in how far each particle travels
  spread?: number;       // cone of drift directions, degrees
  sizeVar?: number;      // 0..1 random size variation (default 0.3)
  alphaVar?: number;     // 0..1 random opacity variation (default 0.4)
  hueVar?: number;       // degrees of random colour shift per particle
  sizeCurve?: FxCurve; alphaCurve?: FxCurve;
  burst?: boolean;       // all particles born together and fly out (explosions) instead of a steady stream
  flicker?: number;      // 0..1 per-particle brightness flicker
  pulse?: number;        // 0..1 whole-effect breathing
  sway?: number;         // degrees the plume sways side to side
  speed?: number;        // whole loops per animation cycle (1..6)
  phase?: number;        // 0..1 moment shown in stills (burst effects)
  lightIntensity?: number;
  area?: FxArea;         // where particles spawn
  aw?: number; ah?: number; arot?: number;   // rectangle size and rotation
  beam?: boolean;        // line areas: each particle is a streak the length of the line
}
export type FxBlend = 'normal' | 'screen' | 'lighter' | 'multiply' | 'overlay';
export type FxCurve = 'linear' | 'in' | 'out' | 'bell';
export type FxArea = 'circle' | 'rect' | 'line' | 'poly';
/** An extra particle layer inside one effect (campfire = flame + embers + smoke). Shares the effect's position and area. */
export type FxLayer = Omit<FxParams, 'area' | 'aw' | 'ah' | 'arot'> & { assetId: string };
/** What an FX asset stores as its defaults. */
export interface FxRecipe extends FxParams { layers?: FxLayer[] }

/** Where a floor sits in the stack: under every layer, with its own layer, or over everything (grates, glass, decals). */
export type FloorLevel = 'below' | 'layer' | 'above';
/** How a floor or wall looks and behaves beyond its art. Assets carry defaults; a placed element can override any field. */
export interface Material {
  opacity?: number;        // 0..100, applied to new placements of the asset
  blend?: BlendMode;
  glow?: number;           // 0..100: self-lit, drawn again after lighting
  passLight?: boolean;     // walls: light and line of sight pass through (bars, glass)
  level?: FloorLevel;      // floors only
}

interface ElementBase {
  id: string;
  name?: string;
  hidden?: boolean;
  opacity: number;        // 0..100
  height: number;         // elevation in feet; drives draw order and shadow length
  dropShadow: boolean;    // soft contact shadow under the element
  shadowBlur: number;
  blocksLight: boolean;   // acts as an occluder for dynamic lights and sun
  mat?: Material;         // per-element overrides of the asset's material
}

export interface BoxEl extends ElementBase {
  type: 'box';
  x: number; y: number; w: number; h: number;
  assetId: string; wallAssetId: string;
  autoWall: boolean; wallThickness: number;
}
export interface PolygonEl extends ElementBase {
  type: 'polygon';
  points: Pt[];
  assetId: string; wallAssetId: string;
  autoWall: boolean; wallThickness: number;
}
export interface WallBoxEl extends ElementBase {
  type: 'wallbox';
  x: number; y: number; w: number; h: number;
  assetId: string; thickness: number;
}
export interface WallEl extends ElementBase {
  type: 'wall';
  x1: number; y1: number; x2: number; y2: number;
  assetId: string; thickness: number;
}
/** Multi-point wall: straight segments, or a smooth spline through the points. */
export interface WallPathEl extends ElementBase {
  type: 'wallpath';
  points: Pt[];
  closed: boolean;
  smooth: boolean;
  assetId: string; thickness: number;
}
export type LabelFont = 'sans' | 'serif' | 'mono' | 'hand';
export type PortalStyle = 'wood' | 'banded' | 'iron' | 'stone' | 'glass' | 'barred' | 'shuttered';
export type PortalKind = 'door' | 'double' | 'window' | 'arch' | 'gate' | 'secret' | 'opening';
/** An opening in a wall (door, window…). `w` runs along the wall, `thickness` across it. */
export interface PortalEl extends ElementBase {
  type: 'portal';
  x: number; y: number; rotation: number;
  w: number; thickness: number;
  kind: PortalKind;
  style: PortalStyle;
  open: boolean;
  flip: boolean;        // which side the door swings to
  cutsWall: boolean;    // removes the wall under it (visuals, shadows, VTT line of sight)
  color: string;
  assetId?: string;     // custom door art ('portals' asset); replaces the drawn style
}
export type StairsStyle = 'stone' | 'wood' | 'spiral';
/** A flight of steps. `w` is across, `h` along the run; travel direction is local -y. Down stairs are drawn sunk below the floor. */
export interface StairsEl extends ElementBase {
  type: 'stairs';
  x: number; y: number; rotation: number;
  w: number; h: number;
  dir: 'up' | 'down';
  style: StairsStyle;
  steps: number;
  linkId?: string;      // paired stairs on an adjacent level
  assetId?: string;     // custom art ('stairs' asset); down stairs still get the sunken shading
}
export interface EmitterEl extends ElementBase, FxParams {
  type: 'emitter';
  x: number; y: number;
  assetId: string;       // sprite (an 'fx' asset)
  seed: number;
  pts?: Pt[];            // line / polygon areas, relative to x,y
  layers?: FxLayer[];    // extra particle layers
  /** Settings changed on this effect; the rest follow the asset's defaults when those change. */
  ov?: string[];
}
/** Text on the map: room numbers, notes, signs. */
export interface LabelEl extends ElementBase {
  type: 'label';
  x: number; y: number;
  text: string;
  size: number;          // px
  color: string;
  outline: string;       // halo colour; '' for none
  font: LabelFont;
  bold: boolean;
  rotation: number;
  aboveLight: boolean;   // drawn after lighting so it stays readable in the dark
  gmOnly: boolean;       // shown in the editor, left out of exports
}
export interface TerrainPoint extends Pt { seed: number }
export interface TerrainEl extends ElementBase {
  type: 'terrain';
  points: TerrainPoint[];
  assetId: string; brushTip: BrushTip; brushSize: number; softness: number;
}
export interface StampEl extends ElementBase {
  type: 'stamp';
  x: number; y: number; w: number; h: number; rotation: number;
  assetId: string; shadowShape: ShadowShape;
  /** Objects are kept inside the walled room they sit in (default). false lets them overlap the walls. */
  clipRoom?: boolean;
}
export interface LightEl extends ElementBase {
  type: 'light';
  x: number; y: number;
  color: string; radius: number; intensity?: number;
  size?: number;         // physical size of the source in px; drives shadow softness in ray-traced mode
}

export type MapElement = BoxEl | PolygonEl | WallBoxEl | WallEl | WallPathEl | PortalEl | StairsEl | EmitterEl | LabelEl | TerrainEl | StampEl | LightEl;
export type ElementType = MapElement['type'];

export interface Layer {
  id: string;
  /** Set on the pinned global layers (Lighting, Effects, Placeables). */
  global?: 'lighting' | 'fx' | 'placeables';
  name: string;
  group: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  /** Clipping: only shows where the layer or group below it has content. */
  clip?: boolean;
  /** Saved layer mask (PNG data URL): opaque shows, transparent hides. */
  mask?: string;
  elements: MapElement[];
}

export interface Sunlight {
  enabled: boolean;
  color: string;
  intensity: number;
  angle: number;        // azimuth in degrees
  shadowLength: number; // px of shadow per 10 ft of height
}

/** A floor of the map. The active level's layers live in `MapDoc.layers`; the others are stored here. */
export interface Level { id: string; name: string; layers: Layer[] }

export type LightingMode = 'fast' | 'raytraced';
export type LightingQuality = 'low' | 'medium' | 'high' | 'ultra';
export interface LightingSettings {
  mode: LightingMode;
  quality: LightingQuality;
  glow: number;     // 0..1 bright core around light sources
  bounce: number;   // 0..1 soft indirect light (ray traced only)
}

/** Whole-map look: time of day, colour grade and weather. Applied last, in the editor and in exports. */
export interface World {
  time: number;         // hour 0..24, informational: the sliders below store the real values
  brightness: number;   // % (100 = unchanged)
  contrast: number;
  saturation: number;
  hue: number;          // degrees
  sepia: number;        // 0..100
  gray: number;         // 0..100
  temperature: number;  // -100 cool .. 100 warm
  tint: number;         // -100 green .. 100 magenta
  vignette: number;     // 0..100
  grain: number;        // 0..100
  haze: number;         // 0..100
  hazeColor: string;
  rain: number;         // 0..100
  snow: number;         // 0..100
}

export interface MapDoc {
  title: string;
  cols: number;
  rows: number;
  gridSize: number;     // px per square (5 ft)
  gridColor: string;
  gridOpacity: number;  // 0..1
  ambientColor: string;
  ambientDarkness: number; // 0..1
  sunlight: Sunlight;
  lighting: LightingSettings;
  world?: World;
  /** The World look (time of day, weather, grading) is switched off. */
  worldOff?: boolean;
  /** Look settings of layer groups, keyed by group path ("Architecture/Ground floor"). */
  groups?: Record<string, { opacity?: number; blend?: BlendMode; mask?: string }>;
  /** Multiplies every effect's particle count (1 = as authored). */
  fxScale?: number;
  layers: Layer[];      // layers of the ACTIVE level; index 0 = top of stack, drawn last
  levels?: Level[];     // absent on single-level maps; the entry for `activeLevel` is stale by design
  activeLevel?: number;
}

export type ToolId = 'select' | 'box' | 'polygon' | 'terrain' | 'wall' | 'wallbox' | 'portal' | 'stairs' | 'fx' | 'ellipse' | 'stamp' | 'light' | 'label' | 'ruler' | 'eraser' | 'pan' | 'mask';

export interface ToolOptions {
  brushTip: BrushTip;
  brushSize: number;
  brushSoftness: number;
  autoWall: boolean;
  wallThickness: number;
  defaultHeight: number;
  castShadow: boolean;
  stampRotation: number;
  wallMode: 'line' | 'chain' | 'curve';
  labelSize: number;
  labelColor: string;
  labelFont: LabelFont;
  portalKind: PortalKind;
  portalStyle: PortalStyle;
  portalWidth: number;   // in grid squares
  portalOpen: boolean;
  portalFlip: boolean;
  stairsDir: 'up' | 'down';
  stairsStyle: StairsStyle;
  stairsWidth: number;   // grid squares
  stairsAsset: string;   // '' = drawn stairs
  portalAsset: string;   // '' = drawn door/window
  fxScale: number;
  fxDensity: number;
  maskMode: 'hide' | 'reveal';
  fxMode: 'point' | 'area' | 'line';
  fxShape: 'circle' | 'rect';
}

export interface ViewState {
  camX: number; camY: number; zoom: number;
  showGrid: boolean; showLighting: boolean; snap: boolean; showBelow: boolean;
  /** View-only isolation: draw just this layer or group (never saved or exported). */
  solo?: { layer: string } | { group: string };
}
