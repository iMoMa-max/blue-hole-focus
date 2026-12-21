/**
 * 3D Pelagic Speedsters & Reef Showcase Predators Builders for Blue Hole Focus (Phase 2).
 *
 * Full Coverage across 3 Archetype Builders (15 Species):
 * 1. `buildTuna3D`       (`kind === 'tuna'` — 7 species):
 *    `bluefin-tuna`, `yellowfin-tuna`, `mahi-mahi`, `blue-mackerel`,
 *    `atlantic-bonito`, `golden-trevally`, `yellowtail-amberjack`
 * 2. `buildBillfish3D`   (`kind === 'billfish'` — 3 species):
 *    `sailfish`, `swordfish`, `barracuda`
 * 3. `buildParrotfish3D` (`kind === 'parrotfish'` — 5 species):
 *    `parrotfish`, `humphead-wrasse`, `coral-grouper`, `red-snapper`, `bigeye-scad`
 *
 * Coordinate & UV Conventions (aligned 1:1 with geometryUtils.ts, underwaterMaterial.ts, textureGenerator.ts):
 * - Local space: +X snout, -X tail, +Y dorsal, -Y ventral, ±Z lateral.
 * - Canonical bounding extent ≈ 2.0–2.35 units centered near (0, 0, 0).
 * - Textures use `flipY = false`: v=0 dorsal -> v=1 ventral; operculum aligned at u ≈ 0.255.
 * - Strictly null-safe when `textures.albedoMap === null` (Vitest/Node headless mode).
 * - `dispose()` disposes ONLY instance-owned geometries & materials — NEVER shared `textures`.
 */

import * as THREE from 'three';
import type { FishSpecies } from '../../fishCatalog';
import {
  createAnatomicalEyePair,
  createCurvedFinGeometry,
  createLoftedBodyGeometry,
  createTaperedTubeGeometry,
  createWingSurfaceGeometry,
} from '../geometryUtils';
import type {
  Fish3DBuilderFn,
  Fish3DInstance,
  Fish3DUpdateParams,
  SpeciesThreeTextures,
  SwimMode,
  UnderwaterUniforms,
} from '../types';
import {
  createUnderwaterFishMaterial,
  updateUnderwaterUniforms,
} from '../underwaterMaterial';

// ============================================================================
// Shared Math, Attribute Sync, Surface Sampling & Disposal Helpers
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

function safePow(x: number, p: number): number {
  return x <= 1e-5 ? 0 : Math.pow(x, p);
}

/**
 * Synchronizes `aSpineT` and `aFinFlex` vertex attributes so every attached fin,
 * bill, beak, finlet, or spine deforms in exact lockstep with the main body wave.
 */
function syncSwimAttributes(
  geometry: THREE.BufferGeometry,
  bodyLength: number,
  flexEval: number | ((x: number, y: number, z: number, oldFlex: number) => number),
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

    spineTs[i] = clamp((safeLen * 0.5 - x) / safeLen, 0, 1.65);
    finFlexes[i] =
      typeof flexEval === 'number' ? flexEval : clamp(flexEval(x, y, z, prevFlex), 0, 1.5);
  }

  geometry.setAttribute('aSpineT', new THREE.BufferAttribute(spineTs, 1));
  geometry.setAttribute('aFinFlex', new THREE.BufferAttribute(finFlexes, 1));
  return geometry;
}

/**
 * Remaps UVs of an auxiliary sculpted body appendage onto a clean patch of the species
 * body texture so it seamlessly shares skin coloration, mottling, and dermal bump.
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
 * Samples the exact lateral outer surface Z (`>= 0`) of a lofted body near `(targetX, targetY)`
 * so anatomical 3D eyes seat flush inside their skull orbital sockets (never buried or floating).
 */
function sampleSurfaceZAt(
  geometry: THREE.BufferGeometry,
  targetX: number,
  targetY: number,
  fallbackZ: number,
): number {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return fallbackZ;

  let bestZ = -1;
  let found = false;
  for (let i = 0; i < posAttr.count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);
    if (pz < 0) continue;
    if (Math.abs(px - targetX) <= 0.055 && Math.abs(py - targetY) <= 0.045) {
      if (pz > bestZ) {
        bestZ = pz;
        found = true;
      }
    }
  }
  return found && bestZ > 0.01 ? bestZ : fallbackZ;
}

/**
 * Exact TypeScript mirror of GPU `thunniform` lateral displacement at longitudinal coordinate `x`.
 */
function evalThunniformZOffset(
  x: number,
  bodyLength: number,
  swimAmp: number,
  swimFreq: number,
  params: Fish3DUpdateParams,
): number {
  const uwLen = Math.max(bodyLength, 0.05);
  const uwT = clamp((uwLen * 0.5 - x) / uwLen, 0, 1.65);
  const amp = swimAmp * (1 + clamp(params.scaredLevel, 0, 1) * 0.58);
  const turnBend = clamp(params.turnBend, -1.25, 1.25);
  const tRear = clamp((uwT - 0.16) / 0.84, 0, 1.45);
  const env = safePow(tRear, 2.2);
  const arg = uwT * swimFreq - params.phase;
  const waveZ = Math.sin(arg) * amp * env;
  const bendZ = turnBend * uwLen * 0.18 * safePow(clamp(uwT, 0, 1.45), 1.6);
  return waveZ + bendZ;
}

/**
 * Exact TypeScript mirror of GPU `carangiform` lateral displacement at longitudinal coordinate `x`.
 */
function evalCarangiformZOffset(
  x: number,
  bodyLength: number,
  swimAmp: number,
  swimFreq: number,
  params: Fish3DUpdateParams,
): number {
  const uwLen = Math.max(bodyLength, 0.05);
  const uwT = clamp((uwLen * 0.5 - x) / uwLen, 0, 1.65);
  const amp = swimAmp * (1 + clamp(params.scaredLevel, 0, 1) * 0.58);
  const turnBend = clamp(params.turnBend, -1.25, 1.25);
  const env = safePow(clamp(uwT, 0, 1.5), 1.8);
  const arg = uwT * swimFreq - params.phase;
  const waveZ = Math.sin(arg) * amp * env;
  const bendEnv = safePow(clamp(uwT, 0, 1.5), 1.45) - 0.18 * clamp(uwT, 0, 1.0);
  const bendZ = turnBend * uwLen * 0.22 * bendEnv;
  return waveZ + bendZ;
}

/**
 * Safely disposes all unique BufferGeometries and Materials created by this instance.
 * Explicitly NEVER calls `textures.dispose()` on shared cached species textures.
 */
function disposeOwnedResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry) {
        geometries.add(mesh.geometry);
      }
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) {
          if (m) materials.add(m);
        }
      } else if (mesh.material) {
        materials.add(mesh.material);
      }
    }
  });

  for (const geo of geometries) {
    geo.dispose();
  }
  for (const mat of materials) {
    mat.dispose();
  }
}

// ============================================================================
// 1. Tuna, Mackerel, Jacks & Mahi-Mahi (`buildTuna3D` — 7 species)
// ============================================================================

export const buildTuna3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const id = species.id;
  const isMahi = id === 'mahi-mahi' || species.traits?.headStyle === 'hump';
  const isBluefin = id === 'bluefin-tuna';
  const isYellowfin = id === 'yellowfin-tuna';
  const isMackerel = id === 'blue-mackerel';
  const isBonito = id === 'atlantic-bonito';
  const isTrevally = id === 'golden-trevally';
  const isAmberjack = id === 'yellowtail-amberjack';
  const hasFinlets = isBluefin || isYellowfin || isMackerel || isBonito;

  const root = new THREE.Group();
  root.name = `pelagic-tuna-${id}`;

  const content = new THREE.Group();
  content.position.set(isMahi ? 0.16 : 0.19, 0, 0);
  root.add(content);

  const torsoLength = isMahi ? 1.62 : isBluefin ? 1.68 : isYellowfin ? 1.68 : 1.66;
  const halfLen = torsoLength * 0.5;
  const swimMode: SwimMode = isMahi ? 'carangiform' : 'thunniform';
  const swimAmp = isMahi ? torsoLength * 0.072 : torsoLength * 0.068;
  const swimFreq = isMahi ? 4.9 : isMackerel || isBonito ? 5.2 : 4.75;

  const uniformsList: UnderwaterUniforms[] = [];

  // High-gloss metallic pelagic torpedo skin catching sharp chrome caustics
  const { material: bodyMat, uniforms: bodyUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    roughness: 0.18,
    metalness: isMahi ? 0.28 : 0.34,
    clearcoat: 0.96,
    clearcoatRoughness: 0.09,
    bumpScale: 0.022,
    rimColor: isMahi || isTrevally ? '#fde047' : '#93c5fd',
    rimStrength: 0.56,
    sssColor: species.accentColor,
    sssStrength: 0.16,
    causticsIntensity: 0.56,
  });
  uniformsList.push(bodyUniforms);

  // Median sickle dorsal, anal, and lunate caudal fins (wave-locked to spine!)
  const { material: medianFinMat, uniforms: medianFinUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    followBodyWave: true,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    opacity: 0.94,
    roughness: 0.24,
    metalness: 0.18,
    clearcoat: 0.84,
    bumpScale: 0.016,
    rimStrength: 0.48,
    sssStrength: 0.42,
    causticsIntensity: 0.34,
  });
  uniformsList.push(medianFinUniforms);

  // Articulated swept pectoral blades (subtle dynamic dihedral tuck & turn banking)
  const { material: pecFinMat, uniforms: pecFinUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    followBodyWave: false,
    bodyLength: torsoLength,
    swimAmp: swimAmp * 0.48,
    swimFreq,
    opacity: 0.92,
    roughness: 0.24,
    metalness: 0.18,
    clearcoat: 0.84,
    bumpScale: 0.015,
    rimStrength: 0.46,
    sssStrength: 0.40,
    causticsIntensity: 0.32,
  });
  uniformsList.push(pecFinUniforms);

  // -------------------------------------------------------------------------
  // A. Sleek Metallic Hydrodynamic Torpedo Torso (52 × 32 loft)
  // -------------------------------------------------------------------------
  const heightRatio = species.traits?.bodyHeightRatio ?? 0.36;
  const bodyScaleY = heightRatio / 0.36;

  const dorsalY = (u: number): number => {
    if (isMahi) {
      // Iconic steep vertical squared bull-forehead cliff (u = 0..0.14) tapering sleekly to slender tail!
      const steepBrow = Math.pow(clamp(u / 0.11, 0, 1), 0.34);
      const bullCrest = 0.068 * gauss(u, 0.135, 0.095);
      const sleekTaper = 1 - 0.82 * Math.pow(u, 1.38);
      const h = (0.018 + 0.215 * steepBrow + bullCrest) * sleekTaper;
      return Math.max(h, 0.026 * smoothstep(0.75, 1.0, u));
    }
    if (isTrevally) {
      // Deeper arched jack brow & fuller diamond profile
      const brow = Math.pow(clamp(u / 0.20, 0, 1), 0.50);
      const arch = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
      const h = 0.012 + 0.268 * brow * (0.20 + 0.80 * arch) * (1 - 0.76 * Math.pow(u, 2.0));
      return Math.max(h, 0.024 * smoothstep(0.78, 1.0, u));
    }
    // Classic high-speed scombrid / tuna teardrop torpedo (conical nose -> muscular mid-back -> needle peduncle)
    const nose = Math.pow(clamp(u / 0.22, 0, 1), 0.62);
    const bodyArch = Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
    const pedunclePinch = 1 - 0.80 * Math.pow(u, 2.15);
    const h = 0.010 + 0.238 * bodyScaleY * nose * (0.16 + 0.84 * bodyArch) * pedunclePinch;
    return Math.max(h, 0.022 * smoothstep(0.80, 1.0, u));
  };

  const ventralY = (u: number): number => {
    if (isMahi) {
      const chin = Math.pow(clamp(u / 0.16, 0, 1), 0.56);
      const belly = Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
      const h = 0.014 + 0.185 * chin * (0.18 + 0.82 * belly) * (1 - 0.78 * Math.pow(u, 1.75));
      return Math.max(h, 0.024 * smoothstep(0.78, 1.0, u));
    }
    const chin = Math.pow(clamp(u / 0.22, 0, 1), 0.64);
    const belly = Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
    const pinch = 1 - 0.81 * Math.pow(u, 2.15);
    const h = 0.010 + 0.228 * bodyScaleY * chin * (0.16 + 0.84 * belly) * pinch;
    return Math.max(h, 0.021 * smoothstep(0.80, 1.0, u));
  };

  const halfWidthZ = (u: number): number => {
    if (isMahi) {
      // Laterally sleek compressed speedster with muscular shoulder
      const body = 0.145 * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.68) * Math.PI), 0.72);
      return Math.max(0.020, 0.014 * (1 - u) + body * (1 - 0.65 * Math.pow(u, 1.85)));
    }
    // Muscular circular-oval tuna/mackerel cross-section + authentic lateral caudal keel at u ∈ [0.87, 1.0]!
    const baseThick = isBluefin ? 0.228 : isYellowfin ? 0.205 : isMackerel || isBonito ? 0.158 : 0.175;
    const girth = baseThick * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.70) * Math.PI), 0.78);
    const caudalKeel = (hasFinlets || isTrevally ? 0.032 : 0.020) * gauss(u, 0.93, 0.075);
    const w = 0.012 * (1 - u) + girth * (1 - 0.74 * Math.pow(u, 2.05)) + caudalKeel;
    return Math.max(w, 0.022 * smoothstep(0.84, 1.0, u));
  };

  const bodyGeo = createLoftedBodyGeometry({
    segmentsLength: 52,
    segmentsRadial: 32,
    length: torsoLength,
    dorsalY,
    ventralY,
    halfWidthZ,
    superPower: (u) => {
      if (isMahi) return lerp(2.15, 1.75, u);
      // Rounded muscular tuna torso with crisp flared lateral keel at peduncle
      return 2.05 + 0.35 * gauss(u, 0.93, 0.08);
    },
    spineCurveY: (u) => {
      if (isMahi) return 0.018 * Math.exp(-Math.pow(u / 0.22, 2)) - 0.012 * u;
      return 0.008 * Math.sin(u * Math.PI);
    },
    mouthIndent: {
      uMax: 0.10,
      depth: 0.030,
      yOffset: isMahi ? -0.028 : -0.010,
    },
    operculumFlare: {
      u: 0.255,
      width: 0.045,
      amount: 0.014,
    },
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'tuna-torso';
  content.add(bodyMesh);

  // -------------------------------------------------------------------------
  // B. Dorsal & Anal Fin Architecture (Continuous Crest for Mahi-Mahi, Sickle + Finlets for Tunas!)
  // -------------------------------------------------------------------------
  if (isMahi) {
    // Iconic continuous full-length flowing cobalt-emerald-gold dorsal crest from bull brow to tail!
    const mahiDorsalRoot: [number, number, number][] = [];
    const mahiDorsalOuter: [number, number, number][] = [];
    const stations = 9;
    for (let i = 0; i < stations; i++) {
      const t = i / (stations - 1);
      const u = lerp(0.11, 0.91, t);
      const px = halfLen - u * torsoLength;
      const rootY = dorsalY(u) * 0.84;
      const sailLift =
        0.18 * Math.sin(Math.pow(t, 0.62) * Math.PI) * (1.12 - 0.38 * t) +
        0.04 * Math.sin(t * Math.PI * 5) * Math.sin(t * Math.PI);
      mahiDorsalRoot.push([px, rootY, 0]);
      mahiDorsalOuter.push([px - 0.06, rootY + 0.06 + sailLift, 0]);
    }
    const mahiDorsalGeo = createCurvedFinGeometry({
      rootCurve: mahiDorsalRoot,
      outerCurve: mahiDorsalOuter,
      subdivisionsU: 12,
      subdivisionsV: 28,
      baseThickness: 0.018,
      tipThickness: 0.0025,
      flexWeight: 0.85,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(mahiDorsalGeo, torsoLength, (_x, _y, _z, f) => f * 0.85);
    const mahiDorsalMesh = new THREE.Mesh(mahiDorsalGeo, medianFinMat);
    mahiDorsalMesh.name = 'mahi-dorsal-crest';
    content.add(mahiDorsalMesh);

    // Long flowing Mahi-Mahi anal fin
    const mahiAnalGeo = createCurvedFinGeometry({
      rootCurve: [
        [halfLen - 0.48 * torsoLength, -ventralY(0.48) * 0.82, 0],
        [halfLen - 0.70 * torsoLength, -ventralY(0.70) * 0.82, 0],
        [halfLen - 0.90 * torsoLength, -ventralY(0.90) * 0.82, 0],
      ],
      outerCurve: [
        [halfLen - 0.54 * torsoLength, -ventralY(0.48) - 0.14, 0],
        [halfLen - 0.74 * torsoLength, -ventralY(0.70) - 0.10, 0],
        [halfLen - 0.93 * torsoLength, -ventralY(0.90) - 0.06, 0],
      ],
      subdivisionsU: 8,
      subdivisionsV: 18,
      baseThickness: 0.015,
      tipThickness: 0.0025,
      flexWeight: 0.75,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(mahiAnalGeo, torsoLength, (_x, _y, _z, f) => f * 0.72);
    const mahiAnalMesh = new THREE.Mesh(mahiAnalGeo, medianFinMat);
    mahiAnalMesh.name = 'mahi-anal-fin';
    content.add(mahiAnalMesh);
  } else {
    // 1. Spiny First Dorsal Fin (sleek swept triangular predator blade)
    const d1u0 = 0.28;
    const d1u1 = isMackerel ? 0.44 : 0.52;
    const d1X0 = halfLen - d1u0 * torsoLength;
    const d1X1 = halfLen - d1u1 * torsoLength;
    const d1PeakH = isTrevally ? 0.40 : isBluefin || isYellowfin ? 0.38 : 0.32;

    const firstDorsalGeo = createCurvedFinGeometry({
      rootCurve: [
        [d1X0, dorsalY(d1u0) * 0.82, 0],
        [lerp(d1X0, d1X1, 0.5), dorsalY((d1u0 + d1u1) * 0.5) * 0.84, 0],
        [d1X1, dorsalY(d1u1) * 0.84, 0],
      ],
      outerCurve: [
        [d1X0 - 0.07, d1PeakH, 0],
        [lerp(d1X0, d1X1, 0.45) - 0.05, d1PeakH * 0.76, 0],
        [d1X1 - 0.02, dorsalY(d1u1) * 0.92 + 0.03, 0],
      ],
      subdivisionsU: 10,
      subdivisionsV: 18,
      baseThickness: 0.018,
      tipThickness: 0.0028,
      flexWeight: 0.55,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(firstDorsalGeo, torsoLength, (_x, _y, _z, f) => f * 0.52);
    const firstDorsalMesh = new THREE.Mesh(firstDorsalGeo, medianFinMat);
    firstDorsalMesh.name = 'tuna-first-dorsal';
    content.add(firstDorsalMesh);

    // 2. Iconic Swept Sickle Second Dorsal Fin (EXTRA-LONG bright yellow scythe for Yellowfin Tuna!)
    const d2u0 = isMackerel ? 0.56 : 0.54;
    const d2u1 = isTrevally || isAmberjack ? 0.84 : 0.67;
    const d2X0 = halfLen - d2u0 * torsoLength;
    const d2X1 = halfLen - d2u1 * torsoLength;
    const sickleH = isYellowfin ? 0.54 : isBluefin ? 0.42 : isTrevally ? 0.44 : 0.31;
    const sickleSweep = isYellowfin ? 0.36 : isBluefin ? 0.22 : 0.16;

    // Dedicated golden sickle material for Yellowfin Tuna so its namesake yellow scythes shine!
    let sickleMat = medianFinMat;
    if (isYellowfin) {
      const { material: yMat, uniforms: yUni } = createUnderwaterFishMaterial({
        species,
        textures,
        swimMode,
        isFin: true,
        followBodyWave: true,
        useSpeciesTexture: false,
        color: '#facc15',
        bodyLength: torsoLength,
        swimAmp,
        swimFreq,
        transparent: false,
        depthWrite: true,
        opacity: 1.0,
        side: THREE.FrontSide,
        roughness: 0.24,
        metalness: 0.14,
        clearcoat: 0.86,
        rimColor: '#fef08a',
        rimStrength: 0.52,
        sssColor: '#fde047',
        sssStrength: 0.45,
      });
      uniformsList.push(yUni);
      sickleMat = yMat;
    }

    const secondDorsalGeo = createCurvedFinGeometry({
      rootCurve: [
        [d2X0, dorsalY(d2u0) * 0.80, 0],
        [lerp(d2X0, d2X1, 0.5), dorsalY((d2u0 + d2u1) * 0.5) * 0.82, 0],
        [d2X1, dorsalY(d2u1) * 0.82, 0],
      ],
      outerCurve: [
        [d2X0 - sickleSweep * 0.55, sickleH * 0.78, 0],
        [d2X0 - sickleSweep, sickleH, 0],
        [d2X0 - sickleSweep * 0.75, sickleH * 0.55, 0],
        [d2X1 - 0.04, dorsalY(d2u1) + 0.03, 0],
      ],
      subdivisionsU: 12,
      subdivisionsV: 20,
      baseThickness: 0.020,
      tipThickness: 0.003,
      flexWeight: isYellowfin ? 0.95 : 0.7,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(secondDorsalGeo, torsoLength, (_x, _y, _z, f) => f * (isYellowfin ? 0.9 : 0.65));
    const secondDorsalMesh = new THREE.Mesh(secondDorsalGeo, sickleMat);
    secondDorsalMesh.name = 'tuna-second-dorsal';
    content.add(secondDorsalMesh);

    // 3. Mirror Swept Sickle Anal Fin
    const anU0 = isMackerel ? 0.60 : 0.57;
    const anU1 = isTrevally || isAmberjack ? 0.85 : 0.69;
    const anX0 = halfLen - anU0 * torsoLength;
    const anX1 = halfLen - anU1 * torsoLength;
    const analH = isYellowfin ? 0.50 : isBluefin ? 0.38 : isTrevally ? 0.40 : 0.28;

    const analGeo = createCurvedFinGeometry({
      rootCurve: [
        [anX0, -ventralY(anU0) * 0.80, 0],
        [lerp(anX0, anX1, 0.5), -ventralY((anU0 + anU1) * 0.5) * 0.82, 0],
        [anX1, -ventralY(anU1) * 0.82, 0],
      ],
      outerCurve: [
        [anX0 - sickleSweep * 0.52, -analH * 0.78, 0],
        [anX0 - sickleSweep * 0.95, -analH, 0],
        [anX0 - sickleSweep * 0.70, -analH * 0.52, 0],
        [anX1 - 0.04, -ventralY(anU1) - 0.03, 0],
      ],
      subdivisionsU: 12,
      subdivisionsV: 20,
      baseThickness: 0.018,
      tipThickness: 0.003,
      flexWeight: isYellowfin ? 0.95 : 0.7,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(analGeo, torsoLength, (_x, _y, _z, f) => f * (isYellowfin ? 0.9 : 0.65));
    const analMesh = new THREE.Mesh(analGeo, sickleMat);
    analMesh.name = 'tuna-anal-fin';
    content.add(analMesh);

    // 4. Authentic Miniature Triangular Dorsal & Ventral Scombrid Finlets (6–8 pairs!)
    if (hasFinlets) {
      const finletCount = isMackerel ? 5 : isBonito ? 7 : 8;
      const finletColor = isYellowfin
        ? '#facc15'
        : isBluefin
          ? '#fde047'
          : isMackerel
            ? '#cbd5e1'
            : '#94a3b8';
      const { material: finletMat, uniforms: finletUniforms } = createUnderwaterFishMaterial({
        species,
        textures,
        swimMode,
        isFin: true,
        followBodyWave: true,
        useSpeciesTexture: false,
        color: finletColor,
        bodyLength: torsoLength,
        swimAmp,
        swimFreq,
        transparent: false,
        depthWrite: true,
        opacity: 1.0,
        side: THREE.FrontSide,
        roughness: 0.25,
        metalness: 0.16,
        clearcoat: 0.8,
        rimStrength: 0.45,
        sssStrength: 0.35,
      });
      uniformsList.push(finletUniforms);

      for (let i = 0; i < finletCount; i++) {
        const t = i / (finletCount - 1);
        const u = lerp(0.70, 0.94, t);
        const fx = halfLen - u * torsoLength;
        const sizeScale = 1 - 0.38 * Math.abs(t - 0.35);
        const fH = 0.044 * sizeScale;
        const fW = 0.036 * sizeScale;

        // Dorsal mini triangular racing finlet
        const dy = dorsalY(u) * 0.82;
        const dFinletGeo = createCurvedFinGeometry({
          rootCurve: [
            [fx + fW * 0.4, dy, 0],
            [fx - fW * 0.5, dy * 0.95, 0],
          ],
          outerCurve: [
            [fx - fW * 0.1, dy + fH, 0],
            [fx - fW * 1.05, dy + fH * 0.72, 0],
          ],
          subdivisionsU: 3,
          subdivisionsV: 4,
          baseThickness: 0.008,
          tipThickness: 0.002,
          flexWeight: 0.25,
          sideSign: 0,
          bodyLength: torsoLength,
        });
        syncSwimAttributes(dFinletGeo, torsoLength, 0.2);
        const dFinletMesh = new THREE.Mesh(dFinletGeo, finletMat);
        dFinletMesh.name = `tuna-dorsal-finlet-${i}`;
        content.add(dFinletMesh);

        // Ventral mini triangular racing finlet
        const vy = -ventralY(u) * 0.82;
        const vFinletGeo = createCurvedFinGeometry({
          rootCurve: [
            [fx + fW * 0.4, vy, 0],
            [fx - fW * 0.5, vy * 0.95, 0],
          ],
          outerCurve: [
            [fx - fW * 0.1, vy - fH, 0],
            [fx - fW * 1.05, vy - fH * 0.72, 0],
          ],
          subdivisionsU: 3,
          subdivisionsV: 4,
          baseThickness: 0.008,
          tipThickness: 0.002,
          flexWeight: 0.25,
          sideSign: 0,
          bodyLength: torsoLength,
        });
        syncSwimAttributes(vFinletGeo, torsoLength, 0.2);
        const vFinletMesh = new THREE.Mesh(vFinletGeo, finletMat);
        vFinletMesh.name = `tuna-ventral-finlet-${i}`;
        content.add(vFinletMesh);
      }
    }
  }

  // -------------------------------------------------------------------------
  // C. Swept Pectoral Blades & Small Pelvic Stabilizers
  // -------------------------------------------------------------------------
  const pecU = isMahi ? 0.27 : 0.29;
  const pecX = halfLen - pecU * torsoLength;
  const pecY = -ventralY(pecU) * 0.28;
  const pecZ = sampleSurfaceZAt(bodyGeo, pecX, pecY, halfWidthZ(pecU) * 0.86) - 0.014;
  const pecSpan = isYellowfin || isTrevally ? 0.40 : isBluefin ? 0.34 : isMahi ? 0.32 : 0.28;

  const pecPivots: { group: THREE.Group; side: 1 | -1 }[] = [];
  for (const side of [1, -1] as const) {
    const pivot = new THREE.Group();
    pivot.name = side > 0 ? 'tuna-pectoral-pivot-left' : 'tuna-pectoral-pivot-right';
    pivot.position.set(pecX, pecY, side * pecZ);

    const pecGeo = createWingSurfaceGeometry({
      mode: side > 0 ? 'single-left' : 'single-right',
      halfSpan: pecSpan,
      leadingEdgeX: (s) => 0.06 - 0.36 * Math.pow(s, 1.18),
      trailingEdgeX: (s) => -0.06 - 0.28 * Math.pow(s, 1.35) + 0.025 * Math.sin(s * Math.PI),
      thickness: (s) => 0.015 * Math.pow(1 - s, 1.3) + 0.0025,
      camberY: (s, c) => -0.05 * s + 0.01 * Math.sin(c * Math.PI),
      segmentsSpan: 14,
      segmentsChord: 10,
    });
    const pecMesh = new THREE.Mesh(pecGeo, pecFinMat);
    pivot.add(pecMesh);
    content.add(pivot);
    pecPivots.push({ group: pivot, side });
  }

  // Paired compact ventral pelvic fins
  const pelvX0 = halfLen - 0.32 * torsoLength;
  const pelvX1 = pelvX0 - 0.14;
  for (const side of [1, -1] as const) {
    const pelvGeo = createCurvedFinGeometry({
      rootCurve: [
        [pelvX0, -ventralY(0.32) * 0.80, side * 0.028],
        [pelvX1, -ventralY(0.40) * 0.80, side * 0.022],
      ],
      outerCurve: [
        [pelvX0 - 0.06, -ventralY(0.32) - 0.10, side * 0.095],
        [pelvX1 - 0.05, -ventralY(0.40) - 0.08, side * 0.075],
      ],
      subdivisionsU: 6,
      subdivisionsV: 8,
      baseThickness: 0.011,
      tipThickness: 0.0022,
      flexWeight: 0.45,
      sideSign: side,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(pelvGeo, torsoLength, (_x, _y, _z, f) => f * 0.4);
    const pelvMesh = new THREE.Mesh(pelvGeo, medianFinMat);
    pelvMesh.name = side > 0 ? 'tuna-pelvic-left' : 'tuna-pelvic-right';
    content.add(pelvMesh);
  }

  // -------------------------------------------------------------------------
  // D. Razor-Sharp High-Aspect-Ratio Crescent Lunate Caudal Tail
  // -------------------------------------------------------------------------
  const tailRootX = -halfLen + 0.06;
  const tailSpanY = isBluefin || isYellowfin ? 0.46 : isTrevally || isMahi ? 0.43 : 0.38;
  const tailSweepX = isMahi ? 0.44 : 0.40;

  let tailMat = medianFinMat;
  if (isAmberjack || isMahi) {
    // Vivid signature bright yellowtail crescent caudal fin!
    const { material: ytMat, uniforms: ytUni } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode,
      isFin: true,
      followBodyWave: true,
      useSpeciesTexture: false,
      color: '#fde047',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      opacity: 0.95,
      roughness: 0.22,
      metalness: 0.18,
      clearcoat: 0.86,
      rimColor: '#fef9c3',
      rimStrength: 0.5,
      sssColor: '#facc15',
      sssStrength: 0.48,
    });
    uniformsList.push(ytUni);
    tailMat = ytMat;
  }

  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [tailRootX + 0.02, 0.032, 0],
      [tailRootX - 0.02, 0.014, 0],
      [tailRootX - 0.03, 0.0, 0],
      [tailRootX - 0.02, -0.014, 0],
      [tailRootX + 0.02, -0.032, 0],
    ],
    outerCurve: [
      [tailRootX - tailSweepX * 0.46, tailSpanY * 0.56, 0],
      [tailRootX - tailSweepX * 1.00, tailSpanY, 0],        // Upper razor lunate tip
      [tailRootX - tailSweepX * 0.72, tailSpanY * 0.50, 0],
      [tailRootX - tailSweepX * 0.34, 0.0, 0],              // Deep aerodynamic V-crescent notch
      [tailRootX - tailSweepX * 0.72, -tailSpanY * 0.50, 0],
      [tailRootX - tailSweepX * 1.00, -tailSpanY, 0],       // Lower razor lunate tip
      [tailRootX - tailSweepX * 0.46, -tailSpanY * 0.56, 0],
    ],
    subdivisionsU: 14,
    subdivisionsV: 28,
    baseThickness: 0.022,
    tipThickness: 0.0028,
    flexWeight: 1.0,
    sideSign: 0,
    bodyLength: torsoLength,
  });
  syncSwimAttributes(caudalGeo, torsoLength, (_x, _y, _z, f) => f * 0.95);
  const caudalMesh = new THREE.Mesh(caudalGeo, tailMat);
  caudalMesh.name = 'tuna-caudal-tail';
  content.add(caudalMesh);

  // -------------------------------------------------------------------------
  // E. Flush-Seated Sleek Metallic Pelagic Eyes
  // -------------------------------------------------------------------------
  const eyeU = isMahi ? 0.115 : 0.12;
  const eyeX = halfLen - eyeU * torsoLength;
  const eyeY = isMahi ? -0.018 : 0.028;
  const eyeRadius = isMahi ? 0.034 : isBluefin ? 0.033 : 0.030;
  const eyeZ = sampleSurfaceZAt(bodyGeo, eyeX, eyeY, halfWidthZ(eyeU) * 0.88) - eyeRadius * 0.25;
  const eyePair = createAnatomicalEyePair({
    x: eyeX,
    y: eyeY,
    z: eyeZ,
    radius: eyeRadius,
    irisColor: isMahi || isTrevally ? '#fde047' : species.traits?.eyeColor ?? '#e2e8f0',
    yawOffset: 0.20,
  });
  content.add(eyePair);

  return {
    group: root,
    species,
    hitRadiusScale: 1.04,
    update(params: Fish3DUpdateParams) {
      for (const u of uniformsList) {
        updateUnderwaterUniforms(u, params);
      }
      const evalZ = isMahi ? evalCarangiformZOffset : evalThunniformZOffset;
      eyePair.position.z = evalZ(eyeX, torsoLength, swimAmp, swimFreq, params);

      const pecDz = evalZ(pecX, torsoLength, swimAmp, swimFreq, params);
      const bank = clamp(params.turnBend, -1, 1);
      const cruiseTuck = Math.sin(params.phase * 0.55) * 0.045;
      for (const { group, side } of pecPivots) {
        group.position.z = side * pecZ + pecDz;
        group.rotation.x = side * (cruiseTuck - bank * 0.14);
        group.rotation.y = side * (-0.12 + Math.abs(bank) * 0.08);
      }
    },
    dispose() {
      disposeOwnedResources(root);
    },
  };
};

// ============================================================================
// 2. Sailfish, Broadbill Swordfish & Great Barracuda (`buildBillfish3D` — 3 species)
// ============================================================================

export const buildBillfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const id = species.id;
  const headStyle = species.traits?.headStyle ?? 'sail';
  const isSailfish = id === 'sailfish' || headStyle === 'sail';
  const isSwordfish = id === 'swordfish' || headStyle === 'sword';
  const isBarracuda = id === 'barracuda' || headStyle === 'barracuda';

  const root = new THREE.Group();
  root.name = `pelagic-billfish-${id}`;

  // Balance spear/broadsword (+X) against sweeping lunate/forked tail (-X) around origin
  const contentOffsetX = isBarracuda ? 0.15 : isSwordfish ? -0.06 : -0.05;
  const content = new THREE.Group();
  content.position.set(contentOffsetX, 0, 0);
  root.add(content);

  const torsoLength = isBarracuda ? 1.82 : isSwordfish ? 1.36 : 1.38;
  const halfLen = torsoLength * 0.5;
  const swimMode: SwimMode = 'thunniform';
  const swimAmp = isBarracuda ? torsoLength * 0.072 : torsoLength * 0.078;
  const swimFreq = isBarracuda ? 5.1 : 4.75;

  const uniformsList: UnderwaterUniforms[] = [];

  // Mirror-metallic pelagic billfish / chrome barracuda skin
  const { material: bodyMat, uniforms: bodyUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    roughness: isBarracuda ? 0.15 : 0.18,
    metalness: isBarracuda ? 0.44 : 0.36,
    clearcoat: 0.96,
    clearcoatRoughness: 0.08,
    bumpScale: 0.020,
    rimColor: isSailfish ? '#38bdf8' : '#bae6fd',
    rimStrength: 0.56,
    sssColor: species.accentColor,
    sssStrength: 0.16,
    causticsIntensity: 0.55,
  });
  uniformsList.push(bodyUniforms);

  // Median fins (billowing sail / rigid swordfish sickle / barracuda twin dorsals & tail)
  const { material: medianFinMat, uniforms: medianFinUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    followBodyWave: true,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    opacity: isSailfish ? 0.94 : 0.92,
    roughness: 0.24,
    metalness: 0.16,
    clearcoat: 0.84,
    bumpScale: 0.018,
    rimColor: isSailfish ? '#60a5fa' : '#bae6fd',
    rimStrength: 0.52,
    sssColor: isSailfish ? '#3b82f6' : species.accentColor,
    sssStrength: isSailfish ? 0.58 : 0.38,
    causticsIntensity: 0.38,
  });
  uniformsList.push(medianFinUniforms);

  // Pectoral fins (pivoted for high-speed glide steering)
  const { material: pecFinMat, uniforms: pecFinUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    followBodyWave: false,
    bodyLength: torsoLength,
    swimAmp: swimAmp * 0.45,
    swimFreq,
    opacity: 0.92,
    roughness: 0.24,
    metalness: 0.16,
    clearcoat: 0.82,
    bumpScale: 0.015,
    rimStrength: 0.44,
    sssStrength: 0.36,
  });
  uniformsList.push(pecFinUniforms);

  // -------------------------------------------------------------------------
  // A. Streamlined Pelagic Hull (54 × 32 loft)
  // -------------------------------------------------------------------------
  const dorsalY = (u: number): number => {
    if (isBarracuda) {
      // Razor-sleek cylindrical silver pike-torpedo hull
      const snout = Math.pow(clamp(u / 0.18, 0, 1), 0.65);
      const body = 0.72 + 0.28 * Math.sin(u * Math.PI);
      const h = 0.012 + 0.128 * snout * body * (1 - 0.64 * Math.pow(u, 2.35));
      return Math.max(h, 0.022 * smoothstep(0.80, 1.0, u));
    }
    if (isSwordfish) {
      // Deep muscular broadbill shoulders tapering sharply into needle-slender peduncle
      const rise = Math.pow(clamp(u / 0.20, 0, 1), 0.56);
      const shoulder = Math.sin(Math.pow(clamp(u, 0, 1), 0.68) * Math.PI);
      const h = 0.022 + 0.198 * rise * (0.20 + 0.80 * shoulder) * (1 - 0.78 * Math.pow(u, 1.95));
      return Math.max(h, 0.024 * smoothstep(0.78, 1.0, u));
    }
    // Sailfish: athletic compressed hydrodynamic crest
    const rise = Math.pow(clamp(u / 0.22, 0, 1), 0.58);
    const body = Math.sin(Math.pow(clamp(u, 0, 1), 0.70) * Math.PI);
    const h = 0.020 + 0.178 * rise * (0.20 + 0.80 * body) * (1 - 0.78 * Math.pow(u, 1.95));
    return Math.max(h, 0.022 * smoothstep(0.80, 1.0, u));
  };

  const ventralY = (u: number): number => {
    if (isBarracuda) {
      const chin = Math.pow(clamp(u / 0.16, 0, 1), 0.58);
      const body = 0.72 + 0.28 * Math.sin(u * Math.PI);
      const h = 0.014 + 0.122 * chin * body * (1 - 0.66 * Math.pow(u, 2.35));
      return Math.max(h, 0.022 * smoothstep(0.80, 1.0, u));
    }
    const maxV = isSwordfish ? 0.175 : 0.155;
    const chin = Math.pow(clamp(u / 0.20, 0, 1), 0.62);
    const belly = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
    const h = 0.018 + maxV * chin * (0.18 + 0.82 * belly) * (1 - 0.78 * Math.pow(u, 1.95));
    return Math.max(h, 0.021 * smoothstep(0.80, 1.0, u));
  };

  const halfWidthZ = (u: number): number => {
    if (isBarracuda) {
      const body = 0.105 * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.68) * Math.PI), 0.68);
      return Math.max(0.020, 0.014 * (1 - u) + body * (1 - 0.56 * Math.pow(u, 2.1)));
    }
    const baseW = isSwordfish ? 0.168 : 0.118;
    const girth = baseW * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.68) * Math.PI), 0.74);
    const keel = 0.028 * gauss(u, 0.93, 0.08);
    return Math.max(0.020, 0.018 * (1 - u) + girth * (1 - 0.70 * Math.pow(u, 2.0)) + keel);
  };

  const bodyGeo = createLoftedBodyGeometry({
    segmentsLength: 54,
    segmentsRadial: 32,
    length: torsoLength,
    dorsalY,
    ventralY,
    halfWidthZ,
    superPower: (u) => (isBarracuda ? 2.15 : isSwordfish ? 2.2 + 0.3 * gauss(u, 0.93, 0.08) : 1.92),
    spineCurveY: (u) => (isBarracuda ? 0.004 * Math.sin(u * Math.PI) : 0.010 * Math.sin(u * Math.PI)),
    mouthIndent: isBarracuda
      ? { uMax: 0.15, depth: 0.045, yOffset: -0.012 }
      : { uMax: 0.09, depth: 0.024, yOffset: -0.020 },
    operculumFlare: {
      u: 0.255,
      width: 0.045,
      amount: 0.012,
    },
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'billfish-torso';
  content.add(bodyMesh);

  // -------------------------------------------------------------------------
  // B. Bespoke Rostrum Weapons: Spear Bill (Sailfish) / Broadsword (Swordfish) / Pike Jaw + Fangs (Barracuda)
  // -------------------------------------------------------------------------
  if (isSailfish) {
    // Sleek round tapering metallic cobalt-steel spear bill
    const { material: billMat, uniforms: billUni } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode,
      isFin: false,
      useSpeciesTexture: false,
      color: '#1e3a8a',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      roughness: 0.16,
      metalness: 0.46,
      clearcoat: 0.96,
      rimColor: '#93c5fd',
      rimStrength: 0.55,
      sssStrength: 0.0,
    });
    uniformsList.push(billUni);

    const spearGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(halfLen - 0.05, 0.014, 0),
        new THREE.Vector3(halfLen + 0.22, 0.022, 0),
        new THREE.Vector3(halfLen + 0.52, 0.024, 0),
      ],
      (t) => lerp(0.032, 0.0038, Math.pow(t, 0.85)),
      24,
      14,
      true,
    );
    syncSwimAttributes(spearGeo, torsoLength, 0);
    const spearMesh = new THREE.Mesh(spearGeo, billMat);
    spearMesh.name = 'sailfish-spear-bill';
    content.add(spearMesh);

    // Shorter pointed lower mandible beneath spear
    const lowerJawGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(halfLen - 0.07, -0.024, 0),
        new THREE.Vector3(halfLen + 0.14, -0.014, 0),
      ],
      (t) => lerp(0.024, 0.004, Math.pow(t, 0.8)),
      12,
      10,
      true,
    );
    remapUVsToPatch(lowerJawGeo, 0.02, 0.10, 0.72, 0.90);
    syncSwimAttributes(lowerJawGeo, torsoLength, 0);
    const lowerJawMesh = new THREE.Mesh(lowerJawGeo, bodyMat);
    lowerJawMesh.name = 'sailfish-lower-jaw';
    content.add(lowerJawMesh);
  } else if (isSwordfish) {
    // Iconic wide flattened double-edged knight's broadsword rostrum!
    const { material: swordMat, uniforms: swordUni } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode,
      isFin: false,
      useSpeciesTexture: false,
      color: '#334155',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      roughness: 0.16,
      metalness: 0.52,
      clearcoat: 0.96,
      rimColor: '#bae6fd',
      rimStrength: 0.58,
      sssStrength: 0.0,
    });
    uniformsList.push(swordUni);

    const swordLen = 0.62;
    const swordGeo = createLoftedBodyGeometry({
      length: swordLen,
      segmentsLength: 24,
      segmentsRadial: 16,
      // u = 0 is sword tip (+X), u = 1 is sword root at head (-X)
      dorsalY: (u) => lerp(0.0028, 0.016, Math.pow(u, 0.85)),
      ventralY: (u) => lerp(0.0025, 0.014, Math.pow(u, 0.85)),
      halfWidthZ: (u) => lerp(0.0055, 0.056, Math.pow(u, 0.78)),
      superPower: () => 2.8,
    });
    swordGeo.translate(halfLen + swordLen * 0.5 - 0.06, 0.016, 0);
    syncSwimAttributes(swordGeo, torsoLength, 0);
    const swordMesh = new THREE.Mesh(swordGeo, swordMat);
    swordMesh.name = 'swordfish-broadsword';
    content.add(swordMesh);

    // Pointed lower jaw under broadsword root
    const lowerJawGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(halfLen - 0.08, -0.028, 0),
        new THREE.Vector3(halfLen + 0.13, -0.018, 0),
      ],
      (t) => lerp(0.028, 0.004, Math.pow(t, 0.8)),
      12,
      10,
      true,
    );
    remapUVsToPatch(lowerJawGeo, 0.02, 0.10, 0.74, 0.92);
    syncSwimAttributes(lowerJawGeo, torsoLength, 0);
    const lowerJawMesh = new THREE.Mesh(lowerJawGeo, bodyMat);
    lowerJawMesh.name = 'swordfish-lower-jaw';
    content.add(lowerJawMesh);
  } else if (isBarracuda) {
    // Iconic underslung jutting pike lower mandible + subtle crisp canine needle fangs!
    const jawLen = 0.24;
    const lowerJawGeo = createLoftedBodyGeometry({
      length: jawLen,
      segmentsLength: 14,
      segmentsRadial: 14,
      dorsalY: (u) => lerp(0.010, 0.022, Math.pow(u, 0.75)),
      ventralY: (u) => lerp(0.012, 0.032, Math.pow(u, 0.75)),
      halfWidthZ: (u) => lerp(0.018, 0.052, Math.pow(u, 0.72)),
      superPower: () => 2.3,
    });
    lowerJawGeo.translate(halfLen - 0.04, -0.026, 0);
    remapUVsToPatch(lowerJawGeo, 0.02, 0.14, 0.68, 0.92);
    syncSwimAttributes(lowerJawGeo, torsoLength, 0);
    const lowerJawMesh = new THREE.Mesh(lowerJawGeo, bodyMat);
    lowerJawMesh.name = 'barracuda-jutting-jaw';
    content.add(lowerJawMesh);

    // Subtle dark parted mouth interior + crisp translucent canine fangs
    const { material: fangMat, uniforms: fangUni } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode,
      isFin: false,
      useSpeciesTexture: false,
      color: '#f8fafc',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      roughness: 0.14,
      metalness: 0.08,
      clearcoat: 0.95,
      rimStrength: 0.3,
      sssStrength: 0.0,
    });
    uniformsList.push(fangUni);

    const fangCount = 5;
    for (let i = 0; i < fangCount; i++) {
      const t = i / (fangCount - 1);
      const fx = lerp(halfLen + 0.035, halfLen - 0.12, t);
      const fz = lerp(0.016, 0.042, t);
      const fh = (i === 0 ? 0.020 : 0.015) * (1 - 0.25 * t);
      for (const side of [1, -1] as const) {
        const fangGeo = new THREE.ConeGeometry(0.0042, fh, 5);
        fangGeo.translate(fx, -0.014 + fh * 0.28, side * fz);
        syncSwimAttributes(fangGeo, torsoLength, 0);
        const fangMesh = new THREE.Mesh(fangGeo, fangMat);
        fangMesh.name = `barracuda-fang-${side > 0 ? 'L' : 'R'}-${i}`;
        content.add(fangMesh);
      }
    }
  }

  // -------------------------------------------------------------------------
  // C. Iconic Dorsal & Ventral Fin Architectures
  // -------------------------------------------------------------------------
  if (isSailfish) {
    // 1. TOWERING SCULPTED BILLOWING COBALT DORSAL SAIL!
    const sailU0 = 0.20;
    const sailU1 = 0.77;
    const sailStations = 11;
    const sailRoot: [number, number, number][] = [];
    const sailOuter: [number, number, number][] = [];

    for (let i = 0; i < sailStations; i++) {
      const t = i / (sailStations - 1);
      const u = lerp(sailU0, sailU1, t);
      const px = halfLen - u * torsoLength;
      const ry = dorsalY(u) * 0.80;
      // Dramatic soaring asymmetrical ship-sail profile (peaks high around mid-front, scalloped crest!)
      const arch = Math.pow(Math.sin(Math.pow(t, 0.76) * Math.PI), 0.72);
      const scallop = 0.018 * Math.sin(t * Math.PI * 10) * Math.sin(t * Math.PI);
      const h = 0.08 + 0.56 * arch + scallop;
      const sweep = -0.04 - 0.10 * t;
      sailRoot.push([px, ry, 0]);
      sailOuter.push([px + sweep, ry + h, 0]);
    }

    const sailGeo = createCurvedFinGeometry({
      rootCurve: sailRoot,
      outerCurve: sailOuter,
      subdivisionsU: 16,
      subdivisionsV: 32,
      baseThickness: 0.020,
      tipThickness: 0.0026,
      flexWeight: 1.0,
      camber: 0.024,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(sailGeo, torsoLength, (_x, _y, _z, f) => f * 0.95);
    const sailMesh = new THREE.Mesh(sailGeo, medianFinMat);
    sailMesh.name = 'sailfish-dorsal-sail';
    content.add(sailMesh);

    // 11 sculpted curved 3D structural fin-spine rays reinforcing the billowing sail!
    const { material: spineMat, uniforms: spineUni } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode,
      isFin: true,
      followBodyWave: true,
      useSpeciesTexture: false,
      color: '#1e3a8a',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      transparent: false,
      depthWrite: true,
      opacity: 1.0,
      roughness: 0.24,
      metalness: 0.25,
      clearcoat: 0.9,
      rimColor: '#60a5fa',
      rimStrength: 0.55,
      sssStrength: 0.15,
    });
    uniformsList.push(spineUni);

    for (let i = 0; i < sailStations; i++) {
      const rPt = sailRoot[i];
      const oPt = sailOuter[i];
      const midX = lerp(rPt[0], oPt[0], 0.52) + 0.015;
      const midY = lerp(rPt[1], oPt[1], 0.52);
      const rayGeo = createTaperedTubeGeometry(
        [
          new THREE.Vector3(rPt[0], rPt[1], 0),
          new THREE.Vector3(midX, midY, 0.012),
          new THREE.Vector3(oPt[0], oPt[1], 0),
        ],
        (t) => lerp(0.0085, 0.0022, t),
        10,
        6,
        true,
      );
      syncSwimAttributes(rayGeo, torsoLength, (_x, y) => {
        const normH = clamp((y - rPt[1]) / Math.max(oPt[1] - rPt[1], 0.05), 0, 1);
        return Math.pow(normH, 1.35) * 0.95;
      });
      const rayMesh = new THREE.Mesh(rayGeo, spineMat);
      rayMesh.name = `sailfish-sail-spine-${i}`;
      content.add(rayMesh);
    }

    // Small rear 2nd dorsal & 2nd anal stabilizers
    const d2Geo = createCurvedFinGeometry({
      rootCurve: [
        [halfLen - 0.80 * torsoLength, dorsalY(0.80) * 0.78, 0],
        [halfLen - 0.90 * torsoLength, dorsalY(0.90) * 0.78, 0],
      ],
      outerCurve: [
        [halfLen - 0.84 * torsoLength, dorsalY(0.80) + 0.10, 0],
        [halfLen - 0.94 * torsoLength, dorsalY(0.90) + 0.05, 0],
      ],
      subdivisionsU: 6,
      subdivisionsV: 10,
      baseThickness: 0.012,
      tipThickness: 0.0022,
      flexWeight: 0.55,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(d2Geo, torsoLength, (_x, _y, _z, f) => f * 0.5);
    const d2Mesh = new THREE.Mesh(d2Geo, medianFinMat);
    d2Mesh.name = 'sailfish-second-dorsal';
    content.add(d2Mesh);

    const anGeo = createCurvedFinGeometry({
      rootCurve: [
        [halfLen - 0.58 * torsoLength, -ventralY(0.58) * 0.78, 0],
        [halfLen - 0.72 * torsoLength, -ventralY(0.72) * 0.78, 0],
      ],
      outerCurve: [
        [halfLen - 0.63 * torsoLength, -ventralY(0.58) - 0.17, 0],
        [halfLen - 0.76 * torsoLength, -ventralY(0.72) - 0.07, 0],
      ],
      subdivisionsU: 8,
      subdivisionsV: 12,
      baseThickness: 0.013,
      tipThickness: 0.0024,
      flexWeight: 0.65,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(anGeo, torsoLength, (_x, _y, _z, f) => f * 0.6);
    const anMesh = new THREE.Mesh(anGeo, medianFinMat);
    anMesh.name = 'sailfish-anal-fin';
    content.add(anMesh);

    // Signature long trailing slender ventral pelvic ribbon feelers!
    for (const side of [1, -1] as const) {
      const pelvRibbonGeo = createTaperedTubeGeometry(
        [
          new THREE.Vector3(halfLen - 0.29 * torsoLength, -ventralY(0.29) * 0.88, side * 0.020),
          new THREE.Vector3(halfLen - 0.44 * torsoLength, -ventralY(0.36) - 0.12, side * 0.036),
          new THREE.Vector3(halfLen - 0.64 * torsoLength, -ventralY(0.50) - 0.18, side * 0.026),
        ],
        (t) => lerp(0.012, 0.0026, Math.pow(t, 0.85)),
        16,
        8,
        true,
      );
      syncSwimAttributes(pelvRibbonGeo, torsoLength, (x) =>
        clamp((halfLen - 0.29 * torsoLength - x) / 0.45, 0, 0.85),
      );
      const pelvRibbonMesh = new THREE.Mesh(pelvRibbonGeo, spineMat);
      pelvRibbonMesh.name = side > 0 ? 'sailfish-pelvic-ribbon-L' : 'sailfish-pelvic-ribbon-R';
      content.add(pelvRibbonMesh);
    }
  } else if (isSwordfish) {
    // 1. Tall rigid curved shark-like crescent first dorsal fin (high behind shoulders!)
    const dfX0 = halfLen - 0.25 * torsoLength;
    const dfX1 = halfLen - 0.44 * torsoLength;
    const swordDorsalGeo = createCurvedFinGeometry({
      rootCurve: [
        [dfX0, dorsalY(0.25) * 0.78, 0],
        [lerp(dfX0, dfX1, 0.5), dorsalY(0.34) * 0.80, 0],
        [dfX1, dorsalY(0.44) * 0.80, 0],
      ],
      outerCurve: [
        [dfX0 - 0.07, 0.38, 0],
        [dfX0 - 0.19, 0.55, 0],
        [dfX0 - 0.23, 0.46, 0],
        [dfX1 + 0.04, 0.28, 0],
        [dfX1 - 0.04, dorsalY(0.44) + 0.015, 0],
      ],
      subdivisionsU: 14,
      subdivisionsV: 22,
      baseThickness: 0.028,
      tipThickness: 0.0038,
      flexWeight: 0.45,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(swordDorsalGeo, torsoLength, (_x, _y, _z, f) => f * 0.4);
    const swordDorsalMesh = new THREE.Mesh(swordDorsalGeo, medianFinMat);
    swordDorsalMesh.name = 'swordfish-first-dorsal';
    content.add(swordDorsalMesh);

    // Tiny authentic rear 2nd dorsal & curved anal fin (real swordfish have NO pelvic fins!)
    const d2Geo = createCurvedFinGeometry({
      rootCurve: [
        [halfLen - 0.82 * torsoLength, dorsalY(0.82) * 0.76, 0],
        [halfLen - 0.90 * torsoLength, dorsalY(0.90) * 0.76, 0],
      ],
      outerCurve: [
        [halfLen - 0.86 * torsoLength, dorsalY(0.82) + 0.095, 0],
        [halfLen - 0.93 * torsoLength, dorsalY(0.90) + 0.035, 0],
      ],
      subdivisionsU: 6,
      subdivisionsV: 8,
      baseThickness: 0.012,
      tipThickness: 0.0022,
      flexWeight: 0.45,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(d2Geo, torsoLength, (_x, _y, _z, f) => f * 0.45);
    const d2Mesh = new THREE.Mesh(d2Geo, medianFinMat);
    d2Mesh.name = 'swordfish-second-dorsal';
    content.add(d2Mesh);

    const anGeo = createCurvedFinGeometry({
      rootCurve: [
        [halfLen - 0.58 * torsoLength, -ventralY(0.58) * 0.76, 0],
        [halfLen - 0.72 * torsoLength, -ventralY(0.72) * 0.76, 0],
      ],
      outerCurve: [
        [halfLen - 0.64 * torsoLength, -ventralY(0.58) - 0.22, 0],
        [halfLen - 0.72 * torsoLength, -ventralY(0.65) - 0.16, 0],
        [halfLen - 0.75 * torsoLength, -ventralY(0.72) - 0.04, 0],
      ],
      subdivisionsU: 10,
      subdivisionsV: 14,
      baseThickness: 0.018,
      tipThickness: 0.003,
      flexWeight: 0.6,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(anGeo, torsoLength, (_x, _y, _z, f) => f * 0.55);
    const anMesh = new THREE.Mesh(anGeo, medianFinMat);
    anMesh.name = 'swordfish-anal-fin';
    content.add(anMesh);
  } else {
    // Barracuda: widely separated twin rear dorsal fins + opposite anal fin + abdominal pelvics!
    const buildSmallTriFin = (
      name: string,
      u0: number,
      u1: number,
      height: number,
      isDorsal: boolean,
    ) => {
      const x0 = halfLen - u0 * torsoLength;
      const x1 = halfLen - u1 * torsoLength;
      const y0 = isDorsal ? dorsalY(u0) * 0.80 : -ventralY(u0) * 0.80;
      const y1 = isDorsal ? dorsalY(u1) * 0.80 : -ventralY(u1) * 0.80;
      const sgn = isDorsal ? 1 : -1;
      const geo = createCurvedFinGeometry({
        rootCurve: [
          [x0, y0, 0],
          [x1, y1, 0],
        ],
        outerCurve: [
          [x0 - 0.07, y0 + sgn * height, 0],
          [x1 - 0.05, y1 + sgn * height * 0.62, 0],
        ],
        subdivisionsU: 8,
        subdivisionsV: 12,
        baseThickness: 0.013,
        tipThickness: 0.0024,
        flexWeight: 0.65,
        sideSign: 0,
        bodyLength: torsoLength,
      });
      syncSwimAttributes(geo, torsoLength, (_x, _y, _z, f) => f * 0.6);
      const mesh = new THREE.Mesh(geo, medianFinMat);
      mesh.name = name;
      content.add(mesh);
    };

    buildSmallTriFin('barracuda-first-dorsal', 0.44, 0.55, 0.16, true);
    buildSmallTriFin('barracuda-second-dorsal', 0.71, 0.82, 0.19, true);
    buildSmallTriFin('barracuda-anal-fin', 0.72, 0.83, 0.18, false);

    // Abdominal pelvic fins under mid-body
    for (const side of [1, -1] as const) {
      const px0 = halfLen - 0.45 * torsoLength;
      const px1 = px0 - 0.12;
      const pelvGeo = createCurvedFinGeometry({
        rootCurve: [
          [px0, -ventralY(0.45) * 0.78, side * 0.025],
          [px1, -ventralY(0.52) * 0.78, side * 0.020],
        ],
        outerCurve: [
          [px0 - 0.06, -ventralY(0.45) - 0.10, side * 0.09],
          [px1 - 0.05, -ventralY(0.52) - 0.07, side * 0.07],
        ],
        subdivisionsU: 6,
        subdivisionsV: 8,
        baseThickness: 0.010,
        tipThickness: 0.0022,
        flexWeight: 0.45,
        sideSign: side,
        bodyLength: torsoLength,
      });
      syncSwimAttributes(pelvGeo, torsoLength, (_x, _y, _z, f) => f * 0.4);
      const pelvMesh = new THREE.Mesh(pelvGeo, medianFinMat);
      pelvMesh.name = side > 0 ? 'barracuda-pelvic-L' : 'barracuda-pelvic-R';
      content.add(pelvMesh);
    }
  }

  // -------------------------------------------------------------------------
  // D. Swept Pectoral Scythes & High-Speed Crescent Lunate / Forked Tail
  // -------------------------------------------------------------------------
  const pecU = isBarracuda ? 0.28 : 0.27;
  const pecX = halfLen - pecU * torsoLength;
  const pecY = isSwordfish ? -ventralY(pecU) * 0.58 : -ventralY(pecU) * 0.38;
  const pecZ = sampleSurfaceZAt(bodyGeo, pecX, pecY, halfWidthZ(pecU) * 0.84) - 0.012;
  const pecSpan = isSwordfish ? 0.42 : isSailfish ? 0.36 : 0.24;

  const pecPivots: { group: THREE.Group; side: 1 | -1 }[] = [];
  for (const side of [1, -1] as const) {
    const pivot = new THREE.Group();
    pivot.name = side > 0 ? 'billfish-pectoral-pivot-L' : 'billfish-pectoral-pivot-R';
    pivot.position.set(pecX, pecY, side * pecZ);

    const pecGeo = createWingSurfaceGeometry({
      mode: side > 0 ? 'single-left' : 'single-right',
      halfSpan: pecSpan,
      leadingEdgeX: (s) => 0.06 - (isBarracuda ? 0.22 : 0.32) * Math.pow(s, 1.2),
      trailingEdgeX: (s) => -0.05 - (isBarracuda ? 0.16 : 0.24) * Math.pow(s, 1.4) + 0.02 * Math.sin(s * Math.PI),
      thickness: (s) => 0.015 * Math.pow(1 - s, 1.3) + 0.0025,
      camberY: (s, c) => -0.06 * s + 0.01 * Math.sin(c * Math.PI),
      segmentsSpan: 14,
      segmentsChord: 10,
    });
    const pecMesh = new THREE.Mesh(pecGeo, pecFinMat);
    pivot.add(pecMesh);
    content.add(pivot);
    pecPivots.push({ group: pivot, side });
  }

  // Colossal crescent lunate tail (Sailfish/Swordfish) or razor-forked silver V-tail (Barracuda)
  const tailRootX = -halfLen + 0.06;
  const tailSpanY = isSwordfish ? 0.46 : isSailfish ? 0.42 : 0.30;
  const tailSweepX = isSwordfish ? 0.44 : isSailfish ? 0.42 : 0.38;

  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [tailRootX + 0.02, 0.030, 0],
      [tailRootX - 0.02, 0.012, 0],
      [tailRootX - 0.03, 0.0, 0],
      [tailRootX - 0.02, -0.012, 0],
      [tailRootX + 0.02, -0.030, 0],
    ],
    outerCurve: [
      [tailRootX - tailSweepX * 0.46, tailSpanY * 0.56, 0],
      [tailRootX - tailSweepX * 1.00, tailSpanY, 0],
      [tailRootX - tailSweepX * 0.70, tailSpanY * 0.48, 0],
      [tailRootX - tailSweepX * 0.32, 0.0, 0],
      [tailRootX - tailSweepX * 0.70, -tailSpanY * 0.48, 0],
      [tailRootX - tailSweepX * 1.00, -tailSpanY, 0],
      [tailRootX - tailSweepX * 0.46, -tailSpanY * 0.56, 0],
    ],
    subdivisionsU: 14,
    subdivisionsV: 28,
    baseThickness: 0.022,
    tipThickness: 0.0028,
    flexWeight: 1.0,
    sideSign: 0,
    bodyLength: torsoLength,
  });
  syncSwimAttributes(caudalGeo, torsoLength, (_x, _y, _z, f) => f * 0.95);
  const caudalMesh = new THREE.Mesh(caudalGeo, medianFinMat);
  caudalMesh.name = 'billfish-caudal-tail';
  content.add(caudalMesh);

  // -------------------------------------------------------------------------
  // E. Flush-Seated Expressive Pelagic Eyes (Huge Deep-Dive Eyes for Swordfish!)
  // -------------------------------------------------------------------------
  const eyeU = isBarracuda ? 0.135 : 0.105;
  const eyeX = halfLen - eyeU * torsoLength;
  const eyeY = isSwordfish ? 0.024 : 0.026;
  const eyeRadius = isSwordfish ? 0.044 : isSailfish ? 0.034 : 0.029;
  const eyeZ = sampleSurfaceZAt(bodyGeo, eyeX, eyeY, halfWidthZ(eyeU) * 0.88) - eyeRadius * 0.25;
  const eyePair = createAnatomicalEyePair({
    x: eyeX,
    y: eyeY,
    z: eyeZ,
    radius: eyeRadius,
    irisColor: isSwordfish ? '#bae6fd' : isSailfish ? '#38bdf8' : '#fde047',
    yawOffset: 0.18,
  });
  content.add(eyePair);

  return {
    group: root,
    species,
    hitRadiusScale: isSailfish ? 1.12 : 1.06,
    update(params: Fish3DUpdateParams) {
      for (const u of uniformsList) {
        updateUnderwaterUniforms(u, params);
      }
      eyePair.position.z = evalThunniformZOffset(eyeX, torsoLength, swimAmp, swimFreq, params);

      const pecDz = evalThunniformZOffset(pecX, torsoLength, swimAmp, swimFreq, params);
      const bank = clamp(params.turnBend, -1, 1);
      const glide = Math.sin(params.phase * 0.55) * 0.04;
      for (const { group, side } of pecPivots) {
        group.position.z = side * pecZ + pecDz;
        group.rotation.x = side * (glide - bank * 0.14);
        group.rotation.y = side * (-0.10 + Math.abs(bank) * 0.06);
      }
    },
    dispose() {
      disposeOwnedResources(root);
    },
  };
};

// ============================================================================
// 3. Parrotfish, Humphead Wrasse, Grouper, Snapper & Bigeye (`buildParrotfish3D` — 5 species)
// ============================================================================

export const buildParrotfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const id = species.id;
  const headStyle = species.traits?.headStyle ?? 'default';
  const finStyle = species.traits?.finStyle ?? 'default';

  const isParrotfish = id === 'parrotfish' || headStyle === 'beak';
  const isNapoleon = id === 'humphead-wrasse' || headStyle === 'hump';
  const isGrouper = id === 'coral-grouper' || finStyle === 'rounded';
  const isBigeye = id === 'bigeye-scad';
  const isSnapper = id === 'red-snapper';

  const root = new THREE.Group();
  root.name = `reef-parrotfish-${id}`;

  const content = new THREE.Group();
  content.position.set(0.17, 0, 0);
  root.add(content);

  const torsoLength = isNapoleon ? 1.66 : isBigeye ? 1.58 : 1.64;
  const halfLen = torsoLength * 0.5;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = isNapoleon ? torsoLength * 0.068 : torsoLength * 0.078;
  const swimFreq = isNapoleon ? 4.6 : 5.2;

  const uniformsList: UnderwaterUniforms[] = [];

  // Rich glossy reef scale body material
  const sheen = species.traits?.scaleSheen ?? 0.85;
  const { material: bodyMat, uniforms: bodyUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    roughness: Math.max(0.16, 0.30 - sheen * 0.12),
    metalness: isParrotfish || isSnapper ? 0.24 : 0.16,
    clearcoat: 0.90,
    clearcoatRoughness: 0.12,
    bumpScale: 0.028,
    rimColor: isParrotfish ? '#5eead4' : isBigeye ? '#fda4af' : '#93c5fd',
    rimStrength: 0.50,
    sssColor: species.accentColor,
    sssStrength: 0.20,
    causticsIntensity: 0.48,
  });
  uniformsList.push(bodyUniforms);

  // Median dorsal, anal, and caudal fins (luminous backlit reef membranes)
  const { material: medianFinMat, uniforms: medianFinUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    followBodyWave: true,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    opacity: 0.90,
    roughness: 0.26,
    metalness: 0.10,
    clearcoat: 0.78,
    bumpScale: 0.016,
    rimStrength: 0.48,
    sssStrength: 0.52,
    causticsIntensity: 0.30,
  });
  uniformsList.push(medianFinUniforms);

  // Labriform rowing pectoral wing-flippers (parrotfish & Napoleon wrasse fly gracefully with pectorals!)
  const { material: pecFinMat, uniforms: pecFinUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    followBodyWave: false,
    bodyLength: torsoLength,
    swimAmp: swimAmp * 0.65,
    swimFreq,
    opacity: 0.88,
    roughness: 0.26,
    metalness: 0.10,
    clearcoat: 0.76,
    bumpScale: 0.015,
    rimStrength: 0.46,
    sssStrength: 0.54,
  });
  uniformsList.push(pecFinUniforms);

  // -------------------------------------------------------------------------
  // A. Sculpted Reef Body Loft (50 × 32)
  // -------------------------------------------------------------------------
  const dorsalY = (u: number): number => {
    if (isNapoleon) {
      // Iconic giant bulbous Napoleon-hat forehead hump (nuchal boss) at u = 0.08..0.28!
      const snoutSlope = Math.pow(clamp(u / 0.14, 0, 1), 0.52);
      const napoleonHump = 0.135 * gauss(u, 0.175, 0.095);
      const deepBack = 0.285 * Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
      const h = (0.024 + (deepBack + napoleonHump) * snoutSlope) * (1 - 0.62 * Math.pow(u, 2.3));
      return Math.max(h, 0.056 * smoothstep(0.76, 1.0, u));
    }
    if (isParrotfish) {
      // Smooth steeply-domed parrotfish brow & plump oblong athletic reef body
      const brow = Math.pow(clamp(u / 0.18, 0, 1), 0.48);
      const back = Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
      const h = 0.022 + 0.275 * brow * (0.24 + 0.76 * back) * (1 - 0.62 * Math.pow(u, 2.3));
      return Math.max(h, 0.052 * smoothstep(0.78, 1.0, u));
    }
    if (isGrouper) {
      // Heavy-shouldered stout muscular grouper hull
      const slope = Math.pow(clamp(u / 0.22, 0, 1), 0.58);
      const back = Math.sin(Math.pow(clamp(u, 0, 1), 0.75) * Math.PI);
      const h = 0.020 + 0.282 * slope * (0.22 + 0.78 * back) * (1 - 0.60 * Math.pow(u, 2.35));
      return Math.max(h, 0.056 * smoothstep(0.78, 1.0, u));
    }
    if (isBigeye) {
      // High-arched deep oval bigeye nocturnal silhouette
      const brow = Math.pow(clamp(u / 0.18, 0, 1), 0.50);
      const arch = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
      const h = 0.018 + 0.295 * brow * (0.20 + 0.80 * arch) * (1 - 0.68 * Math.pow(u, 2.15));
      return Math.max(h, 0.044 * smoothstep(0.78, 1.0, u));
    }
    // Red Snapper: classic crisp sloped snout rising to high dorsal crest around u = 0.36
    const slope = Math.pow(clamp(u / 0.26, 0, 1), 0.66);
    const back = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
    const h = 0.015 + 0.278 * slope * (0.18 + 0.82 * back) * (1 - 0.66 * Math.pow(u, 2.2));
    return Math.max(h, 0.046 * smoothstep(0.78, 1.0, u));
  };

  const ventralY = (u: number): number => {
    const bellyPeak = isNapoleon ? 0.285 : isGrouper ? 0.275 : isBigeye ? 0.285 : 0.258;
    const chin = Math.pow(clamp(u / 0.20, 0, 1), 0.56);
    const belly = Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
    const peduncle = isBigeye || isSnapper ? 0.044 : 0.054;
    const h = 0.018 + bellyPeak * chin * (0.20 + 0.80 * belly) * (1 - 0.64 * Math.pow(u, 2.25));
    return Math.max(h, peduncle * smoothstep(0.78, 1.0, u));
  };

  const halfWidthZ = (u: number): number => {
    const thickness = isGrouper ? 0.215 : isNapoleon ? 0.195 : isParrotfish ? 0.185 : isBigeye ? 0.145 : 0.165;
    const girth = thickness * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.70) * Math.PI), 0.74);
    return Math.max(0.030, 0.018 * (1 - u) + girth * (1 - 0.64 * Math.pow(u, 2.15)));
  };

  const bodyGeo = createLoftedBodyGeometry({
    segmentsLength: 50,
    segmentsRadial: 32,
    length: torsoLength,
    dorsalY,
    ventralY,
    halfWidthZ,
    superPower: () => (isGrouper ? 2.30 : isNapoleon || isParrotfish ? 2.15 : 1.88),
    spineCurveY: (u) => {
      if (isBigeye) return -0.022 * Math.exp(-Math.pow(u / 0.16, 2)) + 0.012 * Math.sin(u * Math.PI);
      return 0.010 * Math.sin(u * Math.PI);
    },
    mouthIndent: isParrotfish || isNapoleon
      ? { uMax: 0.07, depth: 0.018, yOffset: -0.018 }
      : {
          uMax: 0.11,
          depth: isGrouper ? 0.038 : 0.028,
          yOffset: isBigeye ? 0.015 : -0.016,
        },
    operculumFlare: {
      u: 0.255,
      width: 0.046,
      amount: isGrouper || isNapoleon ? 0.018 : 0.014,
    },
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'parrotfish-torso';
  content.add(bodyMesh);

  // -------------------------------------------------------------------------
  // B. Bespoke Reef Head Sculpt Details (Parrot Beak / Napoleon Plush Lips)
  // -------------------------------------------------------------------------
  if (isParrotfish) {
    // Iconic sculpted fused pearlescent ivory-mint upper & lower parrot beak plates!
    const { material: beakMat, uniforms: beakUni } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode,
      isFin: false,
      useSpeciesTexture: false,
      color: '#d1fae5',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      roughness: 0.14,
      metalness: 0.08,
      clearcoat: 0.98,
      rimColor: '#a7f3d0',
      rimStrength: 0.45,
      sssColor: '#ecfeff',
      sssStrength: 0.18,
    });
    uniformsList.push(beakUni);

    const upperBeakGeo = createLoftedBodyGeometry({
      length: 0.11,
      segmentsLength: 10,
      segmentsRadial: 14,
      dorsalY: (u) => 0.034 * Math.pow(Math.sin(Math.pow(u, 0.72) * Math.PI), 0.65),
      ventralY: () => 0.008,
      halfWidthZ: (u) => 0.044 * Math.pow(Math.sin(Math.pow(u, 0.68) * Math.PI), 0.65),
      superPower: () => 2.5,
      spineCurveY: (u) => -0.014 * (1 - u),
    });
    upperBeakGeo.translate(halfLen + 0.018, -0.004, 0);
    syncSwimAttributes(upperBeakGeo, torsoLength, 0);
    const upperBeakMesh = new THREE.Mesh(upperBeakGeo, beakMat);
    upperBeakMesh.name = 'parrotfish-upper-beak';
    content.add(upperBeakMesh);

    const lowerBeakGeo = createLoftedBodyGeometry({
      length: 0.095,
      segmentsLength: 10,
      segmentsRadial: 14,
      dorsalY: () => 0.007,
      ventralY: (u) => 0.028 * Math.pow(Math.sin(Math.pow(u, 0.75) * Math.PI), 0.65),
      halfWidthZ: (u) => 0.038 * Math.pow(Math.sin(Math.pow(u, 0.68) * Math.PI), 0.65),
      superPower: () => 2.5,
      spineCurveY: (u) => 0.006 * (1 - u),
    });
    lowerBeakGeo.translate(halfLen + 0.012, -0.034, 0);
    syncSwimAttributes(lowerBeakGeo, torsoLength, 0);
    const lowerBeakMesh = new THREE.Mesh(lowerBeakGeo, beakMat);
    lowerBeakMesh.name = 'parrotfish-lower-beak';
    content.add(lowerBeakMesh);
  } else if (isNapoleon) {
    // Iconic thick plush fleshy turquoise-aquamarine Napoleon Wrasse lips!
    const { material: lipMat, uniforms: lipUni } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode,
      isFin: false,
      useSpeciesTexture: false,
      color: '#2dd4bf',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      roughness: 0.22,
      metalness: 0.08,
      clearcoat: 0.92,
      rimColor: '#99f6e4',
      rimStrength: 0.45,
      sssColor: '#5eead4',
      sssStrength: 0.25,
    });
    uniformsList.push(lipUni);

    for (const [label, yPos, rx, ry] of [
      ['napoleon-upper-lip', -0.008, 0.044, 0.026],
      ['napoleon-lower-lip', -0.046, 0.040, 0.024],
    ] as const) {
      const lipGeo = new THREE.SphereGeometry(1, 14, 10);
      lipGeo.scale(rx, ry, 0.062);
      lipGeo.translate(halfLen + 0.018, yPos, 0);
      syncSwimAttributes(lipGeo, torsoLength, 0);
      const lipMesh = new THREE.Mesh(lipGeo, lipMat);
      lipMesh.name = label;
      content.add(lipMesh);
    }
  }

  // -------------------------------------------------------------------------
  // C. Continuous Spiny-to-Soft Dorsal Fin & Flowing Anal Fin
  // -------------------------------------------------------------------------
  const dU0 = isNapoleon ? 0.30 : isParrotfish ? 0.28 : isGrouper ? 0.28 : 0.30;
  const dU1 = 0.86;
  const dStations = 8;
  const dorsalRoot: [number, number, number][] = [];
  const dorsalOuter: [number, number, number][] = [];

  for (let i = 0; i < dStations; i++) {
    const t = i / (dStations - 1);
    const u = lerp(dU0, dU1, t);
    const px = halfLen - u * torsoLength;
    const ry = dorsalY(u) * 0.82;

    let finH: number;
    if (isSnapper || isGrouper) {
      // Spiny anterior crest dipping subtly into fuller soft posterior lobe
      const spiny = 0.145 * Math.sin(clamp(t / 0.58, 0, 1) * Math.PI);
      const softLobe = (isGrouper ? 0.175 : 0.165) * Math.sin(clamp((t - 0.38) / 0.62, 0, 1) * Math.PI);
      finH = 0.04 + Math.max(spiny, softLobe);
    } else if (isBigeye) {
      // Sweeping tall arched nocturnal dorsal ribbon
      finH = 0.06 + 0.17 * Math.sin(Math.pow(t, 0.8) * Math.PI);
    } else {
      // Smooth continuous lush ribbon dorsal (Parrotfish & Humphead Wrasse)
      finH = 0.055 + (isNapoleon ? 0.145 : 0.135) * Math.pow(Math.sin(t * Math.PI), 0.55) * (0.85 + 0.28 * t);
    }
    dorsalRoot.push([px, ry, 0]);
    dorsalOuter.push([px - 0.06 - 0.05 * t, ry + finH, 0]);
  }

  const dorsalGeo = createCurvedFinGeometry({
    rootCurve: dorsalRoot,
    outerCurve: dorsalOuter,
    subdivisionsU: 12,
    subdivisionsV: 24,
    baseThickness: 0.020,
    tipThickness: 0.0028,
    flexWeight: 0.8,
    sideSign: 0,
    bodyLength: torsoLength,
  });
  syncSwimAttributes(dorsalGeo, torsoLength, (_x, _y, _z, f) => f * 0.78);
  const dorsalMesh = new THREE.Mesh(dorsalGeo, medianFinMat);
  dorsalMesh.name = 'parrotfish-dorsal-fin';
  content.add(dorsalMesh);

  // Flowing reef anal fin
  const aU0 = isBigeye ? 0.50 : 0.56;
  const aU1 = 0.86;
  const analGeo = createCurvedFinGeometry({
    rootCurve: [
      [halfLen - aU0 * torsoLength, -ventralY(aU0) * 0.82, 0],
      [halfLen - lerp(aU0, aU1, 0.5) * torsoLength, -ventralY(lerp(aU0, aU1, 0.5)) * 0.82, 0],
      [halfLen - aU1 * torsoLength, -ventralY(aU1) * 0.82, 0],
    ],
    outerCurve: [
      [halfLen - (aU0 + 0.05) * torsoLength, -ventralY(aU0) - (isBigeye ? 0.16 : 0.14), 0],
      [halfLen - (lerp(aU0, aU1, 0.5) + 0.06) * torsoLength, -ventralY(lerp(aU0, aU1, 0.5)) - (isGrouper || isNapoleon ? 0.17 : 0.145), 0],
      [halfLen - (aU1 + 0.07) * torsoLength, -ventralY(aU1) - 0.08, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 16,
    baseThickness: 0.017,
    tipThickness: 0.0026,
    flexWeight: 0.78,
    sideSign: 0,
    bodyLength: torsoLength,
  });
  syncSwimAttributes(analGeo, torsoLength, (_x, _y, _z, f) => f * 0.75);
  const analMesh = new THREE.Mesh(analGeo, medianFinMat);
  analMesh.name = 'parrotfish-anal-fin';
  content.add(analMesh);

  // -------------------------------------------------------------------------
  // D. Broad Labriform Rowing Pectoral Wings & Ventral Pelvics
  // -------------------------------------------------------------------------
  const pecU = 0.285;
  const pecX = halfLen - pecU * torsoLength;
  const pecY = -ventralY(pecU) * 0.26;
  const pecZ = sampleSurfaceZAt(bodyGeo, pecX, pecY, halfWidthZ(pecU) * 0.86) - 0.014;
  const pecSpan = isNapoleon ? 0.36 : isParrotfish ? 0.34 : isSnapper ? 0.34 : 0.29;

  const pecPivots: { group: THREE.Group; side: 1 | -1 }[] = [];
  for (const side of [1, -1] as const) {
    const pivot = new THREE.Group();
    pivot.name = side > 0 ? 'parrotfish-pectoral-pivot-L' : 'parrotfish-pectoral-pivot-R';
    pivot.position.set(pecX, pecY, side * pecZ);

    const pecGeo = createWingSurfaceGeometry({
      mode: side > 0 ? 'single-left' : 'single-right',
      halfSpan: pecSpan,
      leadingEdgeX: (s) => (isSnapper ? 0.06 - 0.28 * Math.pow(s, 1.15) : 0.08 - 0.16 * Math.pow(s, 1.25)),
      trailingEdgeX: (s) =>
        isSnapper
          ? -0.05 - 0.20 * Math.pow(s, 1.35)
          : -0.10 - 0.14 * Math.pow(s, 1.1) + 0.04 * Math.sin(s * Math.PI),
      thickness: (s) => 0.016 * Math.pow(1 - s, 1.25) + 0.0025,
      camberY: (s, c) => -0.04 * s + 0.012 * Math.sin(c * Math.PI),
      segmentsSpan: 14,
      segmentsChord: 12,
    });
    const pecMesh = new THREE.Mesh(pecGeo, pecFinMat);
    pivot.add(pecMesh);
    content.add(pivot);
    pecPivots.push({ group: pivot, side });
  }

  // Paired ventral pelvic fins (prominent large pelvics on Bigeye Scad)
  const pelvDrop = isBigeye ? 0.20 : 0.14;
  for (const side of [1, -1] as const) {
    const px0 = halfLen - 0.32 * torsoLength;
    const px1 = px0 - 0.15;
    const pelvGeo = createCurvedFinGeometry({
      rootCurve: [
        [px0, -ventralY(0.32) * 0.80, side * 0.028],
        [px1, -ventralY(0.41) * 0.80, side * 0.022],
      ],
      outerCurve: [
        [px0 - 0.07, -ventralY(0.32) - pelvDrop, side * 0.105],
        [px1 - 0.06, -ventralY(0.41) - pelvDrop * 0.72, side * 0.075],
      ],
      subdivisionsU: 6,
      subdivisionsV: 10,
      baseThickness: 0.012,
      tipThickness: 0.0022,
      flexWeight: 0.55,
      sideSign: side,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(pelvGeo, torsoLength, (_x, _y, _z, f) => f * 0.5);
    const pelvMesh = new THREE.Mesh(pelvGeo, medianFinMat);
    pelvMesh.name = side > 0 ? 'parrotfish-pelvic-L' : 'parrotfish-pelvic-R';
    content.add(pelvMesh);
  }

  // -------------------------------------------------------------------------
  // E. Species-Accurate Caudal Tail (Rounded Fan / Crescent-Tipped / Forked V)
  // -------------------------------------------------------------------------
  const tailRootX = -halfLen + 0.07;
  let caudalOuter: [number, number, number][];
  if (isGrouper || isNapoleon) {
    // Broad rounded convex reef broom-fan tail
    const fanH = isNapoleon ? 0.34 : 0.32;
    const fanLen = 0.40;
    caudalOuter = [
      [tailRootX - fanLen * 0.65, fanH * 0.86, 0],
      [tailRootX - fanLen * 0.94, fanH * 0.58, 0],
      [tailRootX - fanLen * 1.02, 0.0, 0],
      [tailRootX - fanLen * 0.94, -fanH * 0.58, 0],
      [tailRootX - fanLen * 0.65, -fanH * 0.86, 0],
    ];
  } else if (isParrotfish) {
    // Iconic double-emarginate parrotfish tail with graceful extended crescent tips!
    const tipH = 0.36;
    const tipLen = 0.44;
    caudalOuter = [
      [tailRootX - tipLen * 0.55, tipH * 0.68, 0],
      [tailRootX - tipLen * 1.00, tipH, 0],
      [tailRootX - tipLen * 0.74, tipH * 0.46, 0],
      [tailRootX - tipLen * 0.70, 0.0, 0],
      [tailRootX - tipLen * 0.74, -tipH * 0.46, 0],
      [tailRootX - tipLen * 1.00, -tipH, 0],
      [tailRootX - tipLen * 0.55, -tipH * 0.68, 0],
    ];
  } else {
    // Crisp forked V-tail (Red Snapper & Bigeye Scad)
    const tipH = isBigeye ? 0.34 : 0.36;
    const tipLen = 0.42;
    caudalOuter = [
      [tailRootX - tipLen * 0.50, tipH * 0.60, 0],
      [tailRootX - tipLen * 1.00, tipH, 0],
      [tailRootX - tipLen * 0.66, tipH * 0.42, 0],
      [tailRootX - tipLen * 0.42, 0.0, 0],
      [tailRootX - tipLen * 0.66, -tipH * 0.42, 0],
      [tailRootX - tipLen * 1.00, -tipH, 0],
      [tailRootX - tipLen * 0.50, -tipH * 0.60, 0],
    ];
  }

  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [tailRootX + 0.02, 0.056, 0],
      [tailRootX - 0.01, 0.026, 0],
      [tailRootX - 0.02, 0.0, 0],
      [tailRootX - 0.01, -0.026, 0],
      [tailRootX + 0.02, -0.056, 0],
    ],
    outerCurve: caudalOuter,
    subdivisionsU: 14,
    subdivisionsV: 24,
    baseThickness: 0.024,
    tipThickness: 0.0028,
    flexWeight: 1.0,
    sideSign: 0,
    bodyLength: torsoLength,
  });
  syncSwimAttributes(caudalGeo, torsoLength, (_x, _y, _z, f) => f * 0.95);
  const caudalMesh = new THREE.Mesh(caudalGeo, medianFinMat);
  caudalMesh.name = 'parrotfish-caudal-tail';
  content.add(caudalMesh);

  // -------------------------------------------------------------------------
  // F. Flush-Seated Reef Eyes (Oversized Luminous Amber Eyes for Bigeye Scad!)
  // -------------------------------------------------------------------------
  const eyeU = isBigeye ? 0.135 : isNapoleon ? 0.15 : 0.14;
  const eyeX = halfLen - eyeU * torsoLength;
  const eyeY = isNapoleon ? 0.045 : isBigeye ? 0.042 : 0.052;
  const eyeRadius = isBigeye ? 0.062 : isSnapper ? 0.038 : isParrotfish ? 0.036 : 0.034;
  const eyeZ = sampleSurfaceZAt(bodyGeo, eyeX, eyeY, halfWidthZ(eyeU) * 0.88) - eyeRadius * 0.26;
  const eyePair = createAnatomicalEyePair({
    x: eyeX,
    y: eyeY,
    z: eyeZ,
    radius: eyeRadius,
    irisColor: isBigeye
      ? '#fef08a'
      : isParrotfish
        ? '#f472b6'
        : isNapoleon
          ? '#fde047'
          : isGrouper
            ? '#fbbf24'
            : species.traits?.eyeColor ?? '#fca5a5',
    yawOffset: 0.20,
  });
  content.add(eyePair);

  // Labriform wing-flapping cadence for Parrotfish & Napoleon Wrasse vs agile sculling for Snapper/Grouper/Bigeye
  const isLabriformFlapper = isParrotfish || isNapoleon;

  return {
    group: root,
    species,
    hitRadiusScale: isNapoleon ? 1.08 : 1.02,
    update(params: Fish3DUpdateParams) {
      for (const u of uniformsList) {
        updateUnderwaterUniforms(u, params);
      }
      eyePair.position.z = evalCarangiformZOffset(eyeX, torsoLength, swimAmp, swimFreq, params);

      const pecDz = evalCarangiformZOffset(pecX, torsoLength, swimAmp, swimFreq, params);
      const bank = clamp(params.turnBend, -1, 1);
      const rowPhase = params.phase * (isLabriformFlapper ? 1.15 : 1.55);
      const flap = Math.sin(rowPhase);
      const feather = Math.cos(rowPhase);

      for (const { group, side } of pecPivots) {
        group.position.z = side * pecZ + pecDz;
        if (isLabriformFlapper) {
          // Graceful underwater wing-rowing stroke characteristic of parrotfish & Napoleon wrasse!
          group.rotation.x = side * (flap * 0.24 - bank * 0.14);
          group.rotation.y = side * (-0.12 + feather * 0.16);
          group.rotation.z = feather * 0.10;
        } else {
          // Crisp sculling reef pectoral flutter
          group.rotation.x = side * (flap * 0.12 - bank * 0.14);
          group.rotation.y = side * (-0.14 + feather * 0.20);
        }
      }
    },
    dispose() {
      disposeOwnedResources(root);
    },
  };
};
