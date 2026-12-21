/**
 * 3D Pelagic Giants Builders for Blue Hole Focus.
 *
 * Flagship Hero Archetypes & Full Variant Coverage:
 * 1. `buildMantaRay3D`  — Giant Manta Ray (`manta-ray`) + Spotted Eagle Ray (`spotted-eagle-ray`)
 * 2. `buildShark3D`     — Great White Shark (`great-white-shark`) + Hammerhead, Whale Shark,
 *                         Thresher Shark, Sawfish, Blacktip Reef Shark, Tiger Shark, Leopard Shark
 * 3. `buildWhale3D`     — Blue Whale (`blue-whale`) + Humpback Whale, Orca, Beluga Whale,
 *                         Arctic Narwhal, Bottlenose Dolphin
 *
 * Coordinate & UV Conventions (aligned 1:1 with geometryUtils.ts, underwaterMaterial.ts, textureGenerator.ts):
 * - Local space: +X snout, -X tail, +Y dorsal, -Y ventral, ±Z lateral.
 * - Canonical bounding extent ≈ 2.0–2.3 units centered around (0, 0, 0).
 * - Textures use `flipY = false`: v=0 dorsal -> v=1 ventral (Manta: dorsal v∈[0,0.5], ventral v∈[0.5,1]).
 * - Strictly null-safe when `textures.albedoMap === null` (Vitest/Node mode).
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
  sanitizeBufferGeometry,
} from '../geometryUtils';
import type {
  Fish3DBuilderFn,
  Fish3DInstance,
  Fish3DUpdateParams,
  SpeciesThreeTextures,
  UnderwaterUniforms,
} from '../types';
import {
  createUnderwaterFishMaterial,
  updateUnderwaterUniforms,
} from '../underwaterMaterial';

// ============================================================================
// Shared Math, UV, Attribute & Disposal Utilities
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
 * Synchronizes `aSpineT` and `aFinFlex` vertex attributes on any geometry so that
 * GPU swimming deformation matches the main body's exact longitudinal coordinate `x`.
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
 * Remaps all UVs of an auxiliary solid mesh to a compact patch on the species body map
 * so sculpted anatomical appendages inherit exact skin color, mottling, and dermal bump.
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
 * Maps a `createCurvedFinGeometry` closed fin's two faces onto separate dorsal/ventral UV patches
 * (first half of vertices = +N face, second half = -N face) for dual-toned structures like manta
 * cephalic lobes and pelvic fins.
 */
function remapDualFaceFinUVs(
  geometry: THREE.BufferGeometry,
  faceA: { uMin: number; uMax: number; vMin: number; vMax: number },
  faceB: { uMin: number; uMax: number; vMin: number; vMax: number },
): THREE.BufferGeometry {
  const uvAttr = geometry.getAttribute('uv');
  if (!uvAttr) return geometry;
  const half = Math.floor(uvAttr.count / 2);
  for (let i = 0; i < uvAttr.count; i++) {
    const u = clamp(uvAttr.getX(i), 0, 1);
    const v = clamp(uvAttr.getY(i), 0, 1);
    const cfg = i < half ? faceA : faceB;
    uvAttr.setXY(i, lerp(cfg.uMin, cfg.uMax, u), lerp(cfg.vMin, cfg.vMax, v));
  }
  uvAttr.needsUpdate = true;
  return geometry;
}

/**
 * Remaps a bilateral wing surface (used for horizontal whale flukes) to standard fin UVs:
 * `u ∈ [0, 1]` from tail-stock center (`z = 0`) to fluke tips (`|z| = halfSpan`),
 * `v ∈ [0, 1]` from leading edge to trailing edge.
 */
function remapBilateralWingToFinUVs(
  geometry: THREE.BufferGeometry,
  halfSpan: number,
  frontX: number,
  backX: number,
): THREE.BufferGeometry {
  const posAttr = geometry.getAttribute('position');
  const uvAttr = geometry.getAttribute('uv');
  if (!posAttr || !uvAttr) return geometry;
  const spanX = Math.max(frontX - backX, 1e-4);
  const safeHalfSpan = Math.max(halfSpan, 1e-4);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const u = clamp(Math.abs(z) / safeHalfSpan, 0, 1);
    const v = clamp((frontX - x) / spanX, 0, 1);
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;
  return geometry;
}

/**
 * Computes the exact GPU `rajiform` vertex displacement at `(x, z)` so anatomical eyes stay
 * 100% locked onto the manta/eagle ray head margin during wingbeats & turning banks.
 */
function evalRajiformPointOffset(
  x: number,
  z: number,
  bodyLength: number,
  swimAmp: number,
  swimFreq: number,
  params: Fish3DUpdateParams,
): { dy: number; zScale: number } {
  const uwLen = Math.max(bodyLength, 0.05);
  const amp = swimAmp * (1 + clamp(params.scaredLevel, 0, 1) * 0.58);
  const turnBend = clamp(params.turnBend, -1.25, 1.25);
  const spanT = clamp(Math.abs(z) / Math.max(uwLen * 0.62, 0.05), 0, 1.45);
  const chordT = clamp((uwLen * 0.5 - x) / uwLen, 0, 1.65);
  const wingEnv = safePow(spanT, 1.38);
  const flapArg = params.phase - chordT * swimFreq - spanT * 1.35;
  const flapY = Math.sin(flapArg) * amp * wingEnv;
  const dy = flapY + turnBend * z * 0.15;
  const zScale = 1 - 0.055 * Math.abs(Math.sin(flapArg)) * clamp(wingEnv, 0, 1.2);
  return { dy, zScale };
}

/**
 * Computes the exact GPU `thunniform` lateral displacement at longitudinal coordinate `x`.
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
 * Computes the exact GPU `cetacean` vertical & turn displacement at longitudinal coordinate `x`.
 */
function evalCetaceanOffset(
  x: number,
  bodyLength: number,
  swimAmp: number,
  swimFreq: number,
  params: Fish3DUpdateParams,
): { dy: number; dz: number } {
  const uwLen = Math.max(bodyLength, 0.05);
  const uwT = clamp((uwLen * 0.5 - x) / uwLen, 0, 1.65);
  const amp = swimAmp * (1 + clamp(params.scaredLevel, 0, 1) * 0.58);
  const turnBend = clamp(params.turnBend, -1.25, 1.25);
  const tRear = clamp((uwT - 0.2) / 0.8, 0, 1.45);
  const env = safePow(tRear, 1.9);
  const arg = uwT * swimFreq - params.phase;
  const dy = Math.sin(arg) * amp * env;
  const dz = turnBend * uwLen * 0.14 * safePow(clamp(uwT, 0, 1.4), 1.5);
  return { dy, dz };
}

/**
 * Finds the exact lateral outer surface Z coordinate (`>= 0`) of a lofted body geometry
 * near `(targetX, targetY)` so anatomical 3D eyes seat flush in their skull orbital sockets
 * (never buried inside the head and never floating outside it).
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
 * Safely disposes every unique BufferGeometry and Material owned by a 3D fish instance.
 * Explicitly NEVER touches shared cached `SpeciesThreeTextures`.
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

/**
 * Builds an authentic spiraled ivory unicorn tusk (Narwhal left-handed helical fluted tusk)
 * pointing straight along +X from `startX` to `startX + length`.
 */
function createSpiraledTuskGeometry(
  startX: number,
  yCenter: number,
  zCenter: number,
  length: number,
  baseRadius: number,
  tipRadius: number,
  turns = 4.5,
  segL = 44,
  segR = 20,
): THREE.BufferGeometry {
  const ringStride = segR + 1;
  // Include start cap pole & sharp tip pole
  const totalRings = segL + 3;
  const vertexCount = totalRings * ringStride;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const spineTs = new Float32Array(vertexCount);
  const finFlexes = new Float32Array(vertexCount);

  for (let i = 0; i < totalRings; i++) {
    const isStartPole = i === 0;
    const isTipPole = i === totalRings - 1;
    const t = isStartPole ? 0 : isTipPole ? 1 : (i - 1) / segL;

    const x = isTipPole
      ? startX + length + tipRadius * 1.6
      : startX + t * length;
    const baseR = isStartPole || isTipPole ? 0 : lerp(baseRadius, tipRadius, Math.pow(t, 0.88));
    // Gentle organic downward droop of 1% along tusk length
    const yOff = yCenter - 0.008 * t * t;
    const spiralPhase = t * turns * Math.PI * 2;
    const grooveAmp = baseR * 0.16 * (1 - 0.55 * t);

    for (let j = 0; j <= segR; j++) {
      const idx = i * ringStride + j;
      const theta = (j / segR) * Math.PI * 2;
      // 3-flute left-handed helical spiral ridge characteristic of narwhal ivory
      const flute = Math.sin(theta * 3 - spiralPhase) * grooveAmp;
      const r = Math.max(0, baseR + flute);

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = yOff + Math.cos(theta) * r;
      positions[idx * 3 + 2] = zCenter + Math.sin(theta) * r;

      uvs[idx * 2] = t;
      uvs[idx * 2 + 1] = j / segR;
      spineTs[idx] = 0; // Rigid head appendage
      finFlexes[idx] = 0;
    }
  }

  const indices: number[] = [];
  // Outward CCW winding: +i is +X, +j at top (theta=0, +Y) moves toward +Z => (+X) × (+Z) = -Y,
  // so use (a, d, b) so (d - a) × (b - a) = (+Z) × (+X) = +Y outward!
  for (let i = 0; i < totalRings - 1; i++) {
    const isStart = i === 0;
    const isEnd = i === totalRings - 2;
    for (let j = 0; j < segR; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);

      if (isStart) {
        indices.push(a, c, b);
      } else if (isEnd) {
        indices.push(a, d, b);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aSpineT', new THREE.BufferAttribute(spineTs, 1));
  geometry.setAttribute('aFinFlex', new THREE.BufferAttribute(finFlexes, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return sanitizeBufferGeometry(geometry);
}

// ============================================================================
// 1. Giant Manta Ray & Spotted Eagle Ray (`buildMantaRay3D`)
// ============================================================================

export const buildMantaRay3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const isEagleRay =
    species.id === 'spotted-eagle-ray' || species.traits?.headStyle === 'eagle-ray';

  const root = new THREE.Group();
  root.name = `pelagic-manta-${species.id}`;

  // Content offset centers the visual wing disc & whip tail gracefully around (0, 0, 0)
  const content = new THREE.Group();
  content.position.set(isEagleRay ? 0.18 : 0.16, 0, 0);
  root.add(content);

  // Tuned `rajiform` shader parameters: wide majestic wing waves + gentle trailing whip tail
  const shaderBodyLength = 1.42;
  const swimAmp = isEagleRay ? 0.21 : 0.23;
  const swimFreq = isEagleRay ? 3.5 : 3.15;

  const uniformsList: UnderwaterUniforms[] = [];

  // Primary bilateral hydrofoil wing & body material (dorsal v∈[0,0.5], ventral v∈[0.5,1])
  const { material: bodyMat, uniforms: bodyUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'rajiform',
    isFin: false,
    bodyLength: shaderBodyLength,
    swimAmp,
    swimFreq,
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.86,
    clearcoatRoughness: 0.14,
    bumpScale: 0.026,
    rimColor: isEagleRay ? '#93c5fd' : '#7dd3fc',
    rimStrength: 0.56,
    sssColor: isEagleRay ? '#38bdf8' : '#93c5fd',
    sssStrength: 0.24,
    causticsIntensity: 0.52,
  });
  uniformsList.push(bodyUniforms);

  // Dark recessed filter-feeding oral cavity material (still rajiform-synced with head)
  const { material: mouthMat, uniforms: mouthUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'rajiform',
    isFin: false,
    useSpeciesTexture: false,
    color: '#070d19',
    bodyLength: shaderBodyLength,
    swimAmp,
    swimFreq,
    roughness: 0.82,
    metalness: 0.02,
    clearcoat: 0.15,
    rimStrength: 0.12,
    sssStrength: 0.0,
    causticsIntensity: 0.0,
  });
  uniformsList.push(mouthUniforms);

  // -------------------------------------------------------------------------
  // A. Swept 3D Cambered Diamond Hydrofoil Wingspan (`mode: 'bilateral'`)
  // -------------------------------------------------------------------------
  // Wingspan: 2 * 1.12 = 2.24 units (Manta) / 2 * 1.06 = 2.12 units (Eagle Ray)
  // Carefully calibrated so dorsal V-chevrons (u∈[0.14,0.46], s∈[0.09,0.56]) and
  // ventral 5-pair gill slits (u∈[0.255,0.468], s∈[0.15,0.54]) land 100% cleanly on-wing!
  const halfSpan = isEagleRay ? 1.06 : 1.12;
  const frontBoundX = isEagleRay ? 0.68 : 0.62;
  const backBoundX = isEagleRay ? -0.68 : -0.68;

  const leadingEdgeX = (s: number): number => {
    if (isEagleRay) {
      // Sleek angular delta sweep from arched head shoulders out to pointed falcon wingtips
      return 0.58 - 0.12 * s - 0.78 * Math.pow(s, 1.55) + 0.05 * Math.sin(s * Math.PI);
    }
    // Iconic Oceanic Giant Manta: broad muscular rounded shoulder arc sweeping into sickle wingtips
    const shoulderForward = 0.055 * Math.sin(s * Math.PI * 0.92);
    const browLip = 0.02 * Math.exp(-Math.pow(s / 0.18, 2));
    return 0.56 + browLip - 0.08 * s - 0.84 * Math.pow(s, 1.85) + shoulderForward;
  };

  const trailingEdgeX = (s: number): number => {
    if (isEagleRay) {
      // Sharp diamond posterior body tapering smoothly to swept concave trailing wings
      const centerBody = -0.64 + 0.34 * Math.pow(s, 0.72);
      const tipSweep = -0.14 * Math.pow(s, 2.2);
      const scallop = 0.06 * Math.sin(Math.pow(s, 0.85) * Math.PI);
      return Math.min(leadingEdgeX(s) - 0.065, centerBody + tipSweep + scallop);
    }
    // Graceful concave crescent trailing margin behind broad muscular central disc
    const baseCurve = -0.64 + 0.36 * Math.pow(s, 0.78) - 0.15 * Math.pow(s, 2.4);
    const crescentArch = 0.075 * Math.sin(Math.pow(s, 0.82) * Math.PI);
    return Math.min(leadingEdgeX(s) - 0.075, baseCurve + crescentArch);
  };

  const wingThickness = (s: number): number => {
    // Muscular 3D central dorsal spine & gill-chamber torso tapering smoothly to razor-thin hydrofoil tips
    const centralSpine = (isEagleRay ? 0.125 : 0.138) * Math.exp(-Math.pow(s / 0.29, 2));
    const innerShoulder = 0.042 * Math.exp(-Math.pow((s - 0.26) / 0.24, 2));
    const foilSpan = 0.028 * Math.pow(1 - s, 1.35);
    return 0.0085 + centralSpine + innerShoulder + foilSpan;
  };

  const wingCamberY = (s: number, c: number): number => {
    // Graceful gull-wing dihedral arch + subtle dorsal spine crown + hydrofoil lift camber
    const spineDome = 0.022 * Math.exp(-Math.pow(s / 0.22, 2)) * Math.sin(c * Math.PI);
    const dihedralDip = -0.024 * Math.sin(s * Math.PI * 0.78);
    const tipLift = 0.055 * Math.pow(s, 2.35);
    const airfoilArch = 0.02 * Math.sin(c * Math.PI) * (1 - 0.45 * s);
    return spineDome + dihedralDip + tipLift + airfoilArch;
  };

  const wingGeo = createWingSurfaceGeometry({
    mode: 'bilateral',
    halfSpan,
    leadingEdgeX,
    trailingEdgeX,
    thickness: wingThickness,
    camberY: wingCamberY,
    segmentsSpan: 38,
    segmentsChord: 28,
    uvBoundsX: { frontX: frontBoundX, backX: backBoundX },
  });
  const wingMesh = new THREE.Mesh(wingGeo, bodyMat);
  wingMesh.name = 'manta-hydrofoil-wings';
  content.add(wingMesh);

  // -------------------------------------------------------------------------
  // B. Head Anatomy: Twin Curved Cephalic Feeding Lobes (Manta) OR Duck-Bill Snout (Eagle Ray)
  // -------------------------------------------------------------------------
  if (isEagleRay) {
    // Protruding sleek flattened duck-bill snout (rostral lobe) for Spotted Eagle Ray
    const snoutLength = 0.36;
    const snoutGeo = createLoftedBodyGeometry({
      length: snoutLength,
      segmentsLength: 20,
      segmentsRadial: 20,
      dorsalY: (u) => {
        const front = Math.pow(clamp(u / 0.32, 0, 1), 0.55);
        return 0.015 + 0.068 * front * (0.65 + 0.35 * u);
      },
      ventralY: (u) => {
        const front = Math.pow(clamp(u / 0.35, 0, 1), 0.6);
        return 0.012 + 0.044 * front * (0.7 + 0.3 * u);
      },
      halfWidthZ: (u) => {
        const tip = Math.pow(clamp(u / 0.28, 0, 1), 0.5);
        return 0.028 + 0.145 * tip * (0.55 + 0.45 * u);
      },
      superPower: (u) => lerp(2.6, 2.2, u),
      spineCurveY: (u) => -0.012 * (1 - u) + 0.008 * Math.sin(u * Math.PI),
    });
    snoutGeo.translate(0.64, 0.008, 0);
    // Align UVs cleanly with anterior head dorsal/ventral zones of eagle ray map
    const snoutUv = snoutGeo.getAttribute('uv');
    const snoutPos = snoutGeo.getAttribute('position');
    if (snoutUv && snoutPos) {
      for (let i = 0; i < snoutUv.count; i++) {
        const py = snoutPos.getY(i);
        const u = clamp(snoutUv.getX(i), 0, 1);
        const uMapped = lerp(0.01, 0.15, u);
        const vMapped = py >= 0.0 ? lerp(0.04, 0.24, Math.abs(snoutPos.getZ(i)) / 0.18) : lerp(0.95, 0.78, Math.abs(snoutPos.getZ(i)) / 0.18);
        snoutUv.setXY(i, uMapped, vMapped);
      }
      snoutUv.needsUpdate = true;
    }
    syncSwimAttributes(snoutGeo, shaderBodyLength, 0);
    const snoutMesh = new THREE.Mesh(snoutGeo, bodyMat);
    snoutMesh.name = 'eagle-ray-snout';
    content.add(snoutMesh);
  } else {
    // 1. Recessed wide terminal filter-feeding mouth cavity tucked cleanly between the cephalic horns
    const mouthCavityGeo = createLoftedBodyGeometry({
      length: 0.11,
      segmentsLength: 10,
      segmentsRadial: 18,
      dorsalY: (u) => 0.028 * Math.sin(Math.pow(u, 0.7) * Math.PI),
      ventralY: (u) => 0.036 * Math.sin(Math.pow(u, 0.7) * Math.PI),
      halfWidthZ: (u) => 0.155 * Math.pow(Math.sin(u * Math.PI), 0.45),
      superPower: () => 3.2,
    });
    mouthCavityGeo.translate(0.515, -0.015, 0);
    syncSwimAttributes(mouthCavityGeo, shaderBodyLength, 0);
    const mouthCavityMesh = new THREE.Mesh(mouthCavityGeo, mouthMat);
    mouthCavityMesh.name = 'manta-mouth-cavity';
    content.add(mouthCavityMesh);

    // 2. Twin sculpted curled cephalic feeding lobes ("devil horns") flanking the wide mouth
    for (const side of [1, -1] as const) {
      const lobeGeo = createCurvedFinGeometry({
        rootCurve: [
          [0.50, 0.022, side * 0.195],
          [0.59, 0.014, side * 0.192],
          [0.70, 0.002, side * 0.172],
          [0.81, -0.014, side * 0.138],
          [0.86, -0.024, side * 0.102],
        ],
        outerCurve: [
          [0.51, -0.046, side * 0.162],
          [0.61, -0.058, side * 0.145],
          [0.72, -0.060, side * 0.122],
          [0.82, -0.048, side * 0.098],
          [0.865, -0.030, side * 0.090],
        ],
        subdivisionsU: 10,
        subdivisionsV: 18,
        baseThickness: 0.022,
        tipThickness: 0.0055,
        flexWeight: 0,
        sideSign: side,
        camber: side * 0.022,
        bodyLength: shaderBodyLength,
      });
      // Outer side picks up dark midnight-navy dorsal skin; inner scoop picks up pale ivory lining
      remapDualFaceFinUVs(
        lobeGeo,
        side > 0
          ? { uMin: 0.03, uMax: 0.14, vMin: 0.06, vMax: 0.22 }
          : { uMin: 0.03, uMax: 0.14, vMin: 0.80, vMax: 0.94 },
        side > 0
          ? { uMin: 0.03, uMax: 0.14, vMin: 0.80, vMax: 0.94 }
          : { uMin: 0.03, uMax: 0.14, vMin: 0.06, vMax: 0.22 },
      );
      syncSwimAttributes(lobeGeo, shaderBodyLength, 0);
      const lobeMesh = new THREE.Mesh(lobeGeo, bodyMat);
      lobeMesh.name = side > 0 ? 'manta-cephalic-lobe-left' : 'manta-cephalic-lobe-right';
      content.add(lobeMesh);
    }
  }

  // -------------------------------------------------------------------------
  // C. Paired Small Triangular Rear Pelvic Fins & Tail-Base Dorsal Finlet
  // -------------------------------------------------------------------------
  for (const side of [1, -1] as const) {
    const pelvicGeo = createCurvedFinGeometry({
      rootCurve: [
        [-0.46, -0.015, side * 0.055],
        [-0.56, -0.014, side * 0.048],
        [-0.66, -0.010, side * 0.032],
      ],
      outerCurve: [
        [-0.50, -0.022, side * 0.205],
        [-0.63, -0.020, side * 0.195],
        [-0.75, -0.014, side * 0.085],
      ],
      subdivisionsU: 8,
      subdivisionsV: 12,
      baseThickness: 0.016,
      tipThickness: 0.004,
      flexWeight: 0,
      sideSign: side,
      bodyLength: shaderBodyLength,
    });
    remapDualFaceFinUVs(
      pelvicGeo,
      { uMin: 0.78, uMax: 0.94, vMin: 0.08, vMax: 0.24 },
      { uMin: 0.78, uMax: 0.94, vMin: 0.72, vMax: 0.88 },
    );
    syncSwimAttributes(pelvicGeo, shaderBodyLength, 0);
    const pelvicMesh = new THREE.Mesh(pelvicGeo, bodyMat);
    pelvicMesh.name = side > 0 ? 'manta-pelvic-left' : 'manta-pelvic-right';
    content.add(pelvicMesh);
  }

  // Iconic small triangular dorsal finlet perched right over the tail root
  const dorsalFinletGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.48, 0.022, 0],
      [-0.57, 0.018, 0],
      [-0.65, 0.010, 0],
    ],
    outerCurve: [
      [-0.54, 0.088, 0],
      [-0.62, 0.106, 0],
      [-0.68, 0.042, 0],
    ],
    subdivisionsU: 6,
    subdivisionsV: 12,
    baseThickness: 0.014,
    tipThickness: 0.003,
    flexWeight: 0,
    sideSign: 0,
    bodyLength: shaderBodyLength,
  });
  remapUVsToPatch(dorsalFinletGeo, 0.74, 0.90, 0.02, 0.14);
  syncSwimAttributes(dorsalFinletGeo, shaderBodyLength, 0);
  const dorsalFinletMesh = new THREE.Mesh(dorsalFinletGeo, bodyMat);
  dorsalFinletMesh.name = 'manta-dorsal-finlet';
  content.add(dorsalFinletMesh);

  // -------------------------------------------------------------------------
  // D. Long Smoothly Tapered Flexible 3D Whip Tail
  // -------------------------------------------------------------------------
  const tailEndX = isEagleRay ? -1.66 : -1.52;
  const tailPts = [
    new THREE.Vector3(-0.50, 0.004, 0),
    new THREE.Vector3(-0.72, -0.002, 0),
    new THREE.Vector3(-1.00, -0.012, 0),
    new THREE.Vector3(-1.28, -0.008, 0),
    new THREE.Vector3(tailEndX, 0.004, 0),
  ];
  const tailGeo = createTaperedTubeGeometry(
    tailPts,
    (t) => 0.036 * Math.pow(1 - t, 1.75) + 0.0032,
    36,
    14,
    true,
  );
  // Map whip tail smoothly to deep midnight dorsal slate-indigo
  remapUVsToPatch(tailGeo, 0.84, 0.98, 0.02, 0.14);
  // CRITICAL: Zero aFinFlex so only rajiform shader's dedicated `tailMask` animates whip waves!
  syncSwimAttributes(tailGeo, shaderBodyLength, 0);
  const tailMesh = new THREE.Mesh(tailGeo, bodyMat);
  tailMesh.name = 'manta-whip-tail';
  content.add(tailMesh);

  // Eagle ray stinging tail-base barb accent
  if (isEagleRay) {
    const barbGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(-0.66, 0.018, 0),
        new THREE.Vector3(-0.76, 0.044, 0),
        new THREE.Vector3(-0.84, 0.056, 0),
      ],
      (t) => 0.0085 * (1 - t) + 0.001,
      10,
      8,
      true,
    );
    remapUVsToPatch(barbGeo, 0.25, 0.35, 0.86, 0.94);
    syncSwimAttributes(barbGeo, shaderBodyLength, 0);
    const barbMesh = new THREE.Mesh(barbGeo, bodyMat);
    barbMesh.name = 'eagle-ray-tail-spine';
    content.add(barbMesh);
  }

  // -------------------------------------------------------------------------
  // E. Anatomical Lateral Eyes (on outer cephalic lobe bases, shader-locked in update)
  // -------------------------------------------------------------------------
  const eyeX = isEagleRay ? 0.56 : 0.58;
  const eyeY = isEagleRay ? 0.038 : 0.016;
  const eyeZ = isEagleRay ? 0.155 : 0.205;
  const eyePair = createAnatomicalEyePair({
    x: eyeX,
    y: eyeY,
    z: eyeZ,
    radius: isEagleRay ? 0.028 : 0.026,
    irisColor: species.traits?.eyeColor ?? '#e0f2fe',
    yawOffset: 0.22,
  });
  content.add(eyePair);

  const posEye = eyePair.getObjectByName('eye-right-posZ');
  const negEye = eyePair.getObjectByName('eye-left-negZ');

  return {
    group: root,
    species,
    hitRadiusScale: 1.28,
    update(params: Fish3DUpdateParams) {
      for (const u of uniformsList) {
        updateUnderwaterUniforms(u, params);
      }
      // Lock anatomical eyes 1:1 onto the rajiform-deforming cephalic lobe bases
      if (posEye) {
        const off = evalRajiformPointOffset(eyeX, eyeZ, shaderBodyLength, swimAmp, swimFreq, params);
        posEye.position.y = eyeY + off.dy;
        posEye.position.z = eyeZ * off.zScale;
      }
      if (negEye) {
        const off = evalRajiformPointOffset(eyeX, -eyeZ, shaderBodyLength, swimAmp, swimFreq, params);
        negEye.position.y = eyeY + off.dy;
        negEye.position.z = -eyeZ * off.zScale;
      }
    },
    dispose() {
      disposeOwnedResources(root);
    },
  };
};

// ============================================================================
// 2. Great White Shark & All Shark Variants (`buildShark3D`)
// ============================================================================

export const buildShark3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const id = species.id;
  const headStyle = species.traits?.headStyle ?? 'default';
  const finStyle = species.traits?.finStyle ?? 'default';

  const isGreatWhite = id === 'great-white-shark' || headStyle === 'great-white';
  const isHammerhead = id === 'hammerhead' || headStyle === 'hammer';
  const isWhaleShark = id === 'whale-shark' || headStyle === 'whale-shark';
  const isThresher = id === 'thresher-shark' || headStyle === 'thresher';
  const isSawfish = id === 'sawfish' || headStyle === 'saw';
  const isLeopard = id === 'leopard-shark';
  const isTiger = id === 'tiger-shark';
  const isBlacktip = id === 'blacktip-shark' || finStyle === 'blacktip';
  const isWhipTail = isThresher || isLeopard || finStyle === 'whip-tail';

  const root = new THREE.Group();
  root.name = `pelagic-shark-${id}`;

  // Offset content group so full nose-to-tail (including saw / whip tail) centers nicely near (0, 0, 0)
  const contentOffsetX = isSawfish ? -0.10 : isThresher ? 0.34 : isLeopard ? 0.24 : 0.18;
  const content = new THREE.Group();
  content.position.set(contentOffsetX, 0, 0);
  root.add(content);

  const torsoLength = isSawfish ? 1.40 : isThresher ? 1.46 : isWhaleShark ? 1.76 : 1.72;
  const halfLen = torsoLength * 0.5;
  const swimAmp = isWhaleShark ? torsoLength * 0.056 : isThresher ? torsoLength * 0.082 : torsoLength * 0.072;
  const swimFreq = isWhaleShark ? 4.0 : isThresher ? 4.9 : 4.55;

  const uniformsList: UnderwaterUniforms[] = [];

  // Body material: sleek denticle-textured pelagic skin with wet clearcoat & dorsal caustics
  const { material: bodyMat, uniforms: bodyUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'thunniform',
    isFin: false,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    roughness: isWhaleShark ? 0.32 : 0.26,
    metalness: isGreatWhite || isHammerhead || isThresher ? 0.16 : 0.10,
    clearcoat: 0.78,
    clearcoatRoughness: 0.18,
    bumpScale: 0.025,
    rimColor: '#93c5fd',
    rimStrength: 0.48,
    sssColor: species.primaryColor,
    sssStrength: 0.14,
    causticsIntensity: 0.48,
  });
  uniformsList.push(bodyUniforms);

  // Solid fleshy cartilaginous median fins (dorsal, 2nd dorsal, pelvic, anal, caudal) — locked to body wave
  const { material: medianFinMat, uniforms: medianFinUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'thunniform',
    isFin: true,
    followBodyWave: true,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    transparent: false,
    depthWrite: true,
    opacity: 1.0,
    side: THREE.FrontSide,
    roughness: 0.30,
    metalness: isGreatWhite ? 0.14 : 0.08,
    clearcoat: 0.72,
    bumpScale: 0.016,
    rimStrength: 0.42,
    sssStrength: 0.22,
    causticsIntensity: 0.36,
  });
  uniformsList.push(medianFinUniforms);

  // Paired pectoral hydrofoil fins (shoulder-pivoted for subtle natural glide banking!)
  const { material: pecFinMat, uniforms: pecFinUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'thunniform',
    isFin: true,
    followBodyWave: false,
    bodyLength: torsoLength,
    swimAmp: swimAmp * 0.5,
    swimFreq,
    transparent: false,
    depthWrite: true,
    opacity: 1.0,
    side: THREE.FrontSide,
    roughness: 0.30,
    metalness: isGreatWhite ? 0.14 : 0.08,
    clearcoat: 0.72,
    bumpScale: 0.016,
    rimStrength: 0.42,
    sssStrength: 0.20,
    causticsIntensity: 0.36,
  });
  uniformsList.push(pecFinUniforms);

  // -------------------------------------------------------------------------
  // A. Muscular Fusiform Torpedo Torso (`createLoftedBodyGeometry` 56 × 36)
  // -------------------------------------------------------------------------
  const girthScale = isWhaleShark ? 1.16 : isGreatWhite ? 1.08 : isTiger ? 1.04 : isSawfish ? 0.84 : isLeopard ? 0.88 : 0.96;

  const dorsalY = (u: number): number => {
    if (isWhaleShark) {
      // Broad flattened dorsal crown swelling into huge bulky shoulder girth
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.42);
      const back = Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI), 0.78);
      return 0.036 + 0.235 * nose * (0.20 + 0.80 * back) * (1 - 0.58 * Math.pow(u, 2.2));
    }
    if (isSawfish) {
      // Flattened guitarfish/ray-like anterior profile rising gently toward dorsal fins
      const nose = Math.pow(clamp(u / 0.18, 0, 1), 0.55);
      const body = Math.sin(Math.pow(clamp(u, 0, 1), 0.78) * Math.PI);
      return 0.016 + 0.155 * nose * (0.28 + 0.72 * body) * (1 - 0.50 * Math.pow(u, 2.1));
    }
    // Iconic Apex Predator Torpedo Profile (Great White / Hammerhead / Thresher / Blacktip / Tiger / Leopard)
    const snoutRise = Math.pow(clamp(u / 0.18, 0, 1), 0.62);
    const shoulderArch = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
    const peduncleTaper = 1 - 0.64 * Math.pow(u, 2.35);
    const baseH = 0.014 + 0.232 * girthScale * snoutRise * (0.18 + 0.82 * shoulderArch) * peduncleTaper;
    const peduncleFloor = 0.036 * smoothstep(0.75, 1.0, u);
    return Math.max(baseH, peduncleFloor);
  };

  const ventralY = (u: number): number => {
    if (isWhaleShark) {
      const nose = Math.pow(clamp(u / 0.12, 0, 1), 0.48);
      const belly = Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.76) * Math.PI), 0.8);
      return 0.034 + 0.215 * nose * (0.22 + 0.78 * belly) * (1 - 0.60 * Math.pow(u, 2.2));
    }
    if (isSawfish) {
      // Flat benthic underside for Sawfish
      const nose = Math.pow(clamp(u / 0.15, 0, 1), 0.5);
      return 0.012 + 0.088 * nose * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.75) * Math.PI), 0.65);
    }
    // Subterminal jaw tuck under pointed conical snout (u = 0..0.14), expanding to deep predatory chest
    const jawTuck = 1 - 0.34 * gauss(u, 0.085, 0.06);
    const chestFull = Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
    const snoutDrop = Math.pow(clamp(u / 0.22, 0, 1), 0.68);
    const peduncleTaper = 1 - 0.68 * Math.pow(u, 2.2);
    const baseV = 0.012 + 0.214 * girthScale * snoutDrop * jawTuck * (0.16 + 0.84 * chestFull) * peduncleTaper;
    return Math.max(baseV, 0.032 * smoothstep(0.76, 1.0, u));
  };

  const halfWidthZ = (u: number): number => {
    if (isWhaleShark) {
      // Huge wide blunt filter-feeding head tapering smoothly back to muscular horizontal caudal keel
      const bluntHead = 0.195 * Math.exp(-Math.pow(u / 0.16, 2));
      const torso = 0.265 * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI), 0.75);
      const keel = 0.036 * gauss(u, 0.93, 0.09);
      return Math.max(0.042, bluntHead * 0.55 + torso * (1 - 0.42 * Math.pow(u, 2.0)) + keel);
    }
    if (isSawfish) {
      // Wide flat anterior shoulders tapering to sturdy shark posterior
      const shoulders = 0.215 * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.65) * Math.PI), 0.72);
      return Math.max(0.032, 0.035 + shoulders * (1 - 0.45 * Math.pow(u, 1.9)));
    }
    // Muscular pelagic shark shoulder girth + authentic horizontal caudal keel at u ∈ [0.86, 1.0]!
    const snoutWidth = isTiger ? 0.038 : isHammerhead ? 0.042 : 0.018;
    const shoulder = 0.215 * girthScale * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.68) * Math.PI), 0.78);
    const caudalKeel = (isGreatWhite ? 0.042 : 0.024) * gauss(u, 0.93, 0.085);
    const baseW = snoutWidth * (1 - u) + shoulder * (1 - 0.58 * Math.pow(u, 2.1)) + caudalKeel;
    return Math.max(baseW, 0.034 * smoothstep(0.8, 1.0, u));
  };

  const bodyGeo = createLoftedBodyGeometry({
    segmentsLength: 56,
    segmentsRadial: 36,
    length: torsoLength,
    dorsalY,
    ventralY,
    halfWidthZ,
    superPower: (u) => {
      if (isWhaleShark) return lerp(2.85, 2.1, u);
      if (isSawfish) return lerp(2.7, 2.0, u);
      // Fuller rounded shoulders, crisp horizontal caudal keel at tail stock
      return 2.15 + 0.35 * gauss(u, 0.93, 0.09) - 0.2 * gauss(u, 0.65, 0.18);
    },
    spineCurveY: (u) => {
      if (isSawfish) return -0.015 * (1 - u);
      // Subtle menacing arch: slightly poised snout, broad back, horizontal tail thrust axis
      return 0.024 * Math.exp(-Math.pow(u / 0.18, 2)) + 0.012 * Math.sin(u * Math.PI) - 0.014 * u;
    },
    mouthIndent: isWhaleShark
      ? { uMax: 0.09, depth: 0.068, yOffset: -0.012 }
      : isSawfish
        ? undefined
        : {
            uMax: 0.16,
            depth: isGreatWhite ? 0.058 : 0.046,
            yOffset: isGreatWhite ? -0.056 : -0.048,
          },
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'shark-torso';
  content.add(bodyMesh);

  // -------------------------------------------------------------------------
  // B. Recessed Jaw Interior + Subtle Crisp Triangular Tooth-Edge Hint
  // -------------------------------------------------------------------------
  if (!isSawfish) {
    const { material: jawInnerMat, uniforms: jawInnerUniforms } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode: 'thunniform',
      isFin: false,
      useSpeciesTexture: false,
      color: isGreatWhite ? '#241018' : '#101827',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      roughness: 0.85,
      metalness: 0.0,
      clearcoat: 0.12,
      rimStrength: 0.08,
      sssStrength: 0.0,
      causticsIntensity: 0.0,
    });
    uniformsList.push(jawInnerUniforms);

    const jawWidth = isWhaleShark ? 0.17 : isGreatWhite ? 0.098 : isTiger ? 0.10 : 0.075;
    const jawX = isWhaleShark ? halfLen - 0.078 : halfLen - 0.18;
    const jawY = isWhaleShark ? -0.012 : isGreatWhite ? -0.064 : -0.056;
    const jawCavityGeo = createLoftedBodyGeometry({
      length: isWhaleShark ? 0.11 : 0.17,
      segmentsLength: 10,
      segmentsRadial: 16,
      dorsalY: (u) => (isWhaleShark ? 0.034 : 0.020) * Math.sin(u * Math.PI),
      ventralY: (u) => (isWhaleShark ? 0.036 : 0.026) * Math.sin(u * Math.PI),
      halfWidthZ: (u) => jawWidth * Math.pow(Math.sin(u * Math.PI), 0.45),
      superPower: () => 2.8,
    });
    jawCavityGeo.translate(jawX, jawY, 0);
    syncSwimAttributes(jawCavityGeo, torsoLength, 0);
    const jawCavityMesh = new THREE.Mesh(jawCavityGeo, jawInnerMat);
    jawCavityMesh.name = 'shark-mouth-recess';
    content.add(jawCavityMesh);

    // Subtle crisp ivory triangular tooth-edge hint tucked neatly inside Great White & Tiger upper jaw
    if (isGreatWhite || isTiger) {
      const { material: toothMat, uniforms: toothUniforms } = createUnderwaterFishMaterial({
        species,
        textures,
        swimMode: 'thunniform',
        isFin: false,
        useSpeciesTexture: false,
        color: '#f8fafc',
        bodyLength: torsoLength,
        swimAmp,
        swimFreq,
        roughness: 0.16,
        metalness: 0.05,
        clearcoat: 0.9,
        rimStrength: 0.25,
        sssStrength: 0.0,
        causticsIntensity: 0.0,
      });
      uniformsList.push(toothUniforms);

      const toothCount = isGreatWhite ? 9 : 7;
      for (let i = 0; i < toothCount; i++) {
        const frac = (i / (toothCount - 1)) * 2 - 1; // -1..+1 around U-arch
        const angle = frac * Math.PI * 0.46;
        const tx = jawX + 0.072 * Math.cos(angle);
        const tz = jawWidth * 0.88 * Math.sin(angle);
        const ty = jawY + 0.004 - 0.006 * Math.abs(frac);
        const toothH = (isGreatWhite ? 0.022 : 0.016) * (1 - 0.26 * Math.abs(frac));

        const tGeo = new THREE.ConeGeometry(toothH * 0.46, toothH, 4);
        // Point triangular blade downward & slightly inward
        tGeo.rotateX(Math.PI);
        tGeo.rotateZ(-0.14);
        tGeo.scale(0.65, 1.0, 1.0);
        tGeo.translate(tx, ty - toothH * 0.42, tz);
        syncSwimAttributes(tGeo, torsoLength, 0);
        const toothMesh = new THREE.Mesh(tGeo, toothMat);
        toothMesh.name = `shark-tooth-${i}`;
        content.add(toothMesh);
      }
    }
  }

  // -------------------------------------------------------------------------
  // C. Bespoke Shark Head Variants (Hammerhead Cephalofoil / Sawfish Rostrum / Whale Shark Carinae)
  // -------------------------------------------------------------------------
  if (isHammerhead) {
    // Sculpted scalloped hydrodynamic T-bar cephalofoil welded seamlessly to head
    const hammerSpan = 0.44;
    const hammerGeo = createWingSurfaceGeometry({
      mode: 'bilateral',
      halfSpan: hammerSpan,
      leadingEdgeX: (s) => {
        // Authentic Scalloped Hammerhead medial notch + swept leading edge
        const notch = -0.024 * Math.exp(-Math.pow(s / 0.14, 2));
        const scallop = 0.012 * Math.sin(s * Math.PI * 3);
        return halfLen + 0.035 + notch + scallop - 0.12 * Math.pow(s, 1.35);
      },
      trailingEdgeX: (s) => halfLen - 0.175 - 0.055 * Math.pow(s, 1.25),
      thickness: (s) => 0.052 * Math.exp(-Math.pow(s / 0.45, 2)) + 0.022 * (1 - 0.25 * s),
      camberY: (s, c) => 0.012 - 0.014 * Math.pow(s, 1.5) + 0.01 * Math.sin(c * Math.PI),
      segmentsSpan: 24,
      segmentsChord: 14,
    });
    // Map cephalofoil to clean silver-grey dorsal / pale ventral head zone
    const hUv = hammerGeo.getAttribute('uv');
    const hPos = hammerGeo.getAttribute('position');
    if (hUv && hPos) {
      for (let i = 0; i < hUv.count; i++) {
        const py = hPos.getY(i);
        const u = lerp(0.04, 0.18, clamp(hUv.getX(i), 0, 1));
        const v = py >= 0.0 ? 0.22 : 0.82;
        hUv.setXY(i, u, v);
      }
      hUv.needsUpdate = true;
    }
    syncSwimAttributes(hammerGeo, torsoLength, 0);
    const hammerMesh = new THREE.Mesh(hammerGeo, bodyMat);
    hammerMesh.name = 'hammerhead-cephalofoil';
    content.add(hammerMesh);
  }

  if (isSawfish) {
    // Sculpted flat tapered rostrum saw blade projecting straight ahead along +X
    const sawStart = halfLen - 0.06;
    const sawEnd = halfLen + 0.56;
    const sawLen = sawEnd - sawStart;

    const sawGeo = createLoftedBodyGeometry({
      length: sawLen,
      segmentsLength: 20,
      segmentsRadial: 16,
      dorsalY: (u) => lerp(0.010, 0.026, Math.pow(u, 0.85)),
      ventralY: (u) => lerp(0.008, 0.020, Math.pow(u, 0.85)),
      halfWidthZ: (u) => lerp(0.026, 0.066, Math.pow(u, 0.8)),
      superPower: () => 3.4,
    });
    sawGeo.translate(sawStart + sawLen * 0.5, -0.006, 0);
    remapUVsToPatch(sawGeo, 0.03, 0.16, 0.16, 0.36);
    syncSwimAttributes(sawGeo, torsoLength, 0);
    const sawMesh = new THREE.Mesh(sawGeo, bodyMat);
    sawMesh.name = 'sawfish-rostrum';
    content.add(sawMesh);

    // Paired ivory rostral teeth lining both lateral edges of the saw blade
    const { material: sawToothMat, uniforms: sawToothUniforms } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode: 'thunniform',
      isFin: false,
      useSpeciesTexture: false,
      color: '#f5f0dc',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.8,
      rimStrength: 0.22,
      sssStrength: 0.0,
      causticsIntensity: 0.0,
    });
    uniformsList.push(sawToothUniforms);

    const teethPerSide = 10;
    for (let i = 0; i < teethPerSide; i++) {
      const t = (i + 0.6) / (teethPerSide + 0.4); // 0 = near tip, 1 = near base
      const tx = lerp(sawEnd - 0.035, sawStart + 0.06, t);
      const bladeHalfW = lerp(0.026, 0.066, Math.pow(t, 0.8));
      const toothLen = 0.042 * (0.72 + 0.42 * Math.sin(t * Math.PI));

      for (const side of [1, -1] as const) {
        const stGeo = new THREE.ConeGeometry(0.0085, toothLen, 6);
        stGeo.rotateX(side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        stGeo.rotateY(side * -0.10); // Slight backward rake
        stGeo.scale(1.0, 0.58, 1.0);
        stGeo.translate(tx, -0.006, side * (bladeHalfW + toothLen * 0.42));
        syncSwimAttributes(stGeo, torsoLength, 0);
        const stMesh = new THREE.Mesh(stGeo, sawToothMat);
        stMesh.name = `sawfish-tooth-${side > 0 ? 'L' : 'R'}-${i}`;
        content.add(stMesh);
      }
    }
  }

  if (isWhaleShark) {
    // 3 authentic subtle raised longitudinal dermal ridges (carinae) along each flank
    const ridgeHeights = [0.155, 0.085, 0.015];
    const ridgeVs = [0.18, 0.34, 0.48];
    for (let r = 0; r < ridgeHeights.length; r++) {
      for (const side of [1, -1] as const) {
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= 6; k++) {
          const u = lerp(0.24, 0.88, k / 6);
          const px = halfLen - u * torsoLength;
          const zSurf = halfWidthZ(u) * (r === 0 ? 0.64 : r === 1 ? 0.88 : 0.96);
          const ySurf = ridgeHeights[r] * (1 - 0.52 * Math.pow(u, 1.8));
          pts.push(new THREE.Vector3(px, ySurf, side * zSurf));
        }
        const ridgeGeo = createTaperedTubeGeometry(
          pts,
          (t) => 0.014 * Math.sin(t * Math.PI) + 0.003,
          20,
          8,
          true,
        );
        remapUVsToPatch(ridgeGeo, 0.24, 0.88, ridgeVs[r] - 0.03, ridgeVs[r] + 0.03);
        syncSwimAttributes(ridgeGeo, torsoLength, 0);
        const ridgeMesh = new THREE.Mesh(ridgeGeo, bodyMat);
        ridgeMesh.name = `whale-shark-ridge-${r}-${side > 0 ? 'L' : 'R'}`;
        content.add(ridgeMesh);
      }
    }
  }

  // -------------------------------------------------------------------------
  // D. Full Authentic Shark Fin Suite
  // -------------------------------------------------------------------------

  // 1. Iconic Tall Swept Falcate First Dorsal Fin
  const dorsalApexH = isGreatWhite
    ? 0.56
    : isHammerhead
      ? 0.60
      : isWhaleShark
        ? 0.46
        : isSawfish
          ? 0.34
          : isBlacktip
            ? 0.48
            : 0.50;
  const dorsalFrontX = isSawfish ? -0.02 : isWhaleShark ? 0.08 : 0.24;
  const dorsalBackX = dorsalFrontX - (isSawfish ? 0.26 : 0.34);

  const firstDorsalGeo = createCurvedFinGeometry({
    rootCurve: [
      [dorsalFrontX, dorsalY((halfLen - dorsalFrontX) / torsoLength) * 0.72, 0],
      [lerp(dorsalFrontX, dorsalBackX, 0.5), dorsalY((halfLen - lerp(dorsalFrontX, dorsalBackX, 0.5)) / torsoLength) * 0.78, 0],
      [dorsalBackX, dorsalY((halfLen - dorsalBackX) / torsoLength) * 0.78, 0],
    ],
    outerCurve: [
      [dorsalFrontX - 0.14, dorsalApexH * 0.68, 0],
      [dorsalFrontX - 0.28, dorsalApexH, 0],
      [dorsalFrontX - 0.35, dorsalApexH * 0.94, 0],
      [dorsalBackX + 0.03, dorsalApexH * 0.46, 0],
      [dorsalBackX - 0.08, dorsalY((halfLen - dorsalBackX) / torsoLength) * 0.84 + 0.015, 0],
    ],
    subdivisionsU: 14,
    subdivisionsV: 24,
    baseThickness: isWhaleShark || isGreatWhite ? 0.036 : 0.028,
    tipThickness: 0.0045,
    flexWeight: 0.45,
    sideSign: 0,
    bodyLength: torsoLength,
  });
  syncSwimAttributes(firstDorsalGeo, torsoLength, (_x, _y, _z, f) => f * 0.42);
  const firstDorsalMesh = new THREE.Mesh(firstDorsalGeo, medianFinMat);
  firstDorsalMesh.name = 'shark-first-dorsal';
  content.add(firstDorsalMesh);

  // 2. Second Dorsal Fin (prominent on Sawfish & Whale Shark, crisp sleek blade on Great White)
  const d2FrontX = isSawfish ? -0.34 : -0.44;
  const d2BackX = d2FrontX - (isSawfish ? 0.20 : 0.14);
  const d2Height = isSawfish ? 0.28 : isWhaleShark ? 0.22 : isLeopard ? 0.22 : 0.175;
  const secondDorsalGeo = createCurvedFinGeometry({
    rootCurve: [
      [d2FrontX, dorsalY((halfLen - d2FrontX) / torsoLength) * 0.65, 0],
      [d2BackX, dorsalY((halfLen - d2BackX) / torsoLength) * 0.65, 0],
    ],
    outerCurve: [
      [d2FrontX - 0.07, d2Height * 0.72, 0],
      [d2FrontX - 0.13, d2Height, 0],
      [d2BackX - 0.04, dorsalY((halfLen - d2BackX) / torsoLength) * 0.72 + 0.01, 0],
    ],
    subdivisionsU: 8,
    subdivisionsV: 14,
    baseThickness: 0.018,
    tipThickness: 0.0035,
    flexWeight: 0.55,
    sideSign: 0,
    bodyLength: torsoLength,
  });
  syncSwimAttributes(secondDorsalGeo, torsoLength, (_x, _y, _z, f) => f * 0.5);
  const secondDorsalMesh = new THREE.Mesh(secondDorsalGeo, medianFinMat);
  secondDorsalMesh.name = 'shark-second-dorsal';
  content.add(secondDorsalMesh);

  // 3. Paired Swept 3D Pectoral Hydrofoil Wings (with gentle live glide banking pivots!)
  const pecX = isSawfish ? 0.22 : isWhaleShark ? 0.28 : 0.26;
  const pecY = isSawfish ? -0.04 : isWhaleShark ? -0.14 : -0.115;
  const pecZ = halfWidthZ((halfLen - pecX) / torsoLength) * 0.72;
  const pecSpan = isWhaleShark ? 0.56 : isThresher ? 0.54 : isGreatWhite ? 0.52 : isSawfish ? 0.44 : 0.46;

  const pecPivots: { group: THREE.Group; side: 1 | -1 }[] = [];
  for (const side of [1, -1] as const) {
    const pivot = new THREE.Group();
    pivot.name = side > 0 ? 'shark-pectoral-pivot-left' : 'shark-pectoral-pivot-right';
    pivot.position.set(pecX, pecY, side * pecZ);

    const pecGeo = createWingSurfaceGeometry({
      mode: side > 0 ? 'single-left' : 'single-right',
      halfSpan: pecSpan,
      leadingEdgeX: (s) => {
        if (isSawfish) {
          // Broad triangular ray-like pectoral wing
          return 0.16 - 0.24 * Math.pow(s, 1.15);
        }
        // Sleek swept falcate hydrofoil shark wing
        return 0.13 - 0.34 * Math.pow(s, 1.32);
      },
      trailingEdgeX: (s) => {
        if (isSawfish) {
          return -0.22 + 0.06 * Math.pow(s, 0.8) - 0.05 * Math.pow(s, 2);
        }
        // Concave swept posterior edge meeting sharp pointed tip
        return -0.14 - 0.15 * Math.pow(s, 1.65) + 0.05 * Math.sin(s * Math.PI);
      },
      thickness: (s) => 0.026 * Math.pow(1 - s, 1.35) + 0.004,
      camberY: (s, c) => -0.08 * s - 0.03 * Math.pow(s, 2) + 0.012 * Math.sin(c * Math.PI),
      segmentsSpan: 18,
      segmentsChord: 14,
    });
    const pecMesh = new THREE.Mesh(pecGeo, pecFinMat);
    pivot.add(pecMesh);
    content.add(pivot);
    pecPivots.push({ group: pivot, side });
  }

  // 4. Paired Pelvic Fins
  const pelvFrontX = isSawfish ? -0.16 : -0.18;
  const pelvBackX = pelvFrontX - 0.18;
  for (const side of [1, -1] as const) {
    const pelvGeo = createCurvedFinGeometry({
      rootCurve: [
        [pelvFrontX, -ventralY((halfLen - pelvFrontX) / torsoLength) * 0.72, side * 0.055],
        [pelvBackX, -ventralY((halfLen - pelvBackX) / torsoLength) * 0.72, side * 0.042],
      ],
      outerCurve: [
        [pelvFrontX - 0.06, -ventralY((halfLen - pelvFrontX) / torsoLength) * 0.88 - 0.03, side * (isSawfish ? 0.24 : 0.19)],
        [pelvBackX - 0.05, -ventralY((halfLen - pelvBackX) / torsoLength) * 0.88 - 0.02, side * (isSawfish ? 0.20 : 0.14)],
        [pelvBackX - 0.07, -ventralY((halfLen - pelvBackX) / torsoLength) * 0.80, side * 0.05],
      ],
      subdivisionsU: 8,
      subdivisionsV: 12,
      baseThickness: 0.016,
      tipThickness: 0.0035,
      flexWeight: 0.45,
      sideSign: side,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(pelvGeo, torsoLength, (_x, _y, _z, f) => f * 0.35);
    const pelvMesh = new THREE.Mesh(pelvGeo, medianFinMat);
    pelvMesh.name = side > 0 ? 'shark-pelvic-left' : 'shark-pelvic-right';
    content.add(pelvMesh);
  }

  // 5. Small Anal Fin (absent on Sawfish; present on true sharks)
  if (!isSawfish) {
    const analFrontX = -0.46;
    const analBackX = -0.59;
    const analGeo = createCurvedFinGeometry({
      rootCurve: [
        [analFrontX, -ventralY((halfLen - analFrontX) / torsoLength) * 0.65, 0],
        [analBackX, -ventralY((halfLen - analBackX) / torsoLength) * 0.65, 0],
      ],
      outerCurve: [
        [analFrontX - 0.06, -0.145, 0],
        [analBackX - 0.03, -0.162, 0],
        [analBackX - 0.05, -0.075, 0],
      ],
      subdivisionsU: 6,
      subdivisionsV: 10,
      baseThickness: 0.015,
      tipThickness: 0.003,
      flexWeight: 0.55,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(analGeo, torsoLength, (_x, _y, _z, f) => f * 0.45);
    const analMesh = new THREE.Mesh(analGeo, medianFinMat);
    analMesh.name = 'shark-anal-fin';
    content.add(analMesh);
  }

  // 6. Powerful Asymmetric Heterocercal Caudal Fin (with authentic subterminal notch + whip-tail variants!)
  const tailRootX = -halfLen + 0.08;
  const caudalRootCurve: [number, number, number][] = [
    [tailRootX + 0.03, 0.044, 0],
    [tailRootX - 0.02, 0.022, 0],
    [tailRootX - 0.04, 0.0, 0],
    [tailRootX - 0.02, -0.022, 0],
    [tailRootX + 0.03, -0.040, 0],
  ];

  let caudalOuterCurve: [number, number, number][];
  if (isThresher) {
    // Legendary Thresher Shark curving whip-scythe upper lobe almost equal to body length!
    caudalOuterCurve = [
      [tailRootX - 0.24, 0.20, 0],
      [tailRootX - 0.58, 0.34, 0],
      [tailRootX - 0.92, 0.36, 0],
      [tailRootX - 1.12, 0.26, 0],
      [tailRootX - 0.96, 0.20, 0],
      [tailRootX - 0.58, 0.16, 0],
      [tailRootX - 0.22, 0.02, 0],
      [tailRootX - 0.28, -0.14, 0],
      [tailRootX - 0.34, -0.22, 0],
      [tailRootX - 0.14, -0.11, 0],
    ];
  } else if (isWhipTail) {
    // Leopard Shark graceful sweeping elongated ribbon upper lobe
    caudalOuterCurve = [
      [tailRootX - 0.20, 0.17, 0],
      [tailRootX - 0.46, 0.29, 0],
      [tailRootX - 0.68, 0.31, 0],
      [tailRootX - 0.56, 0.21, 0],
      [tailRootX - 0.48, 0.20, 0],
      [tailRootX - 0.24, 0.02, 0],
      [tailRootX - 0.26, -0.17, 0],
      [tailRootX - 0.14, -0.11, 0],
    ];
  } else if (isGreatWhite || isWhaleShark) {
    // Powerful crescent lunate lamnid tail with tall swept upper lobe, crisp subterminal notch & strong lower lobe
    const upY = isWhaleShark ? 0.52 : 0.47;
    const loY = isWhaleShark ? -0.37 : -0.36;
    const sweep = isWhaleShark ? 0.50 : 0.47;
    caudalOuterCurve = [
      [tailRootX - sweep * 0.52, upY * 0.54, 0],
      [tailRootX - sweep * 1.00, upY, 0],
      [tailRootX - sweep * 0.93, upY * 0.84, 0], // Subterminal notch upper lip
      [tailRootX - sweep * 0.78, upY * 0.75, 0], // Crisp subterminal notch indentation!
      [tailRootX - sweep * 0.82, upY * 0.64, 0],
      [tailRootX - sweep * 0.44, 0.02, 0],       // Central crescent fork
      [tailRootX - sweep * 0.74, loY * 0.72, 0],
      [tailRootX - sweep * 0.90, loY, 0],        // Strong balanced lower lobe apex
      [tailRootX - sweep * 0.42, loY * 0.52, 0],
    ];
  } else {
    // Classic sleek reef/pelagic heterocercal shark tail (Blacktip, Hammerhead, Tiger, Sawfish)
    const upY = isSawfish ? 0.36 : 0.44;
    const loY = isSawfish ? -0.16 : -0.27;
    const sweep = isSawfish ? 0.42 : 0.48;
    caudalOuterCurve = [
      [tailRootX - sweep * 0.50, upY * 0.52, 0],
      [tailRootX - sweep * 1.00, upY, 0],
      [tailRootX - sweep * 0.92, upY * 0.82, 0],
      [tailRootX - sweep * 0.78, upY * 0.72, 0], // Authentic subterminal notch
      [tailRootX - sweep * 0.82, upY * 0.60, 0],
      [tailRootX - sweep * 0.40, 0.01, 0],
      [tailRootX - sweep * 0.72, loY, 0],
      [tailRootX - sweep * 0.36, loY * 0.48, 0],
    ];
  }

  const caudalGeo = createCurvedFinGeometry({
    rootCurve: caudalRootCurve,
    outerCurve: caudalOuterCurve,
    subdivisionsU: 16,
    subdivisionsV: 32,
    baseThickness: 0.032,
    tipThickness: 0.0045,
    flexWeight: isThresher ? 1.15 : 0.95,
    sideSign: 0,
    bodyLength: torsoLength,
  });
  syncSwimAttributes(caudalGeo, torsoLength, (_x, _y, _z, f) => f * (isThresher ? 1.15 : 0.9));
  const caudalMesh = new THREE.Mesh(caudalGeo, medianFinMat);
  caudalMesh.name = 'shark-caudal-tail';
  content.add(caudalMesh);

  // -------------------------------------------------------------------------
  // E. Species-Accurate Anatomical 3D Eyes (Seated Flush on Exact Skull Surface!)
  // -------------------------------------------------------------------------
  const eyeX = isHammerhead
    ? halfLen - 0.14
    : isWhaleShark
      ? halfLen - 0.14
      : isSawfish
        ? halfLen - 0.15
        : isThresher
          ? halfLen - 0.18
          : halfLen - 0.25;
  const eyeY = isHammerhead
    ? 0.004
    : isSawfish
      ? 0.058
      : isWhaleShark
        ? 0.025
        : isThresher
          ? 0.044
          : 0.036;
  const eyeRadius = isThresher
    ? 0.041
    : isHammerhead
      ? 0.031
      : isGreatWhite
        ? 0.030
        : isBlacktip
          ? 0.027
          : 0.026;
  const fallbackEyeZ = halfWidthZ((halfLen - eyeX) / torsoLength) * 0.92;
  const eyeZ = isHammerhead
    ? 0.436
    : sampleSurfaceZAt(bodyGeo, eyeX, eyeY, fallbackEyeZ) - eyeRadius * 0.26;
  const irisColor = isGreatWhite
    ? '#162133'
    : isThresher
      ? '#1e293b'
      : isWhaleShark
        ? '#1e3a5f'
        : isBlacktip
          ? '#cbd5e1'
          : species.traits?.eyeColor ?? '#94a3b8';

  const eyePair = createAnatomicalEyePair({
    x: eyeX,
    y: eyeY,
    z: eyeZ,
    radius: eyeRadius,
    irisColor,
    slitPupil: !isGreatWhite && !isWhaleShark && !isThresher,
    yawOffset: isHammerhead ? 0.08 : 0.20,
  });
  content.add(eyePair);

  return {
    group: root,
    species,
    hitRadiusScale: isWhaleShark ? 1.15 : isThresher ? 1.12 : 1.06,
    update(params: Fish3DUpdateParams) {
      for (const u of uniformsList) {
        updateUnderwaterUniforms(u, params);
      }
      // Keep anatomical eyes locked onto the head (especially wide-set Hammerhead eyes)
      const eyeDz = evalThunniformZOffset(eyeX, torsoLength, swimAmp, swimFreq, params);
      eyePair.position.z = eyeDz;

      // Sync pectoral wing sockets to torso & apply subtle predatory glide banking
      const pecDz = evalThunniformZOffset(pecX, torsoLength, swimAmp, swimFreq, params);
      const glideBreath = Math.sin(params.phase * 0.45) * 0.032;
      const bankRoll = clamp(params.turnBend, -1, 1) * 0.14;
      for (const { group, side } of pecPivots) {
        group.position.z = side * pecZ + pecDz;
        group.rotation.x = side * (glideBreath - bankRoll * 0.65);
        group.rotation.z = bankRoll * 0.25;
      }
    },
    dispose() {
      disposeOwnedResources(root);
    },
  };
};

// ============================================================================
// 3. Blue Whale & All Cetacean Variants (`buildWhale3D`)
// ============================================================================

export const buildWhale3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const id = species.id;
  const headStyle = species.traits?.headStyle ?? 'default';

  const isBlueWhale = id === 'blue-whale';
  const isHumpback = id === 'humpback-whale' || headStyle === 'humpback';
  const isOrca = id === 'orca' || headStyle === 'orca';
  const isBeluga = id === 'beluga-whale' || headStyle === 'melon';
  const isNarwhal = id === 'narwhal' || headStyle === 'tusk';
  const isDolphin = id === 'bottlenose-dolphin' || headStyle === 'dolphin';

  const root = new THREE.Group();
  root.name = `pelagic-whale-${id}`;

  // Center visual mass (including narwhal unicorn tusk & broad tail flukes) cleanly around (0, 0, 0)
  const contentOffsetX = isNarwhal ? -0.18 : 0.14;
  const content = new THREE.Group();
  content.position.set(contentOffsetX, 0, 0);
  root.add(content);

  const torsoLength = isBlueWhale
    ? 1.94
    : isHumpback
      ? 1.84
      : isOrca
        ? 1.78
        : isDolphin
          ? 1.68
          : isBeluga
            ? 1.66
            : 1.54; // Narwhal leaves room for majestic spiraled ivory tusk
  const halfLen = torsoLength * 0.5;

  const swimAmp = isDolphin
    ? torsoLength * 0.082
    : isOrca
      ? torsoLength * 0.072
      : torsoLength * 0.064;
  const swimFreq = isDolphin ? 4.8 : isOrca ? 4.3 : 3.85;

  const uniformsList: UnderwaterUniforms[] = [];

  // Smooth wet cetacean skin material (carries rorqual throat pleats, orca tuxedo, blue-whale starlight!)
  const { material: bodyMat, uniforms: bodyUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'cetacean',
    isFin: false,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    roughness: isOrca || isBeluga ? 0.18 : 0.24,
    metalness: isBlueWhale || isDolphin ? 0.12 : 0.06,
    clearcoat: isOrca || isBeluga ? 0.92 : 0.84,
    clearcoatRoughness: 0.12,
    bumpScale: isBlueWhale || isHumpback ? 0.036 : 0.020,
    rimColor: isBeluga ? '#e0f2fe' : '#7dd3fc',
    rimStrength: isBeluga ? 0.42 : 0.52,
    sssColor: species.accentColor,
    sssStrength: isBeluga ? 0.26 : 0.16,
    emissiveIntensity: isBlueWhale ? 0.85 : 0.0,
    causticsIntensity: isBeluga ? 0.38 : 0.52,
  });
  uniformsList.push(bodyUniforms);

  // Solid opaque cetacean dorsal fin & horizontal tail flukes (locked to vertical cetacean wave!)
  const { material: flukeFinMat, uniforms: flukeFinUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'cetacean',
    isFin: true,
    followBodyWave: true,
    bodyLength: torsoLength,
    swimAmp,
    swimFreq,
    transparent: false,
    depthWrite: true,
    opacity: 1.0,
    side: THREE.FrontSide,
    roughness: isOrca ? 0.18 : 0.26,
    metalness: 0.08,
    clearcoat: 0.85,
    bumpScale: 0.018,
    rimStrength: 0.46,
    sssStrength: 0.20,
    causticsIntensity: 0.40,
  });
  uniformsList.push(flukeFinUniforms);

  // Articulated pectoral flippers (graceful slow oceanic rowing + tip flex!)
  const { material: flipperMat, uniforms: flipperUniforms } = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'cetacean',
    isFin: true,
    followBodyWave: false,
    bodyLength: torsoLength,
    swimAmp: swimAmp * 0.55,
    swimFreq,
    transparent: false,
    depthWrite: true,
    opacity: 1.0,
    side: THREE.FrontSide,
    roughness: isOrca ? 0.18 : 0.26,
    metalness: 0.08,
    clearcoat: 0.85,
    bumpScale: 0.020,
    rimStrength: 0.46,
    sssStrength: 0.24,
    causticsIntensity: 0.40,
  });
  uniformsList.push(flipperUniforms);

  // -------------------------------------------------------------------------
  // A. Monumental Streamlined Cetacean Body (`createLoftedBodyGeometry` 56 × 36)
  // -------------------------------------------------------------------------
  const dorsalY = (u: number): number => {
    if (isBlueWhale) {
      // Sleek flattened U-shaped rostrum + subtle blowhole splashguard ridge at u≈0.19 + slender tail stock
      const rostrum = 0.028 + 0.168 * Math.pow(clamp(u / 0.24, 0, 1), 0.72);
      const splashguard = 0.024 * gauss(u, 0.19, 0.045);
      const backProfile = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
      const tailTaper = 1 - 0.66 * Math.pow(u, 2.2);
      const main = Math.min(rostrum, 0.195) * (0.35 + 0.65 * backProfile) * tailTaper + splashguard;
      return Math.max(main, 0.036 * smoothstep(0.75, 1.0, u));
    }
    if (isHumpback) {
      // Stockier arched rorqual back + subtle dorsal hump around u≈0.67
      const rise = Math.pow(clamp(u / 0.22, 0, 1), 0.65);
      const arch = Math.sin(Math.pow(clamp(u, 0, 1), 0.70) * Math.PI);
      const hump = 0.028 * gauss(u, 0.67, 0.075);
      const main = 0.032 + 0.232 * rise * (0.22 + 0.78 * arch) * (1 - 0.62 * Math.pow(u, 2.15)) + hump;
      return Math.max(main, 0.040 * smoothstep(0.76, 1.0, u));
    }
    if (isOrca) {
      // Bold, smooth conical torpedo forehead & deep powerful apex trunk
      const dome = Math.pow(clamp(u / 0.18, 0, 1), 0.52);
      const trunk = Math.sin(Math.pow(clamp(u, 0, 1), 0.70) * Math.PI);
      const main = 0.022 + 0.255 * dome * (0.20 + 0.80 * trunk) * (1 - 0.65 * Math.pow(u, 2.2));
      return Math.max(main, 0.038 * smoothstep(0.78, 1.0, u));
    }
    if (isBeluga) {
      // Iconic plush bulbous rounded melon forehead (u=0.06..0.22) + subtle graceful neck pinch (u≈0.25)
      const beak = 0.026 * smoothstep(0.0, 0.05, u);
      const melon = 0.135 * gauss(u, 0.125, 0.072);
      const neckPinch = 1 - 0.10 * gauss(u, 0.245, 0.045);
      const body = 0.225 * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI), 0.78);
      const ridge = 0.016 * gauss(u, 0.62, 0.14);
      return Math.max(0.034 * smoothstep(0.78, 1.0, u), (beak + melon + body * 0.85) * neckPinch * (1 - 0.62 * Math.pow(u, 2.25)) + ridge);
    }
    if (isNarwhal) {
      // Rounded Arctic head + robust torpedo trunk + low smooth dorsal ridge
      const dome = Math.pow(clamp(u / 0.14, 0, 1), 0.45);
      const trunk = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
      const ridge = 0.016 * gauss(u, 0.60, 0.16);
      const main = 0.030 + 0.215 * dome * (0.22 + 0.78 * trunk) * (1 - 0.64 * Math.pow(u, 2.2)) + ridge;
      return Math.max(main, 0.034 * smoothstep(0.78, 1.0, u));
    }
    // Bottlenose Dolphin: unmistakable narrow bottle beak (u=0..0.11) stepping smoothly into rounded melon forehead!
    const beakH = 0.034 * Math.pow(clamp(u / 0.06, 0, 1), 0.55);
    const melonStep = 0.165 * smoothstep(0.08, 0.24, u);
    const body = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
    const main = (beakH + melonStep * (0.35 + 0.65 * body)) * (1 - 0.68 * Math.pow(u, 2.15));
    return Math.max(main, 0.030 * smoothstep(0.78, 1.0, u));
  };

  const ventralY = (u: number): number => {
    if (isBlueWhale) {
      // Deep expansive rorqual pleated throat bulge (u = 0.08..0.58) tapering gracefully into slender tail stock!
      const chin = Math.pow(clamp(u / 0.12, 0, 1), 0.52);
      const throatBulge = 0.068 * gauss(u, 0.30, 0.19);
      const body = 0.195 * Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
      const main = (0.028 + (body + throatBulge) * chin) * (1 - 0.68 * Math.pow(u, 2.15));
      return Math.max(main, 0.032 * smoothstep(0.76, 1.0, u));
    }
    if (isHumpback) {
      // Deep full pleated throat & stout rounded belly
      const chin = Math.pow(clamp(u / 0.12, 0, 1), 0.52);
      const throatBulge = 0.082 * gauss(u, 0.32, 0.20);
      const body = 0.215 * Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
      const main = (0.032 + (body + throatBulge) * chin) * (1 - 0.65 * Math.pow(u, 2.1));
      return Math.max(main, 0.036 * smoothstep(0.76, 1.0, u));
    }
    if (isOrca) {
      const chin = Math.pow(clamp(u / 0.14, 0, 1), 0.55);
      const belly = 0.228 * Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
      return Math.max(0.034 * smoothstep(0.78, 1.0, u), (0.022 + belly * chin) * (1 - 0.66 * Math.pow(u, 2.15)));
    }
    if (isBeluga) {
      const chin = Math.pow(clamp(u / 0.14, 0, 1), 0.55);
      const belly = 0.232 * Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
      return Math.max(0.030 * smoothstep(0.78, 1.0, u), (0.022 + belly * chin) * (1 - 0.68 * Math.pow(u, 2.2)));
    }
    if (isNarwhal) {
      const chin = Math.pow(clamp(u / 0.14, 0, 1), 0.52);
      const belly = 0.205 * Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
      return Math.max(0.030 * smoothstep(0.78, 1.0, u), (0.024 + belly * chin) * (1 - 0.68 * Math.pow(u, 2.2)));
    }
    // Bottlenose Dolphin sleek lower beak & streamlined belly
    const beakV = 0.026 * Math.pow(clamp(u / 0.07, 0, 1), 0.55);
    const chest = 0.155 * smoothstep(0.07, 0.26, u) * Math.sin(Math.pow(clamp(u, 0, 1), 0.74) * Math.PI);
    return Math.max(0.028 * smoothstep(0.78, 1.0, u), (beakV + chest) * (1 - 0.68 * Math.pow(u, 2.15)));
  };

  const halfWidthZ = (u: number): number => {
    if (isBlueWhale) {
      // Broad flattened U-shaped blue-whale rostrum (iconic from top/bottom 360° views!)
      const uRostrum = 0.185 * Math.pow(clamp(u / 0.14, 0, 1), 0.44) * Math.exp(-Math.pow(u / 0.42, 2));
      const trunk = 0.235 * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI), 0.76);
      const taper = 1 - 0.66 * Math.pow(u, 2.1);
      return Math.max(0.030, (uRostrum * 0.55 + trunk * 0.92) * taper);
    }
    if (isHumpback) {
      const head = 0.195 * Math.pow(clamp(u / 0.14, 0, 1), 0.45) * Math.exp(-Math.pow(u / 0.38, 2));
      const trunk = 0.265 * Math.pow(Math.sin(Math.pow(clamp(u, 0, 1), 0.70) * Math.PI), 0.75);
      return Math.max(0.034, (head * 0.55 + trunk * 0.94) * (1 - 0.66 * Math.pow(u, 2.1)));
    }
    if (isDolphin) {
      const beakW = 0.036 * Math.pow(clamp(u / 0.06, 0, 1), 0.5);
      const bodyW = 0.168 * smoothstep(0.08, 0.26, u) * Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
      return Math.max(0.024, (beakW + bodyW) * (1 - 0.66 * Math.pow(u, 2.1)));
    }
    // Orca / Beluga / Narwhal plump muscular cetacean width
    const scaleW = isOrca ? 0.245 : isBeluga ? 0.235 : 0.215;
    const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.48);
    const trunk = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
    return Math.max(0.028, (0.024 + scaleW * nose * (0.22 + 0.78 * trunk)) * (1 - 0.66 * Math.pow(u, 2.15)));
  };

  const bodyGeo = createLoftedBodyGeometry({
    segmentsLength: 56,
    segmentsRadial: 36,
    length: torsoLength,
    dorsalY,
    ventralY,
    halfWidthZ,
    superPower: (u) => {
      if (isBlueWhale || isHumpback) {
        // Broad flat-topped U-rostrum front, rounded powerful mid-body, sleek vertical peduncle keel
        return lerp(2.65, 1.78, Math.pow(u, 0.9));
      }
      return lerp(2.25, 1.82, u);
    },
    spineCurveY: (u) => {
      if (isBlueWhale || isHumpback) {
        return 0.015 * Math.sin(u * Math.PI * 1.1) - 0.012 * u;
      }
      if (isBeluga) {
        // Gentle friendly upturned head curve
        return 0.026 * Math.exp(-Math.pow(u / 0.16, 2)) + 0.015 * Math.sin(u * Math.PI) - 0.012 * u;
      }
      if (isDolphin) {
        return -0.022 * Math.exp(-Math.pow(u / 0.12, 2)) + 0.020 * Math.sin(u * Math.PI) - 0.010 * u;
      }
      return 0.014 * Math.sin(u * Math.PI) - 0.010 * u;
    },
    mouthIndent: isDolphin
      ? { uMax: 0.12, depth: 0.026, yOffset: -0.014 }
      : isBeluga
        ? { uMax: 0.09, depth: 0.024, yOffset: -0.016 }
        : isOrca
          ? { uMax: 0.13, depth: 0.028, yOffset: -0.044 }
          : { uMax: 0.14, depth: 0.022, yOffset: -0.022 },
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'whale-torso';
  content.add(bodyMesh);

  // -------------------------------------------------------------------------
  // B. Bespoke Cetacean Head Sculpt Details
  // -------------------------------------------------------------------------

  // 1. Blue Whale & Humpback subtle sculpted paired blowhole splashguard ridge
  if (isBlueWhale || isHumpback) {
    const bhX = halfLen - torsoLength * 0.19;
    const bhY = dorsalY(0.19) + 0.004;
    const ridgeGeo = createLoftedBodyGeometry({
      length: 0.15,
      segmentsLength: 10,
      segmentsRadial: 12,
      dorsalY: (u) => 0.016 * Math.sin(u * Math.PI),
      ventralY: () => 0.008,
      halfWidthZ: (u) => 0.042 * Math.sin(Math.pow(u, 0.7) * Math.PI),
      superPower: () => 2.4,
    });
    ridgeGeo.translate(bhX, bhY, 0);
    remapUVsToPatch(ridgeGeo, 0.16, 0.24, 0.02, 0.10);
    syncSwimAttributes(ridgeGeo, torsoLength, 0);
    const ridgeMesh = new THREE.Mesh(ridgeGeo, bodyMat);
    ridgeMesh.name = 'whale-blowhole-ridge';
    content.add(ridgeMesh);
  }

  // 2. Humpback Whale iconic knobby sensory tubercles along upper rostrum & jaw
  if (isHumpback) {
    const tubercleStations = [0.04, 0.075, 0.115, 0.155, 0.195];
    for (let i = 0; i < tubercleStations.length; i++) {
      const u = tubercleStations[i];
      const tx = halfLen - u * torsoLength;
      const ty = dorsalY(u) * 0.96;
      const tz = halfWidthZ(u) * 0.62;
      const r = 0.014 + 0.005 * (i % 2);
      for (const side of [1, -1] as const) {
        const knobGeo = new THREE.SphereGeometry(r, 10, 8);
        knobGeo.scale(1.25, 0.78, 1.0);
        knobGeo.translate(tx, ty, side * tz);
        remapUVsToPatch(knobGeo, u - 0.02, u + 0.02, 0.05, 0.15);
        syncSwimAttributes(knobGeo, torsoLength, 0);
        const knobMesh = new THREE.Mesh(knobGeo, bodyMat);
        knobMesh.name = `humpback-tubercle-${side > 0 ? 'L' : 'R'}-${i}`;
        content.add(knobMesh);
      }
    }
  }

  // 3. Arctic Narwhal iconic spiraled ivory 3D unicorn tusk!
  if (isNarwhal) {
    const { material: tuskMat, uniforms: tuskUniforms } = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode: 'cetacean',
      isFin: false,
      useSpeciesTexture: false,
      color: '#fef9e7',
      bodyLength: torsoLength,
      swimAmp,
      swimFreq,
      roughness: 0.20,
      metalness: 0.10,
      clearcoat: 0.92,
      clearcoatRoughness: 0.10,
      rimColor: '#fde68a',
      rimStrength: 0.55,
      sssColor: '#fef08a',
      sssStrength: 0.25,
      causticsIntensity: 0.32,
    });
    uniformsList.push(tuskUniforms);

    const tuskGeo = createSpiraledTuskGeometry(
      halfLen - 0.05,
      0.018,
      0.014, // Authentic subtle left-canine offset
      0.78,
      0.034,
      0.0035,
      4.8,
      48,
      20,
    );
    syncSwimAttributes(tuskGeo, torsoLength, 0);
    const tuskMesh = new THREE.Mesh(tuskGeo, tuskMat);
    tuskMesh.name = 'narwhal-ivory-tusk';
    content.add(tuskMesh);
  }

  // -------------------------------------------------------------------------
  // C. Species-Accurate Dorsal Fin (Tiny rear falcate for Blue Whale, Towering Sword for Orca,
  //    Curved Falcate for Dolphin, Humped Stub for Humpback, Ridge-only for Beluga/Narwhal!)
  // -------------------------------------------------------------------------
  if (!isBeluga && !isNarwhal) {
    let dFrontU: number;
    let dBackU: number;
    let dHeight: number;
    let dSweepX: number;
    let dBaseThick: number;

    if (isOrca) {
      // Towering iconic straight-sword male Orca dorsal fin right ahead of misty saddle patch (u=0.44..0.60)
      dFrontU = 0.34;
      dBackU = 0.48;
      dHeight = 0.62;
      dSweepX = -0.14;
      dBaseThick = 0.036;
    } else if (isDolphin) {
      // Graceful curved falcate mid-back dolphin dorsal fin
      dFrontU = 0.42;
      dBackU = 0.58;
      dHeight = 0.38;
      dSweepX = -0.22;
      dBaseThick = 0.024;
    } else if (isHumpback) {
      // Authentic low thick curved stub dorsal atop the rear hump
      dFrontU = 0.63;
      dBackU = 0.75;
      dHeight = 0.24;
      dSweepX = -0.15;
      dBaseThick = 0.028;
    } else {
      // Blue Whale: authentic tiny, delicate falcate dorsal fin set far back at u ≈ 0.74!
      dFrontU = 0.71;
      dBackU = 0.79;
      dHeight = 0.175;
      dSweepX = -0.11;
      dBaseThick = 0.020;
    }

    const dfX = halfLen - dFrontU * torsoLength;
    const dbX = halfLen - dBackU * torsoLength;
    const dmX = (dfX + dbX) * 0.5;
    const dRootY0 = dorsalY(dFrontU) * 0.78;
    const dRootY1 = dorsalY(dBackU) * 0.78;

    const dorsalFinGeo = createCurvedFinGeometry({
      rootCurve: [
        [dfX, dRootY0, 0],
        [dmX, (dRootY0 + dRootY1) * 0.5 + 0.01, 0],
        [dbX, dRootY1, 0],
      ],
      outerCurve: isOrca
        ? [
            [dfX - 0.05, dRootY0 + (dHeight - dRootY0) * 0.55, 0],
            [dfX + dSweepX, dHeight, 0],
            [dfX + dSweepX - 0.06, dHeight * 0.96, 0],
            [dbX + 0.02, dRootY1 + (dHeight - dRootY1) * 0.48, 0],
            [dbX - 0.02, dRootY1 + 0.01, 0],
          ]
        : [
            [dfX - 0.06, dRootY0 + (dHeight - dRootY0) * 0.64, 0],
            [dfX + dSweepX, dHeight, 0],
            [dfX + dSweepX - 0.04, dHeight * 0.92, 0],
            [dbX + 0.02, dRootY1 + (dHeight - dRootY1) * 0.42, 0],
            [dbX - 0.03, dRootY1 + 0.008, 0],
          ],
      subdivisionsU: 12,
      subdivisionsV: 20,
      baseThickness: dBaseThick,
      tipThickness: 0.005,
      flexWeight: 0.35,
      sideSign: 0,
      bodyLength: torsoLength,
    });
    syncSwimAttributes(dorsalFinGeo, torsoLength, (_x, _y, _z, f) => f * 0.3);
    const dorsalFinMesh = new THREE.Mesh(dorsalFinGeo, flukeFinMat);
    dorsalFinMesh.name = 'whale-dorsal-fin';
    content.add(dorsalFinMesh);
  }

  // -------------------------------------------------------------------------
  // D. Sculpted Swept Pectoral Flippers (Extra-Long Knobby Wings for Humpback!)
  // -------------------------------------------------------------------------
  const pecU = isHumpback ? 0.32 : isBlueWhale ? 0.33 : isOrca ? 0.28 : isDolphin ? 0.32 : 0.29;
  const pecX = halfLen - pecU * torsoLength;
  const pecY = -ventralY(pecU) * 0.54;
  const pecZ = halfWidthZ(pecU) * 0.78;
  const pecSpan = isHumpback
    ? 0.78 // Iconic extra-long humpback wing flippers!
    : isBlueWhale
      ? 0.48
      : isOrca
        ? 0.42
        : isDolphin
          ? 0.36
          : 0.30; // Rounded Arctic paddle flippers (Beluga/Narwhal)

  const flipperPivots: { group: THREE.Group; side: 1 | -1 }[] = [];
  for (const side of [1, -1] as const) {
    const pivot = new THREE.Group();
    pivot.name = side > 0 ? 'whale-flipper-pivot-left' : 'whale-flipper-pivot-right';
    pivot.position.set(pecX, pecY, side * pecZ);

    const flipGeo = createWingSurfaceGeometry({
      mode: side > 0 ? 'single-left' : 'single-right',
      halfSpan: pecSpan,
      leadingEdgeX: (s) => {
        if (isHumpback) {
          // Iconic scalloped leading-edge hydrodynamic tubercles along extra-long wing flipper!
          const bumps = 0.020 * Math.pow(Math.abs(Math.sin(s * Math.PI * 5.5)), 0.7) * Math.sin(s * Math.PI);
          return 0.11 - 0.34 * Math.pow(s, 1.25) + bumps;
        }
        if (isOrca || isBeluga || isNarwhal) {
          // Broad rounded ovoid paddle flipper
          return 0.11 * Math.sin(Math.pow(1 - s, 0.65) * Math.PI * 0.65) - 0.16 * s;
        }
        // Long sleek narrow swept flipper (Blue Whale / Bottlenose Dolphin)
        return 0.10 - 0.30 * Math.pow(s, 1.32);
      },
      trailingEdgeX: (s) => {
        if (isHumpback) {
          return -0.10 - 0.22 * Math.pow(s, 1.45) + 0.03 * Math.sin(s * Math.PI);
        }
        if (isOrca || isBeluga || isNarwhal) {
          return -0.13 - 0.07 * s - 0.04 * Math.sin(s * Math.PI);
        }
        return -0.09 - 0.20 * Math.pow(s, 1.5) + 0.03 * Math.sin(s * Math.PI);
      },
      thickness: (s) => (isHumpback ? 0.030 : 0.026) * Math.pow(1 - s, 1.2) + 0.005,
      camberY: (s, c) => {
        // Gentle downward dihedral glide (slightly upturned tips on Beluga!)
        const dihedral = isBeluga ? -0.05 * s + 0.04 * Math.pow(s, 2.2) : -0.09 * s - 0.03 * Math.pow(s, 2);
        return dihedral + 0.012 * Math.sin(c * Math.PI);
      },
      segmentsSpan: isHumpback ? 28 : 18,
      segmentsChord: 14,
    });
    const flipMesh = new THREE.Mesh(flipGeo, flipperMat);
    pivot.add(flipMesh);
    content.add(pivot);
    flipperPivots.push({ group: pivot, side });
  }

  // -------------------------------------------------------------------------
  // E. Wide Sculpted Horizontal 3D Tail Flukes (with Crescent Trailing Edge & Central V-Notch!)
  // -------------------------------------------------------------------------
  const flukeHalfSpan = isBlueWhale
    ? 0.48
    : isHumpback
      ? 0.50
      : isOrca
        ? 0.44
        : isDolphin
          ? 0.36
          : 0.38;
  const flukeStartX = -halfLen + 0.06;

  const flukeLeadingX = (s: number): number => {
    // Smooth swept-back cetacean fluke leading edge
    return flukeStartX - 0.28 * Math.pow(s, 1.32) + 0.02 * Math.sin(s * Math.PI);
  };
  const flukeTrailingX = (s: number): number => {
    // Graceful crescent trailing edge + authentic sharp median V-notch at z = 0!
    const vNotch = 0.088 * Math.exp(-Math.pow(s / 0.11, 2));
    const humpScallop = isHumpback ? 0.014 * Math.sin(s * Math.PI * 6) * smoothstep(0.12, 0.9, s) : 0;
    const belugaHeart = isBeluga ? -0.045 * Math.sin(s * Math.PI) : 0;
    const crescent = -0.26 - 0.10 * Math.pow(s, 2.0) + 0.045 * Math.sin(s * Math.PI);
    return Math.min(flukeLeadingX(s) - 0.035, flukeStartX + crescent + vNotch + humpScallop + belugaHeart);
  };

  const flukeGeo = createWingSurfaceGeometry({
    mode: 'bilateral',
    halfSpan: flukeHalfSpan,
    leadingEdgeX: flukeLeadingX,
    trailingEdgeX: flukeTrailingX,
    thickness: (s) => 0.032 * Math.exp(-Math.pow(s / 0.24, 2)) + 0.015 * Math.pow(1 - s, 1.25) + 0.0035,
    camberY: (s, c) => 0.010 * Math.sin(c * Math.PI) - 0.012 * Math.pow(s, 2.0),
    segmentsSpan: 28,
    segmentsChord: 18,
  });

  // Remap bilateral fluke UVs to fin space (u = center->tip, v = leading->trailing)
  remapBilateralWingToFinUVs(flukeGeo, flukeHalfSpan, flukeStartX, flukeStartX - 0.40);
  // CRITICAL: Sync `aSpineT` to exact torso longitudinal X & `aFinFlex` to trailing chord flex
  // so flukes weld 100% seamlessly to the peduncle and whip smoothly up/down in `cetacean` mode!
  syncSwimAttributes(flukeGeo, torsoLength, (x, _y, z) => {
    const chordFlex = clamp((flukeStartX - x) / 0.36, 0, 1);
    const tipFlex = clamp(Math.abs(z) / Math.max(flukeHalfSpan, 0.05), 0, 1);
    return clamp(chordFlex * 0.72 + Math.pow(tipFlex, 1.5) * 0.32, 0, 1.05);
  });

  const flukeMesh = new THREE.Mesh(flukeGeo, flukeFinMat);
  flukeMesh.name = 'whale-tail-flukes';
  content.add(flukeMesh);

  // -------------------------------------------------------------------------
  // F. Species-Accurate Anatomical Cetacean Eyes (Seated Flush on Exact Skull Surface!)
  // -------------------------------------------------------------------------
  const eyeU = isBlueWhale
    ? 0.23
    : isHumpback
      ? 0.23
      : isOrca
        ? 0.132 // Positioned right in front of Orca's iconic snow-white post-ocular eye patch!
        : isDolphin
          ? 0.19
          : isBeluga
            ? 0.16
            : 0.17;
  const eyeX = halfLen - eyeU * torsoLength;
  const eyeY = isBlueWhale || isHumpback
    ? -0.022
    : isOrca
      ? -0.018
      : isDolphin
        ? 0.005
        : -0.008;
  const eyeRadius = isBlueWhale || isHumpback ? 0.022 : isBeluga || isDolphin ? 0.026 : 0.024;
  const eyeZ = sampleSurfaceZAt(bodyGeo, eyeX, eyeY, halfWidthZ(eyeU) * 0.92) - eyeRadius * 0.26;
  const irisColor = isOrca || isBeluga
    ? '#0f172a'
    : isBlueWhale
      ? '#1e3a5f'
      : species.traits?.eyeColor ?? '#1e293b';

  const eyePair = createAnatomicalEyePair({
    x: eyeX,
    y: eyeY,
    z: eyeZ,
    radius: eyeRadius,
    irisColor,
    yawOffset: 0.16,
  });
  content.add(eyePair);

  return {
    group: root,
    species,
    hitRadiusScale: isBlueWhale || isHumpback ? 1.16 : 1.08,
    update(params: Fish3DUpdateParams) {
      for (const u of uniformsList) {
        updateUnderwaterUniforms(u, params);
      }
      // Keep anatomical eyes locked onto the head during vertical fluke strokes & turns
      const eyeOff = evalCetaceanOffset(eyeX, torsoLength, swimAmp, swimFreq, params);
      eyePair.position.y = eyeOff.dy;
      eyePair.position.z = eyeOff.dz;

      // Graceful slow oceanic pectoral flipper rowing & turn banking synced to shoulder socket
      const pecOff = evalCetaceanOffset(pecX, torsoLength, swimAmp, swimFreq, params);
      const stroke = Math.sin(params.phase * 0.65 - 0.4);
      const bank = clamp(params.turnBend, -1, 1);
      const strokeAmp = isHumpback ? 0.13 : isDolphin ? 0.09 : 0.075;

      for (const { group, side } of flipperPivots) {
        group.position.y = pecY + pecOff.dy;
        group.position.z = side * pecZ + pecOff.dz;
        group.rotation.x = side * (stroke * strokeAmp - bank * 0.12);
        group.rotation.y = side * (-0.06 + stroke * 0.04);
      }
    },
    dispose() {
      disposeOwnedResources(root);
    },
  };
};
