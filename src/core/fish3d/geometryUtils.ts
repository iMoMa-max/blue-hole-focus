/**
 * Anatomical 3D BufferGeometry Generators for Blue Hole Focus.
 *
 * ============================================================================
 * COORDINATE & UV CONVENTION (SHARED ACROSS ALL BUILDERS & SHADERS)
 * ============================================================================
 * Right-handed Three.js local space for every 3D fish instance:
 *   +X : Forward (snout / nose tip)
 *   -X : Backward (tail / caudal peduncle)
 *   +Y : Up (dorsal ridge)
 *   -Y : Down (ventral belly)
 *   ±Z : Left / Right lateral thickness (+Z faces viewer when swimming +X from a +Z camera)
 *
 * Bodies are centered around the origin (x ∈ [-L/2, +L/2]) so 3D yaw turning (`rotation.y`)
 * pivots smoothly around the creature's center of mass.
 *
 * UV Layout (paired with `CanvasTexture.flipY = false` in `underwaterMaterial.ts`):
 * - Lofted Body:
 *     u ∈ [0, 1] : snout (+X, u=0) -> tail peduncle (-X, u=1)
 *     v ∈ [0, 1] : dorsal ridge (+Y, v=0) -> lateral midline (±Z, v=0.5) -> ventral belly (-Y, v=1),
 *                  mirrored symmetrically on +Z and -Z flanks.
 * - Curved Fin Blade:
 *     u ∈ [0, 1] : fleshy attachment root (u=0) -> outer membranous margin (u=1)
 *     v ∈ [0, 1] : front/top chord edge (v=0) -> rear/bottom chord edge (v=1)
 * - Bilateral Wing Surface (Manta Ray / Eagle Ray):
 *     u ∈ [0, 1] : anterior snout (+X, u=0) -> posterior tail base (-X, u=1)
 *     v ∈ [0, 0.5] : dorsal top surface (spine centerline v=0 -> wingtip edge v=0.5)
 *     v ∈ [0.5, 1.0] : ventral bottom surface (wingtip edge v=0.5 -> belly midline v=1.0)
 * - Single Wing / Flipper Surface (Sea Turtle / Whale Pectoral):
 *     u ∈ [0, 1] : body root (u=0) -> flipper tip (u=1)
 *     v ∈ [0, 1] : leading edge (v=0) -> trailing edge (v=1)
 * ============================================================================
 */

import * as THREE from 'three';
import {
  getActiveRenderTier,
  getEffectiveGeometryLodScale,
  getRenderTierBudget,
} from './perfProfile';
import type {
  EyePairSpec,
  FinMeshSpec,
  LoftProfile,
  WingSurfaceSpec,
} from './types';
import { createGlassCorneaMaterial } from './underwaterMaterial';

// ---------------------------------------------------------------------------
// Internal Math & Sanitation Helpers
// ---------------------------------------------------------------------------

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function safePowAbs(v: number, exp: number): number {
  const a = Math.abs(v);
  if (a < 1e-12) return 0;
  return Math.pow(a, exp);
}

/**
 * Ensures every position, normal, and UV entry in a BufferGeometry is finite and valid.
 * Replaces any zero-length or non-finite normal with a clean fallback unit vector.
 */
export function sanitizeBufferGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const posAttr = geometry.getAttribute('position');
  if (posAttr) {
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < arr.length; i++) {
      if (!Number.isFinite(arr[i])) arr[i] = 0;
    }
    posAttr.needsUpdate = true;
  }

  let normAttr = geometry.getAttribute('normal');
  if (!normAttr) {
    geometry.computeVertexNormals();
    normAttr = geometry.getAttribute('normal');
  }
  if (normAttr) {
    const arr = normAttr.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      let nx = arr[i];
      let ny = arr[i + 1];
      let nz = arr[i + 2];
      if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
        nx = 0;
        ny = 1;
        nz = 0;
      } else {
        const len = Math.hypot(nx, ny, nz);
        if (len < 1e-6) {
          nx = 0;
          ny = 1;
          nz = 0;
        } else {
          nx /= len;
          ny /= len;
          nz /= len;
        }
      }
      arr[i] = nx;
      arr[i + 1] = ny;
      arr[i + 2] = nz;
    }
    normAttr.needsUpdate = true;
  }

  const uvAttr = geometry.getAttribute('uv');
  if (uvAttr) {
    const arr = uvAttr.array as Float32Array;
    for (let i = 0; i < arr.length; i++) {
      if (!Number.isFinite(arr[i])) arr[i] = 0;
    }
    uvAttr.needsUpdate = true;
  }

  return geometry;
}

/**
 * Smooth NACA-inspired hydrofoil thickness envelope:
 * rounded leading edge (`c = 0`), max thickness `1.0` at `c ≈ 0.30`, tapered trailing edge (`c = 1`).
 */
function airfoilThicknessProfile(c: number): number {
  const cc = clamp(c, 0, 1);
  const raw =
    0.2969 * Math.sqrt(cc) -
    0.126 * cc -
    0.3516 * cc * cc +
    0.2843 * cc * cc * cc -
    0.1036 * cc * cc * cc * cc;
  return Math.max(0, raw / 0.1001);
}

// ---------------------------------------------------------------------------
// 1. Anatomical Lofted Body Geometry
// ---------------------------------------------------------------------------

interface LoftRingSpec {
  u: number;
  x: number;
  spineY: number;
  dorsalH: number;
  ventralH: number;
  halfW: number;
  superExp: number;
  isSnoutPole: boolean;
  isTailPole: boolean;
}

/**
 * Builds a high-resolution, watertight sculpted 3D fish body geometry by lofting
 * asymmetric superellipse cross-sections from snout (+X, u=0) to caudal peduncle (-X, u=1).
 *
 * Features:
 * - Automatic rounded snout cap & closed caudal peduncle cap (zero open holes).
 * - Seamless dorsal-ridge normal welding (zero longitudinal crease artifact).
 * - Clean mirrored flank UVs (`v=0` dorsal -> `v=0.5` midline -> `v=1` ventral).
 * - Sculpted optional `mouthIndent` and `operculumFlare` anatomical details.
 * - Vertex attribute `aSpineT` (`u ∈ [0, 1]`) for GPU swim shader deformation.
 */
export function createLoftedBodyGeometry(profile: LoftProfile): THREE.BufferGeometry {
  const lodScale = getEffectiveGeometryLodScale();
  const baseSegL = Math.max(8, Math.round(profile.segmentsLength ?? 48));
  // Multiple of 4 guarantees exact edge loops along dorsal ridge, ventral belly, and ±Z midlines
  const baseSegR = Math.max(8, Math.ceil((profile.segmentsRadial ?? 32) / 4) * 4);
  const segL =
    lodScale < 0.999
      ? Math.max(Math.min(baseSegL, 18), Math.round(baseSegL * lodScale))
      : baseSegL;
  const segR =
    lodScale < 0.999
      ? Math.max(Math.min(baseSegR, 16), Math.round((baseSegR * lodScale) / 4) * 4)
      : baseSegR;
  const length = Math.max(profile.length, 0.01);
  const halfLen = length * 0.5;
  const epsRadius = length * 1e-4;

  const evalStation = (uRaw: number): Omit<LoftRingSpec, 'isSnoutPole' | 'isTailPole'> => {
    const u = clamp(uRaw, 0, 1);
    const dorsalH = Math.max(0, profile.dorsalY(u));
    // Accept positive depth (canonical) and negative signed Y gracefully
    const ventralH = Math.max(0, Math.abs(profile.ventralY(u)));
    const halfW = Math.max(0, profile.halfWidthZ(u));
    const spineY = profile.spineCurveY ? profile.spineCurveY(u) : 0;
    const superN = clamp(profile.superPower ? profile.superPower(u) : 2.0, 0.6, 8.0);
    return {
      u,
      x: halfLen - u * length,
      spineY,
      dorsalH,
      ventralH,
      halfW,
      superExp: 2 / superN,
    };
  };

  // Build ordered list of rings including smooth polar caps when profile ends are blunt
  const rings: LoftRingSpec[] = [];

  const startSample = evalStation(0);
  const startRadius = Math.max(startSample.dorsalH, startSample.ventralH, startSample.halfW);

  if (startRadius > epsRadius) {
    // Blunt snout: add rounded dome pole + shoulder transition ring
    const capLead = Math.min(length * 0.022, startRadius * 0.42);
    rings.push({
      ...startSample,
      x: startSample.x + capLead,
      dorsalH: 0,
      ventralH: 0,
      halfW: 0,
      isSnoutPole: true,
      isTailPole: false,
    });
    rings.push({
      ...startSample,
      x: startSample.x + capLead * 0.48,
      dorsalH: startSample.dorsalH * 0.62,
      ventralH: startSample.ventralH * 0.62,
      halfW: startSample.halfW * 0.62,
      isSnoutPole: false,
      isTailPole: false,
    });
  }

  for (let i = 0; i <= segL; i++) {
    const t = i / segL;
    // Slightly denser sampling near snout and tail for crisp nose curvature & pinched peduncle
    const u = i === 0 ? 0 : i === segL ? 1 : 0.68 * t + 0.32 * (0.5 - 0.5 * Math.cos(Math.PI * t));
    const st = evalStation(u);
    const rMax = Math.max(st.dorsalH, st.ventralH, st.halfW);
    const isSnoutPole = i === 0 && startRadius <= epsRadius;
    const isTailPole = i === segL && rMax <= epsRadius;
    rings.push({
      ...st,
      dorsalH: isSnoutPole || isTailPole ? 0 : st.dorsalH,
      ventralH: isSnoutPole || isTailPole ? 0 : st.ventralH,
      halfW: isSnoutPole || isTailPole ? 0 : st.halfW,
      isSnoutPole,
      isTailPole,
    });
  }

  const endSample = evalStation(1);
  const endRadius = Math.max(endSample.dorsalH, endSample.ventralH, endSample.halfW);
  if (endRadius > epsRadius) {
    // Blunt / non-zero caudal peduncle: add clean pinched closure cap
    const capTrail = Math.min(length * 0.016, endRadius * 0.35);
    rings.push({
      ...endSample,
      x: endSample.x - capTrail * 0.45,
      dorsalH: endSample.dorsalH * 0.55,
      ventralH: endSample.ventralH * 0.55,
      halfW: endSample.halfW * 0.55,
      isSnoutPole: false,
      isTailPole: false,
    });
    rings.push({
      ...endSample,
      x: endSample.x - capTrail,
      dorsalH: 0,
      ventralH: 0,
      halfW: 0,
      isSnoutPole: false,
      isTailPole: true,
    });
  }

  const ringCount = rings.length;
  const ringStride = segR + 1; // j = 0..segR (j=segR duplicates dorsal seam position for UV continuity)
  const vertexCount = ringCount * ringStride;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const spineTs = new Float32Array(vertexCount);
  const finFlexes = new Float32Array(vertexCount);

  const mouth = profile.mouthIndent;
  const operculum = profile.operculumFlare;

  for (let i = 0; i < ringCount; i++) {
    const ring = rings[i];
    const isPole = ring.isSnoutPole || ring.isTailPole;

    for (let j = 0; j <= segR; j++) {
      const idx = i * ringStride + j;
      const theta = (j / segR) * Math.PI * 2;
      const cosT = Math.cos(theta); // +1 dorsal (+Y), 0 lateral, -1 ventral (-Y)
      const sinT = Math.sin(theta); // 0 dorsal/ventral, +1 (+Z flank), -1 (-Z flank)

      let px = ring.x;
      let localY = 0;
      let localZ = 0;

      if (!isPole) {
        const ny = Math.sign(cosT) * safePowAbs(cosT, ring.superExp);
        const nz = Math.sign(sinT) * safePowAbs(sinT, ring.superExp);

        localY = cosT >= 0 ? ring.dorsalH * ny : ring.ventralH * ny;
        localZ = ring.halfW * nz;

        // Subtle anatomical gill-cover (operculum) lateral ridge + trailing crease
        if (operculum && ring.halfW > epsRadius) {
          const du = (ring.u - operculum.u) / Math.max(operculum.width, 1e-4);
          if (Math.abs(du) < 2.2) {
            const asym = du > 0 ? Math.exp(-du * du * 3.2) : Math.exp(-du * du * 1.4);
            const crease =
              du > 0.15 && du < 1.3
                ? -0.28 * Math.exp(-Math.pow((du - 0.55) / 0.3, 2))
                : 0;
            const flankMask = safePowAbs(sinT, 0.75);
            localZ += Math.sign(sinT) * operculum.amount * (asym + crease) * flankMask;
          }
        }

        // Optional recessed oral cleft / mouth cavity near snout
        if (mouth && ring.u <= mouth.uMax) {
          const uMask = Math.pow(clamp(1 - ring.u / Math.max(mouth.uMax, 1e-4), 0, 1), 1.6);
          const refH = Math.max(ring.dorsalH + ring.ventralH, length * 0.08);
          const dyMouth = (localY - mouth.yOffset) / (refH * 0.24);
          const yMask = Math.exp(-dyMouth * dyMouth);
          px -= mouth.depth * uMask * yMask;
          localZ *= 1 - 0.12 * uMask * yMask;
        }
      } else if (mouth && ring.isSnoutPole && Math.abs(mouth.yOffset) < length * 0.05) {
        px -= mouth.depth * 0.35;
      }

      positions[idx * 3] = px;
      positions[idx * 3 + 1] = ring.spineY + localY;
      positions[idx * 3 + 2] = localZ;

      // Mirrored flank UV: v=0 dorsal ridge -> v=0.5 lateral midline -> v=1 ventral belly
      const v = theta <= Math.PI ? theta / Math.PI : 2 - theta / Math.PI;
      uvs[idx * 2] = ring.u;
      uvs[idx * 2 + 1] = clamp(v, 0, 1);

      spineTs[idx] = ring.u;
      finFlexes[idx] = 0;
    }
  }

  // CCW outward triangle winding: (dP/di = -X) × (dP/dj = +Z at top) = +Y (outward!)
  const indices: number[] = [];
  for (let i = 0; i < ringCount - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let j = 0; j < segR; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);

      // Skip zero-area cap half-triangles at polar tips to keep normals ultra-clean
      if (r0.isSnoutPole || r0.isTailPole) {
        indices.push(a, b, c);
      } else if (r1.isSnoutPole || r1.isTailPole) {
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

  // Weld dorsal seam normals (j=0 and j=segR) & enforce smooth axial pole normals
  const normAttr = geometry.getAttribute('normal');
  const norms = normAttr.array as Float32Array;
  for (let i = 0; i < ringCount; i++) {
    const ring = rings[i];
    if (ring.isSnoutPole) {
      for (let j = 0; j <= segR; j++) {
        const idx = (i * ringStride + j) * 3;
        norms[idx] = 1;
        norms[idx + 1] = 0;
        norms[idx + 2] = 0;
      }
      continue;
    }
    if (ring.isTailPole) {
      for (let j = 0; j <= segR; j++) {
        const idx = (i * ringStride + j) * 3;
        norms[idx] = -1;
        norms[idx + 1] = 0;
        norms[idx + 2] = 0;
      }
      continue;
    }

    const i0 = (i * ringStride) * 3;
    const i1 = (i * ringStride + segR) * 3;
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

// ---------------------------------------------------------------------------
// 2. Sculpted 3D Fin Blade Geometry
// ---------------------------------------------------------------------------

function buildSmoothCurve(points: [number, number, number][]): THREE.CatmullRomCurve3 {
  const vecs = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  if (vecs.length === 0) {
    vecs.push(new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.1, 0, 0));
  } else if (vecs.length === 1) {
    vecs.push(vecs[0].clone().add(new THREE.Vector3(-0.05, 0, 0)));
  }
  return new THREE.CatmullRomCurve3(vecs, false, 'centripetal');
}

/**
 * Builds a closed, sculpted 3D fin blade between `rootCurve` and `outerCurve`:
 * thick fleshy muscular attachment along the body tapering smoothly to a thin,
 * delicate membranous outer margin.
 *
 * Includes outward-facing normals on both faces + sealed 4-edge perimeter rims,
 * clean fin UVs (`u` root->tip, `v` front/top->rear/bottom), and vertex attributes
 * `aFinFlex` (`0` at root -> `flexWeight` at tip) and `aSpineT`.
 */
export function createCurvedFinGeometry(spec: FinMeshSpec): THREE.BufferGeometry {
  const lodScale = getEffectiveGeometryLodScale();
  const baseSubU = Math.max(3, Math.round(spec.subdivisionsU ?? 12));
  const baseSubV = Math.max(4, Math.round(spec.subdivisionsV ?? 20));
  const subU =
    lodScale < 0.999
      ? Math.max(Math.min(baseSubU, 5), Math.round(baseSubU * lodScale))
      : baseSubU;
  const subV =
    lodScale < 0.999
      ? Math.max(Math.min(baseSubV, 8), Math.round(baseSubV * lodScale))
      : baseSubV;
  const baseThickness = Math.max(0.0005, spec.baseThickness ?? 0.022);
  const tipThickness = Math.max(0.0002, spec.tipThickness ?? 0.002);
  const flexWeight = spec.flexWeight ?? 1.0;
  const camber = spec.camber ?? 0;
  const sideSign = spec.sideSign ?? 0;
  const bodyLength = spec.bodyLength;

  const rootSpline = buildSmoothCurve(spec.rootCurve);
  const outerSpline = buildSmoothCurve(spec.outerCurve);

  const cols = subU + 1;
  const rows = subV + 1;
  const faceVertCount = cols * rows;

  // Sample root & outer curves once per v row
  const rootPts: THREE.Vector3[] = new Array(rows);
  const outerPts: THREE.Vector3[] = new Array(rows);
  for (let iv = 0; iv < rows; iv++) {
    const v = iv / subV;
    rootPts[iv] = rootSpline.getPoint(v);
    outerPts[iv] = outerSpline.getPoint(v);
  }

  // Compute mid-surface grid points
  const midPts: THREE.Vector3[] = new Array(faceVertCount);
  for (let iv = 0; iv < rows; iv++) {
    for (let iu = 0; iu < cols; iu++) {
      const u = iu / subU;
      midPts[iv * cols + iu] = new THREE.Vector3().lerpVectors(rootPts[iv], outerPts[iv], u);
    }
  }

  // Compute smooth coherent surface normals across the mid-surface
  const rawNormals: THREE.Vector3[] = new Array(faceVertCount);
  const tu = new THREE.Vector3();
  const tv = new THREE.Vector3();
  const fallbackN = new THREE.Vector3(0, sideSign !== 0 ? 1 : 0, sideSign === 0 ? 1 : sideSign);

  for (let iv = 0; iv < rows; iv++) {
    const ivPrev = Math.max(0, iv - 1);
    const ivNext = Math.min(subV, iv + 1);
    for (let iu = 0; iu < cols; iu++) {
      const iuPrev = Math.max(0, iu - 1);
      const iuNext = Math.min(subU, iu + 1);
      tu.subVectors(midPts[iv * cols + iuNext], midPts[iv * cols + iuPrev]);
      tv.subVectors(midPts[ivNext * cols + iu], midPts[ivPrev * cols + iu]);
      const n = new THREE.Vector3().crossVectors(tu, tv);
      if (n.lengthSq() < 1e-10) {
        n.copy(fallbackN);
      } else {
        n.normalize();
      }
      rawNormals[iv * cols + iu] = n;
    }
  }

  // Determine a consistent reference normal at grid center so winding is guaranteed outward
  const centerIdx = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
  const centerRaw = rawNormals[centerIdx].clone();
  let orientFlip = 1;
  if (sideSign === 0 && centerRaw.z < -0.05) {
    orientFlip = -1;
  } else if (sideSign !== 0) {
    // Prefer upward (+Y) for horizontal paired fins, or outward (±Z) for vertical ones
    const prefer = Math.abs(centerRaw.y) >= Math.abs(centerRaw.z)
      ? centerRaw.y
      : centerRaw.z * sideSign;
    if (prefer < -0.05) orientFlip = -1;
  }

  // Align all normals coherently with center orientation
  const refDir = centerRaw.clone().multiplyScalar(orientFlip);
  const surfNormals: THREE.Vector3[] = new Array(faceVertCount);
  for (let k = 0; k < faceVertCount; k++) {
    const n = rawNormals[k].clone().multiplyScalar(orientFlip);
    if (n.dot(refDir) < 0) {
      // Smooth safeguard against local pinch reversals
      n.negate();
    }
    surfNormals[k] = n;
  }

  // Check whether (T_u × T_v) aligns with surfNormals (+1) or opposes it (-1)
  const crossAligned = orientFlip > 0;

  // Allocate +N face (0..faceVertCount-1) and -N face (faceVertCount..2*faceVertCount-1)
  const totalVerts = faceVertCount * 2;
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const finFlexes = new Float32Array(totalVerts);
  const spineTs = new Float32Array(totalVerts);

  for (let iv = 0; iv < rows; iv++) {
    const v = iv / subV;
    // Slightly fuller leading edge spine, feather-thin trailing margin
    const vProfile = 0.35 + 0.65 * safePowAbs(Math.sin(Math.PI * Math.pow(v, 0.78)), 0.55);

    for (let iu = 0; iu < cols; iu++) {
      const u = iu / subU;
      const k = iv * cols + iu;
      const basePt = midPts[k];
      const n = surfNormals[k];

      const uProfile = tipThickness + (baseThickness - tipThickness) * Math.pow(1 - u, 1.45);
      const halfThick = uProfile * vProfile;
      const camberShift = camber * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);

      const cx = basePt.x + n.x * camberShift;
      const cy = basePt.y + n.y * camberShift;
      const cz = basePt.z + n.z * camberShift;

      const flexVal = Math.pow(u, 1.35) * flexWeight;
      const spineVal =
        bodyLength !== undefined && bodyLength > 0
          ? clamp((bodyLength * 0.5 - cx) / bodyLength, 0, 1.65)
          : 0;

      // +N face vertex
      const topIdx = k;
      positions[topIdx * 3] = cx + n.x * halfThick;
      positions[topIdx * 3 + 1] = cy + n.y * halfThick;
      positions[topIdx * 3 + 2] = cz + n.z * halfThick;
      uvs[topIdx * 2] = u;
      uvs[topIdx * 2 + 1] = v;
      finFlexes[topIdx] = flexVal;
      spineTs[topIdx] = spineVal;

      // -N face vertex
      const botIdx = faceVertCount + k;
      positions[botIdx * 3] = cx - n.x * halfThick;
      positions[botIdx * 3 + 1] = cy - n.y * halfThick;
      positions[botIdx * 3 + 2] = cz - n.z * halfThick;
      uvs[botIdx * 2] = u;
      uvs[botIdx * 2 + 1] = v;
      finFlexes[botIdx] = flexVal;
      spineTs[botIdx] = spineVal;
    }
  }

  const indices: number[] = [];

  // +N and -N faces with guaranteed outward CCW winding
  for (let iv = 0; iv < subV; iv++) {
    for (let iu = 0; iu < subU; iu++) {
      const a = iv * cols + iu;
      const b = iv * cols + (iu + 1); // +u direction (T_u)
      const c = (iv + 1) * cols + (iu + 1);
      const d = (iv + 1) * cols + iu; // +v direction (T_v)

      // (b - a) × (d - a) = T_u × T_v
      if (crossAligned) {
        // +N face
        indices.push(a, b, d);
        indices.push(b, c, d);
        // -N face (reversed winding)
        const ba = faceVertCount + a;
        const bb = faceVertCount + b;
        const bc = faceVertCount + c;
        const bd = faceVertCount + d;
        indices.push(ba, bd, bb);
        indices.push(bb, bd, bc);
      } else {
        // +N face
        indices.push(a, d, b);
        indices.push(b, d, c);
        // -N face (reversed winding)
        const ba = faceVertCount + a;
        const bb = faceVertCount + b;
        const bc = faceVertCount + c;
        const bd = faceVertCount + d;
        indices.push(ba, bb, bd);
        indices.push(bb, bc, bd);
      }
    }
  }

  // Seal all 4 perimeter edges so fin is a closed 3D volume from every 360° viewing angle
  const pushRimQuad = (t0: number, t1: number, b0: number, b1: number, flip: boolean) => {
    if (!flip) {
      indices.push(t0, b0, t1);
      indices.push(t1, b0, b1);
    } else {
      indices.push(t0, t1, b0);
      indices.push(t1, b1, b0);
    }
  };

  // Outer tip edge (iu = subU, iv = 0..subV-1)
  for (let iv = 0; iv < subV; iv++) {
    const t0 = iv * cols + subU;
    const t1 = (iv + 1) * cols + subU;
    pushRimQuad(t0, t1, faceVertCount + t0, faceVertCount + t1, !crossAligned);
  }
  // Root edge (iu = 0, iv = 0..subV-1)
  for (let iv = 0; iv < subV; iv++) {
    const t0 = iv * cols;
    const t1 = (iv + 1) * cols;
    pushRimQuad(t0, t1, faceVertCount + t0, faceVertCount + t1, crossAligned);
  }
  // Front/top leading edge (iv = 0, iu = 0..subU-1)
  for (let iu = 0; iu < subU; iu++) {
    const t0 = iu;
    const t1 = iu + 1;
    pushRimQuad(t0, t1, faceVertCount + t0, faceVertCount + t1, !crossAligned);
  }
  // Rear/bottom trailing edge (iv = subV, iu = 0..subU-1)
  for (let iu = 0; iu < subU; iu++) {
    const t0 = subV * cols + iu;
    const t1 = subV * cols + iu + 1;
    pushRimQuad(t0, t1, faceVertCount + t0, faceVertCount + t1, crossAligned);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aFinFlex', new THREE.BufferAttribute(finFlexes, 1));
  geometry.setAttribute('aSpineT', new THREE.BufferAttribute(spineTs, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return sanitizeBufferGeometry(geometry);
}

// ---------------------------------------------------------------------------
// 3. Anatomical Paired 3D Eyes
// ---------------------------------------------------------------------------

/**
 * Constructs a paired left/right (+Z / -Z) multi-layer anatomical 3D eye assembly:
 * 1. Sculpted recessed dark orbital socket ring grounding the eye into the skull.
 * 2. Metallic radial iris eyeball + luminous inner iris bevel ring.
 * 3. Glossy jet-black pupil (round or sleek predatory slit when `slitPupil: true`).
 * 4. Translucent wet clearcoat corneal dome catching real-time specular highlights.
 */
export function createAnatomicalEyePair(spec: EyePairSpec): THREE.Group {
  const pairGroup = new THREE.Group();
  pairGroup.name = 'anatomical-eye-pair';

  const r = Math.max(spec.radius, 0.004);
  const yawOffset = spec.yawOffset ?? 0.16;
  const latZ = Math.abs(spec.z);
  const lodScale = getEffectiveGeometryLodScale();
  const useClearcoat = getRenderTierBudget(getActiveRenderTier()).useClearcoat;

  const scaleEyeSeg = (base: number, min: number): number =>
    lodScale < 0.999 ? Math.max(min, Math.round(base * lodScale)) : base;

  // Shared geometries across the symmetric left/right pair
  const socketGeo = new THREE.TorusGeometry(
    r * 0.96,
    r * 0.21,
    scaleEyeSeg(12, 7),
    scaleEyeSeg(24, 14),
  );
  const irisGeo = new THREE.SphereGeometry(
    r * 0.94,
    scaleEyeSeg(24, 14),
    scaleEyeSeg(18, 10),
  );
  const irisRimGeo = new THREE.TorusGeometry(
    r * 0.58,
    r * 0.075,
    scaleEyeSeg(10, 6),
    scaleEyeSeg(24, 14),
  );
  const pupilGeo = new THREE.SphereGeometry(
    r * 0.5,
    scaleEyeSeg(20, 12),
    scaleEyeSeg(14, 9),
  );
  const corneaGeo = new THREE.SphereGeometry(
    r * 1.05,
    scaleEyeSeg(24, 14),
    scaleEyeSeg(16, 10),
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.56,
  );
  corneaGeo.rotateX(Math.PI / 2);

  // Anatomical materials
  const socketMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#09131f'),
    roughness: 0.62,
    metalness: 0.05,
    clearcoat: useClearcoat ? 0.25 : 0,
  });

  const irisBaseColor = new THREE.Color(spec.irisColor);
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: irisBaseColor,
    roughness: 0.22,
    metalness: 0.46,
    clearcoat: useClearcoat ? 0.85 : 0,
    clearcoatRoughness: 0.12,
  });

  const irisRimMat = new THREE.MeshPhysicalMaterial({
    color: irisBaseColor.clone().lerp(new THREE.Color('#fffbeb'), 0.48),
    roughness: 0.18,
    metalness: 0.65,
    clearcoat: useClearcoat ? 0.9 : 0,
  });

  const pupilMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#020408'),
    roughness: 0.05,
    metalness: 0.08,
    clearcoat: useClearcoat ? 1.0 : 0,
    clearcoatRoughness: 0.03,
  });

  const corneaMat = createGlassCorneaMaterial();

  const buildSingleEye = (sideSign: 1 | -1): THREE.Group => {
    const eye = new THREE.Group();
    eye.name = sideSign > 0 ? 'eye-right-posZ' : 'eye-left-negZ';
    eye.position.set(spec.x, spec.y, sideSign * latZ);
    // Orient local +Z outward along ±Z and angled slightly forward toward +X
    eye.rotation.y = sideSign > 0 ? yawOffset : Math.PI - yawOffset;

    const socket = new THREE.Mesh(socketGeo, socketMat);
    socket.position.z = -r * 0.08;
    socket.scale.set(1.02, 1.02, 0.72);
    eye.add(socket);

    const iris = new THREE.Mesh(irisGeo, irisMat);
    iris.scale.set(1.0, 1.0, 0.72);
    eye.add(iris);

    const irisRim = new THREE.Mesh(irisRimGeo, irisRimMat);
    irisRim.position.z = r * 0.56;
    irisRim.scale.set(1.0, 1.0, 0.45);
    eye.add(irisRim);

    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.z = r * 0.52;
    if (spec.slitPupil) {
      pupil.scale.set(0.42, 1.06, 0.42);
    } else {
      pupil.scale.set(1.0, 1.0, 0.42);
    }
    eye.add(pupil);

    const cornea = new THREE.Mesh(corneaGeo, corneaMat);
    cornea.position.z = r * 0.04;
    cornea.scale.set(1.0, 1.0, 0.88);
    eye.add(cornea);

    return eye;
  };

  pairGroup.add(buildSingleEye(1));
  pairGroup.add(buildSingleEye(-1));

  return pairGroup;
}

// ---------------------------------------------------------------------------
// 4. Tapered 3D Tube Geometry (Rotation-Minimizing Bishop Frames)
// ---------------------------------------------------------------------------

/**
 * Builds a twist-free tapered 3D tube along an arbitrary 3D spline using
 * Rotation-Minimizing Frames (Bishop parallel transport) so S-curves and
 * inflection points never kink or flip.
 *
 * Ideal for octopus tentacles, seahorse armored S-trunks, manta whip tails,
 * jellyfish tentacles, koi barbels, lionfish spines, and anglerfish lures.
 *
 * Stores `aSpineT` and `aFinFlex` (`t ∈ [0, 1]`) along the curve.
 */
export function createTaperedTubeGeometry(
  points: THREE.Vector3[],
  radiusFn: (t: number) => number,
  tubularSegments = 32,
  radialSegments = 16,
  closedTips = true,
): THREE.BufferGeometry {
  const lodScale = getEffectiveGeometryLodScale();
  const baseSegT = Math.max(4, Math.round(tubularSegments));
  const baseSegR = Math.max(6, Math.round(radialSegments));
  const segT =
    lodScale < 0.999
      ? Math.max(Math.min(baseSegT, 10), Math.round(baseSegT * lodScale))
      : baseSegT;
  const segR =
    lodScale < 0.999
      ? Math.max(Math.min(baseSegR, 7), Math.round(baseSegR * lodScale))
      : baseSegR;

  const ctrlPts =
    points.length >= 2
      ? points.map((p) => p.clone())
      : points.length === 1
        ? [points[0].clone(), points[0].clone().add(new THREE.Vector3(-0.1, 0, 0))]
        : [new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.2, 0, 0)];

  const curve = new THREE.CatmullRomCurve3(ctrlPts, false, 'centripetal');

  // Sample centers, tangents, and rotation-minimizing (Bishop) frames
  const centers: THREE.Vector3[] = new Array(segT + 1);
  const tangents: THREE.Vector3[] = new Array(segT + 1);
  const normals: THREE.Vector3[] = new Array(segT + 1);
  const binormals: THREE.Vector3[] = new Array(segT + 1);
  const radii: number[] = new Array(segT + 1);

  for (let i = 0; i <= segT; i++) {
    const t = i / segT;
    centers[i] = curve.getPoint(t);
    tangents[i] = curve.getTangent(t).normalize();
    radii[i] = Math.max(0, radiusFn(t));
  }

  // Initial orthogonal normal N[0]
  const t0 = tangents[0];
  const initRef = Math.abs(t0.y) < 0.92 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  normals[0] = initRef
    .clone()
    .addScaledVector(t0, -initRef.dot(t0))
    .normalize();
  binormals[0] = new THREE.Vector3().crossVectors(t0, normals[0]).normalize();

  // Parallel transport along curve
  const qStep = new THREE.Quaternion();
  for (let i = 1; i <= segT; i++) {
    qStep.setFromUnitVectors(tangents[i - 1], tangents[i]);
    const ni = normals[i - 1].clone().applyQuaternion(qStep);
    // Re-orthogonalize against tangents[i] to eliminate drift
    ni.addScaledVector(tangents[i], -ni.dot(tangents[i]));
    if (ni.lengthSq() < 1e-8) {
      ni.copy(normals[i - 1]);
    } else {
      ni.normalize();
    }
    normals[i] = ni;
    binormals[i] = new THREE.Vector3().crossVectors(tangents[i], ni).normalize();
  }

  const ringStride = segR + 1;
  const hasStartCap = closedTips && radii[0] > 1e-5;
  const hasEndCap = closedTips && radii[segT] > 1e-5;

  interface TubeRing {
    t: number;
    center: THREE.Vector3;
    normal: THREE.Vector3;
    binormal: THREE.Vector3;
    radius: number;
    capDir: THREE.Vector3 | null;
  }

  const tubeRings: TubeRing[] = [];
  if (hasStartCap) {
    const polePos = centers[0].clone().addScaledVector(tangents[0], -radii[0] * 0.45);
    tubeRings.push({
      t: 0,
      center: polePos,
      normal: normals[0],
      binormal: binormals[0],
      radius: 0,
      capDir: tangents[0].clone().negate(),
    });
  }

  for (let i = 0; i <= segT; i++) {
    tubeRings.push({
      t: i / segT,
      center: centers[i],
      normal: normals[i],
      binormal: binormals[i],
      radius: radii[i],
      capDir: null,
    });
  }

  if (hasEndCap) {
    const polePos = centers[segT].clone().addScaledVector(tangents[segT], radii[segT] * 0.45);
    tubeRings.push({
      t: 1,
      center: polePos,
      normal: normals[segT],
      binormal: binormals[segT],
      radius: 0,
      capDir: tangents[segT].clone(),
    });
  }

  const ringCount = tubeRings.length;
  const vertexCount = ringCount * ringStride;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const spineTs = new Float32Array(vertexCount);
  const finFlexes = new Float32Array(vertexCount);

  for (let i = 0; i < ringCount; i++) {
    const ring = tubeRings[i];
    for (let j = 0; j <= segR; j++) {
      const idx = i * ringStride + j;
      const theta = (j / segR) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const px =
        ring.center.x + ring.radius * (cosT * ring.normal.x + sinT * ring.binormal.x);
      const py =
        ring.center.y + ring.radius * (cosT * ring.normal.y + sinT * ring.binormal.y);
      const pz =
        ring.center.z + ring.radius * (cosT * ring.normal.z + sinT * ring.binormal.z);

      positions[idx * 3] = px;
      positions[idx * 3 + 1] = py;
      positions[idx * 3 + 2] = pz;

      // Mirrored UV v around circumference for clean pattern wrapping without seam jump
      const v = theta <= Math.PI ? theta / Math.PI : 2 - theta / Math.PI;
      uvs[idx * 2] = ring.t;
      uvs[idx * 2 + 1] = clamp(v, 0, 1);

      spineTs[idx] = ring.t;
      finFlexes[idx] = ring.t;
    }
  }

  // CCW outward winding: (dP/dj = B) × (dP/di = T) = +N (outward!)
  const indices: number[] = [];
  for (let i = 0; i < ringCount - 1; i++) {
    const r0 = tubeRings[i];
    const r1 = tubeRings[i + 1];
    for (let j = 0; j < segR; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);

      if (r0.capDir !== null) {
        indices.push(a, c, b);
      } else if (r1.capDir !== null) {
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

  // Weld radial seam normals (j=0 & j=segR) & enforce clean pole normals
  const normAttr = geometry.getAttribute('normal');
  const norms = normAttr.array as Float32Array;
  for (let i = 0; i < ringCount; i++) {
    const ring = tubeRings[i];
    if (ring.capDir !== null) {
      for (let j = 0; j <= segR; j++) {
        const idx = (i * ringStride + j) * 3;
        norms[idx] = ring.capDir.x;
        norms[idx + 1] = ring.capDir.y;
        norms[idx + 2] = ring.capDir.z;
      }
      continue;
    }
    const i0 = (i * ringStride) * 3;
    const i1 = (i * ringStride + segR) * 3;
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

// ---------------------------------------------------------------------------
// 5. 3D Cambered Hydrofoil Wing / Flipper Geometry
// ---------------------------------------------------------------------------

/**
 * Generates a sculpted 3D cambered hydrofoil wing or flipper surface with authentic
 * airfoil thickness (rounded leading edge, muscular central spine, feathered trailing edge).
 *
 * Modes:
 * - `'bilateral'` (default): Complete symmetric ±Z hydrofoil body (Manta Ray / Eagle Ray)
 *   with separate dorsal (`v ∈ [0, 0.5]`) and ventral (`v ∈ [0.5, 1.0]`) UVs meeting seamlessly
 *   at the wingtips (`v = 0.5`), and global anterior-to-posterior `u ∈ [0, 1]`.
 * - `'single-left'` / `'single-right'`: Single +Z or -Z articulated flipper (Sea Turtle / Whale)
 *   with fin UVs (`u` root-to-tip, `v` leading-to-trailing) and sealed root/tip edges.
 */
export function createWingSurfaceGeometry(spec: WingSurfaceSpec): THREE.BufferGeometry {
  const halfSpan = Math.max(spec.halfSpan, 0.01);
  const lodScale = getEffectiveGeometryLodScale();
  const baseSegS = Math.max(6, Math.round(spec.segmentsSpan ?? 28));
  const baseSegC = Math.max(6, Math.round(spec.segmentsChord ?? 24));
  const segS =
    lodScale < 0.999
      ? Math.max(Math.min(baseSegS, 12), Math.round(baseSegS * lodScale))
      : baseSegS;
  const segC =
    lodScale < 0.999
      ? Math.max(Math.min(baseSegC, 10), Math.round(baseSegC * lodScale))
      : baseSegC;
  const mode = spec.mode ?? 'bilateral';

  // Span samples ordered strictly increasing along Z so winding math is uniform across all modes
  const spanSamples: number[] = [];
  if (mode === 'bilateral') {
    for (let i = -segS; i <= segS; i++) {
      spanSamples.push(i / segS); // -1 -> 0 -> +1
    }
  } else if (mode === 'single-left') {
    for (let i = 0; i <= segS; i++) {
      spanSamples.push(i / segS); // 0 -> +1
    }
  } else {
    for (let i = segS; i >= 0; i--) {
      spanSamples.push(-i / segS); // -1 -> 0
    }
  }

  // Auto-detect global anterior/posterior X bounds for bilateral UV normalization
  let frontX = spec.uvBoundsX?.frontX ?? -Infinity;
  let backX = spec.uvBoundsX?.backX ?? Infinity;
  if (!spec.uvBoundsX) {
    for (let i = 0; i < spanSamples.length; i++) {
      const s = Math.abs(spanSamples[i]);
      frontX = Math.max(frontX, spec.leadingEdgeX(s));
      backX = Math.min(backX, spec.trailingEdgeX(s));
    }
  }
  const spanX = Math.max(frontX - backX, 1e-4);

  const nSpan = spanSamples.length;
  const nChord = segC + 1;
  const surfaceVertCount = nSpan * nChord;
  const totalVerts = surfaceVertCount * 2; // 0..surfaceVertCount-1 dorsal, rest ventral

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const spineTs = new Float32Array(totalVerts);
  const finFlexes = new Float32Array(totalVerts);

  for (let is = 0; is < nSpan; is++) {
    const sSigned = spanSamples[is];
    const s = Math.abs(sSigned);
    const z = sSigned * halfSpan;
    const xLead = spec.leadingEdgeX(s);
    const xTrail = Math.min(xLead, spec.trailingEdgeX(s));
    const maxThick = Math.max(0, spec.thickness(s));

    for (let ic = 0; ic < nChord; ic++) {
      // Cosine-clustered near leading edge (ic=0) for silky-smooth rounded hydrofoil nose
      const cLin = ic / segC;
      const c =
        ic === 0 ? 0 : ic === segC ? 1 : 0.65 * cLin + 0.35 * (0.5 - 0.5 * Math.cos(Math.PI * cLin));

      const x = xLead + (xTrail - xLead) * c;
      const camber = spec.camberY ? spec.camberY(s, c) : 0;
      const halfThick = maxThick * airfoilThicknessProfile(c);

      const k = is * nChord + ic;
      const dorsalIdx = k;
      const ventralIdx = surfaceVertCount + k;

      // Dorsal (+Y) surface vertex
      positions[dorsalIdx * 3] = x;
      positions[dorsalIdx * 3 + 1] = camber + halfThick;
      positions[dorsalIdx * 3 + 2] = z;

      // Ventral (-Y) surface vertex
      positions[ventralIdx * 3] = x;
      positions[ventralIdx * 3 + 1] = camber - halfThick;
      positions[ventralIdx * 3 + 2] = z;

      const flexVal = Math.pow(s, 1.35);

      if (mode === 'bilateral') {
        const uBody = clamp((frontX - x) / spanX, 0, 1);
        // Dorsal: v = 0 (spine z=0) -> v = 0.5 (wingtips |z|=halfSpan)
        uvs[dorsalIdx * 2] = uBody;
        uvs[dorsalIdx * 2 + 1] = 0.5 * s;
        // Ventral: v = 0.5 (wingtips |z|=halfSpan) -> v = 1.0 (ventral belly midline z=0)
        uvs[ventralIdx * 2] = uBody;
        uvs[ventralIdx * 2 + 1] = 1.0 - 0.5 * s;

        spineTs[dorsalIdx] = uBody;
        spineTs[ventralIdx] = uBody;
      } else {
        // Single flipper/wing: u = root(0) -> tip(1), v = leading(0) -> trailing(1)
        uvs[dorsalIdx * 2] = s;
        uvs[dorsalIdx * 2 + 1] = c;
        uvs[ventralIdx * 2] = s;
        uvs[ventralIdx * 2 + 1] = c;

        spineTs[dorsalIdx] = s;
        spineTs[ventralIdx] = s;
      }

      finFlexes[dorsalIdx] = flexVal;
      finFlexes[ventralIdx] = flexVal;
    }
  }

  const indices: number[] = [];

  // Since spanSamples increases strictly along +Z (dP/di = +Z) and c increases toward -X (dP/dj = -X):
  // (dP/dj) × (dP/di) = (-X) × (+Z) = +Y (dorsal outward!).
  for (let is = 0; is < nSpan - 1; is++) {
    for (let ic = 0; ic < nChord - 1; ic++) {
      const a = is * nChord + ic;
      const b = (is + 1) * nChord + ic; // +Z
      const c = (is + 1) * nChord + (ic + 1);
      const d = is * nChord + (ic + 1); // -X

      // Dorsal (+Y outward)
      indices.push(a, d, b);
      indices.push(b, d, c);

      // Ventral (-Y outward)
      const va = surfaceVertCount + a;
      const vb = surfaceVertCount + b;
      const vc = surfaceVertCount + c;
      const vd = surfaceVertCount + d;
      indices.push(va, vb, vd);
      indices.push(vb, vc, vd);
    }
  }

  // Seal end caps at is = 0 (min Z end) and is = nSpan - 1 (max Z end) for watertightness
  // At is = 0 (outward normal = -Z): dorsal->ventral is -Y, +c is -X; (-X) × (-Y) = +Z, so flip for -Z
  for (let ic = 0; ic < nChord - 1; ic++) {
    const t0 = ic;
    const t1 = ic + 1;
    const b0 = surfaceVertCount + t0;
    const b1 = surfaceVertCount + t1;
    indices.push(t0, b0, t1);
    indices.push(t1, b0, b1);
  }
  // At is = nSpan - 1 (outward normal = +Z)
  const lastRowOffset = (nSpan - 1) * nChord;
  for (let ic = 0; ic < nChord - 1; ic++) {
    const t0 = lastRowOffset + ic;
    const t1 = lastRowOffset + ic + 1;
    const b0 = surfaceVertCount + t0;
    const b1 = surfaceVertCount + t1;
    indices.push(t0, t1, b0);
    indices.push(t1, b1, b0);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aSpineT', new THREE.BufferAttribute(spineTs, 1));
  geometry.setAttribute('aFinFlex', new THREE.BufferAttribute(finFlexes, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // Weld leading-edge (ic=0) and trailing-edge (ic=segC) normals smoothly across dorsal & ventral
  const normAttr = geometry.getAttribute('normal');
  const norms = normAttr.array as Float32Array;
  for (let is = 0; is < nSpan; is++) {
    for (const edgeIc of [0, segC]) {
      const dIdx = (is * nChord + edgeIc) * 3;
      const vIdx = (surfaceVertCount + is * nChord + edgeIc) * 3;
      let nx = norms[dIdx] + norms[vIdx];
      let ny = norms[dIdx + 1] + norms[vIdx + 1];
      let nz = norms[dIdx + 2] + norms[vIdx + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-6) {
        nx /= len;
        ny /= len;
        nz /= len;
        norms[dIdx] = norms[vIdx] = nx;
        norms[dIdx + 1] = norms[vIdx + 1] = ny;
        norms[dIdx + 2] = norms[vIdx + 2] = nz;
      }
    }
  }
  normAttr.needsUpdate = true;

  return sanitizeBufferGeometry(geometry);
}
