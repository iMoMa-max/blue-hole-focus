/**
 * 3D Cephalopod & Pelagic Jewel Sculpted Builders for Blue Hole Focus (Phase 2).
 *
 * Exports 3 museum-grade `Fish3DBuilderFn` archetypes covering 6 species:
 * 1. `buildSquid3D`    — `giant-squid`, `reef-squid`, `firefly-squid`, `cuttlefish`
 * 2. `buildNautilus3D` — `chambered-nautilus` (true 3D logarithmic spiral chambered shell)
 * 3. `buildSeaAngel3D` — `sea-angel` (crystal-clear translucent fairy + glowing heart + flapping wings)
 *
 * Coordinate & UV Convention (matching `geometryUtils.ts`, `underwaterMaterial.ts`, `textureGenerator.ts`):
 * - Local space: +X Forward, -X Backward, +Y Dorsal (up), -Y Ventral (down), ±Z Lateral.
 * - Centered near (0, 0, 0) with canonical total span ≈ 1.9–2.2 local units.
 * - All CanvasTextures use `flipY = false` (UV `v = 0` top / dorsal -> `v = 1` bottom / ventral).
 * - Disposal strictly disposes only instance-created geometries & materials — NEVER shared cached textures.
 */

import * as THREE from 'three';
import type { FishSpecies } from '../../fishCatalog';
import {
  createAnatomicalEyePair,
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
  createBioluminescentGlowMaterial,
  createUnderwaterFishMaterial,
  updateUnderwaterUniforms,
} from '../underwaterMaterial';

// ============================================================================
// Shared Math, Geometry, Bloom Sprite & Safe Disposal Helpers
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
 * Ensures explicit `aSpineT` and `aFinFlex` attributes exist on any BufferGeometry
 * so custom GPU underwater vertex shaders deform deterministically on all GPUs.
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

  const existingSpine = geometry.getAttribute('aSpineT');
  const existingFlex = geometry.getAttribute('aFinFlex');

  if (spineTFn || !existingSpine) {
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

  if (finFlexFn || !existingFlex) {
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
 * Merges multiple BufferGeometries (position, normal, uv, aSpineT, aFinFlex, index)
 * into a single lean BufferGeometry and disposes all source fragments immediately.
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
 * Computes twist-free Bishop parallel-transport frames along a 3D Catmull-Rom curve.
 */
function sampleCurveFrames(
  curve: THREE.CatmullRomCurve3,
  samples: number,
  initialUp = new THREE.Vector3(0, 1, 0),
): {
  points: THREE.Vector3[];
  tangents: THREE.Vector3[];
  normals: THREE.Vector3[];
  binormals: THREE.Vector3[];
} {
  const points: THREE.Vector3[] = new Array(samples + 1);
  const tangents: THREE.Vector3[] = new Array(samples + 1);
  const normals: THREE.Vector3[] = new Array(samples + 1);
  const binormals: THREE.Vector3[] = new Array(samples + 1);

  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    points[i] = curve.getPoint(t);
    tangents[i] = curve.getTangent(t).normalize();
  }

  const t0 = tangents[0];
  const ref =
    Math.abs(t0.dot(initialUp)) < 0.92 ? initialUp.clone() : new THREE.Vector3(0, 0, 1);
  normals[0] = ref.addScaledVector(t0, -ref.dot(t0)).normalize();
  binormals[0] = new THREE.Vector3().crossVectors(t0, normals[0]).normalize();

  const q = new THREE.Quaternion();
  for (let i = 1; i <= samples; i++) {
    q.setFromUnitVectors(tangents[i - 1], tangents[i]);
    const n = normals[i - 1].clone().applyQuaternion(q);
    n.addScaledVector(tangents[i], -n.dot(tangents[i]));
    if (n.lengthSq() < 1e-8) {
      n.copy(normals[i - 1]);
    } else {
      n.normalize();
    }
    normals[i] = n;
    binormals[i] = new THREE.Vector3().crossVectors(tangents[i], n).normalize();
  }

  return { points, tangents, normals, binormals };
}

/**
 * Safely disposes all instance-owned geometries and materials (Meshes & Sprites) under `root`.
 * NEVER disposes shared cached textures (`SpeciesThreeTextures` or module-level bloom textures).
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

let cachedSoftRadialGlowTexture: THREE.CanvasTexture | null = null;

/**
 * Returns a cached neutral white Gaussian radial-gradient glow texture that fades smoothly
 * to zero alpha well before the square edge (zero hard bubble rim or quad border).
 * Tinted via `SpriteMaterial.color` for firefly-squid sapphire photophores & sea-angel heart bloom.
 * Returns `null` safely in headless Node/Vitest environments.
 */
function getOrCreateSoftRadialGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  if (cachedSoftRadialGlowTexture) {
    return cachedSoftRadialGlowTexture;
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
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.14, 'rgba(255, 255, 255, 0.78)');
  grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.36)');
  grad.addColorStop(0.56, 'rgba(255, 255, 255, 0.11)');
  grad.addColorStop(0.80, 'rgba(255, 255, 255, 0.015)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  cachedSoftRadialGlowTexture = tex;
  return tex;
}

// ============================================================================
// 1. SQUID & CUTTLEFISH BUILDER (`giant-squid`, `reef-squid`, `firefly-squid`, `cuttlefish`)
// ============================================================================

/**
 * Builds the continuous wrap-around 3D undulating neon skirt fin for `cuttlefish`
 * wrapping smoothly from the +Z front collar all the way around the rounded -X rear mantle rim
 * to the -Z front collar as a sealed closed 3D ribbon volume.
 *
 * UV layout matches `finAlbedoMap` / `finAlphaMap`:
 * - `u ∈ [0, 1]`: mantle attachment root (`u = 0`) -> ruffled translucent neon outer margin (`u = 1`)
 * - `v ∈ [0, 1]`: perimeter around mantle (front +Z -> rear -> front -Z)
 */
function createCuttlefishSkirtGeometry(opts: {
  mantleCenterX: number;
  mantleHalfLen: number;
  mantleHalfW: number;
  finWidth: number;
  baseY: number;
  segmentsPerimeter?: number;
  segmentsWidth?: number;
}): THREE.BufferGeometry {
  const {
    mantleCenterX,
    mantleHalfLen,
    mantleHalfW,
    finWidth,
    baseY,
    segmentsPerimeter = 72,
    segmentsWidth = 8,
  } = opts;

  const rows = segmentsPerimeter + 1;
  const cols = segmentsWidth + 1;
  const faceVertCount = rows * cols;
  const totalVerts = faceVertCount * 2;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const spineTs = new Float32Array(totalVerts);
  const finFlexes = new Float32Array(totalVerts);

  // Sweep around the mantle lateral contour: angle theta = +0.26*PI (right front collar) -> PI (rear -X) -> 1.74*PI (left front collar)
  const thetaStart = Math.PI * 0.24;
  const thetaEnd = Math.PI * 1.76;

  for (let ip = 0; ip < rows; ip++) {
    const v = ip / segmentsPerimeter;
    const theta = lerp(thetaStart, thetaEnd, v);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Oval mantle rim point (tucked slightly inside mantle flank so wave heave never detaches)
    const taperRear = 1 - 0.10 * smoothstep(-0.3, -1.0, cosT);
    const innerX = mantleCenterX + cosT * mantleHalfLen * 0.96;
    const innerZ = sinT * mantleHalfW * 0.88 * taperRear;

    // Outward normal direction in XZ plane
    const nxRaw = cosT / Math.max(mantleHalfLen, 0.1);
    const nzRaw = sinT / Math.max(mantleHalfW, 0.1);
    const nLen = Math.hypot(nxRaw, nzRaw) || 1;
    const oxDir = nxRaw / nLen;
    const ozDir = nzRaw / nLen;

    // Graceful width envelope: tapers smoothly into front collar tips & subtly dips at rear cleft
    const endTaper = Math.sin(v * Math.PI);
    const collarEase = Math.pow(clamp(endTaper, 0, 1), 0.42);
    const rearNotch = 1 - 0.34 * Math.exp(-Math.pow((v - 0.5) / 0.065, 2));
    const localFinW = finWidth * collarEase * rearNotch;

    // Built-in gentle organic cuttlefish skirt ruffle undulation in Y
    const ruffleAmp = 0.036 * collarEase;
    const rufflePhase = v * Math.PI * 10.0;

    for (let iw = 0; iw < cols; iw++) {
      const u = iw / segmentsWidth;
      const k = ip * cols + iw;

      const reach = localFinW * u;
      const px = innerX + oxDir * reach;
      const pz = innerZ + ozDir * reach;
      const pyMid =
        baseY -
        0.028 * Math.pow(u, 1.3) +
        Math.sin(rufflePhase + u * 1.1) * ruffleAmp * Math.pow(u, 1.2);

      // Thick fleshy root tapering to delicate luminous translucent edge
      const halfThick = lerp(0.017, 0.0032, Math.pow(u, 1.1)) * (0.45 + 0.55 * collarEase);

      const topIdx = k;
      const botIdx = faceVertCount + k;

      positions[topIdx * 3] = px;
      positions[topIdx * 3 + 1] = pyMid + halfThick;
      positions[topIdx * 3 + 2] = pz;

      positions[botIdx * 3] = px;
      positions[botIdx * 3 + 1] = pyMid - halfThick;
      positions[botIdx * 3 + 2] = pz;

      uvs[topIdx * 2] = u;
      uvs[topIdx * 2 + 1] = v;
      uvs[botIdx * 2] = u;
      uvs[botIdx * 2 + 1] = v;

      // Normalized longitudinal coordinate for traveling wave + radial flex weight
      const spineVal = clamp((0.75 - px) / 1.85, 0, 1.25);
      const flexVal = Math.pow(u, 1.35) * (0.28 + 0.72 * collarEase);

      spineTs[topIdx] = spineVal;
      spineTs[botIdx] = spineVal;
      finFlexes[topIdx] = flexVal;
      finFlexes[botIdx] = flexVal;
    }
  }

  // Tangent check on top (+Y) face:
  // Increasing ip (theta increases CCW around mantle from +Z -> -X -> -Z): dP/dip runs backward along -X on +Z side.
  // Increasing iw (outward): dP/diw runs along +Z on +Z side.
  // (dP/dip) × (dP/diw) = (-X) × (+Z) = +Y (UPWARD OUTWARD!).
  const indices: number[] = [];
  for (let ip = 0; ip < segmentsPerimeter; ip++) {
    for (let iw = 0; iw < segmentsWidth; iw++) {
      const a = ip * cols + iw;
      const b = (ip + 1) * cols + iw;
      const c = (ip + 1) * cols + (iw + 1);
      const d = ip * cols + (iw + 1);

      // Top (+Y) outward
      indices.push(a, b, d);
      indices.push(b, c, d);

      // Bottom (-Y) outward
      const ba = faceVertCount + a;
      const bb = faceVertCount + b;
      const bc = faceVertCount + c;
      const bd = faceVertCount + d;
      indices.push(ba, bd, bb);
      indices.push(bb, bd, bc);
    }
  }

  // Seal outer ruffled margin (iw = segmentsWidth)
  for (let ip = 0; ip < segmentsPerimeter; ip++) {
    const t0 = ip * cols + segmentsWidth;
    const t1 = (ip + 1) * cols + segmentsWidth;
    const b0 = faceVertCount + t0;
    const b1 = faceVertCount + t1;
    indices.push(t0, b0, t1);
    indices.push(t1, b0, b1);
  }
  // Seal inner root rim (iw = 0)
  for (let ip = 0; ip < segmentsPerimeter; ip++) {
    const t0 = ip * cols;
    const t1 = (ip + 1) * cols;
    const b0 = faceVertCount + t0;
    const b1 = faceVertCount + t1;
    indices.push(t0, t1, b0);
    indices.push(t1, b1, b0);
  }
  // Seal front collar end caps (ip = 0 and ip = segmentsPerimeter)
  for (let iw = 0; iw < segmentsWidth; iw++) {
    const t0 = iw;
    const t1 = iw + 1;
    indices.push(t0, t1, faceVertCount + t0);
    indices.push(t1, faceVertCount + t1, faceVertCount + t0);

    const last = segmentsPerimeter * cols + iw;
    indices.push(last, faceVertCount + last, last + 1);
    indices.push(last + 1, faceVertCount + last, faceVertCount + last + 1);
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

/**
 * Builds the bespoke Flamboyant Cuttlefish (`cuttlefish`) with broad oval cuttlebone mantle,
 * dorsal papillae ridges, continuous wrap-around undulating neon rainbow skirt fin,
 * authentic horizontal W-shaped slit eyes, and compact forward-tucked arms!
 */
function buildCuttlefishVariant(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const root = new THREE.Group();
  root.name = `cuttlefish-${species.id}`;

  const bodyRig = new THREE.Group();
  bodyRig.position.x = 0.04;
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // 1. Broad Oval Laterally-Flattened Cuttlebone Mantle + Head Capsule (u = 0 front head +X -> u = 1 oval rear -X)
  const bodyLength = 1.48;
  const mantleCenterX = -0.18;

  const evalCuttleHeight = (u: number, dorsal: boolean): number => {
    if (u <= 0 || u >= 1) return 0;
    const snoutRound = Math.pow(Math.sin(clamp(u / 0.22, 0, 1) * Math.PI * 0.5), 0.58);
    const rearRound = Math.pow(Math.sin(clamp((1 - u) / 0.26, 0, 1) * Math.PI * 0.5), 0.55);
    const neckPinch = 1 - 0.16 * Math.exp(-Math.pow((u - 0.21) / 0.065, 2));
    const midArch = Math.sin(Math.pow(clamp((u - 0.12) / 0.88, 0, 1), 0.88) * Math.PI);
    const base = dorsal
      ? (0.145 + 0.115 * midArch) * neckPinch
      : (0.115 + 0.062 * midArch) * neckPinch;
    return base * snoutRound * rearRound;
  };

  const mantleGeo = createLoftedBodyGeometry({
    length: bodyLength,
    segmentsLength: 52,
    segmentsRadial: 32,
    dorsalY: (u) => evalCuttleHeight(u, true),
    ventralY: (u) => evalCuttleHeight(u, false),
    halfWidthZ: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const frontRound = Math.pow(Math.sin(clamp(u / 0.20, 0, 1) * Math.PI * 0.5), 0.56);
      const rearRound = Math.pow(Math.sin(clamp((1 - u) / 0.28, 0, 1) * Math.PI * 0.5), 0.54);
      const neckPinch = 1 - 0.22 * Math.exp(-Math.pow((u - 0.20) / 0.06, 2));
      const cuttleDome = 0.215 + 0.145 * Math.sin(Math.pow(clamp((u - 0.10) / 0.90, 0, 1), 0.82) * Math.PI);
      return cuttleDome * neckPinch * frontRound * rearRound;
    },
    superPower: (u) => lerp(2.1, 2.55, smoothstep(0.18, 0.55, u)),
    spineCurveY: (u) => 0.025 * Math.sin(u * Math.PI) - 0.02 * smoothstep(0.0, 0.22, 1 - u),
  });
  mantleGeo.translate(mantleCenterX, 0.02, 0);

  // Anchor anterior head/eyes tightly (`aSpineT -> 0.96`) while rear cuttlebone mantle breathes softly
  ensureUnderwaterAttributes(
    mantleGeo,
    (x) => clamp(0.18 + smoothstep(-0.65, 0.42, x) * 0.78, 0.12, 0.96),
    () => 0,
  );

  // Sculpted dorsal skin papillae crests & protective fleshy eyelids (iconic Flamboyant Cuttlefish silhouette!)
  const bodyParts: THREE.BufferGeometry[] = [mantleGeo];
  const papillaStations: [number, number, number, number][] = [
    [0.02, 0.23, 0.14, 0.038],
    [-0.28, 0.24, 0.17, 0.044],
    [-0.56, 0.20, 0.14, 0.036],
  ];
  for (const [px, py, pz, r] of papillaStations) {
    for (const sideSign of [1, -1] as const) {
      const pPts = [
        new THREE.Vector3(px + 0.07, py - 0.03, sideSign * pz),
        new THREE.Vector3(px, py + r * 0.85, sideSign * (pz + 0.02)),
        new THREE.Vector3(px - 0.08, py - 0.02, sideSign * pz),
      ];
      const pGeo = createTaperedTubeGeometry(pPts, (t) => r * Math.sin(t * Math.PI) + 0.008, 10, 8, true);
      ensureUnderwaterAttributes(pGeo, () => 0.42, () => 0);
      bodyParts.push(pGeo);
    }
  }
  // Protective fleshy supraorbital brow ridges arching above cuttlefish eyes
  for (const sideSign of [1, -1] as const) {
    const browPts = [
      new THREE.Vector3(0.47, 0.11, sideSign * 0.18),
      new THREE.Vector3(0.36, 0.195, sideSign * 0.24),
      new THREE.Vector3(0.24, 0.135, sideSign * 0.22),
    ];
    const browGeo = createTaperedTubeGeometry(
      browPts,
      (t) => 0.034 * Math.sin(t * Math.PI) + 0.014,
      12,
      8,
      true,
    );
    ensureUnderwaterAttributes(browGeo, () => 0.96, () => 0);
    bodyParts.push(browGeo);
  }

  const mergedMantleGeo = mergeBufferGeometries(bodyParts, true);

  const mantleMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: false,
    bodyLength: 1.85,
    swimAmp: 0.055,
    swimFreq: 4.0,
    roughness: 0.26,
    metalness: 0.08,
    clearcoat: 0.88,
    clearcoatRoughness: 0.14,
    bumpScale: 0.032,
    rimColor: '#fde047',
    rimStrength: 0.68,
    sssColor: '#f43f5e',
    sssStrength: 0.34,
    emissiveIntensity: 1.25,
    causticsIntensity: 0.44,
  });
  liveUniforms.push(mantleMatObj.uniforms);

  const mantleMesh = new THREE.Mesh(mergedMantleGeo, mantleMatObj.material);
  mantleMesh.name = 'cuttlefish-mantle';
  bodyRig.add(mantleMesh);

  // 2. Continuous Undulating Neon Rainbow Skirt Fin wrapping around BOTH sides & rear rim!
  const skirtGeo = createCuttlefishSkirtGeometry({
    mantleCenterX: -0.26,
    mantleHalfLen: 0.68,
    mantleHalfW: 0.33,
    finWidth: 0.23,
    baseY: -0.02,
    segmentsPerimeter: 76,
    segmentsWidth: 9,
  });

  const skirtMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'rajiform',
    isFin: true,
    bodyLength: 1.85,
    swimAmp: 0.105,
    swimFreq: 7.4,
    color: textures.finAlbedoMap ? '#ffffff' : '#fde047',
    opacity: 0.88,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.20,
    metalness: 0.10,
    clearcoat: 0.92,
    clearcoatRoughness: 0.10,
    rimColor: '#fde047',
    rimStrength: 0.95,
    sssColor: '#f43f5e',
    sssStrength: 0.88,
    causticsIntensity: 0.34,
  });
  // Add luminous neon magenta-gold chromatophore wave emissive glow to the skirt fin!
  skirtMatObj.material.emissive.set('#f43f5e');
  skirtMatObj.material.emissiveIntensity = 0.55;
  liveUniforms.push(skirtMatObj.uniforms);

  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMatObj.material);
  skirtMesh.name = 'cuttlefish-neon-skirt-fin';
  bodyRig.add(skirtMesh);

  // 3. Authentic Horizontal W-Shaped Slit Cephalopod Eyes!
  const eyePair = createAnatomicalEyePair({
    x: 0.36,
    y: 0.085,
    z: 0.215,
    radius: 0.082,
    irisColor: species.traits?.eyeColor ?? '#fde047',
    slitPupil: true,
    yawOffset: 0.34,
  });
  // Rotate +90° around local Z so the slit is horizontal, and add glossy obsidian W-pupil upper wave bridge!
  const wCrestGeo = new THREE.TorusGeometry(0.022, 0.0085, 8, 16, Math.PI);
  const wCrestMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#020408'),
    roughness: 0.05,
    metalness: 0.1,
    clearcoat: 1.0,
  });
  for (const eyeGroup of eyePair.children) {
    eyeGroup.rotation.z = Math.PI * 0.5;
    // Two tiny dark curved pupil arcs along local Y (which is horizontal after 90° Z rotation) forming the iconic W-slit!
    const lobeA = new THREE.Mesh(wCrestGeo, wCrestMat);
    lobeA.position.set(0.008, -0.020, 0.048);
    lobeA.rotation.z = -Math.PI * 0.5;
    eyeGroup.add(lobeA);

    const lobeB = new THREE.Mesh(wCrestGeo, wCrestMat);
    lobeB.position.set(0.008, 0.020, 0.048);
    lobeB.rotation.z = -Math.PI * 0.5;
    eyeGroup.add(lobeB);
  }
  bodyRig.add(eyePair);

  // 4. Compact Forward-Tucked Cuttlefish Arms (8 sculpted tucked arms + 2 ventral walking arms) at +X!
  const armPivot = new THREE.Group();
  armPivot.name = 'cuttlefish-tucked-arms';
  bodyRig.add(armPivot);

  const armParts: THREE.BufferGeometry[] = [];
  const suckerParts: THREE.BufferGeometry[] = [];
  const armConfigs: {
    sideSign: 1 | -1;
    startY: number;
    startZ: number;
    len: number;
    droopY: number;
    flareZ: number;
    baseR: number;
    isWalkingArm?: boolean;
  }[] = [
    // Upper tucked crown pair
    { sideSign: 1, startY: 0.085, startZ: 0.055, len: 0.42, droopY: -0.05, flareZ: 0.03, baseR: 0.048 },
    { sideSign: -1, startY: 0.085, startZ: -0.055, len: 0.42, droopY: -0.05, flareZ: -0.03, baseR: 0.048 },
    // Upper-lateral cheek pair
    { sideSign: 1, startY: 0.03, startZ: 0.105, len: 0.44, droopY: -0.09, flareZ: 0.06, baseR: 0.050 },
    { sideSign: -1, startY: 0.03, startZ: -0.105, len: 0.44, droopY: -0.09, flareZ: -0.06, baseR: 0.050 },
    // Lower-lateral tucked pair
    { sideSign: 1, startY: -0.035, startZ: 0.10, len: 0.45, droopY: -0.12, flareZ: 0.05, baseR: 0.048 },
    { sideSign: -1, startY: -0.035, startZ: -0.10, len: 0.45, droopY: -0.12, flareZ: -0.05, baseR: 0.048 },
    // Lower chin pair
    { sideSign: 1, startY: -0.08, startZ: 0.05, len: 0.40, droopY: -0.14, flareZ: 0.02, baseR: 0.044 },
    { sideSign: -1, startY: -0.08, startZ: -0.05, len: 0.40, droopY: -0.14, flareZ: -0.02, baseR: 0.044 },
    // Iconic Flamboyant Cuttlefish broad ventral paddle "walking" arms!
    { sideSign: 1, startY: -0.11, startZ: 0.12, len: 0.36, droopY: -0.20, flareZ: 0.13, baseR: 0.044, isWalkingArm: true },
    { sideSign: -1, startY: -0.11, startZ: -0.12, len: 0.36, droopY: -0.20, flareZ: -0.13, baseR: 0.044, isWalkingArm: true },
  ];

  for (const cfg of armConfigs) {
    const sx = 0.46;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const x = sx + cfg.len * t;
      // Graceful tucked beak-cone convergence at tip for main 8 arms, downward curl for ventral walking arms
      const conePinch = cfg.isWalkingArm ? 1.0 : lerp(1.0, 0.34, Math.pow(t, 1.3));
      const y =
        cfg.startY * conePinch +
        cfg.droopY * Math.pow(t, 1.45) +
        (cfg.isWalkingArm ? 0 : 0.03 * Math.sin(t * Math.PI));
      const z = cfg.startZ * conePinch + cfg.flareZ * Math.sin(t * Math.PI * 0.85);
      pts.push(new THREE.Vector3(x, y, z));
    }

    const rFn = (t: number) => lerp(cfg.baseR, 0.011, Math.pow(t, 0.78));
    const aGeo = createTaperedTubeGeometry(pts, rFn, 16, 8, true);
    armParts.push(aGeo);

    // Subtle pale inner sucker beads along tucked arms
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    for (let s = 0; s < 5; s++) {
      const t = lerp(0.22, 0.82, s / 4);
      const p = curve.getPoint(t);
      const r = clamp(rFn(t) * 0.28, 0.005, 0.014);
      const bead = new THREE.SphereGeometry(r, 6, 5);
      bead.translate(p.x, p.y - rFn(t) * 0.65, p.z * 0.82);
      ensureUnderwaterAttributes(bead, () => t, () => t);
      suckerParts.push(bead);
    }
  }

  const armMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 1.85,
    swimAmp: 0.042,
    swimFreq: 3.6,
    color: textures.albedoMap ? '#ffffff' : species.primaryColor,
    opacity: 1.0,
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
    roughness: 0.28,
    metalness: 0.06,
    clearcoat: 0.82,
    rimColor: '#fde047',
    rimStrength: 0.62,
    sssColor: '#f43f5e',
    sssStrength: 0.36,
    causticsIntensity: 0.36,
  });
  armMatObj.material.map = textures.albedoMap;
  armMatObj.material.bumpMap = textures.bumpMap;
  armMatObj.material.emissiveMap = textures.emissiveMap;
  armMatObj.material.emissive.set(textures.emissiveMap ? '#ffffff' : '#000000');
  armMatObj.material.emissiveIntensity = textures.emissiveMap ? 1.15 : 0.0;
  armMatObj.material.alphaMap = null;
  armMatObj.material.alphaTest = 0;
  liveUniforms.push(armMatObj.uniforms);

  const armsGeo = mergeBufferGeometries(armParts, true);
  armPivot.add(new THREE.Mesh(armsGeo, armMatObj.material));

  const suckerMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 1.85,
    swimAmp: 0.042,
    swimFreq: 3.6,
    color: '#fef08a',
    opacity: 1.0,
    transparent: false,
    depthWrite: true,
    roughness: 0.34,
    clearcoat: 0.6,
    rimColor: '#fde047',
    rimStrength: 0.3,
  });
  liveUniforms.push(suckerMatObj.uniforms);
  armPivot.add(new THREE.Mesh(mergeBufferGeometries(suckerParts, true), suckerMatObj.material));

  const neonColorA = new THREE.Color('#f43f5e');
  const neonColorB = new THREE.Color('#fde047');
  const neonColorTmp = new THREE.Color();

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.85 });
    }

    // Hovering cuttlefish buoyancy poise + subtle forward arm-cone tuck/breathing
    bodyRig.position.y = Math.sin(params.phase * 0.85) * 0.036;
    bodyRig.rotation.z = Math.sin(params.phase * 0.7) * 0.04;
    bodyRig.rotation.x = clamp(-params.turnBend * 0.16, -0.22, 0.22);

    armPivot.rotation.z = Math.sin(params.phase * 0.95) * 0.055;
    // Sync eyes cleanly with tiny GPU octopus vertical breathing bob
    eyePair.position.y =
      Math.sin(params.phase * 0.8) * 0.055 * (1 + params.scaredLevel * 0.58) * 0.09;

    // Flamboyant Cuttlefish chromatophore neon wave pulsing along skirt & zebra mantle!
    const darkBoost = params.lightMode ? 0.88 : 1.22;
    const chromaWave = 0.5 + 0.5 * Math.sin(params.timeSec * 3.2);
    neonColorTmp.copy(neonColorA).lerp(neonColorB, chromaWave);
    skirtMatObj.material.emissive.copy(neonColorTmp);
    skirtMatObj.material.emissiveIntensity =
      (0.45 + 0.35 * chromaWave + params.scaredLevel * 0.9) * darkBoost;

    if (textures.emissiveMap) {
      const pulse = (1.1 + 0.35 * Math.sin(params.timeSec * 2.8) + params.scaredLevel * 1.1) * darkBoost;
      mantleMatObj.material.emissiveIntensity = pulse;
      armMatObj.material.emissiveIntensity = pulse;
    }
  };

  const dispose = () => {
    disposeInstanceResources(root);
  };

  return {
    group: root,
    species,
    hitRadiusScale: 1.12,
    update,
    dispose,
  };
}

/**
 * Builds the sleek hydrodynamic torpedo squids (`giant-squid`, `reef-squid`, `firefly-squid`)
 * oriented along natural jet-swimming direction (+X pointed mantle apex, -X streaming arms & tentacles).
 */
export const buildSquid3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  if (species.id === 'cuttlefish' || species.traits?.headStyle === 'cuttlefish') {
    return buildCuttlefishVariant(species, textures);
  }

  const isGiant = species.id === 'giant-squid' || species.traits?.headStyle === 'giant-squid';
  const isFirefly = species.id === 'firefly-squid';
  const isReef = species.id === 'reef-squid';

  const root = new THREE.Group();
  root.name = `squid-${species.id}`;

  const bodyRig = new THREE.Group();
  bodyRig.position.x = isGiant ? 0.11 : 0.05;
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // 1. Sleek Hydrodynamic Torpedo Mantle (`u = 0` pointed +X mantle apex -> `u = 1` collar rim)
  const mantleLength = isGiant ? 1.08 : isReef ? 1.04 : 1.00;
  const mantleCenterX = isGiant ? 0.46 : 0.44;
  const mantleMaxR = isGiant ? 0.205 : isReef ? 0.195 : 0.185;

  const evalMantleRadius = (u: number): number => {
    if (u <= 0) return 0;
    // Pointed torpedo apex (u = 0) swelling smoothly to full hydrodynamic cylinder -> subtle collar flare near u = 0.94
    const noseCone = Math.pow(Math.sin(clamp(u / 0.56, 0, 1) * Math.PI * 0.5), 0.72);
    const bodyTaper = lerp(1.0, 0.78, smoothstep(0.45, 0.92, u));
    const collarFlare = 1 + 0.08 * Math.exp(-Math.pow((u - 0.93) / 0.055, 2));
    const endCap = u > 0.95 ? Math.pow(Math.cos(((u - 0.95) / 0.05) * Math.PI * 0.5), 0.5) : 1.0;
    return mantleMaxR * noseCone * bodyTaper * collarFlare * endCap;
  };

  const mantleGeo = createLoftedBodyGeometry({
    length: mantleLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => evalMantleRadius(u) * 1.02,
    ventralY: (u) => evalMantleRadius(u) * 0.94,
    halfWidthZ: (u) => evalMantleRadius(u) * (isReef ? 1.06 : 0.98),
    superPower: () => 2.05,
    spineCurveY: (u) => 0.015 * Math.sin(u * Math.PI),
  });
  mantleGeo.translate(mantleCenterX, 0, 0);

  // Subtle breathing along mid-mantle (`aSpineT` near 0.15..0.55) while collar & head stay anchored (`0.96`)
  const mantleFrontX = mantleCenterX + mantleLength * 0.5;
  const mantleRearX = mantleCenterX - mantleLength * 0.5;

  ensureUnderwaterAttributes(
    mantleGeo,
    (x) => {
      const u = clamp((mantleFrontX - x) / mantleLength, 0, 1);
      // Peak breathing pulse in mid-mantle (u ≈ 0.55), anchored at fin tip & head collar
      return clamp(1.0 - Math.sin(u * Math.PI) * 0.78, 0.18, 0.96);
    },
    () => 0,
  );

  // Sculpted flared mantle collar rim + muscular cephalopod head capsule + ventral siphon funnel
  const bodyParts: THREE.BufferGeometry[] = [mantleGeo];

  const collarGeo = new THREE.TorusGeometry(mantleMaxR * 0.79, 0.024, 10, 28);
  collarGeo.rotateY(Math.PI * 0.5);
  collarGeo.scale(1.25, 0.96, 1.02);
  collarGeo.translate(mantleRearX + 0.03, 0, 0);
  ensureUnderwaterAttributes(collarGeo, () => 0.96, () => 0);
  bodyParts.push(collarGeo);

  // Muscular head + eye-socket neck capsule emerging cleanly from collar toward -X
  const headLen = 0.34;
  const headCenterX = mantleRearX - 0.11;
  const headGeo = createLoftedBodyGeometry({
    length: headLen,
    segmentsLength: 20,
    segmentsRadial: 24,
    dorsalY: (u) => {
      const s = Math.sin(u * Math.PI);
      return mantleMaxR * (0.64 + 0.14 * Math.exp(-Math.pow((u - 0.52) / 0.24, 2))) * Math.pow(Math.max(0, s), 0.45);
    },
    ventralY: (u) => {
      const s = Math.sin(u * Math.PI);
      return mantleMaxR * 0.62 * Math.pow(Math.max(0, s), 0.45);
    },
    halfWidthZ: (u) => {
      const s = Math.sin(u * Math.PI);
      return mantleMaxR * (0.68 + 0.16 * Math.exp(-Math.pow((u - 0.52) / 0.24, 2))) * Math.pow(Math.max(0, s), 0.45);
    },
    superPower: () => 2.1,
  });
  headGeo.translate(headCenterX, -0.005, 0);
  ensureUnderwaterAttributes(headGeo, () => 0.96, () => 0);
  bodyParts.push(headGeo);

  // Sculpted ventral jet-propulsion siphon funnel tucked below the collar
  const siphonPts = [
    new THREE.Vector3(mantleRearX + 0.06, -mantleMaxR * 0.58, 0),
    new THREE.Vector3(mantleRearX - 0.03, -mantleMaxR * 0.80, 0),
    new THREE.Vector3(mantleRearX - 0.13, -mantleMaxR * 0.86, 0),
  ];
  const siphonGeo = createTaperedTubeGeometry(siphonPts, (t) => lerp(0.052, 0.028, t), 10, 10, true);
  ensureUnderwaterAttributes(siphonGeo, () => 0.96, () => 0);
  bodyParts.push(siphonGeo);

  const mergedMantleGeo = mergeBufferGeometries(bodyParts, true);

  const mantleMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: false,
    bodyLength: 2.05,
    swimAmp: 0.072,
    swimFreq: 4.2,
    roughness: isGiant ? 0.26 : 0.16,
    metalness: isGiant ? 0.08 : 0.05,
    clearcoat: isGiant ? 0.86 : 0.96,
    clearcoatRoughness: isGiant ? 0.14 : 0.08,
    bumpScale: isGiant ? 0.032 : 0.020,
    opacity: isReef ? 0.82 : isFirefly ? 0.86 : 1.0,
    transparent: isReef || isFirefly,
    depthWrite: true,
    rimColor: isFirefly ? '#67e8f9' : isReef ? '#f9a8d4' : '#fca5a5',
    rimStrength: isFirefly ? 0.92 : isReef ? 0.82 : 0.60,
    sssColor: isFirefly ? '#38bdf8' : isReef ? '#f472b6' : '#ef4444',
    sssStrength: isGiant ? 0.24 : 0.58,
    emissiveIntensity: isFirefly ? 1.55 : isReef ? 0.85 : 0.45,
    causticsIntensity: 0.44,
  });
  liveUniforms.push(mantleMatObj.uniforms);

  const mantleMesh = new THREE.Mesh(mergedMantleGeo, mantleMatObj.material);
  mantleMesh.name = 'squid-mantle-head';
  bodyRig.add(mantleMesh);

  // 2. Sculpted Flared Arrowhead Diamond / Bigfin Stabilizing Fins (`createWingSurfaceGeometry`)
  const finParts: THREE.BufferGeometry[] = [];
  const finHalfSpan = isGiant ? 0.38 : isReef ? 0.37 : 0.34;
  const finTipX = mantleFrontX - 0.02;

  for (const mode of ['single-left', 'single-right'] as const) {
    const wingGeo = createWingSurfaceGeometry({
      mode,
      halfSpan: finHalfSpan,
      segmentsSpan: 18,
      segmentsChord: 16,
      leadingEdgeX: (s) => {
        if (isReef) {
          // Bigfin Reef Squid: graceful broad translucent swept oval fin hugging ~85% of mantle!
          return finTipX - 0.42 * Math.pow(s, 1.35) - 0.10 * s;
        }
        // Classic arrowhead spear/diamond squid fin swept cleanly back from mantle apex
        return finTipX - (isGiant ? 0.36 : 0.33) * Math.pow(s, 1.05);
      },
      trailingEdgeX: (s) => {
        if (isReef) {
          return mantleRearX + 0.10 + 0.24 * Math.pow(s, 1.6);
        }
        const rootRearX = finTipX - (isGiant ? 0.56 : 0.50);
        // Sweeps slightly forward toward the pointed diamond outer wingtip!
        return rootRearX + (isGiant ? 0.20 : 0.17) * Math.pow(s, 1.15);
      },
      thickness: (s) => lerp(isGiant ? 0.026 : 0.018, 0.0035, Math.pow(s, 0.72)),
      camberY: (s, c) =>
        0.045 * (1 - smoothstep(0.0, 0.55, s)) +
        0.018 * Math.sin(c * Math.PI) * Math.sin(s * Math.PI * 0.8),
    });
    // Seat seamlessly along the dorsal-lateral crest of the mantle
    wingGeo.translate(0, 0.032, 0);
    finParts.push(wingGeo);
  }

  const finsMergedGeo = mergeBufferGeometries(finParts, true);
  const finMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'rajiform',
    isFin: true,
    bodyLength: 2.05,
    swimAmp: isReef ? 0.072 : 0.048,
    swimFreq: isReef ? 6.0 : 4.2,
    opacity: isGiant ? 0.94 : 0.74,
    transparent: true,
    depthWrite: isGiant,
    side: THREE.DoubleSide,
    roughness: isGiant ? 0.28 : 0.16,
    clearcoat: 0.92,
    rimColor: isFirefly ? '#67e8f9' : isReef ? '#f472b6' : '#fca5a5',
    rimStrength: isGiant ? 0.55 : 0.88,
    sssColor: isFirefly ? '#38bdf8' : isReef ? '#f472b6' : '#ef4444',
    sssStrength: isGiant ? 0.36 : 0.84,
    causticsIntensity: 0.32,
  });
  liveUniforms.push(finMatObj.uniforms);

  const finsMesh = new THREE.Mesh(finsMergedGeo, finMatObj.material);
  finsMesh.name = 'squid-arrowhead-fins';
  bodyRig.add(finsMesh);

  // 3. Large Protruding Glossy Cephalopod Eyes (`createAnatomicalEyePair`)
  const eyeX = headCenterX - 0.02;
  const eyeY = 0.015;
  const eyeZ = mantleMaxR * 0.72;
  const eyeRadius = isGiant ? 0.088 : isReef ? 0.074 : 0.072;

  const eyePair = createAnatomicalEyePair({
    x: eyeX,
    y: eyeY,
    z: eyeZ,
    radius: eyeRadius,
    irisColor: species.traits?.eyeColor ?? (isGiant ? '#fde047' : '#38bdf8'),
    slitPupil: false,
    yawOffset: 0.18,
  });
  bodyRig.add(eyePair);

  // 4. 8 Smoothly Tapered 3D Arms + 2 Longer Club-Tipped Feeding Tentacles trailing gracefully toward -X!
  // All arms stay strictly on +Z (z >= +0.02) or -Z (z <= -0.02) so GPU `atan(pos.z, pos.x)` has ZERO seam jumps!
  const armBaseX = headCenterX - 0.12;
  const armParts: THREE.BufferGeometry[] = [];
  const suckerParts: THREE.BufferGeometry[] = [];
  const fireflyArmPhotoParts: THREE.BufferGeometry[] = [];

  interface SquidArmSpec {
    sideSign: 1 | -1;
    startY: number;
    startZ: number;
    length: number;
    spreadY: number;
    spreadZ: number;
    waveY: number;
    waveZ: number;
    baseRadius: number;
    isFeedingTentacle?: boolean;
    isVentralLanternArm?: boolean;
  }

  const baseArmLen = isGiant ? 0.72 : isReef ? 0.64 : 0.62;
  const tentacleLen = isGiant ? 0.89 : isReef ? 0.82 : 0.80;

  const squidArms: SquidArmSpec[] = [
    // Pair 1 (dorsal-inner arms)
    { sideSign: 1, startY: 0.082, startZ: 0.056, length: baseArmLen * 0.94, spreadY: 0.12, spreadZ: 0.09, waveY: 0.05, waveZ: 0.04, baseRadius: 0.034 },
    { sideSign: -1, startY: 0.082, startZ: -0.056, length: baseArmLen * 0.94, spreadY: 0.12, spreadZ: -0.09, waveY: -0.05, waveZ: -0.04, baseRadius: 0.034 },
    // Pair 2 (dorso-lateral arms)
    { sideSign: 1, startY: 0.032, startZ: 0.104, length: baseArmLen * 1.02, spreadY: 0.05, spreadZ: 0.16, waveY: -0.06, waveZ: 0.06, baseRadius: 0.037 },
    { sideSign: -1, startY: 0.032, startZ: -0.104, length: baseArmLen * 1.02, spreadY: 0.05, spreadZ: -0.16, waveY: 0.06, waveZ: -0.06, baseRadius: 0.037 },
    // Pair 3 (ventro-lateral arms)
    { sideSign: 1, startY: -0.036, startZ: 0.104, length: baseArmLen * 1.04, spreadY: -0.06, spreadZ: 0.15, waveY: 0.06, waveZ: -0.05, baseRadius: 0.037 },
    { sideSign: -1, startY: -0.036, startZ: -0.104, length: baseArmLen * 1.04, spreadY: -0.06, spreadZ: -0.15, waveY: -0.06, waveZ: 0.05, baseRadius: 0.037 },
    // Pair 4 (ventral arms — on firefly-squid, these carry the iconic triple sapphire lantern tips!)
    { sideSign: 1, startY: -0.086, startZ: 0.058, length: baseArmLen * 0.98, spreadY: -0.13, spreadZ: 0.09, waveY: -0.05, waveZ: 0.04, baseRadius: 0.035, isVentralLanternArm: true },
    { sideSign: -1, startY: -0.086, startZ: -0.058, length: baseArmLen * 0.98, spreadY: -0.13, spreadZ: -0.09, waveY: 0.05, waveZ: -0.04, baseRadius: 0.035, isVentralLanternArm: true },
    // 2 Longer Club-Tipped Feeding Tentacles (slender flexible stalks swelling into flattened diamond clubs!)
    { sideSign: 1, startY: -0.048, startZ: 0.082, length: tentacleLen, spreadY: -0.10, spreadZ: 0.24, waveY: 0.09, waveZ: 0.08, baseRadius: 0.024, isFeedingTentacle: true },
    { sideSign: -1, startY: -0.048, startZ: -0.082, length: tentacleLen, spreadY: -0.10, spreadZ: -0.24, waveY: -0.09, waveZ: -0.08, baseRadius: 0.024, isFeedingTentacle: true },
  ];

  for (let aIdx = 0; aIdx < squidArms.length; aIdx++) {
    const spec = squidArms[aIdx];
    const pts: THREE.Vector3[] = [];
    const steps = 9;

    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const x = armBaseX - spec.length * t;
      const y =
        spec.startY +
        spec.spreadY * Math.sin(Math.pow(t, 0.78) * Math.PI * 0.82) +
        spec.waveY * Math.sin(t * Math.PI * 2.0) * Math.pow(t, 1.15);
      const rawZ =
        spec.startZ +
        spec.spreadZ * Math.sin(Math.pow(t, 0.75) * Math.PI * 0.85) +
        spec.waveZ * Math.sin(t * Math.PI * 1.9 + 0.5) * Math.pow(t, 1.1);
      // Guarantee strict sign separation off z = 0 seam
      const z = spec.sideSign > 0 ? Math.max(0.052, rawZ) : Math.min(-0.052, rawZ);
      pts.push(new THREE.Vector3(x, y, z));
    }

    const radiusFn = (t: number): number => {
      if (spec.isFeedingTentacle) {
        // Slender elastic stalk (t ∈ [0, 0.74]) flaring into a sculpted hunting club (manus) at t ≈ 0.87!
        const stalk = lerp(spec.baseRadius, 0.015, smoothstep(0, 0.72, t));
        const clubSwell =
          (isGiant ? 0.036 : 0.026) * Math.exp(-Math.pow((t - 0.87) / 0.085, 2));
        const tipPinch = t > 0.92 ? lerp(1.0, 0.22, (t - 0.92) / 0.08) : 1.0;
        return Math.max(0.006, (stalk + clubSwell) * tipPinch);
      }
      return Math.max(0.007, lerp(spec.baseRadius, 0.008, Math.pow(t, 0.74)));
    };

    const aGeo = createTaperedTubeGeometry(pts, radiusFn, spec.isFeedingTentacle ? 30 : 22, 9, true);
    armParts.push(aGeo);

    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const frames = sampleCurveFrames(curve, 24, new THREE.Vector3(0, 1, 0));

    // Delicate inner sucker beads along arms & densely clustered along feeding tentacle clubs!
    const cupStations = spec.isFeedingTentacle
      ? [0.78, 0.82, 0.85, 0.88, 0.91, 0.94]
      : isGiant
        ? [0.16, 0.28, 0.40, 0.52, 0.64, 0.76, 0.88]
        : [0.22, 0.42, 0.62, 0.82];

    for (let c = 0; c < cupStations.length; c++) {
      const t = cupStations[c];
      const fi = Math.min(frames.points.length - 1, Math.round(t * 24));
      const p = frames.points[fi];
      const armR = radiusFn(t);
      const cupR = clamp(armR * (spec.isFeedingTentacle ? 0.36 : 0.32), 0.005, 0.018);

      // Push cup inward toward the central mouth axis (0, 0, 0)
      const inY = -Math.sign(p.y || 1) * armR * 0.45;
      const inZ = -spec.sideSign * armR * 0.62;
      const bead = new THREE.SphereGeometry(cupR, 6, 5);
      bead.translate(p.x, p.y + inY, p.z + inZ);
      ensureUnderwaterAttributes(bead, () => t, () => t);
      suckerParts.push(bead);
    }

    // Firefly Squid: iconic glowing sapphire photophore clusters on ventral arm tips + arm tips!
    if (isFirefly) {
      const photoTs = spec.isVentralLanternArm
        ? [0.76, 0.86, 0.96] // Iconic triple bright lantern pearls on each ventral arm!
        : spec.isFeedingTentacle
          ? [0.87, 0.95]
          : [0.90];
      for (const ptT of photoTs) {
        const p = curve.getPoint(ptT);
        const dotR = spec.isVentralLanternArm ? 0.022 : 0.015;
        const orb = new THREE.SphereGeometry(dotR, 8, 6);
        orb.translate(p.x, p.y, p.z);
        ensureUnderwaterAttributes(orb, () => ptT, () => ptT);
        fireflyArmPhotoParts.push(orb);
      }
    }
  }

  const armMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 2.05,
    swimAmp: isGiant ? 0.135 : 0.105,
    swimFreq: isGiant ? 4.4 : 4.8,
    color: textures.albedoMap ? '#ffffff' : species.primaryColor,
    opacity: isReef ? 0.86 : isFirefly ? 0.90 : 1.0,
    transparent: isReef || isFirefly,
    depthWrite: true,
    side: THREE.FrontSide,
    roughness: isGiant ? 0.28 : 0.18,
    metalness: 0.06,
    clearcoat: 0.88,
    bumpScale: 0.026,
    rimColor: isFirefly ? '#67e8f9' : isReef ? '#f472b6' : '#fca5a5',
    rimStrength: isFirefly ? 0.90 : isReef ? 0.80 : 0.56,
    sssColor: isFirefly ? '#38bdf8' : isReef ? '#f472b6' : '#ef4444',
    sssStrength: isGiant ? 0.28 : 0.55,
    causticsIntensity: 0.36,
  });
  armMatObj.material.map = textures.albedoMap;
  armMatObj.material.bumpMap = textures.bumpMap;
  armMatObj.material.emissiveMap = textures.emissiveMap;
  armMatObj.material.emissive.set(textures.emissiveMap ? '#ffffff' : '#000000');
  armMatObj.material.emissiveIntensity = textures.emissiveMap ? (isFirefly ? 1.45 : 0.75) : 0.0;
  armMatObj.material.alphaMap = null;
  armMatObj.material.alphaTest = 0;
  liveUniforms.push(armMatObj.uniforms);

  const armsMesh = new THREE.Mesh(mergeBufferGeometries(armParts, true), armMatObj.material);
  armsMesh.name = 'squid-8arms-2tentacles';
  bodyRig.add(armsMesh);

  // Merged pale sucker beads glued to identical GPU wave uniforms
  const suckerMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 2.05,
    swimAmp: isGiant ? 0.135 : 0.105,
    swimFreq: isGiant ? 4.4 : 4.8,
    color: isGiant ? '#fee2e2' : isFirefly ? '#bae6fd' : '#f0f9ff',
    opacity: 0.95,
    transparent: false,
    depthWrite: true,
    roughness: 0.34,
    clearcoat: 0.65,
    rimColor: '#e0f2fe',
    rimStrength: 0.35,
  });
  liveUniforms.push(suckerMatObj.uniforms);

  const suckersMesh = new THREE.Mesh(mergeBufferGeometries(suckerParts, true), suckerMatObj.material);
  suckersMesh.name = 'squid-suckers';
  bodyRig.add(suckersMesh);

  // 5. Firefly Squid Bioluminescent Sapphire Photophore Constellation (34 glowing 3D dots + soft glow sprites!)
  let fireflyMantlePhotoMat: THREE.MeshStandardMaterial | null = null;
  let fireflyArmPhotoMatObj: { material: THREE.MeshPhysicalMaterial; uniforms: UnderwaterUniforms } | null = null;
  const fireflyGlowSprites: { sprite: THREE.Sprite; phaseOffset: number; baseScale: number }[] = [];
  const fireflyMantleGroup = new THREE.Group();

  if (isFirefly) {
    fireflyMantleGroup.name = 'firefly-mantle-photophores';
    bodyRig.add(fireflyMantleGroup);

    const mantleDotParts: THREE.BufferGeometry[] = [];
    const glowTex = getOrCreateSoftRadialGlowTexture();

    // 32 shimmering sapphire photophores embedded cleanly on the outer translucent mantle surface
    const mantleStations = [0.16, 0.28, 0.40, 0.52, 0.64, 0.76, 0.86];
    let spriteIdx = 0;
    for (let si = 0; si < mantleStations.length; si++) {
      const u = mantleStations[si];
      const px = mantleFrontX - u * mantleLength;
      const rM = evalMantleRadius(u);
      const spineY = 0.015 * Math.sin(u * Math.PI);

      // Exact polar contour angles around the mantle cross-section (phi = 0 dorsal, PI/2 +Z flank, PI belly)
      const phis = si % 2 === 0 ? [-1.32, 1.32, -2.28, 2.28, Math.PI] : [-0.88, 0.88, -1.82, 1.82];
      for (const phi of phis) {
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        const rY = cosP >= 0 ? rM * 1.02 : rM * 0.94;
        const rZ = rM * 0.98;
        const py = spineY + cosP * rY * 1.015;
        const pz = sinP * rZ * 1.015;
        const dotR = phi === Math.PI ? 0.017 : 0.0145;
        const dotGeo = new THREE.SphereGeometry(dotR, 8, 6);
        dotGeo.translate(px, py, pz);
        mantleDotParts.push(dotGeo);

        if (glowTex && (phi === Math.PI || (si % 2 === 0 && Math.abs(phi) < 1.5))) {
          const spMat = new THREE.SpriteMaterial({
            map: glowTex,
            color: new THREE.Color(si % 3 === 0 ? '#a5f3fc' : '#38bdf8'),
            transparent: true,
            opacity: 0.58,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false,
          });
          const sp = new THREE.Sprite(spMat);
          const baseScale = 0.105 + (si % 2) * 0.025;
          sp.position.set(px, py, pz);
          sp.scale.set(baseScale, baseScale, 1);
          fireflyMantleGroup.add(sp);
          fireflyGlowSprites.push({ sprite: sp, phaseOffset: spriteIdx * 0.55, baseScale });
          spriteIdx += 1;
        }
      }
    }

    // 6 sub-ocular photophores curving beneath the left & right eyes (authentic Watasenia eye-necklace!)
    for (const sideSign of [1, -1] as const) {
      for (let oi = -1; oi <= 1; oi++) {
        const ox = eyeX + oi * 0.042;
        const oy = eyeY - eyeRadius * 0.96 + Math.abs(oi) * 0.012;
        const oz = sideSign * (eyeZ + eyeRadius * 0.25);
        const eyeDot = new THREE.SphereGeometry(0.013, 7, 5);
        eyeDot.translate(ox, oy, oz);
        mantleDotParts.push(eyeDot);
      }
    }

    fireflyMantlePhotoMat = createBioluminescentGlowMaterial('#38bdf8', 2.4);
    const mantlePhotoMesh = new THREE.Mesh(
      mergeBufferGeometries(mantleDotParts, true),
      fireflyMantlePhotoMat,
    );
    mantlePhotoMesh.name = 'firefly-mantle-ocular-photophores';
    fireflyMantleGroup.add(mantlePhotoMesh);

    // 16 wave-synced glowing sapphire photophores riding directly on the waving arms & ventral lantern tips!
    fireflyArmPhotoMatObj = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode: 'octopus',
      isFin: true,
      useSpeciesTexture: false,
      bodyLength: 2.05,
      swimAmp: 0.105,
      swimFreq: 4.8,
      color: '#e0f2fe',
      opacity: 0.98,
      transparent: true,
      depthWrite: true,
      roughness: 0.12,
      clearcoat: 1.0,
      rimColor: '#a5f3fc',
      rimStrength: 1.25,
      sssColor: '#38bdf8',
      sssStrength: 1.0,
    });
    fireflyArmPhotoMatObj.material.emissive.set('#38bdf8');
    fireflyArmPhotoMatObj.material.emissiveIntensity = 2.6;
    liveUniforms.push(fireflyArmPhotoMatObj.uniforms);

    const armPhotoMesh = new THREE.Mesh(
      mergeBufferGeometries(fireflyArmPhotoParts, true),
      fireflyArmPhotoMatObj.material,
    );
    armPhotoMesh.name = 'firefly-arm-tip-photophores';
    bodyRig.add(armPhotoMesh);
  }

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.85 });
    }

    // Sleek jet-propulsion surge glide & turn banking
    const jetSurge = Math.sin(params.phase * 1.15) * 0.032 * (1 + params.scaredLevel * 0.6);
    bodyRig.position.x = (isGiant ? 0.11 : 0.05) + jetSurge;
    bodyRig.position.y = Math.sin(params.phase * 0.8) * 0.034;
    bodyRig.rotation.z = Math.sin(params.phase * 0.85) * 0.04;
    bodyRig.rotation.x = clamp(-params.turnBend * 0.18, -0.24, 0.24);

    // Sync rigid eye pair & firefly mantle photophores to GPU mantle vertical pulse
    const mantleHoverY =
      Math.sin(params.phase * 0.8) * 0.072 * (1 + params.scaredLevel * 0.58) * 0.09;
    eyePair.position.y = mantleHoverY;
    if (isFirefly) {
      fireflyMantleGroup.position.y = mantleHoverY;
    }

    // Bioluminescent photophore shimmer for Firefly Squid & Reef Squid
    const darkBoost = params.lightMode ? 0.85 : 1.28;
    if (isFirefly && fireflyMantlePhotoMat && fireflyArmPhotoMatObj) {
      const sparkle = 2.0 + 0.75 * Math.sin(params.timeSec * 3.8) + params.scaredLevel * 1.6;
      fireflyMantlePhotoMat.emissiveIntensity = sparkle * darkBoost;
      fireflyArmPhotoMatObj.material.emissiveIntensity = (sparkle + 0.4) * darkBoost;

      for (const entry of fireflyGlowSprites) {
        const w = 0.5 + 0.5 * Math.sin(params.timeSec * 4.2 + entry.phaseOffset);
        const s = entry.baseScale * (0.78 + 0.42 * w + params.scaredLevel * 0.35);
        entry.sprite.scale.set(s, s, 1);
        entry.sprite.material.opacity = clamp((0.36 + 0.46 * w + params.scaredLevel * 0.22) * darkBoost, 0, 0.95);
      }
    } else if (textures.emissiveMap) {
      const shimmer = (isReef ? 0.75 : 0.45) + 0.28 * Math.sin(params.timeSec * 2.6);
      mantleMatObj.material.emissiveIntensity = shimmer * darkBoost;
      armMatObj.material.emissiveIntensity = shimmer * darkBoost;
    }
  };

  const dispose = () => {
    disposeInstanceResources(root);
  };

  return {
    group: root,
    species,
    hitRadiusScale: isGiant ? 1.18 : 1.08,
    update,
    dispose,
  };
};

// ============================================================================
// 2. CHAMBERED NAUTILUS BUILDER (`chambered-nautilus`)
// ============================================================================

/**
 * Generates a GENUINE 3D PLANISPIRAL LOGARITHMIC CHAMBERED NAUTILUS SHELL (`Nautilus pompilius`):
 * - Expanding involute logarithmic spiral tube (`2.5` full turns) with plump rounded lateral flanks
 * - Smooth natural involution embracing inner whorls down to recessed ±Z central umbilicus dimples
 * - Subtle calcareous growth-rib micro-relief along the spiral arc
 * - Rounded pearlescent aperture lip folding smoothly into a REAL hollow recessed living chamber!
 *
 * UV Layout (1:1 aligned with `textureGenerator.ts` #30, `flipY = false`):
 * - `u ∈ [0, 1]`: inner embryonic spiral apex (`u = 0`) -> outer living chamber aperture (`u = 1`)
 * - `v ∈ [0, 1]`: outer dorsal keel (`v = 0`) -> rounded ±Z lateral flanks (`v = 0.5`) -> inner umbilical seam (`v = 1.0`)
 */
function createLogarithmicNautilusShellGeometry(opts: {
  centerX: number;
  centerY: number;
  outerRadiusAtAperture: number;
  innerRadiusAtAperture: number;
  halfWidthAtAperture: number;
  growthRateB: number;
  turns: number;
  thetaEnd: number;
  segmentsSpiral?: number;
  segmentsRadial?: number;
}): THREE.BufferGeometry {
  const {
    centerX,
    centerY,
    outerRadiusAtAperture,
    innerRadiusAtAperture,
    halfWidthAtAperture,
    growthRateB,
    turns,
    thetaEnd,
    segmentsSpiral = 112,
    segmentsRadial = 32,
  } = opts;

  const thetaSpan = turns * Math.PI * 2;
  const thetaStart = thetaEnd - thetaSpan;
  const stride = segmentsRadial + 1;

  interface ShellRing {
    theta: number;
    rOuter: number;
    rInner: number;
    halfW: number;
    u: number;
    isApexPole: boolean;
    isInnerBackPole: boolean;
    recessDepth: number; // offset backward along -et inside hollow chamber
  }

  const rings: ShellRing[] = [];

  // 1. Sealed inner embryonic apex pole
  const startScale = Math.exp(-growthRateB * thetaSpan);
  rings.push({
    theta: thetaStart,
    rOuter: outerRadiusAtAperture * startScale * 0.55,
    rInner: outerRadiusAtAperture * startScale * 0.55,
    halfW: 0,
    u: 0,
    isApexPole: true,
    isInnerBackPole: false,
    recessDepth: 0,
  });

  // 2. Main logarithmic spiral body (t = 0 -> 1)
  for (let i = 0; i <= segmentsSpiral; i++) {
    const t = i / segmentsSpiral;
    const theta = thetaStart + t * thetaSpan;
    const scale = Math.exp(growthRateB * (theta - thetaEnd));

    // Subtle calcareous growth ribs catching specular light across the outer whorls
    const rib = 1 + 0.0085 * Math.sin(t * 96.0) * smoothstep(0.25, 0.85, t);
    // Gentle smooth flare at the living chamber aperture lip
    const lipFlare = 1 + 0.03 * smoothstep(0.92, 1.0, t);

    rings.push({
      theta,
      rOuter: outerRadiusAtAperture * scale * rib * lipFlare,
      rInner: innerRadiusAtAperture * scale,
      halfW: halfWidthAtAperture * scale * rib * lipFlare,
      u: t,
      isApexPole: false,
      isInnerBackPole: false,
      recessDepth: 0,
    });
  }

  // 3. Rounded aperture lip turning cleanly inward into a REAL hollow recessed living chamber!
  const lipThickness = 0.022;
  const recessSteps: { drOuter: number; drInner: number; dHalfW: number; depth: number; u: number }[] = [
    { drOuter: -lipThickness * 0.45, drInner: lipThickness * 0.25, dHalfW: -lipThickness * 0.45, depth: -0.016, u: 0.99 },
    { drOuter: -lipThickness * 1.0, drInner: lipThickness * 0.65, dHalfW: -lipThickness * 1.0, depth: 0.025, u: 0.96 },
    { drOuter: -lipThickness * 1.35, drInner: lipThickness * 0.95, dHalfW: -lipThickness * 1.35, depth: 0.14, u: 0.92 },
    { drOuter: -lipThickness * 1.75, drInner: lipThickness * 1.25, dHalfW: -lipThickness * 1.85, depth: 0.26, u: 0.88 },
  ];

  for (const st of recessSteps) {
    rings.push({
      theta: thetaEnd,
      rOuter: Math.max(innerRadiusAtAperture + 0.06, outerRadiusAtAperture * 1.03 + st.drOuter),
      rInner: innerRadiusAtAperture + st.drInner,
      halfW: Math.max(0.06, halfWidthAtAperture * 1.03 + st.dHalfW),
      u: st.u,
      isApexPole: false,
      isInnerBackPole: false,
      recessDepth: st.depth,
    });
  }

  // Close inner chamber septum wall deep inside the cavity so the mesh is 100% watertight
  const midRecessR = (outerRadiusAtAperture + innerRadiusAtAperture) * 0.5;
  rings.push({
    theta: thetaEnd,
    rOuter: midRecessR,
    rInner: midRecessR,
    halfW: 0,
    u: 0.85,
    isApexPole: false,
    isInnerBackPole: true,
    recessDepth: 0.29,
  });

  const ringCount = rings.length;
  const vertexCount = ringCount * stride;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const spineTs = new Float32Array(vertexCount);
  const finFlexes = new Float32Array(vertexCount);

  for (let i = 0; i < ringCount; i++) {
    const ring = rings[i];
    const cosT = Math.cos(ring.theta);
    const sinT = Math.sin(ring.theta);
    // Tangential forward direction et = (-sinT, cosT)
    const tx = -sinT;
    const ty = cosT;

    for (let j = 0; j <= segmentsRadial; j++) {
      const idx = i * stride + j;
      const phi = (j / segmentsRadial) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      let px: number;
      let py: number;
      let pz: number;

      if (ring.isApexPole || ring.isInnerBackPole) {
        px = centerX + cosT * ring.rOuter - tx * ring.recessDepth;
        py = centerY + sinT * ring.rOuter - ty * ring.recessDepth;
        pz = 0;
      } else {
        // Involute rounded-horseshoe nautilus cross-section:
        // phi = 0 -> smooth convex outer peripheral keel (rOuter, z = 0)
        // phi = ±PI/2 -> plump rounded lateral flanks (±halfW)
        // phi = PI -> inner umbilical seam embracing the previous whorl (rInner, z = 0)
        const keelFactor = 0.5 + 0.5 * cosP; // 1 at outer keel, 0 at inner umbilicus
        const flankSwell = 0.085 * (ring.rOuter - ring.rInner) * sinP * sinP;
        const rLocal = lerp(ring.rInner, ring.rOuter, keelFactor) + flankSwell;

        // Slightly fuller toward mid-umbilical shoulder, smoothly rounded at outer keel
        const widthProfile = 0.72 + 0.28 * (0.5 - 0.5 * cosP);
        const zLocal =
          ring.halfW *
          Math.sign(sinP) *
          Math.pow(Math.abs(sinP), 0.76) *
          widthProfile;

        px = centerX + cosT * rLocal - tx * ring.recessDepth;
        py = centerY + sinT * rLocal - ty * ring.recessDepth;
        pz = zLocal;
      }

      positions[idx * 3] = px;
      positions[idx * 3 + 1] = py;
      positions[idx * 3 + 2] = pz;

      // Longitudinal tubular spiral UV matching textureGenerator.ts (#30):
      // u: 0 (inner apex) -> 1 (outer aperture)
      // v: 0 (outer dorsal keel) -> 0.5 (lateral flanks) -> 1 (inner umbilical seam)
      // Inside the recessed living chamber, bias v into the pearlescent ivory belly band (0.76..0.94)
      const rawV = phi <= Math.PI ? phi / Math.PI : 2 - phi / Math.PI;
      const v = ring.recessDepth > 0.01 ? lerp(0.76, 0.94, rawV) : rawV;
      uvs[idx * 2] = clamp(ring.u, 0, 1);
      uvs[idx * 2 + 1] = clamp(v, 0, 1);

      spineTs[idx] = ring.u;
      finFlexes[idx] = 0;
    }
  }

  // CCW outward winding verified: (dP/di = +et) × (dP/dj = +ez at outer keel) = +er (outward!).
  // Inside the recessed living chamber where dP/di reverses to -et, the same winding faces INWARD into the cavity!
  const indices: number[] = [];
  for (let i = 0; i < ringCount - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let j = 0; j < segmentsRadial; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);

      if (r0.isApexPole) {
        indices.push(a, b, c);
      } else if (r1.isInnerBackPole) {
        indices.push(a, b, d);
      } else {
        indices.push(a, b, d);
        indices.push(b, c, d);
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

  // Weld outer-keel seam normals (j = 0 & j = segmentsRadial) cleanly
  const normAttr = geometry.getAttribute('normal');
  const norms = normAttr.array as Float32Array;
  for (let i = 0; i < ringCount; i++) {
    const i0 = (i * stride) * 3;
    const i1 = (i * stride + segmentsRadial) * 3;
    let nx = norms[i0] + norms[i1];
    let ny = norms[i0 + 1] + norms[i1 + 1];
    let nz = norms[i0 + 2] + norms[i1 + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-6) {
      nx /= len;
      ny /= len;
      nz /= len;
      norms[i0] = norms[i1] = nx;
      norms[i0 + 1] = norms[i1 + 1] = ny;
      norms[i0 + 2] = norms[i1 + 2] = nz;
    }
  }
  normAttr.needsUpdate = true;

  return sanitizeBufferGeometry(geometry);
}

export const buildNautilus3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const root = new THREE.Group();
  root.name = `nautilus-${species.id}`;

  const bodyRig = new THREE.Group();
  // Balance shell (-X) and streaming cirri (+X) neatly around origin (~2.02 canonical span)
  bodyRig.position.set(-0.13, 0.05, 0);
  bodyRig.scale.setScalar(1.09);
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  const shellCenterX = -0.14;
  const shellCenterY = 0.08;

  // 1. GENUINE 3D LOGARITHMIC SPIRAL CHAMBERED SHELL
  const shellGeo = createLogarithmicNautilusShellGeometry({
    centerX: shellCenterX,
    centerY: shellCenterY,
    outerRadiusAtAperture: 0.82,
    innerRadiusAtAperture: 0.15,
    halfWidthAtAperture: 0.37,
    growthRateB: 0.148,
    turns: 2.55,
    thetaEnd: -0.94, // Lower-front living chamber opens gracefully forward toward +X!
    segmentsSpiral: 116,
    segmentsRadial: 32,
  });

  const shellMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'turtle',
    isFin: false,
    bodyLength: 1.9,
    swimAmp: 0.0, // Rigid calcareous chambered shell never rubber-warps!
    roughness: 0.22,
    metalness: 0.06,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
    bumpScale: 0.032,
    rimColor: '#fde68a',
    rimStrength: 0.56,
    sssColor: '#fef3c7',
    sssStrength: 0.20,
    causticsIntensity: 0.46,
  });
  liveUniforms.push(shellMatObj.uniforms);

  const shellMesh = new THREE.Mesh(shellGeo, shellMatObj.material);
  shellMesh.name = 'nautilus-logarithmic-spiral-shell';
  bodyRig.add(shellMesh);

  // 2. Iconic Dark Mahogany-Charcoal Recessed Umbilicus Callus Dimples (both ±Z spiral centers!)
  const umbilicusParts: THREE.BufferGeometry[] = [];
  for (const sideSign of [1, -1] as const) {
    // Slightly concave-ringed recessed dark umbilical callus nestled into the spiral eye
    const dimpleRing = new THREE.TorusGeometry(0.115, 0.028, 10, 24);
    dimpleRing.scale(1.0, 1.0, 0.55);
    dimpleRing.translate(shellCenterX, shellCenterY, sideSign * 0.145);
    umbilicusParts.push(dimpleRing);

    const callusCore = new THREE.SphereGeometry(0.105, 16, 12);
    callusCore.scale(1.0, 1.0, 0.38);
    callusCore.translate(shellCenterX, shellCenterY, sideSign * 0.125);
    umbilicusParts.push(callusCore);
  }
  // Subtle signature dark chestnut-black inner apertural dorsal rim collar
  const blackBandPts = [
    new THREE.Vector3(0.08, 0.17, -0.27),
    new THREE.Vector3(0.24, 0.20, -0.18),
    new THREE.Vector3(0.32, 0.21, 0.0),
    new THREE.Vector3(0.24, 0.20, 0.18),
    new THREE.Vector3(0.08, 0.17, 0.27),
  ];
  umbilicusParts.push(createTaperedTubeGeometry(blackBandPts, (t) => 0.022 + 0.012 * Math.sin(t * Math.PI), 16, 8, true));

  const umbilicusMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'turtle',
    isFin: false,
    useSpeciesTexture: false,
    bodyLength: 1.9,
    swimAmp: 0.0,
    color: '#2d160c',
    roughness: 0.34,
    metalness: 0.08,
    clearcoat: 0.72,
    rimColor: '#b45309',
    rimStrength: 0.32,
  });
  liveUniforms.push(umbilicusMatObj.uniforms);

  const umbilicusMesh = new THREE.Mesh(
    mergeBufferGeometries(umbilicusParts, true),
    umbilicusMatObj.material,
  );
  umbilicusMesh.name = 'nautilus-umbilicus-callus';
  bodyRig.add(umbilicusMesh);

  // 3. Sculpted Spotted Protective Fleshy Hood overhanging the shell aperture at +X!
  const hoodGeo = createLoftedBodyGeometry({
    length: 0.56,
    segmentsLength: 28,
    segmentsRadial: 24,
    dorsalY: (u) => {
      const s = Math.sin(Math.pow(u, 0.78) * Math.PI);
      return 0.145 * Math.pow(Math.max(0, s), 0.58);
    },
    ventralY: (u) => {
      const s = Math.sin(u * Math.PI);
      return 0.055 * Math.pow(Math.max(0, s), 0.65);
    },
    halfWidthZ: (u) => {
      const s = Math.sin(Math.pow(u, 0.66) * Math.PI);
      return 0.305 * Math.pow(Math.max(0, s), 0.52);
    },
    superPower: () => 2.45,
    spineCurveY: (u) => 0.045 * Math.sin(u * Math.PI) - 0.06 * smoothstep(0.0, 0.35, 1 - u),
  });
  // Tilt hood downward over the front of the aperture like a protective leather visor
  hoodGeo.rotateZ(-0.42);
  hoodGeo.translate(0.36, 0.14, 0);

  // Add subtle sculpted warty hood papillae nodules along the dorsal shield
  const hoodParts: THREE.BufferGeometry[] = [hoodGeo];
  const hoodNodules: [number, number, number, number][] = [
    [0.24, 0.255, 0.0, 0.032],
    [0.34, 0.225, 0.11, 0.028],
    [0.34, 0.225, -0.11, 0.028],
    [0.44, 0.185, 0.15, 0.024],
    [0.44, 0.185, -0.15, 0.024],
    [0.48, 0.175, 0.0, 0.026],
    [0.28, 0.22, 0.19, 0.022],
    [0.28, 0.22, -0.19, 0.022],
  ];
  for (const [nx, ny, nz, nr] of hoodNodules) {
    const nod = new THREE.SphereGeometry(nr, 8, 6);
    nod.scale(1.2, 0.52, 1.1);
    nod.translate(nx, ny, nz);
    hoodParts.push(nod);
  }

  const hoodMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'turtle',
    isFin: false,
    useSpeciesTexture: false,
    bodyLength: 1.9,
    swimAmp: 0.0,
    color: textures.finAlbedoMap ? '#ffffff' : '#b45309',
    roughness: 0.46,
    metalness: 0.03,
    clearcoat: 0.52,
    bumpScale: 0.028,
    rimColor: '#fde68a',
    rimStrength: 0.45,
    sssColor: '#fb923c',
    sssStrength: 0.32,
  });
  // Bind `@texture-artist`'s chestnut-spotted ivory hood texture cleanly onto the solid hood!
  if (textures.finAlbedoMap) {
    hoodMatObj.material.map = textures.finAlbedoMap;
    hoodMatObj.material.bumpMap = textures.bumpMap;
  }
  liveUniforms.push(hoodMatObj.uniforms);

  const hoodMesh = new THREE.Mesh(mergeBufferGeometries(hoodParts, true), hoodMatObj.material);
  hoodMesh.name = 'nautilus-protective-hood';
  bodyRig.add(hoodMesh);

  // 4. Fleshy Soft Head Mantle + Ventral Hyponome (Siphon Jet Tube) emerging from aperture
  const headBaseGeo = new THREE.SphereGeometry(0.27, 22, 16);
  headBaseGeo.scale(1.05, 0.96, 0.96);
  headBaseGeo.translate(0.24, -0.10, 0);

  const siphonPts = [
    new THREE.Vector3(0.16, -0.32, 0),
    new THREE.Vector3(0.32, -0.35, 0),
    new THREE.Vector3(0.49, -0.36, 0),
  ];
  const siphonGeo = createTaperedTubeGeometry(siphonPts, (t) => lerp(0.068, 0.038, t), 14, 12, true);
  // Subtle open nozzle dimple ring at siphon tip
  const siphonLipGeo = new THREE.TorusGeometry(0.034, 0.012, 8, 16);
  siphonLipGeo.rotateY(Math.PI * 0.5);
  siphonLipGeo.translate(0.49, -0.36, 0);

  const fleshMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'turtle',
    isFin: false,
    useSpeciesTexture: false,
    bodyLength: 1.9,
    swimAmp: 0.0,
    color: '#fef3c7',
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.68,
    rimColor: '#fffbeb',
    rimStrength: 0.44,
    sssColor: '#fed7aa',
    sssStrength: 0.42,
  });
  liveUniforms.push(fleshMatObj.uniforms);

  const fleshMesh = new THREE.Mesh(
    mergeBufferGeometries([headBaseGeo, siphonGeo, siphonLipGeo], true),
    fleshMatObj.material,
  );
  fleshMesh.name = 'nautilus-head-siphon';
  bodyRig.add(fleshMesh);

  // 5. Authentic Nautilus Pinhole Eyes (`createAnatomicalEyePair` — cream fleshy ocular lobe + tiny dark pinhole!)
  const eyePair = createAnatomicalEyePair({
    x: 0.36,
    y: -0.05,
    z: 0.25,
    radius: 0.088,
    irisColor: '#f5e6c8',
    slitPupil: false,
    yawOffset: 0.22,
  });
  // Refine pupil to authentic tiny dark pinhole aperture with crisp cream ocular rim
  for (const eyeGroup of eyePair.children) {
    // Children order in createAnatomicalEyePair: [socket, iris, irisRim, pupil, cornea]
    const pupilMesh = eyeGroup.children[3];
    if (pupilMesh) {
      pupilMesh.scale.set(0.44, 0.44, 0.42);
    }
    const irisRimMesh = eyeGroup.children[2];
    if (irisRimMesh) {
      irisRimMesh.scale.set(0.56, 0.56, 0.42);
    }
  }
  bodyRig.add(eyePair);

  // 6. Graceful 3D Tuft of 16 Waving Tapered Cirri Tentacles (`createTaperedTubeGeometry`)
  const cirriParts: THREE.BufferGeometry[] = [];
  const cirriRings = [
    // Outer lush fan of 10 longer graceful golden-ivory cirri
    { count: 10, ringR: 0.145, baseLen: 0.62, baseRadius: 0.024, yBias: -0.09, flare: 0.24 },
    // Inner delicate cluster of 6 shorter ivory cirri
    { count: 6, ringR: 0.072, baseLen: 0.48, baseRadius: 0.019, yBias: -0.10, flare: 0.12 },
  ];

  let cirrusIndex = 0;
  for (const ring of cirriRings) {
    for (let k = 0; k < ring.count; k++) {
      const ang = ((k + 0.5) / ring.count) * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);

      const startX = 0.35 + 0.04 * (1 - Math.abs(cosA));
      const startY = ring.yBias + cosA * ring.ringR * 1.08;
      const startZ = sinA * ring.ringR * 1.12;
      const len = ring.baseLen * (0.86 + 0.24 * Math.sin(cirrusIndex * 1.7 + 0.6));

      const pts: THREE.Vector3[] = [];
      const segs = 7;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const x = startX + len * Math.pow(t, 0.96);
        const droop = -0.15 * Math.pow(t, 1.38);
        const y =
          startY +
          cosA * ring.flare * Math.pow(t, 0.85) +
          droop +
          0.032 * Math.sin(t * Math.PI * 2.1 + cirrusIndex * 0.9) * t;
        const z =
          startZ +
          sinA * ring.flare * Math.pow(t, 0.88) +
          0.026 * Math.cos(t * Math.PI * 1.9 + cirrusIndex * 1.1) * t;
        pts.push(new THREE.Vector3(x, y, z));
      }

      const cGeo = createTaperedTubeGeometry(
        pts,
        (t) => Math.max(0.0045, lerp(ring.baseRadius, 0.005, Math.pow(t, 0.72))),
        18,
        7,
        true,
      );
      cirriParts.push(cGeo);
      cirrusIndex += 1;
    }
  }

  // Cirri live strictly at x > +0.34 so GPU `octopus` arm wave (`atan(z, x)`) is 100% smooth everywhere!
  const cirriMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 1.9,
    swimAmp: 0.072,
    swimFreq: 4.0,
    color: '#fed7aa',
    opacity: 1.0,
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.64,
    rimColor: '#fffbeb',
    rimStrength: 0.52,
    sssColor: '#fb923c',
    sssStrength: 0.45,
    causticsIntensity: 0.28,
  });
  liveUniforms.push(cirriMatObj.uniforms);

  const cirriMesh = new THREE.Mesh(mergeBufferGeometries(cirriParts, true), cirriMatObj.material);
  cirriMesh.name = 'nautilus-16-cirri';
  bodyRig.add(cirriMesh);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.85 });
    }

    // Authentic nautilus rhythmic jet-propulsion rocking & serene buoyancy heave!
    const jetPulse = Math.sin(params.phase * 0.92);
    bodyRig.position.y = 0.05 + Math.sin(params.phase * 0.65) * 0.045;
    bodyRig.rotation.z = -0.04 + jetPulse * (0.065 + params.scaredLevel * 0.055);
    bodyRig.rotation.x = clamp(-params.turnBend * 0.14, -0.20, 0.20);
  };

  const dispose = () => {
    disposeInstanceResources(root);
  };

  return {
    group: root,
    species,
    hitRadiusScale: 1.12,
    update,
    dispose,
  };
};

// ============================================================================
// 3. ARCTIC SEA ANGEL BUILDER (`sea-angel` — Clione limacina)
// ============================================================================

export const buildSeaAngel3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const root = new THREE.Group();
  root.name = `sea-angel-${species.id}`;

  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // Synchronized subtle vertical buoyancy constant:
  // Body (`seahorse` isFin=false) bobs by `bodyAmp * 0.24`, wings (`isFin=true`) bob by `wingAmp * 0.22`.
  // Choosing `wingAmp = bodyAmp * (0.24 / 0.22)` keeps wing shoulder roots locked 1:1 to crystal torso!
  const bodySwimAmp = 0.044;
  const wingSwimAmp = bodySwimAmp * (0.24 / 0.22);

  // 1. Warm Glowing Orange-Amber-Rose 3D Visceral Heart Core suspended visibly inside torso!
  const heartGroup = new THREE.Group();
  heartGroup.name = 'sea-angel-visceral-heart';
  heartGroup.position.set(0, 0.10, 0.01);
  bodyRig.add(heartGroup);

  // Outer sculpted organic teardrop/heart-lobed warm coral-tangerine visceral mass
  const outerHeartGeo = createLoftedBodyGeometry({
    length: 0.44,
    segmentsLength: 28,
    segmentsRadial: 22,
    dorsalY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const shape = Math.pow(Math.sin(Math.pow(u, 0.65) * Math.PI), 0.72);
      return 0.125 * shape;
    },
    ventralY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const shape = Math.pow(Math.sin(Math.pow(u, 0.65) * Math.PI), 0.72);
      return 0.132 * shape;
    },
    halfWidthZ: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const shape = Math.pow(Math.sin(Math.pow(u, 0.65) * Math.PI), 0.68);
      return 0.138 * shape;
    },
    superPower: () => 2.15,
  });
  // Rotate upright: u = 0 top (+Y), u = 1 bottom (-Y)
  outerHeartGeo.rotateZ(Math.PI * 0.5);
  outerHeartGeo.rotateY(-Math.PI * 0.5);

  const heartOuterMat = createBioluminescentGlowMaterial('#fb7185', 1.65);
  heartOuterMat.color.set('#fb923c');
  heartOuterMat.emissive.set('#fb7185');
  heartOuterMat.opacity = 0.88;
  heartOuterMat.depthWrite = true;

  const outerHeartMesh = new THREE.Mesh(outerHeartGeo, heartOuterMat);
  outerHeartMesh.renderOrder = 1;
  heartGroup.add(outerHeartMesh);

  // Bright incandescent golden-amber inner heart kernel glowing through coral mantle
  const innerKernelGeo = new THREE.SphereGeometry(0.082, 16, 14);
  innerKernelGeo.scale(0.95, 1.38, 0.92);
  innerKernelGeo.translate(0, 0.03, 0.01);

  const heartKernelMat = createBioluminescentGlowMaterial('#fde047', 2.25);
  heartKernelMat.color.set('#fffbeb');
  heartKernelMat.emissive.set('#fb923c');
  heartKernelMat.opacity = 0.96;

  const innerKernelMesh = new THREE.Mesh(innerKernelGeo, heartKernelMat);
  innerKernelMesh.renderOrder = 1;
  heartGroup.add(innerKernelMesh);

  // Subtle glowing rose-amber visceral filament trailing gently down inside lower crystal tail
  const filamentPts = [
    new THREE.Vector3(0, -0.15, 0),
    new THREE.Vector3(0.01, -0.34, -0.01),
    new THREE.Vector3(-0.008, -0.54, 0.005),
    new THREE.Vector3(0, -0.72, 0),
  ];
  const filamentGeo = createTaperedTubeGeometry(
    filamentPts,
    (t) => lerp(0.036, 0.007, Math.pow(t, 0.65)),
    16,
    8,
    true,
  );
  const filamentMat = createBioluminescentGlowMaterial('#fb7185', 1.15);
  filamentMat.opacity = 0.64;
  filamentMat.depthWrite = false;
  const filamentMesh = new THREE.Mesh(filamentGeo, filamentMat);
  filamentMesh.renderOrder = 1;
  heartGroup.add(filamentMesh);

  // Cute tiny warm peach-orange buccal-cone inner glow tucked inside the crystal forehead
  const headBudParts: THREE.BufferGeometry[] = [];
  for (const sideSign of [-1, 1] as const) {
    const bud = new THREE.SphereGeometry(0.044, 10, 8);
    bud.scale(0.85, 1.25, 0.85);
    bud.translate(sideSign * 0.048, 0.49, 0.015);
    headBudParts.push(bud);
  }
  const headBudMat = createBioluminescentGlowMaterial('#fdba74', 1.35);
  headBudMat.opacity = 0.74;
  headBudMat.depthWrite = false;
  const headBudMesh = new THREE.Mesh(mergeBufferGeometries(headBudParts, true), headBudMat);
  headBudMesh.renderOrder = 1;
  heartGroup.add(headBudMesh);

  // Soft Gaussian Radial-Gradient Inner Halo Sprites radiating warm candlelight inside crystal torso
  let innerHaloSprite: THREE.Sprite | null = null;
  let outerHaloSprite: THREE.Sprite | null = null;
  const glowTex = getOrCreateSoftRadialGlowTexture();
  if (glowTex) {
    const innerHaloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color('#fdba74'),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    innerHaloSprite = new THREE.Sprite(innerHaloMat);
    innerHaloSprite.name = 'sea-angel-heart-inner-halo';
    innerHaloSprite.position.set(0, 0.02, 0.01);
    innerHaloSprite.scale.set(0.46, 0.56, 1);
    innerHaloSprite.renderOrder = 2;
    heartGroup.add(innerHaloSprite);

    const outerHaloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color('#fb7185'),
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    outerHaloSprite = new THREE.Sprite(outerHaloMat);
    outerHaloSprite.name = 'sea-angel-heart-outer-halo';
    outerHaloSprite.position.set(0, 0.0, 0);
    outerHaloSprite.scale.set(0.82, 0.96, 1);
    outerHaloSprite.renderOrder = 2;
    heartGroup.add(outerHaloSprite);
  }

  // 2. Cute Twin Golden-Peach Rhinophore Head Horns sprouting gracefully from fairy crown!
  const hornsGroup = new THREE.Group();
  hornsGroup.name = 'sea-angel-rhinophore-horns';
  bodyRig.add(hornsGroup);

  const hornParts: THREE.BufferGeometry[] = [];
  for (const sideSign of [-1, 1] as const) {
    const hPts = [
      new THREE.Vector3(sideSign * 0.088, 0.69, 0.015),
      new THREE.Vector3(sideSign * 0.145, 0.81, 0.036),
      new THREE.Vector3(sideSign * 0.215, 0.94, 0.022),
    ];
    const hGeo = createTaperedTubeGeometry(
      hPts,
      (t) => lerp(0.044, 0.014, Math.pow(t, 0.85)),
      14,
      10,
      true,
    );
    hornParts.push(hGeo);
  }

  const hornMat = createBioluminescentGlowMaterial('#fb923c', 0.95);
  hornMat.color.set('#fed7aa');
  hornMat.emissive.set('#fb923c');
  hornMat.roughness = 0.16;
  hornMat.opacity = 0.86;
  hornMat.depthWrite = false;

  const hornsMesh = new THREE.Mesh(mergeBufferGeometries(hornParts, true), hornMat);
  hornsMesh.renderOrder = 3;
  hornsGroup.add(hornsMesh);

  // 3. Paired Translucent Angel-Wing Parapodia (`createWingSurfaceGeometry`) hinged at shoulder pivots!
  const wingMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'seahorse',
    isFin: true,
    bodyLength: 1.9,
    swimAmp: wingSwimAmp,
    swimFreq: 3.4,
    color: textures.finAlbedoMap ? '#ffffff' : '#e0f2fe',
    opacity: 0.56,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.07,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    rimColor: '#a5f3fc',
    rimStrength: 1.18,
    sssColor: '#fda4af',
    sssStrength: 0.92,
    causticsIntensity: 0.36,
  });
  liveUniforms.push(wingMatObj.uniforms);

  const wingPivots: { pivot: THREE.Group; sideSign: 1 | -1 }[] = [];
  for (const sideSign of [1, -1] as const) {
    const pivot = new THREE.Group();
    pivot.name = sideSign > 0 ? 'sea-angel-wing-right' : 'sea-angel-wing-left';
    pivot.position.set(sideSign * 0.165, 0.25, -0.01);

    // Build hydrofoil wing along ±Z, then properly rotate (det=+1) so span extends along ±X
    // (showing full iconic angel wingspread from the default +Z camera, Marinca cards, and 360° BioModal!),
    // with upper leading edge along +Y and gossamer concave arch along +Z!
    const wingGeo = createWingSurfaceGeometry({
      mode: sideSign > 0 ? 'single-left' : 'single-right',
      halfSpan: 0.74,
      segmentsSpan: 22,
      segmentsChord: 18,
      leadingEdgeX: (s) => {
        // Delicate slender wrist -> soaring rounded angel-wing upper arc -> soft rounded tip
        const arch = Math.sin(Math.pow(s, 0.62) * Math.PI * 0.96);
        return 0.07 + 0.24 * arch - 0.05 * Math.pow(s, 2.2);
      },
      trailingEdgeX: (s) => {
        const belly = Math.sin(Math.pow(s, 0.74) * Math.PI * 0.94);
        return -0.08 - 0.19 * belly + 0.06 * Math.pow(s, 2.0);
      },
      thickness: (s) => lerp(0.022, 0.0038, Math.pow(s, 0.72)),
      camberY: (s, c) =>
        0.042 * Math.sin(s * Math.PI * 0.88) * Math.sin(c * Math.PI) -
        0.055 * Math.pow(s, 1.5),
    });
    // Proper right-handed rotation (x, y, z) -> (z, x, y): span ±Z -> ±X, chord +X -> +Y, camber +Y -> +Z
    wingGeo.rotateZ(Math.PI * 0.5);
    wingGeo.rotateY(Math.PI * 0.5);

    const wingMesh = new THREE.Mesh(wingGeo, wingMatObj.material);
    wingMesh.renderOrder = 3;
    pivot.add(wingMesh);
    bodyRig.add(pivot);
    wingPivots.push({ pivot, sideSign });
  }

  // 4. Gossamer Crystal-Clear Translucent 3D Teardrop Body (~1.68 body + horns = ~1.90 units tall!)
  const evalAngelRadius = (u: number, isFrontBack: boolean): number => {
    if (u <= 0 || u >= 1) return 0;
    // u ∈ [0.00, 0.19]: cute rounded fairy head crown
    const headRound = Math.pow(Math.sin(clamp(u / 0.17, 0, 1) * Math.PI * 0.5), 0.56);
    // Gentle fairy neck constriction around u = 0.20 right above wing shoulders
    const neckPinch = 1 - 0.24 * Math.exp(-Math.pow((u - 0.20) / 0.055, 2));
    // Plump translucent crystal torso (u ∈ [0.22, 0.56]) tapering smoothly into slender pointed fairy tail (u -> 1)
    const torsoSwell =
      0.165 +
      0.115 * Math.exp(-Math.pow((u - 0.39) / 0.19, 2)) +
      0.032 * Math.exp(-Math.pow((u - 0.10) / 0.075, 2));
    const tailTaper = Math.pow(clamp((1 - u) / 0.58, 0, 1), 0.92);
    const tailBlend = u > 0.42 ? tailTaper : 1.0;
    const aspect = isFrontBack ? 0.88 : 1.0;
    return torsoSwell * neckPinch * headRound * tailBlend * aspect;
  };

  const crystalBodyGeo = createLoftedBodyGeometry({
    length: 1.66,
    segmentsLength: 52,
    segmentsRadial: 32,
    dorsalY: (u) => evalAngelRadius(u, true),
    ventralY: (u) => evalAngelRadius(u, true),
    halfWidthZ: (u) => evalAngelRadius(u, false),
    superPower: () => 2.05,
    // Gentle graceful ethereal curve toward the delicate pointed tail tip
    spineCurveY: (u) => 0.025 * Math.sin(u * Math.PI * 1.4) * smoothstep(0.45, 1.0, u),
  });
  // Rotate upright (det = +1): u=0 head (+Y at +0.75), u=1 tail (-Y at -0.91),
  // v=0 dorsal back (-Z), v=1 ventral front (+Z), ±Z flanks -> ±X shoulders!
  crystalBodyGeo.rotateZ(Math.PI * 0.5);
  crystalBodyGeo.rotateY(-Math.PI * 0.5);
  crystalBodyGeo.translate(0, -0.08, 0);

  const crystalMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'seahorse',
    isFin: false,
    bodyLength: 1.9,
    swimAmp: bodySwimAmp,
    swimFreq: 3.4,
    color: textures.albedoMap ? '#ffffff' : '#e0f2fe',
    opacity: 0.34,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    roughness: 0.05,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    bumpScale: 0.010,
    rimColor: '#a5f3fc',
    rimStrength: 1.38,
    sssColor: '#fbcfe8',
    sssStrength: 0.54,
    emissiveIntensity: textures.emissiveMap ? 0.52 : 0.0,
    causticsIntensity: 0.42,
  });
  crystalMatObj.material.ior = 1.38;
  crystalMatObj.uniforms.uRimPower.value = 2.15;
  liveUniforms.push(crystalMatObj.uniforms);

  const crystalBodyMesh = new THREE.Mesh(crystalBodyGeo, crystalMatObj.material);
  crystalBodyMesh.name = 'sea-angel-crystal-body';
  crystalBodyMesh.renderOrder = 4;
  bodyRig.add(crystalBodyMesh);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.78 });
    }

    // Ethereal figure-8 underwater angel wingbeat!
    const beat = params.phase * 1.15;
    const ampBoost = 1 + params.scaredLevel * 0.26;
    const flapAngle = Math.sin(beat) * 0.52 * ampBoost;
    const featherTwist = Math.cos(beat) * 0.34;
    const sweepBack = Math.sin(beat - 0.6) * 0.22;

    // Exact GPU vertical hover match so interior heart, horns, and wing shoulders stay 1:1 locked!
    const uwBodyAmp = bodySwimAmp * (1 + params.scaredLevel * 0.58);
    const gpuHoverY = Math.sin(params.phase * 0.9) * uwBodyAmp * 0.24;

    heartGroup.position.y = 0.10 + gpuHoverY;
    hornsGroup.position.y = gpuHoverY;

    for (const w of wingPivots) {
      // Wings also run the matched GPU seahorse hover, so pivot stays cleanly anchored at y = 0.25!
      w.pivot.rotation.z = w.sideSign * (flapAngle + 0.08);
      w.pivot.rotation.x = featherTwist;
      w.pivot.rotation.y = w.sideSign * (-0.16 + sweepBack);
    }

    // Buoyant dreamy levitation bob & gentle drift sway
    bodyRig.position.y = 0.03 + Math.sin(beat - 0.55) * 0.072;
    bodyRig.rotation.z =
      Math.sin(params.timeSec * 0.75) * 0.055 - clamp(params.turnBend * 0.16, -0.22, 0.22);
    bodyRig.rotation.x = 0.05 + Math.cos(beat - 0.4) * 0.05;

    // Rhythmic warm heartbeat glow pulsing softly inside the crystal torso
    const darkBoost = params.lightMode ? 0.88 : 1.24;
    const heartbeat = 0.5 + 0.5 * Math.sin(params.timeSec * 2.4);
    const pulseScale = 1.0 + 0.06 * heartbeat;
    heartGroup.scale.set(pulseScale, 1.0 + 0.04 * heartbeat, pulseScale);

    heartOuterMat.emissiveIntensity = (1.45 + 0.45 * heartbeat + params.scaredLevel * 0.6) * darkBoost;
    heartKernelMat.emissiveIntensity = (2.0 + 0.55 * heartbeat + params.scaredLevel * 0.75) * darkBoost;
    filamentMat.emissiveIntensity = (0.95 + 0.35 * heartbeat) * darkBoost;
    headBudMat.emissiveIntensity = (1.1 + 0.35 * heartbeat) * darkBoost;
    hornMat.emissiveIntensity = (0.82 + 0.32 * heartbeat) * darkBoost;

    if (innerHaloSprite && outerHaloSprite) {
      const hs = 1.0 + 0.16 * heartbeat + params.scaredLevel * 0.15;
      innerHaloSprite.scale.set(0.46 * hs, 0.56 * hs, 1);
      innerHaloSprite.material.opacity = clamp((0.58 + 0.22 * heartbeat) * darkBoost, 0, 0.92);
      outerHaloSprite.scale.set(0.82 * hs, 0.96 * hs, 1);
      outerHaloSprite.material.opacity = clamp((0.32 + 0.18 * heartbeat) * darkBoost, 0, 0.72);
    }
  };

  const dispose = () => {
    disposeInstanceResources(root);
  };

  return {
    group: root,
    species,
    hitRadiusScale: 1.15,
    update,
    dispose,
  };
};
