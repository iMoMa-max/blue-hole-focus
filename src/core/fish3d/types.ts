import type * as THREE from 'three';
import type { FishSpecies } from '../fishCatalog';

/**
 * Biomechanical GPU swimming deformation modes supported by the underwater shader.
 * - `carangiform`: Classic reef/bony fish S-wave keeping head poised (`t^1.8` envelope).
 * - `thunniform`: Pelagic stiff anterior torso with high-thrust caudal oscillation (sharks, tunas).
 * - `cetacean`: Vertical (Y-axis) dorsoventral fluke propulsion (whales, dolphins).
 * - `rajiform`: Traveling sinusoidal wing-flap wave along wingspan `|z|` and chord `x` (manta/eagle rays).
 * - `medusa`: Radial umbrella bell contraction + trailing oral-arm/tentacle ripple (jellyfish).
 * - `inflate`: Carangiform base + 3D spherical inflation & outward expansion driven by `scaredLevel` (puffers).
 * - `seahorse`: Gentle vertical hover bob + delicate curled prehensile tail flex.
 * - `octopus`: Radial mantle breathing pulse + traveling wave along arms.
 * - `turtle`: Subtle rigid-carapace body pitch & gentle glide oscillation.
 */
export type SwimMode =
  | 'carangiform'
  | 'thunniform'
  | 'cetacean'
  | 'rajiform'
  | 'medusa'
  | 'inflate'
  | 'seahorse'
  | 'octopus'
  | 'turtle';

/**
 * Per-frame animation and lighting inputs passed to every `Fish3DInstance.update()`.
 */
export interface Fish3DUpdateParams {
  /** Elapsed wall-clock time in seconds (for caustics, shimmer, idle animation). */
  timeSec: number;
  /** Frame delta time in seconds. */
  dt: number;
  /** Continuous swim cycle phase (radians), typically advanced by speed * dt. */
  phase: number;
  /** Normalized swim speed multiplier (~0.4 idle glide, ~1.0 cruise, ~2.5+ dart/flee). */
  speed: number;
  /** Lateral turning curvature in [-1, 1] (+ turns left / +Z bend, - turns right / -Z bend). */
  turnBend: number;
  /** Startle / fright level in [0, 1] (accelerates swimming, inflates puffers, intensifies pulses). */
  scaredLevel: number;
  /** True in Aqua/Daylight water mode, false in Deep Blue Hole dark mode. */
  lightMode: boolean;
  /** Optional override for dorsal underwater caustic intensity (0..1.5). */
  causticsIntensity?: number;
}

/**
 * Live 3D marine creature instance managed by Aquarium3DStage, FishBioModal, or Fish3DPortraitStudio.
 */
export interface Fish3DInstance {
  /** Root Three.js group. Convention: +X forward (snout), -X tail, +Y dorsal, ±Z lateral. */
  group: THREE.Group;
  /** Associated catalog species metadata. */
  species: FishSpecies;
  /** Relative hit-testing radius scale around `species.baseSize` (1.0 default, larger for mantas/jellies). */
  hitRadiusScale: number;
  /** Advance GPU uniforms and any articulated sub-rig transforms (pectorals, flippers, spines, lure). */
  update: (params: Fish3DUpdateParams) => void;
  /** Dispose instance-owned GPU materials/geometries cleanly (never disposes shared cached textures). */
  dispose: () => void;
}

/**
 * Cached Three.js texture bundle derived from procedural Canvas2D species maps.
 * All textures use `flipY = false` so Canvas2D `y = 0` maps directly to UV `v = 0` (dorsal)
 * and `y = height` maps directly to UV `v = 1` (ventral).
 */
export interface SpeciesThreeTextures {
  albedoMap: THREE.CanvasTexture | null;
  bumpMap: THREE.CanvasTexture | null;
  emissiveMap: THREE.CanvasTexture | null;
  finAlbedoMap: THREE.CanvasTexture | null;
  finAlphaMap: THREE.CanvasTexture | null;
  dispose: () => void;
}

/**
 * Standard builder signature for every 3D species archetype constructor.
 */
export type Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
) => Fish3DInstance;

/**
 * Parametric anatomical cross-section loft specification for `createLoftedBodyGeometry`.
 *
 * Coordinate convention:
 * - Spine runs along X from snout `+length/2` (`u = 0`) to tail peduncle `-length/2` (`u = 1`).
 * - `dorsalY(u)` >= 0: height above `spineCurveY(u)` toward +Y.
 * - `ventralY(u)` >= 0: depth below `spineCurveY(u)` toward -Y (negative values also safely handled via `Math.abs`).
 * - `halfWidthZ(u)` >= 0: lateral half-width along ±Z.
 */
export interface LoftProfile {
  /** Longitudinal cross-section rings from snout (`u = 0`) to tail (`u = 1`). Default 48. */
  segmentsLength?: number;
  /** Radial vertices around each cross-section perimeter. Default 32. */
  segmentsRadial?: number;
  /** Total snout-to-tail body length in local 3D units (centered around X = 0). */
  length: number;
  /** Upper dorsal height above spine centerline at normalized station `u ∈ [0, 1]`. */
  dorsalY: (u: number) => number;
  /** Lower ventral depth below spine centerline at normalized station `u ∈ [0, 1]`. */
  ventralY: (u: number) => number;
  /** Lateral half-width (Z extent) at normalized station `u ∈ [0, 1]`. */
  halfWidthZ: (u: number) => number;
  /**
   * Superellipse exponent `n(u)` controlling cross-section fullness:
   * - `2.0`: classic elliptical/ovoid fish cross-section (default)
   * - `> 2.0`: fuller/boxier shoulders (whales, boxfish, turtles)
   * - `< 2.0`: sharper dorsal/ventral keel (angelfish, tangs)
   */
  superPower?: (u: number) => number;
  /** Vertical spine centerline offset Y(u) along the body (default 0). */
  spineCurveY?: (u: number) => number;
  /** Optional recessed mouth cavity sculpted into the snout (`u <= uMax`). */
  mouthIndent?: {
    uMax: number;
    depth: number;
    yOffset: number;
  };
  /** Optional subtle 3D gill-cover (operculum) lateral ridge flare around station `u`. */
  operculumFlare?: {
    u: number;
    width: number;
    amount: number;
  };
  /**
   * UV vertical layout:
   * - `'flank-mirrored'` (default): `v = 0` at dorsal ridge, `v = 0.5` at ±Z midline, `v = 1` at ventral belly.
   * - `'dorsal-ventral-split'`: identical seamless mapping (`v ∈ [0, 0.5]` dorsal top, `v ∈ [0.5, 1]` ventral bottom).
   */
  uvMode?: 'flank-mirrored' | 'dorsal-ventral-split';
}

/**
 * Specification for a 3D sculpted fin blade (`createCurvedFinGeometry`).
 * Creates a true closed 3D volume: thick fleshy attachment along `rootCurve` tapering
 * smoothly to a razor-thin translucent membrane along `outerCurve`.
 */
export interface FinMeshSpec {
  /** 3D points along the body attachment root (ordered front/top `v = 0` -> rear/bottom `v = 1`). */
  rootCurve: [number, number, number][];
  /** 3D points along the outer free margin (matching order front/top `v = 0` -> rear/bottom `v = 1`). */
  outerCurve: [number, number, number][];
  /** Subdivisions across fin span from root (`u = 0`) to tip (`u = 1`). Default 12. */
  subdivisionsU?: number;
  /** Subdivisions along fin chord from front/top (`v = 0`) to rear/bottom (`v = 1`). Default 20. */
  subdivisionsV?: number;
  /** Half-thickness at the fleshy root (`u = 0`). Default 0.022. */
  baseThickness?: number;
  /** Half-thickness at the outer membrane edge (`u = 1`). Default 0.002. */
  tipThickness?: number;
  /** Material rendering hint; geometry itself has outward normals on both faces. Default true. */
  doubleSided?: boolean;
  /** Multiplier for `aFinFlex` vertex attribute (`0` at root -> `flexWeight` at tip). Default 1.0. */
  flexWeight?: number;
  /** Lateral placement sign: `-1` right (-Z), `0` median dorsal/anal/caudal, `+1` left (+Z). Default 0. */
  sideSign?: -1 | 0 | 1;
  /** Optional slight hydrofoil cup/camber along the fin span (default 0). */
  camber?: number;
  /**
   * Optional fish body length used to populate `aSpineT` from vertex X positions so median fins
   * deform in lockstep with the body's GPU swimming wave. When omitted, `aSpineT` is set to `-1`
   * so the shader can infer or skip body-spine displacement as configured.
   */
  bodyLength?: number;
}

/**
 * Specification for paired multi-part anatomical 3D eyes (`createAnatomicalEyePair`).
 * Eyes are placed symmetrically at `(x, y, +z)` and `(x, y, -z)`.
 */
export interface EyePairSpec {
  /** Longitudinal X coordinate (positive toward snout). */
  x: number;
  /** Vertical Y coordinate. */
  y: number;
  /** Lateral half-separation distance along +Z / -Z (positive value). */
  z: number;
  /** Eyeball radius in local 3D units. */
  radius: number;
  /** CSS hex color string for the metallic radial iris. */
  irisColor: string;
  /** Use vertical/horizontal slit pupil (e.g. sharks, cephalopods) instead of round pupil. */
  slitPupil?: boolean;
  /** Additional outward forward yaw rotation in radians so eyes angle slightly forward. Default 0.16. */
  yawOffset?: number;
}

/**
 * Specification for 3D hydrofoil wing / flipper surfaces (`createWingSurfaceGeometry`).
 * Supports both bilateral swept wing bodies (Manta Ray, Eagle Ray) and single articulated flippers
 * (Sea Turtle flippers, whale pectorals).
 */
export interface WingSurfaceSpec {
  /** Half-wingspan along +Z (total bilateral span is `2 * halfSpan`). */
  halfSpan: number;
  /** Leading edge X coordinate as a function of normalized span `s ∈ [0, 1]` (0 = root/center, 1 = wingtip). */
  leadingEdgeX: (s: number) => number;
  /** Trailing edge X coordinate as a function of normalized span `s ∈ [0, 1]` (must be <= leadingEdgeX). */
  trailingEdgeX: (s: number) => number;
  /** Maximum airfoil half-thickness Y as a function of normalized span `s ∈ [0, 1]`. */
  thickness: (s: number) => number;
  /** Optional vertical camber / dihedral arch Y offset as a function of `(s, c)` where `c ∈ [0, 1]` is chord (0 = leading, 1 = trailing). */
  camberY?: (s: number, c: number) => number;
  /** Spanwise subdivisions per wing half (default 28). */
  segmentsSpan?: number;
  /** Chordwise subdivisions from leading to trailing edge (default 24). */
  segmentsChord?: number;
  /**
   * - `'bilateral'` (default): builds complete symmetric ±Z wing body (Manta/Eagle Ray) with
   *   seamless UV mapping (`u` from nose to tail across global X, `v ∈ [0, 0.5]` dorsal, `v ∈ [0.5, 1.0]` ventral).
   * - `'single-left'` / `'single-right'`: builds a single +Z or -Z flipper/wing rooted at `z = 0`,
   *   with fin UV mapping (`u` root-to-tip along span, `v` leading-to-trailing along chord).
   */
  mode?: 'bilateral' | 'single-left' | 'single-right';
  /** Optional anterior/posterior X bounds for bilateral UV `u` normalization. Auto-detected if omitted. */
  uvBoundsX?: { frontX: number; backX: number };
}

/**
 * Live uniform dictionary driving the GPU vertex swim deformation & fragment underwater optics.
 */
export interface UnderwaterUniforms {
  uTime: { value: number };
  uPhase: { value: number };
  uSwimAmp: { value: number };
  uSwimFreq: { value: number };
  uTurnBend: { value: number };
  uScared: { value: number };
  uBodyLength: { value: number };
  uFollowBodyWave: { value: number };
  uCausticsIntensity: { value: number };
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uRimPower: { value: number };
  uSssColor: { value: THREE.Color };
  uSssStrength: { value: number };
  uLightMode: { value: number };
}

/**
 * Configuration options for `createUnderwaterFishMaterial`.
 */
export interface UnderwaterMaterialOptions {
  /** Target fish species (used for default colors, sheen, bioluminescence, translucency). */
  species: FishSpecies;
  /** Cached Three.js textures from `getOrCreateSpeciesTextures(species)`. */
  textures: SpeciesThreeTextures;
  /** Biomechanical GPU swimming deformation mode. */
  swimMode: SwimMode;
  /** Set true for fin / membrane / jellyfish-frill meshes (uses fin maps, double-sided, SSS translucency). */
  isFin?: boolean;
  /** Body length in local 3D units (helps align `aSpineT` fallback for median fins & turn bending). Default 2.0. */
  bodyLength?: number;
  /** Whether a fin mesh should also follow the body's spine wave (true for median fins, false for JS-pivoted pectorals). Default true for median fins. */
  followBodyWave?: boolean;
  /** Base swim wave amplitude in local 3D units. */
  swimAmp?: number;
  /** Spatial wave frequency along the body/wing. */
  swimFreq?: number;
  /** Override material roughness (0..1). */
  roughness?: number;
  /** Override material metalness (0..1). */
  metalness?: number;
  /** Override wet clearcoat intensity (0..1). */
  clearcoat?: number;
  /** Override clearcoat roughness (0..1). */
  clearcoatRoughness?: number;
  /** Override bump scale (default ~0.025 for body, ~0.015 for fins). */
  bumpScale?: number;
  /** Override base diffuse color tint (default '#ffffff' when albedoMap exists). */
  color?: THREE.ColorRepresentation;
  /** Override opacity (for translucent fins, jellyfish, glass fish). */
  opacity?: number;
  /** Explicitly force transparency mode. */
  transparent?: boolean;
  /** Override depthWrite behavior (defaults to false for strongly translucent surfaces). */
  depthWrite?: boolean;
  /** Override side rendering (`THREE.FrontSide` or `THREE.DoubleSide`). */
  side?: THREE.Side;
  /** Override Fresnel wet rim highlight color. */
  rimColor?: THREE.ColorRepresentation;
  /** Override Fresnel rim intensity. */
  rimStrength?: number;
  /** Override backlit subsurface scattering tint color. */
  sssColor?: THREE.ColorRepresentation;
  /** Override backlit subsurface scattering intensity. */
  sssStrength?: number;
  /** Override emissive map intensity (default 1.15 when emissiveMap is present). */
  emissiveIntensity?: number;
  /** Override default dorsal caustic intensity multiplier. */
  causticsIntensity?: number;
  /** Use solid color instead of species albedo texture (useful for solid sclera/horns/spines/teeth). */
  useSpeciesTexture?: boolean;
}
