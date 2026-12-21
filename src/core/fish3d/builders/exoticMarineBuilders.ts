/**
 * 3D Exotic Marine Creature Sculpted Builders for Blue Hole Focus.
 *
 * Exports 4 museum-grade `Fish3DBuilderFn` archetypes:
 * 1. `buildJellyfish3D` — `moon-jelly` hero + `sea-nettle`, `comb-jelly`, `lions-mane-jelly`
 * 2. `buildSeaTurtle3D` — `pearl-turtle` hero + `hawksbill-turtle`
 * 3. `buildSeahorse3D`  — `sea-horse` hero + `dwarf-seahorse`, `leafy-seadragon`, `ruby-seadragon`
 * 4. `buildOctopus3D`   — `blue-ringed-octopus` hero + `dumbo-octopus`, `vampire-squid`
 *
 * Coordinate & UV Convention (matching `geometryUtils.ts`, `underwaterMaterial.ts`, `textureGenerator.ts`):
 * - Local space: +X Forward, -X Backward, +Y Dorsal (up), -Y Ventral (down), ±Z Lateral.
 * - Centered near (0, 0, 0) with canonical total span ≈ 1.9–2.1 local units.
 * - All CanvasTextures use `flipY = false` (UV `v = 0` top / dorsal -> `v = 1` bottom / ventral).
 * - Disposal strictly disposes only instance-created geometries & materials — NEVER `textures.dispose()`.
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
  createBioluminescentGlowMaterial,
  createUnderwaterFishMaterial,
  updateUnderwaterUniforms,
} from '../underwaterMaterial';

// ============================================================================
// Shared Geometry, Attribute & Safe Disposal Helpers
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
 * Populates explicit `aSpineT` and `aFinFlex` attributes on any BufferGeometry so
 * `createUnderwaterFishMaterial` vertex shaders run deterministically across all GPUs.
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
 * Safely disposes all instance-owned geometries and materials under `root`.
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

// ============================================================================
// 1. BIOLUMINESCENT JELLYFISH BUILDER (`moon-jelly` + `sea-nettle`, `comb-jelly`, `lions-mane-jelly`)
// ============================================================================

/**
 * Builds a continuous, watertight double-walled organic jellyfish umbrella bell
 * via `THREE.LatheGeometry` (48 radial × 28 vertical profile points):
 * - Inner subumbrella vault curving down from interior ceiling to scalloped lip
 * - Rounded gelatinous margin lip with 8 sculpted marginal lappet scallops
 * - Smooth domed outer exumbrella rising to apex
 *
 * UV mapping matches `textureGenerator.ts` (`paintHeroMoonJelly`):
 * - `u ∈ [0, 1]` wraps 360° seamlessly around bell circumference
 * - `v = 0` at outer apex -> `v = 1.0` at scalloped bell rim -> `v = 0.25` up inner vault
 */
function createDoubleWalledJellyBellGeometry(opts: {
  radius: number;
  apexY: number;
  rimY: number;
  domeFullness: number;
  wallThickness: number;
  scallopLobes: number;
  scallopAmp: number;
  radialSegments?: number;
}): THREE.BufferGeometry {
  const {
    radius,
    apexY,
    rimY,
    domeFullness,
    wallThickness,
    scallopLobes,
    scallopAmp,
    radialSegments = 48,
  } = opts;

  const height = apexY - rimY;
  const profile: THREE.Vector2[] = [];
  const profileVs: number[] = [];

  // Part A: Inner subumbrella vault — from inner ceiling pole (r ≈ 0.015) down to inner margin lip.
  // Because Y decreases along this half, LatheGeometry normals point inward into the bell cavity.
  const innerSteps = 10;
  const innerApexY = apexY - wallThickness * 1.45;
  const innerRimR = radius - wallThickness * 0.72;
  const innerRimY = rimY + wallThickness * 0.22;

  for (let i = 0; i <= innerSteps; i++) {
    const t = i / innerSteps; // 0 = inner apex, 1 = inner rim
    const r = Math.max(0.012, innerRimR * Math.pow(Math.sin(t * Math.PI * 0.5), 0.78));
    // Gentle inward tuck just above margin for organic subumbrella overhang
    const marginTuck = t > 0.75 ? -wallThickness * 0.35 * Math.sin(((t - 0.75) / 0.25) * Math.PI) : 0;
    const y = innerRimY + (innerApexY - innerRimY) * Math.pow(Math.cos(t * Math.PI * 0.5), domeFullness);
    profile.push(new THREE.Vector2(Math.max(0.012, r + marginTuck), y));
    profileVs.push(lerp(0.26, 0.96, t));
  }

  // Part B: Smooth rounded gelatinous margin lip curving around bottom rim
  const lipSteps = 4;
  const lipCenterR = (innerRimR + radius) * 0.5;
  const lipHalfR = (radius - innerRimR) * 0.5;
  for (let i = 1; i < lipSteps; i++) {
    const a = (i / lipSteps) * Math.PI; // 0 (inner) -> PI (outer)
    const r = lipCenterR - Math.cos(a) * lipHalfR;
    const y = rimY + wallThickness * 0.14 - Math.sin(a) * (wallThickness * 0.42);
    profile.push(new THREE.Vector2(r, y));
    profileVs.push(lerp(0.97, 1.0, i / lipSteps));
  }

  // Part C: Outer exumbrella dome — from outer rim margin UP to apex pole (r ≈ 0.003).
  // Because Y increases along this half, LatheGeometry normals point strictly outward!
  const outerSteps = 14;
  for (let i = 0; i <= outerSteps; i++) {
    const s = i / outerSteps; // 0 = outer rim, 1 = outer apex
    const tFromApex = 1 - s; // 1 = rim, 0 = apex
    // Slight graceful bell-skirt flare near rim (tFromApex ≈ 0.85..1.0)
    const baseR = radius * Math.pow(Math.sin(tFromApex * Math.PI * 0.5), 0.74);
    const lipFlare =
      tFromApex > 0.72
        ? radius * 0.045 * Math.sin(((tFromApex - 0.72) / 0.28) * Math.PI)
        : 0;
    const r = i === outerSteps ? 0.0025 : Math.max(0.0025, baseR + lipFlare);
    const y = rimY + height * Math.pow(Math.cos(tFromApex * Math.PI * 0.5), domeFullness);
    profile.push(new THREE.Vector2(r, y));
    profileVs.push(tFromApex); // v = 1 at rim -> v = 0 at apex!
  }

  const lathe = new THREE.LatheGeometry(profile, radialSegments);
  const posAttr = lathe.getAttribute('position');
  const uvAttr = lathe.getAttribute('uv');
  const rowCount = profile.length;

  // Sculpt organic marginal lappet scallops around rim + remap V accurately to apex(0)->rim(1)
  const spineTs = new Float32Array(posAttr.count);
  const finFlexes = new Float32Array(posAttr.count);

  for (let seg = 0; seg <= radialSegments; seg++) {
    const phi = (seg / radialSegments) * Math.PI * 2;
    const scallopWave = Math.cos(phi * scallopLobes);
    const harmonic = 0.32 * Math.cos(phi * scallopLobes * 2 + 0.4);

    for (let row = 0; row < rowCount; row++) {
      const idx = seg * rowCount + row;
      const vMapped = profileVs[row];
      uvAttr.setY(idx, vMapped);

      const x = posAttr.getX(idx);
      const y = posAttr.getY(idx);
      const z = posAttr.getZ(idx);

      // Apply smooth scalloped margin waves near bell rim (v > 0.72)
      const rimMask = smoothstep(0.72, 1.0, vMapped);
      if (rimMask > 0.001) {
        const radialMod = 1 + scallopAmp * (scallopWave + harmonic) * rimMask;
        posAttr.setX(idx, x * radialMod);
        posAttr.setZ(idx, z * radialMod);
        posAttr.setY(idx, y - scallopAmp * radius * 0.55 * (scallopWave * 0.8 + 0.2) * rimMask);
      }

      spineTs[idx] = vMapped;
      finFlexes[idx] = rimMask * 0.55;
    }
  }

  posAttr.needsUpdate = true;
  uvAttr.needsUpdate = true;
  lathe.setAttribute('aSpineT', new THREE.BufferAttribute(spineTs, 1));
  lathe.setAttribute('aFinFlex', new THREE.BufferAttribute(finFlexes, 1));
  lathe.computeVertexNormals();

  // Weld radial seam normals (seg=0 and seg=radialSegments) so glassy dome has zero seam line
  const normAttr = lathe.getAttribute('normal');
  const norms = normAttr.array as Float32Array;
  for (let row = 0; row < rowCount; row++) {
    const i0 = row * 3;
    const i1 = (radialSegments * rowCount + row) * 3;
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

  return sanitizeBufferGeometry(lathe);
}

/**
 * Builds a translucent ruffled ribbon oral arm hanging beneath a jellyfish manubrium
 * using `createCurvedFinGeometry` with graceful helical twist and undulating lace frills.
 */
function createRuffledOralArmGeometry(opts: {
  angle: number;
  radialOffset: number;
  topY: number;
  length: number;
  maxWidth: number;
  twistTurns: number;
  ruffleFreq: number;
}): THREE.BufferGeometry {
  const { angle, radialOffset, topY, length, maxWidth, twistTurns, ruffleFreq } = opts;
  const steps = 16;
  const rootCurve: [number, number, number][] = [];
  const outerCurve: [number, number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const v = i / steps; // 0 = top attachment, 1 = hanging lower tip
    const y = topY - v * length;
    const spiralA = angle + v * Math.PI * 2 * twistTurns;
    const driftR = radialOffset * (1 - 0.35 * v) + 0.055 * Math.sin(v * Math.PI * 2.1 + angle);
    const rx = Math.cos(spiralA) * driftR;
    const rz = Math.sin(spiralA) * driftR;

    // Taper smoothly at both attachment root and trailing tip, widest through upper-mid silk ribbon
    const widthEnv = Math.sin(Math.pow(v, 0.72) * Math.PI);
    const frillR =
      maxWidth *
      (0.22 + 0.78 * widthEnv) *
      (1 + 0.24 * Math.sin(v * Math.PI * ruffleFreq + angle * 2));
    const frillAngle = spiralA + 0.45 * Math.sin(v * Math.PI * ruffleFreq * 0.5);
    const ox = rx + Math.cos(frillAngle) * frillR;
    const oz = rz + Math.sin(frillAngle) * frillR;
    const oy = y + 0.025 * Math.sin(v * Math.PI * ruffleFreq) * widthEnv;

    rootCurve.push([rx, y, rz]);
    outerCurve.push([ox, oy, oz]);
  }

  const geo = createCurvedFinGeometry({
    rootCurve,
    outerCurve,
    subdivisionsU: 8,
    subdivisionsV: 24,
    baseThickness: 0.008,
    tipThickness: 0.0015,
    flexWeight: 1.0,
    sideSign: 0,
  });

  // Align aSpineT & aFinFlex vertically so top attachment (v=0) stays anchored under bell
  // while hanging tip (v=1) and outer lace frills (u=1) sway fluidly in the medusa shader!
  ensureUnderwaterAttributes(
    geo,
    (_x, _y, _z, _u, v) => clamp(v, 0, 1),
    (_x, _y, _z, u, v) => clamp(v * (0.45 + 0.55 * u), 0, 1.1),
  );

  return geo;
}

/**
 * Builds the Bloodbelly Comb Jelly (`comb-jelly`) variant:
 * crystal-clear teardrop glass body + glowing crimson inner stomach core +
 * 8 vertical rainbow shimmering comb-row (ctene) dot strips + twin delicate trailing filaments.
 */
function buildCombJellyVariant(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const root = new THREE.Group();
  root.name = 'comb-jelly-3d';

  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // 1. Sculpted translucent crystal teardrop outer body (y ∈ [-0.82, +0.88])
  const outerProfile: THREE.Vector2[] = [];
  const outerVs: number[] = [];
  const pSteps = 26;
  const topY = 0.88;
  const botY = -0.82;
  const maxR = 0.50;

  for (let i = 0; i <= pSteps; i++) {
    const s = i / pSteps; // 0 = bottom pole -> 1 = top apex (increasing Y => outward normals!)
    const tFromApex = 1 - s;
    const y = lerp(botY, topY, s);
    // Pear/teardrop ctenophore silhouette: sleek upper dome, fuller lower mid-belly, twin-lobed oral base
    const sinP = Math.sin(tFromApex * Math.PI);
    const fullness = 0.72 + 0.36 * Math.sin(tFromApex * Math.PI * 0.85);
    const r =
      i === 0 || i === pSteps
        ? 0.003
        : Math.max(0.003, maxR * Math.pow(sinP, 0.78) * fullness);
    outerProfile.push(new THREE.Vector2(r, y));
    outerVs.push(tFromApex);
  }

  const glassGeo = new THREE.LatheGeometry(outerProfile, 48);
  const gPos = glassGeo.getAttribute('position');
  const gUv = glassGeo.getAttribute('uv');
  const gRows = outerProfile.length;

  // Sculpt subtle 8-ribbed biradial fluting along comb rows + align UVs
  for (let seg = 0; seg <= 48; seg++) {
    const phi = (seg / 48) * Math.PI * 2;
    const flute = 1 + 0.032 * Math.cos(phi * 8) + 0.04 * Math.cos(phi * 2);
    for (let row = 0; row < gRows; row++) {
      const idx = seg * gRows + row;
      const vMapped = outerVs[row];
      gUv.setY(idx, vMapped);
      const mask = Math.sin(vMapped * Math.PI);
      const f = 1 + (flute - 1) * mask;
      gPos.setX(idx, gPos.getX(idx) * f);
      gPos.setZ(idx, gPos.getZ(idx) * f);
    }
  }
  gPos.needsUpdate = true;
  gUv.needsUpdate = true;
  glassGeo.computeVertexNormals();
  const gNormAttr = glassGeo.getAttribute('normal');
  const gNorms = gNormAttr.array as Float32Array;
  for (let row = 0; row < gRows; row++) {
    const i0 = row * 3;
    const i1 = (48 * gRows + row) * 3;
    let nx = gNorms[i0] + gNorms[i1];
    let ny = gNorms[i0 + 1] + gNorms[i1 + 1];
    let nz = gNorms[i0 + 2] + gNorms[i1 + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-6) {
      nx /= len;
      ny /= len;
      nz /= len;
      gNorms[i0] = gNorms[i1] = nx;
      gNorms[i0 + 1] = gNorms[i1 + 1] = ny;
      gNorms[i0 + 2] = gNorms[i1 + 2] = nz;
    }
  }
  gNormAttr.needsUpdate = true;
  ensureUnderwaterAttributes(
    glassGeo,
    (_x, _y, _z, _u, v) => v,
    (_x, _y, _z, _u, v) => Math.sin(v * Math.PI) * 0.4,
  );
  sanitizeBufferGeometry(glassGeo);

  const glassBody = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'medusa',
    isFin: false,
    bodyLength: 1.75,
    swimAmp: 0.14,
    opacity: 0.34,
    transparent: true,
    depthWrite: false,
    roughness: 0.06,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    side: THREE.DoubleSide,
    color: '#e0f2fe',
    rimColor: '#67e8f9',
    rimStrength: 1.15,
    sssColor: '#fb7185',
    sssStrength: 0.65,
    emissiveIntensity: 0.9,
  });
  glassBody.material.iridescence = 0.92;
  glassBody.material.iridescenceIOR = 1.38;
  liveUniforms.push(glassBody.uniforms);

  const glassMesh = new THREE.Mesh(glassGeo, glassBody.material);
  glassMesh.renderOrder = 3;
  bodyRig.add(glassMesh);

  // 2. Glowing Bloodbelly Crimson Inner Stomach Core + delicate upper canals
  const coreProfile: THREE.Vector2[] = [];
  for (let i = 0; i <= 18; i++) {
    const s = i / 18;
    const y = lerp(-0.36, 0.48, s);
    const sinS = Math.sin(s * Math.PI);
    const r =
      i === 0 || i === 18
        ? 0.002
        : 0.21 * Math.pow(sinS, 0.72) * (1 + 0.18 * Math.sin(s * Math.PI * 1.4));
    coreProfile.push(new THREE.Vector2(r, y));
  }
  const coreGeo = sanitizeBufferGeometry(new THREE.LatheGeometry(coreProfile, 28));
  const coreMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#9f1239'),
    emissive: new THREE.Color('#e11d48'),
    emissiveIntensity: 1.35,
    roughness: 0.22,
    metalness: 0.05,
    clearcoat: 0.9,
    transparent: true,
    opacity: 0.92,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.renderOrder = 1;
  bodyRig.add(coreMesh);

  // Soft ruby inner heart aura
  const auraGeo = new THREE.SphereGeometry(0.24, 18, 14);
  const auraMat = createBioluminescentGlowMaterial('#f43f5e', 1.4);
  auraMat.opacity = 0.36;
  auraMat.depthWrite = false;
  const auraMesh = new THREE.Mesh(auraGeo, auraMat);
  auraMesh.position.y = 0.06;
  auraMesh.scale.set(1.0, 1.55, 1.0);
  auraMesh.renderOrder = 2;
  bodyRig.add(auraMesh);

  // 3. 8 Vertical Rainbow Shimmering Comb-Row (Ctene) Dot Strips via InstancedMesh!
  const combRows = 8;
  const platesPerRow = 15;
  const totalPlates = combRows * platesPerRow;
  const plateGeo = new THREE.SphereGeometry(0.024, 10, 8);
  plateGeo.scale(1.65, 0.58, 0.75);
  const plateMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffffff'),
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const cteneMesh = new THREE.InstancedMesh(plateGeo, plateMat, totalPlates);
  cteneMesh.renderOrder = 4;

  const dummy = new THREE.Object3D();
  const tempColor = new THREE.Color();
  const plateMeta: { row: number; step: number }[] = [];

  let instanceIdx = 0;
  for (let row = 0; row < combRows; row++) {
    const phi = (row / combRows) * Math.PI * 2;
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);
    const flute = 1 + 0.032 * Math.cos(phi * 8) + 0.04 * Math.cos(phi * 2);

    for (let step = 0; step < platesPerRow; step++) {
      const tFromApex = lerp(0.10, 0.88, step / (platesPerRow - 1));
      const y = lerp(topY, botY, tFromApex);
      const sinT = Math.sin(tFromApex * Math.PI);
      const fullness = 0.72 + 0.36 * Math.sin(tFromApex * Math.PI * 0.85);
      const rBase = maxR * Math.pow(sinT, 0.78) * fullness;
      const rSurface = rBase * (1 + (flute - 1) * sinT) + 0.012;

      dummy.position.set(rSurface * cosP, y, rSurface * sinP);
      dummy.rotation.set(0, -phi + Math.PI * 0.5, 0);
      const scaleW = 0.68 + 0.45 * sinT;
      dummy.scale.set(scaleW, 1.0, 1.0);
      dummy.updateMatrix();
      cteneMesh.setMatrixAt(instanceIdx, dummy.matrix);

      tempColor.setHSL((step / platesPerRow) % 1, 0.95, 0.65);
      cteneMesh.setColorAt(instanceIdx, tempColor);
      plateMeta.push({ row, step });
      instanceIdx++;
    }
  }
  cteneMesh.instanceMatrix.needsUpdate = true;
  if (cteneMesh.instanceColor) cteneMesh.instanceColor.needsUpdate = true;
  bodyRig.add(cteneMesh);

  // 4. Twin delicate trailing ctenophore filament tentacles
  const tentacleParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(
        new THREE.Vector3(
          -0.06 * t + Math.sin(t * 4.5 + side) * 0.05 * t,
          -0.30 - t * 0.74,
          side * (0.28 + 0.14 * Math.sin(t * Math.PI * 0.85)),
        ),
      );
    }
    tentacleParts.push(
      createTaperedTubeGeometry(pts, (t) => lerp(0.012, 0.0025, Math.pow(t, 0.7)), 18, 6, true),
    );
  }
  const tentacleGeo = mergeBufferGeometries(tentacleParts, true);
  const tentacleMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'medusa',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 1.75,
    swimAmp: 0.22,
    color: '#fda4af',
    opacity: 0.62,
    transparent: true,
    depthWrite: false,
    rimColor: '#67e8f9',
    rimStrength: 0.85,
    sssColor: '#fb7185',
    sssStrength: 0.75,
  });
  liveUniforms.push(tentacleMatObj.uniforms);
  const tentacleMesh = new THREE.Mesh(tentacleGeo, tentacleMatObj.material);
  tentacleMesh.renderOrder = 2;
  bodyRig.add(tentacleMesh);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.55 });
    }

    // Gentle buoyant vertical hover & subtle breathing scale
    const pulse = 0.5 + 0.5 * Math.sin(params.phase - 0.35 * Math.sin(params.phase));
    bodyRig.position.y = Math.sin(params.timeSec * 1.45) * 0.045;
    const radialBreath = 1 + (0.5 - pulse) * 0.055;
    cteneMesh.scale.set(radialBreath, 1 + (pulse - 0.5) * 0.03, radialBreath);
    coreMesh.scale.set(
      1 + (pulse - 0.5) * 0.05,
      1 + (0.5 - pulse) * 0.04,
      1 + (pulse - 0.5) * 0.05,
    );
    coreMat.emissiveIntensity = 1.2 + 0.35 * pulse + params.scaredLevel * 0.75;

    // Mesmerizing traveling rainbow diffraction wave running down all 8 comb rows!
    const waveSpeed = 0.65 + params.scaredLevel * 1.1;
    for (let i = 0; i < plateMeta.length; i++) {
      const m = plateMeta[i];
      const hue = (m.step / platesPerRow - params.timeSec * waveSpeed + m.row * 0.06) % 1;
      const huePos = hue < 0 ? hue + 1 : hue;
      const shimmer = 0.58 + 0.16 * Math.sin(params.timeSec * 6.0 - m.step * 0.7 + m.row);
      tempColor.setHSL(huePos, 0.96, clamp(shimmer, 0.45, 0.78));
      cteneMesh.setColorAt(i, tempColor);
    }
    if (cteneMesh.instanceColor) cteneMesh.instanceColor.needsUpdate = true;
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
}

export const buildJellyfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  if (species.id === 'comb-jelly' || species.traits?.headStyle === 'comb-jelly') {
    return buildCombJellyVariant(species, textures);
  }

  const isSeaNettle = species.id === 'sea-nettle';
  const isLionsMane =
    species.id === 'lions-mane-jelly' || species.traits?.headStyle === 'lions-mane';

  const root = new THREE.Group();
  root.name = `jellyfish-${species.id}`;

  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // Bell geometry sizing (total vertical span ≈ 1.94–2.04 units centered near origin)
  const bellRadius = isLionsMane ? 0.64 : isSeaNettle ? 0.50 : 0.58;
  const bellApexY = isSeaNettle ? 0.94 : 0.92;
  const bellRimY = isLionsMane ? 0.24 : 0.20;
  const domeFullness = isSeaNettle ? 0.82 : isLionsMane ? 1.12 : 0.92;
  const wallThickness = isLionsMane ? 0.095 : 0.078;

  // 1. Double-walled translucent 3D umbrella bell (48 radial × 28 vertical)
  const bellGeo = createDoubleWalledJellyBellGeometry({
    radius: bellRadius,
    apexY: bellApexY,
    rimY: bellRimY,
    domeFullness,
    wallThickness,
    scallopLobes: isLionsMane ? 12 : 8,
    scallopAmp: isLionsMane ? 0.06 : 0.042,
    radialSegments: 48,
  });

  const rimTint = isSeaNettle ? '#fde68a' : isLionsMane ? '#fdba74' : '#a5f3fc';
  const sssTint = isSeaNettle ? '#fb923c' : isLionsMane ? '#f59e0b' : '#f0abfc';

  const bellMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'medusa',
    isFin: false,
    bodyLength: 1.65,
    swimAmp: 0.26,
    swimFreq: 3.6,
    opacity: isLionsMane ? 0.66 : isSeaNettle ? 0.64 : 0.56,
    transparent: true,
    depthWrite: false,
    roughness: 0.08,
    metalness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    bumpScale: 0.02,
    side: THREE.DoubleSide,
    rimColor: rimTint,
    rimStrength: 1.18,
    sssColor: sssTint,
    sssStrength: 0.86,
    emissiveIntensity: 1.38,
    causticsIntensity: 0.34,
  });
  bellMatObj.material.iridescence = 0.85;
  bellMatObj.material.iridescenceIOR = 1.38;
  liveUniforms.push(bellMatObj.uniforms);

  const bellMesh = new THREE.Mesh(bellGeo, bellMatObj.material);
  bellMesh.name = 'jelly-umbrella-bell';
  bellMesh.renderOrder = 3;
  bodyRig.add(bellMesh);

  // 2. Inner Translucent Manubrium Core + 4 Sculpted Glowing Clover-Shaped Horseshoe Gonads!
  const gonadsGroup = new THREE.Group();
  gonadsGroup.name = 'jelly-clover-gonads';
  bodyRig.add(gonadsGroup);

  // Central translucent manubrium stalk inside dome
  const manubriumPts = [
    new THREE.Vector3(0, bellApexY - wallThickness * 1.6, 0),
    new THREE.Vector3(0, lerp(bellRimY, bellApexY, 0.45), 0),
    new THREE.Vector3(0, bellRimY + 0.02, 0),
  ];
  const manubriumGeo = createTaperedTubeGeometry(
    manubriumPts,
    (t) => lerp(0.14, 0.085, t) * (1 + 0.16 * Math.sin(t * Math.PI)),
    12,
    14,
    true,
  );
  const manubriumMat = createBioluminescentGlowMaterial(
    isSeaNettle ? '#fdba74' : isLionsMane ? '#f59e0b' : '#c084fc',
    0.75,
  );
  manubriumMat.opacity = 0.45;
  manubriumMat.depthWrite = false;
  const manubriumMesh = new THREE.Mesh(manubriumGeo, manubriumMat);
  manubriumMesh.renderOrder = 1;
  gonadsGroup.add(manubriumMesh);

  // 4 sculpted horseshoe clover rings visible right through the translucent dome!
  const gonadOuterColor = isSeaNettle ? '#fbbf24' : isLionsMane ? '#fb923c' : '#f0abfc';
  const gonadInnerColor = isSeaNettle ? '#fef3c7' : isLionsMane ? '#fef08a' : '#67e8f9';

  const outerGonadParts: THREE.BufferGeometry[] = [];
  const innerGonadParts: THREE.BufferGeometry[] = [];
  const gonadRingRadius = bellRadius * 0.19;
  const gonadOrbit = bellRadius * 0.37;
  const gonadY = lerp(bellRimY, bellApexY, 0.56);

  for (let k = 0; k < 4; k++) {
    const angle = ((k + 0.5) / 4) * Math.PI * 2;
    const gx = Math.cos(angle) * gonadOrbit;
    const gz = Math.sin(angle) * gonadOrbit;

    // Outer horseshoe ring (open slightly toward center like real Aurelia aurita gonads!)
    const outerTorus = new THREE.TorusGeometry(gonadRingRadius, gonadRingRadius * 0.27, 12, 24, Math.PI * 1.62);
    // Lay flat in XZ then tilt softly outward along dome curvature
    outerTorus.rotateX(Math.PI * 0.5);
    outerTorus.rotateY(-angle + Math.PI * 0.2);
    const tiltAxis = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
    outerTorus.applyMatrix4(new THREE.Matrix4().makeRotationAxis(tiltAxis, 0.38));
    outerTorus.translate(gx, gonadY, gz);
    outerGonadParts.push(outerTorus);

    // Bright cyan/gold inner core filament nestled inside each horseshoe
    const innerTorus = new THREE.TorusGeometry(gonadRingRadius * 0.94, gonadRingRadius * 0.13, 10, 20, Math.PI * 1.54);
    innerTorus.rotateX(Math.PI * 0.5);
    innerTorus.rotateY(-angle + Math.PI * 0.24);
    innerTorus.applyMatrix4(new THREE.Matrix4().makeRotationAxis(tiltAxis, 0.38));
    innerTorus.translate(gx, gonadY + 0.01, gz);
    innerGonadParts.push(innerTorus);
  }

  const gonadOuterGeo = mergeBufferGeometries(outerGonadParts, true);
  const gonadOuterMat = createBioluminescentGlowMaterial(gonadOuterColor, 1.85);
  gonadOuterMat.opacity = 0.88;
  gonadOuterMat.depthWrite = false;
  const gonadOuterMesh = new THREE.Mesh(gonadOuterGeo, gonadOuterMat);
  gonadOuterMesh.renderOrder = 2;
  gonadsGroup.add(gonadOuterMesh);

  const gonadInnerGeo = mergeBufferGeometries(innerGonadParts, true);
  const gonadInnerMat = createBioluminescentGlowMaterial(gonadInnerColor, 2.35);
  gonadInnerMat.opacity = 0.95;
  gonadInnerMat.depthWrite = false;
  const gonadInnerMesh = new THREE.Mesh(gonadInnerGeo, gonadInnerMat);
  gonadInnerMesh.renderOrder = 2;
  gonadsGroup.add(gonadInnerMesh);

  // 3. 4 Ruffled Undulating Translucent Ribbon Oral Arms hanging beneath center
  const oralArmCount = isLionsMane ? 6 : 4;
  const oralArmLength = isSeaNettle ? 1.24 : isLionsMane ? 1.20 : 1.14;
  const oralArmParts: THREE.BufferGeometry[] = [];

  for (let i = 0; i < oralArmCount; i++) {
    const angle = (i / oralArmCount) * Math.PI * 2 + Math.PI * 0.125;
    oralArmParts.push(
      createRuffledOralArmGeometry({
        angle,
        radialOffset: bellRadius * 0.16,
        topY: bellRimY + 0.14,
        length: oralArmLength * (0.92 + 0.14 * ((i % 2) * 0.8)),
        maxWidth: isLionsMane ? 0.16 : isSeaNettle ? 0.145 : 0.135,
        twistTurns: 0.72 + (i % 2) * 0.18,
        ruffleFreq: 9.0,
      }),
    );
  }

  const oralArmsGeo = mergeBufferGeometries(oralArmParts, true);
  const oralArmMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'medusa',
    isFin: true,
    bodyLength: 1.65,
    swimAmp: 0.24,
    swimFreq: 4.2,
    opacity: isSeaNettle ? 0.78 : 0.72,
    transparent: true,
    depthWrite: false,
    roughness: 0.22,
    clearcoat: 0.65,
    side: THREE.DoubleSide,
    rimColor: rimTint,
    rimStrength: 0.85,
    sssColor: sssTint,
    sssStrength: 0.92,
  });
  liveUniforms.push(oralArmMatObj.uniforms);

  const oralArmsMesh = new THREE.Mesh(oralArmsGeo, oralArmMatObj.material);
  oralArmsMesh.name = 'jelly-oral-arms';
  oralArmsMesh.renderOrder = 2;
  bodyRig.add(oralArmsMesh);

  // 4. 14 (or 22 for Lion's Mane!) Slender Tapered 3D Trailing Filament Tentacles around bell margin
  const tentacleCount = isLionsMane ? 22 : isSeaNettle ? 16 : 14;
  const tentacleParts: THREE.BufferGeometry[] = [];
  const tentacleRingR = bellRadius * 0.86;
  const baseTentacleLen = isLionsMane ? 1.24 : isSeaNettle ? 1.18 : 1.18;

  for (let i = 0; i < tentacleCount; i++) {
    const phi = (i / tentacleCount) * Math.PI * 2;
    const lenFactor = 0.78 + 0.30 * Math.sin(i * 2.3 + 0.7) * 0.5 + 0.15;
    const len = baseTentacleLen * lenFactor;
    const rStart = tentacleRingR * (isLionsMane ? 0.84 + 0.16 * (i % 2) : 0.96);

    const pts: THREE.Vector3[] = [];
    const segs = 9;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const swayPhi = phi + 0.18 * Math.sin(t * Math.PI * 1.8 + i);
      const rCurve =
        rStart * (1 - 0.18 * Math.pow(t, 1.3)) +
        0.045 * Math.sin(t * Math.PI * 2.4 + i * 1.7) * t;
      pts.push(
        new THREE.Vector3(
          Math.cos(swayPhi) * rCurve,
          bellRimY + 0.04 - t * len,
          Math.sin(swayPhi) * rCurve,
        ),
      );
    }

    const baseRad = isLionsMane ? 0.015 : 0.0125;
    tentacleParts.push(
      createTaperedTubeGeometry(
        pts,
        (t) => lerp(baseRad, 0.0024, Math.pow(t, 0.72)),
        18,
        6,
        true,
      ),
    );
  }

  const tentaclesGeo = mergeBufferGeometries(tentacleParts, true);
  const tentacleMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'medusa',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 1.65,
    swimAmp: 0.28,
    swimFreq: 4.5,
    color: isSeaNettle ? '#fed7aa' : isLionsMane ? '#fb923c' : '#e0f2fe',
    opacity: 0.68,
    transparent: true,
    depthWrite: false,
    roughness: 0.18,
    clearcoat: 0.7,
    rimColor: rimTint,
    rimStrength: 0.92,
    sssColor: sssTint,
    sssStrength: 0.82,
  });
  liveUniforms.push(tentacleMatObj.uniforms);

  const tentaclesGroup = new THREE.Group();
  tentaclesGroup.name = 'jelly-tentacles-ring';
  const tentaclesMesh = new THREE.Mesh(tentaclesGeo, tentacleMatObj.material);
  tentaclesMesh.renderOrder = 2;
  tentaclesGroup.add(tentaclesMesh);
  bodyRig.add(tentaclesGroup);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.65 });
    }

    // Match the medusa shader's asymmetric contraction pulse curve
    const pulse = 0.5 + 0.5 * Math.sin(params.phase - 0.35 * Math.sin(params.phase));
    const scareBoost = 1 + params.scaredLevel * 0.55;

    // Gentle buoyant vertical propulsion heave + subtle tilt into turn
    bodyRig.position.y = (pulse - 0.5) * 0.075;
    bodyRig.rotation.z = clamp(-params.turnBend * 0.16, -0.22, 0.22);

    // Synchronize inner glowing clover gonads with dome contraction
    const gonadScaleXZ = 1 - (pulse - 0.45) * 0.08 * scareBoost;
    gonadsGroup.scale.set(gonadScaleXZ, 1 + (pulse - 0.45) * 0.05, gonadScaleXZ);
    gonadsGroup.position.y = (pulse - 0.45) * 0.035;

    // Subtle synchronized breathing of tentacle ring roots so they hug the pulsing rim
    const rimTrackXZ = 1 - (pulse - 0.42) * 0.085 * scareBoost;
    tentaclesGroup.scale.set(rimTrackXZ, 1.0, rimTrackXZ);
    tentaclesGroup.rotation.y = Math.sin(params.timeSec * 0.55) * 0.08;

    // Living bioluminescent gonad shimmer (brighter in Deep Blue Hole & when startled)
    const darkBoost = params.lightMode ? 0.85 : 1.18;
    const glowWave = 0.85 + 0.25 * Math.sin(params.timeSec * 2.4 + params.phase * 0.5);
    gonadOuterMat.emissiveIntensity = (1.65 + params.scaredLevel * 0.7) * glowWave * darkBoost;
    gonadInnerMat.emissiveIntensity = (2.15 + params.scaredLevel * 0.9) * glowWave * darkBoost;
    bellMatObj.material.emissiveIntensity = (1.15 + 0.25 * pulse + params.scaredLevel * 0.55) * darkBoost;
  };

  const dispose = () => {
    disposeInstanceResources(root);
  };

  return {
    group: root,
    species,
    hitRadiusScale: 1.18,
    update,
    dispose,
  };
};

// ============================================================================
// 2. SEA TURTLE BUILDER (`pearl-turtle` Hero + `hawksbill-turtle`)
// ============================================================================

/**
 * Builds a watertight sculpted 3D domed teardrop sea-turtle carapace + curved cream plastron belly.
 *
 * Exact UV Alignment with `textureGenerator.ts` (`paintHeroPearlTurtle` / `paintTurtleShellBump`):
 * - `u ∈ [0, 1]` runs from anterior carapace edge (+X) to posterior teardrop point (-X).
 * - `v ∈ [0.00, 0.55]` maps across the dorsal carapace dome (vertebral `0..0.18`, costal `0.18..0.44`,
 *   raised beveled marginal rim scutes `0.44..0.55`).
 * - `v ∈ [0.55, 1.00]` maps across the recessed shell bridge & curved sandy-cream plastron belly!
 */
function createTurtleShellGeometry(isHawksbill: boolean): THREE.BufferGeometry {
  const segL = 48;
  const segHalf = 22; // 22 subdivisions per side => 44 around full cross-section
  const segR = segHalf * 2;
  const shellLength = isHawksbill ? 1.16 : 1.22;
  const halfLen = shellLength * 0.5;
  const centerX = -0.06;

  // Parametric teardrop carapace planform width (broad shoulders u≈0.34, pointed rear u=1.0)
  const evalHalfWidth = (u: number): number => {
    if (u <= 0 || u >= 1) return 0;
    const frontCurve = Math.pow(Math.sin(Math.pow(u, 0.76) * Math.PI), 0.72);
    const teardropTaper = 1 - 0.16 * Math.pow(u, 1.85);
    const maxW = isHawksbill ? 0.44 : 0.49;
    return maxW * frontCurve * teardropTaper;
  };

  // Sculpted dorsal dome arch height above rim plane
  const evalDomeHeight = (u: number): number => {
    if (u <= 0 || u >= 1) return 0;
    const arch = Math.pow(Math.sin(Math.pow(u, 0.82) * Math.PI), 0.78);
    return (isHawksbill ? 0.25 : 0.27) * arch;
  };

  // Curved ventral plastron depth below rim plane
  const evalPlastronDepth = (u: number): number => {
    if (u <= 0 || u >= 1) return 0;
    const belly = Math.pow(Math.sin(Math.pow(u, 0.88) * Math.PI), 0.82);
    return 0.135 * belly;
  };

  // Subtle carapace rim arch along X (slightly higher over neck opening & rear tail)
  const evalRimY = (u: number): number => {
    return -0.035 + 0.025 * Math.cos(u * Math.PI * 2) * 0.5;
  };

  // Build ordered perimeter v values on one side from dorsal ridge (v=0) -> rim (v=0.55) -> plastron center (v=1.0)
  const halfVs: number[] = [];
  const dorsalSteps = 13; // 0..13 => v ∈ [0.0, 0.55]
  const ventralSteps = segHalf - dorsalSteps; // 9 steps => v ∈ (0.55, 1.0]
  for (let i = 0; i <= dorsalSteps; i++) {
    halfVs.push((i / dorsalSteps) * 0.55);
  }
  for (let i = 1; i <= ventralSteps; i++) {
    halfVs.push(0.55 + (i / ventralSteps) * 0.45);
  }

  // Full ring v & sideSign arrays for j = 0..segR
  // j = 0: dorsal ridge (+Y), j = 1..segHalf-1: +Z flank, j = segHalf: ventral midline (-Y),
  // j = segHalf+1..segR-1: -Z flank, j = segR: dorsal seam duplicate
  const ringVs = new Float32Array(segR + 1);
  const ringSide = new Float32Array(segR + 1);
  for (let j = 0; j <= segR; j++) {
    if (j <= segHalf) {
      ringVs[j] = halfVs[j];
      ringSide[j] = j === 0 || j === segHalf ? 0 : 1;
    } else {
      const mir = segR - j;
      ringVs[j] = halfVs[mir];
      ringSide[j] = j === segR ? 0 : -1;
    }
  }

  const ringCount = segL + 1;
  const ringStride = segR + 1;
  const vertexCount = ringCount * ringStride;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const spineTs = new Float32Array(vertexCount);
  const finFlexes = new Float32Array(vertexCount);

  for (let i = 0; i <= segL; i++) {
    const t = i / segL;
    const u = i === 0 ? 0 : i === segL ? 1 : 0.65 * t + 0.35 * (0.5 - 0.5 * Math.cos(Math.PI * t));
    const isPole = i === 0 || i === segL;

    const x = centerX + halfLen - u * shellLength;
    const rimY = evalRimY(u);
    const halfW = evalHalfWidth(u);
    const domeH = evalDomeHeight(u);
    const plastD = evalPlastronDepth(u);

    // Authentic serrated posterior marginal scute notches for Hawksbill turtle!
    const serration =
      isHawksbill && u > 0.38 && u < 0.96
        ? 0.026 * Math.pow(Math.max(0, Math.sin((u - 0.38) * Math.PI * 12)), 1.6) * smoothstep(0.38, 0.52, u)
        : 0;

    for (let j = 0; j <= segR; j++) {
      const idx = i * ringStride + j;
      const v = ringVs[j];
      const side = ringSide[j];

      let py = rimY;
      let pz = 0;

      if (!isPole) {
        if (v <= 0.55) {
          // Dorsal carapace dome (v = 0 spine -> v = 0.55 outer marginal rim lip)
          const td = v / 0.55;
          // Raised gentle vertebral keel ridge near spine (td < 0.25)
          const keelBoost = (isHawksbill ? 0.024 : 0.014) * Math.exp(-Math.pow(td / 0.16, 2));
          // Sculpted flared beveled marginal scute rim lip for td ∈ [0.76, 1.0] (v ∈ [0.42, 0.55])
          const rimMask = smoothstep(0.74, 1.0, td);
          const rimFlare = (0.036 + serration) * Math.sin(rimMask * Math.PI * 0.85);
          const angle = td * Math.PI * 0.5;
          const domeProfile = Math.pow(Math.cos(angle), 0.78);
          const lateralProfile = Math.pow(Math.sin(angle), 0.86);

          py = rimY + domeH * domeProfile + keelBoost - 0.012 * Math.pow(rimMask, 2);
          pz = side * (halfW * lateralProfile + rimFlare);
        } else {
          // Ventral bridge tuck & flat-convex cream plastron belly (v = 0.55..1.0)
          const tv = (v - 0.55) / 0.45;
          // Under-lip overhang tuck near tv ∈ [0, 0.22] creates a true 3D rim ledge!
          const bridgeTuck = tv < 0.24 ? (tv / 0.24) * 0.16 : 0.16;
          const zFactor = Math.cos(tv * Math.PI * 0.5) * (1 - bridgeTuck * (1 - tv));
          const yCurve = Math.pow(Math.sin(tv * Math.PI * 0.5), 0.65);

          py = rimY - 0.012 - plastD * yCurve;
          pz = side * halfW * Math.max(0, zFactor);
        }
      }

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = py;
      positions[idx * 3 + 2] = pz;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = clamp(v, 0, 1);

      spineTs[idx] = u;
      finFlexes[idx] = 0;
    }
  }

  // CCW outward triangle winding matching createLoftedBodyGeometry
  const indices: number[] = [];
  for (let i = 0; i < segL; i++) {
    const isStartPole = i === 0;
    const isEndPole = i === segL - 1;
    for (let j = 0; j < segR; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);

      if (isStartPole) {
        indices.push(a, b, c);
      } else if (isEndPole) {
        indices.push(a, b, d);
      } else {
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aSpineT', new THREE.BufferAttribute(spineTs, 1));
  geo.setAttribute('aFinFlex', new THREE.BufferAttribute(finFlexes, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld dorsal ridge seam normals (j=0 and j=segR) & enforce smooth axial pole normals
  const normAttr = geo.getAttribute('normal');
  const norms = normAttr.array as Float32Array;
  for (let i = 0; i <= segL; i++) {
    if (i === 0 || i === segL) {
      const nx = i === 0 ? 1 : -1;
      for (let j = 0; j <= segR; j++) {
        const k = (i * ringStride + j) * 3;
        norms[k] = nx;
        norms[k + 1] = 0;
        norms[k + 2] = 0;
      }
      continue;
    }
    const i0 = i * ringStride * 3;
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

  return sanitizeBufferGeometry(geo);
}

export const buildSeaTurtle3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const isHawksbill =
    species.id === 'hawksbill-turtle' || species.traits?.headStyle === 'hawksbill';

  const root = new THREE.Group();
  root.name = `sea-turtle-${species.id}`;

  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // 1. Sculpted 3D Domed Carapace + Cream Plastron Shell
  const shellGeo = createTurtleShellGeometry(isHawksbill);
  const shellMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'turtle',
    isFin: false,
    bodyLength: 1.9,
    swimAmp: 0.045,
    roughness: 0.24,
    metalness: 0.06,
    clearcoat: 0.88,
    clearcoatRoughness: 0.14,
    bumpScale: 0.042,
    rimColor: isHawksbill ? '#fde68a' : '#a7f3d0',
    rimStrength: 0.52,
    sssColor: isHawksbill ? '#f59e0b' : '#34d399',
    sssStrength: 0.18,
    causticsIntensity: 0.56,
  });
  liveUniforms.push(shellMatObj.uniforms);

  const shellMesh = new THREE.Mesh(shellGeo, shellMatObj.material);
  shellMesh.name = 'turtle-carapace-plastron';
  bodyRig.add(shellMesh);

  // 2. Shared Scaly Reptilian Skin Material (for neck/head, tail, and flippers using finAlbedoMap's turtleScales!)
  const skinMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'turtle',
    isFin: true,
    bodyLength: 1.9,
    swimAmp: 0.0, // Rigid neck/head/tail driven cleanly by articulated pivots!
    opacity: 1.0,
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
    roughness: 0.34,
    metalness: 0.04,
    clearcoat: 0.68,
    clearcoatRoughness: 0.22,
    bumpScale: 0.028,
    color: textures.finAlbedoMap ? '#ffffff' : isHawksbill ? '#b45309' : '#0f766e',
    rimColor: isHawksbill ? '#fde68a' : '#a7f3d0',
    rimStrength: 0.45,
    sssStrength: 0.12,
    causticsIntensity: 0.42,
  });
  liveUniforms.push(skinMatObj.uniforms);

  // Flipper material with gentle hydrofoil tip flex in the GPU turtle shader
  const flipperMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'turtle',
    isFin: true,
    bodyLength: 1.9,
    swimAmp: 0.055,
    swimFreq: 2.6,
    opacity: 1.0,
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
    roughness: 0.30,
    metalness: 0.05,
    clearcoat: 0.72,
    clearcoatRoughness: 0.20,
    bumpScale: 0.032,
    color: textures.finAlbedoMap ? '#ffffff' : isHawksbill ? '#92400e' : '#065f46',
    rimColor: isHawksbill ? '#fde68a' : '#6ee7b7',
    rimStrength: 0.48,
    sssColor: isHawksbill ? '#fbbf24' : '#34d399',
    sssStrength: 0.22,
    causticsIntensity: 0.46,
  });
  liveUniforms.push(flipperMatObj.uniforms);

  // 3. Articulated Sculpted 3D Neck & Reptilian Head (+X)
  const headPivot = new THREE.Group();
  headPivot.name = 'turtle-head-pivot';
  headPivot.position.set(0.46, -0.02, 0);
  bodyRig.add(headPivot);

  const headLength = isHawksbill ? 0.56 : 0.52;
  const headGeo = createLoftedBodyGeometry({
    length: headLength,
    segmentsLength: 32,
    segmentsRadial: 24,
    // u = 0 is snout/beak tip (+X), u = 1 is muscular neck tucked inside front shell opening (-X)
    dorsalY: (u) => {
      if (u < 0.14) {
        // Snout/beak tip
        const t = u / 0.14;
        return (isHawksbill ? 0.048 : 0.068) * Math.pow(t, 0.58);
      }
      if (u < 0.52) {
        // Rounded domed reptilian skull crown & brow
        const t = (u - 0.14) / 0.38;
        return (isHawksbill ? 0.048 : 0.068) + (0.072) * Math.sin(t * Math.PI * 0.72);
      }
      // Muscular neck tapering slightly then flaring cleanly into shell collar
      const t = (u - 0.52) / 0.48;
      return 0.105 - 0.015 * Math.sin(t * Math.PI) + 0.018 * t;
    },
    ventralY: (u) => {
      if (u < 0.16) {
        const t = u / 0.16;
        return (isHawksbill ? 0.036 : 0.056) * Math.pow(t, 0.65);
      }
      if (u < 0.52) {
        const t = (u - 0.16) / 0.36;
        return 0.056 + 0.048 * Math.sin(t * Math.PI * 0.78);
      }
      const t = (u - 0.52) / 0.48;
      return 0.095 + 0.015 * t;
    },
    halfWidthZ: (u) => {
      if (u < 0.14) {
        const t = u / 0.14;
        return (isHawksbill ? 0.044 : 0.072) * Math.pow(t, 0.56);
      }
      if (u < 0.54) {
        const t = (u - 0.14) / 0.40;
        return (isHawksbill ? 0.044 : 0.072) + (isHawksbill ? 0.068 : 0.058) * Math.sin(t * Math.PI * 0.72);
      }
      const t = (u - 0.54) / 0.46;
      return 0.102 - 0.012 * Math.sin(t * Math.PI) + 0.018 * t;
    },
    superPower: (u) => (u < 0.45 ? 2.25 : 2.0),
    spineCurveY: (u) => {
      // Gentle proud upward neck lift + hooked downward raptor beak tip for Hawksbill!
      const neckLift = 0.052 * (1 - u);
      const hookDrop = isHawksbill && u < 0.18 ? -0.032 * Math.pow(1 - u / 0.18, 1.8) : 0;
      return neckLift + hookDrop;
    },
    mouthIndent: {
      uMax: 0.24,
      depth: 0.016,
      yOffset: -0.022,
    },
  });

  const headMesh = new THREE.Mesh(headGeo, skinMatObj.material);
  headMesh.position.set(headLength * 0.40, 0.01, 0);
  headPivot.add(headMesh);

  // Subtle keratinized hooked beak crest for Hawksbill Sea Turtle
  if (isHawksbill) {
    const beakPts = [
      new THREE.Vector3(headLength * 0.76, 0.06, 0),
      new THREE.Vector3(headLength * 0.90, 0.048, 0),
      new THREE.Vector3(headLength * 0.98, 0.012, 0),
    ];
    const beakGeo = createTaperedTubeGeometry(beakPts, (t) => lerp(0.032, 0.008, t), 12, 10, true);
    const beakMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#d97706'),
      roughness: 0.28,
      metalness: 0.06,
      clearcoat: 0.75,
    });
    const beakMesh = new THREE.Mesh(beakGeo, beakMat);
    headPivot.add(beakMesh);
  }

  // Paired Anatomical 3D Sea Turtle Eyes perched on upper cheeks
  const eyePair = createAnatomicalEyePair({
    x: headLength * 0.64,
    y: 0.088,
    z: isHawksbill ? 0.082 : 0.094,
    radius: 0.038,
    irisColor: species.traits?.eyeColor ?? (isHawksbill ? '#fef3c7' : '#d1fae5'),
    yawOffset: 0.34,
  });
  headPivot.add(eyePair);

  // 4. Paired Long Hydrofoil Front Wing-Flippers mounted on shoulder pivots!
  const buildFrontFlipper = (side: 'left' | 'right'): THREE.Group => {
    const sideSign = side === 'left' ? 1 : -1;
    const pivot = new THREE.Group();
    pivot.name = `turtle-front-flipper-${side}`;
    pivot.position.set(0.32, -0.05, sideSign * 0.33);

    const wingGeo = createWingSurfaceGeometry({
      mode: side === 'left' ? 'single-left' : 'single-right',
      halfSpan: isHawksbill ? 0.74 : 0.78,
      segmentsSpan: 24,
      segmentsChord: 18,
      // Classic sea-turtle sickle hydrofoil: sweeps gracefully outward & backward!
      leadingEdgeX: (s) => 0.14 - 0.16 * Math.pow(s, 1.45) - 0.18 * Math.pow(s, 2.4),
      trailingEdgeX: (s) =>
        -0.16 - 0.14 * Math.sin(s * Math.PI * 0.72) - 0.08 * Math.pow(s, 1.8) + 0.13 * Math.pow(s, 2.2),
      thickness: (s) => lerp(0.044, 0.007, Math.pow(s, 0.78)),
      camberY: (s, c) =>
        0.028 * Math.sin(c * Math.PI) * (1 - 0.4 * s) - 0.055 * Math.pow(s, 1.6),
    });

    const wingMesh = new THREE.Mesh(wingGeo, flipperMatObj.material);
    pivot.add(wingMesh);
    return pivot;
  };

  const leftFrontFlipper = buildFrontFlipper('left');
  const rightFrontFlipper = buildFrontFlipper('right');
  bodyRig.add(leftFrontFlipper);
  bodyRig.add(rightFrontFlipper);

  // 5. Paired Sculpted Rear Steering Flippers + Cute Tapered Tail
  const buildRearFlipper = (side: 'left' | 'right'): THREE.Group => {
    const sideSign = side === 'left' ? 1 : -1;
    const pivot = new THREE.Group();
    pivot.name = `turtle-rear-flipper-${side}`;
    pivot.position.set(-0.52, -0.08, sideSign * 0.19);
    // Angle rear steering paddles naturally backward
    pivot.rotation.y = sideSign * -0.78;

    const rearGeo = createWingSurfaceGeometry({
      mode: side === 'left' ? 'single-left' : 'single-right',
      halfSpan: 0.34,
      segmentsSpan: 14,
      segmentsChord: 12,
      leadingEdgeX: (s) => 0.09 - 0.06 * s - 0.05 * s * s,
      trailingEdgeX: (s) => -0.10 - 0.08 * Math.sin(s * Math.PI * 0.75) + 0.08 * s * s,
      thickness: (s) => lerp(0.026, 0.005, Math.pow(s, 0.8)),
      camberY: (s, c) => 0.012 * Math.sin(c * Math.PI) - 0.02 * s,
    });

    const rearMesh = new THREE.Mesh(rearGeo, flipperMatObj.material);
    pivot.add(rearMesh);
    return pivot;
  };

  const leftRearFlipper = buildRearFlipper('left');
  const rightRearFlipper = buildRearFlipper('right');
  bodyRig.add(leftRearFlipper);
  bodyRig.add(rightRearFlipper);

  // Tiny sculpted tail behind posterior shell margin
  const tailPts = [
    new THREE.Vector3(-0.58, -0.075, 0),
    new THREE.Vector3(-0.68, -0.09, 0),
    new THREE.Vector3(-0.78, -0.085, 0),
  ];
  const tailGeo = createTaperedTubeGeometry(tailPts, (t) => lerp(0.036, 0.007, t), 10, 10, true);
  const tailMesh = new THREE.Mesh(tailGeo, skinMatObj.material);
  bodyRig.add(tailMesh);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 1.0 });
    }

    // Authentic underwater figure-eight sea-turtle wingbeat!
    // Power downstroke sweeps down & slightly forward with nose-down feathering;
    // Recovery upstroke lifts smoothly with feathered leading edge.
    const strokePhase = params.phase * 0.72;
    const flapWave = Math.sin(strokePhase);
    const sweepWave = Math.cos(strokePhase);
    const featherWave = Math.cos(strokePhase - 0.32);
    const scareAmp = 1 + params.scaredLevel * 0.35;
    const turnBias = clamp(params.turnBend, -1, 1);

    // Left (+Z): +rotation.x flaps down (-Y), -rotation.x flaps up (+Y)
    // Right (-Z): -rotation.x flaps down (-Y), +rotation.x flaps up (+Y)
    const flapAngle = (flapWave * 0.56 - 0.06) * scareAmp;
    const sweepAngle = (sweepWave * 0.34 - 0.14) * scareAmp;
    const featherAngle = featherWave * 0.32;

    leftFrontFlipper.rotation.x = flapAngle * (1 - turnBias * 0.16);
    leftFrontFlipper.rotation.y = sweepAngle + turnBias * 0.12;
    leftFrontFlipper.rotation.z = -featherAngle;

    rightFrontFlipper.rotation.x = -flapAngle * (1 + turnBias * 0.16);
    rightFrontFlipper.rotation.y = -sweepAngle + turnBias * 0.12;
    rightFrontFlipper.rotation.z = -featherAngle;

    // Rear flippers gently rudder-steer with turnBend + subtle trailing wave
    const rearTrim = Math.sin(strokePhase - 1.1) * 0.14;
    leftRearFlipper.rotation.x = rearTrim + turnBias * 0.18;
    leftRearFlipper.rotation.y = -0.78 + turnBias * 0.22;
    rightRearFlipper.rotation.x = -rearTrim + turnBias * 0.18;
    rightRearFlipper.rotation.y = 0.78 + turnBias * 0.22;

    // Serene neck/head glide nod & gentle turn look-ahead
    headPivot.rotation.z = Math.sin(strokePhase - 0.4) * 0.055;
    headPivot.rotation.y = clamp(turnBias * 0.22, -0.26, 0.26);

    // Subtle ocean-glider pitch & heave synchronized with downstroke lift
    bodyRig.position.y = Math.sin(strokePhase - 0.65) * 0.045;
    bodyRig.rotation.z = Math.sin(strokePhase - 0.25) * 0.06;
    bodyRig.rotation.x = clamp(-turnBias * 0.14, -0.2, 0.2);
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

// ============================================================================
// 3. SEAHORSE & SEADRAGON BUILDER (`sea-horse` Hero + `dwarf-seahorse`, `leafy-seadragon`, `ruby-seadragon`)
// ============================================================================

/**
 * Creates a sculpted 3D floating kelp-leaf frond on a delicate stalk for Leafy Seadragon.
 */
function createSeadragonKelpFrondGeometry(opts: {
  stalkLength: number;
  leafLength: number;
  leafWidth: number;
  curl: number;
  seed: number;
}): THREE.BufferGeometry {
  const { stalkLength, leafLength, leafWidth, curl, seed } = opts;
  const parts: THREE.BufferGeometry[] = [];

  // Slender branching stalk
  const stalkPts = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-stalkLength * 0.25, stalkLength * 0.55, Math.sin(seed) * 0.02),
    new THREE.Vector3(-stalkLength * 0.45, stalkLength, Math.cos(seed) * 0.03),
  ];
  parts.push(createTaperedTubeGeometry(stalkPts, (t) => lerp(0.012, 0.006, t), 8, 6, true));

  // Twin ruffled undulating kelp-leaf blades branching off the stalk apex
  for (const lobe of [-1, 1] as const) {
    const rootCurve: [number, number, number][] = [];
    const outerCurve: [number, number, number][] = [];
    const steps = 8;
    const base = stalkPts[2];

    for (let i = 0; i <= steps; i++) {
      const v = i / steps;
      const dx = -v * leafLength * (0.85 + 0.15 * lobe);
      const dy = v * leafLength * 0.42 + Math.sin(v * Math.PI * 2 + seed) * 0.035 * v;
      const dz = lobe * (0.01 + v * leafWidth * 0.22) + Math.sin(v * Math.PI + seed) * curl;

      const rx = base.x + dx;
      const ry = base.y + dy;
      const rz = base.z + dz;

      // Lobed ruffled outer kelp margin
      const bladeW =
        leafWidth *
        Math.sin(Math.pow(v, 0.7) * Math.PI) *
        (0.76 + 0.34 * Math.sin(v * Math.PI * 3.5 + seed));
      const ox = rx - 0.02 * lobe;
      const oy = ry + bladeW * (0.68 * lobe);
      const oz = rz + bladeW * 0.62 * (lobe > 0 ? 1 : -0.8);

      rootCurve.push([rx, ry, rz]);
      outerCurve.push([ox, oy, oz]);
    }

    const bladeGeo = createCurvedFinGeometry({
      rootCurve,
      outerCurve,
      subdivisionsU: 5,
      subdivisionsV: 12,
      baseThickness: 0.006,
      tipThickness: 0.0015,
      flexWeight: 1.0,
    });
    parts.push(bladeGeo);
  }

  return mergeBufferGeometries(parts, true);
}

/**
 * Builds the horizontal-arched Seadragon variants (`leafy-seadragon`, `ruby-seadragon`).
 */
function buildSeadragonVariant(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const isRuby =
    species.id === 'ruby-seadragon' || species.traits?.headStyle === 'ruby-dragon';

  const root = new THREE.Group();
  root.name = `seadragon-${species.id}`;

  const bodyRig = new THREE.Group();
  const baseYOffset = isRuby ? -0.02 : -0.15;
  bodyRig.position.y = baseYOffset;
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // Graceful horizontal double-arched dragon spine (snout at +0.96 -> tail tip at -0.98)
  const spinePts = isRuby
    ? [
        new THREE.Vector3(0.56, 0.14, 0),
        new THREE.Vector3(0.36, 0.02, 0),
        new THREE.Vector3(0.10, 0.24, 0),
        new THREE.Vector3(-0.18, 0.12, 0),
        new THREE.Vector3(-0.48, -0.08, 0),
        new THREE.Vector3(-0.76, -0.22, 0),
        new THREE.Vector3(-0.92, -0.34, 0),
        new THREE.Vector3(-0.84, -0.44, 0),
      ]
    : [
        new THREE.Vector3(0.52, 0.16, 0),
        new THREE.Vector3(0.34, -0.02, 0),
        new THREE.Vector3(0.10, 0.22, 0),
        new THREE.Vector3(-0.18, 0.16, 0),
        new THREE.Vector3(-0.46, -0.02, 0),
        new THREE.Vector3(-0.74, -0.10, 0),
        new THREE.Vector3(-0.98, -0.02, 0),
      ];

  const radiusFn = (t: number): number => {
    // Slender neck -> arched armored trunk hump -> tapering prehensile dragon tail
    const neckDip = 1 - 0.34 * Math.exp(-Math.pow((t - 0.12) / 0.10, 2));
    const torsoSwell = 0.095 * Math.exp(-Math.pow((t - 0.36) / 0.22, 2));
    const baseTaper = lerp(0.068, 0.012, Math.pow(t, 0.85));
    return Math.max(0.01, (baseTaper + torsoSwell) * neckDip);
  };

  const trunkGeo = createTaperedTubeGeometry(spinePts, radiusFn, 56, 10, true);

  // Sculpt 14 raised bony armored trunk rings + dorsal spines along the dragon arch
  const curve = new THREE.CatmullRomCurve3(spinePts, false, 'centripetal');
  const ringCount = 14;
  const frames = sampleCurveFrames(curve, 56, new THREE.Vector3(0, 1, 0));
  const armorParts: THREE.BufferGeometry[] = [trunkGeo];

  for (let i = 0; i < ringCount; i++) {
    const t = lerp(0.12, 0.78, i / (ringCount - 1));
    const fi = Math.min(frames.points.length - 1, Math.round(t * 56));
    const pt = frames.points[fi];
    const T = frames.tangents[fi];
    const N = frames.normals[fi];
    const B = frames.binormals[fi];
    const r = radiusFn(t);

    const basis = new THREE.Matrix4().makeBasis(N, B, T);
    const ringGeo = new THREE.TorusGeometry(r * 0.98, r * 0.16, 6, 10);
    ringGeo.scale(1.06, 0.92, 0.65);
    ringGeo.applyMatrix4(basis);
    ringGeo.translate(pt.x, pt.y, pt.z);
    ensureUnderwaterAttributes(ringGeo, () => t, () => 0);
    armorParts.push(ringGeo);

    // Delicate dorsal bony spine nub on upper arch
    if (i % 2 === 0 && t < 0.68) {
      const spineH = r * (isRuby ? 0.85 : 0.75);
      const cone = new THREE.ConeGeometry(r * 0.22, spineH, 5);
      cone.translate(pt.x, pt.y + r * 0.9 + spineH * 0.35, pt.z);
      ensureUnderwaterAttributes(cone, () => t, () => 0);
      armorParts.push(cone);
    }
  }

  // Sculpted angular dragon head + long slender tubular pipe-snout
  const headGeo = createLoftedBodyGeometry({
    length: 0.30,
    segmentsLength: 18,
    segmentsRadial: 14,
    dorsalY: (u) => 0.068 * Math.sin(Math.pow(u, 0.7) * Math.PI) + 0.022,
    ventralY: (u) => 0.056 * Math.sin(Math.pow(u, 0.7) * Math.PI) + 0.018,
    halfWidthZ: (u) => 0.052 * Math.sin(Math.pow(u, 0.75) * Math.PI) + 0.014,
    superPower: () => 2.2,
  });
  headGeo.rotateZ(-0.22);
  headGeo.translate(0.58, 0.18, 0);
  ensureUnderwaterAttributes(headGeo, () => 0.06, () => 0);
  armorParts.push(headGeo);

  // Elongated pipefish/seadragon tubular snout (+X) with tiny flared mouth tip
  const snoutPts = [
    new THREE.Vector3(0.66, 0.16, 0),
    new THREE.Vector3(0.82, 0.13, 0),
    new THREE.Vector3(0.96, 0.11, 0),
  ];
  const snoutGeo = createTaperedTubeGeometry(
    snoutPts,
    (t) => lerp(0.032, 0.018, t) + (t > 0.84 ? 0.009 * Math.sin(((t - 0.84) / 0.16) * Math.PI) : 0),
    14,
    10,
    true,
  );
  ensureUnderwaterAttributes(snoutGeo, () => 0.02, () => 0);
  armorParts.push(snoutGeo);

  // Bony brow crest spikes atop head
  for (let c = 0; c < 3; c++) {
    const spike = new THREE.ConeGeometry(0.014, 0.075 - c * 0.012, 5);
    spike.rotateZ(0.28 + c * 0.25);
    spike.translate(0.58 - c * 0.04, 0.27 - c * 0.01, 0);
    ensureUnderwaterAttributes(spike, () => 0.04, () => 0);
    armorParts.push(spike);
  }

  const mergedBodyGeo = mergeBufferGeometries(armorParts, true);
  const bodyMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'seahorse',
    isFin: false,
    bodyLength: 1.95,
    swimAmp: 0.055,
    roughness: isRuby ? 0.20 : 0.28,
    metalness: isRuby ? 0.18 : 0.08,
    clearcoat: 0.86,
    bumpScale: 0.036,
    rimColor: isRuby ? '#fda4af' : '#d9f99d',
    rimStrength: 0.65,
    sssColor: isRuby ? '#fb7185' : '#84cc16',
    sssStrength: 0.28,
    emissiveIntensity: isRuby ? 1.5 : 0.9,
  });
  liveUniforms.push(bodyMatObj.uniforms);

  const bodyMesh = new THREE.Mesh(mergedBodyGeo, bodyMatObj.material);
  bodyRig.add(bodyMesh);

  // Paired Anatomical Eyes
  const eyePair = createAnatomicalEyePair({
    x: 0.61,
    y: 0.20,
    z: 0.052,
    radius: 0.028,
    irisColor: species.traits?.eyeColor ?? '#fef08a',
    yawOffset: 0.25,
  });
  bodyRig.add(eyePair);

  // Translucent fluttering dorsal & pectoral fins
  const finMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'seahorse',
    isFin: true,
    bodyLength: 1.95,
    swimAmp: 0.055,
    opacity: 0.72,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    rimColor: isRuby ? '#fda4af' : '#bef264',
    rimStrength: 0.7,
    sssColor: isRuby ? '#fb7185' : '#84cc16',
    sssStrength: 0.75,
  });
  liveUniforms.push(finMatObj.uniforms);

  const dorsalFinGeo = createCurvedFinGeometry({
    rootCurve: [
      [0.24, 0.28, 0],
      [0.10, 0.34, 0],
      [-0.08, 0.28, 0],
    ],
    outerCurve: [
      [0.26, 0.44, 0],
      [0.10, 0.50, 0],
      [-0.12, 0.43, 0],
    ],
    subdivisionsU: 6,
    subdivisionsV: 14,
    baseThickness: 0.006,
    tipThickness: 0.0014,
  });
  const dorsalFinMesh = new THREE.Mesh(dorsalFinGeo, finMatObj.material);
  bodyRig.add(dorsalFinMesh);

  const pecPivots: { pivot: THREE.Group; sideSign: 1 | -1 }[] = [];
  for (const sideSign of [1, -1] as const) {
    const piv = new THREE.Group();
    piv.position.set(0.42, 0.08, sideSign * 0.048);
    const pGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.02, 0.03, 0],
        [-0.02, -0.02, 0],
      ],
      outerCurve: [
        [-0.02, 0.09, sideSign * 0.14],
        [-0.08, -0.06, sideSign * 0.13],
      ],
      subdivisionsU: 5,
      subdivisionsV: 8,
      baseThickness: 0.005,
      tipThickness: 0.0012,
      sideSign,
    });
    piv.add(new THREE.Mesh(pGeo, finMatObj.material));
    bodyRig.add(piv);
    pecPivots.push({ pivot: piv, sideSign });
  }

  // Lush Floating 3D Kelp-Leaf Fronds for Leafy Seadragon!
  const frondPivots: { pivot: THREE.Group; phase: number; baseRotZ: number; baseRotX: number }[] = [];
  if (!isRuby) {
    const frondMatObj = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode: 'seahorse',
      isFin: true,
      useSpeciesTexture: false,
      bodyLength: 1.95,
      swimAmp: 0.04,
      color: '#84cc16',
      opacity: 0.88,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      roughness: 0.34,
      clearcoat: 0.45,
      rimColor: '#fef08a',
      rimStrength: 0.72,
      sssColor: '#34d399',
      sssStrength: 0.85,
    });
    liveUniforms.push(frondMatObj.uniforms);

    const frondPlacements: {
      pos: [number, number, number];
      rot: [number, number, number];
      scale: number;
    }[] = [
      // Crown & neck fronds
      { pos: [0.54, 0.26, 0.0], rot: [0.05, 0.1, -0.35], scale: 0.85 },
      { pos: [0.38, 0.04, 0.06], rot: [0.55, 0.2, -0.25], scale: 0.92 },
      { pos: [0.38, 0.04, -0.06], rot: [-0.55, -0.2, -0.25], scale: 0.92 },
      // Tall dorsal kelp plumes
      { pos: [0.16, 0.34, 0.05], rot: [0.32, 0.15, -0.18], scale: 1.25 },
      { pos: [0.16, 0.34, -0.05], rot: [-0.32, -0.15, -0.18], scale: 1.25 },
      { pos: [-0.08, 0.28, 0.06], rot: [0.42, 0.2, -0.24], scale: 1.2 },
      { pos: [-0.08, 0.28, -0.06], rot: [-0.42, -0.2, -0.24], scale: 1.2 },
      // Hanging ventral belly fronds
      { pos: [0.08, 0.04, 0.07], rot: [2.5, 0.15, 0.22], scale: 1.15 },
      { pos: [0.08, 0.04, -0.07], rot: [-2.5, -0.15, 0.22], scale: 1.15 },
      { pos: [-0.24, 0.02, 0.05], rot: [2.6, 0.1, 0.35], scale: 1.05 },
      { pos: [-0.24, 0.02, -0.05], rot: [-2.6, -0.1, 0.35], scale: 1.05 },
      // Flowing tail plumes
      { pos: [-0.48, 0.04, 0.04], rot: [0.45, 0.2, -0.4], scale: 1.0 },
      { pos: [-0.48, 0.04, -0.04], rot: [-0.45, -0.2, -0.4], scale: 1.0 },
      { pos: [-0.74, -0.04, 0.0], rot: [0.1, 0.0, -0.55], scale: 0.9 },
    ];

    frondPlacements.forEach((fp, idx) => {
      const fGeo = createSeadragonKelpFrondGeometry({
        stalkLength: 0.14 * fp.scale,
        leafLength: 0.24 * fp.scale,
        leafWidth: 0.11 * fp.scale,
        curl: 0.03 * (idx % 2 === 0 ? 1 : -1),
        seed: idx * 1.9,
      });
      const piv = new THREE.Group();
      piv.position.set(fp.pos[0], fp.pos[1], fp.pos[2]);
      piv.rotation.set(fp.rot[0], fp.rot[1], fp.rot[2]);
      piv.add(new THREE.Mesh(fGeo, frondMatObj.material));
      bodyRig.add(piv);
      frondPivots.push({
        pivot: piv,
        phase: idx * 0.73,
        baseRotZ: fp.rot[2],
        baseRotX: fp.rot[0],
      });
    });
  }

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.9 });
    }

    bodyRig.position.y = baseYOffset + Math.sin(params.timeSec * 1.55) * 0.04;
    bodyRig.rotation.z = Math.sin(params.timeSec * 1.1) * 0.045;
    // Keep non-shader anatomical eyes locked to GPU body vertical bob
    const gpuBobY =
      Math.sin(params.phase * 0.9) * 0.055 * (1 + params.scaredLevel * 0.58) * 0.24;
    eyePair.position.y = gpuBobY;

    // Rapid delicate pectoral shimmer
    const flutter = Math.sin(params.phase * 4.5 + params.timeSec * 8.0) * 0.34;
    for (const p of pecPivots) {
      p.pivot.rotation.y = p.sideSign * (0.2 + flutter);
    }

    // Lush swaying kelp fronds drifting in the ocean current
    for (const f of frondPivots) {
      f.pivot.rotation.z = f.baseRotZ + Math.sin(params.timeSec * 1.9 + f.phase) * 0.18;
      f.pivot.rotation.x = f.baseRotX + Math.cos(params.timeSec * 1.45 + f.phase * 1.3) * 0.14;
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

export const buildSeahorse3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  if (
    species.id === 'leafy-seadragon' ||
    species.id === 'ruby-seadragon' ||
    species.traits?.headStyle === 'leafy' ||
    species.traits?.headStyle === 'ruby-dragon'
  ) {
    return buildSeadragonVariant(species, textures);
  }

  const isDwarf = species.id === 'dwarf-seahorse';

  const root = new THREE.Group();
  root.name = `seahorse-${species.id}`;

  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // 1. Sculpted 3D S-Curved Vertical Armored Spine + Tightly Coiled Spiral Prehensile Tail!
  // Total vertical span: y ∈ [-0.94, +0.98] ≈ 1.92 units centered cleanly around (0, 0, 0)!
  const spinePts: THREE.Vector3[] = [
    // Upper nape curving smoothly behind head
    new THREE.Vector3(0.08, 0.64, 0),
    new THREE.Vector3(-0.07, 0.50, 0),
    // Graceful backward-curving neck arch
    new THREE.Vector3(-0.14, 0.32, 0),
    // Protruding curved chest & belly trunk
    new THREE.Vector3(0.01, 0.10, 0),
    new THREE.Vector3(0.06, -0.14, 0),
    // Tapering lower trunk curving rearward before tail coil
    new THREE.Vector3(-0.05, -0.38, 0),
    new THREE.Vector3(-0.16, -0.60, 0),
    // Tightly coiled spiral prehensile tail curling gracefully forward (+X) at bottom!
    new THREE.Vector3(-0.11, -0.82, 0),
    new THREE.Vector3(0.07, -0.92, 0),
    new THREE.Vector3(0.24, -0.85, 0),
    new THREE.Vector3(0.27, -0.68, 0),
    new THREE.Vector3(0.16, -0.59, 0),
    new THREE.Vector3(0.05, -0.66, 0),
    new THREE.Vector3(0.07, -0.76, 0),
  ];

  const trunkRadiusFn = (t: number): number => {
    // Slender arched neck (t≈0.08..0.18), deep bulbous armored chest/belly (t≈0.22..0.46),
    // tapering cleanly along coiled prehensile tail (t≈0.50..1.0)!
    const neckPinch = 1 - 0.32 * Math.exp(-Math.pow((t - 0.13) / 0.08, 2));
    const bellySwell = (isDwarf ? 0.145 : 0.125) * Math.exp(-Math.pow((t - 0.34) / 0.15, 2));
    const baseTaper = lerp(0.105, 0.014, Math.pow(t, 0.78));
    return Math.max(0.012, (baseTaper + bellySwell) * neckPinch);
  };

  // Octagonal/10-sided armored cross-section along the full S-curve & spiral tail
  const spineGeo = createTaperedTubeGeometry(spinePts, trunkRadiusFn, 72, 10, true);
  // Subtle lateral compression along Z + pronounced ventral belly ridge on trunk!
  const spPos = spineGeo.getAttribute('position');
  const spT = spineGeo.getAttribute('aSpineT');
  for (let i = 0; i < spPos.count; i++) {
    const t = spT.getX(i);
    const x = spPos.getX(i);
    const z = spPos.getZ(i);
    // Laterally compress armored trunk (~0.76 Z) while keeping spiral tail smoothly cylindrical
    const zComp = lerp(0.76, 0.94, smoothstep(0.45, 0.72, t));
    spPos.setZ(i, z * zComp);
    // Subtle sharp forward belly keel prominence along mid-trunk
    if (t > 0.18 && t < 0.48 && x > 0.02) {
      const bellyMask = Math.sin(((t - 0.18) / 0.30) * Math.PI);
      spPos.setX(i, x + 0.042 * bellyMask * smoothstep(0.02, 0.16, x));
    }
  }
  spPos.needsUpdate = true;
  spineGeo.computeVertexNormals();
  sanitizeBufferGeometry(spineGeo);

  // 2. Sculpt 12 Raised Bony Trunk Armor Rings + Delicate Spiny Dorsal Ridges!
  const spineCurve = new THREE.CatmullRomCurve3(spinePts, false, 'centripetal');
  const frames = sampleCurveFrames(spineCurve, 72, new THREE.Vector3(1, 0, 0));
  const armorParts: THREE.BufferGeometry[] = [spineGeo];

  const armorRingCount = 12;
  for (let k = 0; k < armorRingCount; k++) {
    const t = lerp(0.14, 0.64, k / (armorRingCount - 1));
    const fi = Math.min(frames.points.length - 1, Math.round(t * 72));
    const pt = frames.points[fi];
    const T = frames.tangents[fi];
    const N = frames.normals[fi];
    const B = frames.binormals[fi];
    const r = trunkRadiusFn(t);
    const zComp = lerp(0.76, 0.94, smoothstep(0.45, 0.72, t));

    // Raised beveled octagonal bony ring collar wrapping the chest & belly
    const basis = new THREE.Matrix4().makeBasis(N, B, T);
    const collar = new THREE.TorusGeometry(r * 0.98, r * 0.155, 6, 10);
    collar.scale(1.06, zComp * 1.04, 0.56);
    collar.applyMatrix4(basis);
    collar.translate(pt.x, pt.y, pt.z);
    ensureUnderwaterAttributes(collar, () => t, () => 0);
    armorParts.push(collar);

    // Delicate pointed dorsal spine ridge nub along the back (-X) of each armor ring
    const spineH = r * (0.48 + 0.24 * Math.sin((k / (armorRingCount - 1)) * Math.PI));
    const dorsalSpike = new THREE.ConeGeometry(r * 0.18, spineH, 5);
    dorsalSpike.rotateZ(Math.PI * 0.52); // Point backward (-X) from dorsal spine ridge
    dorsalSpike.translate(pt.x - r * 0.92 - spineH * 0.28, pt.y, pt.z);
    ensureUnderwaterAttributes(dorsalSpike, () => t, () => 0);
    armorParts.push(dorsalSpike);

    // Paired lateral dermal armor tubercles on ±Z flanks of upper trunk rings
    if (k < 9) {
      for (const side of [-1, 1] as const) {
        const nub = new THREE.ConeGeometry(r * 0.13, r * 0.30, 5);
        nub.rotateX(side * Math.PI * 0.5);
        nub.translate(pt.x, pt.y, side * (r * zComp * 0.96 + r * 0.12));
        ensureUnderwaterAttributes(nub, () => t, () => 0);
        armorParts.push(nub);
      }
    }
  }

  // 3. Sculpted Horse-Like Angled 3D Head + 5-Pointed Bony Coronet Crest + Elongated Tubular Snout!
  const headGeo = createLoftedBodyGeometry({
    length: 0.36,
    segmentsLength: 24,
    segmentsRadial: 18,
    // u = 0 is forehead/snout junction (+X), u = 1 is sculpted rear equine cheek/jaw (-X)
    dorsalY: (u) => 0.115 * Math.sin(Math.pow(u, 0.72) * Math.PI) + 0.036,
    ventralY: (u) => 0.112 * Math.sin(Math.pow(u, 0.85) * Math.PI) + 0.028,
    halfWidthZ: (u) => 0.095 * Math.sin(Math.pow(u, 0.76) * Math.PI) + 0.022,
    superPower: () => 2.15,
    operculumFlare: { u: 0.68, width: 0.18, amount: 0.018 },
  });
  // Angle horse-like head proudly forward-downward atop the arched neck
  headGeo.rotateZ(-0.28);
  headGeo.translate(0.16, 0.69, 0);
  ensureUnderwaterAttributes(headGeo, () => 0.05, () => 0);
  armorParts.push(headGeo);

  // Sculpted protruding jaw-throat crest beneath head
  const chinSpine = new THREE.ConeGeometry(0.035, 0.09, 6);
  chinSpine.rotateZ(-2.3);
  chinSpine.translate(0.18, 0.55, 0);
  ensureUnderwaterAttributes(chinSpine, () => 0.06, () => 0);
  armorParts.push(chinSpine);

  // 5-Pointed Bony Coronet Crown Crest atop head (y ≈ +0.83..+0.98)
  const coronetBase = new THREE.CylinderGeometry(0.058, 0.072, 0.065, 8);
  coronetBase.rotateZ(0.24);
  coronetBase.translate(0.07, 0.85, 0);
  ensureUnderwaterAttributes(coronetBase, () => 0.03, () => 0);
  armorParts.push(coronetBase);

  for (let p = 0; p < 5; p++) {
    const a = (p / 5) * Math.PI * 2 + 0.25;
    const isCenterBack = p === 2 || p === 3;
    const spireH = isCenterBack ? 0.115 : 0.092;
    const spire = new THREE.ConeGeometry(0.022, spireH, 5);
    const tiltX = Math.sin(a) * 0.32;
    const tiltZ = -Math.cos(a) * 0.34 + 0.22;
    spire.rotateX(tiltX);
    spire.rotateZ(tiltZ);
    spire.translate(
      0.06 + Math.cos(a) * 0.044,
      0.88 + spireH * 0.38,
      Math.sin(a) * 0.044,
    );
    ensureUnderwaterAttributes(spire, () => 0.02, () => 0);
    armorParts.push(spire);
  }

  // Elongated Tubular Snout tapering to a cute flared trumpet mouth (+X)
  const snoutLen = isDwarf ? 0.26 : 0.36;
  const snoutPts = [
    new THREE.Vector3(0.26, 0.68, 0),
    new THREE.Vector3(0.26 + snoutLen * 0.48, 0.635, 0),
    new THREE.Vector3(0.26 + snoutLen, 0.60, 0),
  ];
  const snoutGeo = createTaperedTubeGeometry(
    snoutPts,
    (t) => {
      const base = lerp(0.054, 0.026, Math.pow(t, 0.72));
      // Cute flared trumpet lip right at the very tip (t > 0.82)
      const trumpetFlare = t > 0.80 ? 0.015 * Math.sin(((t - 0.80) / 0.20) * Math.PI) : 0;
      return base + trumpetFlare;
    },
    18,
    12,
    true,
  );
  ensureUnderwaterAttributes(snoutGeo, () => 0.02, () => 0);
  armorParts.push(snoutGeo);

  // Dark tiny trumpet mouth opening recess at snout tip
  const mouthTipGeo = new THREE.TorusGeometry(0.028, 0.008, 8, 14);
  mouthTipGeo.rotateY(Math.PI * 0.5);
  mouthTipGeo.rotateZ(-0.18);
  mouthTipGeo.translate(0.26 + snoutLen + 0.004, 0.598, 0);
  ensureUnderwaterAttributes(mouthTipGeo, () => 0.01, () => 0);
  armorParts.push(mouthTipGeo);

  // Merge armored seahorse body + head + coronet + snout into one crisp sculpted mesh
  const bodyGeo = mergeBufferGeometries(armorParts, true);
  const bodyMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'seahorse',
    isFin: false,
    bodyLength: 1.95,
    swimAmp: 0.06,
    swimFreq: 4.2,
    roughness: 0.24,
    metalness: 0.10,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    bumpScale: 0.038,
    rimColor: isDwarf ? '#fef08a' : '#fda4af',
    rimStrength: 0.62,
    sssColor: isDwarf ? '#fbbf24' : '#fb7185',
    sssStrength: 0.30,
    emissiveIntensity: 0.85,
    causticsIntensity: 0.44,
  });
  liveUniforms.push(bodyMatObj.uniforms);

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMatObj.material);
  bodyMesh.name = 'seahorse-armored-body';
  bodyRig.add(bodyMesh);

  // 4. Protruding Sculpted Seahorse Eyes with bony brow turret sockets
  const eyePair = createAnatomicalEyePair({
    x: 0.21,
    y: 0.735,
    z: 0.098,
    radius: isDwarf ? 0.044 : 0.040,
    irisColor: species.traits?.eyeColor ?? '#fef08a',
    yawOffset: 0.30,
  });
  bodyRig.add(eyePair);

  // 5. Translucent Rapid-Fluttering Dorsal Fin & Paired Cheek Pectoral Fins!
  const finMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'seahorse',
    isFin: true,
    bodyLength: 1.95,
    swimAmp: 0.055,
    swimFreq: 4.6,
    opacity: 0.76,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.22,
    clearcoat: 0.68,
    rimColor: '#fef9c3',
    rimStrength: 0.72,
    sssColor: isDwarf ? '#fde047' : '#fda4af',
    sssStrength: 0.82,
  });
  liveUniforms.push(finMatObj.uniforms);

  // Fan-shaped translucent dorsal fin along mid-back (-X)
  const dorsalPivot = new THREE.Group();
  dorsalPivot.name = 'seahorse-dorsal-fin-pivot';
  dorsalPivot.position.set(-0.14, -0.02, 0);
  const dorsalGeo = createCurvedFinGeometry({
    rootCurve: [
      [0.01, 0.16, 0],
      [-0.01, 0.0, 0],
      [0.02, -0.15, 0],
    ],
    outerCurve: [
      [-0.22, 0.23, 0],
      [-0.31, 0.01, 0],
      [-0.20, -0.20, 0],
    ],
    subdivisionsU: 8,
    subdivisionsV: 16,
    baseThickness: 0.008,
    tipThickness: 0.0014,
    flexWeight: 1.0,
    sideSign: 0,
  });
  dorsalPivot.add(new THREE.Mesh(dorsalGeo, finMatObj.material));
  bodyRig.add(dorsalPivot);

  // Paired translucent cheek pectoral fins (little ear-like hummingbird wings behind gills!)
  const pecPivots: { pivot: THREE.Group; sideSign: 1 | -1 }[] = [];
  for (const sideSign of [1, -1] as const) {
    const piv = new THREE.Group();
    piv.name = sideSign > 0 ? 'seahorse-cheek-fin-left' : 'seahorse-cheek-fin-right';
    piv.position.set(0.04, 0.61, sideSign * 0.095);

    const pecGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.02, 0.045, 0],
        [-0.01, -0.045, 0],
      ],
      outerCurve: [
        [-0.08, 0.085, sideSign * 0.13],
        [-0.10, -0.085, sideSign * 0.11],
      ],
      subdivisionsU: 6,
      subdivisionsV: 10,
      baseThickness: 0.006,
      tipThickness: 0.0012,
      flexWeight: 1.0,
      sideSign,
    });
    piv.add(new THREE.Mesh(pecGeo, finMatObj.material));
    bodyRig.add(piv);
    pecPivots.push({ pivot: piv, sideSign });
  }

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.85 });
    }

    // Upright serene seahorse buoyancy hover + slight proud forward pitch when accelerating
    const hover = Math.sin(params.timeSec * 1.8 + params.phase * 0.4);
    bodyRig.position.y = hover * 0.042;
    bodyRig.rotation.z = -0.05 - clamp(params.speed * 0.04, 0, 0.14) + Math.sin(params.timeSec * 1.2) * 0.035;
    bodyRig.rotation.x = clamp(-params.turnBend * 0.14, -0.2, 0.2);

    // Keep anatomical eyes pixel-locked with the seahorse GPU shader's vertical buoyancy bob
    eyePair.position.y =
      Math.sin(params.phase * 0.9) * 0.06 * (1 + params.scaredLevel * 0.58) * 0.24;

    // Signature rapid hummingbird-like flutter on dorsal & cheek pectoral fins!
    const flutterFreq = 18.0 + params.speed * 8.0 + params.scaredLevel * 12.0;
    const dorsalWave = Math.sin(params.timeSec * flutterFreq);
    dorsalPivot.rotation.y = dorsalWave * 0.24;

    for (const p of pecPivots) {
      const pecWave = Math.sin(params.timeSec * (flutterFreq * 0.92) + p.sideSign * 0.6);
      p.pivot.rotation.y = p.sideSign * (0.18 + pecWave * 0.28);
      p.pivot.rotation.x = pecWave * 0.14;
    }
  };

  const dispose = () => {
    disposeInstanceResources(root);
  };

  return {
    group: root,
    species,
    hitRadiusScale: 1.08,
    update,
    dispose,
  };
};

// ============================================================================
// 4. OCTOPUS & UMBRELLA CEPHALOPOD BUILDER (`blue-ringed-octopus` Hero + `dumbo-octopus`, `vampire-squid`)
// ============================================================================

/**
 * Builds a fleshy scalloped 3D interbrachial web skirt / umbrella cloak spanning smoothly
 * between a cephalopod collar and 8 radiating arm splines.
 */
function createInterbrachialWebGeometry(opts: {
  armCurves: THREE.CatmullRomCurve3[];
  collarCenter: THREE.Vector3;
  collarRadius: number;
  webReachT: number;
  scallopDip: number;
  radialStepsPerSector?: number;
  rings?: number;
  isOpenCloak?: boolean;
}): THREE.BufferGeometry {
  const {
    armCurves,
    collarCenter,
    collarRadius,
    webReachT,
    scallopDip,
    radialStepsPerSector = 6,
    rings = 10,
  } = opts;

  const armCount = armCurves.length;
  const segR = armCount * radialStepsPerSector;
  const stride = segR + 1;
  const vertCount = (rings + 1) * stride;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const spineTs = new Float32Array(vertCount);
  const finFlexes = new Float32Array(vertCount);

  // Precompute arm angles around collar center for clean ordered perimeter bridging
  const armPointsAt = (armIdx: number, t: number): THREE.Vector3 => {
    const idx = ((armIdx % armCount) + armCount) % armCount;
    return armCurves[idx].getPoint(clamp(t, 0, 1));
  };

  for (let ri = 0; ri <= rings; ri++) {
    const s = ri / rings; // 0 = collar root, 1 = scalloped outer web margin
    const tArm = s * webReachT;

    for (let j = 0; j <= segR; j++) {
      const sectorF = (j % segR) / radialStepsPerSector;
      const sector = Math.floor(sectorF);
      const frac = sectorF - sector; // 0 at arm[sector], 1 at arm[sector+1]

      const p0 = armPointsAt(sector, tArm);
      const p1 = armPointsAt(sector + 1, tArm);
      const pEdge = new THREE.Vector3().lerpVectors(p0, p1, frac);

      // Scallop inward between adjacent arms so web drapes organically like living membrane
      const midWeight = Math.sin(frac * Math.PI);
      const tScalloped = Math.max(0, tArm * (1 - scallopDip * midWeight * s));
      const p0s = armPointsAt(sector, tScalloped);
      const p1s = armPointsAt(sector + 1, tScalloped);
      const pWeb = new THREE.Vector3().lerpVectors(p0s, p1s, frac);

      // Blend smoothly from circular collar rim (s=0) into scalloped inter-arm drape (s=1)
      const collarBlend = 1 - smoothstep(0, 0.25, s);
      if (collarBlend > 0.001) {
        const dir = pEdge.clone().sub(collarCenter);
        if (dir.lengthSq() > 1e-6) {
          dir.normalize().multiplyScalar(collarRadius);
          pWeb.lerp(collarCenter.clone().add(dir), collarBlend * 0.55);
        }
      }

      const idx = ri * stride + j;
      positions[idx * 3] = pWeb.x;
      positions[idx * 3 + 1] = pWeb.y;
      positions[idx * 3 + 2] = pWeb.z;

      uvs[idx * 2] = clamp(0.15 + tScalloped * 0.5, 0, 1);
      uvs[idx * 2 + 1] = clamp(0.28 + s * 0.42, 0, 1);

      spineTs[idx] = tScalloped;
      finFlexes[idx] = tScalloped;
    }
  }

  const indices: number[] = [];
  for (let ri = 0; ri < rings; ri++) {
    for (let j = 0; j < segR; j++) {
      const a = ri * stride + j;
      const b = (ri + 1) * stride + j;
      const c = (ri + 1) * stride + (j + 1);
      const d = ri * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aSpineT', new THREE.BufferAttribute(spineTs, 1));
  geo.setAttribute('aFinFlex', new THREE.BufferAttribute(finFlexes, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return sanitizeBufferGeometry(geo);
}

/**
 * Builds Dumbo Octopus (`dumbo-octopus`) and Vampire Squid (`vampire-squid`) umbrella cephalopod variants:
 * domed mantle + scalloped umbrella web cloak + cute flapping 3D ear fins + (for Vampire) glowing cyan arm-tip photophores!
 */
function buildUmbrellaOctopusVariant(
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance {
  const isVampire =
    species.id === 'vampire-squid' || species.traits?.headStyle === 'vampire';

  const root = new THREE.Group();
  root.name = `umbrella-octopus-${species.id}`;

  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // 1. Sculpted Domed Bell-Mantle (upright-tilted slightly forward toward +X, smoothly closed at both poles)
  const mantleGeo = createLoftedBodyGeometry({
    length: isVampire ? 0.96 : 0.86,
    segmentsLength: 36,
    segmentsRadial: 28,
    // u = 0 is rounded apical dome crown, u = 1 tapers smoothly to 0 tucked inside the umbrella web
    dorsalY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const dome = Math.pow(Math.sin(Math.pow(u, 0.62) * Math.PI), 0.56);
      const baseFull = 1 + 0.18 * smoothstep(0.35, 0.82, u) * (1 - smoothstep(0.84, 1.0, u));
      return (isVampire ? 0.36 : 0.42) * dome * baseFull;
    },
    ventralY: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const dome = Math.pow(Math.sin(Math.pow(u, 0.62) * Math.PI), 0.56);
      const baseFull = 1 + 0.18 * smoothstep(0.35, 0.82, u) * (1 - smoothstep(0.84, 1.0, u));
      return (isVampire ? 0.36 : 0.42) * dome * baseFull;
    },
    halfWidthZ: (u) => {
      if (u <= 0 || u >= 1) return 0;
      const dome = Math.pow(Math.sin(Math.pow(u, 0.62) * Math.PI), 0.56);
      const baseFull = 1 + 0.18 * smoothstep(0.35, 0.82, u) * (1 - smoothstep(0.84, 1.0, u));
      return (isVampire ? 0.35 : 0.42) * dome * baseFull;
    },
    superPower: () => 2.15,
  });
  // Rotate so dome rises upward (+Y) and gently tilts forward (+X)
  mantleGeo.rotateZ(Math.PI * 0.44);
  mantleGeo.translate(0.04, 0.32, 0);
  ensureUnderwaterAttributes(
    mantleGeo,
    (_x, y) => clamp((0.75 - y) / 1.1, 0.05, 0.9),
    () => 0,
  );

  const mantleMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: false,
    bodyLength: 1.6,
    swimAmp: 0.11,
    roughness: isVampire ? 0.42 : 0.24,
    metalness: 0.04,
    clearcoat: isVampire ? 0.58 : 0.88,
    opacity: isVampire ? 0.98 : 0.92,
    transparent: !isVampire,
    depthWrite: true,
    bumpScale: 0.025,
    rimColor: isVampire ? '#38bdf8' : '#fff1f2',
    rimStrength: isVampire ? 0.78 : 0.68,
    sssColor: isVampire ? '#e11d48' : '#fda4af',
    sssStrength: isVampire ? 0.32 : 0.56,
    emissiveIntensity: isVampire ? 1.15 : 0.0,
  });
  liveUniforms.push(mantleMatObj.uniforms);

  const mantleMesh = new THREE.Mesh(mantleGeo, mantleMatObj.material);
  bodyRig.add(mantleMesh);

  // 2. 8 Short Curving Arms + Lush Scalloped Umbrella Web Cloak
  // Ordered cyclically around the mantle base (starting off the -X/z=0 seam for smooth GPU waves!)
  const armCount = 8;
  const armCurves: THREE.CatmullRomCurve3[] = [];
  const armParts: THREE.BufferGeometry[] = [];
  const photophoreTips: THREE.Vector3[] = [];
  const collarCenter = new THREE.Vector3(0.0, -0.04, 0);
  const collarRadius = isVampire ? 0.30 : 0.34;
  const armLen = isVampire ? 0.90 : 0.68;

  for (let i = 0; i < armCount; i++) {
    // Offset by PI/8 so no arm lies on z = 0, x < 0
    const phi = ((i + 0.5) / armCount) * Math.PI * 2;
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);
    const pts: THREE.Vector3[] = [];
    const segs = 7;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const flareR =
        collarRadius +
        (isVampire ? 0.44 : 0.28) * Math.pow(t, 0.76) -
        (isVampire ? 0.08 : 0.14) * Math.pow(t, 2.2);
      const y = -0.02 - t * armLen + (isVampire ? 0.05 : 0.09) * Math.pow(t, 2.6);
      // Slight graceful rearward stream bias (-X)
      const backDrift = -0.14 * Math.pow(t, 1.4);
      pts.push(new THREE.Vector3(cosP * flareR + backDrift, y, sinP * flareR));
    }

    const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    armCurves.push(c);
    photophoreTips.push(pts[pts.length - 1].clone());

    const aGeo = createTaperedTubeGeometry(
      pts,
      (t) => lerp(isVampire ? 0.064 : 0.072, 0.012, Math.pow(t, 0.78)),
      22,
      9,
      true,
    );
    armParts.push(aGeo);
  }

  const webGeo = createInterbrachialWebGeometry({
    armCurves,
    collarCenter,
    collarRadius,
    webReachT: isVampire ? 0.86 : 0.76,
    scallopDip: isVampire ? 0.22 : 0.16,
    radialStepsPerSector: 6,
    rings: 12,
  });

  // Solid textured arm & web-cloak material driven by GPU octopus wave
  const cloakMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 1.6,
    swimAmp: isVampire ? 0.13 : 0.095,
    swimFreq: 3.6,
    color: textures.albedoMap ? '#ffffff' : isVampire ? '#881337' : '#fda4af',
    opacity: isVampire ? 0.96 : 0.88,
    transparent: !isVampire,
    depthWrite: true,
    side: THREE.DoubleSide,
    roughness: isVampire ? 0.45 : 0.26,
    clearcoat: isVampire ? 0.52 : 0.82,
    rimColor: isVampire ? '#38bdf8' : '#fff1f2',
    rimStrength: isVampire ? 0.85 : 0.72,
    sssColor: isVampire ? '#be123c' : '#fb7185',
    sssStrength: isVampire ? 0.42 : 0.65,
  });
  cloakMatObj.material.map = textures.albedoMap;
  cloakMatObj.material.bumpMap = textures.bumpMap;
  cloakMatObj.material.emissiveMap = textures.emissiveMap;
  cloakMatObj.material.emissive.set(textures.emissiveMap ? '#ffffff' : '#000000');
  cloakMatObj.material.emissiveIntensity = textures.emissiveMap ? 1.15 : 0;
  liveUniforms.push(cloakMatObj.uniforms);

  const armsMergedGeo = mergeBufferGeometries(armParts, true);
  bodyRig.add(new THREE.Mesh(armsMergedGeo, cloakMatObj.material));
  bodyRig.add(new THREE.Mesh(webGeo, cloakMatObj.material));

  // 3. Cute Flapping 3D Ear Fins mounted high on mantle sides!
  const earMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 1.6,
    swimAmp: 0.03,
    color: isVampire ? '#be123c' : '#fecdd3',
    opacity: isVampire ? 0.88 : 0.84,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.22,
    clearcoat: 0.8,
    rimColor: isVampire ? '#67e8f9' : '#ffffff',
    rimStrength: 0.78,
    sssColor: isVampire ? '#f43f5e' : '#fda4af',
    sssStrength: 0.85,
  });
  liveUniforms.push(earMatObj.uniforms);

  const earPivots: { pivot: THREE.Group; sideSign: 1 | -1 }[] = [];
  for (const sideSign of [1, -1] as const) {
    const piv = new THREE.Group();
    piv.name = sideSign > 0 ? 'ear-fin-left' : 'ear-fin-right';
    piv.position.set(isVampire ? -0.02 : 0.02, isVampire ? 0.54 : 0.42, sideSign * (isVampire ? 0.24 : 0.29));

    const earGeo = createWingSurfaceGeometry({
      mode: sideSign > 0 ? 'single-left' : 'single-right',
      halfSpan: isVampire ? 0.42 : 0.46,
      segmentsSpan: 16,
      segmentsChord: 14,
      // Adorable rounded Dumbo paddle ear (or sleek swept wing-ear for Vampire Squid)
      leadingEdgeX: (s) => (isVampire ? 0.14 - 0.12 * s : 0.14 * Math.sin(Math.pow(s, 0.5) * Math.PI * 0.72) + 0.06),
      trailingEdgeX: (s) => (isVampire ? -0.14 - 0.08 * s : -0.16 * Math.sin(Math.pow(s, 0.55) * Math.PI * 0.78) - 0.04),
      thickness: (s) => lerp(0.032, 0.008, Math.pow(s, 0.75)),
      camberY: (s, c) => 0.02 * Math.sin(c * Math.PI) + 0.04 * Math.sin(s * Math.PI * 0.7),
    });
    piv.add(new THREE.Mesh(earGeo, earMatObj.material));
    bodyRig.add(piv);
    earPivots.push({ pivot: piv, sideSign });
  }

  // 4. Expressive Eyes (piercing glowing ice-blue sapphire eyes for Vampire; cute glossy dark eyes for Dumbo)
  const eyePair = createAnatomicalEyePair({
    x: isVampire ? 0.26 : 0.30,
    y: isVampire ? 0.10 : 0.14,
    z: isVampire ? 0.22 : 0.24,
    radius: isVampire ? 0.072 : 0.066,
    irisColor: species.traits?.eyeColor ?? (isVampire ? '#38bdf8' : '#1e293b'),
    slitPupil: false,
    yawOffset: 0.42,
  });
  bodyRig.add(eyePair);

  // Cute tiny smiling siphon snout dimple for Dumbo
  if (!isVampire) {
    const siphonGeo = new THREE.TorusGeometry(0.034, 0.015, 8, 16);
    siphonGeo.rotateY(Math.PI * 0.5);
    const siphonMesh = new THREE.Mesh(siphonGeo, mantleMatObj.material);
    siphonMesh.position.set(0.35, 0.02, 0);
    bodyRig.add(siphonMesh);
  }

  // 5. Glowing Ice-Blue Bioluminescent Arm-Tip Photophores for Vampire Squid!
  let photophoreMat: THREE.MeshStandardMaterial | null = null;
  if (isVampire) {
    const photoParts: THREE.BufferGeometry[] = [];
    for (const tip of photophoreTips) {
      const orb = new THREE.SphereGeometry(0.026, 10, 8);
      orb.translate(tip.x, tip.y, tip.z);
      ensureUnderwaterAttributes(orb, () => 1.0, () => 1.0);
      photoParts.push(orb);
    }
    // Pair of glowing dorsal fin-base photophores
    for (const sideSign of [-1, 1] as const) {
      const finOrb = new THREE.SphereGeometry(0.030, 10, 8);
      finOrb.translate(-0.10, 0.62, sideSign * 0.20);
      ensureUnderwaterAttributes(finOrb, () => 0.15, () => 0.0);
      photoParts.push(finOrb);
    }
    const photoGeo = mergeBufferGeometries(photoParts, true);
    photophoreMat = createBioluminescentGlowMaterial('#38bdf8', 2.0);
    bodyRig.add(new THREE.Mesh(photoGeo, photophoreMat));
  }

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.72 });
    }

    // Adorable rhythmic flapping Dumbo/Vampire ear fins!
    const flapSpeed = isVampire ? 1.15 : 1.45;
    const flap = Math.sin(params.phase * flapSpeed) * (0.48 + params.scaredLevel * 0.22);
    const sweep = Math.cos(params.phase * flapSpeed) * 0.16;
    for (const e of earPivots) {
      e.pivot.rotation.x = e.sideSign * (flap - 0.14);
      e.pivot.rotation.y = e.sideSign * sweep;
      e.pivot.rotation.z = -sweep * 0.65;
    }

    // Buoyant bobbing glide
    bodyRig.position.y = Math.sin(params.phase * flapSpeed - 0.6) * 0.055;
    bodyRig.rotation.z = -0.06 - clamp(params.speed * 0.04, 0, 0.12);
    bodyRig.rotation.x = clamp(-params.turnBend * 0.16, -0.22, 0.22);
    // Keep eyes synchronized with GPU mantle breathing bob
    eyePair.position.y =
      Math.sin(params.phase * 0.8) * 0.11 * (1 + params.scaredLevel * 0.58) * 0.09;

    if (photophoreMat) {
      const darkBoost = params.lightMode ? 0.9 : 1.25;
      photophoreMat.emissiveIntensity =
        (1.65 + 0.5 * Math.sin(params.timeSec * 3.2) + params.scaredLevel * 1.4) * darkBoost;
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
}

export const buildOctopus3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  if (
    species.id === 'dumbo-octopus' ||
    species.id === 'vampire-squid' ||
    species.traits?.headStyle === 'dumbo-ears' ||
    species.traits?.headStyle === 'vampire'
  ) {
    return buildUmbrellaOctopusVariant(species, textures);
  }

  // Hero: Blue-Ringed Octopus (`blue-ringed-octopus`)
  const root = new THREE.Group();
  root.name = `octopus-${species.id}`;

  const bodyRig = new THREE.Group();
  // Center head + trailing 8-arm span cleanly around local origin
  bodyRig.position.x = 0.16;
  root.add(bodyRig);

  const liveUniforms: UnderwaterUniforms[] = [];

  // 1. Sculpted 3D Muscular Bulbous Mantle Head (crowned gently up/back at -X/+Y,
  // tapering smoothly to a rounded organic anterior face tucked seamlessly into the eye collar & arm web!)
  const evalMantleProfile = (u: number, peakSac: number, neckWaist: number, headBulge: number): number => {
    if (u <= 0 || u >= 1) return 0;
    // Smooth organic hemispherical rounding at both posterior mantle apex (u→0) and anterior face (u→1)
    const apexRound = Math.pow(Math.sin(clamp(u / 0.36, 0, 1) * Math.PI * 0.5), 0.60);
    const faceRound =
      u > 0.78
        ? Math.pow(Math.cos(((u - 0.78) / 0.22) * Math.PI * 0.5), 0.58)
        : 1.0;
    // Bulbous pear-shaped mantle sac (u ∈ [0, 0.64]) -> subtle neck constriction (u ≈ 0.66) -> rounded eye-head (u ≈ 0.78)
    const neckPinch = Math.exp(-Math.pow((u - 0.65) / 0.11, 2));
    const headMask = smoothstep(0.58, 0.78, u);
    const baseRadius = lerp(peakSac, headBulge, headMask) - (peakSac - neckWaist) * 0.52 * neckPinch;
    return Math.max(0, baseRadius * apexRound * faceRound);
  };

  const mantleGeo = createLoftedBodyGeometry({
    length: 0.98,
    segmentsLength: 48,
    segmentsRadial: 32,
    // u = 0 is rounded bulbous posterior-top dome sac, u = 1 is smoothly rounded anterior head tucking into arm web
    dorsalY: (u) => evalMantleProfile(u, 0.34, 0.21, 0.23),
    ventralY: (u) => evalMantleProfile(u, 0.29, 0.19, 0.20),
    halfWidthZ: (u) => evalMantleProfile(u, 0.32, 0.21, 0.22),
    superPower: () => 2.05,
    spineCurveY: (u) =>
      0.048 * Math.sin(u * Math.PI) - 0.055 * smoothstep(0.68, 1.0, u),
  });
  // Rotate so the bulbous mantle swells gracefully up & back (-X/+Y) while the smoothly rounded
  // anterior head curves naturally down into the eye collar & interbrachial arm web (+X)!
  mantleGeo.rotateY(Math.PI);
  mantleGeo.rotateZ(-0.52);
  mantleGeo.translate(0.08, 0.27, 0);

  // Set explicit aSpineT so mantle dome (near apex) breathes smoothly while anterior head/eye collar stays anchored
  ensureUnderwaterAttributes(
    mantleGeo,
    (x, y) => clamp(0.12 + smoothstep(0.55, -0.05, y) * 0.55 + smoothstep(-0.3, 0.42, x) * 0.24, 0.08, 0.92),
    () => 0,
  );

  // Sculpted fleshy organic supraorbital brow ridges arching above both eyes!
  const browParts: THREE.BufferGeometry[] = [mantleGeo];
  for (const sideSign of [1, -1] as const) {
    // Organic curved supraorbital brow ridge hugging the curved head right over each eye
    const browPts = [
      new THREE.Vector3(0.41, 0.145, sideSign * 0.155),
      new THREE.Vector3(0.32, 0.235, sideSign * 0.205),
      new THREE.Vector3(0.21, 0.185, sideSign * 0.195),
    ];
    const browGeo = createTaperedTubeGeometry(
      browPts,
      (t) => 0.034 * Math.sin(t * Math.PI) + 0.014,
      14,
      10,
      true,
    );
    ensureUnderwaterAttributes(browGeo, () => 0.94, () => 0);
    browParts.push(browGeo);
  }

  // Sculpted muscular siphon funnel tucked beneath the mantle neck collar
  const siphonPts = [
    new THREE.Vector3(0.16, 0.06, 0.15),
    new THREE.Vector3(0.04, 0.02, 0.22),
    new THREE.Vector3(-0.06, 0.01, 0.23),
  ];
  const siphonGeo = createTaperedTubeGeometry(siphonPts, (t) => lerp(0.054, 0.030, t), 10, 10, true);
  ensureUnderwaterAttributes(siphonGeo, () => 0.62, () => 0);
  browParts.push(siphonGeo);

  const headMantleGeo = mergeBufferGeometries(browParts, true);

  const mantleMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: false,
    bodyLength: 1.95,
    swimAmp: 0.12,
    swimFreq: 4.4,
    roughness: 0.28,
    metalness: 0.05,
    clearcoat: 0.84,
    clearcoatRoughness: 0.16,
    bumpScale: 0.032,
    rimColor: '#38bdf8',
    rimStrength: 0.62,
    sssColor: '#f59e0b',
    sssStrength: 0.26,
    emissiveIntensity: 1.45,
    causticsIntensity: 0.45,
  });
  liveUniforms.push(mantleMatObj.uniforms);

  const mantleMesh = new THREE.Mesh(headMantleGeo, mantleMatObj.material);
  mantleMesh.name = 'octopus-mantle-head';
  bodyRig.add(mantleMesh);

  // 2. Protruding Cephalopod Eyes with Authentic Horizontal Slit Pupils!
  const eyePair = createAnatomicalEyePair({
    x: 0.33,
    y: 0.15,
    z: 0.18,
    radius: 0.068,
    irisColor: '#f59e0b',
    slitPupil: true,
    yawOffset: 0.44,
  });
  // Rotate each eye +90° around local Z (applied before Euler Y yaw) so the slit pupil is HORIZONTAL!
  for (const child of eyePair.children) {
    child.rotation.z = Math.PI * 0.5;
  }
  bodyRig.add(eyePair);

  // 3. 8 Individually Sculpted Tapered 3D Arms Radiating in Full 3D (±Z and ±Y) + Interbrachial Web Skirt!
  // Arranged in 4 symmetric ±Z pairs so NO arm lies on the z = 0, x < 0 atan seam,
  // and rotating 360° shows rich sculptural depth across every axis!
  const collarCenter = new THREE.Vector3(0.24, -0.02, 0);
  const collarRadius = 0.21;

  interface ArmSpec {
    sideSign: 1 | -1;
    /** Base angle around the ventral-rear collar ring */
    ringAngle: number;
    length: number;
    spreadZ: number;
    archY: number;
    curlY: number;
    curlZ: number;
    curlBackX: number;
    baseRadius: number;
  }

  // Ordered cyclically around the collar perimeter so createInterbrachialWebGeometry bridges seamlessly!
  const armSpecs: ArmSpec[] = [
    // +Z side (front-upper -> mid-upper -> mid-lower -> rear-lower)
    { sideSign: 1, ringAngle: 0.38, length: 1.32, spreadZ: 0.42, archY: 0.10, curlY: 0.08, curlZ: 0.16, curlBackX: 0.06, baseRadius: 0.084 },
    { sideSign: 1, ringAngle: 1.15, length: 1.44, spreadZ: 0.64, archY: -0.04, curlY: -0.14, curlZ: -0.12, curlBackX: 0.0, baseRadius: 0.088 },
    { sideSign: 1, ringAngle: 1.95, length: 1.40, spreadZ: 0.50, archY: -0.24, curlY: 0.16, curlZ: 0.14, curlBackX: -0.04, baseRadius: 0.086 },
    { sideSign: 1, ringAngle: 2.75, length: 1.32, spreadZ: 0.22, archY: -0.34, curlY: -0.10, curlZ: -0.08, curlBackX: -0.08, baseRadius: 0.082 },
    // -Z side (mirror cyclic order: rear-lower -> mid-lower -> mid-upper -> front-upper)
    { sideSign: -1, ringAngle: 3.53, length: 1.32, spreadZ: 0.22, archY: -0.34, curlY: -0.10, curlZ: -0.08, curlBackX: -0.08, baseRadius: 0.082 },
    { sideSign: -1, ringAngle: 4.33, length: 1.40, spreadZ: 0.50, archY: -0.24, curlY: 0.16, curlZ: 0.14, curlBackX: -0.04, baseRadius: 0.086 },
    { sideSign: -1, ringAngle: 5.13, length: 1.44, spreadZ: 0.64, archY: -0.04, curlY: -0.14, curlZ: -0.12, curlBackX: 0.0, baseRadius: 0.088 },
    { sideSign: -1, ringAngle: 5.90, length: 1.32, spreadZ: 0.42, archY: 0.10, curlY: 0.08, curlZ: 0.16, curlBackX: 0.06, baseRadius: 0.084 },
  ];

  const armCurves: THREE.CatmullRomCurve3[] = [];
  const armParts: THREE.BufferGeometry[] = [];
  const suckerParts: THREE.BufferGeometry[] = [];

  for (let aIdx = 0; aIdx < armSpecs.length; aIdx++) {
    const spec = armSpecs[aIdx];
    const sgn = spec.sideSign;
    const startX = collarCenter.x + Math.cos(spec.ringAngle) * 0.16;
    const startY = collarCenter.y - 0.04 + Math.cos(spec.ringAngle) * 0.04;
    const startZ = Math.sin(spec.ringAngle) * 0.16;

    const pts: THREE.Vector3[] = [];
    const ctrlCount = 10;
    for (let k = 0; k <= ctrlCount; k++) {
      const t = k / ctrlCount;
      // Smooth sweeping rearward (-X) S-curve + playful curled octopus tentacle tip!
      const x =
        startX -
        spec.length * Math.pow(t, 0.96) +
        spec.curlBackX * Math.sin(t * Math.PI * 1.6) +
        0.10 * Math.pow(Math.max(0, t - 0.72) / 0.28, 2);
      const y =
        startY +
        spec.archY * Math.sin(t * Math.PI * 0.85) -
        0.18 * Math.pow(t, 1.35) +
        spec.curlY * Math.sin(t * Math.PI * 2.15 + aIdx * 0.4) * Math.pow(t, 1.2);
      const z =
        startZ +
        sgn *
          (spec.spreadZ * Math.sin(Math.pow(t, 0.72) * Math.PI * 0.88) +
            spec.curlZ * Math.sin(t * Math.PI * 2.2) * Math.pow(t, 1.35));
      pts.push(new THREE.Vector3(x, y, z));
    }

    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    armCurves.push(curve);

    const armRadiusFn = (t: number): number =>
      lerp(spec.baseRadius, 0.011, Math.pow(t, 0.72));

    const armGeo = createTaperedTubeGeometry(pts, armRadiusFn, 28, 10, true);
    armParts.push(armGeo);

    // 4. Delicate Pale 3D Suction-Cup Beads lining the inner/ventral underside of each arm!
    // Each bead carries the exact `aSpineT` and `aFinFlex` of its arm station so it moves
    // glued to the undulating arm on the GPU with ZERO CPU per-frame vertex rebuild!
    const frames = sampleCurveFrames(curve, 28, new THREE.Vector3(0, 1, 0));
    const cupPairs = 13;
    for (let c = 0; c < cupPairs; c++) {
      const t = lerp(0.14, 0.90, c / (cupPairs - 1));
      const fi = Math.min(frames.points.length - 1, Math.round(t * 28));
      const center = frames.points[fi];
      const N = frames.normals[fi]; // points generally dorsal (+Y)
      const B = frames.binormals[fi]; // lateral perpendicular
      const armR = armRadiusFn(t);

      // Staggered double-row suckers along the ventral/inner side (-N) of each arm
      const staggerSide = c % 2 === 0 ? 1 : -1;
      const cupR = clamp(armR * 0.34, 0.006, 0.024);
      const cupPos = center
        .clone()
        .addScaledVector(N, -(armR * 0.88))
        .addScaledVector(B, staggerSide * armR * 0.30);

      // Sculpted flattened suction cup cushion
      const cupGeo = new THREE.SphereGeometry(cupR, 6, 5);
      cupGeo.scale(1.0, 0.65, 1.0);
      cupGeo.translate(cupPos.x, cupPos.y, cupPos.z);
      ensureUnderwaterAttributes(cupGeo, () => t, () => t);
      suckerParts.push(cupGeo);
    }
  }

  // Sculpted fleshy interbrachial web skirt smoothly blending mantle base into all 8 arms
  const webGeo = createInterbrachialWebGeometry({
    armCurves,
    collarCenter,
    collarRadius,
    webReachT: 0.28,
    scallopDip: 0.35,
    radialStepsPerSector: 5,
    rings: 8,
  });

  // Solid textured blue-ringed arm & web material driven by the GPU `octopus` sinuous arm wave!
  const armMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 1.95,
    swimAmp: 0.145,
    swimFreq: 4.6,
    color: textures.albedoMap ? '#ffffff' : species.primaryColor,
    opacity: 1.0,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    roughness: 0.28,
    metalness: 0.05,
    clearcoat: 0.82,
    clearcoatRoughness: 0.16,
    bumpScale: 0.032,
    rimColor: '#38bdf8',
    rimStrength: 0.62,
    sssColor: '#f59e0b',
    sssStrength: 0.28,
    causticsIntensity: 0.42,
  });
  // Bind the full solid ochre-gold skin + glowing blue-ring emissiveMap onto the undulating arm shader!
  armMatObj.material.map = textures.albedoMap;
  armMatObj.material.bumpMap = textures.bumpMap;
  armMatObj.material.emissiveMap = textures.emissiveMap;
  armMatObj.material.emissive.set(textures.emissiveMap ? '#ffffff' : '#000000');
  armMatObj.material.emissiveIntensity = textures.emissiveMap ? 1.45 : 0;
  armMatObj.material.alphaMap = null;
  armMatObj.material.alphaTest = 0;
  liveUniforms.push(armMatObj.uniforms);

  const armsMergedGeo = mergeBufferGeometries(armParts, true);
  const armsMesh = new THREE.Mesh(armsMergedGeo, armMatObj.material);
  armsMesh.name = 'octopus-8-arms';
  bodyRig.add(armsMesh);

  const webMesh = new THREE.Mesh(webGeo, armMatObj.material);
  webMesh.name = 'octopus-interbrachial-web';
  bodyRig.add(webMesh);

  // Merged pale 3D suction-cup beads using IDENTICAL GPU arm-wave uniforms so every bead stays glued!
  const suckersGeo = mergeBufferGeometries(suckerParts, true);
  const suckerMatObj = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode: 'octopus',
    isFin: true,
    useSpeciesTexture: false,
    bodyLength: 1.95,
    swimAmp: 0.145,
    swimFreq: 4.6,
    color: '#fef3c7',
    opacity: 1.0,
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.65,
    rimColor: '#fde68a',
    rimStrength: 0.35,
    sssColor: '#fffbeb',
    sssStrength: 0.25,
    causticsIntensity: 0.2,
  });
  liveUniforms.push(suckerMatObj.uniforms);

  const suckersMesh = new THREE.Mesh(suckersGeo, suckerMatObj.material);
  suckersMesh.name = 'octopus-suction-cups';
  bodyRig.add(suckersMesh);

  const update = (params: Fish3DUpdateParams) => {
    for (const u of liveUniforms) {
      updateUnderwaterUniforms(u, params, { causticsMultiplier: 0.85 });
    }

    // Subtle organic cephalopod jet-propulsion hover & turn banking
    bodyRig.position.y = Math.sin(params.phase * 0.9) * 0.042;
    bodyRig.rotation.z = Math.sin(params.phase * 0.85) * 0.055;
    bodyRig.rotation.x = clamp(-params.turnBend * 0.16, -0.22, 0.22);
    // Keep eyes locked beneath sculpted brow ridges with GPU mantle vertical pulse
    eyePair.position.y =
      Math.sin(params.phase * 0.8) * 0.12 * (1 + params.scaredLevel * 0.58) * 0.09;

    // Iconic Blue-Ringed Octopus venomous aposematic warning glow!
    // Calm breathing: rhythmic electric-cyan pulse; Startled (`scaredLevel > 0`): vivid rapid neon warning flash!
    const darkBoost = params.lightMode ? 0.92 : 1.24;
    const calmPulse = 1.25 + 0.36 * Math.sin(params.timeSec * 2.5);
    const alertFlash =
      params.scaredLevel * (1.85 + 0.68 * Math.sin(params.timeSec * 13.0));
    const ringGlow = (calmPulse + alertFlash) * darkBoost;

    if (textures.emissiveMap) {
      mantleMatObj.material.emissiveIntensity = ringGlow;
      armMatObj.material.emissiveIntensity = ringGlow;
    }
    // Also intensify electric-cyan Fresnel rim during alert state for extra drama even in close-up
    const rimBoost = 0.62 + params.scaredLevel * 0.72;
    mantleMatObj.uniforms.uRimStrength.value = rimBoost;
    armMatObj.uniforms.uRimStrength.value = rimBoost;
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
