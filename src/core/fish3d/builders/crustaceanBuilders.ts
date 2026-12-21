/**
 * 3D Articulated Crustacean Sculpted Builders for Blue Hole Focus.
 *
 * Exports `buildCrustacean3D` (`Fish3DBuilderFn`), dispatching cleanly to 4 bespoke
 * museum-grade articulated 3D armored arthropod rigs:
 * 1. Japanese Giant Spider Crab (`spider-crab`, `headStyle: 'crab'`)
 *    — Knobby pyriform 3D carapace with dorsal tubercles & twin rostrum horns,
 *      8 multi-jointed arching spider legs with cream-white joint rings in an
 *      alternating metachronal wave gait, plus 2 long articulated cheliped pincer claws.
 * 2. Peacock Mantis Shrimp (`mantis-shrimp`, `headStyle: 'mantis'`)
 *    — Iridescent emerald-teal cephalothorax + 6 overlapping curved abdominal armor plates,
 *      broad vibrant 5-blade scalloped tail fan, folded crimson-orange raptorial smasher
 *      hammer-clubs, twin independently tilting compound trinocular stalked eyes,
 *      fluttering feathered antennal scales, and rapid-rippling ventral pleopods.
 * 3. Ornate Spiny Lobster (`spiny-lobster`, `headStyle: 'lobster'`)
 *    — Armored spiny carapace crowned with twin curved supraorbital horns, 6 arched
 *      overlapping segmented tail armor plates, broad 5-blade fanned uropod tail,
 *      twin sweeping ultra-long arched whip antennae, and 5 pairs of banded walking legs.
 * 4. White-Sock Cleaner Shrimp (`cleaner-shrimp`, `headStyle: 'shrimp'`)
 *    — Translucent-glossy arched crimson & pure-white banded carapace & 6-segment curved
 *      abdomen, serrated rostrum crest, delicate fanned tail, 4 extra-long gossamer white
 *      sweeping sensory whiskers, and delicate red legs tipped with crisp pure-white socks.
 *
 * Coordinate & UV Convention (shared with `geometryUtils.ts` & `underwaterMaterial.ts`):
 * - Local space: +X Forward, -X Backward, +Y Dorsal (up), -Y Ventral (down), ±Z Lateral.
 * - Centered near (0, 0, 0) with canonical total span ≈ 2.0–2.35 local units.
 * - All CanvasTextures use `flipY = false` (UV v=0 dorsal -> v=1 ventral).
 * - Null-texture safe (`textures.albedoMap === null` in Vitest/Node).
 * - Disposal strictly disposes only instance-owned geometries & materials (NEVER `textures.dispose()`).
 */

import * as THREE from 'three';
import type { FishSpecies } from '../../fishCatalog';
import {
  createCurvedFinGeometry,
  createLoftedBodyGeometry,
  createTaperedTubeGeometry,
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
  createGlassCorneaMaterial,
  createUnderwaterFishMaterial,
  updateUnderwaterUniforms,
} from '../underwaterMaterial';

// ============================================================================
// Shared Math, Geometry, Articulation & Safe Disposal Helpers
// ============================================================================

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Remaps the UV `u` channel of a BufferGeometry from `[0, 1]` into `[uMin, uMax]`
 * so anterior cephalothorax shields sample strictly the head/carapace band of the
 * procedural 512×512 species texture while segmented abdominal plates span the rear band.
 */
function remapGeometryU(
  geometry: THREE.BufferGeometry,
  uMin: number,
  uMax: number,
): THREE.BufferGeometry {
  const uvAttr = geometry.getAttribute('uv');
  if (uvAttr) {
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setX(i, lerp(uMin, uMax, clamp(uvAttr.getX(i), 0, 1)));
    }
    uvAttr.needsUpdate = true;
  }
  return geometry;
}

/**
 * Ensures explicit `aSpineT` and `aFinFlex` vertex attributes exist on any BufferGeometry
 * so custom underwater GLSL shaders run deterministically across every WebGL backend.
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
 * Merges multiple BufferGeometries (position, normal, uv, aSpineT, aFinFlex, index)
 * into a single watertight mesh geometry and disposes source fragments immediately.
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
 * Safely disposes every geometry and material created by this instance.
 * NEVER disposes shared cached textures (`SpeciesThreeTextures`).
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
 * Creates a small closed tapered 3D spine / tubercle / horn along a 3-point curve.
 */
function createCurvedSpineGeometry(
  base: THREE.Vector3,
  mid: THREE.Vector3,
  tip: THREE.Vector3,
  baseRadius: number,
  tipRadius = 0.0025,
  tubularSegments = 8,
  radialSegments = 8,
): THREE.BufferGeometry {
  return createTaperedTubeGeometry(
    [base, mid, tip],
    (t) => lerp(baseRadius, tipRadius, Math.pow(t, 0.85)),
    tubularSegments,
    radialSegments,
    true,
  );
}

/**
 * Creates a solid, sculpted, double-walled curved arthropod abdominal armor plate (tergite).
 *
 * Local coordinates:
 * - Anterior tucked edge at `x = +length * 0.15` (tucks smoothly inside predecessor plate)
 * - Posterior flared armored rim at `x = -length * 0.85` (overlaps successor plate)
 * - Wraps symmetrically over the dorsal arch (`phi = 0` is `+Y` top, `phi = ±halfArc` are
 *   flared lateral pleura armor skirts curving downward along `±Z`).
 * - UVs map `u ∈ [uStart, uEnd]` front-to-back and `v ∈ [0, 0.85]` dorsal-to-ventral
 *   so species albedo & bump textures flow continuously across overlapping armor plates!
 */
interface ArthropodTergiteSpec {
  length: number;
  radiusYFront: number;
  radiusYRear: number;
  radiusZFront: number;
  radiusZRear: number;
  halfArcRad?: number;
  shellThickness?: number;
  dorsalRidgeHeight?: number;
  pleuraPointExtend?: number;
  rearFlare?: number;
  uStart?: number;
  uEnd?: number;
  segmentsLength?: number;
  segmentsArc?: number;
}

function createArthropodTergiteGeometry(spec: ArthropodTergiteSpec): THREE.BufferGeometry {
  const segS = Math.max(4, Math.round(spec.segmentsLength ?? 8));
  const segA = Math.max(10, Math.round(spec.segmentsArc ?? 20));
  const halfArc = clamp(spec.halfArcRad ?? Math.PI * 0.68, 0.5, Math.PI * 0.92);
  const thick = Math.max(0.004, spec.shellThickness ?? 0.016);
  const ridgeH = spec.dorsalRidgeHeight ?? 0.012;
  const pleuraExt = spec.pleuraPointExtend ?? 0.02;
  const rearFlare = spec.rearFlare ?? 0.012;
  const uStart = spec.uStart ?? 0.35;
  const uEnd = spec.uEnd ?? 0.45;

  const cols = segS + 1; // s: 0 (anterior) -> 1 (posterior)
  const rows = segA + 1; // phi: -halfArc (-Z) -> 0 (+Y) -> +halfArc (+Z)
  const faceCount = cols * rows;
  const totalVerts = faceCount * 2; // 0..faceCount-1 outer shell, faceCount..2*faceCount-1 inner shell

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const spineTs = new Float32Array(totalVerts);
  const finFlexes = new Float32Array(totalVerts);

  for (let iu = 0; iu < cols; iu++) {
    const s = iu / segS;
    // Slight tuck at s=0, clean armored lip flare near s=1
    const flare = rearFlare * Math.pow(s, 2.2) - rearFlare * 0.38 * Math.pow(1 - s, 2.0);
    const rYBase = lerp(spec.radiusYFront, spec.radiusYRear, s) + flare;
    const rZBase = lerp(spec.radiusZFront, spec.radiusZRear, s) + flare * 1.15;
    const baseX = spec.length * (0.16 - s * 1.01);

    for (let iv = 0; iv < rows; iv++) {
      const vf = iv / segA; // 0..1
      const phi = (vf * 2 - 1) * halfArc; // -halfArc..+halfArc
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const absPhiNorm = Math.abs(phi) / halfArc;

      // Subtle dorsal carina keel ridge along centerline + slight lateral pleura sweep-back
      const ridgeBoost = ridgeH * Math.exp(-Math.pow(phi / 0.24, 2)) * (0.45 + 0.55 * s);
      const pleuraSweepX = -pleuraExt * Math.pow(absPhiNorm, 2.2) * (0.3 + 0.7 * s);
      const pleuraFlareZ = 0.014 * Math.pow(absPhiNorm, 2.4) * (0.4 + 0.6 * s);

      const rx = rZBase + pleuraFlareZ;
      const ry = rYBase + ridgeBoost;

      const ox = baseX + pleuraSweepX;
      const oy = ry * cosP;
      const oz = rx * sinP;

      // Outward radial direction in YZ plane for clean shell wall thickness
      const ny = cosP;
      const nz = sinP;
      const nLen = Math.hypot(ny, nz) || 1;
      const inY = oy - (ny / nLen) * thick;
      const inZ = oz - (nz / nLen) * thick;

      const k = iu * rows + iv;
      const outIdx = k;
      const inIdx = faceCount + k;

      positions[outIdx * 3] = ox;
      positions[outIdx * 3 + 1] = oy;
      positions[outIdx * 3 + 2] = oz;

      positions[inIdx * 3] = ox;
      positions[inIdx * 3 + 1] = inY;
      positions[inIdx * 3 + 2] = inZ;

      const uCoord = clamp(lerp(uStart, uEnd, s), 0, 1);
      const vCoord = clamp(Math.abs(phi) / Math.PI, 0, 0.92);

      uvs[outIdx * 2] = uCoord;
      uvs[outIdx * 2 + 1] = vCoord;
      uvs[inIdx * 2] = uCoord;
      uvs[inIdx * 2 + 1] = vCoord;

      spineTs[outIdx] = uCoord;
      spineTs[inIdx] = uCoord;
      finFlexes[outIdx] = 0;
      finFlexes[inIdx] = 0;
    }
  }

  const indices: number[] = [];

  // Outer shell: (dP/ds = -X) × (dP/dphi = +Z at top) = +Y (outward) -> (a, b, d), (b, c, d)
  for (let iu = 0; iu < segS; iu++) {
    for (let iv = 0; iv < segA; iv++) {
      const a = iu * rows + iv;
      const b = (iu + 1) * rows + iv;
      const c = (iu + 1) * rows + (iv + 1);
      const d = iu * rows + (iv + 1);

      indices.push(a, b, d);
      indices.push(b, c, d);

      // Inner shell (reversed winding)
      const ia = faceCount + a;
      const ib = faceCount + b;
      const ic = faceCount + c;
      const id = faceCount + d;
      indices.push(ia, id, ib);
      indices.push(ib, id, ic);
    }
  }

  // Seal anterior rim (iu = 0, outward normal ≈ +X)
  for (let iv = 0; iv < segA; iv++) {
    const o0 = iv;
    const o1 = iv + 1;
    const i0 = faceCount + o0;
    const i1 = faceCount + o1;
    indices.push(o0, o1, i0);
    indices.push(o1, i1, i0);
  }

  // Seal posterior armored lip (iu = segS, outward normal ≈ -X)
  const rearOff = segS * rows;
  for (let iv = 0; iv < segA; iv++) {
    const o0 = rearOff + iv;
    const o1 = rearOff + iv + 1;
    const i0 = faceCount + o0;
    const i1 = faceCount + o1;
    indices.push(o0, i0, o1);
    indices.push(o1, i0, i1);
  }

  // Seal -Z lateral pleura edge (iv = 0)
  for (let iu = 0; iu < segS; iu++) {
    const o0 = iu * rows;
    const o1 = (iu + 1) * rows;
    const i0 = faceCount + o0;
    const i1 = faceCount + o1;
    indices.push(o0, i0, o1);
    indices.push(o1, i0, i1);
  }

  // Seal +Z lateral pleura edge (iv = segA)
  for (let iu = 0; iu < segS; iu++) {
    const o0 = iu * rows + segA;
    const o1 = (iu + 1) * rows + segA;
    const i0 = faceCount + o0;
    const i1 = faceCount + o1;
    indices.push(o0, o1, i0);
    indices.push(o1, i1, i0);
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
 * Helper to build a glossy underwater chitin material with rigid vertex attachment
 * (`swimAmp: 0`) so articulated sub-groups never drift from their sockets while still
 * receiving animated dorsal caustics, wet Fresnel rim light, and SSS highlights.
 */
function createChitinMaterial(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
  liveUniforms: UnderwaterUniforms[],
  opts: {
    useSpeciesTexture?: boolean;
    color?: THREE.ColorRepresentation;
    roughness?: number;
    metalness?: number;
    clearcoat?: number;
    clearcoatRoughness?: number;
    iridescence?: number;
    iridescenceIOR?: number;
    bumpScale?: number;
    rimColor?: THREE.ColorRepresentation;
    rimStrength?: number;
    sssColor?: THREE.ColorRepresentation;
    sssStrength?: number;
    causticsIntensity?: number;
    opacity?: number;
    transparent?: boolean;
    depthWrite?: boolean;
    side?: THREE.Side;
    bodyLength?: number;
  },
): THREE.MeshPhysicalMaterial {
  const matObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'turtle',
    isFin: false,
    swimAmp: 0.0,
    bodyLength: opts.bodyLength ?? 2.0,
    useSpeciesTexture: opts.useSpeciesTexture ?? false,
    color: opts.color,
    roughness: opts.roughness ?? 0.24,
    metalness: opts.metalness ?? 0.14,
    clearcoat: opts.clearcoat ?? 0.9,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.12,
    bumpScale: opts.bumpScale ?? 0.026,
    rimColor: opts.rimColor,
    rimStrength: opts.rimStrength ?? 0.52,
    sssColor: opts.sssColor,
    sssStrength: opts.sssStrength ?? 0.18,
    causticsIntensity: opts.causticsIntensity ?? 0.44,
    opacity: opts.opacity ?? 1.0,
    transparent: opts.transparent ?? false,
    depthWrite: opts.depthWrite ?? true,
    side: opts.side ?? THREE.FrontSide,
  });

  if (opts.iridescence !== undefined) {
    matObj.material.iridescence = opts.iridescence;
    matObj.material.iridescenceIOR = opts.iridescenceIOR ?? 1.42;
  }

  liveUniforms.push(matObj.uniforms);
  return matObj.material;
}

/**
 * Helper to create a flexible underwater filament / blade material (antennae, whiskers,
 * scalloped uropod fan blades, feathered scales, pleopod paddles) whose root (`aFinFlex=0`)
 * stays locked to its articulated pivot while outer tips catch silky water flow.
 */
function createFlexAppendageMaterial(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
  liveUniforms: UnderwaterUniforms[],
  opts: {
    useSpeciesTexture?: boolean;
    color?: THREE.ColorRepresentation;
    swimAmp?: number;
    swimFreq?: number;
    roughness?: number;
    metalness?: number;
    clearcoat?: number;
    iridescence?: number;
    rimColor?: THREE.ColorRepresentation;
    rimStrength?: number;
    sssColor?: THREE.ColorRepresentation;
    sssStrength?: number;
    opacity?: number;
    transparent?: boolean;
    depthWrite?: boolean;
    emissive?: THREE.ColorRepresentation;
    emissiveIntensity?: number;
  },
): THREE.MeshPhysicalMaterial {
  const matObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'turtle',
    isFin: true,
    followBodyWave: false,
    swimAmp: opts.swimAmp ?? 0.06,
    swimFreq: opts.swimFreq ?? 2.8,
    bodyLength: 2.0,
    useSpeciesTexture: opts.useSpeciesTexture ?? false,
    color: opts.color,
    roughness: opts.roughness ?? 0.24,
    metalness: opts.metalness ?? 0.1,
    clearcoat: opts.clearcoat ?? 0.78,
    clearcoatRoughness: 0.14,
    rimColor: opts.rimColor,
    rimStrength: opts.rimStrength ?? 0.58,
    sssColor: opts.sssColor,
    sssStrength: opts.sssStrength ?? 0.58,
    causticsIntensity: 0.28,
    opacity: opts.opacity ?? 0.94,
    transparent: opts.transparent ?? (opts.opacity !== undefined && opts.opacity < 0.99),
    depthWrite: opts.depthWrite ?? !(opts.opacity !== undefined && opts.opacity < 0.85),
    side: THREE.DoubleSide,
  });

  if (opts.iridescence !== undefined) {
    matObj.material.iridescence = opts.iridescence;
    matObj.material.iridescenceIOR = 1.45;
  }
  if (opts.emissive !== undefined) {
    matObj.material.emissive.set(opts.emissive);
    matObj.material.emissiveIntensity = opts.emissiveIntensity ?? 0.24;
  }

  liveUniforms.push(matObj.uniforms);
  return matObj.material;
}

/**
 * Creates a rounded 3D joint collar ring oriented perpendicular to a given bone axis.
 */
function createJointCollarGeometry(
  center: THREE.Vector3,
  axis: THREE.Vector3,
  majorRadius: number,
  tubeRadius: number,
): THREE.BufferGeometry {
  const geo = new THREE.TorusGeometry(majorRadius, tubeRadius, 7, 12);
  const dir = axis.clone().normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  geo.applyQuaternion(quat);
  geo.translate(center.x, center.y, center.z);
  return ensureUnderwaterAttributes(geo);
}

/**
 * Creates a sculpted curved 3D 5-blade tail fan (central ridged telson + 4 scalloped uropods)
 * centered at local `(0, 0, 0)` and extending backward along `-X`.
 */
interface TailFanResult {
  group: THREE.Group;
  outerUropods: { left: THREE.Group; right: THREE.Group };
}

function createFiveBladeTailFan(opts: {
  length: number;
  spreadZ: number;
  telsonMat: THREE.Material;
  innerUropodMat: THREE.Material;
  outerUropodMat: THREE.Material;
  rimAccentMat?: THREE.Material;
  dropY?: number;
}): TailFanResult {
  const group = new THREE.Group();
  group.name = 'crustacean-tail-fan';
  const L = opts.length;
  const W = opts.spreadZ;
  const dropY = opts.dropY ?? -0.04;

  // 1. Central armored telson blade (sculpted thick median spine tapering to rounded/pointed tip)
  const telsonGeo = createLoftedBodyGeometry({
    length: L * 0.94,
    segmentsLength: 16,
    segmentsRadial: 14,
    dorsalY: (u) => {
      const env = Math.sin(Math.pow(clamp(u, 0, 1), 0.72) * Math.PI);
      return 0.022 * (1 - 0.52 * u) * (0.28 + 0.72 * env);
    },
    ventralY: (u) => 0.011 * (1 - 0.55 * u) * (0.25 + 0.75 * Math.sin(clamp(u, 0, 1) * Math.PI)),
    halfWidthZ: (u) => W * 0.24 * (1 - 0.52 * Math.pow(u, 1.35)) * Math.pow(Math.sin(clamp(u, 0.02, 0.99) * Math.PI * 0.94), 0.38),
    superPower: () => 2.6,
    spineCurveY: (u) => dropY * Math.pow(u, 1.3),
  });
  telsonGeo.translate(-L * 0.45, 0, 0);
  const telsonMesh = new THREE.Mesh(telsonGeo, opts.telsonMat);
  telsonMesh.name = 'tail-telson';
  group.add(telsonMesh);

  // Helper to craft an angled scalloped uropod paddle blade via createCurvedFinGeometry
  const makeUropodBlade = (
    sideSign: 1 | -1,
    angleRad: number,
    bladeLen: number,
    bladeWidth: number,
    yOffset: number,
    mat: THREE.Material,
  ): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(-0.02, yOffset, sideSign * 0.032);
    pivot.rotation.y = sideSign * angleRad;

    const geo = createCurvedFinGeometry({
      rootCurve: [
        [0.02, 0.008, -sideSign * bladeWidth * 0.14],
        [0.0, 0.004, 0],
        [0.015, 0.0, sideSign * bladeWidth * 0.18],
      ],
      outerCurve: [
        [-bladeLen * 0.86, dropY * 0.85, -sideSign * bladeWidth * 0.46],
        [-bladeLen * 1.02, dropY * 1.05, 0],
        [-bladeLen * 0.88, dropY * 0.88, sideSign * bladeWidth * 0.52],
      ],
      subdivisionsU: 10,
      subdivisionsV: 12,
      baseThickness: 0.014,
      tipThickness: 0.0028,
      flexWeight: 0.85,
      sideSign,
      camber: -0.012,
    });
    const mesh = new THREE.Mesh(geo, mat);
    pivot.add(mesh);

    // Optional vibrant outer rim ridge along the scalloped edge
    if (opts.rimAccentMat) {
      const rimPts = [
        new THREE.Vector3(-bladeLen * 0.86, dropY * 0.85, -sideSign * bladeWidth * 0.44),
        new THREE.Vector3(-bladeLen * 1.01, dropY * 1.05, 0),
        new THREE.Vector3(-bladeLen * 0.88, dropY * 0.88, sideSign * bladeWidth * 0.50),
      ];
      const rimGeo = createTaperedTubeGeometry(
        rimPts,
        (t) => 0.0075 * (0.7 + 0.3 * Math.sin(t * Math.PI)),
        12,
        6,
        true,
      );
      const rimMesh = new THREE.Mesh(rimGeo, opts.rimAccentMat);
      pivot.add(rimMesh);
    }

    return pivot;
  };

  // 2. Paired Inner Uropod Blades (Endopods) — +angle fans -X blade outward toward +Z!
  const leftInner = makeUropodBlade(1, 0.34, L * 0.96, W * 0.42, -0.008, opts.innerUropodMat);
  const rightInner = makeUropodBlade(-1, 0.34, L * 0.96, W * 0.42, -0.008, opts.innerUropodMat);
  group.add(leftInner, rightInner);

  // 3. Paired Outer Uropod Blades (Exopods) — wider & articulated for dynamic fanning!
  const leftOuter = makeUropodBlade(1, 0.68, L * 1.02, W * 0.46, -0.015, opts.outerUropodMat);
  const rightOuter = makeUropodBlade(-1, 0.68, L * 1.02, W * 0.46, -0.015, opts.outerUropodMat);
  group.add(leftOuter, rightOuter);

  return { group, outerUropods: { left: leftOuter, right: rightOuter } };
}

// ============================================================================
// 1. JAPANESE GIANT SPIDER CRAB (`spider-crab`, `headStyle: 'crab'`)
// ============================================================================

interface SpiderCrabLegRig {
  sideSign: 1 | -1;
  pairIndex: number;
  baseYaw: number;
  baseLiftZ: number;
  upperPivot: THREE.Group;
  midPivot: THREE.Group;
  tipPivot: THREE.Group;
  baseMidBend: number;
  baseTipBend: number;
}

interface SpiderCrabClawRig {
  sideSign: 1 | -1;
  armPivot: THREE.Group;
  forearmPivot: THREE.Group;
  dactylPivot: THREE.Group;
  baseArmYaw: number;
  baseForearmYaw: number;
}

function buildSpiderCrab3D(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const root = new THREE.Group();
  root.name = `crustacean-spider-crab-${species.id}`;

  const bodyRig = new THREE.Group();
  bodyRig.name = 'spider-crab-body-rig';
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // Shared museum-grade materials for Macrocheira kaempferi
  const carapaceMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: true,
    color: textures.albedoMap ? '#ffffff' : species.primaryColor,
    roughness: 0.34,
    metalness: 0.08,
    clearcoat: 0.72,
    clearcoatRoughness: 0.24,
    bumpScale: 0.036,
    rimColor: '#fdba74',
    rimStrength: 0.46,
    sssColor: '#fb923c',
    sssStrength: 0.14,
    causticsIntensity: 0.45,
    bodyLength: 1.8,
  });

  const spineAccentMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#c2410c',
    roughness: 0.32,
    metalness: 0.1,
    clearcoat: 0.78,
    rimColor: '#fed7aa',
    rimStrength: 0.45,
    sssStrength: 0.12,
  });

  const legShellMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#ea580c',
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.84,
    clearcoatRoughness: 0.16,
    rimColor: '#fed7aa',
    rimStrength: 0.52,
    sssColor: '#fb923c',
    sssStrength: 0.2,
  });

  const creamRingMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: species.accentColor || '#fef3c7',
    roughness: 0.24,
    metalness: 0.06,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
    rimColor: '#ffffff',
    rimStrength: 0.5,
    sssColor: '#fef3c7',
    sssStrength: 0.26,
  });

  const darkTipMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#7c2d12',
    roughness: 0.22,
    metalness: 0.14,
    clearcoat: 0.9,
    rimColor: '#fde68a',
    rimStrength: 0.44,
  });

  const plastronMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#f5d0a9',
    roughness: 0.4,
    metalness: 0.04,
    clearcoat: 0.55,
    rimStrength: 0.3,
  });

  const eyeDomeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#090d16'),
    roughness: 0.06,
    metalness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 0.45,
    iridescenceIOR: 1.4,
  });
  const corneaMat = createGlassCorneaMaterial();

  // 1. Sculpted Knobby Pear-Shaped Armored 3D Carapace
  // Narrow pointed front at +X (u=0), wide bulbous rounded rear at -X (u=1)
  const carapaceLen = 0.64;
  const carapaceGeo = createLoftedBodyGeometry({
    length: carapaceLen,
    segmentsLength: 32,
    segmentsRadial: 24,
    dorsalY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const dome = Math.pow(Math.sin(Math.pow(u, 0.72) * Math.PI), 0.74);
      const cardiacBump = 0.022 * Math.exp(-Math.pow((u - 0.56) / 0.18, 2));
      const gastricBump = 0.016 * Math.exp(-Math.pow((u - 0.30) / 0.14, 2));
      return 0.165 * dome + cardiacBump + gastricBump;
    },
    ventralY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const belly = Math.pow(Math.sin(Math.pow(u, 0.78) * Math.PI), 0.78);
      return 0.088 * belly;
    },
    halfWidthZ: (u) => {
      if (u <= 0 || u >= 1) return 0;
      // Classic pyriform (pear/triangular) spider-crab silhouette: narrow brow, broad rounded rear
      const pearEnvelope = Math.pow(Math.sin(Math.pow(u, 0.62) * Math.PI), 0.66);
      const rearBulge = 0.46 + 0.68 * Math.pow(u, 0.82) * (1 - 0.22 * Math.pow(u, 3.0));
      return 0.295 * pearEnvelope * rearBulge;
    },
    superPower: (u) => lerp(2.2, 2.75, Math.sin(u * Math.PI)),
    spineCurveY: (u) => 0.035 + 0.028 * Math.sin(u * Math.PI * 0.85) - 0.018 * u,
  });
  // Slight rearward shift so center of mass sits cleanly between claws and rear legs
  carapaceGeo.translate(-0.04, 0.05, 0);
  const carapaceMesh = new THREE.Mesh(carapaceGeo, carapaceMat);
  carapaceMesh.name = 'spider-crab-carapace';
  bodyRig.add(carapaceMesh);

  // Sculpted ventral sternal plastron & tucked abdominal apron (authenticity in 360° BioModal)
  const sternumGeo = createLoftedBodyGeometry({
    length: 0.44,
    segmentsLength: 16,
    segmentsRadial: 16,
    dorsalY: (u) => 0.02 * Math.sin(u * Math.PI),
    ventralY: (u) => 0.045 * Math.pow(Math.sin(u * Math.PI), 0.7),
    halfWidthZ: (u) => 0.18 * Math.pow(Math.sin(Math.pow(u, 0.72) * Math.PI), 0.65),
    superPower: () => 3.2,
  });
  sternumGeo.translate(-0.06, -0.012, 0);
  const sternumMesh = new THREE.Mesh(sternumGeo, plastronMat);
  sternumMesh.name = 'spider-crab-sternum';
  bodyRig.add(sternumMesh);

  // 2. Carapace Tubercles, Lateral Spines & Twin Divergent Pointed Rostrum Horns
  const tubercleParts: THREE.BufferGeometry[] = [];

  // Twin pointed divergent rostrum horns projecting forward at +X
  for (const s of [-1, 1] as const) {
    tubercleParts.push(
      createCurvedSpineGeometry(
        new THREE.Vector3(0.25, 0.092, s * 0.032),
        new THREE.Vector3(0.325, 0.105, s * 0.056),
        new THREE.Vector3(0.39, 0.122, s * 0.082),
        0.022,
        0.004,
        10,
        8,
      ),
    );
    // Supraorbital & postorbital brow spines flanking the eye sockets
    tubercleParts.push(
      createCurvedSpineGeometry(
        new THREE.Vector3(0.21, 0.106, s * 0.082),
        new THREE.Vector3(0.245, 0.125, s * 0.108),
        new THREE.Vector3(0.268, 0.135, s * 0.124),
        0.014,
        0.003,
        6,
        6,
      ),
    );
  }

  // Symmetrical dorsal & branchial carapace tubercles / conical spines
  const knobSpecs: Array<[number, number, number, number, number]> = [
    // [x, y, z, radius, height] — mirrored when z > 0
    [0.12, 0.188, 0, 0.024, 0.028],
    [0.01, 0.218, 0, 0.028, 0.034],
    [-0.12, 0.215, 0, 0.027, 0.03],
    [-0.23, 0.184, 0, 0.022, 0.026],
    [0.08, 0.175, 0.085, 0.02, 0.026],
    [-0.04, 0.194, 0.135, 0.024, 0.032],
    [-0.16, 0.182, 0.165, 0.023, 0.03],
    [-0.25, 0.15, 0.13, 0.019, 0.024],
    [0.02, 0.128, 0.195, 0.018, 0.032],
    [-0.10, 0.125, 0.242, 0.02, 0.038],
    [-0.22, 0.115, 0.225, 0.018, 0.034],
  ];

  for (const [kx, ky, kz, kr, kh] of knobSpecs) {
    const sides = kz === 0 ? [0] : [-1, 1];
    for (const s of sides) {
      const zPos = kz * s;
      const outZ = s === 0 ? 0 : s * kh * 0.55;
      const base = new THREE.Vector3(kx, ky - 0.008, zPos);
      const mid = new THREE.Vector3(kx + 0.004, ky + kh * 0.52, zPos + outZ * 0.5);
      const tip = new THREE.Vector3(kx + 0.008, ky + kh, zPos + outZ);
      tubercleParts.push(createCurvedSpineGeometry(base, mid, tip, kr, kr * 0.24, 6, 8));
    }
  }

  const tuberclesGeo = mergeBufferGeometries(tubercleParts, true);
  const tuberclesMesh = new THREE.Mesh(tuberclesGeo, spineAccentMat);
  tuberclesMesh.name = 'spider-crab-tubercles-and-rostrum';
  bodyRig.add(tuberclesMesh);

  // Cream dorsal carapace spotting accents (subtle raised pearlescent nodules)
  const creamSpotParts: THREE.BufferGeometry[] = [];
  const spotPositions: Array<[number, number, number, number]> = [
    [0.05, 0.205, 0.06, 0.016],
    [-0.08, 0.206, 0.09, 0.018],
    [-0.19, 0.175, 0.085, 0.015],
    [-0.02, 0.168, 0.17, 0.015],
  ];
  for (const [sx, sy, sz, sr] of spotPositions) {
    for (const side of [-1, 1] as const) {
      const sp = new THREE.SphereGeometry(sr, 10, 8);
      sp.scale(1.1, 0.55, 1.0);
      sp.translate(sx, sy, sz * side);
      creamSpotParts.push(ensureUnderwaterAttributes(sp));
    }
  }
  const creamSpotsGeo = mergeBufferGeometries(creamSpotParts, true);
  const creamSpotsMesh = new THREE.Mesh(creamSpotsGeo, creamRingMat);
  bodyRig.add(creamSpotsMesh);

  // 3. Stalked Compound Eyes & Twitching Antennules
  const eyeStalks: THREE.Group[] = [];
  for (const s of [-1, 1] as const) {
    const eyePivot = new THREE.Group();
    eyePivot.name = s > 0 ? 'crab-eye-left' : 'crab-eye-right';
    eyePivot.position.set(0.245, 0.095, s * 0.068);

    const stalkGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.032, 0.018, s * 0.018),
        new THREE.Vector3(0.058, 0.032, s * 0.032),
      ],
      (t) => lerp(0.014, 0.011, t),
      8,
      8,
      true,
    );
    eyePivot.add(new THREE.Mesh(stalkGeo, spineAccentMat));

    const domeGeo = new THREE.SphereGeometry(0.022, 14, 12);
    const domeMesh = new THREE.Mesh(domeGeo, eyeDomeMat);
    domeMesh.position.set(0.062, 0.034, s * 0.035);
    eyePivot.add(domeMesh);

    const cGeo = new THREE.SphereGeometry(0.024, 12, 10);
    const cMesh = new THREE.Mesh(cGeo, corneaMat);
    cMesh.position.copy(domeMesh.position);
    eyePivot.add(cMesh);

    bodyRig.add(eyePivot);
    eyeStalks.push(eyePivot);
  }

  // Pair of short sensory antennules below rostrum
  const crabAntennules: THREE.Group[] = [];
  for (const s of [-1, 1] as const) {
    const antPivot = new THREE.Group();
    antPivot.position.set(0.265, 0.062, s * 0.036);
    const antGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.07, 0.01, s * 0.03),
        new THREE.Vector3(0.14, -0.015, s * 0.065),
      ],
      (t) => lerp(0.006, 0.0018, t),
      10,
      6,
      true,
    );
    antPivot.add(new THREE.Mesh(antGeo, creamRingMat));
    bodyRig.add(antPivot);
    crabAntennules.push(antPivot);
  }

  // 4. 8 Long Articulated Multi-Jointed 3D Spider Legs (4 per side) with Cream-White Joint Rings!
  const legRigs: SpiderCrabLegRig[] = [];

  // Leg layout parameters per pair (frontmost walking pair 0 -> rearmost pair 3)
  // Carefully balanced so total span ≈ 2.1 units and legs arch gracefully like real spider crabs!
  const legPairConfigs = [
    { socketX: 0.09, socketZ: 0.195, baseYaw: 0.56, femurLen: 0.44, tibiaLen: 0.43, dactylLen: 0.25, liftY: 0.16 },
    { socketX: -0.02, socketZ: 0.232, baseYaw: 0.14, femurLen: 0.47, tibiaLen: 0.45, dactylLen: 0.26, liftY: 0.18 },
    { socketX: -0.13, socketZ: 0.242, baseYaw: -0.28, femurLen: 0.44, tibiaLen: 0.42, dactylLen: 0.24, liftY: 0.16 },
    { socketX: -0.23, socketZ: 0.212, baseYaw: -0.74, femurLen: 0.39, tibiaLen: 0.38, dactylLen: 0.22, liftY: 0.13 },
  ];

  for (const sideSign of [1, -1] as const) {
    for (let pairIdx = 0; pairIdx < legPairConfigs.length; pairIdx++) {
      const cfg = legPairConfigs[pairIdx];
      const upperPivot = new THREE.Group();
      upperPivot.name = `crab-leg-${sideSign > 0 ? 'L' : 'R'}-${pairIdx + 1}`;
      upperPivot.position.set(cfg.socketX, 0.025, sideSign * cfg.socketZ);
      // Orient local +Z outward along the leg's splay direction
      const yaw = sideSign > 0 ? cfg.baseYaw : -cfg.baseYaw;
      upperPivot.rotation.y = yaw;
      bodyRig.add(upperPivot);

      // --- Femur (Merus) segment arching upward & outward along sideSign * Z ---
      const fEnd = new THREE.Vector3(0, cfg.liftY, sideSign * cfg.femurLen);
      const fMid = new THREE.Vector3(0, cfg.liftY * 0.78 + 0.045, sideSign * cfg.femurLen * 0.52);
      const femurGeo = createTaperedTubeGeometry(
        [new THREE.Vector3(0, 0, 0), fMid, fEnd],
        (t) => lerp(0.029, 0.021, t) * (1 + 0.1 * Math.sin(t * Math.PI)),
        10,
        8,
        true,
      );
      upperPivot.add(new THREE.Mesh(femurGeo, legShellMat));

      // Cream-white joint rings on femur (basal coxa collar + mottled mid-band + knee condyle ring!)
      const femurRingParts: THREE.BufferGeometry[] = [];
      const fDirBase = fMid.clone().normalize();
      const fDirEnd = fEnd.clone().sub(fMid).normalize();
      femurRingParts.push(createJointCollarGeometry(new THREE.Vector3(0, 0.01, sideSign * 0.03), fDirBase, 0.029, 0.0085));
      femurRingParts.push(createJointCollarGeometry(fMid.clone().multiplyScalar(0.96), fEnd.clone().normalize(), 0.025, 0.007));
      femurRingParts.push(createJointCollarGeometry(fEnd, fDirEnd, 0.023, 0.009));
      upperPivot.add(new THREE.Mesh(mergeBufferGeometries(femurRingParts, true), creamRingMat));

      // --- Knee / Tibia (Carpus + Propodus) Pivot sweeping outward & downward ---
      const midPivot = new THREE.Group();
      midPivot.position.copy(fEnd);
      upperPivot.add(midPivot);

      const tMid = new THREE.Vector3(0, -cfg.tibiaLen * 0.34, sideSign * cfg.tibiaLen * 0.56);
      const tEnd = new THREE.Vector3(0, -cfg.tibiaLen * 0.86, sideSign * cfg.tibiaLen * 0.74);
      const tibiaGeo = createTaperedTubeGeometry(
        [new THREE.Vector3(0, 0, 0), tMid, tEnd],
        (t) => lerp(0.021, 0.014, t),
        10,
        8,
        true,
      );
      midPivot.add(new THREE.Mesh(tibiaGeo, legShellMat));

      // Cream-white bands on tibia (carpus knee band, mid-tibia band, ankle joint ring!)
      const tibiaRingParts: THREE.BufferGeometry[] = [];
      const tDirMid = tEnd.clone().sub(tMid).normalize();
      tibiaRingParts.push(createJointCollarGeometry(tMid.clone().multiplyScalar(0.32), tMid.clone().normalize(), 0.0205, 0.0075));
      tibiaRingParts.push(createJointCollarGeometry(tMid.clone().lerp(tEnd, 0.35), tDirMid, 0.0175, 0.0068));
      tibiaRingParts.push(createJointCollarGeometry(tEnd, tDirMid, 0.0155, 0.0072));
      midPivot.add(new THREE.Mesh(mergeBufferGeometries(tibiaRingParts, true), creamRingMat));

      // --- Ankle / Pointed Dactylus Pivot curving cleanly downward & slightly inward ---
      const tipPivot = new THREE.Group();
      tipPivot.position.copy(tEnd);
      midPivot.add(tipPivot);

      const dMid = new THREE.Vector3(0, -cfg.dactylLen * 0.52, sideSign * cfg.dactylLen * 0.24);
      const dTip = new THREE.Vector3(0, -cfg.dactylLen * 0.98, sideSign * cfg.dactylLen * 0.14);
      const dactylGeo = createTaperedTubeGeometry(
        [new THREE.Vector3(0, 0, 0), dMid, dTip],
        (t) => lerp(0.0135, 0.0028, Math.pow(t, 0.78)),
        8,
        7,
        true,
      );
      tipPivot.add(new THREE.Mesh(dactylGeo, darkTipMat));

      // Crisp cream tip collar near dactyl base
      const dRing = createJointCollarGeometry(
        dMid.clone().multiplyScalar(0.35),
        dMid.clone().normalize(),
        0.012,
        0.0045,
      );
      tipPivot.add(new THREE.Mesh(dRing, creamRingMat));

      legRigs.push({
        sideSign,
        pairIndex: pairIdx,
        baseYaw: yaw,
        baseLiftZ: 0,
        upperPivot,
        midPivot,
        tipPivot,
        baseMidBend: 0,
        baseTipBend: 0,
      });
    }
  }

  // 5. 2 Long Front Articulated Cheliped Pincer Claws (Moveable Dactyl + Fixed Pollex!)
  const clawRigs: SpiderCrabClawRig[] = [];

  for (const sideSign of [1, -1] as const) {
    const armPivot = new THREE.Group();
    armPivot.name = `crab-cheliped-${sideSign > 0 ? 'left' : 'right'}`;
    armPivot.position.set(0.18, 0.015, sideSign * 0.148);
    const baseArmYaw = sideSign * -0.18;
    armPivot.rotation.y = baseArmYaw;
    bodyRig.add(armPivot);

    // Upper Cheliped Arm (Merus) sweeping boldly forward & outward
    const armMid = new THREE.Vector3(0.24, 0.045, sideSign * 0.17);
    const armEnd = new THREE.Vector3(0.46, 0.025, sideSign * 0.25);
    const armGeo = createTaperedTubeGeometry(
      [new THREE.Vector3(0, 0, 0), armMid, armEnd],
      (t) => lerp(0.032, 0.025, t) * (1 + 0.08 * Math.sin(t * Math.PI)),
      14,
      10,
      true,
    );
    armPivot.add(new THREE.Mesh(armGeo, legShellMat));

    const armRings: THREE.BufferGeometry[] = [
      createJointCollarGeometry(new THREE.Vector3(0.03, 0.005, sideSign * 0.02), armMid.clone().normalize(), 0.033, 0.009),
      createJointCollarGeometry(armMid, armEnd.clone().normalize(), 0.028, 0.0075),
      createJointCollarGeometry(armEnd, armEnd.clone().sub(armMid).normalize(), 0.027, 0.0095),
    ];
    armPivot.add(new THREE.Mesh(mergeBufferGeometries(armRings, true), creamRingMat));

    // Forearm (Carpus + Swollen Palm Manus + Fixed Lower Pollex Finger) curving inward toward +X
    const forearmPivot = new THREE.Group();
    forearmPivot.position.copy(armEnd);
    const baseForearmYaw = sideSign * 0.36;
    forearmPivot.rotation.y = baseForearmYaw;
    armPivot.add(forearmPivot);

    // Carpus wrist + swollen oval chela palm
    const palmCurve = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.14, -0.018, -sideSign * 0.03),
      new THREE.Vector3(0.29, -0.032, -sideSign * 0.065),
    ];
    const palmGeo = createTaperedTubeGeometry(
      palmCurve,
      (t) => {
        if (t < 0.38) return lerp(0.025, 0.032, t / 0.38);
        return lerp(0.032, 0.044, Math.sin(((t - 0.38) / 0.62) * Math.PI * 0.72));
      },
      14,
      12,
      true,
    );
    forearmPivot.add(new THREE.Mesh(palmGeo, legShellMat));

    // Cream wrist joint band
    const wristRing = createJointCollarGeometry(
      new THREE.Vector3(0.09, -0.012, -sideSign * 0.018),
      new THREE.Vector3(0.14, -0.018, -sideSign * 0.03).normalize(),
      0.029,
      0.008,
    );
    forearmPivot.add(new THREE.Mesh(wristRing, creamRingMat));

    // Fixed lower pincer finger (Pollex) extending forward-inward with cream tip & denticles
    const pollexStart = new THREE.Vector3(0.27, -0.046, -sideSign * 0.062);
    const pollexMid = new THREE.Vector3(0.41, -0.062, -sideSign * 0.092);
    const pollexTip = new THREE.Vector3(0.51, -0.036, -sideSign * 0.125);
    const pollexGeo = createTaperedTubeGeometry(
      [pollexStart, pollexMid, pollexTip],
      (t) => lerp(0.023, 0.0045, Math.pow(t, 0.76)),
      12,
      10,
      true,
    );
    forearmPivot.add(new THREE.Mesh(pollexGeo, creamRingMat));

    // Tiny gripping serration teeth on fixed pollex
    const denticleParts: THREE.BufferGeometry[] = [];
    for (let d = 0; d < 4; d++) {
      const dt = 0.25 + d * 0.18;
      const p = new THREE.Vector3().lerpVectors(pollexStart, pollexTip, dt);
      const tooth = new THREE.SphereGeometry(0.0068, 6, 6);
      tooth.translate(p.x, p.y + 0.014, p.z);
      denticleParts.push(ensureUnderwaterAttributes(tooth));
    }
    forearmPivot.add(new THREE.Mesh(mergeBufferGeometries(denticleParts, true), darkTipMat));

    // Moveable Upper Pincer Finger (Dactylus) — opens and snaps shut in update()!
    const dactylPivot = new THREE.Group();
    dactylPivot.name = `crab-claw-dactyl-${sideSign > 0 ? 'left' : 'right'}`;
    dactylPivot.position.set(0.27, -0.016, -sideSign * 0.064);
    forearmPivot.add(dactylPivot);

    const dactylGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.13, 0.016, -sideSign * 0.024),
        new THREE.Vector3(0.23, -0.016, -sideSign * 0.058),
      ],
      (t) => lerp(0.021, 0.0042, Math.pow(t, 0.78)),
      12,
      10,
      true,
    );
    dactylPivot.add(new THREE.Mesh(dactylGeo, creamRingMat));

    clawRigs.push({
      sideSign,
      armPivot,
      forearmPivot,
      dactylPivot,
      baseArmYaw,
      baseForearmYaw,
    });
  }

  // Center crab cleanly around (0, 0, 0) between outstretched pincers and rear legs
  bodyRig.position.set(-0.14, 0.10, 0);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.95 });
    }

    const walkPhase = params.phase * 1.15;
    const scare = clamp(params.scaredLevel, 0, 1);
    const turn = clamp(params.turnBend, -1, 1);
    const speedAmp = clamp(0.65 + params.speed * 0.42, 0.65, 1.55);

    // Subtle buoyant walking body bob, sway & defensive tilt when startled
    bodyRig.position.y = 0.10 + Math.sin(walkPhase * 2.0) * 0.022 + scare * 0.04;
    bodyRig.rotation.z = Math.sin(walkPhase) * 0.032 + scare * 0.12;
    bodyRig.rotation.x = Math.cos(walkPhase) * 0.028 - turn * 0.08;
    bodyRig.rotation.y = turn * 0.08;

    // Alternating metachronal spider-leg wave gait across all 8 articulated legs!
    for (const leg of legRigs) {
      const sideOffset = leg.sideSign > 0 ? 0 : Math.PI;
      const cycle = walkPhase - leg.pairIndex * 0.82 + sideOffset;
      const swing = Math.sin(cycle);
      const lift = Math.max(0, Math.cos(cycle));

      // Forward-backward sweep at hip + lift on recovery phase
      leg.upperPivot.rotation.y = leg.baseYaw + swing * 0.15 * speedAmp * leg.sideSign + turn * 0.06;
      leg.upperPivot.rotation.x = leg.sideSign * (-lift * 0.16 * speedAmp - scare * 0.05);

      // Knee & ankle flex smoothly to track underwater stepping arc
      leg.midPivot.rotation.x = leg.baseMidBend + leg.sideSign * (lift * 0.18 - swing * 0.06) * speedAmp;
      leg.tipPivot.rotation.x = leg.baseTipBend - leg.sideSign * lift * 0.14 * speedAmp;
    }

    // Articulated front cheliped pincer claws: probing while cruising, raising & snapping when startled!
    for (const claw of clawRigs) {
      const clawWave = Math.sin(params.timeSec * 1.45 + (claw.sideSign > 0 ? 0 : 1.7));
      const snapPulse = Math.pow(0.5 + 0.5 * Math.sin(params.timeSec * (2.2 + scare * 5.0) + claw.sideSign), 2.0);

      claw.armPivot.rotation.y = claw.baseArmYaw + claw.sideSign * (clawWave * 0.08 - scare * 0.14) + turn * 0.1;
      claw.armPivot.rotation.z = 0.04 + clawWave * 0.05 + scare * 0.24;
      claw.forearmPivot.rotation.y = claw.baseForearmYaw + claw.sideSign * (-clawWave * 0.07 + scare * 0.12);

      // Moveable dactyl opens & closes smoothly
      claw.dactylPivot.rotation.z = 0.06 + snapPulse * (0.18 + scare * 0.34);
    }

    // Subtle alert eyestalk & antennule twitching
    for (let i = 0; i < eyeStalks.length; i++) {
      const s = i === 0 ? -1 : 1;
      eyeStalks[i].rotation.y = Math.sin(params.timeSec * 1.7 + i * 2.1) * 0.1;
      eyeStalks[i].rotation.z = Math.cos(params.timeSec * 1.3 + i) * 0.06 * s;
    }
    for (let i = 0; i < crabAntennules.length; i++) {
      crabAntennules[i].rotation.z = Math.sin(params.timeSec * 4.2 + i * 1.5) * 0.14;
      crabAntennules[i].rotation.y = Math.cos(params.timeSec * 3.1 + i) * 0.1;
    }
  };

  return {
    group: root,
    species,
    hitRadiusScale: 1.18,
    update,
    dispose: () => disposeInstanceResources(root),
  };
}

// ============================================================================
// 2. PEACOCK MANTIS SHRIMP (`mantis-shrimp`, `headStyle: 'mantis'`)
// ============================================================================

function buildMantisShrimp3D(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const root = new THREE.Group();
  root.name = `crustacean-mantis-shrimp-${species.id}`;

  const bodyRig = new THREE.Group();
  bodyRig.name = 'mantis-shrimp-body-rig';
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // Iridescent clearcoat emerald-jade carapace & overlapping abdominal armor
  const armorMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: true,
    color: textures.albedoMap ? '#ffffff' : species.primaryColor,
    roughness: 0.18,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    iridescence: 0.78,
    iridescenceIOR: 1.46,
    bumpScale: 0.026,
    rimColor: '#38bdf8',
    rimStrength: 0.62,
    sssColor: '#34d399',
    sssStrength: 0.22,
    causticsIntensity: 0.48,
    bodyLength: 2.1,
  });

  // Crimson-orange smasher hammer-clubs & red leg chitin
  const crimsonArmorMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#ef4444',
    roughness: 0.18,
    metalness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    iridescence: 0.35,
    rimColor: '#fde047',
    rimStrength: 0.58,
    sssColor: '#fb7185',
    sssStrength: 0.32,
  });

  // Tangerine-orange smasher hammer heel / antennal scales
  const orangeGoldMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#f97316',
    roughness: 0.22,
    metalness: 0.16,
    clearcoat: 0.92,
    iridescence: 0.42,
    rimColor: '#fef08a',
    rimStrength: 0.56,
    sssColor: '#fb923c',
    sssStrength: 0.36,
  });

  // Electric cobalt-cyan uropods & iridescent plate edges
  const cobaltNeonMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#0284c7',
    roughness: 0.16,
    metalness: 0.28,
    clearcoat: 1.0,
    iridescence: 0.92,
    iridescenceIOR: 1.5,
    rimColor: '#67e8f9',
    rimStrength: 0.72,
    sssColor: '#38bdf8',
    sssStrength: 0.34,
  });

  // Translucent scalloped uropod fan blade material (uses bespoke mantisRainbow fin map when loaded!)
  const uropodBladeMat = createFlexAppendageMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: true,
    color: textures.finAlbedoMap ? '#ffffff' : '#0ea5e9',
    swimAmp: 0.032,
    roughness: 0.18,
    metalness: 0.24,
    clearcoat: 0.95,
    iridescence: 0.88,
    rimColor: '#f43f5e',
    rimStrength: 0.75,
    sssColor: '#38bdf8',
    sssStrength: 0.65,
    opacity: 0.94,
    emissive: '#0284c7',
    emissiveIntensity: 0.14,
  });

  // Feathered orange-gold antennal scales & rapid-rippling ventral pleopods
  const featherScaleMat = createFlexAppendageMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#fb923c',
    swimAmp: 0.042,
    roughness: 0.24,
    clearcoat: 0.75,
    iridescence: 0.48,
    rimColor: '#38bdf8',
    rimStrength: 0.65,
    sssColor: '#fde047',
    sssStrength: 0.72,
    opacity: 0.88,
  });

  const pleopodMat = createFlexAppendageMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#f43f5e',
    swimAmp: 0.045,
    roughness: 0.26,
    clearcoat: 0.68,
    rimColor: '#38bdf8',
    rimStrength: 0.58,
    sssColor: '#fb7185',
    sssStrength: 0.74,
    opacity: 0.82,
    transparent: true,
    depthWrite: false,
  });

  const antennaMat = createFlexAppendageMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#f43f5e',
    swimAmp: 0.068,
    swimFreq: 3.2,
    roughness: 0.22,
    clearcoat: 0.85,
    rimColor: '#fda4af',
    rimStrength: 0.62,
    sssColor: '#fb7185',
    sssStrength: 0.55,
    opacity: 0.96,
  });

  // Glowing iridescent compound trinocular eye material
  const mantisEyeShellMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#22d3ee'),
    emissive: new THREE.Color('#0ea5e9'),
    emissiveIntensity: 0.36,
    roughness: 0.06,
    metalness: 0.32,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 1.0,
    iridescenceIOR: 1.56,
  });

  const midbandMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#090d1a'),
    emissive: new THREE.Color('#ec4899'),
    emissiveIntensity: 0.28,
    roughness: 0.08,
    metalness: 0.4,
    clearcoat: 1.0,
  });
  const corneaMat = createGlassCorneaMaterial();

  // 1. Armored Cephalothorax (Head + Leopard-Spotted Carapace Shield, x ∈ [+0.14, +0.64])
  const cephGeo = createLoftedBodyGeometry({
    length: 0.54,
    segmentsLength: 28,
    segmentsRadial: 26,
    dorsalY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const arch = Math.pow(Math.sin(Math.pow(u, 0.74) * Math.PI), 0.65);
      return 0.128 * arch + 0.03 * u * (1 - u);
    },
    ventralY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      return 0.092 * Math.pow(Math.sin(Math.pow(u, 0.82) * Math.PI), 0.75);
    },
    halfWidthZ: (u) => {
      if (u <= 0 || u >= 1) return 0;
      // Narrower armored brow tapering gently out to broad muscular thoracic shield
      const w = lerp(0.085, 0.175, Math.pow(u, 0.68));
      return w * Math.pow(Math.sin(clamp(u, 0.01, 0.99) * Math.PI * 0.96), 0.36);
    },
    superPower: () => 2.55,
    spineCurveY: (u) => 0.025 + 0.02 * Math.sin(u * Math.PI) - 0.015 * (1 - u),
  });
  cephGeo.translate(0.39, 0.015, 0);
  // Align cephalothorax UVs to anterior leopard-spotted carapace zone u ∈ [0.02, 0.33]
  remapGeometryU(cephGeo, 0.02, 0.33);
  const cephMesh = new THREE.Mesh(cephGeo, armorMat);
  cephMesh.name = 'mantis-cephalothorax';
  bodyRig.add(cephMesh);

  // Subtle dorsal rostral shield plate overhanging eyes at +X + leopard carapace shoulder accents
  const rostralPlateGeo = createLoftedBodyGeometry({
    length: 0.16,
    segmentsLength: 10,
    segmentsRadial: 12,
    dorsalY: (u) => 0.022 * Math.sin(u * Math.PI),
    ventralY: (u) => 0.01 * Math.sin(u * Math.PI),
    halfWidthZ: (u) => 0.062 * Math.pow(Math.sin(u * Math.PI), 0.55),
    superPower: () => 2.8,
  });
  rostralPlateGeo.translate(0.65, 0.072, 0);
  bodyRig.add(new THREE.Mesh(rostralPlateGeo, cobaltNeonMat));

  // 2. 6 Articulated Overlapping Curved Abdominal Armor Plates (Chained for Fluid Undulation!)
  const segmentPivots: THREE.Group[] = [];
  const pleopodPivots: Array<{ left: THREE.Group; right: THREE.Group; index: number }> = [];

  let parentSegNode: THREE.Object3D = bodyRig;
  const segCount = 6;
  const segStepX = 0.145;

  for (let i = 0; i < segCount; i++) {
    const t = i / (segCount - 1);
    const segPivot = new THREE.Group();
    segPivot.name = `mantis-abdomen-seg-${i + 1}`;
    if (i === 0) {
      segPivot.position.set(0.20, 0.025, 0);
    } else {
      segPivot.position.set(-segStepX, -0.004, 0);
    }
    // Slight natural downward arch (+rotation.z curves -X segments gently downward!)
    segPivot.rotation.z = 0.032;
    parentSegNode.add(segPivot);
    segmentPivots.push(segPivot);

    // Broad muscular mantis shrimp midsection flaring gently then tapering to segment 6
    const widthProfile = 1 + 0.16 * Math.sin(t * Math.PI) - 0.18 * Math.pow(t, 2.0);
    const heightProfile = 1 + 0.08 * Math.sin(t * Math.PI) - 0.22 * Math.pow(t, 1.8);

    const plateGeo = createArthropodTergiteGeometry({
      length: segStepX * 1.26,
      radiusYFront: 0.132 * heightProfile,
      radiusYRear: 0.136 * heightProfile,
      radiusZFront: 0.172 * widthProfile,
      radiusZRear: 0.182 * widthProfile,
      halfArcRad: Math.PI * 0.66,
      shellThickness: 0.018,
      dorsalRidgeHeight: 0.014,
      pleuraPointExtend: 0.024,
      rearFlare: 0.013,
      uStart: 0.33 + t * 0.50,
      uEnd: 0.33 + (t + 0.16) * 0.50,
      segmentsLength: 6,
      segmentsArc: 16,
    });
    // Articulated ventral/inner muscular core per segment so sharp turns never poke through!
    const segCoreGeo = new THREE.SphereGeometry(0.118 * widthProfile, 10, 8);
    segCoreGeo.scale(0.86, 0.72 * (heightProfile / widthProfile), 0.9);
    segCoreGeo.translate(-segStepX * 0.46, -0.008, 0);
    segPivot.add(new THREE.Mesh(mergeBufferGeometries([plateGeo, ensureUnderwaterAttributes(segCoreGeo)], true), armorMat));

    // Iconic crimson-coral posterior rim accent band + cyan lateral pleura beading on each plate
    const rimArcPts: THREE.Vector3[] = [];
    const halfArc = Math.PI * 0.65;
    for (let k = 0; k <= 12; k++) {
      const phi = ((k / 12) * 2 - 1) * halfArc;
      const rx = 0.188 * widthProfile;
      const ry = 0.144 * heightProfile;
      rimArcPts.push(
        new THREE.Vector3(
          -segStepX * 1.02 - 0.016 * Math.pow(Math.abs(phi) / halfArc, 2),
          ry * Math.cos(phi),
          rx * Math.sin(phi),
        ),
      );
    }
    const rimGeo = createTaperedTubeGeometry(rimArcPts, () => 0.0085, 14, 6, true);
    segPivot.add(new THREE.Mesh(rimGeo, i % 2 === 0 ? crimsonArmorMat : cobaltNeonMat));

    // 5 pairs of rapid-rippling ventral pleopod swimmerets under segments 1–5!
    if (i < 5) {
      const makePleopod = (sideSign: 1 | -1): THREE.Group => {
        const pPivot = new THREE.Group();
        pPivot.position.set(-segStepX * 0.42, -0.072 * heightProfile, sideSign * 0.088 * widthProfile);
        const pGeo = createCurvedFinGeometry({
          rootCurve: [
            [0.028, 0.0, 0],
            [0.0, 0.0, sideSign * 0.01],
            [-0.028, 0.0, 0],
          ],
          outerCurve: [
            [0.01, -0.14, sideSign * 0.045],
            [-0.032, -0.165, sideSign * 0.055],
            [-0.068, -0.125, sideSign * 0.038],
          ],
          subdivisionsU: 6,
          subdivisionsV: 8,
          baseThickness: 0.008,
          tipThickness: 0.002,
          flexWeight: 1.0,
          sideSign,
        });
        pPivot.add(new THREE.Mesh(pGeo, pleopodMat));
        segPivot.add(pPivot);
        return pPivot;
      };
      pleopodPivots.push({
        left: makePleopod(1),
        right: makePleopod(-1),
        index: i,
      });
    }

    parentSegNode = segPivot;
  }

  // 3. Broad Vibrant 5-Blade Scalloped Tail Fan (Telson + 4 Electric-Blue & Crimson Uropods!)
  const tailFan = createFiveBladeTailFan({
    length: 0.36,
    spreadZ: 0.36,
    telsonMat: armorMat,
    innerUropodMat: uropodBladeMat,
    outerUropodMat: uropodBladeMat,
    rimAccentMat: crimsonArmorMat,
    dropY: -0.05,
  });
  tailFan.group.position.set(-segStepX * 0.92, -0.01, 0);
  parentSegNode.add(tailFan.group);

  // 4. Iconic Folded Crimson-Orange Smasher Hammer-Clubs (Raptorial Appendages!)
  const smasherPivots: Array<{ sideSign: 1 | -1; pivot: THREE.Group; clubPivot: THREE.Group }> = [];
  for (const sideSign of [1, -1] as const) {
    const smPivot = new THREE.Group();
    smPivot.name = `mantis-smasher-${sideSign > 0 ? 'left' : 'right'}`;
    smPivot.position.set(0.46, -0.045, sideSign * 0.118);
    bodyRig.add(smPivot);

    // Muscular merus saddle angled forward & slightly down
    const merusGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.09, -0.055, sideSign * 0.032),
        new THREE.Vector3(0.18, -0.105, sideSign * 0.028),
      ],
      (t) => lerp(0.032, 0.044, Math.sin(t * Math.PI * 0.85)),
      12,
      10,
      true,
    );
    smPivot.add(new THREE.Mesh(merusGeo, crimsonArmorMat));

    // Glowing electric-cyan meral "warning spot" on the lateral shoulder of the smasher!
    const spotGeo = new THREE.SphereGeometry(0.019, 10, 8);
    spotGeo.scale(1.2, 0.9, 0.55);
    spotGeo.translate(0.11, -0.062, sideSign * 0.065);
    smPivot.add(new THREE.Mesh(ensureUnderwaterAttributes(spotGeo), cobaltNeonMat));

    // Jackknifed Forearm (Propodus) + Bulbous Calcified Dactyl Hammer-Club tucked underneath!
    const clubPivot = new THREE.Group();
    clubPivot.position.set(0.18, -0.105, sideSign * 0.028);
    smPivot.add(clubPivot);

    // Propodus folding sharply back-and-down
    const propGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-0.075, -0.078, -sideSign * 0.012),
        new THREE.Vector3(-0.145, -0.102, -sideSign * 0.022),
      ],
      (t) => lerp(0.034, 0.048, t),
      10,
      10,
      true,
    );
    clubPivot.add(new THREE.Mesh(propGeo, orangeGoldMat));

    // Iconic bulbous heavily-armored hammer-club heel (dactylus smasher!) curving forward-under
    const hammerGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(-0.145, -0.102, -sideSign * 0.022),
        new THREE.Vector3(-0.045, -0.155, -sideSign * 0.014),
        new THREE.Vector3(0.085, -0.132, -sideSign * 0.008),
      ],
      (t) => {
        // Thick bulbous smashing heel at t ≈ 0.35 tapering to curved spine tip at t = 1
        const heel = 0.056 * Math.exp(-Math.pow((t - 0.32) / 0.34, 2));
        return Math.max(0.012, lerp(0.038, 0.011, t) + heel * 0.55);
      },
      12,
      12,
      true,
    );
    clubPivot.add(new THREE.Mesh(hammerGeo, crimsonArmorMat));

    smasherPivots.push({ sideSign, pivot: smPivot, clubPivot });
  }

  // 5. Twin Independently Tilted Compound Trinocular Stalked Eyes!
  const mantisEyes: Array<{ sideSign: 1 | -1; pivot: THREE.Group }> = [];
  for (const sideSign of [1, -1] as const) {
    const eyePivot = new THREE.Group();
    eyePivot.name = `mantis-trinocular-eye-${sideSign > 0 ? 'left' : 'right'}`;
    eyePivot.position.set(0.65, 0.088, sideSign * 0.052);
    bodyRig.add(eyePivot);

    // Muscular emerald-orange articulated eyestalk
    const stalkGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.055, 0.048, sideSign * 0.032),
        new THREE.Vector3(0.105, 0.088, sideSign * 0.062),
      ],
      (t) => lerp(0.022, 0.028, t),
      8,
      10,
      true,
    );
    eyePivot.add(new THREE.Mesh(stalkGeo, orangeGoldMat));

    // Iconic bilobed cylindrical compound trinocular eye globe
    const eyeHead = new THREE.Group();
    eyeHead.position.set(0.118, 0.098, sideSign * 0.068);
    eyeHead.rotation.z = -0.35;
    eyeHead.rotation.y = sideSign * 0.25;
    eyePivot.add(eyeHead);

    const globeGeo = new THREE.SphereGeometry(0.052, 18, 14);
    globeGeo.scale(1.18, 0.86, 0.94);
    eyeHead.add(new THREE.Mesh(globeGeo, mantisEyeShellMat));

    // Signature dark trinocular midband + 3 pseudo-pupil beads wrapped around the eye equator!
    const bandGeo = new THREE.TorusGeometry(0.048, 0.011, 10, 22);
    bandGeo.scale(1.18, 0.92, 0.98);
    bandGeo.rotateX(Math.PI * 0.5);
    eyeHead.add(new THREE.Mesh(bandGeo, midbandMat));

    const corneaGeo = new THREE.SphereGeometry(0.056, 16, 12);
    corneaGeo.scale(1.18, 0.86, 0.94);
    eyeHead.add(new THREE.Mesh(corneaGeo, corneaMat));

    mantisEyes.push({ sideSign, pivot: eyePivot });
  }

  // 6. Fluttering Feathered Antennal Scales & Sweeping Crimson Antennae
  const antennalScales: Array<{ sideSign: 1 | -1; pivot: THREE.Group }> = [];
  const mantisAntennae: Array<{ sideSign: 1 | -1; pivot: THREE.Group }> = [];

  for (const sideSign of [1, -1] as const) {
    // Broad vibrant orange-gold feathered antennal scale flanking the head
    const scalePivot = new THREE.Group();
    scalePivot.position.set(0.60, 0.032, sideSign * 0.088);
    bodyRig.add(scalePivot);

    const scaleGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.0, 0.015, 0],
        [-0.01, 0.0, 0],
        [0.0, -0.015, 0],
      ],
      outerCurve: [
        [0.19, 0.075, sideSign * 0.14],
        [0.24, 0.035, sideSign * 0.19],
        [0.16, -0.025, sideSign * 0.15],
      ],
      subdivisionsU: 8,
      subdivisionsV: 10,
      baseThickness: 0.01,
      tipThickness: 0.002,
      flexWeight: 1.0,
      sideSign,
    });
    scalePivot.add(new THREE.Mesh(scaleGeo, featherScaleMat));
    antennalScales.push({ sideSign, pivot: scalePivot });

    // Sweeping twin crimson sensory antennae curving gracefully forward-outward
    const antPivot = new THREE.Group();
    antPivot.position.set(0.64, 0.048, sideSign * 0.062);
    bodyRig.add(antPivot);

    const antGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.16, 0.065, sideSign * 0.12),
        new THREE.Vector3(0.32, 0.045, sideSign * 0.25),
        new THREE.Vector3(0.42, -0.025, sideSign * 0.34),
      ],
      (t) => lerp(0.012, 0.0022, Math.pow(t, 0.72)),
      18,
      7,
      true,
    );
    antPivot.add(new THREE.Mesh(antGeo, antennaMat));

    // Shorter inner forked antennule filament
    const innerAntGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.01, 0.01, -sideSign * 0.018),
        new THREE.Vector3(0.14, 0.09, sideSign * 0.035),
        new THREE.Vector3(0.25, 0.12, sideSign * 0.075),
      ],
      (t) => lerp(0.0075, 0.0018, t),
      12,
      6,
      true,
    );
    antPivot.add(new THREE.Mesh(innerAntGeo, orangeGoldMat));
    mantisAntennae.push({ sideSign, pivot: antPivot });
  }

  // 7. 3 Pairs of Slender Crimson Thoracic Walking Legs Tucked Below Carapace
  const walkLegs: Array<{ sideSign: 1 | -1; idx: number; pivot: THREE.Group }> = [];
  for (const sideSign of [1, -1] as const) {
    for (let k = 0; k < 3; k++) {
      const lPivot = new THREE.Group();
      lPivot.position.set(0.34 - k * 0.085, -0.068, sideSign * (0.115 + k * 0.012));
      bodyRig.add(lPivot);

      const legGeo = createTaperedTubeGeometry(
        [
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(-0.02, -0.095, sideSign * 0.09),
          new THREE.Vector3(-0.07, -0.19, sideSign * 0.075),
        ],
        (t) => lerp(0.016, 0.005, t),
        10,
        7,
        true,
      );
      lPivot.add(new THREE.Mesh(legGeo, crimsonArmorMat));
      walkLegs.push({ sideSign, idx: k, pivot: lPivot });
    }
  }

  // Center the complete mantis shrimp cleanly near (0, 0, 0)
  bodyRig.position.set(0.02, 0.02, 0);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 1.0 });
    }

    const scare = clamp(params.scaredLevel, 0, 1);
    const turn = clamp(params.turnBend, -1, 1);
    const swimP = params.phase * 1.05;

    // Alert predatory cruiser hover & slight banking into turns
    bodyRig.position.y = 0.02 + Math.sin(swimP * 0.9) * 0.028;
    bodyRig.rotation.z = Math.sin(swimP * 0.85) * 0.045;
    bodyRig.rotation.x = -turn * 0.14;

    // Articulated overlapping abdominal armor segments ripple smoothly & curve into turns!
    // (+rotation.z arches -X segments gently downward; +rotation.y bends -X tail toward +Z)
    for (let i = 0; i < segmentPivots.length; i++) {
      const seg = segmentPivots[i];
      const wave = Math.sin(swimP - i * 0.55);
      seg.rotation.z = 0.032 + wave * (0.042 + scare * 0.045);
      seg.rotation.y = turn * (0.095 + i * 0.012) + Math.sin(swimP * 0.7 - i * 0.45) * 0.025;
    }

    // Fan the vibrant 5-blade tail wider during thrust / startle
    const fanSpread = 0.08 * Math.sin(swimP - 2.4) + scare * 0.22;
    tailFan.outerUropods.left.rotation.y = 0.68 + fanSpread;
    tailFan.outerUropods.right.rotation.y = -0.68 - fanSpread;

    // Rapid-rippling ventral pleopod swimmeret propulsion wave!
    const pleoPhase = params.phase * 2.8 + params.timeSec * 4.5;
    for (const pair of pleopodPivots) {
      const stroke = Math.sin(pleoPhase - pair.index * 0.78);
      pair.left.rotation.z = -0.18 + stroke * (0.48 + scare * 0.25);
      pair.right.rotation.z = -0.18 + stroke * (0.48 + scare * 0.25);
      pair.left.rotation.x = Math.cos(pleoPhase - pair.index * 0.78) * 0.12;
      pair.right.rotation.x = -Math.cos(pleoPhase - pair.index * 0.78) * 0.12;
    }

    // Folded smasher hammer-clubs: tense predatory readiness + coiled punch strike when startled!
    for (const sm of smasherPivots) {
      const alertBreath = Math.sin(params.timeSec * 2.6 + sm.sideSign) * 0.05;
      const strikeBurst = scare > 0.15
        ? Math.pow(Math.max(0, Math.sin(params.timeSec * 9.5 + (sm.sideSign > 0 ? 0 : 1.1))), 4.0) * scare
        : 0;
      sm.pivot.rotation.z = alertBreath + scare * 0.18 + strikeBurst * 0.34;
      sm.clubPivot.rotation.z = -alertBreath * 0.7 + strikeBurst * 0.52;
    }

    // Iconic INDEPENDENT asymmetric tilting & scanning of the twin compound trinocular eyes!
    for (const eye of mantisEyes) {
      const isLeft = eye.sideSign > 0;
      const tScan = params.timeSec * (isLeft ? 1.85 : 2.38) + (isLeft ? 0.0 : 1.65);
      const tTilt = params.timeSec * (isLeft ? 1.32 : 1.74) + (isLeft ? 0.8 : 2.4);
      eye.pivot.rotation.y = Math.sin(tScan) * 0.26 + turn * 0.16;
      eye.pivot.rotation.z = Math.cos(tTilt) * 0.22;
      eye.pivot.rotation.x = Math.sin(tScan * 0.75 + 0.5) * 0.24 * eye.sideSign;
    }

    // Fluttering feathered antennal scales & inquisitive sensory antennae
    for (const sc of antennalScales) {
      const flutter = Math.sin(params.timeSec * 5.6 + sc.sideSign * 1.1);
      sc.pivot.rotation.z = flutter * 0.18;
      sc.pivot.rotation.y = sc.sideSign * (0.06 + Math.cos(params.timeSec * 3.8 + sc.sideSign) * 0.12);
    }
    for (const ant of mantisAntennae) {
      ant.pivot.rotation.z = Math.sin(params.timeSec * 3.4 + ant.sideSign * 0.9) * 0.12;
      ant.pivot.rotation.y = Math.cos(params.timeSec * 2.5 + ant.sideSign) * 0.14;
    }

    // Delicate trailing walking legs sway gently in the current
    for (const wl of walkLegs) {
      wl.pivot.rotation.z = -0.1 + Math.sin(swimP * 1.5 - wl.idx * 0.9 + wl.sideSign) * 0.22;
    }
  };

  return {
    group: root,
    species,
    hitRadiusScale: 1.08,
    update,
    dispose: () => disposeInstanceResources(root),
  };
}

// ============================================================================
// 3. ORNATE SPINY LOBSTER (`spiny-lobster`, `headStyle: 'lobster'`)
// ============================================================================

function buildSpinyLobster3D(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const root = new THREE.Group();
  root.name = `crustacean-spiny-lobster-${species.id}`;

  const bodyRig = new THREE.Group();
  bodyRig.name = 'spiny-lobster-body-rig';
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // Ornate turquoise-emerald-sapphire enameled carapace & abdominal armor
  const carapaceMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: true,
    color: textures.albedoMap ? '#ffffff' : species.primaryColor,
    roughness: 0.22,
    metalness: 0.18,
    clearcoat: 0.96,
    clearcoatRoughness: 0.1,
    iridescence: 0.44,
    iridescenceIOR: 1.42,
    bumpScale: 0.032,
    rimColor: '#5eead4',
    rimStrength: 0.58,
    sssColor: '#14b8a6',
    sssStrength: 0.18,
    causticsIntensity: 0.48,
    bodyLength: 2.1,
  });

  // Royal sapphire-indigo leg bands & armor trim
  const sapphireMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: species.secondaryColor || '#1e3a8a',
    roughness: 0.22,
    metalness: 0.22,
    clearcoat: 0.94,
    iridescence: 0.4,
    rimColor: '#93c5fd',
    rimStrength: 0.56,
  });

  // Fiery tangerine-orange horns, spines & uropod trim
  const orangeCoralMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: species.accentColor || '#f97316',
    roughness: 0.24,
    metalness: 0.14,
    clearcoat: 0.92,
    rimColor: '#fed7aa',
    rimStrength: 0.56,
    sssColor: '#fb923c',
    sssStrength: 0.28,
  });

  // Warm ivory-gold spots & crisp banded leg rings
  const ivoryBandMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#fef3c7',
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.88,
    rimColor: '#ffffff',
    rimStrength: 0.48,
    sssColor: '#fde68a',
    sssStrength: 0.24,
  });

  // Flexible sweeping ultra-long whip antennae material (amber-orange to coral-teal glow)
  const whipAntennaMat = createFlexAppendageMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#fb923c',
    swimAmp: 0.075,
    swimFreq: 2.6,
    roughness: 0.22,
    metalness: 0.12,
    clearcoat: 0.9,
    rimColor: '#fde68a',
    rimStrength: 0.65,
    sssColor: '#fb923c',
    sssStrength: 0.52,
    opacity: 0.98,
  });

  // Broad 5-blade uropod tail fan membranes (samples bespoke ornate spiny-lobster fin texture!)
  const uropodMat = createFlexAppendageMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: true,
    color: textures.finAlbedoMap ? '#ffffff' : '#0d9488',
    swimAmp: 0.03,
    roughness: 0.22,
    metalness: 0.16,
    clearcoat: 0.88,
    iridescence: 0.45,
    rimColor: '#fb923c',
    rimStrength: 0.62,
    sssColor: '#2dd4bf',
    sssStrength: 0.52,
    opacity: 0.95,
  });

  const eyeDomeMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#070b14'),
    roughness: 0.05,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });
  const corneaMat = createGlassCorneaMaterial();

  // 1. Sculpted Armored Spiny Cephalothorax Carapace (x ∈ [-0.04, +0.62])
  const cephGeo = createLoftedBodyGeometry({
    length: 0.66,
    segmentsLength: 28,
    segmentsRadial: 22,
    dorsalY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const arch = Math.pow(Math.sin(Math.pow(u, 0.72) * Math.PI), 0.66);
      // Subtle cervical groove dip at u ≈ 0.46
      const cervicalDip = -0.012 * Math.exp(-Math.pow((u - 0.46) / 0.06, 2));
      return 0.195 * arch + cervicalDip;
    },
    ventralY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      return 0.125 * Math.pow(Math.sin(Math.pow(u, 0.76) * Math.PI), 0.72);
    },
    halfWidthZ: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const barrel = lerp(0.115, 0.215, Math.pow(u, 0.55));
      return barrel * Math.pow(Math.sin(clamp(u, 0.01, 0.99) * Math.PI * 0.96), 0.38);
    },
    superPower: () => 2.45,
    spineCurveY: (u) => 0.025 + 0.022 * Math.sin(u * Math.PI),
  });
  cephGeo.translate(0.28, 0.02, 0);
  // Align cephalothorax UVs to anterior spiny carapace zone u ∈ [0.02, 0.35]
  remapGeometryU(cephGeo, 0.02, 0.35);
  const cephMesh = new THREE.Mesh(cephGeo, carapaceMat);
  cephMesh.name = 'lobster-carapace';
  bodyRig.add(cephMesh);

  // Twin Pointed Supraorbital Brow Horns + Symmetrical Armored Carapace Spines!
  const hornSpineParts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1] as const) {
    // Iconic twin curved supraorbital horns arching forward over the eyes
    hornSpineParts.push(
      createCurvedSpineGeometry(
        new THREE.Vector3(0.46, 0.145, s * 0.075),
        new THREE.Vector3(0.59, 0.228, s * 0.115),
        new THREE.Vector3(0.70, 0.215, s * 0.138),
        0.032,
        0.0055,
        12,
        10,
      ),
    );
    // Lateral anterior antennal spines flanking the mouth/peduncle base
    hornSpineParts.push(
      createCurvedSpineGeometry(
        new THREE.Vector3(0.50, 0.045, s * 0.135),
        new THREE.Vector3(0.58, 0.062, s * 0.165),
        new THREE.Vector3(0.64, 0.068, s * 0.175),
        0.02,
        0.004,
        8,
        8,
      ),
    );
    // Rows of glossy forward-tilted carapace spines
    const spineCoords: Array<[number, number, number, number]> = [
      [0.40, 0.178, 0.065, 0.042],
      [0.28, 0.198, 0.088, 0.044],
      [0.14, 0.195, 0.095, 0.038],
      [0.34, 0.125, 0.155, 0.038],
      [0.20, 0.128, 0.182, 0.04],
      [0.08, 0.122, 0.178, 0.035],
    ];
    for (const [sx, sy, sz, sh] of spineCoords) {
      hornSpineParts.push(
        createCurvedSpineGeometry(
          new THREE.Vector3(sx, sy, s * sz),
          new THREE.Vector3(sx + sh * 0.55, sy + sh * 0.6, s * (sz + sh * 0.25)),
          new THREE.Vector3(sx + sh * 1.05, sy + sh * 0.92, s * (sz + sh * 0.42)),
          0.015,
          0.003,
          6,
          6,
        ),
      );
    }
  }
  // Median dorsal spines
  for (const [mx, my] of [
    [0.44, 0.185],
    [0.32, 0.206],
    [0.18, 0.204],
  ]) {
    hornSpineParts.push(
      createCurvedSpineGeometry(
        new THREE.Vector3(mx, my, 0),
        new THREE.Vector3(mx + 0.024, my + 0.03, 0),
        new THREE.Vector3(mx + 0.048, my + 0.046, 0),
        0.015,
        0.003,
        6,
        6,
      ),
    );
  }
  const carapaceSpinesMesh = new THREE.Mesh(mergeBufferGeometries(hornSpineParts, true), orangeCoralMat);
  carapaceSpinesMesh.name = 'lobster-horns-and-spines';
  bodyRig.add(carapaceSpinesMesh);

  // Stalked Glossy Jet-Black Compound Eyes nestled cleanly beneath the twin supraorbital horns
  for (const s of [-1, 1] as const) {
    const eyeGrp = new THREE.Group();
    eyeGrp.position.set(0.51, 0.115, s * 0.105);

    const stalkGeo = createTaperedTubeGeometry(
      [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.036, 0.012, s * 0.034)],
      (t) => lerp(0.018, 0.022, t),
      6,
      8,
      true,
    );
    eyeGrp.add(new THREE.Mesh(stalkGeo, ivoryBandMat));

    const domeGeo = new THREE.SphereGeometry(0.032, 14, 12);
    const dome = new THREE.Mesh(domeGeo, eyeDomeMat);
    dome.position.set(0.042, 0.015, s * 0.042);
    eyeGrp.add(dome);

    const cMesh = new THREE.Mesh(new THREE.SphereGeometry(0.0345, 12, 10), corneaMat);
    cMesh.position.copy(dome.position);
    eyeGrp.add(cMesh);

    bodyRig.add(eyeGrp);
  }

  // 2. 6 Arched Overlapping Segmented Tail Armor Plates (Kinematic Chain tapering into Tail Fan!)
  const tailSegments: THREE.Group[] = [];
  let parentTailNode: THREE.Object3D = bodyRig;
  const segCount = 6;
  const baseSegStep = 0.135;

  for (let i = 0; i < segCount; i++) {
    const t = i / (segCount - 1);
    const segStep = baseSegStep * lerp(1.06, 0.86, t);
    const segPivot = new THREE.Group();
    segPivot.name = `lobster-tail-seg-${i + 1}`;

    if (i === 0) {
      segPivot.position.set(-0.02, 0.03, 0);
    } else {
      const prevStep = baseSegStep * lerp(1.06, 0.86, (i - 1) / (segCount - 1));
      segPivot.position.set(-prevStep * 0.94, 0, 0);
    }
    // Natural arched spiny-lobster tail curve (+rotation.z arches -X segments gracefully downward!)
    segPivot.rotation.z = 0.092;
    parentTailNode.add(segPivot);
    tailSegments.push(segPivot);

    // Clean tapering abdominal armor shell
    const taperW = lerp(1.0, 0.56, Math.pow(t, 1.15));
    const taperH = lerp(1.0, 0.52, Math.pow(t, 1.15));

    const plateGeo = createArthropodTergiteGeometry({
      length: segStep * 1.24,
      radiusYFront: 0.168 * taperH,
      radiusYRear: 0.158 * taperH,
      radiusZFront: 0.195 * taperW,
      radiusZRear: 0.184 * taperW,
      halfArcRad: Math.PI * 0.72,
      shellThickness: 0.019,
      dorsalRidgeHeight: 0.01,
      pleuraPointExtend: 0.034,
      rearFlare: 0.014,
      uStart: 0.36 + t * 0.48,
      uEnd: 0.36 + (t + 0.16) * 0.48,
      segmentsLength: 5,
      segmentsArc: 14,
    });
    segPivot.add(new THREE.Mesh(plateGeo, carapaceMat));

    // Inner ventral muscular tail core so overlapping segments stay completely watertight in 360° view
    const coreGeo = new THREE.SphereGeometry(0.135 * taperW, 10, 8);
    coreGeo.scale(0.85, 0.68 * (taperH / taperW), 0.86);
    coreGeo.translate(-segStep * 0.42, -0.015, 0);
    segPivot.add(new THREE.Mesh(ensureUnderwaterAttributes(coreGeo), sapphireMat));

    // Ornate ivory-cream lateral eye-spots & pointed orange pleura spines on each tail plate!
    const spotParts: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1] as const) {
      const sp = new THREE.SphereGeometry(0.021 * taperW, 8, 8);
      sp.scale(1.25, 0.9, 0.5);
      sp.translate(-segStep * 0.52, -0.022 * taperH, s * 0.192 * taperW);
      spotParts.push(ensureUnderwaterAttributes(sp));
    }
    segPivot.add(new THREE.Mesh(mergeBufferGeometries(spotParts, true), ivoryBandMat));

    parentTailNode = segPivot;
  }

  // 3. Broad Fanned 5-Blade Uropod & Telson Tail Fan at end of Segment 6
  const tailFan = createFiveBladeTailFan({
    length: 0.34,
    spreadZ: 0.34,
    telsonMat: carapaceMat,
    innerUropodMat: uropodMat,
    outerUropodMat: uropodMat,
    rimAccentMat: orangeCoralMat,
    dropY: -0.045,
  });
  tailFan.group.position.set(-0.105, -0.015, 0);
  parentTailNode.add(tailFan.group);

  // 4. Twin Sweeping Ultra-Long Arched Whip Antennae + Twin Bifid Inner Antennules!
  const whipPivots: Array<{ sideSign: 1 | -1; pivot: THREE.Group }> = [];
  const innerFeelers: Array<{ sideSign: 1 | -1; pivot: THREE.Group }> = [];

  for (const sideSign of [1, -1] as const) {
    const whipPivot = new THREE.Group();
    whipPivot.name = `lobster-whip-antenna-${sideSign > 0 ? 'left' : 'right'}`;
    whipPivot.position.set(0.56, 0.068, sideSign * 0.088);
    bodyRig.add(whipPivot);

    // Armored spiny basal peduncle shaft (navy-blue + orange spine collars)
    const pedGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.10, 0.025, sideSign * 0.042),
        new THREE.Vector3(0.20, 0.065, sideSign * 0.085),
      ],
      (t) => lerp(0.036, 0.024, t),
      8,
      10,
      true,
    );
    whipPivot.add(new THREE.Mesh(pedGeo, sapphireMat));

    const pedCollar = createJointCollarGeometry(
      new THREE.Vector3(0.11, 0.03, sideSign * 0.046),
      new THREE.Vector3(0.1, 0.03, sideSign * 0.042).normalize(),
      0.032,
      0.0085,
    );
    whipPivot.add(new THREE.Mesh(pedCollar, orangeCoralMat));

    // Ultra-long graceful sweeping arched whip antenna (reaches forward, arches high & sweeps majestically back!)
    // Keeps canonical X span ≈ 2.25 while showcasing an iconic long curving lobster whip!
    const whipPts = [
      new THREE.Vector3(0.19, 0.062, sideSign * 0.082),
      new THREE.Vector3(0.46, 0.165, sideSign * 0.21),
      new THREE.Vector3(0.62, 0.305, sideSign * 0.34),
      new THREE.Vector3(0.50, 0.435, sideSign * 0.44),
      new THREE.Vector3(0.18, 0.495, sideSign * 0.47),
      new THREE.Vector3(-0.24, 0.475, sideSign * 0.42),
      new THREE.Vector3(-0.62, 0.405, sideSign * 0.34),
    ];
    const whipGeo = createTaperedTubeGeometry(
      whipPts,
      (t) => lerp(0.022, 0.0028, Math.pow(t, 0.68)),
      34,
      8,
      true,
    );
    // Explicitly ramp aFinFlex from 0 at peduncle root -> 1 at distant whip tip!
    ensureUnderwaterAttributes(whipGeo, undefined, (_x, _y, _z, u) => Math.pow(clamp(u, 0, 1), 1.45));
    whipPivot.add(new THREE.Mesh(whipGeo, whipAntennaMat));
    whipPivots.push({ sideSign, pivot: whipPivot });

    // Shorter inner double-branched antennules projecting directly forward
    const feelerPivot = new THREE.Group();
    feelerPivot.position.set(0.58, 0.042, sideSign * 0.032);
    bodyRig.add(feelerPivot);

    const feelerMain = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.15, 0.015, sideSign * 0.025),
        new THREE.Vector3(0.32, 0.055, sideSign * 0.06),
      ],
      (t) => lerp(0.011, 0.0024, t),
      12,
      6,
      true,
    );
    const feelerBranch = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.14, 0.014, sideSign * 0.024),
        new THREE.Vector3(0.24, -0.025, sideSign * 0.055),
        new THREE.Vector3(0.34, -0.042, sideSign * 0.085),
      ],
      (t) => lerp(0.0075, 0.002, t),
      10,
      6,
      true,
    );
    feelerPivot.add(new THREE.Mesh(mergeBufferGeometries([feelerMain, feelerBranch], true), orangeCoralMat));
    innerFeelers.push({ sideSign, pivot: feelerPivot });
  }

  // 5. 5 Pairs of Jointed Banded Walking Legs Underneath!
  const lobsterLegs: Array<{
    sideSign: 1 | -1;
    pairIdx: number;
    hipPivot: THREE.Group;
    kneePivot: THREE.Group;
    baseYaw: number;
  }> = [];

  const legSpecs = [
    { x: 0.45, z: 0.125, yaw: 0.52, upperLen: 0.24, lowerLen: 0.27, radius: 0.022 },
    { x: 0.35, z: 0.148, yaw: 0.24, upperLen: 0.27, lowerLen: 0.30, radius: 0.021 },
    { x: 0.24, z: 0.162, yaw: -0.04, upperLen: 0.27, lowerLen: 0.30, radius: 0.020 },
    { x: 0.13, z: 0.162, yaw: -0.30, upperLen: 0.25, lowerLen: 0.28, radius: 0.019 },
    { x: 0.03, z: 0.145, yaw: -0.56, upperLen: 0.22, lowerLen: 0.25, radius: 0.018 },
  ];

  for (const sideSign of [1, -1] as const) {
    for (let p = 0; p < legSpecs.length; p++) {
      const cfg = legSpecs[p];
      const hipPivot = new THREE.Group();
      hipPivot.name = `lobster-leg-${sideSign > 0 ? 'L' : 'R'}-${p + 1}`;
      hipPivot.position.set(cfg.x, -0.062, sideSign * cfg.z);
      const baseYaw = sideSign * cfg.yaw;
      hipPivot.rotation.y = baseYaw;
      bodyRig.add(hipPivot);

      // Upper walking leg segment (Merus — sapphire indigo with crisp ivory-cream bands!)
      const uMid = new THREE.Vector3(0.01, -0.035, sideSign * cfg.upperLen * 0.55);
      const uEnd = new THREE.Vector3(0.02, -0.105, sideSign * cfg.upperLen);
      const upperGeo = createTaperedTubeGeometry(
        [new THREE.Vector3(0, 0, 0), uMid, uEnd],
        (t) => lerp(cfg.radius, cfg.radius * 0.78, t),
        8,
        7,
        true,
      );
      hipPivot.add(new THREE.Mesh(upperGeo, sapphireMat));

      // Iconic Ornate Spiny Lobster ivory-cream bands on upper segment
      const uDir = uEnd.clone().sub(uMid).normalize();
      const upperBands = [
        createJointCollarGeometry(uMid.clone().multiplyScalar(0.5), uMid.clone().normalize(), cfg.radius * 0.96, cfg.radius * 0.34),
        createJointCollarGeometry(uMid.clone().lerp(uEnd, 0.52), uDir, cfg.radius * 0.86, cfg.radius * 0.32),
        createJointCollarGeometry(uEnd, uDir, cfg.radius * 0.84, cfg.radius * 0.35),
      ];
      hipPivot.add(new THREE.Mesh(mergeBufferGeometries(upperBands, true), ivoryBandMat));

      // Lower jointed leg (Carpus + Propodus + Curved Orange Dactyl Claw Tip)
      const kneePivot = new THREE.Group();
      kneePivot.position.copy(uEnd);
      hipPivot.add(kneePivot);

      const lMid = new THREE.Vector3(0.015, -cfg.lowerLen * 0.54, sideSign * cfg.lowerLen * 0.34);
      const lTip = new THREE.Vector3(0.04, -cfg.lowerLen * 0.98, sideSign * cfg.lowerLen * 0.22);
      const lowerGeo = createTaperedTubeGeometry(
        [new THREE.Vector3(0, 0, 0), lMid, lTip],
        (t) => lerp(cfg.radius * 0.76, 0.0042, Math.pow(t, 0.78)),
        8,
        7,
        true,
      );
      kneePivot.add(new THREE.Mesh(lowerGeo, sapphireMat));

      const lDir = lTip.clone().sub(lMid).normalize();
      const lowerBands = [
        createJointCollarGeometry(lMid.clone().multiplyScalar(0.45), lMid.clone().normalize(), cfg.radius * 0.68, cfg.radius * 0.28),
        createJointCollarGeometry(lMid.clone().lerp(lTip, 0.35), lDir, cfg.radius * 0.52, cfg.radius * 0.24),
      ];
      kneePivot.add(new THREE.Mesh(mergeBufferGeometries(lowerBands, true), ivoryBandMat));

      // Sharp tangerine-orange curved dactyl tip
      const tipGeo = createCurvedSpineGeometry(
        lMid.clone().lerp(lTip, 0.55),
        lTip.clone().lerp(lMid, 0.15),
        lTip.clone().add(new THREE.Vector3(0.012, -0.032, -sideSign * 0.015)),
        cfg.radius * 0.42,
        0.0028,
        5,
        6,
      );
      kneePivot.add(new THREE.Mesh(tipGeo, orangeCoralMat));

      lobsterLegs.push({ sideSign, pairIdx: p, hipPivot, kneePivot, baseYaw });
    }
  }

  // Center lobster cleanly around (0, 0, 0)
  bodyRig.position.set(-0.08, -0.02, 0);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.96 });
    }

    const scare = clamp(params.scaredLevel, 0, 1);
    const turn = clamp(params.turnBend, -1, 1);
    const stridePhase = params.phase * 1.1;

    // Gentle benthic patrol bob & turn roll
    bodyRig.position.y = -0.02 + Math.sin(stridePhase * 0.9) * 0.026;
    bodyRig.rotation.z = Math.sin(stridePhase * 0.85) * 0.038;
    bodyRig.rotation.x = -turn * 0.12;

    // 6 overlapping segmented tail plates arch gracefully downward & flex strongly if startled (caridoid escape!)
    const tailCurl = scare * 0.16 * (0.65 + 0.35 * Math.sin(params.timeSec * 8.0));
    for (let i = 0; i < tailSegments.length; i++) {
      const seg = tailSegments[i];
      const wave = Math.sin(stridePhase - i * 0.52);
      seg.rotation.z = 0.092 + tailCurl + wave * (0.038 + scare * 0.045);
      seg.rotation.y = turn * (0.09 + i * 0.012);
    }

    // Broad 5-blade tail fan flares gently with tail flex
    const uropodFlare = 0.06 * Math.sin(stridePhase - 2.2) + scare * 0.2;
    tailFan.outerUropods.left.rotation.y = 0.68 + uropodFlare;
    tailFan.outerUropods.right.rotation.y = -0.68 - uropodFlare;

    // Twin sweeping ultra-long whip antennae sway majestically in the current!
    for (const w of whipPivots) {
      const sway = Math.sin(params.timeSec * 1.35 + (w.sideSign > 0 ? 0 : 1.3));
      const sweep = Math.cos(params.timeSec * 0.95 + (w.sideSign > 0 ? 0.5 : 2.1));
      w.pivot.rotation.z = sway * 0.11 + scare * 0.16;
      w.pivot.rotation.y = w.sideSign * (sweep * 0.12 - scare * 0.12) + turn * 0.14;
    }
    for (const f of innerFeelers) {
      f.pivot.rotation.z = Math.sin(params.timeSec * 4.4 + f.sideSign * 1.4) * 0.14;
      f.pivot.rotation.y = Math.cos(params.timeSec * 3.1 + f.sideSign) * 0.12;
    }

    // 5 pairs of banded walking legs step in a smooth metachronal wave gait!
    for (const leg of lobsterLegs) {
      const sideOffset = leg.sideSign > 0 ? 0 : Math.PI;
      const cycle = stridePhase * 1.25 - leg.pairIdx * 0.72 + sideOffset;
      const swing = Math.sin(cycle);
      const lift = Math.max(0, Math.cos(cycle));
      leg.hipPivot.rotation.y = leg.baseYaw + leg.sideSign * swing * 0.18;
      leg.hipPivot.rotation.x = leg.sideSign * (-lift * 0.16);
      leg.kneePivot.rotation.x = leg.sideSign * (lift * 0.18 - swing * 0.06);
    }
  };

  return {
    group: root,
    species,
    hitRadiusScale: 1.12,
    update,
    dispose: () => disposeInstanceResources(root),
  };
}

// ============================================================================
// 4. WHITE-SOCK CLEANER SHRIMP (`cleaner-shrimp`, `headStyle: 'shrimp'`)
// ============================================================================

function buildCleanerShrimp3D(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const root = new THREE.Group();
  root.name = `crustacean-cleaner-shrimp-${species.id}`;

  const bodyRig = new THREE.Group();
  bodyRig.name = 'cleaner-shrimp-body-rig';
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // Glossy translucent-tinted scarlet-crimson cleaner shrimp exoskeleton
  const shrimpShellMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: true,
    color: textures.albedoMap ? '#ffffff' : species.primaryColor,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    iridescence: 0.25,
    bumpScale: 0.018,
    rimColor: '#fecdd3',
    rimStrength: 0.65,
    sssColor: '#fb7185',
    sssStrength: 0.56,
    causticsIntensity: 0.42,
    opacity: 0.94,
    transparent: true,
    depthWrite: true,
    bodyLength: 1.9,
  });

  // Vivid scarlet-crimson leg uppers & translucent crimson tail blades
  const scarletLegMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#ef4444',
    roughness: 0.16,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    rimColor: '#fda4af',
    rimStrength: 0.58,
    sssColor: '#f87171',
    sssStrength: 0.48,
  });

  // Crisp pure snow-white racing stripe, polka dots & iconic white "socks"!
  const pureWhiteMat = createChitinMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#ffffff',
    roughness: 0.14,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    rimColor: '#e0f2fe',
    rimStrength: 0.58,
    sssColor: '#ffffff',
    sssStrength: 0.42,
  });

  // Gossamer ultra-long pure-white sweeping sensory whiskers (luminous backlit reef clarity!)
  const gossamerWhiskerMat = createFlexAppendageMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#ffffff',
    swimAmp: 0.085,
    swimFreq: 3.1,
    roughness: 0.16,
    metalness: 0.04,
    clearcoat: 0.92,
    rimColor: '#e0f2fe',
    rimStrength: 0.82,
    sssColor: '#ffffff',
    sssStrength: 0.78,
    opacity: 0.96,
    emissive: '#f8fafc',
    emissiveIntensity: 0.26,
  });

  // Translucent delicate scarlet tail fan blades (uses bespoke gossamer cleaner-shrimp fin map!)
  const tailFanMat = createFlexAppendageMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: true,
    color: textures.finAlbedoMap ? '#ffffff' : '#ef4444',
    swimAmp: 0.036,
    roughness: 0.16,
    clearcoat: 0.92,
    rimColor: '#ffffff',
    rimStrength: 0.72,
    sssColor: '#fb7185',
    sssStrength: 0.75,
    opacity: 0.88,
    transparent: true,
    depthWrite: false,
  });

  const swimmeretMat = createFlexAppendageMaterial(species, textures, liveUniforms, {
    useSpeciesTexture: false,
    color: '#fca5a5',
    swimAmp: 0.04,
    roughness: 0.22,
    clearcoat: 0.7,
    rimColor: '#ffffff',
    rimStrength: 0.55,
    sssColor: '#fecdd3',
    sssStrength: 0.75,
    opacity: 0.72,
    transparent: true,
    depthWrite: false,
  });

  const eyeBeadMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#050811'),
    roughness: 0.04,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
  });
  const corneaMat = createGlassCorneaMaterial();

  // 1. Graceful Translucent-Glossy Shrimp Carapace (Cephalothorax, x ∈ [+0.02, +0.48])
  const cephGeo = createLoftedBodyGeometry({
    length: 0.48,
    segmentsLength: 30,
    segmentsRadial: 24,
    dorsalY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const arch = Math.pow(Math.sin(Math.pow(u, 0.76) * Math.PI), 0.65);
      return 0.125 * arch * (0.72 + 0.36 * u);
    },
    ventralY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      return 0.095 * Math.pow(Math.sin(Math.pow(u, 0.78) * Math.PI), 0.72);
    },
    halfWidthZ: (u) => {
      if (u <= 0 || u >= 1) return 0;
      return 0.105 * Math.pow(Math.sin(Math.pow(u, 0.72) * Math.PI), 0.62);
    },
    superPower: () => 2.1,
    spineCurveY: (u) => 0.032 * u + 0.018 * Math.sin(u * Math.PI),
  });
  cephGeo.translate(0.24, 0.02, 0);
  // Align cephalothorax UVs to anterior crimson/white-striped carapace zone u ∈ [0.02, 0.31]
  remapGeometryU(cephGeo, 0.02, 0.31);
  const cephMesh = new THREE.Mesh(cephGeo, shrimpShellMat);
  cephMesh.name = 'cleaner-shrimp-carapace';
  bodyRig.add(cephMesh);

  // Crisp pure-white dorsal stripe crest + pearl-white carapace polka dots (iconic Lysmata pattern!)
  const whiteAccentParts: THREE.BufferGeometry[] = [];
  const dorsalStripeGeo = createTaperedTubeGeometry(
    [
      new THREE.Vector3(0.42, 0.118, 0),
      new THREE.Vector3(0.26, 0.168, 0),
      new THREE.Vector3(0.06, 0.172, 0),
    ],
    (t) => lerp(0.011, 0.021, Math.sin(t * Math.PI * 0.75)),
    12,
    8,
    true,
  );
  whiteAccentParts.push(dorsalStripeGeo);

  // Flanking pearl-white dots on carapace flanks
  for (const s of [-1, 1] as const) {
    for (const [dx, dy, dz, dr] of [
      [0.32, 0.068, 0.088, 0.014],
      [0.21, 0.045, 0.102, 0.016],
      [0.12, 0.082, 0.098, 0.015],
      [0.06, 0.032, 0.096, 0.013],
    ]) {
      const dot = new THREE.SphereGeometry(dr, 8, 8);
      dot.scale(1.15, 1.0, 0.45);
      dot.translate(dx, dy, s * dz);
      whiteAccentParts.push(ensureUnderwaterAttributes(dot));
    }
  }
  bodyRig.add(new THREE.Mesh(mergeBufferGeometries(whiteAccentParts, true), pureWhiteMat));

  // 2. Sculpted Serrated Rostrum Crest projecting forward between the eyes (+X)
  const rostrumParts: THREE.BufferGeometry[] = [];
  rostrumParts.push(
    createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.42, 0.102, 0),
        new THREE.Vector3(0.56, 0.118, 0),
        new THREE.Vector3(0.71, 0.152, 0),
      ],
      (t) => lerp(0.022, 0.0032, Math.pow(t, 0.75)),
      12,
      8,
      true,
    ),
  );
  // 5 delicate dorsal serration teeth along the rostrum ridge
  for (let d = 0; d < 5; d++) {
    const dt = 0.15 + d * 0.15;
    const rx = lerp(0.43, 0.67, dt);
    const ry = lerp(0.11, 0.145, dt);
    rostrumParts.push(
      createCurvedSpineGeometry(
        new THREE.Vector3(rx, ry, 0),
        new THREE.Vector3(rx + 0.015, ry + 0.02, 0),
        new THREE.Vector3(rx + 0.028, ry + 0.028, 0),
        0.0065,
        0.0014,
        5,
        5,
      ),
    );
  }
  const rostrumMesh = new THREE.Mesh(mergeBufferGeometries(rostrumParts, true), scarletLegMat);
  rostrumMesh.name = 'cleaner-shrimp-serrated-rostrum';
  bodyRig.add(rostrumMesh);

  // Glossy Stalked Jet-Black Bead Eyes flanking the rostrum
  for (const s of [-1, 1] as const) {
    const eyeGrp = new THREE.Group();
    eyeGrp.position.set(0.44, 0.088, s * 0.056);

    const stalkGeo = createTaperedTubeGeometry(
      [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.042, 0.018, s * 0.036)],
      (t) => lerp(0.012, 0.015, t),
      6,
      8,
      true,
    );
    eyeGrp.add(new THREE.Mesh(stalkGeo, scarletLegMat));

    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.031, 14, 12), eyeBeadMat);
    bead.position.set(0.048, 0.022, s * 0.042);
    eyeGrp.add(bead);

    const cornea = new THREE.Mesh(new THREE.SphereGeometry(0.0335, 12, 10), corneaMat);
    cornea.position.copy(bead.position);
    eyeGrp.add(cornea);

    bodyRig.add(eyeGrp);
  }

  // 3. 6 Gracefully Arched Overlapping Translucent-Glossy Abdominal Segments!
  // Real cleaner shrimp has a delicate humped arch rising at segments 2–3 then sweeping smoothly downward!
  const abdomenPivots: THREE.Group[] = [];
  const swimmeretPivots: Array<{ left: THREE.Group; right: THREE.Group; idx: number }> = [];
  let parentAbdNode: THREE.Object3D = bodyRig;
  const abdCount = 6;

  // Natural rest pitch (radians) per segment creating the classic humped cleaner-shrimp arch:
  // negative rotation.z lifts -X segment up into the dorsal hump; positive curves gracefully down to tail!
  const restSegPitches = [-0.08, 0.02, 0.18, 0.20, 0.12, 0.04];
  const segLengths = [0.115, 0.125, 0.132, 0.12, 0.11, 0.125];

  for (let i = 0; i < abdCount; i++) {
    const t = i / (abdCount - 1);
    const segLen = segLengths[i];
    const segPivot = new THREE.Group();
    segPivot.name = `shrimp-abdomen-seg-${i + 1}`;

    if (i === 0) {
      segPivot.position.set(0.03, 0.052, 0);
    } else {
      segPivot.position.set(-segLengths[i - 1] * 0.94, 0, 0);
    }
    segPivot.rotation.z = restSegPitches[i];
    parentAbdNode.add(segPivot);
    abdomenPivots.push(segPivot);

    // Humped muscular fullness at segment 2–3 tapering gracefully to slender segment 6
    const hump = 1 + 0.14 * Math.sin(t * Math.PI * 0.85) - 0.56 * Math.pow(t, 1.35);
    const segWidth = lerp(0.104, 0.042, Math.pow(t, 1.2));

    const plateGeo = createArthropodTergiteGeometry({
      length: segLen * 1.24,
      radiusYFront: 0.118 * hump,
      radiusYRear: 0.112 * hump,
      radiusZFront: segWidth,
      radiusZRear: segWidth * 0.94,
      halfArcRad: Math.PI * 0.72,
      shellThickness: 0.012,
      dorsalRidgeHeight: 0.008,
      pleuraPointExtend: 0.018,
      rearFlare: 0.009,
      uStart: 0.32 + t * 0.50,
      uEnd: 0.32 + (t + 0.16) * 0.50,
      segmentsLength: 6,
      segmentsArc: 16,
    });
    segPivot.add(new THREE.Mesh(plateGeo, shrimpShellMat));

    // Inner translucent-scarlet muscular core
    const coreGeo = new THREE.SphereGeometry(segWidth * 0.82, 10, 8);
    coreGeo.scale(1.05, 0.95, 0.86);
    coreGeo.translate(-segLen * 0.44, -0.008, 0);
    segPivot.add(new THREE.Mesh(ensureUnderwaterAttributes(coreGeo), scarletLegMat));

    // Crisp pure-white dorsal racing stripe segment + white band accent along the arched back!
    const stripeGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0.01, 0.116 * hump, 0),
        new THREE.Vector3(-segLen * 0.52, 0.122 * hump, 0),
        new THREE.Vector3(-segLen * 1.02, 0.112 * hump, 0),
      ],
      () => lerp(0.017, 0.008, t),
      8,
      6,
      true,
    );
    segPivot.add(new THREE.Mesh(stripeGeo, pureWhiteMat));

    // Delicate ventral pleopod swimmerets under segments 1–5
    if (i < 5) {
      const makeSwimmeret = (sideSign: 1 | -1): THREE.Group => {
        const sPivot = new THREE.Group();
        sPivot.position.set(-segLen * 0.45, -0.058 * hump, sideSign * segWidth * 0.52);
        const sGeo = createCurvedFinGeometry({
          rootCurve: [
            [0.016, 0, 0],
            [0, 0, sideSign * 0.005],
            [-0.016, 0, 0],
          ],
          outerCurve: [
            [0.004, -0.115 * (1 - 0.32 * t), sideSign * 0.032],
            [-0.018, -0.135 * (1 - 0.32 * t), sideSign * 0.036],
            [-0.038, -0.105 * (1 - 0.32 * t), sideSign * 0.026],
          ],
          subdivisionsU: 5,
          subdivisionsV: 6,
          baseThickness: 0.005,
          tipThickness: 0.0014,
          flexWeight: 1.0,
          sideSign,
        });
        sPivot.add(new THREE.Mesh(sGeo, swimmeretMat));
        segPivot.add(sPivot);
        return sPivot;
      };
      swimmeretPivots.push({
        left: makeSwimmeret(1),
        right: makeSwimmeret(-1),
        idx: i,
      });
    }

    parentAbdNode = segPivot;
  }

  // 4. Delicate Fanned 5-Blade Crimson & Pure-White-Tipped Tail!
  const tailFan = createFiveBladeTailFan({
    length: 0.31,
    spreadZ: 0.25,
    telsonMat: scarletLegMat,
    innerUropodMat: tailFanMat,
    outerUropodMat: tailFanMat,
    rimAccentMat: pureWhiteMat,
    dropY: -0.025,
  });
  tailFan.group.position.set(-segLengths[abdCount - 1] * 0.92, 0, 0);
  parentAbdNode.add(tailFan.group);

  // 5. 4 Extra-Long Gossamer Pure-White Sweeping Sensory Whiskers / Antennae!
  const whiskerPivots: Array<{ sideSign: 1 | -1; kind: 'upper' | 'lower'; pivot: THREE.Group }> = [];

  for (const sideSign of [1, -1] as const) {
    // Pair A: Long upper-sweeping gossamer white antennular whips (arching high forward & back!)
    const upperPivot = new THREE.Group();
    upperPivot.name = `shrimp-whisker-upper-${sideSign > 0 ? 'left' : 'right'}`;
    upperPivot.position.set(0.47, 0.075, sideSign * 0.034);
    bodyRig.add(upperPivot);

    const upperPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.24, 0.14, sideSign * 0.08),
      new THREE.Vector3(0.44, 0.32, sideSign * 0.16),
      new THREE.Vector3(0.42, 0.48, sideSign * 0.24),
      new THREE.Vector3(0.18, 0.56, sideSign * 0.28),
      new THREE.Vector3(-0.16, 0.54, sideSign * 0.26),
    ];
    const upperGeo = createTaperedTubeGeometry(
      upperPts,
      (t) => lerp(0.0085, 0.0022, Math.pow(t, 0.68)),
      28,
      6,
      true,
    );
    ensureUnderwaterAttributes(upperGeo, undefined, (_x, _y, _z, u) => Math.pow(clamp(u, 0, 1), 1.35));
    upperPivot.add(new THREE.Mesh(upperGeo, gossamerWhiskerMat));
    whiskerPivots.push({ sideSign, kind: 'upper', pivot: upperPivot });

    // Pair B: Extra-long primary sweeping lateral-forward gossamer white sensory antennae!
    const lowerPivot = new THREE.Group();
    lowerPivot.name = `shrimp-whisker-lower-${sideSign > 0 ? 'left' : 'right'}`;
    lowerPivot.position.set(0.46, 0.038, sideSign * 0.058);
    bodyRig.add(lowerPivot);

    const lowerPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.28, 0.04, sideSign * 0.15),
      new THREE.Vector3(0.56, 0.10, sideSign * 0.30),
      new THREE.Vector3(0.68, 0.18, sideSign * 0.40),
      new THREE.Vector3(0.54, 0.29, sideSign * 0.46),
      new THREE.Vector3(0.20, 0.34, sideSign * 0.45),
    ];
    const lowerGeo = createTaperedTubeGeometry(
      lowerPts,
      (t) => lerp(0.0095, 0.0022, Math.pow(t, 0.68)),
      30,
      6,
      true,
    );
    ensureUnderwaterAttributes(lowerGeo, undefined, (_x, _y, _z, u) => Math.pow(clamp(u, 0, 1), 1.35));
    lowerPivot.add(new THREE.Mesh(lowerGeo, gossamerWhiskerMat));
    whiskerPivots.push({ sideSign, kind: 'lower', pivot: lowerPivot });

    // Translucent delicate white-edged antennal scale beneath each eye
    const scaleGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.44, 0.04, sideSign * 0.055],
        [0.44, 0.025, sideSign * 0.045],
      ],
      outerCurve: [
        [0.64, 0.055, sideSign * 0.095],
        [0.62, 0.02, sideSign * 0.082],
      ],
      subdivisionsU: 6,
      subdivisionsV: 6,
      baseThickness: 0.0045,
      tipThickness: 0.0012,
      flexWeight: 0.65,
      sideSign,
    });
    bodyRig.add(new THREE.Mesh(scaleGeo, swimmeretMat));
  }

  // 6. Delicate Scarlet-Red Jointed Legs Tipped with Crisp Pure-White "Socks"!
  const shrimpLegs: Array<{
    sideSign: 1 | -1;
    idx: number;
    pivot: THREE.Group;
    baseYaw: number;
  }> = [];

  const legConfigs = [
    // Pair 0: delicate forward-reaching grooming pincer legs with crisp white gloves/socks!
    { x: 0.41, z: 0.068, yaw: 0.55, upperEnd: [0.14, -0.14, 0.075] as const, sockTip: [0.27, -0.22, 0.045] as const, radius: 0.011 },
    // Pairs 1–4: slender scarlet walking legs with unmistakable pure-white socks!
    { x: 0.34, z: 0.082, yaw: 0.28, upperEnd: [0.06, -0.16, 0.135] as const, sockTip: [0.11, -0.34, 0.115] as const, radius: 0.0105 },
    { x: 0.25, z: 0.090, yaw: 0.04, upperEnd: [0.01, -0.17, 0.155] as const, sockTip: [0.02, -0.37, 0.132] as const, radius: 0.0105 },
    { x: 0.16, z: 0.090, yaw: -0.20, upperEnd: [-0.04, -0.16, 0.145] as const, sockTip: [-0.06, -0.35, 0.120] as const, radius: 0.010 },
    { x: 0.08, z: 0.082, yaw: -0.44, upperEnd: [-0.08, -0.14, 0.125] as const, sockTip: [-0.12, -0.31, 0.105] as const, radius: 0.0095 },
  ];

  for (const sideSign of [1, -1] as const) {
    for (let k = 0; k < legConfigs.length; k++) {
      const cfg = legConfigs[k];
      const legPivot = new THREE.Group();
      legPivot.name = `shrimp-white-sock-leg-${sideSign > 0 ? 'L' : 'R'}-${k + 1}`;
      legPivot.position.set(cfg.x, -0.042, sideSign * cfg.z);
      const baseYaw = sideSign * cfg.yaw;
      legPivot.rotation.y = baseYaw;
      bodyRig.add(legPivot);

      const jointPt = new THREE.Vector3(cfg.upperEnd[0], cfg.upperEnd[1], sideSign * cfg.upperEnd[2]);
      const midUpper = new THREE.Vector3(
        jointPt.x * 0.45,
        jointPt.y * 0.28 + 0.015,
        jointPt.z * 0.58,
      );

      // Upper femur/tibia in vivid scarlet-red
      const redLegGeo = createTaperedTubeGeometry(
        [new THREE.Vector3(0, 0, 0), midUpper, jointPt],
        (t) => lerp(cfg.radius, cfg.radius * 0.78, t),
        10,
        7,
        true,
      );
      legPivot.add(new THREE.Mesh(redLegGeo, scarletLegMat));

      // Lower distal segment ("White Sock"!) + cuff merged cleanly in crisp pure snow-white (#ffffff)
      const tipPt = new THREE.Vector3(cfg.sockTip[0], cfg.sockTip[1], sideSign * cfg.sockTip[2]);
      const midSock = jointPt.clone().lerp(tipPt, 0.52).add(new THREE.Vector3(0.012, -0.01, sideSign * 0.012));

      const whiteSockGeo = createTaperedTubeGeometry(
        [jointPt, midSock, tipPt],
        (t) => lerp(cfg.radius * 0.88, 0.0032, Math.pow(t, 0.72)),
        8,
        6,
        true,
      );
      const sockCuff = createJointCollarGeometry(
        jointPt,
        midSock.clone().sub(jointPt).normalize(),
        cfg.radius * 0.92,
        cfg.radius * 0.34,
      );
      legPivot.add(new THREE.Mesh(mergeBufferGeometries([whiteSockGeo, sockCuff], true), pureWhiteMat));

      shrimpLegs.push({ sideSign, idx: k, pivot: legPivot, baseYaw });
    }
  }

  // Center cleaner shrimp cleanly near (0, 0, 0)
  bodyRig.position.set(-0.14, -0.08, 0);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.9 });
    }

    const scare = clamp(params.scaredLevel, 0, 1);
    const turn = clamp(params.turnBend, -1, 1);
    const hoverP = params.phase * 1.1;

    // Signature buoyant "cleaning-station dance" bobbing & gentle swaying!
    bodyRig.position.y = -0.08 + Math.sin(hoverP * 1.15) * 0.04;
    bodyRig.rotation.z = 0.04 + Math.sin(hoverP * 1.15 - 0.5) * 0.065;
    bodyRig.rotation.x = Math.sin(params.timeSec * 1.6) * 0.055 - turn * 0.14;

    // 6 arched overlapping abdominal segments flex smoothly (+rotation.z curls tail downward on dart!)
    const dartCurl = scare * 0.14 * Math.sin(params.timeSec * 10.0);
    for (let i = 0; i < abdomenPivots.length; i++) {
      const seg = abdomenPivots[i];
      const wave = Math.sin(hoverP * 1.2 - i * 0.58);
      seg.rotation.z = restSegPitches[i] + wave * (0.045 + scare * 0.05) + dartCurl;
      seg.rotation.y = turn * (0.095 + i * 0.015);
    }

    // Delicate tail fan spreads gracefully outward
    const fan = 0.08 * Math.sin(hoverP - 2.0) + scare * 0.2;
    tailFan.outerUropods.left.rotation.y = 0.68 + fan;
    tailFan.outerUropods.right.rotation.y = -0.68 - fan;

    // 4 extra-long gossamer white sensory whiskers sway rhythmically to attract fish!
    for (const w of whiskerPivots) {
      const freq = w.kind === 'upper' ? 2.1 : 1.55;
      const offset = (w.sideSign > 0 ? 0 : 1.4) + (w.kind === 'upper' ? 0.8 : 0);
      const swayZ = Math.sin(params.timeSec * freq + offset);
      const swayY = Math.cos(params.timeSec * (freq * 0.78) + offset);
      w.pivot.rotation.z = swayZ * (0.14 + scare * 0.12);
      w.pivot.rotation.y = w.sideSign * (swayY * 0.14) + turn * 0.16;
    }

    // Rapid fluttering translucent abdominal swimmerets
    const swimRate = params.phase * 3.0 + params.timeSec * 5.2;
    for (const sw of swimmeretPivots) {
      const beat = Math.sin(swimRate - sw.idx * 0.85);
      sw.left.rotation.z = -0.12 + beat * 0.44;
      sw.right.rotation.z = -0.12 + beat * 0.44;
    }

    // Delicate white-socked red legs dance & wave lightly beneath the shrimp!
    for (const leg of shrimpLegs) {
      const sideOff = leg.sideSign > 0 ? 0 : Math.PI;
      const dance = Math.sin(hoverP * 1.6 - leg.idx * 0.68 + sideOff);
      leg.pivot.rotation.z = dance * 0.18 + (leg.idx === 0 ? 0.12 * Math.sin(params.timeSec * 3.8 + leg.sideSign) : 0);
      leg.pivot.rotation.y = leg.baseYaw + leg.sideSign * Math.cos(hoverP * 1.4 - leg.idx * 0.6) * 0.1;
    }
  };

  return {
    group: root,
    species,
    hitRadiusScale: 1.06,
    update,
    dispose: () => disposeInstanceResources(root),
  };
}

// ============================================================================
// Public Exported Crustacean Dispatcher (`Fish3DBuilderFn`)
// ============================================================================

/**
 * Builds a sculpted, articulated 3D armored crustacean instance dispatched by
 * `species.id` / `species.traits?.headStyle`:
 * - `'spider-crab'` / `'crab'` -> Japanese Giant Spider Crab
 * - `'mantis-shrimp'` / `'mantis'` -> Peacock Mantis Shrimp
 * - `'spiny-lobster'` / `'lobster'` -> Ornate Spiny Lobster
 * - `'cleaner-shrimp'` / `'shrimp'` -> White-Sock Cleaner Shrimp
 */
export const buildCrustacean3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const headStyle = species.traits?.headStyle;

  if (species.id === 'spider-crab' || headStyle === 'crab') {
    return buildSpiderCrab3D(species, textures);
  }
  if (species.id === 'mantis-shrimp' || headStyle === 'mantis') {
    return buildMantisShrimp3D(species, textures);
  }
  if (species.id === 'spiny-lobster' || headStyle === 'lobster') {
    return buildSpinyLobster3D(species, textures);
  }
  return buildCleanerShrimp3D(species, textures);
};
