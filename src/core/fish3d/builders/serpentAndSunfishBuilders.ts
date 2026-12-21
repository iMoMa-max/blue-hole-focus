/**
 * 3D Sea-Serpent & Ocean Sunfish Sculptors for Blue Hole Focus.
 *
 * Archetypes & Full Variant Coverage (6 species across 3 builders):
 * 1. `buildRibbonEel3D`  — Blue Ribbon Eel (`ribbon-eel`), Snowflake Moray (`snowflake-moray`),
 *                          Green Moray Eel (`green-moray`), Pelican / Gulper Eel (`pelican-eel`)
 * 2. `buildOarfish3D`    — Giant Oarfish (`giant-oarfish`)
 * 3. `buildSunfish3D`    — Ocean Sunfish / Mola mola (`ocean-sunfish`)
 *
 * Coordinate & UV Conventions (aligned 1:1 with geometryUtils.ts, underwaterMaterial.ts, textureGenerator.ts):
 * - Local space: +X forward (snout), -X backward (tail), +Y dorsal (up), -Y ventral (down), ±Z lateral.
 * - Centered near (0, 0, 0) with canonical span ≈ 2.1–2.4 units.
 * - All CanvasTextures use `flipY = false`: v=0 dorsal -> v=0.5 lateral midline -> v=1 ventral belly.
 * - Strictly null-safe when `textures.albedoMap === null` (Vitest / headless Node).
 * - `dispose()` disposes ONLY instance-owned geometries & materials — NEVER shared cached `textures`.
 */

import * as THREE from 'three';
import type { FishSpecies } from '../../fishCatalog';
import {
  createAnatomicalEyePair,
  createCurvedFinGeometry,
  createLoftedBodyGeometry,
  createTaperedTubeGeometry,
  createWingSurfaceGeometry,
  sanitizeBufferGeometry,
} from '../geometryUtils';
import type {
  FinMeshSpec,
  Fish3DBuilderFn,
  Fish3DInstance,
  Fish3DUpdateParams,
  LoftProfile,
  SpeciesThreeTextures,
  SwimMode,
  UnderwaterMaterialOptions,
  UnderwaterUniforms,
} from '../types';
import {
  createBioluminescentGlowMaterial,
  createUnderwaterFishMaterial,
  updateUnderwaterUniforms,
} from '../underwaterMaterial';

// ============================================================================
// Shared Anatomical Math, Surface Sampling, UV & Disposal Utilities
// ============================================================================

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(edge1 - edge0, 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

function gauss(x: number, center: number, width: number): number {
  const d = (x - center) / Math.max(width, 1e-5);
  return Math.exp(-d * d);
}

function stationX(length: number, u: number): number {
  return length * (0.5 - u);
}

function evaluateSpineY(profile: LoftProfile, u: number): number {
  const uu = clamp(u, 0, 1);
  return profile.spineCurveY ? profile.spineCurveY(uu) : 0;
}

function evaluateDorsalY(profile: LoftProfile, u: number): number {
  const uu = clamp(u, 0, 1);
  return evaluateSpineY(profile, uu) + Math.max(0, profile.dorsalY(uu));
}

function evaluateVentralY(profile: LoftProfile, u: number): number {
  const uu = clamp(u, 0, 1);
  return evaluateSpineY(profile, uu) - Math.max(0, Math.abs(profile.ventralY(uu)));
}

/**
 * Evaluates exact lateral skin surface Z on a `LoftProfile` at station `u` and world `y`.
 * Matches `createLoftedBodyGeometry` superellipse cross-section math identically.
 */
function evaluateLoftSurfaceZ(profile: LoftProfile, uRaw: number, yWorld: number): number {
  const u = clamp(uRaw, 0, 1);
  const spineY = evaluateSpineY(profile, u);
  const dy = yWorld - spineY;
  const h =
    dy >= 0
      ? Math.max(profile.dorsalY(u), 1e-4)
      : Math.max(Math.abs(profile.ventralY(u)), 1e-4);
  const halfW = Math.max(0, profile.halfWidthZ(u));
  const n = clamp(profile.superPower ? profile.superPower(u) : 2.0, 0.6, 8.0);
  const ratio = clamp(Math.abs(dy) / h, 0, 0.995);
  const inside = Math.max(0, 1 - Math.pow(ratio, n));
  return halfW * Math.pow(inside, 1 / n);
}

function computeEyePlacementZ(
  profile: LoftProfile,
  uEye: number,
  yEye: number,
  radius: number,
): number {
  const zSurf = evaluateLoftSurfaceZ(profile, uEye, yEye);
  return Math.max(radius * 0.48, zSurf - radius * 0.18);
}

/**
 * Mirrors the exact GLSL `carangiform` GPU vertex displacement at longitudinal station `u`
 * so JS-pivoted jaws, eyes, nostrils, crown plumes, pelvic streamers, and tail-tip photophores
 * stay 100% locked onto the swimming spine during every wave and yaw turn.
 */
function computeCarangiformZ(
  u: number,
  bodyLength: number,
  swimAmp: number,
  swimFreq: number,
  params: Fish3DUpdateParams,
): number {
  const t = clamp(u, 0, 1.5);
  const amp = swimAmp * (1 + clamp(params.scaredLevel, 0, 1) * 0.58);
  const env = t <= 1e-5 ? 0 : Math.pow(t, 1.8);
  const waveZ = Math.sin(t * swimFreq - params.phase) * amp * env;
  const bendEnv = (t <= 1e-5 ? 0 : Math.pow(t, 1.45)) - 0.18 * clamp(t, 0, 1);
  const bendZ = clamp(params.turnBend, -1.25, 1.25) * bodyLength * 0.22 * bendEnv;
  return waveZ + bendZ;
}

/**
 * Approximates local lateral yaw angle `atan2(dz, -dx)` of the GPU carangiform wave at station `u`.
 */
function computeCarangiformYaw(
  u: number,
  bodyLength: number,
  swimAmp: number,
  swimFreq: number,
  params: Fish3DUpdateParams,
): number {
  const eps = 0.015;
  const u0 = clamp(u - eps, 0, 1.2);
  const u1 = clamp(u + eps, 0, 1.2);
  const z0 = computeCarangiformZ(u0, bodyLength, swimAmp, swimFreq, params);
  const z1 = computeCarangiformZ(u1, bodyLength, swimAmp, swimFreq, params);
  const dx = Math.max((u1 - u0) * bodyLength, 1e-4);
  return Math.atan2(z0 - z1, dx);
}

/**
 * Synchronizes `aSpineT` and `aFinFlex` attributes on auxiliary body-mounted geometries
 * so they deform in exact lockstep with the main body's GPU swimming wave.
 */
function syncSwimAttributes(
  geometry: THREE.BufferGeometry,
  bodyLength: number,
  flexEval: number | ((x: number, y: number, z: number, oldFlex: number) => number),
  spineOverride?: (x: number, y: number, z: number) => number,
): THREE.BufferGeometry {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return geometry;

  const count = posAttr.count;
  const oldFlexAttr = geometry.getAttribute('aFinFlex');
  const spineTs = new Float32Array(count);
  const finFlexes = new Float32Array(count);
  const safeLen = Math.max(bodyLength, 0.05);

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const prevFlex = oldFlexAttr ? oldFlexAttr.getX(i) : 0;

    spineTs[i] = spineOverride
      ? spineOverride(x, y, z)
      : clamp((safeLen * 0.5 - x) / safeLen, 0, 1.65);

    finFlexes[i] =
      typeof flexEval === 'number' ? flexEval : clamp(flexEval(x, y, z, prevFlex), 0, 1.5);
  }

  geometry.setAttribute('aSpineT', new THREE.BufferAttribute(spineTs, 1));
  geometry.setAttribute('aFinFlex', new THREE.BufferAttribute(finFlexes, 1));
  return geometry;
}

/**
 * Remaps UVs of a sculpted appendage mesh onto a compact patch of the species body map
 * so jaws, lips, nostrils, and pouches inherit coherent skin color & dermal bump detail.
 */
function remapUVsToPatch(
  geometry: THREE.BufferGeometry,
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number,
): THREE.BufferGeometry {
  const uvAttr = geometry.getAttribute('uv');
  if (!uvAttr) return geometry;
  for (let i = 0; i < uvAttr.count; i++) {
    const u = clamp(uvAttr.getX(i), 0, 1);
    const v = clamp(uvAttr.getY(i), 0, 1);
    uvAttr.setXY(i, lerp(uMin, uMax, u), lerp(vMin, vMax, v));
  }
  uvAttr.needsUpdate = true;
  return geometry;
}

/**
 * Creates a custom-tinted translucent fin material preserving the species' organic
 * fin-ray `finAlphaMap` (for scalloped margin alpha & fine ray bump relief).
 * Strictly null-safe when `textures.finAlphaMap === null` (Vitest / headless Node).
 */
function createTintedRayFinMaterial(
  opts: Omit<UnderwaterMaterialOptions, 'isFin' | 'useSpeciesTexture'> & {
    color: THREE.ColorRepresentation;
    useAlphaMap?: boolean;
  },
): { material: THREE.MeshPhysicalMaterial; uniforms: UnderwaterUniforms } {
  const { useAlphaMap = true, ...rest } = opts;
  const res = createUnderwaterFishMaterial({
    ...rest,
    isFin: true,
    useSpeciesTexture: false,
    transparent: rest.transparent ?? true,
    side: rest.side ?? THREE.DoubleSide,
  });
  if (useAlphaMap && opts.textures.finAlphaMap) {
    res.material.alphaMap = opts.textures.finAlphaMap;
    res.material.bumpMap = opts.textures.finAlphaMap;
    res.material.bumpScale = opts.bumpScale ?? 0.014;
    res.material.alphaTest = 0.015;
    res.material.needsUpdate = true;
  }
  return res;
}

/**
 * Creates a mirrored left (+Z) / right (-Z) pair of articulated fin pivots mounted flush
 * onto the body flank at `(x, y, ±z)` with `followBodyWave: false`.
 */
interface PairedFinRig {
  leftPivot: THREE.Group;
  rightPivot: THREE.Group;
  baseZ: number;
  baseY: number;
  baseX: number;
  u: number;
}

function createMirroredPairedFinRig(
  parent: THREE.Group,
  profile: LoftProfile,
  opts: {
    name: string;
    u: number;
    y: number;
    embedZ?: number;
    rootCurvePosZ: [number, number, number][];
    outerCurvePosZ: [number, number, number][];
    baseThickness?: number;
    tipThickness?: number;
    subdivisionsU?: number;
    subdivisionsV?: number;
    camber?: number;
    flexWeight?: number;
    material: THREE.Material;
  },
): PairedFinRig {
  const x = stationX(profile.length, opts.u);
  const surfaceZ = evaluateLoftSurfaceZ(profile, opts.u, opts.y);
  const baseZ = Math.max(0.01, surfaceZ - (opts.embedZ ?? 0.012));

  const mirrorZ = (pts: [number, number, number][]): [number, number, number][] =>
    pts.map(([px, py, pz]) => [px, py, -pz]);

  const commonSpec: Omit<FinMeshSpec, 'rootCurve' | 'outerCurve' | 'sideSign'> = {
    baseThickness: opts.baseThickness ?? 0.014,
    tipThickness: opts.tipThickness ?? 0.002,
    subdivisionsU: opts.subdivisionsU ?? 10,
    subdivisionsV: opts.subdivisionsV ?? 14,
    camber: opts.camber ?? 0.012,
    flexWeight: opts.flexWeight ?? 1.0,
    bodyLength: profile.length,
  };

  const geoLeft = createCurvedFinGeometry({
    ...commonSpec,
    rootCurve: opts.rootCurvePosZ,
    outerCurve: opts.outerCurvePosZ,
    sideSign: 1,
  });
  const geoRight = createCurvedFinGeometry({
    ...commonSpec,
    rootCurve: mirrorZ(opts.rootCurvePosZ),
    outerCurve: mirrorZ(opts.outerCurvePosZ),
    sideSign: -1,
  });

  const leftPivot = new THREE.Group();
  leftPivot.name = `${opts.name}-left-posZ`;
  leftPivot.position.set(x, opts.y, baseZ);
  leftPivot.add(new THREE.Mesh(geoLeft, opts.material));

  const rightPivot = new THREE.Group();
  rightPivot.name = `${opts.name}-right-negZ`;
  rightPivot.position.set(x, opts.y, -baseZ);
  rightPivot.add(new THREE.Mesh(geoRight, opts.material));

  parent.add(leftPivot, rightPivot);

  return { leftPivot, rightPivot, baseZ, baseY: opts.y, baseX: x, u: opts.u };
}

let cachedRoseBloomTexture: THREE.CanvasTexture | null = null;

/**
 * Returns a cached 128×128 radial Gaussian glow texture for soft volumetric rose-crimson
 * bioluminescent blooms (Pelican Eel tail-tip photophore). Strictly reaches `rgba(0,0,0,0)`
 * well before the quad boundary so sprites never exhibit a hard circular or square edge.
 * Returns `null` cleanly in Node/Vitest environments.
 */
function getOrCreateRoseBloomTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  if (cachedRoseBloomTexture) {
    return cachedRoseBloomTexture;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const c = size * 0.5;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0.0, 'rgba(255, 245, 247, 1.0)');
  grad.addColorStop(0.14, 'rgba(254, 205, 211, 0.84)');
  grad.addColorStop(0.3, 'rgba(251, 113, 133, 0.46)');
  grad.addColorStop(0.5, 'rgba(244, 63, 94, 0.18)');
  grad.addColorStop(0.7, 'rgba(190, 18, 60, 0.048)');
  grad.addColorStop(0.86, 'rgba(136, 19, 55, 0.008)');
  grad.addColorStop(0.96, 'rgba(0, 0, 0, 0.0)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  cachedRoseBloomTexture = tex;
  return tex;
}

/**
 * Safely disposes every BufferGeometry and Material owned by an instance's scene graph.
 * Strictly NEVER disposes shared cached CanvasTextures (`SpeciesThreeTextures` or shared bloom textures).
 */
function disposeInstanceHierarchy(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) {
        geometries.add(obj.geometry);
      }
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          if (m) materials.add(m);
        }
      } else if (obj.material) {
        materials.add(obj.material);
      }
    } else if (obj instanceof THREE.Sprite) {
      if (obj.material) {
        materials.add(obj.material);
      }
    }
  });

  for (const g of geometries) {
    g.dispose();
  }
  for (const m of materials) {
    m.dispose();
  }
}

// ============================================================================
// 1A. BLUE RIBBON EEL (`ribbon-eel` — 幽蓝丝带鳗)
// ============================================================================

function buildBlueRibbonEel3D(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 2.26;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = 0.16;
  const swimFreq = 5.2;

  // Sleek laterally compressed serpentine cobalt-blue ribbon profile in a graceful vertical S-pose
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 64,
    segmentsRadial: 28,
    spineCurveY: (u) => {
      const onset = smoothstep(0.05, 0.24, u);
      const decay = 1 - 0.18 * smoothstep(0.7, 1.0, u);
      return Math.sin((u - 0.1) * Math.PI * 2.1) * 0.088 * onset * decay;
    },
    dorsalY: (u) => {
      const snout = smoothstep(0.0, 0.055, u);
      const brow = 0.036 + 0.034 * gauss(u, 0.068, 0.036);
      const neckDip = -0.012 * gauss(u, 0.13, 0.04);
      const ribbon = 0.086 * (1 - 0.42 * Math.pow(u, 1.35)) * (1 - 0.72 * smoothstep(0.84, 1.0, u));
      return Math.max(0.008, (brow * (1 - smoothstep(0.08, 0.18, u)) + ribbon * smoothstep(0.03, 0.14, u) + neckDip) * snout);
    },
    ventralY: (u) => {
      const snout = smoothstep(0.0, 0.06, u);
      const jawUnder = 0.024 * (1 - smoothstep(0.07, 0.16, u));
      const ribbon = 0.078 * (1 - 0.44 * Math.pow(u, 1.35)) * (1 - 0.74 * smoothstep(0.84, 1.0, u));
      return Math.max(0.007, (jawUnder + ribbon * smoothstep(0.04, 0.14, u)) * snout);
    },
    halfWidthZ: (u) => {
      const snout = smoothstep(0.0, 0.045, u);
      const headW = 0.044 * gauss(u, 0.078, 0.055);
      const ribbonW = 0.042 * (1 - 0.56 * Math.pow(u, 1.15)) * (1 - 0.76 * smoothstep(0.86, 1.0, u));
      return Math.max(0.005, (headW + ribbonW) * snout);
    },
    superPower: (u) => lerp(2.1, 1.55, smoothstep(0.12, 0.85, u)),
    mouthIndent: {
      uMax: 0.095,
      depth: 0.045,
      yOffset: -0.018,
    },
  };

  const allUniforms: UnderwaterUniforms[] = [];

  // Electric Cobalt-Blue Ribbon Body Material
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#0284c7',
    roughness: 0.2,
    metalness: 0.16,
    clearcoat: 0.94,
    clearcoatRoughness: 0.08,
    rimColor: '#38bdf8',
    rimStrength: 0.64,
    sssColor: '#38bdf8',
    sssStrength: 0.26,
    causticsIntensity: 0.48,
  });
  allUniforms.push(bodyMatRes.uniforms);

  const bodyGeo = createLoftedBodyGeometry(profile);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMatRes.material);
  bodyMesh.name = 'ribbon-eel-body';
  group.add(bodyMesh);

  // Continuous Full-Length Bright Golden-Yellow Undulating Dorsal Ribbon Fin
  const dorsalFinMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: '#facc15',
    roughness: 0.22,
    metalness: 0.08,
    clearcoat: 0.82,
    opacity: 0.93,
    rimColor: '#fef08a',
    rimStrength: 0.7,
    sssColor: '#fde047',
    sssStrength: 0.78,
    useAlphaMap: false,
  });
  allUniforms.push(dorsalFinMatRes.uniforms);

  const dorsalSamples = 28;
  const dorsalRoot: [number, number, number][] = [];
  const dorsalOuter: [number, number, number][] = [];
  for (let i = 0; i <= dorsalSamples; i++) {
    const t = i / dorsalSamples;
    const u = lerp(0.068, 0.992, t);
    const x = stationX(bodyLength, u);
    const yTop = evaluateDorsalY(profile, u);
    const rise = smoothstep(0.0, 0.07, t) * (1 - 0.78 * smoothstep(0.86, 1.0, t));
    const scallop = 1 + 0.11 * Math.sin(t * Math.PI * 11);
    const finH = (0.045 + 0.135 * rise) * scallop;
    const zRuffle = Math.sin(t * Math.PI * 9.5) * 0.018 * rise;
    dorsalRoot.push([x, yTop - 0.011, 0]);
    dorsalOuter.push([x - 0.028 * rise, yTop + finH, zRuffle]);
  }
  const dorsalFinGeo = createCurvedFinGeometry({
    rootCurve: dorsalRoot,
    outerCurve: dorsalOuter,
    subdivisionsU: 12,
    subdivisionsV: 76,
    baseThickness: 0.012,
    tipThickness: 0.0018,
    flexWeight: 1.38,
    bodyLength,
  });
  const dorsalFinMesh = new THREE.Mesh(dorsalFinGeo, dorsalFinMatRes.material);
  dorsalFinMesh.name = 'ribbon-eel-golden-dorsal-ribbon';
  group.add(dorsalFinMesh);

  // Continuous Ventral Anal Ribbon Fin (cobalt-blue to bright yellow rim)
  const analFinMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: '#38bdf8',
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.78,
    opacity: 0.86,
    rimColor: '#fde047',
    rimStrength: 0.56,
    sssColor: '#7dd3fc',
    sssStrength: 0.62,
  });
  allUniforms.push(analFinMatRes.uniforms);

  const analSamples = 20;
  const analRoot: [number, number, number][] = [];
  const analOuter: [number, number, number][] = [];
  for (let i = 0; i <= analSamples; i++) {
    const t = i / analSamples;
    const u = lerp(0.32, 0.992, t);
    const x = stationX(bodyLength, u);
    const yBot = evaluateVentralY(profile, u);
    const rise = smoothstep(0.0, 0.12, t) * (1 - 0.72 * smoothstep(0.86, 1.0, t));
    const finH = (0.02 + 0.068 * rise) * (1 + 0.09 * Math.sin(t * Math.PI * 8));
    analRoot.push([x, yBot + 0.009, 0]);
    analOuter.push([x - 0.02 * rise, yBot - finH, -Math.sin(t * Math.PI * 7.5) * 0.012 * rise]);
  }
  const analFinGeo = createCurvedFinGeometry({
    rootCurve: analRoot,
    outerCurve: analOuter,
    subdivisionsU: 10,
    subdivisionsV: 48,
    baseThickness: 0.009,
    tipThickness: 0.0015,
    flexWeight: 1.25,
    bodyLength,
  });
  const analFinMesh = new THREE.Mesh(analFinGeo, analFinMatRes.material);
  analFinMesh.name = 'ribbon-eel-anal-ribbon';
  group.add(analFinMesh);

  // Slender Sculpted Dragon Head Assembly (pivoted at u=0.065 to track subtle anterior sway)
  const headRig = new THREE.Group();
  headRig.name = 'ribbon-eel-head-rig';
  group.add(headRig);

  // Golden Accent Material for Iconic Flared Leaf-Nostril Trumpets, Jaw Margin & Chin Barbels
  const goldAccentMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#facc15'),
    emissive: new THREE.Color('#eab308'),
    emissiveIntensity: 0.22,
    roughness: 0.24,
    metalness: 0.12,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
    side: THREE.DoubleSide,
  });

  const innerMouthMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#1e1b4b'),
    roughness: 0.55,
    metalness: 0.05,
    clearcoat: 0.45,
  });

  const toothMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#fef9c3'),
    roughness: 0.12,
    metalness: 0.05,
    clearcoat: 0.95,
    transparent: true,
    opacity: 0.88,
  });

  // Slender sculpted upper snout tip extension + bright golden upper lip ridge
  const snoutTipX = stationX(bodyLength, 0.0);
  const upperJawGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(snoutTipX - 0.14, 0.002, 0),
      new THREE.Vector3(snoutTipX - 0.04, 0.008, 0),
      new THREE.Vector3(snoutTipX + 0.055, 0.004, 0),
    ],
    (t) => lerp(0.036, 0.015, t),
    14,
    14,
    true,
  );
  upperJawGeo.scale(1, 0.72, 0.92);
  remapUVsToPatch(upperJawGeo, 0.0, 0.08, 0.15, 0.45);
  // Pin aSpineT slightly above shader's 0.0001 guard so headRig's rigid wave tracking is never doubled
  syncSwimAttributes(upperJawGeo, bodyLength, 0, () => 0.0002);
  headRig.add(new THREE.Mesh(upperJawGeo, bodyMatRes.material));

  // Articulated Slender Dragon Lower Jaw (opens rhythmically for gill breathing)
  const jawPivot = new THREE.Group();
  jawPivot.name = 'ribbon-eel-lower-jaw';
  jawPivot.position.set(stationX(bodyLength, 0.082), -0.022, 0);
  headRig.add(jawPivot);

  const lowerJawGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.095, -0.012, 0),
      new THREE.Vector3(0.215, -0.004, 0),
      new THREE.Vector3(0.245, 0.006, 0),
    ],
    (t) => lerp(0.03, 0.013, t),
    16,
    14,
    true,
  );
  lowerJawGeo.scale(1, 0.65, 0.88);
  jawPivot.add(new THREE.Mesh(lowerJawGeo, goldAccentMat));

  // Dark inner oral cavity nestling inside the agape dragon mouth
  const throatGeo = sanitizeBufferGeometry(new THREE.SphereGeometry(0.028, 12, 10));
  throatGeo.scale(2.4, 0.68, 0.72);
  const throatMesh = new THREE.Mesh(throatGeo, innerMouthMat);
  throatMesh.position.set(0.085, 0.012, 0);
  jawPivot.add(throatMesh);

  // Delicate tiny needle teeth along upper and lower dragon jaws
  const tinyToothGeo = sanitizeBufferGeometry(new THREE.ConeGeometry(0.0038, 0.017, 6));
  for (let i = 0; i < 6; i++) {
    const f = i / 5;
    for (const side of [-1, 1] as const) {
      const zOff = side * lerp(0.021, 0.009, f);
      // Upper tooth pointing down-back
      const ut = new THREE.Mesh(tinyToothGeo, toothMat);
      ut.position.set(lerp(snoutTipX - 0.09, snoutTipX + 0.035, f), -0.006, zOff);
      ut.rotation.set(0, 0, Math.PI - 0.22);
      headRig.add(ut);

      // Lower tooth pointing up-back
      const lt = new THREE.Mesh(tinyToothGeo, toothMat);
      lt.position.set(lerp(0.085, 0.215, f), 0.004, zOff * 0.92);
      lt.rotation.set(0, 0, 0.2);
      jawPivot.add(lt);
    }
  }

  // 3 Iconic Golden Chin Barbels dangling from lower jaw tip
  for (let b = -1; b <= 1; b++) {
    const barbelLen = b === 0 ? 0.052 : 0.038;
    const barbelGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.23, -0.006, b * 0.009),
        new THREE.Vector3(0.245, -0.014 - barbelLen * 0.45, b * 0.015),
        new THREE.Vector3(0.258, -0.012 - barbelLen, b * 0.02),
      ],
      (t) => lerp(0.005, 0.0014, t),
      8,
      6,
      true,
    );
    jawPivot.add(new THREE.Mesh(barbelGeo, goldAccentMat));
  }

  // ICONIC FLARED GOLDEN LEAF-NOSTRIL TRUMPETS on Snout Tip (signature of Blue Ribbon Eel!)
  const nostrilPivots: { pivot: THREE.Group; side: 1 | -1 }[] = [];
  for (const side of [1, -1] as const) {
    const nostrilPivot = new THREE.Group();
    nostrilPivot.name = side > 0 ? 'ribbon-eel-nostril-left' : 'ribbon-eel-nostril-right';
    nostrilPivot.position.set(snoutTipX + 0.025, 0.02, side * 0.014);
    headRig.add(nostrilPivot);
    nostrilPivots.push({ pivot: nostrilPivot, side });

    // Tubular golden nostril stalk
    const stalkGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.028, 0.022, side * 0.016),
        new THREE.Vector3(0.058, 0.044, side * 0.032),
      ],
      (t) => lerp(0.007, 0.014, t),
      10,
      10,
      true,
    );
    nostrilPivot.add(new THREE.Mesh(stalkGeo, goldAccentMat));

    // Flared leaf-petal trumpet cup fanning dramatically at the nostril tip
    const leafGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.036, 0.026, side * 0.018],
        [0.048, 0.036, side * 0.025],
        [0.058, 0.045, side * 0.031],
      ],
      outerCurve: [
        [0.088, 0.022, side * 0.052],
        [0.104, 0.056, side * 0.068],
        [0.072, 0.082, side * 0.048],
      ],
      subdivisionsU: 8,
      subdivisionsV: 12,
      baseThickness: 0.006,
      tipThickness: 0.0016,
      camber: side * 0.014,
      sideSign: side,
    });
    nostrilPivot.add(new THREE.Mesh(leafGeo, goldAccentMat));
  }

  // Vivid Golden-Yellow Dragon Eyes
  const uEye = 0.058;
  const yEye = evaluateSpineY(profile, uEye) + 0.028;
  const eyeRadius = 0.026;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius) + 0.006,
    radius: eyeRadius,
    irisColor: species.traits?.eyeColor ?? '#fef08a',
    yawOffset: 0.28,
  });
  headRig.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.25,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const scared = clamp(params.scaredLevel, 0, 1);

      // Lock anterior dragon head to spine wave
      const headZ = computeCarangiformZ(0.05, bodyLength, swimAmp, swimFreq, params);
      headRig.position.z = headZ;
      headRig.rotation.y = computeCarangiformYaw(0.05, bodyLength, swimAmp, swimFreq, params) * 0.45;

      // Iconic rhythmic ribbon-eel jaw respiration (constantly pumping water across gills)
      const jawPulse = 0.5 + 0.5 * Math.sin(params.timeSec * (2.2 + scared * 2.0));
      jawPivot.rotation.z = -(0.14 + jawPulse * 0.14 + scared * 0.16);

      // Delicate flare flutter on golden leaf-nostril trumpets
      const flare = Math.sin(params.timeSec * 3.1 + params.phase * 0.4) * 0.08;
      for (const { pivot, side } of nostrilPivots) {
        pivot.rotation.y = side * flare;
        pivot.rotation.z = flare * 0.5;
      }
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
}

// ============================================================================
// 1B. MORAY EELS (`snowflake-moray` & `green-moray`)
// ============================================================================

function buildMorayEel3D(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const isGreenMoray = species.id === 'green-moray';
  const bodyLength = isGreenMoray ? 2.3 : 2.24;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = isGreenMoray ? 0.145 : 0.15;
  const swimFreq = 4.9;
  const girth = isGreenMoray ? 1.12 : 0.98;

  // Thick muscular cylindrical moray torso with domed brow, cheek masseters, and compressed tail
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 64,
    segmentsRadial: 32,
    spineCurveY: (u) => {
      const onset = smoothstep(0.08, 0.28, u);
      return Math.sin((u - 0.14) * Math.PI * 1.9) * 0.072 * onset;
    },
    dorsalY: (u) => {
      const snout = smoothstep(0.0, 0.06, u);
      const browCrest = 0.036 * gauss(u, 0.115, 0.055);
      const trunk =
        0.132 * girth * (1 - 0.34 * Math.pow(u, 1.35)) * (1 - 0.72 * smoothstep(0.84, 1.0, u));
      return Math.max(0.012, (trunk + browCrest) * snout);
    },
    ventralY: (u) => {
      const snout = smoothstep(0.0, 0.075, u);
      const jawRecess = -0.022 * gauss(u, 0.045, 0.035);
      const trunk =
        0.118 * girth * (1 - 0.36 * Math.pow(u, 1.35)) * (1 - 0.74 * smoothstep(0.84, 1.0, u));
      return Math.max(0.01, (trunk + jawRecess) * snout);
    },
    halfWidthZ: (u) => {
      const snout = smoothstep(0.0, 0.055, u);
      const cheekBulge = 0.028 * girth * gauss(u, 0.135, 0.065);
      // Cylindrical muscular front torso compressing laterally into a swimming tail blade
      const lateralTaper = 1 - 0.66 * smoothstep(0.32, 0.98, u);
      const trunkW = 0.105 * girth * lateralTaper * (1 - 0.72 * smoothstep(0.88, 1.0, u));
      return Math.max(0.008, (trunkW + cheekBulge) * snout);
    },
    superPower: (u) => lerp(2.25, 1.65, smoothstep(0.25, 0.85, u)),
    mouthIndent: {
      uMax: 0.115,
      depth: 0.072,
      yOffset: -0.03,
    },
    operculumFlare: {
      u: 0.21,
      width: 0.032,
      amount: 0.012,
    },
  };

  const allUniforms: UnderwaterUniforms[] = [];

  // Muscular Moray Skin Material (glossy protective mucus clearcoat on Green Moray; mottled leopard on Snowflake)
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: isGreenMoray ? 0.19 : 0.24,
    metalness: 0.08,
    clearcoat: isGreenMoray ? 0.96 : 0.84,
    clearcoatRoughness: 0.09,
    bumpScale: 0.028,
    rimColor: isGreenMoray ? '#bef264' : '#e2e8f0',
    rimStrength: 0.48,
    sssColor: isGreenMoray ? '#84cc16' : '#fef08a',
    sssStrength: 0.18,
  });
  allUniforms.push(bodyMatRes.uniforms);

  const bodyGeo = createLoftedBodyGeometry(profile);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMatRes.material);
  bodyMesh.name = `${species.id}-body`;
  group.add(bodyMesh);

  // Continuous Fleshy Dorsal Crest (begins right behind head and wraps around tail tip!)
  const crestMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: isGreenMoray ? '#84cc16' : '#f1f5f9',
    roughness: 0.26,
    metalness: 0.05,
    clearcoat: 0.82,
    opacity: 0.95,
    rimColor: isGreenMoray ? '#d9f99d' : '#fde047',
    rimStrength: 0.45,
    sssColor: isGreenMoray ? '#a3e635' : '#fef3c7',
    sssStrength: 0.42,
    useAlphaMap: false,
  });
  allUniforms.push(crestMatRes.uniforms);

  const dorsalSamples = 26;
  const dorsalRoot: [number, number, number][] = [];
  const dorsalOuter: [number, number, number][] = [];
  for (let i = 0; i <= dorsalSamples; i++) {
    const t = i / dorsalSamples;
    const u = lerp(0.11, 0.995, t);
    const x = stationX(bodyLength, u);
    const yTop = evaluateDorsalY(profile, u);
    const env = smoothstep(0.0, 0.12, t) * (1 - 0.65 * smoothstep(0.88, 1.0, t));
    const finH = (0.025 + (isGreenMoray ? 0.105 : 0.088) * env) * (1 + 0.06 * Math.sin(t * Math.PI * 9));
    dorsalRoot.push([x, yTop - 0.018, 0]);
    dorsalOuter.push([x - 0.024 * env, yTop + finH, 0]);
  }
  const dorsalCrestGeo = createCurvedFinGeometry({
    rootCurve: dorsalRoot,
    outerCurve: dorsalOuter,
    subdivisionsU: 10,
    subdivisionsV: 64,
    baseThickness: 0.024,
    tipThickness: 0.004,
    flexWeight: 1.05,
    bodyLength,
  });
  const dorsalCrestMesh = new THREE.Mesh(dorsalCrestGeo, crestMatRes.material);
  dorsalCrestMesh.name = `${species.id}-dorsal-crest`;
  group.add(dorsalCrestMesh);

  // Continuous Posterior Fleshy Anal Fin meeting Dorsal Crest at Rounded Tail Tip
  const analSamples = 16;
  const analRoot: [number, number, number][] = [];
  const analOuter: [number, number, number][] = [];
  for (let i = 0; i <= analSamples; i++) {
    const t = i / analSamples;
    const u = lerp(0.46, 0.995, t);
    const x = stationX(bodyLength, u);
    const yBot = evaluateVentralY(profile, u);
    const env = smoothstep(0.0, 0.16, t) * (1 - 0.6 * smoothstep(0.88, 1.0, t));
    const finH = 0.018 + (isGreenMoray ? 0.064 : 0.056) * env;
    analRoot.push([x, yBot + 0.014, 0]);
    analOuter.push([x - 0.02 * env, yBot - finH, 0]);
  }
  const analFinGeo = createCurvedFinGeometry({
    rootCurve: analRoot,
    outerCurve: analOuter,
    subdivisionsU: 8,
    subdivisionsV: 36,
    baseThickness: 0.018,
    tipThickness: 0.0035,
    flexWeight: 1.05,
    bodyLength,
  });
  group.add(new THREE.Mesh(analFinGeo, crestMatRes.material));

  // Rounded Fleshy Caudal Paddle Tip fusing Dorsal & Anal Crests
  const tailX = stationX(bodyLength, 0.985);
  const tailY = evaluateSpineY(profile, 0.985);
  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [tailX + 0.04, tailY + 0.052, 0],
      [tailX, tailY, 0],
      [tailX + 0.04, tailY - 0.044, 0],
    ],
    outerCurve: [
      [tailX - 0.055, tailY + 0.058, 0],
      [tailX - 0.09, tailY, 0],
      [tailX - 0.055, tailY - 0.048, 0],
    ],
    subdivisionsU: 8,
    subdivisionsV: 14,
    baseThickness: 0.014,
    tipThickness: 0.003,
    flexWeight: 1.15,
    bodyLength,
  });
  group.add(new THREE.Mesh(caudalGeo, crestMatRes.material));

  // Sculpted Fierce Slightly-Agape Moray Head, Jaw, Needle Teeth & Tubular Dorsal Nostrils
  const headRig = new THREE.Group();
  headRig.name = `${species.id}-head-rig`;
  group.add(headRig);

  const snoutX = stationX(bodyLength, 0.0);

  // Dark inner oral cavity lining
  const mouthCavityMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(isGreenMoray ? '#1a2e1a' : '#2d1b2e'),
    roughness: 0.6,
    metalness: 0.04,
    clearcoat: 0.4,
  });
  const cavityGeo = sanitizeBufferGeometry(new THREE.SphereGeometry(0.052 * girth, 14, 12));
  cavityGeo.scale(1.85, 0.72, 0.85);
  const cavityMesh = new THREE.Mesh(cavityGeo, mouthCavityMat);
  cavityMesh.position.set(snoutX - 0.125, -0.028, 0);
  headRig.add(cavityMesh);

  // Articulated Muscular Lower Jaw (slightly agape with moray breathing motion!)
  const jawPivot = new THREE.Group();
  jawPivot.name = `${species.id}-lower-jaw`;
  jawPivot.position.set(stationX(bodyLength, 0.115), -0.048 * girth, 0);
  headRig.add(jawPivot);

  const lowerJawProfile: LoftProfile = {
    length: 0.255,
    segmentsLength: 18,
    segmentsRadial: 16,
    dorsalY: (u) => 0.022 * girth * (1 - 0.45 * (1 - u)),
    ventralY: (u) => 0.036 * girth * (0.42 + 0.58 * u) * smoothstep(0.0, 0.18, u),
    halfWidthZ: (u) => 0.068 * girth * (0.38 + 0.62 * Math.pow(u, 0.75)) * smoothstep(0.0, 0.15, u),
    superPower: () => 2.2,
  };
  const lowerJawGeo = createLoftedBodyGeometry(lowerJawProfile);
  lowerJawGeo.translate(0.125, -0.01, 0);
  remapUVsToPatch(lowerJawGeo, 0.02, 0.14, 0.62, 0.94);
  // Pin aSpineT > 0.0001 so local jaw coordinates never trigger uwGeoT mid-body wave fallback
  syncSwimAttributes(lowerJawGeo, bodyLength, 0, () => 0.0002);
  jawPivot.add(new THREE.Mesh(lowerJawGeo, bodyMatRes.material));

  // Subtle Translucent Curved Moray Teeth (longer glassy fangs for Green Moray, stouter conical teeth for Snowflake)
  const toothMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f8fafc'),
    roughness: 0.08,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.84,
  });

  const toothLen = isGreenMoray ? 0.034 : 0.022;
  const toothRad = isGreenMoray ? 0.0052 : 0.0068;
  const toothGeo = sanitizeBufferGeometry(new THREE.ConeGeometry(toothRad, toothLen, 7));

  for (let i = 0; i < 6; i++) {
    const f = i / 5;
    for (const side of [-1, 1] as const) {
      const zSpread = side * lerp(0.052, 0.018, f) * girth;
      const scaleT = lerp(0.75, 1.15, Math.sin(f * Math.PI * 0.75 + 0.2));

      // Upper jaw recurved tooth
      const uTooth = new THREE.Mesh(toothGeo, toothMat);
      uTooth.position.set(lerp(snoutX - 0.18, snoutX - 0.02, f), -0.026 * girth, zSpread);
      uTooth.scale.setScalar(scaleT);
      uTooth.rotation.set(0, 0, Math.PI - 0.28);
      headRig.add(uTooth);

      // Lower jaw recurved tooth
      const lTooth = new THREE.Mesh(toothGeo, toothMat);
      lTooth.position.set(lerp(0.075, 0.228, f), 0.012 * girth, zSpread * 0.9);
      lTooth.scale.setScalar(scaleT * 0.92);
      lTooth.rotation.set(0, 0, 0.24);
      jawPivot.add(lTooth);
    }
  }
  // Prominent central vomerine fang on upper palate of Green Moray
  if (isGreenMoray) {
    const vomerFang = new THREE.Mesh(toothGeo, toothMat);
    vomerFang.position.set(snoutX - 0.05, -0.024 * girth, 0);
    vomerFang.scale.set(1.15, 1.32, 1.15);
    vomerFang.rotation.set(0, 0, Math.PI - 0.32);
    headRig.add(vomerFang);
  }

  // Twin Tubular Anterior Snout Nostrils + Posterior Dorsal Nostril Tubes
  const nostrilMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(isGreenMoray ? '#a3e635' : '#facc15'),
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.8,
  });

  for (const side of [1, -1] as const) {
    // Forward protruding tubular snout nostril
    const antNostrilGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(snoutX - 0.042, 0.018 * girth, side * 0.024 * girth),
        new THREE.Vector3(snoutX - 0.015, 0.032 * girth, side * 0.036 * girth),
        new THREE.Vector3(snoutX + 0.012, 0.042 * girth, side * 0.044 * girth),
      ],
      (t) => lerp(0.0085, 0.0062, t),
      8,
      8,
      true,
    );
    headRig.add(new THREE.Mesh(antNostrilGeo, nostrilMat));

    // Posterior dorsal nostril tube perched right above the eye
    const postNostrilGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(stationX(bodyLength, 0.058), 0.058 * girth, side * 0.034 * girth),
        new THREE.Vector3(stationX(bodyLength, 0.055), 0.082 * girth, side * 0.042 * girth),
      ],
      (t) => lerp(0.007, 0.0052, t),
      6,
      8,
      true,
    );
    headRig.add(new THREE.Mesh(postNostrilGeo, nostrilMat));
  }

  // Fierce Golden-Amber Moray Eyes
  const uEye = 0.068;
  const yEye = evaluateSpineY(profile, uEye) + 0.042 * girth;
  const eyeRadius = 0.032 * girth;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius) + 0.004,
    radius: eyeRadius,
    irisColor: species.traits?.eyeColor ?? '#fde047',
    yawOffset: 0.25,
  });
  headRig.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.2,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const scared = clamp(params.scaredLevel, 0, 1);

      headRig.position.z = computeCarangiformZ(0.06, bodyLength, swimAmp, swimFreq, params);
      headRig.rotation.y = computeCarangiformYaw(0.06, bodyLength, swimAmp, swimFreq, params) * 0.42;

      // Iconic slow menacing moray jaw breathing (opens wider when startled!)
      const breath = 0.5 + 0.5 * Math.sin(params.timeSec * (1.85 + scared * 1.9));
      jawPivot.rotation.z = -(0.16 + breath * 0.13 + scared * 0.22);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
}

// ============================================================================
// 1C. PELICAN / GULPER EEL (`pelican-eel` — 巨口宽咽鱼)
// ============================================================================

function buildPelicanEel3D(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 2.24;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = 0.155;
  const swimFreq = 5.4;

  // Compact cranial dome transitioning abruptly at u=0.25 into a long abyssal whip tail!
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 68,
    segmentsRadial: 28,
    spineCurveY: (u) => {
      // Gentle abyssal curve elevated slightly to balance the deep ventral pelican pouch
      const whip = smoothstep(0.22, 0.55, u);
      const wave = -0.085 * Math.sin((u - 0.24) * Math.PI * 1.55) * whip;
      const tailLift = 0.11 * Math.pow(smoothstep(0.68, 1.0, u), 1.4);
      return 0.065 + wave + tailLift;
    },
    dorsalY: (u) => {
      const snout = smoothstep(0.0, 0.045, u);
      const skull = 0.132 * gauss(u, 0.145, 0.105);
      const whip = 0.072 * Math.pow(clamp(1 - (u - 0.18) / 0.85, 0.06, 1), 1.65);
      return Math.max(0.011, (skull * (1 - smoothstep(0.2, 0.34, u)) + whip) * snout);
    },
    ventralY: (u) => {
      const snout = smoothstep(0.0, 0.055, u);
      // Slim under-cranium above the massive hinged pelican pouch, tapering into thin whip
      const thorax = 0.095 * gauss(u, 0.2, 0.095);
      const whip = 0.064 * Math.pow(clamp(1 - (u - 0.18) / 0.85, 0.06, 1), 1.7);
      return Math.max(0.01, (thorax * (1 - smoothstep(0.22, 0.36, u)) + whip) * snout);
    },
    halfWidthZ: (u) => {
      const snout = smoothstep(0.0, 0.05, u);
      const headW = 0.118 * gauss(u, 0.16, 0.105);
      const whipW = 0.056 * Math.pow(clamp(1 - (u - 0.18) / 0.85, 0.06, 1), 1.75);
      return Math.max(0.008, (headW * (1 - smoothstep(0.22, 0.36, u)) + whipW) * snout);
    },
    superPower: (u) => lerp(2.2, 1.85, smoothstep(0.2, 0.8, u)),
  };

  const allUniforms: UnderwaterUniforms[] = [];

  // Velvety Abyssal Obsidian Skin Material (with subtle crimson rim highlight for dark-water readability)
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#111827',
    roughness: 0.34,
    metalness: 0.12,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
    rimColor: '#fb7185',
    rimStrength: 0.56,
    sssColor: '#be123c',
    sssStrength: 0.18,
    causticsIntensity: 0.26,
  });
  allUniforms.push(bodyMatRes.uniforms);

  const bodyGeo = createLoftedBodyGeometry(profile);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMatRes.material);
  bodyMesh.name = 'pelican-eel-body';
  group.add(bodyMesh);

  // Delicate Abyssal Dorsal & Ventral Whip Fin Ridges
  const whipFinMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: '#1e293b',
    roughness: 0.36,
    metalness: 0.08,
    clearcoat: 0.65,
    opacity: 0.82,
    rimColor: '#f43f5e',
    rimStrength: 0.52,
    sssColor: '#f43f5e',
    sssStrength: 0.42,
  });
  allUniforms.push(whipFinMatRes.uniforms);

  const whipSamples = 20;
  const whipDorsalRoot: [number, number, number][] = [];
  const whipDorsalOuter: [number, number, number][] = [];
  const whipAnalRoot: [number, number, number][] = [];
  const whipAnalOuter: [number, number, number][] = [];
  for (let i = 0; i <= whipSamples; i++) {
    const t = i / whipSamples;
    const u = lerp(0.28, 0.94, t);
    const x = stationX(bodyLength, u);
    const yTop = evaluateDorsalY(profile, u);
    const yBot = evaluateVentralY(profile, u);
    const env = smoothstep(0.0, 0.15, t) * (1 - 0.72 * smoothstep(0.75, 1.0, t));
    whipDorsalRoot.push([x, yTop - 0.008, 0]);
    whipDorsalOuter.push([x - 0.018 * env, yTop + 0.012 + 0.042 * env, 0]);
    whipAnalRoot.push([x, yBot + 0.008, 0]);
    whipAnalOuter.push([x - 0.016 * env, yBot - 0.01 - 0.036 * env, 0]);
  }
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: whipDorsalRoot,
        outerCurve: whipDorsalOuter,
        subdivisionsU: 8,
        subdivisionsV: 44,
        baseThickness: 0.007,
        tipThickness: 0.0014,
        flexWeight: 1.15,
        bodyLength,
      }),
      whipFinMatRes.material,
    ),
  );
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: whipAnalRoot,
        outerCurve: whipAnalOuter,
        subdivisionsU: 8,
        subdivisionsV: 40,
        baseThickness: 0.006,
        tipThickness: 0.0014,
        flexWeight: 1.15,
        bodyLength,
      }),
      whipFinMatRes.material,
    ),
  );

  // Tiny Paired Deep-Sea Pectoral Paddles right behind the huge jaw joint
  const pecFinMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: '#334155',
    opacity: 0.76,
    rimColor: '#fb7185',
    rimStrength: 0.48,
    sssColor: '#f43f5e',
    sssStrength: 0.36,
  });
  allUniforms.push(pecFinMatRes.uniforms);

  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pelican-pectoral',
    u: 0.31,
    y: evaluateSpineY(profile, 0.31) - 0.02,
    embedZ: 0.01,
    rootCurvePosZ: [
      [0.018, 0.022, 0],
      [-0.018, -0.022, 0],
    ],
    outerCurvePosZ: [
      [-0.04, 0.042, 0.095],
      [-0.105, 0.005, 0.11],
      [-0.06, -0.044, 0.072],
    ],
    baseThickness: 0.008,
    tipThickness: 0.0015,
    subdivisionsU: 8,
    subdivisionsV: 12,
    material: pecFinMatRes.material,
  });

  // =========================================================================
  // ICONIC MASSIVE HINGED OVERSIZED PELICAN JAW POUCH (signature centerpiece!)
  // =========================================================================
  const headRig = new THREE.Group();
  headRig.name = 'pelican-head-rig';
  group.add(headRig);

  const snoutX = stationX(bodyLength, 0.0);
  const snoutSpineY = evaluateSpineY(profile, 0.0);
  const hingeX = stationX(bodyLength, 0.255);
  const hingeY = evaluateSpineY(profile, 0.255) - 0.028;

  // Elongated upper maxillary arch framing the cavernous mouth
  const jawBoneMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0f172a'),
    roughness: 0.28,
    metalness: 0.18,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
  });

  for (const side of [1, -1] as const) {
    const upperArchGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(snoutX + 0.03, snoutSpineY + 0.018, side * 0.018),
        new THREE.Vector3(lerp(snoutX, hingeX, 0.32), snoutSpineY + 0.012, side * 0.115),
        new THREE.Vector3(lerp(snoutX, hingeX, 0.72), snoutSpineY - 0.006, side * 0.142),
        new THREE.Vector3(hingeX - 0.02, hingeY + 0.012, side * 0.11),
      ],
      (t) => lerp(0.018, 0.024, Math.sin(t * Math.PI * 0.85)),
      16,
      10,
      true,
    );
    headRig.add(new THREE.Mesh(upperArchGeo, jawBoneMat));
  }

  // Deep velvety crimson-plum gullet roof visible inside the gaping mouth
  const gulletMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#2a0a18'),
    emissive: new THREE.Color('#4c0519'),
    emissiveIntensity: 0.24,
    roughness: 0.48,
    metalness: 0.05,
    clearcoat: 0.5,
    side: THREE.DoubleSide,
  });
  const roofGeo = sanitizeBufferGeometry(new THREE.SphereGeometry(0.11, 16, 12));
  roofGeo.scale(2.45, 0.48, 1.02);
  const roofMesh = new THREE.Mesh(roofGeo, gulletMat);
  roofMesh.position.set(lerp(snoutX, hingeX, 0.5), snoutSpineY + 0.01, 0);
  headRig.add(roofMesh);

  // Articulated Massive Hinged Lower Pelican Jaw + Deep Bulging Throat Pouch
  const pelicanJawPivot = new THREE.Group();
  pelicanJawPivot.name = 'pelican-eel-jaw-pouch';
  pelicanJawPivot.position.set(hingeX, hingeY, 0);
  headRig.add(pelicanJawPivot);

  const jawSpan = snoutX - hingeX + 0.04; // ~0.65 units of dramatic hinged jaw!

  // Massive horseshoe lower mandible frame
  const mandiblePts: THREE.Vector3[] = [];
  const mandSteps = 18;
  for (let i = 0; i <= mandSteps; i++) {
    const a = lerp(-Math.PI * 0.5, Math.PI * 0.5, i / mandSteps); // -PI/2 (-Z hinge) -> 0 (front tip) -> +PI/2 (+Z hinge)
    const mx = Math.cos(a) * jawSpan;
    const mz = Math.sin(a) * 0.145 * (0.78 + 0.22 * Math.sin(Math.abs(a)));
    const my = -0.022 - 0.035 * Math.cos(a);
    mandiblePts.push(new THREE.Vector3(mx, my, mz));
  }
  const mandibleGeo = createTaperedTubeGeometry(
    mandiblePts,
    (t) => 0.018 + 0.011 * Math.sin(t * Math.PI),
    28,
    10,
    true,
  );
  pelicanJawPivot.add(new THREE.Mesh(mandibleGeo, jawBoneMat));

  // Huge Distensible Bulging Pelican Throat Pouch slung beneath the mandible
  const pouchLength = jawSpan * 1.06;
  const pouchProfile: LoftProfile = {
    length: pouchLength,
    segmentsLength: 32,
    segmentsRadial: 28,
    dorsalY: (u) => 0.025 * Math.sin(u * Math.PI),
    ventralY: (u) => {
      // Iconic voluminous sagging pelican-like sac with subtle longitudinal pleats
      const sac = Math.pow(Math.sin(clamp(u, 0, 1) * Math.PI), 0.68);
      const bellyHang = 0.29 * sac * (0.72 + 0.42 * gauss(u, 0.54, 0.34));
      return Math.max(0.008, bellyHang);
    },
    halfWidthZ: (u) => {
      const arch = Math.pow(Math.sin(clamp(u, 0, 1) * Math.PI), 0.58);
      return Math.max(0.008, 0.155 * arch * (0.85 + 0.18 * gauss(u, 0.58, 0.32)));
    },
    superPower: (u) => lerp(2.1, 2.55, Math.sin(u * Math.PI)),
  };
  const pouchGeo = createLoftedBodyGeometry(pouchProfile);
  // Subtle pleated throat folds on ventral pouch vertices for tactile biological realism
  const pPos = pouchGeo.getAttribute('position');
  if (pPos) {
    for (let i = 0; i < pPos.count; i++) {
      const py = pPos.getY(i);
      const pz = pPos.getZ(i);
      if (py < -0.02) {
        const pleat = Math.sin(pz * 52) * 0.008 * smoothstep(-0.02, -0.14, py);
        pPos.setY(i, py + pleat);
      }
    }
    pPos.needsUpdate = true;
    pouchGeo.computeVertexNormals();
  }
  pouchGeo.translate(jawSpan * 0.46, -0.032, 0);
  sanitizeBufferGeometry(pouchGeo);

  const pouchMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#090f1d'),
    emissive: new THREE.Color('#3b0720'),
    emissiveIntensity: 0.16,
    roughness: 0.42,
    metalness: 0.06,
    clearcoat: 0.58,
    clearcoatRoughness: 0.22,
    bumpMap: textures.bumpMap,
    bumpScale: 0.022,
  });
  const pouchMesh = new THREE.Mesh(pouchGeo, pouchMat);
  pouchMesh.name = 'pelican-eel-throat-pouch';
  pelicanJawPivot.add(pouchMesh);

  // Subtle fine row of tiny translucent ivory-pearl abyssal teeth lining the giant jaws
  const fineToothMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f1f5f9'),
    roughness: 0.14,
    metalness: 0.05,
    clearcoat: 0.9,
    transparent: true,
    opacity: 0.78,
  });
  const fineToothGeo = sanitizeBufferGeometry(new THREE.ConeGeometry(0.0042, 0.02, 6));
  for (let i = 0; i < 8; i++) {
    const f = (i + 0.5) / 8;
    const zPos = lerp(0.032, 0.132, Math.sin(f * Math.PI * 0.65));
    for (const side of [1, -1] as const) {
      const ut = new THREE.Mesh(fineToothGeo, fineToothMat);
      ut.position.set(lerp(snoutX + 0.01, hingeX + 0.08, f), snoutSpineY - 0.005, side * zPos);
      ut.rotation.set(0, 0, Math.PI - 0.18);
      headRig.add(ut);

      const lt = new THREE.Mesh(fineToothGeo, fineToothMat);
      lt.position.set(lerp(jawSpan - 0.02, 0.08, f), -0.028, side * zPos * 0.96);
      lt.rotation.set(0, 0, 0.16);
      pelicanJawPivot.add(lt);
    }
  }

  // Tiny Forward-Set Abyssal Eyes right near the tip of the upper snout (classic Gulper Eel anatomy!)
  const uEye = 0.032;
  const yEye = evaluateSpineY(profile, uEye) + 0.032;
  const eyeRadius = 0.024;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: Math.max(0.036, evaluateLoftSurfaceZ(profile, uEye, yEye) + 0.008),
    radius: eyeRadius,
    irisColor: species.traits?.eyeColor ?? '#f8fafc',
    yawOffset: 0.42,
  });
  headRig.add(eyes);

  // =========================================================================
  // GLOWING ROSE-CRIMSON BIOLUMINESCENT TAIL-TIP PHOTOPHORE ORB + SOFT BLOOM!
  // =========================================================================
  const tailTipU = 0.992;
  const tailTipX = stationX(bodyLength, tailTipU);
  const tailTipY = evaluateSpineY(profile, tailTipU);

  const tailPhotophorePivot = new THREE.Group();
  tailPhotophorePivot.name = 'pelican-eel-tail-photophore';
  tailPhotophorePivot.position.set(tailTipX, tailTipY, 0);
  group.add(tailPhotophorePivot);

  // Sculpted glowing rose-crimson core bulb
  const orbCoreMat = createBioluminescentGlowMaterial('#f43f5e', 2.4);
  const orbGeo = sanitizeBufferGeometry(new THREE.SphereGeometry(0.048, 18, 14));
  orbGeo.scale(1.22, 0.95, 0.95);
  const orbMesh = new THREE.Mesh(orbGeo, orbCoreMat);
  orbMesh.name = 'pelican-photophore-orb';
  tailPhotophorePivot.add(orbMesh);

  // Delicate luminous rose-pink tendril filaments crowning the tail lure
  const filamentMat = createBioluminescentGlowMaterial('#fda4af', 2.0);
  for (let f = -1; f <= 1; f++) {
    const tendrilGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(-0.02, 0, 0),
        new THREE.Vector3(-0.075, f * 0.034, (f === 0 ? 1 : -1) * 0.018),
        new THREE.Vector3(-0.125, f * 0.056, f * 0.024),
      ],
      (t) => lerp(0.007, 0.0018, t),
      10,
      6,
      true,
    );
    tailPhotophorePivot.add(new THREE.Mesh(tendrilGeo, filamentMat));
  }

  // Dual concentric soft Gaussian radial bloom sprites (strictly null-safe in Vitest/Node!)
  const roseBloomTex = getOrCreateRoseBloomTexture();
  let innerBloom: THREE.Sprite | null = null;
  let innerBloomMat: THREE.SpriteMaterial | null = null;
  let outerBloom: THREE.Sprite | null = null;
  let outerBloomMat: THREE.SpriteMaterial | null = null;

  if (roseBloomTex) {
    innerBloomMat = new THREE.SpriteMaterial({
      map: roseBloomTex,
      color: new THREE.Color('#fda4af'),
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    innerBloom = new THREE.Sprite(innerBloomMat);
    innerBloom.name = 'pelican-photophore-inner-bloom';
    innerBloom.scale.set(0.24, 0.24, 1);
    tailPhotophorePivot.add(innerBloom);

    outerBloomMat = new THREE.SpriteMaterial({
      map: roseBloomTex,
      color: new THREE.Color('#f43f5e'),
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    outerBloom = new THREE.Sprite(outerBloomMat);
    outerBloom.name = 'pelican-photophore-outer-bloom';
    outerBloom.scale.set(0.48, 0.48, 1);
    tailPhotophorePivot.add(outerBloom);
  }

  return {
    group,
    species,
    hitRadiusScale: 1.25,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const scared = clamp(params.scaredLevel, 0, 1);

      // Keep cranial head + massive jaw synced to anterior wave
      headRig.position.z = computeCarangiformZ(0.12, bodyLength, swimAmp, swimFreq, params);
      headRig.rotation.y = computeCarangiformYaw(0.12, bodyLength, swimAmp, swimFreq, params) * 0.4;

      // Hypnotic slow pelican jaw gulp + pouch swell
      const gulpCycle = 0.5 + 0.5 * Math.sin(params.timeSec * (1.35 + scared * 1.8));
      pelicanJawPivot.rotation.z = -(0.12 + gulpCycle * 0.16 + scared * 0.34);
      const pouchSwell = 1.0 + gulpCycle * 0.08 + scared * 0.22;
      pouchMesh.scale.set(1.0, pouchSwell, 1.0 + scared * 0.14);

      // Gentle abyssal pectoral paddle fluttering
      const pecFlutter = Math.sin(params.phase * 1.45) * (0.24 + scared * 0.16);
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);
      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.06, 0.16 + pecFlutter, 0);
      pecRig.rightPivot.rotation.set(0.06, -0.16 - pecFlutter, 0);

      // Lock glowing tail-tip photophore orb & soft bloom sprites onto the flexing whip tail tip!
      tailPhotophorePivot.position.z = computeCarangiformZ(
        tailTipU,
        bodyLength,
        swimAmp,
        swimFreq,
        params,
      );
      tailPhotophorePivot.rotation.y = computeCarangiformYaw(
        tailTipU,
        bodyLength,
        swimAmp,
        swimFreq,
        params,
      );

      // Pulsing rose-crimson abyssal lure glow
      const pulse = 0.5 + 0.5 * Math.sin(params.timeSec * (3.1 + scared * 3.5));
      orbCoreMat.emissiveIntensity = 1.9 + pulse * 1.35 + scared * 0.7;
      filamentMat.emissiveIntensity = 1.5 + pulse * 0.95;

      if (innerBloom && innerBloomMat && outerBloom && outerBloomMat) {
        const modeScale = params.lightMode ? 0.72 : 1.0;
        const innerSz = 0.22 + pulse * 0.065 + scared * 0.04;
        const outerSz = 0.44 + pulse * 0.14 + scared * 0.08;
        innerBloom.scale.set(innerSz, innerSz, 1);
        outerBloom.scale.set(outerSz, outerSz, 1);
        innerBloomMat.opacity = (0.68 + pulse * 0.24) * modeScale;
        outerBloomMat.opacity = (0.36 + pulse * 0.24) * modeScale;
      }
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
}

/**
 * Dispatcher for all 4 `ribbon-eel` species:
 * `ribbon-eel`, `snowflake-moray`, `green-moray`, `pelican-eel`.
 */
export const buildRibbonEel3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  if (species.id === 'pelican-eel' || species.traits?.headStyle === 'gulper') {
    return buildPelicanEel3D(species, textures);
  }
  if (
    species.id === 'snowflake-moray' ||
    species.id === 'green-moray' ||
    species.traits?.headStyle === 'moray'
  ) {
    return buildMorayEel3D(species, textures);
  }
  return buildBlueRibbonEel3D(species, textures);
};

// ============================================================================
// 2. GIANT OARFISH (`giant-oarfish` — 银龙皇带鱼)
// ============================================================================

export const buildOarfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 2.28;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = 0.145;
  const swimFreq = 5.0;

  // Majestic mirror-silver laterally compressed sea-serpent ribbon body in a subtle dragon S-arch
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 64,
    segmentsRadial: 32,
    spineCurveY: (u) => {
      const onset = smoothstep(0.08, 0.28, u);
      const tailEase = 1 - 0.15 * smoothstep(0.75, 1.0, u);
      return Math.sin((u - 0.14) * Math.PI * 1.95) * 0.084 * onset * tailEase;
    },
    dorsalY: (u) => {
      // Steep noble blunt dragon forehead transitioning into long compressed blade ribbon
      const brow = smoothstep(0.0, 0.032, u);
      const nobleCrest = 0.028 * gauss(u, 0.095, 0.065);
      const ribbon = 0.155 * (1 - 0.62 * Math.pow(u, 1.15)) * (1 - 0.78 * smoothstep(0.86, 1.0, u));
      return Math.max(0.01, (ribbon + nobleCrest) * brow);
    },
    ventralY: (u) => {
      const chin = smoothstep(0.0, 0.042, u);
      const chest = 0.025 * gauss(u, 0.13, 0.08);
      const ribbon = 0.142 * (1 - 0.64 * Math.pow(u, 1.18)) * (1 - 0.8 * smoothstep(0.86, 1.0, u));
      return Math.max(0.009, (ribbon + chest) * chin);
    },
    halfWidthZ: (u) => {
      // Knife-blade lateral compression characteristic of Regalecus glesne
      const snout = smoothstep(0.0, 0.035, u);
      const skullW = 0.024 * gauss(u, 0.085, 0.055);
      const bladeW = 0.058 * (1 - 0.62 * Math.pow(u, 1.12)) * (1 - 0.78 * smoothstep(0.86, 1.0, u));
      return Math.max(0.006, (bladeW + skullW) * snout);
    },
    superPower: (u) => lerp(2.1, 1.48, smoothstep(0.12, 0.85, u)),
    mouthIndent: {
      uMax: 0.045,
      depth: 0.028,
      yOffset: 0.012,
    },
    operculumFlare: {
      u: 0.115,
      width: 0.028,
      amount: 0.014,
    },
  };

  const allUniforms: UnderwaterUniforms[] = [];

  // High-Metallic Mirror-Silver Sea-Serpent PBR Material
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#e2e8f0',
    metalness: 0.55,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    roughness: 0.18,
    bumpScale: 0.02,
    rimColor: '#e0f2fe',
    rimStrength: 0.64,
    sssColor: '#bae6fd',
    sssStrength: 0.18,
    causticsIntensity: 0.54,
  });
  allUniforms.push(bodyMatRes.uniforms);

  const bodyGeo = createLoftedBodyGeometry(profile);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMatRes.material);
  bodyMesh.name = 'giant-oarfish-silver-body';
  group.add(bodyMesh);

  // Continuous Blazing Crimson-Scarlet Undulating Dorsal Ribbon Fin (full dragon length!)
  const crimsonFinMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: '#ef4444',
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.85,
    opacity: 0.92,
    rimColor: '#fca5a5',
    rimStrength: 0.68,
    sssColor: '#ff5252',
    sssStrength: 0.82,
    useAlphaMap: false,
  });
  allUniforms.push(crimsonFinMatRes.uniforms);

  const dorsalSamples = 30;
  const dorsalRoot: [number, number, number][] = [];
  const dorsalOuter: [number, number, number][] = [];
  for (let i = 0; i <= dorsalSamples; i++) {
    const t = i / dorsalSamples;
    const u = lerp(0.088, 0.985, t);
    const x = stationX(bodyLength, u);
    const yTop = evaluateDorsalY(profile, u);
    const frontRise = smoothstep(0.0, 0.06, t);
    const rearTaper = 1 - 0.72 * Math.pow(t, 1.35);
    const scallop = 1 + 0.1 * Math.sin(t * Math.PI * 13);
    const finH = (0.032 + 0.145 * frontRise * rearTaper) * scallop;
    const zRuffle = Math.sin(t * Math.PI * 10) * 0.015 * frontRise * rearTaper;
    dorsalRoot.push([x, yTop - 0.014, 0]);
    dorsalOuter.push([x - 0.03 * frontRise, yTop + finH, zRuffle]);
  }
  const dorsalRibbonGeo = createCurvedFinGeometry({
    rootCurve: dorsalRoot,
    outerCurve: dorsalOuter,
    subdivisionsU: 12,
    subdivisionsV: 78,
    baseThickness: 0.012,
    tipThickness: 0.0018,
    flexWeight: 1.36,
    bodyLength,
  });
  const dorsalRibbonMesh = new THREE.Mesh(dorsalRibbonGeo, crimsonFinMatRes.material);
  dorsalRibbonMesh.name = 'giant-oarfish-crimson-dorsal-ribbon';
  group.add(dorsalRibbonMesh);

  // Subtle translucent scarlet-tipped caudal tassel at tail tip
  const tailX = stationX(bodyLength, 0.98);
  const tailY = evaluateSpineY(profile, 0.98);
  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [tailX + 0.02, tailY + 0.022, 0],
      [tailX, tailY, 0],
      [tailX + 0.02, tailY - 0.018, 0],
    ],
    outerCurve: [
      [tailX - 0.07, tailY + 0.038, 0],
      [tailX - 0.11, tailY + 0.004, 0],
      [tailX - 0.065, tailY - 0.028, 0],
    ],
    subdivisionsU: 8,
    subdivisionsV: 12,
    baseThickness: 0.007,
    tipThickness: 0.0015,
    flexWeight: 1.3,
    bodyLength,
  });
  group.add(new THREE.Mesh(caudalGeo, crimsonFinMatRes.material));

  // Articulated Crimson Plume / Oar Streamer Material (GPU tip flutter without body double-displacement)
  const crimsonPlumeMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: '#ef4444',
    roughness: 0.22,
    metalness: 0.1,
    clearcoat: 0.88,
    opacity: 0.95,
    rimColor: '#fecaca',
    rimStrength: 0.72,
    sssColor: '#ff6b6b',
    sssStrength: 0.78,
    useAlphaMap: false,
  });
  allUniforms.push(crimsonPlumeMatRes.uniforms);

  // =========================================================================
  // 5 ICONIC CURVING BLAZING-RED ROYAL CROWN PLUME RAYS arcing from the brow!
  // =========================================================================
  const crownU = 0.068;
  const crownBaseX = stationX(bodyLength, crownU);
  const crownBaseY = evaluateDorsalY(profile, crownU) - 0.012;

  const crownPivot = new THREE.Group();
  crownPivot.name = 'giant-oarfish-royal-crown';
  crownPivot.position.set(crownBaseX, crownBaseY, 0);
  group.add(crownPivot);

  const crownRays: Array<{
    dx: number;
    height: number;
    sweepBack: number;
    zSpread: number;
    radius: number;
  }> = [
    { dx: 0.038, height: 0.44, sweepBack: -0.14, zSpread: 0.0, radius: 0.0115 },
    { dx: 0.018, height: 0.48, sweepBack: -0.22, zSpread: 0.022, radius: 0.011 },
    { dx: -0.004, height: 0.42, sweepBack: -0.28, zSpread: -0.022, radius: 0.0102 },
    { dx: -0.026, height: 0.35, sweepBack: -0.32, zSpread: 0.016, radius: 0.0094 },
    { dx: -0.048, height: 0.28, sweepBack: -0.34, zSpread: -0.014, radius: 0.0086 },
  ];

  for (let i = 0; i < crownRays.length; i++) {
    const r = crownRays[i];
    const p0 = new THREE.Vector3(r.dx, 0, 0);
    const p1 = new THREE.Vector3(r.dx + 0.045, r.height * 0.42, r.zSpread * 0.45);
    const p2 = new THREE.Vector3(r.dx + r.sweepBack * 0.38, r.height * 0.84, r.zSpread * 0.85);
    const p3 = new THREE.Vector3(r.dx + r.sweepBack, r.height, r.zSpread);

    const rayGeo = createTaperedTubeGeometry(
      [p0, p1, p2, p3],
      (t) => r.radius * lerp(1.0, 0.24, Math.pow(t, 0.85)),
      22,
      10,
      true,
    );
    crownPivot.add(new THREE.Mesh(rayGeo, crimsonPlumeMatRes.material));

    // Sculpted blazing-red crown pennant banner fluttering at each plume apex
    const tipGeo = createCurvedFinGeometry({
      rootCurve: [
        [p2.x, p2.y, p2.z],
        [lerp(p2.x, p3.x, 0.55), lerp(p2.y, p3.y, 0.55), lerp(p2.z, p3.z, 0.55)],
        [p3.x, p3.y, p3.z],
      ],
      outerCurve: [
        [p2.x - 0.048, p2.y - 0.012, p2.z + r.zSpread * 0.2],
        [p3.x - 0.072, p3.y + 0.014, p3.z + r.zSpread * 0.3],
        [p3.x - 0.042, p3.y + 0.036, p3.z + r.zSpread * 0.15],
      ],
      subdivisionsU: 6,
      subdivisionsV: 10,
      baseThickness: 0.005,
      tipThickness: 0.0014,
      flexWeight: 1.0,
    });
    // Align banner root aFinFlex with parent ray's t∈[0.68, 1.0] so banner stays welded during ripple
    const tipFlexAttr = tipGeo.getAttribute('aFinFlex');
    const tipUvAttr = tipGeo.getAttribute('uv');
    if (tipFlexAttr && tipUvAttr) {
      for (let k = 0; k < tipFlexAttr.count; k++) {
        const u = tipUvAttr.getX(k);
        const v = tipUvAttr.getY(k);
        tipFlexAttr.setX(k, clamp(lerp(0.68, 1.0, v) + u * 0.28, 0, 1.45));
      }
      tipFlexAttr.needsUpdate = true;
    }
    crownPivot.add(new THREE.Mesh(tipGeo, crimsonPlumeMatRes.material));
  }

  // =========================================================================
  // SCULPTED BLUNT SILVER DRAGON-HEAD DETAILS & BIG GOLDEN EYES
  // =========================================================================
  const headRig = new THREE.Group();
  headRig.name = 'giant-oarfish-head-rig';
  group.add(headRig);

  const snoutX = stationX(bodyLength, 0.0);
  const silverTrimMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f1f5f9'),
    roughness: 0.16,
    metalness: 0.62,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  // Sculpted oblique protruding dragon jaw / snout lip plates
  const upperLipGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(snoutX - 0.05, 0.032, 0),
      new THREE.Vector3(snoutX + 0.018, 0.02, 0),
      new THREE.Vector3(snoutX + 0.042, 0.002, 0),
    ],
    (t) => lerp(0.038, 0.022, t),
    12,
    12,
    true,
  );
  upperLipGeo.scale(1, 0.85, 0.68);
  headRig.add(new THREE.Mesh(upperLipGeo, silverTrimMat));

  const lowerChinGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(snoutX - 0.085, -0.078, 0),
      new THREE.Vector3(snoutX - 0.015, -0.056, 0),
      new THREE.Vector3(snoutX + 0.036, -0.018, 0),
    ],
    (t) => lerp(0.034, 0.02, t),
    12,
    12,
    true,
  );
  lowerChinGeo.scale(1, 0.78, 0.66);
  headRig.add(new THREE.Mesh(lowerChinGeo, silverTrimMat));

  // Big Luminous Golden Dragon Eyes perched prominently on the blunt silver head
  const uEye = 0.046;
  const yEye = evaluateSpineY(profile, uEye) + 0.048;
  const eyeRadius = 0.052;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius) + 0.006,
    radius: eyeRadius,
    irisColor: species.traits?.eyeColor ?? '#fef08a',
    yawOffset: 0.24,
  });
  headRig.add(eyes);

  // Delicate Silver-Crimson Paired Pectoral Fins
  const pecMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: '#fca5a5',
    opacity: 0.8,
    rimColor: '#fee2e2',
    rimStrength: 0.56,
    sssColor: '#ef4444',
    sssStrength: 0.52,
  });
  allUniforms.push(pecMatRes.uniforms);

  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'oarfish-pectoral',
    u: 0.132,
    y: -0.015,
    embedZ: 0.008,
    rootCurvePosZ: [
      [0.022, 0.032, 0],
      [-0.022, -0.032, 0],
    ],
    outerCurvePosZ: [
      [-0.02, 0.075, 0.12],
      [-0.14, 0.045, 0.15],
      [-0.12, -0.045, 0.11],
    ],
    baseThickness: 0.009,
    tipThickness: 0.0016,
    subdivisionsU: 8,
    subdivisionsV: 12,
    material: pecMatRes.material,
  });

  // =========================================================================
  // TWIN TRAILING CRIMSON-TIPPED OAR-SHAPED PELVIC FILAMENT STREAMERS!
  // =========================================================================
  const pelvicU = 0.135;
  const pelvicX = stationX(bodyLength, pelvicU);
  const pelvicY = evaluateVentralY(profile, pelvicU) + 0.02;
  const pelvicZ = Math.max(0.024, evaluateLoftSurfaceZ(profile, pelvicU, pelvicY));

  const pelvicOars: { pivot: THREE.Group; side: 1 | -1 }[] = [];
  for (const side of [1, -1] as const) {
    const oarPivot = new THREE.Group();
    oarPivot.name = side > 0 ? 'oarfish-pelvic-oar-left' : 'oarfish-pelvic-oar-right';
    oarPivot.position.set(pelvicX, pelvicY, side * pelvicZ);
    group.add(oarPivot);
    pelvicOars.push({ pivot: oarPivot, side });

    // Ultra-slender sweeping pelvic ray filament curving gracefully downward & aft
    const shaftPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.14, -0.16, side * 0.055),
      new THREE.Vector3(-0.34, -0.29, side * 0.088),
      new THREE.Vector3(-0.56, -0.37, side * 0.078),
      new THREE.Vector3(-0.74, -0.41, side * 0.056),
    ];
    const shaftGeo = createTaperedTubeGeometry(
      shaftPts,
      (t) => lerp(0.0105, 0.0042, t),
      26,
      8,
      true,
    );
    oarPivot.add(new THREE.Mesh(shaftGeo, crimsonPlumeMatRes.material));

    // Iconic crimson oar-blade paddle flaring at the filament tip!
    const tipBladeGeo = createCurvedFinGeometry({
      rootCurve: [
        [-0.59, -0.378, side * 0.074],
        [-0.67, -0.398, side * 0.064],
        [-0.75, -0.412, side * 0.055],
      ],
      outerCurve: [
        [-0.62, -0.435, side * 0.095],
        [-0.72, -0.468, side * 0.088],
        [-0.82, -0.422, side * 0.052],
      ],
      subdivisionsU: 8,
      subdivisionsV: 14,
      baseThickness: 0.006,
      tipThickness: 0.0015,
      camber: side * 0.008,
      flexWeight: 1.0,
      sideSign: side,
    });
    const bladeFlexAttr = tipBladeGeo.getAttribute('aFinFlex');
    const bladeUvAttr = tipBladeGeo.getAttribute('uv');
    if (bladeFlexAttr && bladeUvAttr) {
      for (let k = 0; k < bladeFlexAttr.count; k++) {
        const u = bladeUvAttr.getX(k);
        const v = bladeUvAttr.getY(k);
        bladeFlexAttr.setX(k, clamp(lerp(0.78, 1.0, v) + u * 0.26, 0, 1.45));
      }
      bladeFlexAttr.needsUpdate = true;
    }
    oarPivot.add(new THREE.Mesh(tipBladeGeo, crimsonPlumeMatRes.material));

    // Secondary crimson leaf-bud ornament mid-shaft (authentic Regalecus silhouette!)
    const midBudGeo = createCurvedFinGeometry({
      rootCurve: [
        [-0.27, -0.252, side * 0.078],
        [-0.36, -0.298, side * 0.088],
      ],
      outerCurve: [
        [-0.30, -0.302, side * 0.102],
        [-0.40, -0.336, side * 0.104],
      ],
      subdivisionsU: 6,
      subdivisionsV: 10,
      baseThickness: 0.0045,
      tipThickness: 0.0014,
      flexWeight: 1.0,
      sideSign: side,
    });
    const budFlexAttr = midBudGeo.getAttribute('aFinFlex');
    const budUvAttr = midBudGeo.getAttribute('uv');
    if (budFlexAttr && budUvAttr) {
      for (let k = 0; k < budFlexAttr.count; k++) {
        const u = budUvAttr.getX(k);
        const v = budUvAttr.getY(k);
        budFlexAttr.setX(k, clamp(lerp(0.42, 0.56, v) + u * 0.22, 0, 1.35));
      }
      budFlexAttr.needsUpdate = true;
    }
    oarPivot.add(new THREE.Mesh(midBudGeo, crimsonPlumeMatRes.material));
  }

  return {
    group,
    species,
    hitRadiusScale: 1.25,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const scared = clamp(params.scaredLevel, 0, 1);

      // Lock silver dragon head to anterior wave
      headRig.position.z = computeCarangiformZ(0.05, bodyLength, swimAmp, swimFreq, params);
      headRig.rotation.y = computeCarangiformYaw(0.05, bodyLength, swimAmp, swimFreq, params) * 0.4;

      // Proud flowing sway on the 5 blazing-red royal crown plumes
      crownPivot.position.z = computeCarangiformZ(crownU, bodyLength, swimAmp, swimFreq, params);
      const crownSwayZ = Math.sin(params.phase * 0.85 - 0.4) * (0.09 + scared * 0.08);
      const crownSwayX =
        Math.cos(params.phase * 0.72) * 0.07 - clamp(params.turnBend, -1, 1) * 0.22;
      crownPivot.rotation.set(crownSwayX, 0, crownSwayZ);

      // Delicate pectoral fin sculling
      const pecWave = Math.sin(params.phase * 1.4) * (0.24 + scared * 0.15);
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);
      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.08, 0.14 + pecWave, 0);
      pecRig.rightPivot.rotation.set(0.08, -0.14 - pecWave, 0);

      // Graceful trailing wave on twin crimson-tipped pelvic oar streamers
      const bodyZAtPelv = computeCarangiformZ(pelvicU, bodyLength, swimAmp, swimFreq, params);
      for (const { pivot, side } of pelvicOars) {
        pivot.position.z = side * pelvicZ + bodyZAtPelv;
        const trailPitch = Math.sin(params.phase * 0.95 - side * 0.65) * (0.1 + scared * 0.08);
        const trailSway =
          Math.cos(params.phase * 0.8 - side * 0.5) * 0.11 -
          clamp(params.turnBend, -1, 1) * 0.28;
        pivot.rotation.set(side * 0.06 + trailSway * 0.45, trailSway * 0.65, trailPitch);
      }
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 3. OCEAN SUNFISH (`ocean-sunfish` — 呆萌巨型翻车鱼 Mola mola)
// ============================================================================

export const buildSunfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  // Iconic truncated vertical silver disc proportions:
  // Body length ≈ 1.38 units (snout to clavus root); vertical fin-tip-to-fin-tip span ≈ 2.12 units!
  const bodyLength = 1.38;
  const swimMode: SwimMode = 'carangiform';
  // Real Mola mola hold their rigid disc torso almost steady, sculling with dorsal & anal paddles!
  const swimAmp = 0.022;
  const swimFreq = 2.2;

  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 56,
    segmentsRadial: 36,
    spineCurveY: (u) => 0.012 * Math.sin(u * Math.PI),
    dorsalY: (u) => {
      // Plump rounded forehead -> proud brow bump -> deep oval disc -> truncated rear clavus shoulder
      const front = Math.pow(smoothstep(0.0, 0.24, u), 0.72);
      const back = 1 - 0.24 * Math.pow(smoothstep(0.68, 1.0, u), 1.45);
      const browBump = 0.042 * gauss(u, 0.24, 0.14);
      const oval = 0.475 * Math.pow(Math.sin(clamp(u * 0.88 + 0.06, 0, 1) * Math.PI), 0.54);
      return Math.max(0.03, (oval + browBump) * (0.28 + 0.72 * front) * back);
    },
    ventralY: (u) => {
      // Deep rounded chin & belly matching Mola mola's iconic vertical half-moon disc
      const front = Math.pow(smoothstep(0.0, 0.26, u), 0.74);
      const back = 1 - 0.26 * Math.pow(smoothstep(0.68, 1.0, u), 1.45);
      const chinPlump = 0.035 * gauss(u, 0.26, 0.16);
      const oval = 0.465 * Math.pow(Math.sin(clamp(u * 0.88 + 0.06, 0, 1) * Math.PI), 0.56);
      return Math.max(0.03, (oval + chinPlump) * (0.26 + 0.74 * front) * back);
    },
    halfWidthZ: (u) => {
      // Laterally compressed heavy vertical disc: stout cheeks/shoulders tapering cleanly aft to clavus
      const nose = Math.pow(smoothstep(0.0, 0.18, u), 0.7);
      const mainFlank = 0.215 * Math.pow(Math.sin(clamp(u * 0.92 + 0.04, 0, 1) * Math.PI), 0.62);
      const cheek = 0.032 * gauss(u, 0.26, 0.15);
      const rearPinch = 1 - 0.62 * smoothstep(0.74, 1.0, u);
      return Math.max(0.022, (mainFlank + cheek) * (0.24 + 0.76 * nose) * rearPinch);
    },
    superPower: (u) => lerp(2.15, 1.68, smoothstep(0.45, 0.95, u)),
    mouthIndent: {
      uMax: 0.075,
      depth: 0.036,
      yOffset: -0.02,
    },
    operculumFlare: {
      u: 0.34,
      width: 0.038,
      amount: 0.015,
    },
  };

  const allUniforms: UnderwaterUniforms[] = [];

  // Dappled Silvery-Slate Rough Dermal Skin Material
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#94a3b8',
    roughness: 0.34,
    metalness: 0.2,
    clearcoat: 0.66,
    clearcoatRoughness: 0.2,
    bumpScale: 0.036,
    rimColor: '#cbd5e1',
    rimStrength: 0.48,
    sssColor: '#e2e8f0',
    sssStrength: 0.14,
    causticsIntensity: 0.46,
  });
  allUniforms.push(bodyMatRes.uniforms);

  const bodyGeo = createLoftedBodyGeometry(profile);

  // Subtle characteristic Mola mola dermal ridges along upper brow & lower flank
  const bPos = bodyGeo.getAttribute('position');
  if (bPos) {
    for (let i = 0; i < bPos.count; i++) {
      const vx = bPos.getX(i);
      const vy = bPos.getY(i);
      const vz = bPos.getZ(i);
      const u = clamp((bodyLength * 0.5 - vx) / bodyLength, 0, 1);
      // Soft longitudinal dermal brow/cheek ridge catching underwater light
      const ridge =
        0.01 *
        Math.exp(-Math.pow((vy - 0.22) / 0.065, 2)) *
        smoothstep(0.14, 0.32, u) *
        (1 - smoothstep(0.68, 0.88, u));
      if (Math.abs(vz) > 0.02 && ridge > 0.0005) {
        bPos.setZ(i, vz + Math.sign(vz) * ridge);
      }
    }
    bPos.needsUpdate = true;
    bodyGeo.computeVertexNormals();
  }
  sanitizeBufferGeometry(bodyGeo);

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMatRes.material);
  bodyMesh.name = 'ocean-sunfish-disc-body';
  group.add(bodyMesh);

  // =========================================================================
  // SCULPTED SCALLOPED REAR CLAVUS RUDDER (NO standard forked tail!)
  // =========================================================================
  const clavusMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    useSpeciesTexture: false,
    bodyLength,
    followBodyWave: true,
    swimAmp: swimAmp * 1.4,
    swimFreq,
    color: '#78899f',
    roughness: 0.38,
    metalness: 0.16,
    clearcoat: 0.62,
    opacity: 1.0,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    rimColor: '#cbd5e1',
    rimStrength: 0.45,
    sssColor: '#94a3b8',
    sssStrength: 0.16,
  });
  if (textures.bumpMap) {
    clavusMatRes.material.bumpMap = textures.bumpMap;
    clavusMatRes.material.bumpScale = 0.028;
    clavusMatRes.material.needsUpdate = true;
  }
  allUniforms.push(clavusMatRes.uniforms);

  const clavusSamples = 32;
  const clavusRoot: [number, number, number][] = [];
  const clavusOuter: [number, number, number][] = [];
  const rearEdgeX = -bodyLength * 0.445;

  for (let i = 0; i <= clavusSamples; i++) {
    const t = i / clavusSamples; // 0 (top dorsal shoulder) -> 1 (bottom ventral shoulder)
    const yNorm = 1 - 2 * t; // +1 -> -1
    const y = yNorm * 0.415;
    const archCurve = Math.sqrt(Math.max(0.02, 1 - yNorm * yNorm * 0.78));

    const rx = rearEdgeX + (1 - archCurve) * 0.16;
    // 7 distinct sculpted rounded fleshy ossicle scallops along the clavus rudder margin!
    const scallopWave = Math.pow(Math.abs(Math.sin(t * Math.PI * 7)), 0.72);
    const ox = rearEdgeX - 0.105 * archCurve - 0.042 * scallopWave * Math.sin(t * Math.PI);
    const zWave = Math.sin(t * Math.PI * 7) * 0.008 * Math.sin(t * Math.PI);

    clavusRoot.push([rx, y, 0]);
    clavusOuter.push([ox, y * 1.02, zWave]);
  }
  const clavusGeo = createCurvedFinGeometry({
    rootCurve: clavusRoot,
    outerCurve: clavusOuter,
    subdivisionsU: 12,
    subdivisionsV: 52,
    baseThickness: 0.046,
    tipThickness: 0.0085,
    flexWeight: 0.75,
    bodyLength,
  });
  const clavusMesh = new THREE.Mesh(clavusGeo, clavusMatRes.material);
  clavusMesh.name = 'ocean-sunfish-scalloped-clavus';
  group.add(clavusMesh);

  // =========================================================================
  // TOWERING ELONGATED DORSAL & ANAL SCULLING PADDLE FINS (true 3D NACA hydrofoils!)
  // Total vertical fin-tip-to-fin-tip span ≈ 2.12 units (y ∈ [-1.06, +1.06])
  // =========================================================================
  const paddleMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    useSpeciesTexture: false,
    bodyLength,
    followBodyWave: false,
    swimAmp: 0.016,
    swimFreq: 3.0,
    color: '#6c7f96',
    roughness: 0.32,
    metalness: 0.18,
    clearcoat: 0.74,
    opacity: 1.0,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    rimColor: '#e2e8f0',
    rimStrength: 0.52,
    sssColor: '#cbd5e1',
    sssStrength: 0.22,
  });
  if (textures.bumpMap) {
    paddleMatRes.material.bumpMap = textures.bumpMap;
    paddleMatRes.material.bumpScale = 0.024;
    paddleMatRes.material.needsUpdate = true;
  }
  allUniforms.push(paddleMatRes.uniforms);

  const buildSunfishPaddleGeo = (isDorsal: boolean): THREE.BufferGeometry => {
    const paddleSpan = 0.67;
    // Build a true NACA cambered hydrofoil extending along +Z, then rotate rigidly into +Y / -Y!
    const geo = createWingSurfaceGeometry({
      mode: 'single-left',
      halfSpan: paddleSpan,
      segmentsSpan: 24,
      segmentsChord: 18,
      leadingEdgeX: (s) => {
        // Thick muscular base curving smoothly backward into a rounded sculling wingtip
        const tipRound = smoothstep(0.84, 1.0, s);
        return lerp(0.175, -0.105, Math.pow(s, 0.88)) - 0.055 * tipRound;
      },
      trailingEdgeX: (s) => {
        const tipRound = smoothstep(0.84, 1.0, s);
        return lerp(-0.175, -0.215, Math.pow(s, 0.72)) + 0.048 * tipRound;
      },
      thickness: (s) => 0.054 * (1 - 0.84 * Math.pow(s, 0.92)),
      camberY: () => 0,
    });
    // rotateX(-PI/2): +Z -> +Y (dorsal pointing up!), ±Y airfoil thickness -> ∓Z lateral thickness!
    // rotateX(+PI/2): +Z -> -Y (anal pointing down!), ±Y airfoil thickness -> ±Z lateral thickness!
    geo.rotateX(isDorsal ? -Math.PI * 0.5 : Math.PI * 0.5);
    return sanitizeBufferGeometry(geo);
  };

  const paddleAttachU = 0.68;
  const paddleAttachX = stationX(bodyLength, paddleAttachU);
  const dorsalBaseY = evaluateDorsalY(profile, paddleAttachU) - 0.065;
  const analBaseY = evaluateVentralY(profile, paddleAttachU) + 0.065;

  const dorsalPaddlePivot = new THREE.Group();
  dorsalPaddlePivot.name = 'ocean-sunfish-dorsal-paddle';
  dorsalPaddlePivot.position.set(paddleAttachX, dorsalBaseY, 0);
  dorsalPaddlePivot.add(new THREE.Mesh(buildSunfishPaddleGeo(true), paddleMatRes.material));
  group.add(dorsalPaddlePivot);

  const analPaddlePivot = new THREE.Group();
  analPaddlePivot.name = 'ocean-sunfish-anal-paddle';
  analPaddlePivot.position.set(paddleAttachX, analBaseY, 0);
  analPaddlePivot.add(new THREE.Mesh(buildSunfishPaddleGeo(false), paddleMatRes.material));
  group.add(analPaddlePivot);

  // =========================================================================
  // CUTE SMALL ROUND FLUTTERING PECTORAL FLIPPERS
  // =========================================================================
  const pecMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: false,
    swimAmp: 0.035,
    swimFreq: 3.4,
    color: '#cbd5e1',
    roughness: 0.28,
    metalness: 0.12,
    clearcoat: 0.72,
    opacity: 0.9,
    rimColor: '#f1f5f9',
    rimStrength: 0.46,
    sssColor: '#e2e8f0',
    sssStrength: 0.34,
  });
  allUniforms.push(pecMatRes.uniforms);

  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'sunfish-pectoral',
    u: 0.39,
    y: -0.025,
    embedZ: 0.018,
    rootCurvePosZ: [
      [0.028, 0.042, 0],
      [0.0, 0.0, 0],
      [-0.028, -0.042, 0],
    ],
    outerCurvePosZ: [
      [0.02, 0.082, 0.085],
      [-0.072, 0.052, 0.118],
      [-0.105, -0.012, 0.108],
      [-0.055, -0.068, 0.068],
    ],
    baseThickness: 0.014,
    tipThickness: 0.0022,
    subdivisionsU: 10,
    subdivisionsV: 14,
    camber: 0.014,
    flexWeight: 1.0,
    material: pecMatRes.material,
  });

  // =========================================================================
  // BIG EXPRESSIVE LATERAL EYES & SCULPTED TINY PERMANENTLY-SURPRISED "o" MOUTH!
  // =========================================================================
  const uEye = 0.215;
  const yEye = evaluateSpineY(profile, uEye) + 0.085;
  const eyeRadius = 0.068;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius) + 0.005,
    radius: eyeRadius,
    irisColor: species.traits?.eyeColor ?? '#fef08a',
    yawOffset: 0.22,
  });
  group.add(eyes);

  // Sculpted Tiny Permanently-Surprised "o" Mouth right at the snout tip!
  const mouthGroup = new THREE.Group();
  mouthGroup.name = 'ocean-sunfish-surprised-o-mouth';
  mouthGroup.position.set(stationX(bodyLength, 0.0) + 0.004, -0.02, 0);
  group.add(mouthGroup);

  // Plush pale-silver-cream circular "o" lip ring facing +X
  const lipRingGeo = sanitizeBufferGeometry(new THREE.TorusGeometry(0.046, 0.019, 14, 28));
  lipRingGeo.rotateY(Math.PI * 0.5);
  lipRingGeo.scale(1.15, 1.18, 0.88);
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#dbe4ee'),
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.8,
    clearcoatRoughness: 0.14,
  });
  mouthGroup.add(new THREE.Mesh(lipRingGeo, lipMat));

  // Recessed dark interior of the tiny "o" mouth
  const oralCavityGeo = sanitizeBufferGeometry(new THREE.CylinderGeometry(0.036, 0.028, 0.06, 16));
  oralCavityGeo.rotateZ(Math.PI * 0.5);
  oralCavityGeo.scale(1.0, 1.14, 0.84);
  const oralCavityMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0f172a'),
    roughness: 0.72,
    metalness: 0.02,
  });
  const oralCavityMesh = new THREE.Mesh(oralCavityGeo, oralCavityMat);
  oralCavityMesh.position.x = -0.026;
  mouthGroup.add(oralCavityMesh);

  // Tiny adorable fused ivory beak plate peeking inside the "o" mouth (authentic Tetraodontiformes anatomy!)
  const beakGeo = sanitizeBufferGeometry(new THREE.TorusGeometry(0.029, 0.0085, 10, 20));
  beakGeo.rotateY(Math.PI * 0.5);
  beakGeo.scale(0.85, 1.1, 0.82);
  const beakMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f8fafc'),
    roughness: 0.15,
    metalness: 0.05,
    clearcoat: 0.95,
  });
  const beakMesh = new THREE.Mesh(beakGeo, beakMat);
  beakMesh.position.x = -0.004;
  mouthGroup.add(beakMesh);

  return {
    group,
    species,
    hitRadiusScale: 1.32,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const scared = clamp(params.scaredLevel, 0, 1);

      // Iconic synchronous Mola mola side-to-side dorsal + anal paddle sculling!
      // Dorsal points +Y (rotation.x = +angle tilts tip +Z); Anal points -Y (rotation.x = -angle ALSO tilts tip +Z!)
      const scullWave = Math.sin(params.phase * 1.15);
      const featherWave = Math.cos(params.phase * 1.15);
      const scullAmp = 0.42 + scared * 0.2;
      const turnSteer = clamp(params.turnBend, -1, 1) * 0.24;

      const dorsalAngleX = scullWave * scullAmp + turnSteer;
      const analAngleX = -scullWave * scullAmp - turnSteer;
      const featherY = featherWave * (0.2 + scared * 0.1);

      const bodyZAtPaddle = computeCarangiformZ(
        paddleAttachU,
        bodyLength,
        swimAmp,
        swimFreq,
        params,
      );
      dorsalPaddlePivot.position.z = bodyZAtPaddle;
      analPaddlePivot.position.z = bodyZAtPaddle;
      dorsalPaddlePivot.rotation.set(dorsalAngleX, featherY, -0.05);
      analPaddlePivot.rotation.set(analAngleX, featherY, 0.05);

      // Cute rapid independent fluttering on the tiny round pectoral flippers!
      const pecFlutter = Math.sin(params.phase * 2.95) * (0.34 + scared * 0.22);
      const pecLift = Math.cos(params.phase * 2.95) * 0.16;
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);
      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(pecLift, 0.18 + pecFlutter, 0.08);
      pecRig.rightPivot.rotation.set(-pecLift, -0.18 - pecFlutter, -0.08);

      // Subtle breathing pulse on the permanently-surprised "o" mouth
      const oBreath = 1.0 + Math.sin(params.timeSec * (2.1 + scared * 1.8)) * 0.065;
      mouthGroup.scale.set(1.0, oBreath, oBreath);
      mouthGroup.position.z = computeCarangiformZ(0.01, bodyLength, swimAmp, swimFreq, params);
      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};
