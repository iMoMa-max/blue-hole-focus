/**
 * 3D Abyssal Oddities & Prehistoric Legends Sculpted Builders for Blue Hole Focus.
 *
 * Exports 3 museum-grade `Fish3DBuilderFn` archetypes covering 7 iconic species:
 * 1. `buildBarreleye3D`   — `barreleye` (透明脑·桶眼鱼 — crystal glass forehead dome + twin glowing emerald barrel eyes!)
 * 2. `buildBlobfish3D`    — `blobfish` (委屈萌水滴鱼), `red-lipped-batfish` (红唇蝙蝠鱼), `stargazer` (蓝电青瞻星鱼)
 * 3. `buildPrehistoric3D` — `coelacanth` (活化石腔棘鱼), `dunkleosteus` (远古铁甲邓氏鱼), `anomalocaris` (寒武霸主·奇虾)
 *
 * Coordinate & UV Convention (matching `geometryUtils.ts`, `underwaterMaterial.ts`, `textureGenerator.ts`):
 * - Local space: +X Forward (snout), -X Backward (tail), +Y Dorsal (up), -Y Ventral (down), ±Z Lateral.
 * - Centered near (0, 0, 0) with canonical total span ≈ 2.0–2.2 local units.
 * - All CanvasTextures use `flipY = false` (UV `v = 0` dorsal -> `v = 1` ventral).
 * - Null-texture safe (works cleanly in headless Vitest Node mode when `albedoMap === null`).
 * - Disposal strictly disposes only instance-owned geometries & materials — NEVER `textures.dispose()`.
 */

import * as THREE from 'three';
import type { FishSpecies } from '../../fishCatalog';
import {
  createAnatomicalEyePair,
  createCurvedFinGeometry,
  createLoftedBodyGeometry,
  createTaperedTubeGeometry,
  sanitizeBufferGeometry,
} from '../geometryUtils';
import type {
  Fish3DBuilderFn,
  Fish3DInstance,
  Fish3DUpdateParams,
  LoftProfile,
  SpeciesThreeTextures,
  SwimMode,
  UnderwaterUniforms,
} from '../types';
import {
  createBioluminescentGlowMaterial,
  createGlassCorneaMaterial,
  createUnderwaterFishMaterial,
  updateUnderwaterUniforms,
} from '../underwaterMaterial';

// ============================================================================
// Shared Math, Geometry Attribute, Merge & Safe Disposal Helpers
// ============================================================================

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Ensures explicit `aSpineT` and `aFinFlex` BufferAttributes exist on any BufferGeometry
 * so GPU underwater vertex shaders deform consistently across WebGL / Metal backends.
 */
function ensureUnderwaterAttributes(
  geometry: THREE.BufferGeometry,
  spineTFn?: (x: number, y: number, z: number, u: number, v: number) => number,
  finFlexFn?: (x: number, y: number, z: number, u: number, v: number) => number,
): THREE.BufferGeometry {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return geometry;
  const count = posAttr.count;
  const uvAttr = geometry.getAttribute('uv');

  if (spineTFn || !geometry.getAttribute('aSpineT')) {
    const spineArr = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = uvAttr ? uvAttr.getX(i) : 0;
      const v = uvAttr ? uvAttr.getY(i) : 0;
      spineArr[i] = spineTFn
        ? spineTFn(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i), u, v)
        : 0;
    }
    geometry.setAttribute('aSpineT', new THREE.BufferAttribute(spineArr, 1));
  }

  if (finFlexFn || !geometry.getAttribute('aFinFlex')) {
    const flexArr = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = uvAttr ? uvAttr.getX(i) : 0;
      const v = uvAttr ? uvAttr.getY(i) : 0;
      flexArr[i] = finFlexFn
        ? finFlexFn(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i), u, v)
        : 0;
    }
    geometry.setAttribute('aFinFlex', new THREE.BufferAttribute(flexArr, 1));
  }

  return geometry;
}

/**
 * Aligns a BufferGeometry's `aSpineT` to full-body longitudinal coordinates so
 * attached plates, ridges, stalks, or median fins bend in lockstep with the body wave.
 */
function alignSpineWeightsToBody(
  geometry: THREE.BufferGeometry,
  bodyLength: number,
  frontX = bodyLength * 0.5,
  finFlexOverride?: number,
): THREE.BufferGeometry {
  const invLen = 1 / Math.max(bodyLength, 0.05);
  return ensureUnderwaterAttributes(
    geometry,
    (x) => clamp((frontX - x) * invLen, 0.001, 1.55),
    finFlexOverride !== undefined ? () => finFlexOverride : undefined,
  );
}

/**
 * Remaps UV.u of a lofted sub-body linearly into `[uStart, uEnd]` so sub-sections
 * sample their exact anatomical region of the species 512x512 CanvasTexture.
 */
function remapGeometryUvU(
  geometry: THREE.BufferGeometry,
  uStart: number,
  uEnd: number,
): THREE.BufferGeometry {
  const uv = geometry.getAttribute('uv');
  if (!uv) return geometry;
  for (let i = 0; i < uv.count; i++) {
    uv.setX(i, clamp(lerp(uStart, uEnd, uv.getX(i)), 0, 1));
  }
  uv.needsUpdate = true;
  return geometry;
}

/**
 * Projects body-space planar/flank UVs onto sculpted auxiliary plates (e.g. Dunkleosteus armor)
 * so species albedo and bump textures wrap naturally across 3D protruding shields.
 */
function projectBodyFlankUvs(
  geometry: THREE.BufferGeometry,
  frontX: number,
  bodyLength: number,
  maxHalfHeight: number,
): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position');
  if (!pos) return geometry;
  const uvs = new Float32Array(pos.count * 2);
  const invLen = 1 / Math.max(bodyLength, 0.05);
  const invH = 1 / Math.max(maxHalfHeight, 0.05);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const u = clamp((frontX - x) * invLen, 0, 1);
    const v = clamp(0.5 - y * invH * 0.48, 0.02, 0.98);
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geometry;
}

/**
 * Merges multiple BufferGeometries (position, normal, uv, aSpineT, aFinFlex, index)
 * into a single lean draw-call geometry and disposes source fragments cleanly.
 */
function mergeBufferGeometries(
  parts: THREE.BufferGeometry[],
  disposeSources = true,
): THREE.BufferGeometry {
  if (parts.length === 0) {
    return ensureUnderwaterAttributes(new THREE.BufferGeometry());
  }

  let totalVerts = 0;
  let totalIndices = 0;

  for (const geo of parts) {
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    ensureUnderwaterAttributes(geo);
    const pos = geo.getAttribute('position');
    if (!pos) continue;
    totalVerts += pos.count;
    const idx = geo.getIndex();
    totalIndices += idx ? idx.count : pos.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const spineTs = new Float32Array(totalVerts);
  const finFlexes = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);

  let vertOffset = 0;
  let idxOffset = 0;

  for (const geo of parts) {
    const pos = geo.getAttribute('position');
    if (!pos) continue;
    const norm = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    const sp = geo.getAttribute('aSpineT');
    const fl = geo.getAttribute('aFinFlex');
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const v3 = (vertOffset + i) * 3;
      const v2 = (vertOffset + i) * 2;
      positions[v3] = pos.getX(i);
      positions[v3 + 1] = pos.getY(i);
      positions[v3 + 2] = pos.getZ(i);

      normals[v3] = norm ? norm.getX(i) : 0;
      normals[v3 + 1] = norm ? norm.getY(i) : 1;
      normals[v3 + 2] = norm ? norm.getZ(i) : 0;

      uvs[v2] = uv ? uv.getX(i) : 0;
      uvs[v2 + 1] = uv ? uv.getY(i) : 0;

      spineTs[vertOffset + i] = sp ? sp.getX(i) : 0;
      finFlexes[vertOffset + i] = fl ? fl.getX(i) : 0;
    }

    const idx = geo.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices[idxOffset + i] = idx.getX(i) + vertOffset;
      }
      idxOffset += idx.count;
    } else {
      for (let i = 0; i < count; i++) {
        indices[idxOffset + i] = vertOffset + i;
      }
      idxOffset += count;
    }

    vertOffset += count;
    if (disposeSources) {
      geo.dispose();
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('aSpineT', new THREE.BufferAttribute(spineTs, 1));
  merged.setAttribute('aFinFlex', new THREE.BufferAttribute(finFlexes, 1));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return sanitizeBufferGeometry(merged);
}

/**
 * Safely disposes all instance-owned geometries and materials under `root`.
 * NEVER calls `textures.dispose()` because textures belong to the shared species cache.
 */
function disposeInstanceResources(
  root: THREE.Object3D,
  extraGeos: THREE.BufferGeometry[] = [],
  extraMats: THREE.Material[] = [],
): void {
  const geometries = new Set<THREE.BufferGeometry>(extraGeos);
  const materials = new Set<THREE.Material>(extraMats);

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) materials.add(m);
      } else if (obj.material) {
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

/**
 * Creates a smooth curved 3D beveled armor plate / shield surface over a dorsal or lateral patch.
 * Builds a closed thick shell (outer face + recessed inner face + sealed beveled rims) so
 * prehistoric bony plates catch realistic specular rim highlights from every angle.
 */
function createCurvedArmorPlateGeometry(spec: {
  xStart: number;
  xEnd: number;
  widthFn: (u: number) => number;
  yCenterFn: (u: number) => number;
  archFn: (u: number, w: number) => number;
  thicknessFn?: (u: number, w: number) => number;
  segU?: number;
  segW?: number;
  side?: 'dorsal' | 'left' | 'right';
}): THREE.BufferGeometry {
  const segU = Math.max(4, spec.segU ?? 14);
  const segW = Math.max(4, spec.segW ?? 12);
  const side = spec.side ?? 'dorsal';
  const rows = segU + 1;
  const cols = segW + 1;
  const faceCount = rows * cols;
  const totalVerts = faceCount * 2;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  for (let iu = 0; iu < rows; iu++) {
    const u = iu / segU;
    const x = lerp(spec.xStart, spec.xEnd, u);
    const halfSpan = spec.widthFn(u);
    const yBase = spec.yCenterFn(u);

    for (let iw = 0; iw < cols; iw++) {
      const wNorm = iw / segW; // 0..1
      const wSigned = wNorm * 2 - 1; // -1..+1
      const edgeBevel = Math.pow(
        Math.sin(clamp(u, 0.001, 0.999) * Math.PI) * Math.sin(clamp(wNorm, 0.001, 0.999) * Math.PI),
        0.22,
      );
      const thick = (spec.thicknessFn ? spec.thicknessFn(u, wSigned) : 0.026) * (0.28 + 0.72 * edgeBevel);
      const arch = spec.archFn(u, wSigned);

      let ox = x;
      let oy = yBase;
      let oz = 0;
      let nx = 0;
      let ny = 1;
      let nz = 0;

      if (side === 'dorsal') {
        const ang = wSigned * Math.PI * 0.44;
        oz = wSigned * halfSpan;
        oy = yBase + arch;
        nx = 0;
        ny = Math.cos(ang);
        nz = Math.sin(ang);
      } else {
        const sgn = side === 'left' ? 1 : -1;
        oy = yBase + wSigned * halfSpan;
        oz = sgn * arch;
        const ang = wSigned * 0.45;
        nx = 0;
        ny = Math.sin(ang);
        nz = sgn * Math.cos(ang);
      }

      const k = iu * cols + iw;
      // Outer surface
      positions[k * 3] = ox + nx * thick * 0.5;
      positions[k * 3 + 1] = oy + ny * thick * 0.5;
      positions[k * 3 + 2] = oz + nz * thick * 0.5;
      uvs[k * 2] = u;
      uvs[k * 2 + 1] = wNorm;

      // Inner surface
      const b = faceCount + k;
      positions[b * 3] = ox - nx * thick * 0.5;
      positions[b * 3 + 1] = oy - ny * thick * 0.5;
      positions[b * 3 + 2] = oz - nz * thick * 0.5;
      uvs[b * 2] = u;
      uvs[b * 2 + 1] = wNorm;
    }
  }

  const indices: number[] = [];
  const flipWinding = side === 'left';

  for (let iu = 0; iu < segU; iu++) {
    for (let iw = 0; iw < segW; iw++) {
      const a = iu * cols + iw;
      const b = (iu + 1) * cols + iw;
      const c = (iu + 1) * cols + (iw + 1);
      const d = iu * cols + (iw + 1);

      if (!flipWinding) {
        indices.push(a, b, d, b, c, d);
        indices.push(faceCount + a, faceCount + d, faceCount + b);
        indices.push(faceCount + b, faceCount + d, faceCount + c);
      } else {
        indices.push(a, d, b, b, d, c);
        indices.push(faceCount + a, faceCount + b, faceCount + d);
        indices.push(faceCount + b, faceCount + c, faceCount + d);
      }
    }
  }

  // Seal perimeter bevel edges
  const addRim = (t0: number, t1: number, b0: number, b1: number, flip: boolean) => {
    if (!flip) {
      indices.push(t0, b0, t1, t1, b0, b1);
    } else {
      indices.push(t0, t1, b0, t1, b1, b0);
    }
  };
  for (let iw = 0; iw < segW; iw++) {
    addRim(iw, iw + 1, faceCount + iw, faceCount + iw + 1, flipWinding);
    const r = segU * cols + iw;
    addRim(r, r + 1, faceCount + r, faceCount + r + 1, !flipWinding);
  }
  for (let iu = 0; iu < segU; iu++) {
    const l0 = iu * cols;
    const l1 = (iu + 1) * cols;
    addRim(l0, l1, faceCount + l0, faceCount + l1, !flipWinding);
    const r0 = iu * cols + segW;
    const r1 = (iu + 1) * cols + segW;
    addRim(r0, r1, faceCount + r0, faceCount + r1, flipWinding);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return sanitizeBufferGeometry(ensureUnderwaterAttributes(geo));
}

// ============================================================================
// 1. BARRELEYE BUILDER (`barreleye` — 透明脑·桶眼鱼)
// ============================================================================

export const buildBarreleye3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const totalBodyLength = 1.66; // Snout at +0.88 -> caudal peduncle at -0.78; tail reaches -1.06
  const frontX = 0.88;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = totalBodyLength * 0.056;
  const swimFreq = 4.6;

  // --- Materials ---
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength: totalBodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#1e293b',
    roughness: 0.46,
    metalness: 0.12,
    clearcoat: 0.52,
    clearcoatRoughness: 0.26,
    bumpScale: 0.032,
    rimColor: '#38bdf8',
    rimStrength: 0.34,
    sssColor: '#0f172a',
    sssStrength: 0.06,
    causticsIntensity: 0.20,
  });

  // Crystal-clear transparent 3D glass forehead dome with delicate cyan Fresnel rim
  const glassDomeMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength: totalBodyLength,
    swimAmp,
    swimFreq,
    useSpeciesTexture: false,
    color: '#cffafe',
    roughness: 0.05,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.FrontSide,
    rimColor: '#67e8f9',
    rimStrength: 0.74,
    sssColor: '#a5f3fc',
    sssStrength: 0.20,
    causticsIntensity: 0.26,
  });

  // Translucent pale-grey deep-sea stabilizing paddle fins & forked tail
  const medianFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength: totalBodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#cbd5e1',
    opacity: 0.68,
    transparent: true,
    depthWrite: false,
    roughness: 0.26,
    metalness: 0.04,
    clearcoat: 0.68,
    rimColor: '#a5f3fc',
    rimStrength: 0.52,
    sssColor: '#bae6fd',
    sssStrength: 0.62,
  });

  const pairedFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength: totalBodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#cbd5e1',
    opacity: 0.66,
    transparent: true,
    depthWrite: false,
    roughness: 0.26,
    metalness: 0.04,
    clearcoat: 0.68,
    rimColor: '#a5f3fc',
    rimStrength: 0.54,
    sssColor: '#bae6fd',
    sssStrength: 0.66,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    glassDomeMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // --- 1. Velvety Dark Charcoal-Navy Rear Torso (u = 0.26..1.0, x from +0.42 back to -0.78) ---
  // Smoothly rounds down to zero at u=0 behind the barrel eyes (no abrupt vertical bulkhead cap!)
  const rearTorsoLength = 1.20;
  const rearTorsoCenterX = -0.18; // spans [+0.42, -0.78]
  const rearTorsoProfile: LoftProfile = {
    length: rearTorsoLength,
    segmentsLength: 46,
    segmentsRadial: 32,
    dorsalY: (u) => {
      if (u <= 1e-4) return 0;
      const frontRound = Math.pow(clamp(u / 0.22, 0, 1), 0.56);
      const hump = 0.278 * Math.pow(Math.max(0.001, 1 - u * 0.84), 0.72) * frontRound;
      const peduncle = 0.072 * smoothstep(0.66, 1.0, u);
      return Math.max(0.068 * frontRound, hump + peduncle * 0.45);
    },
    ventralY: (u) => {
      if (u <= 1e-4) return 0;
      const frontRound = Math.pow(clamp(u / 0.18, 0, 1), 0.52);
      const belly = 0.258 * Math.pow(Math.max(0.001, 1 - u * 0.85), 0.76) * frontRound;
      const peduncle = 0.068 * smoothstep(0.66, 1.0, u);
      return Math.max(0.064 * frontRound, belly + peduncle * 0.45);
    },
    halfWidthZ: (u) => {
      if (u <= 1e-4) return 0;
      const frontRound = Math.pow(clamp(u / 0.20, 0, 1), 0.54);
      const width = 0.236 * Math.pow(Math.max(0.001, 1 - u * 0.88), 0.82) * frontRound;
      return Math.max(0.044 * frontRound, width);
    },
    superPower: (u) => lerp(2.12, 1.82, u),
    spineCurveY: (u) => lerp(-0.045, 0.0, smoothstep(0.0, 0.24, u)) + 0.012 * Math.sin(u * Math.PI),
    operculumFlare: {
      u: 0.14,
      width: 0.07,
      amount: 0.020,
    },
  };

  const rearTorsoGeo = createLoftedBodyGeometry(rearTorsoProfile);
  rearTorsoGeo.translate(rearTorsoCenterX, 0, 0);
  remapGeometryUvU(rearTorsoGeo, 0.28, 1.0);
  alignSpineWeightsToBody(rearTorsoGeo, totalBodyLength, frontX);
  const rearTorsoMesh = new THREE.Mesh(rearTorsoGeo, bodyMatRes.material);
  rearTorsoMesh.name = 'barreleye-rear-torso';
  rearTorsoMesh.renderOrder = 1;
  group.add(rearTorsoMesh);

  // --- 2. Velvety Lower Head Floor / Chin Shelf (underneath the crystal forehead dome) ---
  // Leaves the upper half of the anterior head (y > -0.04) completely unobstructed for the barrel eyes!
  const chinFloorProfile: LoftProfile = {
    length: 0.62,
    segmentsLength: 24,
    segmentsRadial: 24,
    dorsalY: (u) => {
      // Gently concave/flat optical floor under the twin barrel eyes
      const snoutSlope = smoothstep(0.0, 0.22, u);
      return 0.055 * snoutSlope + 0.045 * smoothstep(0.65, 1.0, u);
    },
    ventralY: (u) => {
      const snout = Math.pow(clamp(u / 0.28, 0, 1), 0.56);
      return Math.max(0.024, (0.145 + 0.065 * smoothstep(0.45, 1.0, u)) * snout);
    },
    halfWidthZ: (u) => {
      const snout = Math.pow(clamp(u / 0.24, 0, 1), 0.52);
      return Math.max(0.032, (0.155 + 0.08 * smoothstep(0.25, 1.0, u)) * snout);
    },
    superPower: () => 2.35,
    spineCurveY: (u) => lerp(-0.075, -0.055, u),
    mouthIndent: {
      uMax: 0.22,
      depth: 0.045,
      yOffset: 0.005,
    },
  };

  const chinFloorGeo = createLoftedBodyGeometry(chinFloorProfile);
  chinFloorGeo.translate(0.56, 0, 0); // spans [+0.87, +0.25]
  remapGeometryUvU(chinFloorGeo, 0.0, 0.34);
  alignSpineWeightsToBody(chinFloorGeo, totalBodyLength, frontX);
  const chinFloorMesh = new THREE.Mesh(chinFloorGeo, bodyMatRes.material);
  chinFloorMesh.name = 'barreleye-chin-floor';
  chinFloorMesh.renderOrder = 1;
  group.add(chinFloorMesh);

  // Subtle snout mouth rim + TWO TINY DARK NOSTRIL PITS (famously mistaken for eyes!)
  const snoutDetailMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#090d16'),
    roughness: 0.35,
    metalness: 0.12,
    clearcoat: 0.6,
  });
  const nostrilRosetteMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#334155'),
    roughness: 0.45,
    metalness: 0.15,
    clearcoat: 0.5,
  });

  const nostrilGroup = new THREE.Group();
  nostrilGroup.name = 'barreleye-snout-nostrils';
  for (const sgn of [-1, 1] as const) {
    const pit = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), snoutDetailMat);
    pit.position.set(0.805, -0.018, sgn * 0.068);
    pit.scale.set(0.75, 0.9, 0.85);
    pit.renderOrder = 2;
    nostrilGroup.add(pit);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 8, 16), nostrilRosetteMat);
    ring.position.set(0.808, -0.018, sgn * 0.068);
    ring.rotation.y = sgn > 0 ? 0.55 : -0.55;
    ring.renderOrder = 2;
    nostrilGroup.add(ring);
  }
  // Delicate front snout mouth crease
  const mouthCreaseGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.82, -0.072, -0.062),
      new THREE.Vector3(0.862, -0.056, 0),
      new THREE.Vector3(0.82, -0.072, 0.062),
    ],
    (t) => 0.011 + 0.004 * Math.sin(t * Math.PI),
    12,
    8,
    true,
  );
  const mouthMesh = new THREE.Mesh(mouthCreaseGeo, snoutDetailMat);
  mouthMesh.renderOrder = 2;
  nostrilGroup.add(mouthMesh);
  group.add(nostrilGroup);

  // --- 3. TWIN GLOWING EMERALD-GREEN UPWARD-POINTING TUBULAR BARREL EYES (INSIDE DOME!) ---
  const barrelEyeRig = new THREE.Group();
  barrelEyeRig.name = 'barreleye-tubular-eyes-rig';
  barrelEyeRig.position.set(0.54, 0.01, 0);
  group.add(barrelEyeRig);

  const barrelBaseMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0f2922'),
    emissive: new THREE.Color('#065f46'),
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.35,
    clearcoat: 0.8,
  });

  const barrelTubeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#10b981'),
    emissive: new THREE.Color('#059669'),
    emissiveIntensity: 0.72,
    roughness: 0.16,
    metalness: 0.22,
    clearcoat: 0.92,
    transparent: true,
    opacity: 0.9,
  });

  const barrelLensMat = createBioluminescentGlowMaterial('#34d399', 1.95);
  const barrelCoreMat = createBioluminescentGlowMaterial('#a7f3d0', 2.45);
  const barrelCorneaMat = createGlassCorneaMaterial();

  const baseCupGeo = new THREE.CylinderGeometry(0.064, 0.052, 0.058, 22);
  const tubeShaftGeo = new THREE.CylinderGeometry(0.066, 0.070, 0.145, 24, 1, false);
  const collarRingGeo = new THREE.TorusGeometry(0.067, 0.009, 10, 24);
  collarRingGeo.rotateX(Math.PI / 2);
  const lensDomeGeo = new THREE.SphereGeometry(0.066, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const lensCoreGeo = new THREE.SphereGeometry(0.044, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const lensCapGlassGeo = new THREE.SphereGeometry(0.072, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.58);

  const eyeTilters: THREE.Group[] = [];
  for (const sgn of [-1, 1] as const) {
    const singleEye = new THREE.Group();
    singleEye.name = sgn > 0 ? 'barrel-eye-left' : 'barrel-eye-right';
    singleEye.position.set(0, 0, sgn * 0.095);
    // Slight natural outward cant (0.08 rad) so both glowing emerald domes read distinctly from 3/4 view
    singleEye.rotation.x = sgn * 0.08;

    const cup = new THREE.Mesh(baseCupGeo, barrelBaseMat);
    cup.position.y = 0.015;
    cup.renderOrder = 2;
    singleEye.add(cup);

    const shaft = new THREE.Mesh(tubeShaftGeo, barrelTubeMat);
    shaft.position.y = 0.11;
    shaft.renderOrder = 2;
    singleEye.add(shaft);

    const collar = new THREE.Mesh(collarRingGeo, barrelBaseMat);
    collar.position.y = 0.18;
    collar.renderOrder = 2;
    singleEye.add(collar);

    const lens = new THREE.Mesh(lensDomeGeo, barrelLensMat);
    lens.position.y = 0.182;
    lens.scale.set(1, 0.78, 1);
    lens.renderOrder = 3;
    singleEye.add(lens);

    const core = new THREE.Mesh(lensCoreGeo, barrelCoreMat);
    core.position.y = 0.195;
    core.scale.set(1, 0.65, 1);
    core.renderOrder = 3;
    singleEye.add(core);

    const capGlass = new THREE.Mesh(lensCapGlassGeo, barrelCorneaMat);
    capGlass.position.y = 0.184;
    capGlass.scale.set(1, 0.84, 1);
    capGlass.renderOrder = 4;
    singleEye.add(capGlass);

    barrelEyeRig.add(singleEye);
    eyeTilters.push(singleEye);
  }

  // Subtle internal glowing optic-nerve strands connecting barrel eyes back toward brain cavity
  const nerveMat = createBioluminescentGlowMaterial('#14b8a6', 0.95);
  nerveMat.opacity = 0.55;
  for (const sgn of [-1, 1] as const) {
    const nerveGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.52, 0.01, sgn * 0.085),
        new THREE.Vector3(0.41, 0.055, sgn * 0.055),
        new THREE.Vector3(0.30, 0.06, sgn * 0.02),
      ],
      (t) => lerp(0.016, 0.008, t),
      12,
      8,
      true,
    );
    const nerveMesh = new THREE.Mesh(nerveGeo, nerveMat);
    nerveMesh.renderOrder = 2;
    group.add(nerveMesh);
  }

  // --- 4. CRYSTAL-CLEAR TRANSPARENT 3D GLASS FOREHEAD DOME ---
  // Smoothly arches from snout (+0.89) over the twin barrel eyes and tapers cleanly INSIDE
  // the velvety dark rear torso (+0.15) with zero flat rear glass wall or seam!
  const domeProfile: LoftProfile = {
    length: 0.74,
    segmentsLength: 36,
    segmentsRadial: 32,
    dorsalY: (u) => {
      if (u <= 1e-4 || u >= 1 - 1e-4) return 0;
      const lead = Math.pow(clamp(u / 0.24, 0, 1), 0.46);
      const trail = Math.pow(clamp((1 - u) / 0.24, 0, 1), 0.55);
      const arch = 0.345 * Math.sin(clamp(u * 0.82 + 0.08, 0, 1) * Math.PI);
      const shoulderMatch = 0.260 * smoothstep(0.48, 0.76, u);
      return Math.max(arch, shoulderMatch) * lead * trail;
    },
    ventralY: (u) => {
      if (u <= 1e-4 || u >= 1 - 1e-4) return 0;
      const lead = Math.pow(clamp(u / 0.22, 0, 1), 0.48);
      const trail = Math.pow(clamp((1 - u) / 0.24, 0, 1), 0.55);
      return (0.095 + 0.065 * smoothstep(0.35, 0.76, u)) * lead * trail;
    },
    halfWidthZ: (u) => {
      if (u <= 1e-4 || u >= 1 - 1e-4) return 0;
      const lead = Math.pow(clamp(u / 0.24, 0, 1), 0.48);
      const trail = Math.pow(clamp((1 - u) / 0.24, 0, 1), 0.55);
      const domeW = 0.245 * Math.sin(clamp(u * 0.76 + 0.14, 0, 1) * Math.PI);
      const shoulderW = 0.222 * smoothstep(0.48, 0.76, u);
      return Math.max(domeW, shoulderW) * lead * trail;
    },
    superPower: (u) => lerp(2.12, 2.22, u),
    spineCurveY: (u) => lerp(-0.015, 0.012, smoothstep(0.0, 0.75, u)),
  };

  const glassDomeGeo = createLoftedBodyGeometry(domeProfile);
  glassDomeGeo.translate(0.52, 0, 0); // spans [+0.89, +0.15]
  alignSpineWeightsToBody(glassDomeGeo, totalBodyLength, frontX);
  const glassDomeMesh = new THREE.Mesh(glassDomeGeo, glassDomeMatRes.material);
  glassDomeMesh.name = 'barreleye-glass-forehead-dome';
  glassDomeMesh.renderOrder = 6;
  group.add(glassDomeMesh);

  // Subtle emerald lateral-line photophore glints along the velvety dark flanks
  const photophoreParts: THREE.BufferGeometry[] = [];
  for (const sgn of [-1, 1] as const) {
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const px = lerp(0.18, -0.58, t);
      const py = lerp(-0.01, 0.0, t);
      const uRear = clamp((0.42 - px) / rearTorsoLength, 0, 1);
      const pz = sgn * (rearTorsoProfile.halfWidthZ(uRear) + 0.004);
      const dot = new THREE.SphereGeometry(0.011, 8, 8);
      dot.translate(px, py, pz);
      alignSpineWeightsToBody(dot, totalBodyLength, frontX);
      photophoreParts.push(dot);
    }
  }
  const photophoreMat = createBioluminescentGlowMaterial('#34d399', 1.25);
  const photophoreMesh = new THREE.Mesh(mergeBufferGeometries(photophoreParts), photophoreMat);
  photophoreMesh.renderOrder = 2;
  group.add(photophoreMesh);

  // --- 5. Broad Translucent Pale-Grey Stabilizing Paddle Fins & Forked Tail ---
  // Posterior dorsal fin (authentically set far back near tail)
  const dorsalGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.30, 0.145, 0],
      [-0.45, 0.125, 0],
      [-0.60, 0.095, 0],
    ],
    outerCurve: [
      [-0.36, 0.30, 0],
      [-0.52, 0.275, 0],
      [-0.68, 0.17, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 14,
    baseThickness: 0.014,
    tipThickness: 0.002,
    flexWeight: 0.9,
    sideSign: 0,
    bodyLength: totalBodyLength,
  });
  alignSpineWeightsToBody(dorsalGeo, totalBodyLength, frontX);
  const dorsalMesh = new THREE.Mesh(dorsalGeo, medianFinMatRes.material);
  dorsalMesh.renderOrder = 5;
  group.add(dorsalMesh);

  // Posterior anal fin
  const analGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.34, -0.13, 0],
      [-0.48, -0.11, 0],
      [-0.62, -0.088, 0],
    ],
    outerCurve: [
      [-0.40, -0.275, 0],
      [-0.56, -0.245, 0],
      [-0.70, -0.155, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 14,
    baseThickness: 0.013,
    tipThickness: 0.002,
    flexWeight: 0.9,
    sideSign: 0,
    bodyLength: totalBodyLength,
  });
  alignSpineWeightsToBody(analGeo, totalBodyLength, frontX);
  const analMesh = new THREE.Mesh(analGeo, medianFinMatRes.material);
  analMesh.renderOrder = 5;
  group.add(analMesh);

  // Translucent gracefully forked caudal tail (reaches x ≈ -1.10)
  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.74, 0.072, 0],
      [-0.76, 0.0, 0],
      [-0.74, -0.068, 0],
    ],
    outerCurve: [
      [-1.08, 0.30, 0],
      [-0.93, 0.0, 0],
      [-1.07, -0.28, 0],
    ],
    subdivisionsU: 14,
    subdivisionsV: 22,
    baseThickness: 0.018,
    tipThickness: 0.002,
    flexWeight: 1.15,
    sideSign: 0,
    bodyLength: totalBodyLength,
  });
  alignSpineWeightsToBody(caudalGeo, totalBodyLength, frontX);
  const caudalMesh = new THREE.Mesh(caudalGeo, medianFinMatRes.material);
  caudalMesh.renderOrder = 5;
  group.add(caudalMesh);

  // Broad translucent paddle pectoral fins (pivoted for serene abyssal hovering)
  const pectoralPivots: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(0.24, -0.145, sgn * 0.19);
    const pectGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.06, 0.03, 0],
        [0.0, 0.0, 0],
        [-0.08, -0.02, 0],
      ],
      outerCurve: [
        [-0.08, -0.04, sgn * 0.34],
        [-0.28, -0.09, sgn * 0.41],
        [-0.42, -0.06, sgn * 0.24],
      ],
      subdivisionsU: 12,
      subdivisionsV: 16,
      baseThickness: 0.014,
      tipThickness: 0.002,
      flexWeight: 0.95,
      sideSign: sgn,
      camber: sgn * 0.018,
    });
    const pectMesh = new THREE.Mesh(pectGeo, pairedFinMatRes.material);
    pectMesh.renderOrder = 5;
    pivot.add(pectMesh);
    group.add(pivot);
    pectoralPivots.push({ pivot, sgn });
  }

  // Broad translucent stabilizing pelvic paddle fins (signature of Macropinna!)
  const pelvicPivots: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(-0.04, -0.205, sgn * 0.105);
    const pelvGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.05, 0.01, 0],
        [-0.02, 0.0, 0],
        [-0.09, 0.01, 0],
      ],
      outerCurve: [
        [-0.10, -0.16, sgn * 0.25],
        [-0.28, -0.22, sgn * 0.31],
        [-0.40, -0.14, sgn * 0.18],
      ],
      subdivisionsU: 10,
      subdivisionsV: 14,
      baseThickness: 0.013,
      tipThickness: 0.002,
      flexWeight: 0.9,
      sideSign: sgn,
    });
    const pelvMesh = new THREE.Mesh(pelvGeo, pairedFinMatRes.material);
    pelvMesh.renderOrder = 5;
    pivot.add(pelvMesh);
    group.add(pivot);
    pelvicPivots.push({ pivot, sgn });
  }

  const update = (params: Fish3DUpdateParams): void => {
    for (const u of allUniforms) {
      updateUnderwaterUniforms(u, params);
    }

    // Twin emerald barrel eyes gently tilt forward/upward inside the transparent glass dome!
    const scanPitch = -0.22 - 0.18 * Math.sin(params.timeSec * 0.65) - params.scaredLevel * 0.22;
    for (const eye of eyeTilters) {
      eye.rotation.z = scanPitch; // negative Z rotation tilts local +Y forward toward +X!
    }

    // Bioluminescent emerald glow pulse
    const glowPulse = 1.0 + 0.22 * Math.sin(params.timeSec * 2.4) + params.scaredLevel * 0.45;
    barrelLensMat.emissiveIntensity = 1.85 * glowPulse;
    barrelCoreMat.emissiveIntensity = 2.35 * glowPulse;
    photophoreMat.emissiveIntensity = (params.lightMode ? 0.75 : 1.35) * glowPulse;

    // Serene slow abyssal paddle sculling
    const padSpeed = 0.8 + params.scaredLevel * 0.8;
    for (const { pivot, sgn } of pectoralPivots) {
      const wave = Math.sin(params.phase * 0.72 * padSpeed + (sgn > 0 ? 0 : 0.45));
      pivot.rotation.x = sgn * (0.08 + 0.14 * wave);
      pivot.rotation.z = 0.06 * Math.cos(params.phase * 0.72 * padSpeed) - params.turnBend * 0.12;
    }
    for (const { pivot, sgn } of pelvicPivots) {
      const wave = Math.sin(params.phase * 0.62 * padSpeed + 1.2 + (sgn > 0 ? 0 : 0.35));
      pivot.rotation.x = sgn * (0.05 + 0.10 * wave);
    }
  };

  return {
    group,
    species,
    hitRadiusScale: 1.08,
    update,
    dispose: () => disposeInstanceResources(group),
  };
};

// ============================================================================
// 2. BLOBFISH / BATFISH / STARGAZER BUILDER (`blobfish`, `red-lipped-batfish`, `stargazer`)
// ============================================================================

function buildClassicBlobfish(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 1.62;
  const frontX = 0.80; // body shifted slightly back (-0.01) so drooping nose sits around +0.94 and tail -1.04
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.052;
  const swimFreq = 4.2;

  // Soft gelatinous blush-pink materials
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#fbcfe8',
    roughness: 0.24,
    metalness: 0.02,
    clearcoat: 0.92,
    clearcoatRoughness: 0.09,
    bumpScale: 0.016,
    rimColor: '#fce7f3',
    rimStrength: 0.58,
    sssColor: '#fda4af',
    sssStrength: 0.56,
    causticsIntensity: 0.28,
  });

  const jellyFaceMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    useSpeciesTexture: false,
    color: '#f9a8d4',
    roughness: 0.20,
    metalness: 0.02,
    clearcoat: 0.96,
    clearcoatRoughness: 0.07,
    rimColor: '#fdf2f8',
    rimStrength: 0.62,
    sssColor: '#fb7185',
    sssStrength: 0.64,
    causticsIntensity: 0.24,
  });

  const medianFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#f9a8d4',
    opacity: 0.72,
    transparent: true,
    depthWrite: false,
    roughness: 0.22,
    clearcoat: 0.85,
    sssColor: '#fbcfe8',
    sssStrength: 0.7,
    rimColor: '#fdf2f8',
    rimStrength: 0.52,
  });

  const pairedFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#f9a8d4',
    opacity: 0.70,
    transparent: true,
    depthWrite: false,
    roughness: 0.22,
    clearcoat: 0.85,
    sssColor: '#fbcfe8',
    sssStrength: 0.72,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    jellyFaceMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Plump teardrop gelatinous body (wide chubby front tapering smoothly to soft tail)
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const dome = Math.pow(clamp(u / 0.16, 0, 1), 0.42);
      const teardrop = 0.355 * Math.pow(Math.max(0.001, 1 - u * 0.86), 1.05);
      const tailHold = 0.068 * smoothstep(0.68, 1.0, u);
      return Math.max(0.064, teardrop * dome + tailHold * 0.5);
    },
    ventralY: (u) => {
      const chin = Math.pow(clamp(u / 0.15, 0, 1), 0.44);
      const sag = 0.335 * Math.pow(Math.max(0.001, 1 - u * 0.87), 1.15);
      const jowl = 0.045 * Math.exp(-Math.pow((u - 0.18) / 0.14, 2));
      return Math.max(0.058, (sag + jowl) * chin + 0.03 * smoothstep(0.7, 1.0, u));
    },
    halfWidthZ: (u) => {
      const face = Math.pow(clamp(u / 0.16, 0, 1), 0.42);
      const plump = 0.415 * Math.pow(Math.max(0.001, 1 - u * 0.90), 1.12);
      const cheekPuff = 0.045 * Math.exp(-Math.pow((u - 0.19) / 0.13, 2));
      return Math.max(0.044, (plump + cheekPuff) * face);
    },
    superPower: (u) => lerp(2.38, 1.9, smoothstep(0.25, 0.95, u)),
    spineCurveY: (u) => -0.025 * Math.sin(u * Math.PI),
    mouthIndent: {
      uMax: 0.16,
      depth: 0.055,
      yOffset: -0.11,
    },
  };

  const bodyGeo = createLoftedBodyGeometry(profile);
  bodyGeo.translate(-0.01, 0, 0);
  alignSpineWeightsToBody(bodyGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(bodyGeo, bodyMatRes.material));

  // Soft wide gelatinous cheek cushions (±Z)
  const cheekParts: THREE.BufferGeometry[] = [];
  for (const sgn of [-1, 1] as const) {
    const cheek = new THREE.SphereGeometry(0.185, 20, 16);
    cheek.scale(1.05, 0.82, 0.78);
    cheek.translate(0.57, -0.09, sgn * 0.25);
    alignSpineWeightsToBody(cheek, bodyLength, frontX);
    cheekParts.push(cheek);

    // Subtle drooping sad brow cushions above eyes
    const brow = new THREE.SphereGeometry(0.075, 14, 12);
    brow.scale(1.1, 0.55, 1.05);
    brow.rotateX(sgn * 0.28);
    brow.translate(0.64, 0.19, sgn * 0.175);
    alignSpineWeightsToBody(brow, bodyLength, frontX);
    cheekParts.push(brow);
  }
  group.add(new THREE.Mesh(mergeBufferGeometries(cheekParts), jellyFaceMatRes.material));

  // SCULPTED BULBOUS DROOPING 3D GELATINOUS NOSE (signature silhouette!)
  const noseGroup = new THREE.Group();
  noseGroup.name = 'blobfish-drooping-nose';
  noseGroup.position.set(0.75, 0.02, 0);

  const noseProfile: LoftProfile = {
    length: 0.24,
    segmentsLength: 20,
    segmentsRadial: 20,
    dorsalY: (u) => {
      // Bulbous round tip at u=0..0.45, blending smoothly into forehead bridge toward u=1
      const bulb = 0.115 * Math.sin(Math.pow(clamp(u, 0, 1), 0.62) * Math.PI);
      const bridge = 0.078 * smoothstep(0.45, 1.0, u);
      return Math.max(0.02, Math.max(bulb, bridge));
    },
    ventralY: (u) => {
      // Heavy charming droop hanging over the downturned frown
      const droop = 0.145 * Math.sin(Math.pow(clamp(u, 0, 1), 0.55) * Math.PI);
      return Math.max(0.02, droop);
    },
    halfWidthZ: (u) => {
      const bulbW = 0.135 * Math.sin(Math.pow(clamp(u, 0, 1), 0.58) * Math.PI);
      const bridgeW = 0.088 * smoothstep(0.5, 1.0, u);
      return Math.max(0.02, Math.max(bulbW, bridgeW));
    },
    superPower: () => 2.15,
    spineCurveY: (u) => -0.055 * Math.pow(1 - u, 1.4),
  };
  const noseGeo = createLoftedBodyGeometry(noseProfile);
  noseGeo.translate(0.09, -0.015, 0);
  alignSpineWeightsToBody(noseGeo, bodyLength, frontX);
  noseGroup.add(new THREE.Mesh(noseGeo, jellyFaceMatRes.material));
  group.add(noseGroup);

  // ICONIC GRUMPY-CUTE DOWNTURNED CURVED MOUTH CREASE!
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f472b6'),
    roughness: 0.26,
    metalness: 0.02,
    clearcoat: 0.85,
  });
  const frownCreaseMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#831843'),
    roughness: 0.72,
    metalness: 0.0,
  });

  // Plump downturned frown upper-lip ridge
  const frownLipGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.59, -0.225, -0.245),
      new THREE.Vector3(0.70, -0.175, -0.14),
      new THREE.Vector3(0.775, -0.14, 0),
      new THREE.Vector3(0.70, -0.175, 0.14),
      new THREE.Vector3(0.59, -0.225, 0.245),
    ],
    (t) => 0.022 + 0.015 * Math.sin(t * Math.PI),
    24,
    10,
    true,
  );
  group.add(new THREE.Mesh(frownLipGeo, lipMat));

  // Recessed dark grumpy mouth crease tucked right beneath the lip arch
  const frownCreaseGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.60, -0.238, -0.23),
      new THREE.Vector3(0.705, -0.192, -0.13),
      new THREE.Vector3(0.78, -0.158, 0),
      new THREE.Vector3(0.705, -0.192, 0.13),
      new THREE.Vector3(0.60, -0.238, 0.23),
    ],
    (t) => 0.010 + 0.008 * Math.sin(t * Math.PI),
    22,
    8,
    true,
  );
  group.add(new THREE.Mesh(frownCreaseGeo, frownCreaseMat));

  // Small expressive front-set eyes peering gently above the bulbous nose
  const eyes = createAnatomicalEyePair({
    x: 0.65,
    y: 0.125,
    z: 0.178,
    radius: 0.064,
    irisColor: '#1e293b',
    yawOffset: 0.62,
  });
  group.add(eyes);

  // Soft gelatinous continuous dorsal fringe + delicate rounded teardrop tail + anal fringe
  const dorsalFringeGeo = createCurvedFinGeometry({
    rootCurve: [
      [0.14, 0.245, 0],
      [-0.18, 0.185, 0],
      [-0.50, 0.12, 0],
      [-0.78, 0.068, 0],
    ],
    outerCurve: [
      [0.06, 0.34, 0],
      [-0.24, 0.285, 0],
      [-0.56, 0.21, 0],
      [-0.84, 0.14, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 18,
    baseThickness: 0.02,
    tipThickness: 0.003,
    flexWeight: 0.95,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(dorsalFringeGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(dorsalFringeGeo, medianFinMatRes.material));

  const analFringeGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.14, -0.175, 0],
      [-0.46, -0.115, 0],
      [-0.78, -0.064, 0],
    ],
    outerCurve: [
      [-0.22, -0.265, 0],
      [-0.54, -0.20, 0],
      [-0.84, -0.135, 0],
    ],
    subdivisionsU: 9,
    subdivisionsV: 14,
    baseThickness: 0.018,
    tipThickness: 0.003,
    flexWeight: 0.95,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(analFringeGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(analFringeGeo, medianFinMatRes.material));

  // Soft rounded spatulate jelly tail
  const tailGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.78, 0.068, 0],
      [-0.81, 0.0, 0],
      [-0.78, -0.064, 0],
    ],
    outerCurve: [
      [-0.98, 0.17, 0],
      [-1.06, 0.0, 0],
      [-0.98, -0.16, 0],
    ],
    subdivisionsU: 12,
    subdivisionsV: 18,
    baseThickness: 0.02,
    tipThickness: 0.003,
    flexWeight: 1.15,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(tailGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(tailGeo, medianFinMatRes.material));

  // Soft flapping translucent pectoral fins
  const pectorals: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(0.24, -0.09, sgn * 0.34);
    const pectGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.06, 0.06, 0],
        [0.0, 0.0, 0],
        [-0.07, -0.06, 0],
      ],
      outerCurve: [
        [-0.02, 0.06, sgn * 0.22],
        [-0.16, -0.02, sgn * 0.29],
        [-0.26, -0.10, sgn * 0.16],
      ],
      subdivisionsU: 10,
      subdivisionsV: 14,
      baseThickness: 0.018,
      tipThickness: 0.003,
      flexWeight: 1.0,
      sideSign: sgn,
      camber: sgn * 0.018,
    });
    pivot.add(new THREE.Mesh(pectGeo, pairedFinMatRes.material));
    group.add(pivot);
    pectorals.push({ pivot, sgn });
  }

  const update = (params: Fish3DUpdateParams): void => {
    for (const u of allUniforms) {
      updateUnderwaterUniforms(u, params);
    }

    // Adorable gelatinous nose wobble
    const jiggle = Math.sin(params.phase * 1.1) * (0.04 + params.scaredLevel * 0.06);
    noseGroup.scale.set(1 - jiggle * 0.45, 1 + jiggle, 1 + jiggle * 0.35);
    noseGroup.rotation.z = jiggle * 0.6;

    // Lazy soft flapping pectorals
    const flapFreq = 0.9 + params.scaredLevel * 0.9;
    for (const { pivot, sgn } of pectorals) {
      const w = Math.sin(params.phase * flapFreq + (sgn > 0 ? 0 : 0.4));
      pivot.rotation.y = sgn * (0.12 + 0.24 * w);
      pivot.rotation.x = sgn * (0.08 * Math.cos(params.phase * flapFreq));
    }
  };

  return {
    group,
    species,
    hitRadiusScale: 1.05,
    update,
    dispose: () => disposeInstanceResources(group),
  };
}

function buildRedLippedBatfish(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 1.64;
  const frontX = 0.80;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.048;
  const swimFreq = 4.6;

  // Mottled sandy-grey warty batfish body material
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#78716c',
    roughness: 0.56,
    metalness: 0.06,
    clearcoat: 0.42,
    clearcoatRoughness: 0.32,
    bumpScale: 0.044,
    rimColor: '#e7e5e4',
    rimStrength: 0.42,
    causticsIntensity: 0.34,
  });

  const limbSkinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    followBodyWave: false,
    swimAmp: 0,
    swimFreq,
    useSpeciesTexture: false,
    color: '#6b635e',
    roughness: 0.54,
    metalness: 0.06,
    clearcoat: 0.45,
    rimColor: '#d6d3d1',
    rimStrength: 0.38,
  });

  const medianFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#a8a29e',
    opacity: 0.86,
    roughness: 0.42,
    clearcoat: 0.48,
    sssColor: '#d6d3d1',
    sssStrength: 0.36,
  });

  const limbFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: false,
    swimAmp: bodyLength * 0.025,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#57534e',
    opacity: 0.92,
    roughness: 0.44,
    clearcoat: 0.50,
    sssColor: '#a8a29e',
    sssStrength: 0.3,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    limbSkinMatRes.uniforms,
    medianFinMatRes.uniforms,
    limbFinMatRes.uniforms,
  ];

  // Wide flattened triangular batfish torso tapering to sturdy tail trunk
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.52);
      const discHump = 0.215 * Math.exp(-Math.pow((u - 0.34) / 0.26, 2));
      const tailSlope = 0.088 * (1 - u * 0.42) * smoothstep(0.35, 0.72, u);
      return Math.max(0.048, (discHump + tailSlope) * nose);
    },
    ventralY: (u) => {
      // Flat benthic belly hugging the seabed
      const nose = Math.pow(clamp(u / 0.12, 0, 1), 0.48);
      const belly = 0.115 * Math.pow(Math.max(0.001, 1 - u * 0.75), 0.75);
      return Math.max(0.042, belly * nose);
    },
    halfWidthZ: (u) => {
      // Classic triangular batfish disc flare peaking sharply around u ≈ 0.38, then narrowing cleanly to tail
      const frontTriangle = 0.48 * Math.pow(clamp(u / 0.38, 0, 1), 0.85) * (1 - smoothstep(0.38, 0.62, u));
      const rearTrunk = 0.125 * Math.pow(Math.max(0.001, 1 - (u - 0.42) / 0.68), 0.75) * smoothstep(0.30, 0.54, u);
      return Math.max(0.048, frontTriangle + rearTrunk);
    },
    superPower: (u) => lerp(2.55, 2.0, smoothstep(0.4, 0.85, u)),
    spineCurveY: (u) => -0.015 * Math.sin(u * Math.PI),
    mouthIndent: {
      uMax: 0.12,
      depth: 0.035,
      yOffset: -0.02,
    },
  };

  const bodyGeo = createLoftedBodyGeometry(profile);
  bodyGeo.translate(-0.02, 0, 0);
  alignSpineWeightsToBody(bodyGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(bodyGeo, bodyMatRes.material));

  // Spiked unicorn forehead rostrum horn + dorsal dermal tubercles
  const hornParts: THREE.BufferGeometry[] = [];
  const rostrumGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.68, 0.075, 0),
      new THREE.Vector3(0.84, 0.108, 0),
      new THREE.Vector3(0.99, 0.132, 0),
    ],
    (t) => lerp(0.052, 0.007, Math.pow(t, 0.85)),
    16,
    12,
    true,
  );
  alignSpineWeightsToBody(rostrumGeo, bodyLength, frontX);
  hornParts.push(rostrumGeo);

  // Subtle dorsal warty tubercles for authentic rocky batfish texture
  const wartCoords: [number, number, number, number][] = [
    [0.36, 0.185, 0.0, 0.026],
    [0.24, 0.195, 0.12, 0.022],
    [0.24, 0.195, -0.12, 0.022],
    [0.14, 0.165, 0.24, 0.024],
    [0.14, 0.165, -0.24, 0.024],
    [0.02, 0.135, 0.16, 0.020],
    [0.02, 0.135, -0.16, 0.020],
    [-0.16, 0.115, 0.0, 0.020],
  ];
  for (const [wx, wy, wz, wr] of wartCoords) {
    const wart = new THREE.SphereGeometry(wr, 8, 6);
    wart.scale(1.15, 0.65, 1.15);
    wart.translate(wx, wy, wz);
    alignSpineWeightsToBody(wart, bodyLength, frontX);
    hornParts.push(wart);
  }
  const hornMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#57534e'),
    roughness: 0.52,
    metalness: 0.08,
    clearcoat: 0.45,
  });
  group.add(new THREE.Mesh(mergeBufferGeometries(hornParts), hornMat));

  // THE SHOWSTOPPER: SCULPTED PLUSH BRIGHT-CRIMSON LIPSTICK LIPS (#ef4444 glossy clearcoat!)
  const lipstickMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ef4444'),
    emissive: new THREE.Color('#7f1d1d'),
    emissiveIntensity: 0.18,
    roughness: 0.08,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });
  const mouthGapMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2a070b'),
    roughness: 0.85,
  });

  const lipsGroup = new THREE.Group();
  lipsGroup.name = 'batfish-crimson-lipstick-lips';

  // Plush upper lip cushion with classic Cupid's bow contour
  const upperLipGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.74, -0.025, -0.118),
      new THREE.Vector3(0.815, 0.008, -0.055),
      new THREE.Vector3(0.848, 0.002, 0),
      new THREE.Vector3(0.815, 0.008, 0.055),
      new THREE.Vector3(0.74, -0.025, 0.118),
    ],
    (t) => 0.018 + 0.024 * Math.sin(t * Math.PI) * (0.92 + 0.16 * Math.abs(Math.sin(t * Math.PI * 2))),
    24,
    12,
    true,
  );
  lipsGroup.add(new THREE.Mesh(upperLipGeo, lipstickMat));

  // Plush full lower lip cushion
  const lowerLipGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.74, -0.032, -0.114),
      new THREE.Vector3(0.81, -0.054, -0.055),
      new THREE.Vector3(0.845, -0.062, 0),
      new THREE.Vector3(0.81, -0.054, 0.055),
      new THREE.Vector3(0.74, -0.032, 0.114),
    ],
    (t) => 0.017 + 0.026 * Math.sin(t * Math.PI),
    24,
    12,
    true,
  );
  lipsGroup.add(new THREE.Mesh(lowerLipGeo, lipstickMat));

  // Inner mouth line between the plush red cushions
  const innerMouthGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.75, -0.028, -0.10),
      new THREE.Vector3(0.835, -0.028, 0),
      new THREE.Vector3(0.75, -0.028, 0.10),
    ],
    (t) => 0.010 + 0.005 * Math.sin(t * Math.PI),
    14,
    8,
    true,
  );
  lipsGroup.add(new THREE.Mesh(innerMouthGeo, mouthGapMat));
  group.add(lipsGroup);

  // Expressive yellow eyes set under brow ridges flanking the unicorn rostrum
  group.add(
    createAnatomicalEyePair({
      x: 0.62,
      y: 0.085,
      z: 0.145,
      radius: 0.06,
      irisColor: '#fef08a',
      yawOffset: 0.42,
    }),
  );

  // 4 MUSCULAR ARTICULATED ARM-LIKE "WALKING" PECTORAL & PELVIC LIMB-FINS!
  const walkingPectorals: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.name = sgn > 0 ? 'batfish-arm-left' : 'batfish-arm-right';
    pivot.position.set(0.14, -0.035, sgn * 0.40);

    // Muscular elbow-bent arm stalk angling outward, backward, and down toward the seabed
    const armStalkGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.0, 0.0, 0.0),
        new THREE.Vector3(-0.08, -0.06, sgn * 0.14),
        new THREE.Vector3(-0.20, -0.16, sgn * 0.19),
        new THREE.Vector3(-0.26, -0.22, sgn * 0.16),
      ],
      (t) => lerp(0.052, 0.036, t) * (1 + 0.15 * Math.sin(t * Math.PI)),
      16,
      10,
      true,
    );
    pivot.add(new THREE.Mesh(armStalkGeo, limbSkinMatRes.material));

    // Splayed webbed "hand/foot" paddle fan gripping downward
    const handFanGeo = createCurvedFinGeometry({
      rootCurve: [
        [-0.21, -0.18, sgn * 0.18],
        [-0.25, -0.21, sgn * 0.16],
        [-0.28, -0.22, sgn * 0.13],
      ],
      outerCurve: [
        [-0.14, -0.28, sgn * 0.30],
        [-0.27, -0.32, sgn * 0.25],
        [-0.41, -0.28, sgn * 0.12],
      ],
      subdivisionsU: 10,
      subdivisionsV: 14,
      baseThickness: 0.018,
      tipThickness: 0.004,
      flexWeight: 0.85,
      sideSign: sgn,
    });
    pivot.add(new THREE.Mesh(handFanGeo, limbFinMatRes.material));

    group.add(pivot);
    walkingPectorals.push({ pivot, sgn });
  }

  // Front ventral pelvic "walking legs"
  const walkingPelvics: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.name = sgn > 0 ? 'batfish-leg-left' : 'batfish-leg-right';
    pivot.position.set(0.36, -0.085, sgn * 0.175);

    const legStalkGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.0, 0.0, 0.0),
        new THREE.Vector3(0.04, -0.09, sgn * 0.06),
        new THREE.Vector3(0.06, -0.16, sgn * 0.09),
      ],
      (t) => lerp(0.036, 0.024, t),
      12,
      10,
      true,
    );
    pivot.add(new THREE.Mesh(legStalkGeo, limbSkinMatRes.material));

    const footFanGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.04, -0.14, sgn * 0.08],
        [0.06, -0.16, sgn * 0.09],
        [0.08, -0.16, sgn * 0.08],
      ],
      outerCurve: [
        [-0.02, -0.22, sgn * 0.15],
        [0.08, -0.24, sgn * 0.17],
        [0.16, -0.21, sgn * 0.11],
      ],
      subdivisionsU: 8,
      subdivisionsV: 10,
      baseThickness: 0.014,
      tipThickness: 0.003,
      flexWeight: 0.75,
      sideSign: sgn,
    });
    pivot.add(new THREE.Mesh(footFanGeo, limbFinMatRes.material));

    group.add(pivot);
    walkingPelvics.push({ pivot, sgn });
  }

  // Small rear dorsal fin & rounded paddle caudal tail
  const dorsalGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.36, 0.085, 0],
      [-0.47, 0.075, 0],
      [-0.58, 0.065, 0],
    ],
    outerCurve: [
      [-0.42, 0.19, 0],
      [-0.55, 0.175, 0],
      [-0.66, 0.11, 0],
    ],
    subdivisionsU: 8,
    subdivisionsV: 10,
    baseThickness: 0.012,
    tipThickness: 0.002,
    flexWeight: 0.85,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(dorsalGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(dorsalGeo, medianFinMatRes.material));

  const tailGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.80, 0.056, 0],
      [-0.83, 0.0, 0],
      [-0.80, -0.052, 0],
    ],
    outerCurve: [
      [-1.02, 0.18, 0],
      [-1.08, 0.0, 0],
      [-1.02, -0.17, 0],
    ],
    subdivisionsU: 12,
    subdivisionsV: 16,
    baseThickness: 0.018,
    tipThickness: 0.003,
    flexWeight: 1.05,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(tailGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(tailGeo, medianFinMatRes.material));

  const update = (params: Fish3DUpdateParams): void => {
    for (const u of allUniforms) {
      updateUnderwaterUniforms(u, params);
    }

    // Authentic alternating diagonal walking gait across all 4 limb-fins!
    const gaitSpeed = 1.15 + params.scaredLevel * 1.1;
    for (const { pivot, sgn } of walkingPectorals) {
      const cycle = params.phase * gaitSpeed + (sgn > 0 ? 0 : Math.PI);
      pivot.rotation.z = 0.24 * Math.sin(cycle); // stride forward/backward
      pivot.rotation.x = sgn * (0.06 + 0.14 * Math.max(0, Math.cos(cycle))); // lift foot on swing
    }
    for (const { pivot, sgn } of walkingPelvics) {
      // Diagonal opposite phase from pectoral on same side
      const cycle = params.phase * gaitSpeed + (sgn > 0 ? Math.PI : 0);
      pivot.rotation.z = 0.28 * Math.sin(cycle);
      pivot.rotation.x = sgn * (0.05 + 0.12 * Math.max(0, Math.cos(cycle)));
    }
  };

  return {
    group,
    species,
    hitRadiusScale: 1.12,
    update,
    dispose: () => disposeInstanceResources(group),
  };
}

function buildStargazer(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 1.66;
  const frontX = 0.82;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.058;
  const swimFreq = 4.6;

  // Heavy mottled blue-slate ambush body with subtle electric cyan shimmer
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#0f766e',
    roughness: 0.42,
    metalness: 0.16,
    clearcoat: 0.62,
    clearcoatRoughness: 0.22,
    bumpScale: 0.038,
    emissiveIntensity: textures.emissiveMap ? 1.35 : 0.0,
    rimColor: '#38bdf8',
    rimStrength: 0.64,
    sssColor: '#06b6d4',
    sssStrength: 0.22,
    causticsIntensity: 0.34,
  });

  const medianFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#115e59',
    opacity: 0.84,
    roughness: 0.34,
    clearcoat: 0.56,
    rimColor: '#67e8f9',
    rimStrength: 0.58,
    sssColor: '#22d3ee',
    sssStrength: 0.48,
  });

  const pairedFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#134e4a',
    opacity: 0.86,
    roughness: 0.36,
    clearcoat: 0.54,
    rimColor: '#38bdf8',
    rimStrength: 0.52,
    sssColor: '#22d3ee',
    sssStrength: 0.44,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Heavy wide flat-topped ambush-fish hull
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => {
      // Flat armored cranial head table sloping slowly to sturdy peduncle
      const front = Math.pow(clamp(u / 0.12, 0, 1), 0.38);
      const table = 0.215 * Math.pow(Math.max(0.001, 1 - u * 0.72), 0.72);
      return Math.max(0.068, table * front);
    },
    ventralY: (u) => {
      // Deep stout bulldog chin and full rounded belly
      const jaw = Math.pow(clamp(u / 0.13, 0, 1), 0.42);
      const belly = 0.295 * Math.pow(Math.max(0.001, 1 - u * 0.82), 0.88);
      return Math.max(0.064, belly * jaw);
    },
    halfWidthZ: (u) => {
      // Broad heavy head tapering cleanly through muscular trunk
      const skull = Math.pow(clamp(u / 0.14, 0, 1), 0.42);
      const wide = 0.365 * Math.pow(Math.max(0.001, 1 - u * 0.86), 0.92);
      return Math.max(0.052, wide * skull);
    },
    superPower: (u) => lerp(2.85, 1.95, smoothstep(0.28, 0.92, u)),
    spineCurveY: (u) => -0.02 * Math.sin(u * Math.PI),
    mouthIndent: {
      uMax: 0.16,
      depth: 0.085,
      yOffset: 0.055,
    },
    operculumFlare: {
      u: 0.32,
      width: 0.08,
      amount: 0.028,
    },
  };

  const bodyGeo = createLoftedBodyGeometry(profile);
  bodyGeo.translate(-0.01, 0, 0);
  alignSpineWeightsToBody(bodyGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(bodyGeo, bodyMatRes.material));

  // Broad upturned vertical ambush mouth + fringed chin rim
  const jawRimMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#134e4a'),
    roughness: 0.48,
    metalness: 0.12,
    clearcoat: 0.5,
  });
  const mouthCavityMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#041518'),
    roughness: 0.9,
  });

  // Heavy upturned lower jaw arch
  const lowerJawGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.66, -0.09, -0.23),
      new THREE.Vector3(0.79, -0.03, -0.15),
      new THREE.Vector3(0.84, 0.035, 0),
      new THREE.Vector3(0.79, -0.03, 0.15),
      new THREE.Vector3(0.66, -0.09, 0.23),
    ],
    (t) => 0.028 + 0.014 * Math.sin(t * Math.PI),
    22,
    10,
    true,
  );
  group.add(new THREE.Mesh(lowerJawGeo, jawRimMat));

  // Recessed upturned dark ambush mouth slit + delicate fringe papillae
  const slitGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.69, -0.025, -0.195),
      new THREE.Vector3(0.815, 0.065, 0),
      new THREE.Vector3(0.69, -0.025, 0.195),
    ],
    (t) => 0.016 + 0.008 * Math.sin(t * Math.PI),
    18,
    8,
    true,
  );
  group.add(new THREE.Mesh(slitGeo, mouthCavityMat));

  // Subtle paired bony cleithral shoulder spines behind gill covers
  const spineParts: THREE.BufferGeometry[] = [];
  for (const sgn of [-1, 1] as const) {
    const shSpine = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.32, 0.05, sgn * 0.28),
        new THREE.Vector3(0.18, 0.08, sgn * 0.34),
        new THREE.Vector3(0.06, 0.10, sgn * 0.37),
      ],
      (t) => lerp(0.028, 0.004, t),
      10,
      8,
      true,
    );
    alignSpineWeightsToBody(shSpine, bodyLength, frontX);
    spineParts.push(shSpine);
  }
  group.add(new THREE.Mesh(mergeBufferGeometries(spineParts), jawRimMat));

  // THE SHOWSTOPPER: TWIN UPWARD-GAZING ELECTRIC-CYAN EYES MOUNTED ATOP THE FLAT HEAD!
  const eyeTurretMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0c3b3d'),
    roughness: 0.4,
    metalness: 0.18,
    clearcoat: 0.55,
  });
  const electricIrisMat = createBioluminescentGlowMaterial('#22d3ee', 1.65);
  const upwardPupilMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#020617'),
    roughness: 0.05,
    clearcoat: 1.0,
  });
  const corneaMat = createGlassCorneaMaterial();

  const turretGeo = new THREE.CylinderGeometry(0.072, 0.088, 0.055, 20);
  const irisSphereGeo = new THREE.SphereGeometry(0.064, 22, 16);
  const pupilSphereGeo = new THREE.SphereGeometry(0.036, 16, 12);
  const corneaDomeGeo = new THREE.SphereGeometry(0.070, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);

  const starEyeGroup = new THREE.Group();
  starEyeGroup.name = 'stargazer-upward-cyan-eyes';
  for (const sgn of [-1, 1] as const) {
    const eye = new THREE.Group();
    eye.position.set(0.55, 0.205, sgn * 0.125);
    // Slightly tilted forward (+X) and outward (±Z) while gazing straight upward (+Y)!
    eye.rotation.z = -0.14;
    eye.rotation.x = sgn * 0.12;

    const turret = new THREE.Mesh(turretGeo, eyeTurretMat);
    turret.position.y = 0.0;
    eye.add(turret);

    const iris = new THREE.Mesh(irisSphereGeo, electricIrisMat);
    iris.position.y = 0.025;
    iris.scale.set(1.0, 0.76, 1.0);
    eye.add(iris);

    const pupil = new THREE.Mesh(pupilSphereGeo, upwardPupilMat);
    pupil.position.y = 0.062;
    pupil.scale.set(1.0, 0.42, 1.0);
    eye.add(pupil);

    const cornea = new THREE.Mesh(corneaDomeGeo, corneaMat);
    cornea.position.y = 0.028;
    cornea.scale.set(1.0, 0.88, 1.0);
    eye.add(cornea);

    starEyeGroup.add(eye);
  }
  group.add(starEyeGroup);

  // BIOLUMINESCENT CYAN DORSAL ELECTRIC-ORGAN SHIMMER ARCS!
  const electricGlowMat = createBioluminescentGlowMaterial('#38bdf8', 1.55);
  const electricParts: THREE.BufferGeometry[] = [];
  for (const sgn of [-1, 1] as const) {
    // Post-orbital electric organ arc behind each upward eye
    const organArc = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.45, 0.215, sgn * 0.09),
        new THREE.Vector3(0.28, 0.212, sgn * 0.135),
        new THREE.Vector3(0.08, 0.188, sgn * 0.115),
        new THREE.Vector3(-0.18, 0.155, sgn * 0.075),
        new THREE.Vector3(-0.46, 0.112, sgn * 0.048),
      ],
      (t) => 0.012 * Math.sin(clamp(t, 0.04, 0.96) * Math.PI) + 0.004,
      20,
      8,
      true,
    );
    alignSpineWeightsToBody(organArc, bodyLength, frontX);
    electricParts.push(organArc);
  }
  const electricOrgansMesh = new THREE.Mesh(mergeBufferGeometries(electricParts), electricGlowMat);
  group.add(electricOrgansMesh);

  // Spiny anterior dark 1st dorsal fin + long soft 2nd dorsal + anal + broad rounded paddle tail
  const firstDorsalMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#091b22'),
    emissive: new THREE.Color('#0284c7'),
    emissiveIntensity: 0.35,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });
  const firstDorsalGeo = createCurvedFinGeometry({
    rootCurve: [
      [0.24, 0.20, 0],
      [0.14, 0.19, 0],
      [0.04, 0.175, 0],
    ],
    outerCurve: [
      [0.18, 0.34, 0],
      [0.08, 0.33, 0],
      [-0.02, 0.23, 0],
    ],
    subdivisionsU: 8,
    subdivisionsV: 10,
    baseThickness: 0.012,
    tipThickness: 0.002,
    flexWeight: 0.7,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(firstDorsalGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(firstDorsalGeo, firstDorsalMat));

  const secondDorsalGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.02, 0.172, 0],
      [-0.32, 0.132, 0],
      [-0.64, 0.088, 0],
    ],
    outerCurve: [
      [-0.08, 0.30, 0],
      [-0.38, 0.26, 0],
      [-0.72, 0.165, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 16,
    baseThickness: 0.015,
    tipThickness: 0.002,
    flexWeight: 0.95,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(secondDorsalGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(secondDorsalGeo, medianFinMatRes.material));

  const analGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.08, -0.17, 0],
      [-0.36, -0.125, 0],
      [-0.64, -0.082, 0],
    ],
    outerCurve: [
      [-0.14, -0.29, 0],
      [-0.42, -0.245, 0],
      [-0.72, -0.155, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 16,
    baseThickness: 0.015,
    tipThickness: 0.002,
    flexWeight: 0.95,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(analGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(analGeo, medianFinMatRes.material));

  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.80, 0.072, 0],
      [-0.83, 0.0, 0],
      [-0.80, -0.068, 0],
    ],
    outerCurve: [
      [-1.04, 0.23, 0],
      [-1.10, 0.0, 0],
      [-1.04, -0.22, 0],
    ],
    subdivisionsU: 12,
    subdivisionsV: 18,
    baseThickness: 0.02,
    tipThickness: 0.003,
    flexWeight: 1.1,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(caudalGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(caudalGeo, medianFinMatRes.material));

  // Broad fan-like muscular pectoral digging fins
  const pectorals: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(0.24, -0.11, sgn * 0.30);
    const pectGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.08, 0.06, 0],
        [0.0, 0.0, 0],
        [-0.09, -0.06, 0],
      ],
      outerCurve: [
        [0.02, 0.04, sgn * 0.26],
        [-0.14, -0.05, sgn * 0.34],
        [-0.28, -0.11, sgn * 0.18],
      ],
      subdivisionsU: 10,
      subdivisionsV: 16,
      baseThickness: 0.018,
      tipThickness: 0.003,
      flexWeight: 0.9,
      sideSign: sgn,
      camber: sgn * 0.016,
    });
    pivot.add(new THREE.Mesh(pectGeo, pairedFinMatRes.material));
    group.add(pivot);
    pectorals.push({ pivot, sgn });
  }

  const update = (params: Fish3DUpdateParams): void => {
    for (const u of allUniforms) {
      updateUnderwaterUniforms(u, params);
    }

    // Electric-cyan bio-discharge shimmer (pulses calmly at rest, crackles brightly when startled!)
    const surge =
      1.0 +
      0.28 * Math.sin(params.timeSec * 3.4) +
      params.scaredLevel * (0.95 + 0.55 * Math.sin(params.timeSec * 19.0));
    const darkBoost = params.lightMode ? 0.72 : 1.18;
    electricGlowMat.emissiveIntensity = 1.45 * surge * darkBoost;
    electricIrisMat.emissiveIntensity = 1.55 * (0.88 + 0.18 * Math.sin(params.timeSec * 2.2) + params.scaredLevel * 0.4);
    firstDorsalMat.emissiveIntensity = 0.28 * surge;

    for (const { pivot, sgn } of pectorals) {
      const w = Math.sin(params.phase * 0.95 + (sgn > 0 ? 0 : 0.6));
      pivot.rotation.y = sgn * (0.14 + 0.20 * w);
      pivot.rotation.x = sgn * (0.08 * Math.cos(params.phase * 0.95));
    }
  };

  return {
    group,
    species,
    hitRadiusScale: 1.08,
    update,
    dispose: () => disposeInstanceResources(group),
  };
}

export const buildBlobfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const headStyle = species.traits?.headStyle;
  if (species.id === 'red-lipped-batfish' || headStyle === 'batfish-lips') {
    return buildRedLippedBatfish(species, textures);
  }
  if (species.id === 'stargazer' || headStyle === 'stargazer') {
    return buildStargazer(species, textures);
  }
  return buildClassicBlobfish(species, textures);
};

// ============================================================================
// 3. PREHISTORIC LEGENDS BUILDER (`coelacanth`, `dunkleosteus`, `anomalocaris`)
// ============================================================================

function buildCoelacanth(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 1.66;
  const bodyShiftX = 0.09; // snout reaches +0.92, caudal base at -0.74, 3-lobed tail extends to -1.16!
  const frontX = bodyLength * 0.5 + bodyShiftX;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.062;
  const swimFreq = 4.4;

  // Heavy ancient sapphire-spotted cosmoid-armored skin
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#1d4ed8',
    roughness: 0.28,
    metalness: 0.26,
    clearcoat: 0.78,
    clearcoatRoughness: 0.16,
    bumpScale: 0.044,
    rimColor: '#93c5fd',
    rimStrength: 0.58,
    sssColor: '#38bdf8',
    sssStrength: 0.14,
    causticsIntensity: 0.36,
  });

  // Fleshy muscular lobe stalks for JS-articulated paired limbs (no body wave displacement)
  const limbStalkMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    followBodyWave: false,
    swimAmp: 0,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#1e40af',
    roughness: 0.30,
    metalness: 0.24,
    clearcoat: 0.74,
    bumpScale: 0.036,
    rimColor: '#bae6fd',
    rimStrength: 0.54,
  });

  const medianFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#1e3a8a',
    opacity: 0.88,
    roughness: 0.32,
    clearcoat: 0.62,
    rimColor: '#bae6fd',
    rimStrength: 0.56,
    sssColor: '#60a5fa',
    sssStrength: 0.45,
  });

  const pairedFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#1e3a8a',
    opacity: 0.88,
    roughness: 0.32,
    clearcoat: 0.62,
    rimColor: '#bae6fd',
    rimStrength: 0.54,
    sssColor: '#60a5fa',
    sssStrength: 0.46,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    limbStalkMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Heavy ancient sarcopterygian armored body
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 52,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const snout = Math.pow(clamp(u / 0.16, 0, 1), 0.56);
      const arch = 0.295 * Math.sin(Math.pow(clamp(u * 0.92 + 0.04, 0, 1), 0.72) * Math.PI);
      const peduncle = 0.115 * smoothstep(0.66, 1.0, u);
      return Math.max(0.088, arch * snout + peduncle * 0.65);
    },
    ventralY: (u) => {
      const chin = Math.pow(clamp(u / 0.16, 0, 1), 0.54);
      const belly = 0.275 * Math.sin(Math.pow(clamp(u * 0.90 + 0.05, 0, 1), 0.76) * Math.PI);
      const peduncle = 0.105 * smoothstep(0.66, 1.0, u);
      return Math.max(0.082, belly * chin + peduncle * 0.65);
    },
    halfWidthZ: (u) => {
      const snout = Math.pow(clamp(u / 0.15, 0, 1), 0.52);
      const trunk = 0.228 * Math.sin(Math.pow(clamp(u * 0.88 + 0.06, 0, 1), 0.74) * Math.PI);
      const peduncle = 0.068 * smoothstep(0.68, 1.0, u);
      return Math.max(0.056, trunk * snout + peduncle * 0.55);
    },
    superPower: (u) => lerp(2.26, 1.88, u),
    spineCurveY: (u) => 0.015 * Math.sin(u * Math.PI),
    mouthIndent: {
      uMax: 0.17,
      depth: 0.075,
      yOffset: -0.025,
    },
    operculumFlare: {
      u: 0.26,
      width: 0.075,
      amount: 0.032,
    },
  };

  const bodyGeo = createLoftedBodyGeometry(profile);
  bodyGeo.translate(bodyShiftX, 0, 0);
  alignSpineWeightsToBody(bodyGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(bodyGeo, bodyMatRes.material));

  // Ancient glowing pale-cyan tapetum eyes
  group.add(
    createAnatomicalEyePair({
      x: 0.66,
      y: 0.075,
      z: 0.152,
      radius: 0.064,
      irisColor: '#67e8f9',
      yawOffset: 0.24,
    }),
  );

  // --- SPINY FAN-SHAPED 1ST DORSAL FIN (non-lobed, fortified with slender ivory-sapphire spines!) ---
  const firstDorsalGeo = createCurvedFinGeometry({
    rootCurve: [
      [0.24, 0.268, 0],
      [0.10, 0.278, 0],
      [-0.04, 0.262, 0],
    ],
    outerCurve: [
      [0.08, 0.54, 0],
      [-0.10, 0.56, 0],
      [-0.24, 0.42, 0],
    ],
    subdivisionsU: 12,
    subdivisionsV: 16,
    baseThickness: 0.018,
    tipThickness: 0.002,
    flexWeight: 0.85,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(firstDorsalGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(firstDorsalGeo, medianFinMatRes.material));

  // 7 sculpted dorsal spines fanning through the 1st dorsal sail
  const dorsalSpineParts: THREE.BufferGeometry[] = [];
  const spineMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#93c5fd'),
    roughness: 0.25,
    metalness: 0.3,
    clearcoat: 0.8,
  });
  for (let i = 0; i < 7; i++) {
    const f = i / 6;
    const rx = lerp(0.22, -0.02, f);
    const ry = lerp(0.262, 0.258, f);
    const tx = lerp(0.08, -0.23, f);
    const ty = lerp(0.535, 0.415, f) + 0.03 * Math.sin(f * Math.PI);
    const sp = createTaperedTubeGeometry(
      [
        new THREE.Vector3(rx, ry, 0),
        new THREE.Vector3(lerp(rx, tx, 0.55), lerp(ry, ty, 0.55), 0),
        new THREE.Vector3(tx, ty, 0),
      ],
      (t) => lerp(0.012, 0.003, t),
      8,
      6,
      true,
    );
    alignSpineWeightsToBody(sp, bodyLength, frontX);
    dorsalSpineParts.push(sp);
  }
  group.add(new THREE.Mesh(mergeBufferGeometries(dorsalSpineParts), spineMat));

  // --- ICONIC MUSCULAR FLESHY LOBED LIMB-FINS (2nd Dorsal, Anal, Pectorals & Pelvics!) ---
  // (a) 2nd Dorsal Fleshy Lobed Fin (median, bends with body wave)
  const dorsal2StalkGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(-0.24, 0.215, 0),
      new THREE.Vector3(-0.34, 0.295, 0),
      new THREE.Vector3(-0.42, 0.345, 0),
    ],
    (t) => lerp(0.048, 0.030, t) * (1 + 0.14 * Math.sin(t * Math.PI)),
    12,
    10,
    true,
  );
  alignSpineWeightsToBody(dorsal2StalkGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(dorsal2StalkGeo, bodyMatRes.material));

  const dorsal2FanGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.31, 0.285, 0],
      [-0.38, 0.335, 0],
      [-0.44, 0.34, 0],
    ],
    outerCurve: [
      [-0.44, 0.49, 0],
      [-0.58, 0.48, 0],
      [-0.64, 0.35, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 14,
    baseThickness: 0.016,
    tipThickness: 0.002,
    flexWeight: 0.95,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(dorsal2FanGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(dorsal2FanGeo, medianFinMatRes.material));

  // (b) Anal Fleshy Lobed Fin (ventral mirror of 2nd dorsal)
  const analStalkGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(-0.28, -0.195, 0),
      new THREE.Vector3(-0.38, -0.275, 0),
      new THREE.Vector3(-0.46, -0.32, 0),
    ],
    (t) => lerp(0.046, 0.028, t) * (1 + 0.14 * Math.sin(t * Math.PI)),
    12,
    10,
    true,
  );
  alignSpineWeightsToBody(analStalkGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(analStalkGeo, bodyMatRes.material));

  const analFanGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.35, -0.265, 0],
      [-0.42, -0.31, 0],
      [-0.48, -0.315, 0],
    ],
    outerCurve: [
      [-0.48, -0.46, 0],
      [-0.62, -0.45, 0],
      [-0.66, -0.32, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 14,
    baseThickness: 0.015,
    tipThickness: 0.002,
    flexWeight: 0.95,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(analFanGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(analFanGeo, medianFinMatRes.material));

  // (c) Paired Muscular Pectoral Lobed Limbs (tetrapod-like alternating stroke!)
  const pectoralLimbs: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(0.32, -0.135, sgn * 0.195);

    const stalkGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-0.08, -0.06, sgn * 0.11),
        new THREE.Vector3(-0.18, -0.11, sgn * 0.18),
      ],
      (t) => lerp(0.056, 0.036, t) * (1 + 0.16 * Math.sin(t * Math.PI)),
      14,
      10,
      true,
    );
    pivot.add(new THREE.Mesh(stalkGeo, limbStalkMatRes.material));

    const fanGeo = createCurvedFinGeometry({
      rootCurve: [
        [-0.08, -0.05, sgn * 0.12],
        [-0.15, -0.095, sgn * 0.165],
        [-0.20, -0.12, sgn * 0.18],
      ],
      outerCurve: [
        [-0.18, -0.06, sgn * 0.34],
        [-0.36, -0.17, sgn * 0.37],
        [-0.44, -0.22, sgn * 0.20],
      ],
      subdivisionsU: 12,
      subdivisionsV: 16,
      baseThickness: 0.018,
      tipThickness: 0.003,
      flexWeight: 0.9,
      sideSign: sgn,
      camber: sgn * 0.016,
    });
    pivot.add(new THREE.Mesh(fanGeo, pairedFinMatRes.material));

    group.add(pivot);
    pectoralLimbs.push({ pivot, sgn });
  }

  // (d) Paired Muscular Pelvic Lobed Limbs
  const pelvicLimbs: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(-0.04, -0.225, sgn * 0.135);

    const stalkGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-0.08, -0.065, sgn * 0.075),
        new THREE.Vector3(-0.15, -0.115, sgn * 0.12),
      ],
      (t) => lerp(0.046, 0.030, t) * (1 + 0.14 * Math.sin(t * Math.PI)),
      12,
      10,
      true,
    );
    pivot.add(new THREE.Mesh(stalkGeo, limbStalkMatRes.material));

    const fanGeo = createCurvedFinGeometry({
      rootCurve: [
        [-0.06, -0.05, sgn * 0.07],
        [-0.12, -0.095, sgn * 0.105],
        [-0.16, -0.12, sgn * 0.12],
      ],
      outerCurve: [
        [-0.16, -0.11, sgn * 0.25],
        [-0.31, -0.22, sgn * 0.26],
        [-0.38, -0.22, sgn * 0.12],
      ],
      subdivisionsU: 10,
      subdivisionsV: 14,
      baseThickness: 0.016,
      tipThickness: 0.002,
      flexWeight: 0.9,
      sideSign: sgn,
    });
    pivot.add(new THREE.Mesh(fanGeo, pairedFinMatRes.material));

    group.add(pivot);
    pelvicLimbs.push({ pivot, sgn });
  }

  // --- SIGNATURE 3-LOBED ANCIENT DIPHYCERCAL TAIL (Upper + Lower + Protruding Central Mini-Lobe!) ---
  // Upper tail lobe
  const upperTailGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.58, 0.145, 0],
      [-0.72, 0.105, 0],
      [-0.82, 0.035, 0],
    ],
    outerCurve: [
      [-0.76, 0.34, 0],
      [-0.98, 0.32, 0],
      [-1.04, 0.085, 0],
    ],
    subdivisionsU: 12,
    subdivisionsV: 16,
    baseThickness: 0.02,
    tipThickness: 0.002,
    flexWeight: 1.05,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(upperTailGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(upperTailGeo, medianFinMatRes.material));

  // Matching lower tail lobe
  const lowerTailGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.58, -0.135, 0],
      [-0.72, -0.098, 0],
      [-0.82, -0.035, 0],
    ],
    outerCurve: [
      [-0.76, -0.325, 0],
      [-0.97, -0.305, 0],
      [-1.03, -0.08, 0],
    ],
    subdivisionsU: 12,
    subdivisionsV: 16,
    baseThickness: 0.02,
    tipThickness: 0.002,
    flexWeight: 1.05,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(lowerTailGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(lowerTailGeo, medianFinMatRes.material));

  // Iconic protruding central epicaudal mini-lobe (fleshy core + mini rayed tuft!)
  const epicaudalCoreGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(-0.72, 0.0, 0),
      new THREE.Vector3(-0.90, 0.0, 0),
      new THREE.Vector3(-1.05, 0.0, 0),
    ],
    (t) => lerp(0.046, 0.018, t),
    12,
    10,
    true,
  );
  alignSpineWeightsToBody(epicaudalCoreGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(epicaudalCoreGeo, bodyMatRes.material));

  const epicaudalTuftGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.95, 0.028, 0],
      [-1.03, 0.0, 0],
      [-0.95, -0.028, 0],
    ],
    outerCurve: [
      [-1.12, 0.088, 0],
      [-1.19, 0.0, 0],
      [-1.12, -0.088, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 14,
    baseThickness: 0.014,
    tipThickness: 0.002,
    flexWeight: 1.25,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(epicaudalTuftGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(epicaudalTuftGeo, medianFinMatRes.material));

  const update = (params: Fish3DUpdateParams): void => {
    for (const u of allUniforms) {
      updateUnderwaterUniforms(u, params);
    }

    // Coelacanth's famous slow tetrapod-like diagonal limb-fin paddling!
    const paddleRate = 0.85 + params.scaredLevel * 0.75;
    for (const { pivot, sgn } of pectoralLimbs) {
      const c = params.phase * paddleRate + (sgn > 0 ? 0 : Math.PI);
      pivot.rotation.y = sgn * (0.10 + 0.22 * Math.sin(c));
      pivot.rotation.x = sgn * (0.08 + 0.14 * Math.cos(c));
    }
    for (const { pivot, sgn } of pelvicLimbs) {
      const c = params.phase * paddleRate + (sgn > 0 ? Math.PI : 0);
      pivot.rotation.y = sgn * (0.08 + 0.18 * Math.sin(c));
      pivot.rotation.x = sgn * (0.06 + 0.12 * Math.cos(c));
    }
  };

  return {
    group,
    species,
    hitRadiusScale: 1.15,
    update,
    dispose: () => disposeInstanceResources(group),
  };
}

function buildDunkleosteus(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 1.72;
  const bodyShiftX = 0.08; // snout reaches +0.94, peduncle -0.78, heterocercal tail reaches -1.18
  const frontX = bodyLength * 0.5 + bodyShiftX;
  const swimMode: SwimMode = 'thunniform';
  const swimAmp = bodyLength * 0.068;
  const swimFreq = 4.3;

  // Muscular dark-slate rear shark-like trunk material
  const trunkMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#3a3430',
    roughness: 0.44,
    metalness: 0.18,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    bumpScale: 0.042,
    rimColor: '#fbbf24',
    rimStrength: 0.48,
    causticsIntensity: 0.30,
  });

  // Sculpted segmented riveted bronze-copper Devonian bony armor plates!
  const armorPlateMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    useSpeciesTexture: Boolean(textures.albedoMap),
    color: textures.albedoMap ? '#f0c69a' : '#8c4a1e',
    roughness: 0.35,
    metalness: 0.45,
    clearcoat: 0.58,
    clearcoatRoughness: 0.22,
    bumpScale: 0.052,
    rimColor: '#f59e0b',
    rimStrength: 0.68,
    sssColor: '#b45309',
    sssStrength: 0.12,
    causticsIntensity: 0.34,
  });

  // Rivets & armored suture studs (weathered antique copper-bronze)
  const rivetMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    useSpeciesTexture: false,
    color: '#b4692c',
    roughness: 0.32,
    metalness: 0.52,
    clearcoat: 0.65,
    rimColor: '#fde68a',
    rimStrength: 0.72,
  });

  // Lower jaw armored plates (rigid in local space; articulated by JS hinge!)
  const jawArmorMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#7c3f18'),
    roughness: 0.35,
    metalness: 0.45,
    clearcoat: 0.58,
    clearcoatRoughness: 0.22,
  });

  // Self-sharpening ivory-bone guillotine shearing tooth-plates!
  const boneBladeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f1e6cf'),
    emissive: new THREE.Color('#44331d'),
    emissiveIntensity: 0.08,
    roughness: 0.20,
    metalness: 0.08,
    clearcoat: 0.88,
    clearcoatRoughness: 0.10,
  });

  const medianFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#44403c',
    opacity: 0.92,
    roughness: 0.38,
    metalness: 0.14,
    clearcoat: 0.52,
    rimColor: '#f59e0b',
    rimStrength: 0.46,
    sssColor: '#78350f',
    sssStrength: 0.28,
  });

  const pairedFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#44403c',
    opacity: 0.92,
    roughness: 0.38,
    metalness: 0.14,
    clearcoat: 0.52,
    rimColor: '#f59e0b',
    rimStrength: 0.44,
  });

  const allUniforms: UnderwaterUniforms[] = [
    trunkMatRes.uniforms,
    armorPlateMatRes.uniforms,
    rivetMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // --- 1. Heavy Muscular Rear Trunk + Recessed Anterior Skull Core ---
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 52,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.15, 0, 1), 0.48);
      const armoredFront = 0.295 * Math.pow(Math.max(0.001, 1 - u * 0.86), 0.72);
      const shoulderHump = 0.055 * Math.exp(-Math.pow((u - 0.34) / 0.15, 2));
      return Math.max(0.068, (armoredFront + shoulderHump) * nose + 0.032 * smoothstep(0.68, 1.0, u));
    },
    ventralY: (u) => {
      const chin = Math.pow(clamp(u / 0.18, 0, 1), 0.52);
      const chest = 0.265 * Math.pow(Math.max(0.001, 1 - u * 0.88), 0.82);
      // Slight gape indentation under front snout for recessed gaping jaw cavity
      const jawRecess = 1 - 0.42 * (1 - smoothstep(0.04, 0.24, u));
      return Math.max(0.062, chest * chin * jawRecess + 0.028 * smoothstep(0.68, 1.0, u));
    },
    halfWidthZ: (u) => {
      const snout = Math.pow(clamp(u / 0.14, 0, 1), 0.46);
      const thorax = 0.268 * Math.pow(Math.max(0.001, 1 - u * 0.88), 0.84);
      return Math.max(0.048, thorax * snout);
    },
    superPower: (u) => lerp(2.45, 1.85, smoothstep(0.35, 0.92, u)),
    spineCurveY: (u) => 0.015 * Math.sin(u * Math.PI),
    mouthIndent: {
      uMax: 0.24,
      depth: 0.16,
      yOffset: -0.055,
    },
    operculumFlare: {
      u: 0.36,
      width: 0.075,
      amount: 0.034,
    },
  };

  const bodyGeo = createLoftedBodyGeometry(profile);
  bodyGeo.translate(bodyShiftX, 0, 0);
  alignSpineWeightsToBody(bodyGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(bodyGeo, trunkMatRes.material));

  // --- 2. SCULPTED SEGMENTED RIVETED BRONZE-COPPER BONY 3D ARMOR PLATES ---
  const armorParts: THREE.BufferGeometry[] = [];

  // (a) Cranial Head Shield Dome (x = +0.945 -> +0.40)
  // Curves smoothly downward at u -> 0 to wrap organically over the rounded armored snout beak (no boxy overhang!)
  const cranialShield = createCurvedArmorPlateGeometry({
    xStart: 0.945,
    xEnd: 0.40,
    widthFn: (u) => lerp(0.032, 0.278, Math.pow(clamp(u, 0, 1), 0.52)),
    yCenterFn: (u) => lerp(0.015, 0.138, Math.pow(clamp(u, 0, 1), 0.48)),
    archFn: (u, w) => {
      const noseSlope = smoothstep(0.0, 0.30, u);
      const dome = (0.020 + 0.188 * noseSlope) * Math.cos(w * Math.PI * 0.46);
      const dorsalKeel = 0.028 * Math.exp(-Math.pow(w / 0.22, 2)) * smoothstep(0.18, 0.85, u);
      return dome + dorsalKeel;
    },
    thicknessFn: (u) => lerp(0.012, 0.034, smoothstep(0.0, 0.25, u)),
    segU: 18,
    segW: 14,
    side: 'dorsal',
  });
  armorParts.push(cranialShield);

  // (b) Heavy Overlapping Thoracic Shoulder Cuirass Plate (x = +0.45 -> +0.10)
  const thoracicShield = createCurvedArmorPlateGeometry({
    xStart: 0.45,
    xEnd: 0.08,
    widthFn: (u) => lerp(0.285, 0.235, u),
    yCenterFn: (u) => lerp(0.125, 0.095, u),
    archFn: (u, w) => {
      const arch = lerp(0.23, 0.19, u) * Math.cos(w * Math.PI * 0.46);
      const medianCrest = 0.055 * Math.exp(-Math.pow(w / 0.2, 2)) * Math.sin(u * Math.PI);
      return arch + medianCrest;
    },
    thicknessFn: () => 0.036,
    segU: 14,
    segW: 14,
    side: 'dorsal',
  });
  armorParts.push(thoracicShield);

  // (c) Paired Suborbital Cheek Shields, Overhanging Armored Brow Ridges & Thoracic Flank Plates
  for (const side of ['left', 'right'] as const) {
    const sgn = side === 'left' ? 1 : -1;

    // Swept Cheek & Suborbital Armor Plate (smoothly tapered anterior bevel)
    const cheekPlate = createCurvedArmorPlateGeometry({
      xStart: 0.82,
      xEnd: 0.36,
      widthFn: (u) => lerp(0.052, 0.155, Math.pow(clamp(u, 0, 1), 0.58)),
      yCenterFn: (u) => lerp(0.015, -0.02, u),
      archFn: (u, w) => lerp(0.210, 0.285, u) * Math.cos(w * 0.58),
      thicknessFn: (u) => lerp(0.015, 0.030, smoothstep(0.0, 0.22, u)),
      segU: 12,
      segW: 10,
      side,
    });
    armorParts.push(cheekPlate);

    // Thoracic Lateral Shoulder Plate with flared posterior edge
    const shoulderPlate = createCurvedArmorPlateGeometry({
      xStart: 0.42,
      xEnd: 0.14,
      widthFn: (u) => lerp(0.18, 0.13, u),
      yCenterFn: (u) => lerp(-0.025, -0.04, u),
      archFn: (u, w) => lerp(0.295, 0.245, u) * Math.cos(w * 0.52),
      thicknessFn: () => 0.032,
      segU: 10,
      segW: 10,
      side,
    });
    armorParts.push(shoulderPlate);

    // Fierce Overhanging Armored Brow Ridge scowling over each eye!
    const browRidge = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.84, 0.125, sgn * 0.185),
        new THREE.Vector3(0.72, 0.175, sgn * 0.252),
        new THREE.Vector3(0.57, 0.155, sgn * 0.268),
      ],
      (t) => 0.028 + 0.016 * Math.sin(t * Math.PI),
      12,
      8,
      true,
    );
    armorParts.push(browRidge);

    // Lateral armored shoulder guard spike protecting pectoral fin base
    const guardSpike = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.32, -0.11, sgn * 0.265),
        new THREE.Vector3(0.18, -0.13, sgn * 0.315),
        new THREE.Vector3(0.05, -0.14, sgn * 0.325),
      ],
      (t) => lerp(0.034, 0.008, t),
      10,
      8,
      true,
    );
    armorParts.push(guardSpike);
  }

  const mergedArmor = mergeBufferGeometries(armorParts);
  projectBodyFlankUvs(mergedArmor, frontX, bodyLength, 0.34);
  alignSpineWeightsToBody(mergedArmor, bodyLength, frontX);
  group.add(new THREE.Mesh(mergedArmor, armorPlateMatRes.material));

  // Riveted bony armor studs & suture ribs along cranial/thoracic seams
  const rivetParts: THREE.BufferGeometry[] = [];
  for (const sgn of [-1, 1] as const) {
    // Cranial-thoracic joint rivet seam
    for (let i = 0; i < 6; i++) {
      const f = i / 5;
      const ang = f * 1.15;
      const rx = lerp(0.44, 0.38, f);
      const ry = 0.325 * Math.cos(ang) - 0.01;
      const rz = sgn * (0.295 * Math.sin(ang) + 0.035);
      const stud = new THREE.SphereGeometry(0.017, 8, 6);
      stud.scale(1.1, 0.75, 1.1);
      stud.translate(rx, ry, rz);
      rivetParts.push(stud);
    }
    // Posterior thoracic rim studs
    for (let i = 0; i < 5; i++) {
      const f = i / 4;
      const ang = f * 1.05;
      const rx = lerp(0.14, 0.17, f);
      const ry = 0.275 * Math.cos(ang) - 0.01;
      const rz = sgn * (0.255 * Math.sin(ang) + 0.03);
      const stud = new THREE.SphereGeometry(0.015, 8, 6);
      stud.translate(rx, ry, rz);
      rivetParts.push(stud);
    }
  }
  const mergedRivets = mergeBufferGeometries(rivetParts);
  alignSpineWeightsToBody(mergedRivets, bodyLength, frontX);
  group.add(new THREE.Mesh(mergedRivets, rivetMatRes.material));

  // --- 3. RECESSED DARK GAPING JAWS + SELF-SHARPENING IVORY-BONE GUILLOTINE TOOTH-PLATES! ---
  // Dark recessed abyssal oral throat cavity
  const throatMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#090504'),
    roughness: 0.94,
    metalness: 0.0,
  });
  const throatMesh = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), throatMat);
  throatMesh.position.set(0.68, -0.045, 0);
  throatMesh.scale.set(0.95, 0.68, 0.95);
  group.add(throatMesh);

  // Upper Ivory-Bone Guillotine Shearing Blades (mounted rigidly under upper armored snout!)
  const upperBoneParts: THREE.BufferGeometry[] = [];
  for (const sgn of [-1, 1] as const) {
    // Anterior piercing fang-cusp blade (iconic front fang-like shear projection!)
    const frontFang = new THREE.ConeGeometry(0.034, 0.115, 8);
    frontFang.scale(0.65, 1.0, 1.25);
    frontFang.rotateX(Math.PI); // point straight downward (-Y)
    frontFang.rotateZ(-0.18);
    frontFang.translate(0.905, -0.018, sgn * 0.068);
    upperBoneParts.push(frontFang);

    // Secondary fang-cusp shear projection
    const midFang = new THREE.ConeGeometry(0.036, 0.105, 8);
    midFang.scale(0.85, 1.0, 0.9);
    midFang.rotateX(Math.PI);
    midFang.rotateZ(-0.12);
    midFang.translate(0.815, -0.025, sgn * 0.145);
    upperBoneParts.push(midFang);

    // Sweeping razor-edged lateral guillotine shear-plate blade
    const shearBlade = createCurvedFinGeometry({
      rootCurve: [
        [0.88, 0.035, sgn * 0.08],
        [0.77, 0.02, sgn * 0.175],
        [0.62, -0.015, sgn * 0.21],
      ],
      outerCurve: [
        [0.86, -0.062, sgn * 0.085],
        [0.75, -0.068, sgn * 0.178],
        [0.60, -0.072, sgn * 0.205],
      ],
      subdivisionsU: 6,
      subdivisionsV: 10,
      baseThickness: 0.016,
      tipThickness: 0.002,
      flexWeight: 0,
      sideSign: sgn,
    });
    upperBoneParts.push(shearBlade);
  }
  group.add(new THREE.Mesh(mergeBufferGeometries(upperBoneParts), boneBladeMat));

  // Articulated Lower Armored Jaw + Lower Ivory-Bone Guillotine Tooth-Plates!
  const lowerJawGroup = new THREE.Group();
  lowerJawGroup.name = 'dunkleosteus-guillotine-jaw';
  lowerJawGroup.position.set(0.50, -0.145, 0); // Hinge pivot point!
  group.add(lowerJawGroup);

  // Heavy bronze-armored lower mandible arch (relative to hinge at 0.50, -0.145, 0)
  const lowerMandibleGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.0, 0.02, -0.22),
      new THREE.Vector3(0.22, -0.045, -0.19),
      new THREE.Vector3(0.39, -0.032, -0.08),
      new THREE.Vector3(0.43, -0.025, 0.0),
      new THREE.Vector3(0.39, -0.032, 0.08),
      new THREE.Vector3(0.22, -0.045, 0.19),
      new THREE.Vector3(0.0, 0.02, 0.22),
    ],
    (t) => 0.042 + 0.020 * Math.sin(t * Math.PI),
    24,
    10,
    true,
  );
  lowerJawGroup.add(new THREE.Mesh(lowerMandibleGeo, jawArmorMat));

  // Chin armor guard under lower jaw
  const chinShieldGeo = new THREE.SphereGeometry(0.14, 14, 10);
  chinShieldGeo.scale(1.35, 0.42, 0.95);
  chinShieldGeo.translate(0.22, -0.065, 0);
  lowerJawGroup.add(new THREE.Mesh(chinShieldGeo, jawArmorMat));

  // Lower Ivory-Bone Fang Projections & Guillotine Shear Blades
  const lowerBoneParts: THREE.BufferGeometry[] = [];
  for (const sgn of [-1, 1] as const) {
    // Massive upward-curved lower anterior fang-like shear prong!
    const lowerFang = new THREE.ConeGeometry(0.034, 0.118, 8);
    lowerFang.scale(0.68, 1.0, 1.15);
    lowerFang.rotateZ(0.22); // angle slightly backward/inward into upper shear notch
    lowerFang.translate(0.405, 0.038, sgn * 0.062);
    lowerBoneParts.push(lowerFang);

    // Lower bone guillotine shear edge
    const lowerBlade = createCurvedFinGeometry({
      rootCurve: [
        [0.37, -0.015, sgn * 0.085],
        [0.24, -0.025, sgn * 0.175],
        [0.09, -0.005, sgn * 0.205],
      ],
      outerCurve: [
        [0.36, 0.072, sgn * 0.08],
        [0.23, 0.062, sgn * 0.168],
        [0.08, 0.052, sgn * 0.198],
      ],
      subdivisionsU: 6,
      subdivisionsV: 10,
      baseThickness: 0.015,
      tipThickness: 0.002,
      flexWeight: 0,
      sideSign: sgn,
    });
    lowerBoneParts.push(lowerBlade);
  }
  lowerJawGroup.add(new THREE.Mesh(mergeBufferGeometries(lowerBoneParts), boneBladeMat));

  // --- 4. FIERCE PREDATOR EYES UNDER ARMORED BROW RIDGES ---
  group.add(
    createAnatomicalEyePair({
      x: 0.70,
      y: 0.095,
      z: 0.22,
      radius: 0.062,
      irisColor: '#f59e0b',
      slitPupil: true,
      yawOffset: 0.28,
    }),
  );

  // --- 5. SWEPT PREDATORY FINS & POWERFUL HETEROCERCAL SHARK-LIKE TAIL ---
  const dorsalGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.24, 0.175, 0],
      [-0.40, 0.145, 0],
      [-0.56, 0.115, 0],
    ],
    outerCurve: [
      [-0.38, 0.36, 0],
      [-0.54, 0.33, 0],
      [-0.64, 0.18, 0],
    ],
    subdivisionsU: 10,
    subdivisionsV: 14,
    baseThickness: 0.020,
    tipThickness: 0.003,
    flexWeight: 0.85,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(dorsalGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(dorsalGeo, medianFinMatRes.material));

  const analGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.36, -0.125, 0],
      [-0.48, -0.105, 0],
      [-0.58, -0.088, 0],
    ],
    outerCurve: [
      [-0.46, -0.23, 0],
      [-0.58, -0.21, 0],
      [-0.65, -0.13, 0],
    ],
    subdivisionsU: 8,
    subdivisionsV: 10,
    baseThickness: 0.015,
    tipThickness: 0.003,
    flexWeight: 0.85,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(analGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(analGeo, medianFinMatRes.material));

  // Powerful asymmetric Devonian heterocercal shark-like tail (reaches x ≈ -1.18!)
  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [-0.72, 0.088, 0],
      [-0.78, 0.0, 0],
      [-0.74, -0.078, 0],
    ],
    outerCurve: [
      [-1.18, 0.42, 0],
      [-0.95, 0.02, 0],
      [-1.02, -0.26, 0],
    ],
    subdivisionsU: 14,
    subdivisionsV: 24,
    baseThickness: 0.024,
    tipThickness: 0.003,
    flexWeight: 1.15,
    sideSign: 0,
    bodyLength,
  });
  alignSpineWeightsToBody(caudalGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(caudalGeo, medianFinMatRes.material));

  // Powerful swept pectoral fins emerging cleanly behind thoracic armor shield
  const pectorals: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(0.18, -0.145, sgn * 0.245);
    const pectGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.08, 0.02, 0],
        [-0.02, 0.0, 0],
        [-0.12, -0.01, 0],
      ],
      outerCurve: [
        [-0.10, -0.08, sgn * 0.36],
        [-0.28, -0.12, sgn * 0.42],
        [-0.36, -0.06, sgn * 0.18],
      ],
      subdivisionsU: 12,
      subdivisionsV: 16,
      baseThickness: 0.022,
      tipThickness: 0.003,
      flexWeight: 0.85,
      sideSign: sgn,
      camber: sgn * 0.014,
    });
    pivot.add(new THREE.Mesh(pectGeo, pairedFinMatRes.material));
    group.add(pivot);
    pectorals.push({ pivot, sgn });
  }

  // Paired pelvic stabilizing fins
  for (const sgn of [-1, 1] as const) {
    const pelvGeo = createCurvedFinGeometry({
      rootCurve: [
        [-0.16, -0.165, sgn * 0.10],
        [-0.26, -0.15, sgn * 0.085],
        [-0.34, -0.135, sgn * 0.065],
      ],
      outerCurve: [
        [-0.26, -0.22, sgn * 0.22],
        [-0.38, -0.23, sgn * 0.23],
        [-0.44, -0.18, sgn * 0.12],
      ],
      subdivisionsU: 8,
      subdivisionsV: 10,
      baseThickness: 0.014,
      tipThickness: 0.002,
      flexWeight: 0.8,
      sideSign: sgn,
      bodyLength,
    });
    alignSpineWeightsToBody(pelvGeo, bodyLength, frontX);
    group.add(new THREE.Mesh(pelvGeo, medianFinMatRes.material));
  }

  const update = (params: Fish3DUpdateParams): void => {
    for (const u of allUniforms) {
      updateUnderwaterUniforms(u, params);
    }

    // Menacing rhythmic breathing gape / bone-shearing jaw snap!
    const breathGape = 0.08 + 0.075 * (0.5 + 0.5 * Math.sin(params.timeSec * 1.65));
    const aggressiveGape = params.scaredLevel * (0.20 + 0.08 * Math.sin(params.timeSec * 7.5));
    lowerJawGroup.rotation.z = -(breathGape + aggressiveGape);

    // Subtle predator banking on pectorals
    for (const { pivot, sgn } of pectorals) {
      const glide = Math.sin(params.phase * 0.55 + (sgn > 0 ? 0 : 0.3));
      pivot.rotation.x = sgn * (0.04 + 0.06 * glide + params.turnBend * 0.14);
    }
  };

  return {
    group,
    species,
    hitRadiusScale: 1.18,
    update,
    dispose: () => disposeInstanceResources(group),
  };
}

function buildAnomalocaris(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 1.44;
  const bodyShiftX = -0.05; // head front at +0.67 (raptorial arms reach +1.06), tail base at -0.77 (fan reaches -1.14)
  const frontX = bodyLength * 0.5 + bodyShiftX;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.042; // Sleek subtle body undulation letting the 11 flap pairs steal the show!
  const swimFreq = 4.8;

  // Iridescent burnt-amber / coral-crimson Cambrian arthropod carapace material
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    color: textures.albedoMap ? '#ffffff' : '#ea580c',
    roughness: 0.24,
    metalness: 0.30,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
    bumpScale: 0.036,
    rimColor: '#38bdf8',
    rimStrength: 0.68,
    sssColor: '#fb923c',
    sssStrength: 0.34,
    causticsIntensity: 0.38,
  });

  // Translucent iridescent swimming flaps material (articulated per-pair in JS for traveling wave!)
  const flapMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: false,
    swimAmp: bodyLength * 0.022,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#f97316',
    opacity: 0.86,
    transparent: true,
    depthWrite: false,
    roughness: 0.20,
    metalness: 0.22,
    clearcoat: 0.86,
    rimColor: '#7dd3fc',
    rimStrength: 0.78,
    sssColor: '#38bdf8',
    sssStrength: 0.66,
  });

  // Shimmering multi-bladed tail fan material (follows rear body wave!)
  const tailFanMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: textures.finAlbedoMap ? '#ffffff' : '#fb923c',
    opacity: 0.84,
    transparent: true,
    depthWrite: false,
    roughness: 0.18,
    metalness: 0.26,
    clearcoat: 0.90,
    rimColor: '#38bdf8',
    rimStrength: 0.82,
    sssColor: '#38bdf8',
    sssStrength: 0.68,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    flapMatRes.uniforms,
    tailFanMatRes.uniforms,
  ];

  // --- 1. Sleek Laterally-Wide Segmented Iridescent Amber-Coral Body ---
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 52,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.12, 0, 1), 0.45);
      // Slight subtle rhythmic segmentation ripple along the dorsal spine!
      const segRipple = 1 + 0.055 * Math.sin(u * 11 * Math.PI * 2);
      const arch = 0.132 * Math.sin(Math.pow(clamp(u * 0.94 + 0.03, 0, 1), 0.72) * Math.PI);
      return Math.max(0.038, arch * nose * segRipple + 0.032 * smoothstep(0.7, 1.0, u));
    },
    ventralY: (u) => {
      const nose = Math.pow(clamp(u / 0.12, 0, 1), 0.48);
      const flatBelly = 0.088 * Math.sin(Math.pow(clamp(u * 0.92 + 0.04, 0, 1), 0.74) * Math.PI);
      return Math.max(0.030, flatBelly * nose + 0.025 * smoothstep(0.7, 1.0, u));
    },
    halfWidthZ: (u) => {
      const head = Math.pow(clamp(u / 0.12, 0, 1), 0.44);
      const wideBody = 0.245 * Math.sin(Math.pow(clamp(u * 0.90 + 0.05, 0, 1), 0.72) * Math.PI);
      const headCarapace = 0.045 * Math.exp(-Math.pow((u - 0.10) / 0.08, 2));
      return Math.max(0.052, (wideBody + headCarapace) * head);
    },
    superPower: (u) => lerp(2.45, 2.05, u),
    spineCurveY: (u) => 0.01 * Math.sin(u * Math.PI),
  };

  const bodyGeo = createLoftedBodyGeometry(profile);
  bodyGeo.translate(bodyShiftX, 0, 0);
  alignSpineWeightsToBody(bodyGeo, bodyLength, frontX);
  group.add(new THREE.Mesh(bodyGeo, bodyMatRes.material));

  // 11 sculpted overlapping dorsal tergite carapace armor ribs along the back!
  const tergiteParts: THREE.BufferGeometry[] = [];
  const tergiteMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#c2410c'),
    emissive: new THREE.Color('#431407'),
    emissiveIntensity: 0.18,
    roughness: 0.22,
    metalness: 0.36,
    clearcoat: 0.92,
  });
  for (let i = 0; i < 11; i++) {
    const f = i / 10;
    const u = lerp(0.18, 0.88, f);
    const x = frontX - u * bodyLength;
    const halfW = profile.halfWidthZ(u) * 0.92;
    const topY = profile.dorsalY(u) + 0.008;
    const rib = createTaperedTubeGeometry(
      [
        new THREE.Vector3(x - 0.022, topY * 0.32, -halfW),
        new THREE.Vector3(x + 0.008, topY * 0.94, -halfW * 0.48),
        new THREE.Vector3(x + 0.018, topY * 1.08, 0),
        new THREE.Vector3(x + 0.008, topY * 0.94, halfW * 0.48),
        new THREE.Vector3(x - 0.022, topY * 0.32, halfW),
      ],
      (t) => (0.012 + 0.008 * Math.sin(t * Math.PI)) * (1 - f * 0.32),
      14,
      6,
      true,
    );
    alignSpineWeightsToBody(rib, bodyLength, frontX);
    tergiteParts.push(rib);
  }
  group.add(new THREE.Mesh(mergeBufferGeometries(tergiteParts), tergiteMat));

  // Iconic circular ventral oral cone ("pineapple-slice" mouth underneath the head!)
  const oralConeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#d97706'),
    roughness: 0.32,
    metalness: 0.25,
    clearcoat: 0.72,
  });
  const oralCone = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.020, 10, 18), oralConeMat);
  oralCone.rotation.x = Math.PI / 2;
  oralCone.position.set(0.49, -0.072, 0);
  group.add(oralCone);

  const oralCenterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1c0904'),
    roughness: 0.9,
  });
  const oralCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.02, 16), oralCenterMat);
  oralCenter.position.set(0.49, -0.068, 0);
  group.add(oralCenter);

  // --- 2. 11 PAIRS OF OVERLAPPING UNDULATING LATERAL 3D SWIMMING FLAPS ALONG ±Z! ---
  const lateralFlaps: { pivot: THREE.Group; sgn: 1 | -1; idx: number }[] = [];
  const FLAP_PAIRS = 11;

  for (let i = 0; i < FLAP_PAIRS; i++) {
    const f = i / (FLAP_PAIRS - 1); // 0 = anterior, 1 = posterior
    const uBody = lerp(0.18, 0.88, f);
    const xAttach = frontX - uBody * bodyLength;
    const zAttach = profile.halfWidthZ(uBody) * 0.86;
    const yAttach = -0.012;

    // Classic Anomalocaris flap envelope: broadest around flaps 3–6, tapering toward head and tail
    const env = Math.sin(Math.pow(clamp(f * 0.86 + 0.10, 0, 1), 0.78) * Math.PI);
    const flapSpan = 0.145 + 0.245 * env; // widest reaches |z| ≈ 0.58!
    const flapChordHalf = 0.072 + 0.044 * env; // generous overlap between adjacent flaps!

    for (const sgn of [-1, 1] as const) {
      const pivot = new THREE.Group();
      pivot.name = `anomalocaris-flap-${i}-${sgn > 0 ? 'L' : 'R'}`;
      pivot.position.set(xAttach, yAttach, sgn * zAttach);

      // Sleek swept overlapping teardrop wing-flap blade
      const flapGeo = createCurvedFinGeometry({
        rootCurve: [
          [flapChordHalf * 0.95, 0.008, 0],
          [0.0, 0.0, 0],
          [-flapChordHalf * 0.95, -0.008, 0],
        ],
        outerCurve: [
          [flapChordHalf * 0.42, 0.012, sgn * flapSpan * 0.86],
          [-flapChordHalf * 0.35, 0.0, sgn * flapSpan],
          [-flapChordHalf * 1.18, -0.012, sgn * flapSpan * 0.58],
        ],
        subdivisionsU: 8,
        subdivisionsV: 10,
        baseThickness: 0.012,
        tipThickness: 0.002,
        flexWeight: 1.0,
        sideSign: sgn,
        camber: 0.010,
      });

      pivot.add(new THREE.Mesh(flapGeo, flapMatRes.material));
      group.add(pivot);
      lateralFlaps.push({ pivot, sgn, idx: i });
    }
  }

  // --- 3. TWIN CURVED MULTI-SEGMENTED FRONT RAPTORIAL GRASPING APPENDAGES + VENTRAL SPINES! ---
  const appendageMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#c2410c'),
    emissive: new THREE.Color('#451a03'),
    emissiveIntensity: 0.14,
    roughness: 0.26,
    metalness: 0.32,
    clearcoat: 0.86,
  });
  const spineClawMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#fed7aa'),
    emissive: new THREE.Color('#7c2d12'),
    emissiveIntensity: 0.12,
    roughness: 0.22,
    metalness: 0.15,
    clearcoat: 0.88,
  });

  const raptorialArms: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  for (const sgn of [-1, 1] as const) {
    const pivot = new THREE.Group();
    pivot.name = sgn > 0 ? 'anomalocaris-raptorial-left' : 'anomalocaris-raptorial-right';
    pivot.position.set(0.61, -0.015, sgn * 0.105);

    // Sweeping curled raptorial arm centerline (reaches out to local +0.44 -> global x ≈ +1.05)
    const armPoints = [
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.14, -0.015, sgn * 0.055),
      new THREE.Vector3(0.28, -0.065, sgn * 0.072),
      new THREE.Vector3(0.38, -0.145, sgn * 0.045),
      new THREE.Vector3(0.41, -0.235, sgn * 0.005),
      new THREE.Vector3(0.34, -0.275, sgn * -0.025),
    ];
    const armCurve = new THREE.CatmullRomCurve3(armPoints, false, 'centripetal');

    // Segmented nodular carapace radius profile (12 authentic arthrodial segments!)
    const armGeo = createTaperedTubeGeometry(
      armPoints,
      (t) => lerp(0.046, 0.011, Math.pow(t, 0.85)) * (0.86 + 0.22 * Math.abs(Math.sin(t * 11 * Math.PI))),
      32,
      12,
      true,
    );
    pivot.add(new THREE.Mesh(armGeo, appendageMat));

    // Delicate curved paired ventral grasping spines lining the inner arch of each appendage!
    const clawSpineParts: THREE.BufferGeometry[] = [];
    for (let s = 1; s <= 9; s++) {
      const t = s / 10.5;
      const pt = armCurve.getPoint(t);
      const tang = armCurve.getTangent(t).normalize();
      // Inward-downward normal pointing toward the prey-grasping center
      const downIn = new THREE.Vector3(-tang.y * 0.55 - 0.35, -0.82, -sgn * 0.28).normalize();
      const spineLen = lerp(0.105, 0.042, t) * (0.8 + 0.3 * Math.sin(t * Math.PI));

      for (const lateralPair of [-0.014, 0.014]) {
        const base = pt.clone().add(new THREE.Vector3(0, -0.012, lateralPair));
        const mid = base.clone().addScaledVector(downIn, spineLen * 0.55);
        const tip = base
          .clone()
          .addScaledVector(downIn, spineLen)
          .add(new THREE.Vector3(-0.018, 0.008, -sgn * 0.012));

        const needle = createTaperedTubeGeometry(
          [base, mid, tip],
          (u) => lerp(0.0085, 0.0018, u),
          6,
          6,
          true,
        );
        clawSpineParts.push(needle);
      }
    }
    pivot.add(new THREE.Mesh(mergeBufferGeometries(clawSpineParts), spineClawMat));

    group.add(pivot);
    raptorialArms.push({ pivot, sgn });
  }

  // --- 4. TWIN PROMINENT STALKED FACETED SAPPHIRE COMPOUND EYES! ---
  const eyeStalkMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#9a3412'),
    roughness: 0.30,
    metalness: 0.28,
    clearcoat: 0.80,
  });
  // Rich deep-sapphire faceted ommatidia material tuned to stay vivid under ACES Filmic (zero whiteout!)
  const compoundSapphireMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0a3d91'),
    emissive: new THREE.Color('#0284c7'),
    emissiveIntensity: 0.34,
    roughness: 0.16,
    metalness: 0.56,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    flatShading: true,
  });
  // Delicate crystalline gloss coat preserving deep sapphire facet contrast
  const compoundCorneaMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#38bdf8'),
    roughness: 0.04,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });

  const eyeStalks: { pivot: THREE.Group; sgn: 1 | -1 }[] = [];
  // Faceted icosahedron with flatShading renders crisp sapphire compound-eye ommatidia glints!
  const compoundBulbGeo = new THREE.IcosahedronGeometry(0.068, 2);
  const compoundGlassGeo = new THREE.SphereGeometry(0.074, 20, 14);
  const eyeCollarGeo = new THREE.TorusGeometry(0.045, 0.011, 8, 16);

  for (const sgn of [-1, 1] as const) {
    const stalkGroup = new THREE.Group();
    stalkGroup.name = sgn > 0 ? 'anomalocaris-eye-left' : 'anomalocaris-eye-right';
    stalkGroup.position.set(0.56, 0.065, sgn * 0.145);

    const stalkGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.075, 0.045, sgn * 0.065),
        new THREE.Vector3(0.145, 0.095, sgn * 0.115),
      ],
      (t) => lerp(0.032, 0.024, t),
      10,
      10,
      true,
    );
    stalkGroup.add(new THREE.Mesh(stalkGeo, eyeStalkMat));

    const eyeTip = new THREE.Group();
    eyeTip.position.set(0.155, 0.102, sgn * 0.122);

    const collar = new THREE.Mesh(eyeCollarGeo, eyeStalkMat);
    collar.rotation.y = sgn > 0 ? 0.55 : -0.55;
    collar.rotation.x = sgn * 0.35;
    collar.position.set(-0.025, -0.018, -sgn * 0.02);
    eyeTip.add(collar);

    const bulb = new THREE.Mesh(compoundBulbGeo, compoundSapphireMat);
    bulb.scale.set(1.18, 0.92, 0.92);
    eyeTip.add(bulb);

    const glass = new THREE.Mesh(compoundGlassGeo, compoundCorneaMat);
    glass.scale.set(1.18, 0.94, 0.94);
    eyeTip.add(glass);

    stalkGroup.add(eyeTip);
    group.add(stalkGroup);
    eyeStalks.push({ pivot: stalkGroup, sgn });
  }

  // --- 5. BROAD MULTI-BLADED SHIMMERING FAN TAIL + TWIN TRAILING TAIL STREAMERS! ---
  const tailTiers: { xOff: number; spreadZ: number; liftY: number; lenX: number; roll: number }[] = [
    { xOff: -0.71, spreadZ: 0.30, liftY: 0.18, lenX: 0.28, roll: 0.58 },
    { xOff: -0.75, spreadZ: 0.34, liftY: 0.11, lenX: 0.34, roll: 0.30 },
    { xOff: -0.79, spreadZ: 0.26, liftY: 0.03, lenX: 0.37, roll: 0.08 },
  ];

  const tailBladeParts: THREE.BufferGeometry[] = [];
  for (const tier of tailTiers) {
    for (const sgn of [-1, 1] as const) {
      const blade = createCurvedFinGeometry({
        rootCurve: [
          [tier.xOff + 0.04, 0.015, sgn * 0.035],
          [tier.xOff, 0.0, sgn * 0.03],
          [tier.xOff - 0.05, -0.01, sgn * 0.02],
        ],
        outerCurve: [
          [tier.xOff - tier.lenX * 0.55, tier.liftY * 1.1, sgn * tier.spreadZ],
          [tier.xOff - tier.lenX, tier.liftY * 0.72, sgn * tier.spreadZ * 0.88],
          [tier.xOff - tier.lenX * 0.92, tier.liftY * 0.15, sgn * tier.spreadZ * 0.28],
        ],
        subdivisionsU: 10,
        subdivisionsV: 12,
        baseThickness: 0.012,
        tipThickness: 0.002,
        flexWeight: 1.1,
        sideSign: sgn,
        bodyLength,
      });
      alignSpineWeightsToBody(blade, bodyLength, frontX);
      tailBladeParts.push(blade);
    }
  }
  group.add(new THREE.Mesh(mergeBufferGeometries(tailBladeParts), tailFanMatRes.material));

  // Twin slender trailing rear tail streamers (cerci/furcae) reaching x ≈ -1.16
  const streamerParts: THREE.BufferGeometry[] = [];
  for (const sgn of [-1, 1] as const) {
    const streamer = createTaperedTubeGeometry(
      [
        new THREE.Vector3(-0.77, 0.0, sgn * 0.028),
        new THREE.Vector3(-0.96, 0.02, sgn * 0.055),
        new THREE.Vector3(-1.16, 0.04, sgn * 0.085),
      ],
      (t) => lerp(0.014, 0.0025, t),
      14,
      8,
      true,
    );
    alignSpineWeightsToBody(streamer, bodyLength, frontX);
    streamerParts.push(streamer);
  }
  group.add(new THREE.Mesh(mergeBufferGeometries(streamerParts), tergiteMat));

  const update = (params: Fish3DUpdateParams): void => {
    for (const u of allUniforms) {
      updateUnderwaterUniforms(u, params);
    }

    // HYPNOTIC METACHRONAL TRAVELING WAVE ACROSS ALL 11 PAIRS OF LATERAL SWIMMING FLAPS!
    const waveSpeed = 1.48 + params.scaredLevel * 0.95;
    const flapAmp = 0.34 + params.scaredLevel * 0.18;
    for (const { pivot, sgn, idx } of lateralFlaps) {
      const wavePhase = params.phase * waveSpeed - idx * 0.56;
      const bankBias = params.turnBend * sgn * 0.16;
      // Dorsoventral undulating ripple (roll around X) + feathering pitch (around Z)
      pivot.rotation.x = sgn * (Math.sin(wavePhase) * flapAmp + bankBias);
      pivot.rotation.z = Math.cos(wavePhase) * 0.14;
      pivot.rotation.y = sgn * 0.06 * Math.sin(wavePhase - 0.4);
    }

    // Articulated front raptorial grasping appendages reach & curl smoothly!
    const armCurl = 0.12 * Math.sin(params.timeSec * 1.4) + params.scaredLevel * 0.24;
    for (const { pivot, sgn } of raptorialArms) {
      const alt = Math.sin(params.timeSec * 1.9 + (sgn > 0 ? 0 : 1.1));
      pivot.rotation.z = armCurl + 0.08 * alt;
      pivot.rotation.y = sgn * (0.08 + 0.10 * Math.cos(params.timeSec * 1.3) - params.scaredLevel * 0.12);
    }

    // Subtle watchful sway on stalked faceted sapphire compound eyes (controlled glow prevents ACES whiteout)
    for (const { pivot, sgn } of eyeStalks) {
      pivot.rotation.y = sgn * (0.04 * Math.sin(params.timeSec * 1.2));
      pivot.rotation.z = 0.03 * Math.cos(params.timeSec * 0.9);
    }
    const eyeGlow = (params.lightMode ? 0.24 : 0.38) * (1 + 0.16 * Math.sin(params.timeSec * 2.6) + params.scaredLevel * 0.28);
    compoundSapphireMat.emissiveIntensity = eyeGlow;
  };

  return {
    group,
    species,
    hitRadiusScale: 1.22,
    update,
    dispose: () => disposeInstanceResources(group),
  };
}

export const buildPrehistoric3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const headStyle = species.traits?.headStyle;
  if (species.id === 'dunkleosteus' || headStyle === 'dunkleosteus') {
    return buildDunkleosteus(species, textures);
  }
  if (species.id === 'anomalocaris' || headStyle === 'anomalocaris') {
    return buildAnomalocaris(species, textures);
  }
  return buildCoelacanth(species, textures);
};
