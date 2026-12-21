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
// Shared Anatomical Math, Surface Evaluation & Safe Disposal Helpers
// ============================================================================

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(edge1 - edge0, 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

function stationX(length: number, u: number): number {
  return length * (0.5 - u);
}

/**
 * Evaluates exact lateral hull half-width Z on a `LoftProfile` at station `u` and world `y`.
 * Matches `createLoftedBodyGeometry` superellipse cross-section math identically so eyes,
 * paired fins, scalpel spines, and puffer spines sit flush with the sculpted 3D skin.
 */
function evaluateLoftSurfaceZ(profile: LoftProfile, uRaw: number, yWorld: number): number {
  const u = clamp(uRaw, 0, 1);
  const spineY = profile.spineCurveY ? profile.spineCurveY(u) : 0;
  const dy = yWorld - spineY;
  const h = dy >= 0 ? Math.max(profile.dorsalY(u), 1e-4) : Math.max(Math.abs(profile.ventralY(u)), 1e-4);
  const halfW = Math.max(0, profile.halfWidthZ(u));
  const n = clamp(profile.superPower ? profile.superPower(u) : 2.0, 0.6, 8.0);
  const ratio = clamp(Math.abs(dy) / h, 0, 0.995);
  const inside = Math.max(0, 1 - Math.pow(ratio, n));
  return halfW * Math.pow(inside, 1 / n);
}

function evaluateDorsalY(profile: LoftProfile, u: number): number {
  const uu = clamp(u, 0, 1);
  return (profile.spineCurveY ? profile.spineCurveY(uu) : 0) + Math.max(0, profile.dorsalY(uu));
}

function evaluateVentralY(profile: LoftProfile, u: number): number {
  const uu = clamp(u, 0, 1);
  return (profile.spineCurveY ? profile.spineCurveY(uu) : 0) - Math.max(0, Math.abs(profile.ventralY(uu)));
}

/**
 * Computes the body's lateral GPU wave + turn-bend Z offset at longitudinal station `u`
 * so JS-pivoted appendages (pectoral/pelvic pivots, eyes, jaws) remain visually locked to
 * the flexing hull during brisk swimming and sharp 3D yaw turns.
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
 * Mirrors the exact GLSL `inflate` displacement from `underwaterMaterial.ts` so pufferfish
 * articulated spines, eyes, pursed lips, and pectoral pivots track the inflated skin seamlessly.
 */
function computePufferInflateOffset(
  basePos: THREE.Vector3,
  u: number,
  bodyLength: number,
  scaredLevel: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const scared = clamp(scaredLevel, 0, 1);
  if (scared <= 1e-4) {
    return out.set(0, 0, 0);
  }
  const bodyMask = 1 - smoothstep(0.66, 0.95, clamp(u, 0, 1.5));
  const cx = bodyLength * 0.04;
  const dx = basePos.x - cx;
  const dy = basePos.y;
  const dz = basePos.z;
  const len = Math.hypot(dx, dy, dz);
  const nx = len > 1e-5 ? dx / len : 0;
  const ny = len > 1e-5 ? dy / len : 1;
  const nz = len > 1e-5 ? dz / len : 0;
  const bellyBoost = basePos.y < 0 ? 1.25 : 0.92;
  const puff = scared * bodyLength * 0.24 * bodyMask * bellyBoost;
  return out.set(nx * puff * 0.62, ny * puff * 1.05, nz * puff * 1.12);
}

/**
 * Rewrites `aSpineT` on a `createTaperedTubeGeometry` mesh based on actual vertex X coordinates
 * so body-attached tubes (lionfish spines, koi barbels, tang scalpels) deform in exact lockstep
 * with the body's GPU wave while retaining `aFinFlex` for tip flutter.
 */
function alignTubeSpineWeights(
  geometry: THREE.BufferGeometry,
  bodyLength: number,
  flexMultiplier = 1.0,
): THREE.BufferGeometry {
  const posAttr = geometry.getAttribute('position');
  const spineAttr = geometry.getAttribute('aSpineT');
  const flexAttr = geometry.getAttribute('aFinFlex');
  if (posAttr && spineAttr) {
    const posArr = posAttr.array as Float32Array;
    const spineArr = spineAttr.array as Float32Array;
    for (let i = 0; i < spineArr.length; i++) {
      const vx = posArr[i * 3];
      spineArr[i] = clamp((bodyLength * 0.5 - vx) / Math.max(bodyLength, 0.05), 0, 1.5);
    }
    spineAttr.needsUpdate = true;
  }
  if (flexAttr && flexMultiplier !== 1.0) {
    const flexArr = flexAttr.array as Float32Array;
    for (let i = 0; i < flexArr.length; i++) {
      flexArr[i] *= flexMultiplier;
    }
    flexAttr.needsUpdate = true;
  }
  return geometry;
}

/**
 * Creates a custom-tinted translucent fin material while preserving the species' organic
 * fin-ray `finAlphaMap` (for both scalloped alpha & delicate fin-ray bump relief).
 * Safe when `textures.finAlphaMap === null` (Vitest / headless Node).
 */
function createTintedRayFinMaterial(
  opts: Omit<UnderwaterMaterialOptions, 'isFin' | 'useSpeciesTexture'> & {
    color: THREE.ColorRepresentation;
  },
): { material: THREE.MeshPhysicalMaterial; uniforms: UnderwaterUniforms } {
  const res = createUnderwaterFishMaterial({
    ...opts,
    isFin: true,
    useSpeciesTexture: false,
    transparent: opts.transparent ?? true,
    side: opts.side ?? THREE.DoubleSide,
  });
  if (opts.textures.finAlphaMap) {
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
  const baseZ = Math.max(0.01, surfaceZ - (opts.embedZ ?? 0.015));

  const mirrorZ = (pts: [number, number, number][]): [number, number, number][] =>
    pts.map(([px, py, pz]) => [px, py, -pz]);

  const commonSpec: Omit<FinMeshSpec, 'rootCurve' | 'outerCurve' | 'sideSign'> = {
    baseThickness: opts.baseThickness ?? 0.015,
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

/**
 * Safely disposes every BufferGeometry and Material owned by an instance's scene graph.
 * Strictly NEVER disposes shared cached CanvasTextures (`SpeciesThreeTextures`).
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

let cachedBiolumBloomTexture: THREE.CanvasTexture | null = null;

/**
 * Returns a cached radial-gradient Gaussian glow texture for soft volumetric bioluminescent
 * blooms (e.g. Anglerfish `esca` lantern) with strictly zero alpha well before the edge so
 * sprites never show a hard circular bubble rim or quad border. Returns `null` in Node/Vitest.
 */
function getOrCreateBiolumBloomTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  if (cachedBiolumBloomTexture) {
    return cachedBiolumBloomTexture;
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
  grad.addColorStop(0.12, 'rgba(218, 252, 255, 0.80)');
  grad.addColorStop(0.26, 'rgba(125, 236, 255, 0.42)');
  grad.addColorStop(0.45, 'rgba(56, 189, 248, 0.17)');
  grad.addColorStop(0.66, 'rgba(14, 165, 233, 0.048)');
  grad.addColorStop(0.84, 'rgba(6, 95, 168, 0.008)');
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
  cachedBiolumBloomTexture = tex;
  return tex;
}

/**
 * Computes an eye pair's anatomical Z placement so the socket nests cleanly into the skull
 * without floating outside or getting buried inside the body mesh.
 */
function computeEyePlacementZ(profile: LoftProfile, uEye: number, yEye: number, radius: number): number {
  const zSurf = evaluateLoftSurfaceZ(profile, uEye, yEye);
  return Math.max(radius * 0.45, zSurf - radius * 0.2);
}

// ============================================================================
// 1. CLOWNFISH (Hero: clownfish | Siblings: royal-gramma, mandarinfish)
// ============================================================================

export const buildClownfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const isMandarin = species.id === 'mandarinfish';
  const isGramma = species.id === 'royal-gramma';
  const bodyLength = isMandarin ? 1.50 : isGramma ? 1.52 : 1.54;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * (isMandarin ? 0.075 : 0.088);
  const swimFreq = 5.4;

  // Authentic plump reef clownfish (or dragonet/basslet) loft profile
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 44,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.16, 0, 1), 0.56);
      const tail = Math.pow(clamp(1 - u, 0, 1), 0.72);
      if (isMandarin) {
        // Broader low-slung dragonet forehead sloping gracefully back
        const arch = 0.055 + 0.24 * Math.sin(Math.pow(u, 0.78) * Math.PI) * (0.45 + 0.55 * tail);
        return Math.max(0.055, arch * nose + 0.058 * u);
      }
      if (isGramma) {
        // Sleeker coral basslet dorsal line
        const arch = 0.05 + 0.255 * Math.sin(Math.pow(u, 0.82) * Math.PI);
        return Math.max(0.058, arch * nose + 0.068 * Math.pow(u, 1.5));
      }
      // Hero Ocellaris Clownfish: plump arched high brow & rounded reef body
      const crown = 0.345 * Math.sin(Math.pow(u, 0.78) * Math.PI);
      const shoulder = 0.05 * Math.exp(-Math.pow((u - 0.32) / 0.22, 2));
      const peduncle = 0.085 * Math.pow(u, 2.2);
      return Math.max(0.05, (crown + shoulder) * nose + peduncle);
    },
    ventralY: (u) => {
      const nose = Math.pow(clamp(u / 0.15, 0, 1), 0.58);
      if (isMandarin) {
        const belly = 0.21 * Math.sin(Math.pow(u, 0.76) * Math.PI);
        return Math.max(0.048, belly * nose + 0.052 * Math.pow(u, 2.0));
      }
      if (isGramma) {
        const belly = 0.245 * Math.sin(Math.pow(u, 0.82) * Math.PI);
        return Math.max(0.055, belly * nose + 0.064 * Math.pow(u, 1.8));
      }
      // Hero Clownfish: cuddly full rounded belly tapering smoothly to peduncle
      const belly = 0.315 * Math.sin(Math.pow(u, 0.84) * Math.PI);
      const chin = 0.03 * Math.exp(-Math.pow((u - 0.26) / 0.18, 2));
      const peduncle = 0.082 * Math.pow(u, 2.2);
      return Math.max(0.048, (belly + chin) * nose + peduncle);
    },
    halfWidthZ: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.52);
      if (isMandarin) {
        // Wide plump dragonet cheeks tapering to slender rear
        const cheek = 0.28 * Math.exp(-Math.pow((u - 0.26) / 0.24, 2));
        const body = 0.18 * Math.sin(Math.pow(u, 0.72) * Math.PI);
        return Math.max(0.038, (cheek * 0.65 + body * 0.55) * nose + 0.042 * (1 - u * 0.5));
      }
      if (isGramma) {
        const w = 0.195 * Math.sin(Math.pow(u, 0.78) * Math.PI);
        return Math.max(0.036, w * nose + 0.042);
      }
      // Plump rounded clownfish cross-section (thickest behind cheek)
      const w = 0.245 * Math.sin(Math.pow(u, 0.74) * Math.PI);
      return Math.max(0.042, w * nose + 0.048 * Math.pow(u, 1.6));
    },
    superPower: (u) => (isMandarin ? 2.15 : 2.05 - 0.18 * u),
    spineCurveY: (u) => (isMandarin ? -0.02 * Math.pow(1 - u, 2) : 0.038 * Math.pow(1 - u, 2.6)),
    mouthIndent: {
      uMax: 0.085,
      depth: isMandarin ? 0.026 : 0.032,
      yOffset: isMandarin ? -0.02 : 0.022,
    },
    operculumFlare: {
      u: isMandarin ? 0.25 : 0.27,
      width: 0.055,
      amount: isMandarin ? 0.02 : 0.016,
    },
  };

  // Materials
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: isMandarin ? 0.22 : 0.28,
    clearcoat: isMandarin ? 0.92 : 0.82,
    clearcoatRoughness: 0.14,
    bumpScale: 0.028,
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
    opacity: 0.94,
    sssStrength: 0.62,
    rimStrength: 0.48,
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
    opacity: 0.92,
    sssStrength: 0.64,
    rimStrength: 0.48,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Body mesh
  const bodyGeo = createLoftedBodyGeometry(profile);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMatRes.material);
  bodyMesh.name = 'body';
  group.add(bodyMesh);

  // Dorsal Fin(s)
  if (isMandarin) {
    // Iconic tall pointed dragonet anterior dorsal spine pennant + rounded soft second dorsal
    const d1Root: [number, number, number][] = [
      [stationX(bodyLength, 0.27), evaluateDorsalY(profile, 0.27) - 0.022, 0],
      [stationX(bodyLength, 0.33), evaluateDorsalY(profile, 0.33) - 0.022, 0],
      [stationX(bodyLength, 0.40), evaluateDorsalY(profile, 0.40) - 0.022, 0],
    ];
    const d1Outer: [number, number, number][] = [
      [stationX(bodyLength, 0.36), evaluateDorsalY(profile, 0.30) + 0.42, 0],
      [stationX(bodyLength, 0.43), evaluateDorsalY(profile, 0.35) + 0.25, 0],
      [stationX(bodyLength, 0.46), evaluateDorsalY(profile, 0.42) + 0.06, 0],
    ];
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: d1Root,
          outerCurve: d1Outer,
          baseThickness: 0.016,
          tipThickness: 0.002,
          flexWeight: 1.15,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );

    const d2Root: [number, number, number][] = [
      [stationX(bodyLength, 0.48), evaluateDorsalY(profile, 0.48) - 0.02, 0],
      [stationX(bodyLength, 0.66), evaluateDorsalY(profile, 0.66) - 0.02, 0],
      [stationX(bodyLength, 0.85), evaluateDorsalY(profile, 0.85) - 0.018, 0],
    ];
    const d2Outer: [number, number, number][] = [
      [stationX(bodyLength, 0.52), evaluateDorsalY(profile, 0.50) + 0.22, 0],
      [stationX(bodyLength, 0.72), evaluateDorsalY(profile, 0.68) + 0.25, 0],
      [stationX(bodyLength, 0.92), evaluateDorsalY(profile, 0.86) + 0.14, 0],
    ];
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: d2Root,
          outerCurve: d2Outer,
          baseThickness: 0.016,
          tipThickness: 0.002,
          flexWeight: 1.05,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  } else if (isGramma) {
    // Continuous graceful Royal Gramma basslet dorsal ribbon
    const dRoot: [number, number, number][] = [
      [stationX(bodyLength, 0.25), evaluateDorsalY(profile, 0.25) - 0.022, 0],
      [stationX(bodyLength, 0.46), evaluateDorsalY(profile, 0.46) - 0.022, 0],
      [stationX(bodyLength, 0.68), evaluateDorsalY(profile, 0.68) - 0.02, 0],
      [stationX(bodyLength, 0.87), evaluateDorsalY(profile, 0.87) - 0.018, 0],
    ];
    const dOuter: [number, number, number][] = [
      [stationX(bodyLength, 0.28), evaluateDorsalY(profile, 0.26) + 0.16, 0],
      [stationX(bodyLength, 0.48), evaluateDorsalY(profile, 0.46) + 0.21, 0],
      [stationX(bodyLength, 0.72), evaluateDorsalY(profile, 0.68) + 0.24, 0],
      [stationX(bodyLength, 0.93), evaluateDorsalY(profile, 0.87) + 0.14, 0],
    ];
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: dRoot,
          outerCurve: dOuter,
          baseThickness: 0.018,
          tipThickness: 0.002,
          flexWeight: 1.0,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  } else {
    // Hero Ocellaris Clownfish: iconic double-humped rounded dorsal (spiny front + soft rear lobe)
    const dFrontRoot: [number, number, number][] = [
      [stationX(bodyLength, 0.28), evaluateDorsalY(profile, 0.28) - 0.024, 0],
      [stationX(bodyLength, 0.42), evaluateDorsalY(profile, 0.42) - 0.024, 0],
      [stationX(bodyLength, 0.56), evaluateDorsalY(profile, 0.56) - 0.024, 0],
    ];
    const dFrontOuter: [number, number, number][] = [
      [stationX(bodyLength, 0.32), evaluateDorsalY(profile, 0.30) + 0.17, 0],
      [stationX(bodyLength, 0.44), evaluateDorsalY(profile, 0.42) + 0.25, 0],
      [stationX(bodyLength, 0.58), evaluateDorsalY(profile, 0.56) + 0.08, 0],
    ];
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: dFrontRoot,
          outerCurve: dFrontOuter,
          baseThickness: 0.02,
          tipThickness: 0.0025,
          subdivisionsU: 10,
          subdivisionsV: 16,
          flexWeight: 0.9,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );

    const dRearRoot: [number, number, number][] = [
      [stationX(bodyLength, 0.56), evaluateDorsalY(profile, 0.56) - 0.024, 0],
      [stationX(bodyLength, 0.72), evaluateDorsalY(profile, 0.72) - 0.022, 0],
      [stationX(bodyLength, 0.87), evaluateDorsalY(profile, 0.87) - 0.018, 0],
    ];
    const dRearOuter: [number, number, number][] = [
      [stationX(bodyLength, 0.61), evaluateDorsalY(profile, 0.58) + 0.22, 0],
      [stationX(bodyLength, 0.76), evaluateDorsalY(profile, 0.72) + 0.28, 0],
      [stationX(bodyLength, 0.93), evaluateDorsalY(profile, 0.87) + 0.14, 0],
    ];
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: dRearRoot,
          outerCurve: dRearOuter,
          baseThickness: 0.018,
          tipThickness: 0.0022,
          subdivisionsU: 10,
          subdivisionsV: 16,
          flexWeight: 1.05,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  }

  // Caudal Tail: plump rounded black-edged clownfish paddle fan
  const tailBaseX = -bodyLength * 0.46;
  const tailTipX = tailBaseX - (isGramma ? 0.42 : 0.44);
  const tailSpanY = isMandarin ? 0.28 : isGramma ? 0.27 : 0.32;
  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [tailBaseX, 0.095, 0],
      [tailBaseX - 0.04, 0.0, 0],
      [tailBaseX, -0.095, 0],
    ],
    outerCurve: [
      [tailTipX + 0.10, tailSpanY, 0],
      [tailTipX + 0.015, tailSpanY * 0.62, 0],
      [tailTipX, 0.0, 0],
      [tailTipX + 0.015, -tailSpanY * 0.62, 0],
      [tailTipX + 0.10, -tailSpanY, 0],
    ],
    baseThickness: 0.022,
    tipThickness: 0.0025,
    subdivisionsU: 12,
    subdivisionsV: 22,
    flexWeight: 1.18,
    bodyLength,
  });
  const caudalMesh = new THREE.Mesh(caudalGeo, medianFinMatRes.material);
  caudalMesh.name = 'caudal-fin';
  group.add(caudalMesh);

  // Anal Fin: rounded ventral reef fin
  const analGeo = createCurvedFinGeometry({
    rootCurve: [
      [stationX(bodyLength, 0.58), evaluateVentralY(profile, 0.58) + 0.02, 0],
      [stationX(bodyLength, 0.72), evaluateVentralY(profile, 0.72) + 0.02, 0],
      [stationX(bodyLength, 0.86), evaluateVentralY(profile, 0.86) + 0.018, 0],
    ],
    outerCurve: [
      [stationX(bodyLength, 0.63), evaluateVentralY(profile, 0.60) - 0.18, 0],
      [stationX(bodyLength, 0.77), evaluateVentralY(profile, 0.74) - 0.22, 0],
      [stationX(bodyLength, 0.92), evaluateVentralY(profile, 0.86) - 0.10, 0],
    ],
    baseThickness: 0.016,
    tipThickness: 0.002,
    subdivisionsU: 10,
    subdivisionsV: 16,
    flexWeight: 1.0,
    bodyLength,
  });
  group.add(new THREE.Mesh(analGeo, medianFinMatRes.material));

  // Paired Rounded Pectoral Fins (iconic lively rowing paddles!)
  const pecLength = isMandarin ? 0.38 : 0.34;
  const pecSpreadZ = isMandarin ? 0.30 : 0.25;
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: 0.31,
    y: -0.04,
    embedZ: 0.018,
    rootCurvePosZ: [
      [0.02, 0.055, 0],
      [0.0, 0.0, 0],
      [-0.02, -0.055, 0],
    ],
    outerCurvePosZ: [
      [-pecLength * 0.45, 0.11, pecSpreadZ * 0.85],
      [-pecLength * 0.92, 0.04, pecSpreadZ],
      [-pecLength, -0.05, pecSpreadZ * 0.92],
      [-pecLength * 0.58, -0.13, pecSpreadZ * 0.55],
    ],
    baseThickness: 0.016,
    tipThickness: 0.002,
    camber: 0.018,
    flexWeight: 1.0,
    material: pairedFinMatRes.material,
  });

  // Paired Pelvic Fins (tucked cute ventral fins)
  const pelvicRig = createMirroredPairedFinRig(group, profile, {
    name: 'pelvic',
    u: 0.38,
    y: evaluateVentralY(profile, 0.38) + 0.04,
    embedZ: 0.012,
    rootCurvePosZ: [
      [0.03, 0.01, 0],
      [-0.04, -0.01, 0],
    ],
    outerCurvePosZ: [
      [-0.10, -0.17, 0.12],
      [-0.22, -0.18, 0.10],
      [-0.26, -0.10, 0.06],
    ],
    baseThickness: 0.013,
    tipThickness: 0.002,
    camber: 0.008,
    flexWeight: 0.9,
    material: pairedFinMatRes.material,
  });

  // Anatomical Paired Eyes
  const uEye = isMandarin ? 0.145 : 0.14;
  const yEye = isMandarin ? 0.105 : 0.095;
  const eyeRadius = isMandarin ? 0.088 : 0.082;
  const eyeIris =
    species.traits?.eyeColor ?? (isGramma ? '#facc15' : '#f59e0b');
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: eyeIris,
    yawOffset: isMandarin ? 0.34 : 0.24,
  });
  group.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.0,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      // Lively clownfish pectoral rowing scull (alternating subtle offset for organic charm)
      const rowRate = isMandarin ? 1.55 : 1.75;
      const ampScale = 1 + clamp(params.scaredLevel, 0, 1) * 0.45;
      const scullL = Math.sin(params.phase * rowRate) * 0.34 * ampScale;
      const scullR = Math.sin(params.phase * rowRate + 0.45) * 0.34 * ampScale;
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);

      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.08 - scullL * 0.35, 0.12 + scullL, -0.06);
      pecRig.rightPivot.rotation.set(0.08 + scullR * 0.35, -0.12 - scullR, 0.06);

      // Gentle pelvic counterbalance
      const pelvSway = Math.sin(params.phase * 1.15 - 0.6) * 0.14;
      const bodyZAtPelv = computeCarangiformZ(pelvicRig.u, bodyLength, swimAmp, swimFreq, params);
      pelvicRig.leftPivot.position.z = pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.rightPivot.position.z = -pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.leftPivot.rotation.set(pelvSway * 0.5, 0.08 + pelvSway, 0);
      pelvicRig.rightPivot.rotation.set(-pelvSway * 0.5, -0.08 - pelvSway, 0);

      // Subtle head-flex lock for eyes during sharp turns
      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 2. NEON TETRA (Hero: neon-tetra | Siblings: cardinal-tetra, blue-chromis, firefish-goby)
// ============================================================================

export const buildNeonTetra3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const isChromis = species.id === 'blue-chromis';
  const isFirefish = species.id === 'firefish-goby';
  const isTetra = !isChromis && !isFirefish;
  const bodyLength = isFirefish ? 1.56 : isChromis ? 1.48 : 1.54;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.082;
  const swimFreq = 5.8;

  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 44,
    segmentsRadial: 28,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.58);
      if (isChromis) {
        const arch = 0.295 * Math.sin(Math.pow(u, 0.8) * Math.PI);
        return Math.max(0.048, arch * nose + 0.062 * Math.pow(u, 2.0));
      }
      if (isFirefish) {
        // Slender dartfish profile
        const arch = 0.175 * Math.sin(Math.pow(u, 0.78) * Math.PI);
        return Math.max(0.04, arch * nose + 0.052 * Math.pow(u, 1.9));
      }
      // Hero Neon / Cardinal Tetra: sleek crystalline fusiform torpedo
      const arch = 0.22 * Math.sin(Math.pow(u, 0.82) * Math.PI);
      return Math.max(0.042, arch * nose + 0.054 * Math.pow(u, 2.1));
    },
    ventralY: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.6);
      if (isChromis) {
        const belly = 0.275 * Math.sin(Math.pow(u, 0.84) * Math.PI);
        return Math.max(0.048, belly * nose + 0.06 * Math.pow(u, 2.0));
      }
      if (isFirefish) {
        const belly = 0.165 * Math.sin(Math.pow(u, 0.82) * Math.PI);
        return Math.max(0.04, belly * nose + 0.05 * Math.pow(u, 1.9));
      }
      const belly = 0.23 * Math.sin(Math.pow(u, 0.85) * Math.PI);
      return Math.max(0.042, belly * nose + 0.054 * Math.pow(u, 2.1));
    },
    halfWidthZ: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.55);
      const maxW = isChromis ? 0.17 : isFirefish ? 0.13 : 0.155;
      return Math.max(0.03, maxW * Math.sin(Math.pow(u, 0.78) * Math.PI) * nose + 0.032 * (1 - u * 0.4));
    },
    superPower: () => (isChromis ? 1.85 : 2.0),
    spineCurveY: (u) => (isFirefish ? 0.015 * Math.pow(1 - u, 2) : 0.012 * Math.sin(u * Math.PI)),
    mouthIndent: {
      uMax: 0.065,
      depth: 0.022,
      yOffset: 0.006,
    },
    operculumFlare: {
      u: 0.24,
      width: 0.045,
      amount: 0.01,
    },
  };

  // Materials — glowing luminous cyan stripe (`emissiveIntensity: 1.35`) & crystalline gossamer fins
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: 0.18,
    metalness: isChromis ? 0.28 : 0.18,
    clearcoat: 0.94,
    clearcoatRoughness: 0.08,
    bumpScale: 0.018,
    emissiveIntensity: isTetra ? 1.35 : textures.emissiveMap ? 1.15 : 0.0,
    rimColor: isFirefish ? '#fda4af' : '#67e8f9',
    rimStrength: 0.62,
    sssStrength: isTetra ? 0.34 : 0.22,
    sssColor: isFirefish ? '#fb923c' : '#7dd3fc',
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
    opacity: isFirefish ? 0.86 : 0.72,
    roughness: 0.2,
    clearcoat: 0.78,
    sssStrength: 0.74,
    sssColor: isFirefish ? '#fb7185' : '#bae6fd',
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
    opacity: 0.68,
    roughness: 0.22,
    clearcoat: 0.74,
    sssStrength: 0.72,
    sssColor: '#e0f2fe',
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Body
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // Dorsal Fin
  let radarFinPivot: THREE.Group | null = null;
  if (isFirefish) {
    // Signature Firefish Goby tall upright radar-antenna dorsal spine!
    const radarRootX = stationX(bodyLength, 0.30);
    const radarRootY = evaluateDorsalY(profile, 0.30) - 0.018;
    radarFinPivot = new THREE.Group();
    radarFinPivot.name = 'firefish-radar-dorsal';
    radarFinPivot.position.set(radarRootX, radarRootY, 0);
    const radarGeo = createCurvedFinGeometry({
      rootCurve: [
        [0.03, 0, 0],
        [-0.04, 0, 0],
        [-0.12, -0.01, 0],
      ],
      outerCurve: [
        [-0.08, 0.56, 0],
        [-0.17, 0.34, 0],
        [-0.22, 0.14, 0],
      ],
      baseThickness: 0.014,
      tipThickness: 0.002,
      subdivisionsU: 10,
      subdivisionsV: 14,
      flexWeight: 1.2,
      bodyLength,
    });
    radarFinPivot.add(new THREE.Mesh(radarGeo, pairedFinMatRes.material));
    group.add(radarFinPivot);

    // Sleek low posterior second dorsal
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.48), evaluateDorsalY(profile, 0.48) - 0.015, 0],
            [stationX(bodyLength, 0.70), evaluateDorsalY(profile, 0.70) - 0.015, 0],
            [stationX(bodyLength, 0.90), evaluateDorsalY(profile, 0.90) - 0.014, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.52), evaluateDorsalY(profile, 0.50) + 0.14, 0],
            [stationX(bodyLength, 0.75), evaluateDorsalY(profile, 0.72) + 0.16, 0],
            [stationX(bodyLength, 0.96), evaluateDorsalY(profile, 0.90) + 0.10, 0],
          ],
          baseThickness: 0.012,
          tipThickness: 0.002,
          flexWeight: 1.05,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  } else if (isChromis) {
    // Continuous reef chromis dorsal
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.28), evaluateDorsalY(profile, 0.28) - 0.018, 0],
            [stationX(bodyLength, 0.56), evaluateDorsalY(profile, 0.56) - 0.018, 0],
            [stationX(bodyLength, 0.84), evaluateDorsalY(profile, 0.84) - 0.016, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.34), evaluateDorsalY(profile, 0.30) + 0.14, 0],
            [stationX(bodyLength, 0.62), evaluateDorsalY(profile, 0.58) + 0.19, 0],
            [stationX(bodyLength, 0.91), evaluateDorsalY(profile, 0.84) + 0.12, 0],
          ],
          baseThickness: 0.014,
          tipThickness: 0.002,
          flexWeight: 1.0,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  } else {
    // Hero Neon/Cardinal Tetra: crisp triangular mid-back dorsal + iconic tiny adipose fin!
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.43), evaluateDorsalY(profile, 0.43) - 0.016, 0],
            [stationX(bodyLength, 0.53), evaluateDorsalY(profile, 0.53) - 0.016, 0],
            [stationX(bodyLength, 0.63), evaluateDorsalY(profile, 0.63) - 0.016, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.54), evaluateDorsalY(profile, 0.46) + 0.27, 0],
            [stationX(bodyLength, 0.63), evaluateDorsalY(profile, 0.55) + 0.18, 0],
            [stationX(bodyLength, 0.69), evaluateDorsalY(profile, 0.64) + 0.06, 0],
          ],
          baseThickness: 0.013,
          tipThickness: 0.0018,
          subdivisionsU: 10,
          subdivisionsV: 14,
          flexWeight: 1.05,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );

    // Signature tiny translucent Characin Adipose Fin on dorsal caudal peduncle!
    const adiposeMesh = new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.79), evaluateDorsalY(profile, 0.79) - 0.012, 0],
          [stationX(bodyLength, 0.86), evaluateDorsalY(profile, 0.86) - 0.012, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.84), evaluateDorsalY(profile, 0.81) + 0.075, 0],
          [stationX(bodyLength, 0.90), evaluateDorsalY(profile, 0.86) + 0.05, 0],
        ],
        baseThickness: 0.009,
        tipThickness: 0.0016,
        subdivisionsU: 6,
        subdivisionsV: 8,
        flexWeight: 0.7,
        bodyLength,
      }),
      medianFinMatRes.material,
    );
    adiposeMesh.name = 'adipose-fin';
    group.add(adiposeMesh);
  }

  // Deeply Forked Crystalline Caudal Tail (V-notch fork!)
  const tailBaseX = -bodyLength * 0.46;
  const tailTipX = tailBaseX - (isChromis ? 0.50 : 0.46);
  const forkNotchX = tailBaseX - (isFirefish ? 0.26 : 0.19);
  const tailSpanY = isChromis ? 0.36 : isFirefish ? 0.25 : 0.33;
  const caudalGeo = createCurvedFinGeometry({
    rootCurve: [
      [tailBaseX, 0.062, 0],
      [tailBaseX - 0.03, 0.0, 0],
      [tailBaseX, -0.062, 0],
    ],
    outerCurve: [
      [tailTipX, tailSpanY, 0],
      [tailTipX + 0.11, tailSpanY * 0.46, 0],
      [forkNotchX, 0.0, 0],
      [tailTipX + 0.11, -tailSpanY * 0.46, 0],
      [tailTipX, -tailSpanY, 0],
    ],
    baseThickness: 0.015,
    tipThickness: 0.0018,
    subdivisionsU: 12,
    subdivisionsV: 24,
    flexWeight: 1.25,
    bodyLength,
  });
  group.add(new THREE.Mesh(caudalGeo, medianFinMatRes.material));

  // Swept Translucent Anal Fin
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.58), evaluateVentralY(profile, 0.58) + 0.016, 0],
          [stationX(bodyLength, 0.72), evaluateVentralY(profile, 0.72) + 0.016, 0],
          [stationX(bodyLength, 0.86), evaluateVentralY(profile, 0.86) + 0.014, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.65), evaluateVentralY(profile, 0.60) - (isFirefish ? 0.15 : 0.20), 0],
          [stationX(bodyLength, 0.76), evaluateVentralY(profile, 0.72) - 0.13, 0],
          [stationX(bodyLength, 0.90), evaluateVentralY(profile, 0.86) - 0.06, 0],
        ],
        baseThickness: 0.012,
        tipThickness: 0.0018,
        subdivisionsU: 8,
        subdivisionsV: 14,
        flexWeight: 1.0,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Delicate Paired Pectoral Fins
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: 0.27,
    y: -0.045,
    embedZ: 0.012,
    rootCurvePosZ: [
      [0.018, 0.036, 0],
      [0.0, 0.0, 0],
      [-0.018, -0.036, 0],
    ],
    outerCurvePosZ: [
      [-0.14, 0.04, 0.22],
      [-0.27, -0.02, 0.23],
      [-0.22, -0.09, 0.12],
    ],
    baseThickness: 0.01,
    tipThickness: 0.0015,
    camber: 0.01,
    flexWeight: 1.0,
    material: pairedFinMatRes.material,
  });

  // Delicate Paired Pelvic Fins
  const pelvicRig = createMirroredPairedFinRig(group, profile, {
    name: 'pelvic',
    u: 0.44,
    y: evaluateVentralY(profile, 0.44) + 0.022,
    embedZ: 0.01,
    rootCurvePosZ: [
      [0.025, 0.006, 0],
      [-0.035, -0.006, 0],
    ],
    outerCurvePosZ: [
      [-0.10, -0.14, 0.08],
      [-0.20, -0.11, 0.05],
    ],
    baseThickness: 0.009,
    tipThickness: 0.0015,
    flexWeight: 0.9,
    material: pairedFinMatRes.material,
  });

  // Luminous Crisp Eyes
  const uEye = 0.145;
  const yEye = isChromis ? 0.065 : 0.048;
  const eyeRadius = isFirefish ? 0.066 : 0.072;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: isChromis ? '#67e8f9' : isFirefish ? '#fb923c' : '#38bdf8',
    yawOffset: 0.2,
  });
  group.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.0,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const ampScale = 1 + clamp(params.scaredLevel, 0, 1) * 0.5;
      const scull = Math.sin(params.phase * 2.15) * 0.3 * ampScale;
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);

      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.06 - scull * 0.25, 0.1 + scull, 0);
      pecRig.rightPivot.rotation.set(0.06 + scull * 0.25, -0.1 - scull, 0);

      const pelvSway = Math.sin(params.phase * 1.4 - 0.5) * 0.12;
      const bodyZAtPelv = computeCarangiformZ(pelvicRig.u, bodyLength, swimAmp, swimFreq, params);
      pelvicRig.leftPivot.position.z = pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.rightPivot.position.z = -pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.leftPivot.rotation.y = pelvSway;
      pelvicRig.rightPivot.rotation.y = -pelvSway;

      if (radarFinPivot) {
        // Signature Firefish Goby nervous darting dorsal flick locked cleanly to dorsal hull
        radarFinPivot.position.z = computeCarangiformZ(0.30, bodyLength, swimAmp, swimFreq, params);
        radarFinPivot.rotation.z = -0.06 + Math.sin(params.timeSec * 4.5 + params.phase * 0.6) * 0.14;
      }
      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 3. BLUE TANG (Hero: blue-tang | Siblings: yellow-tang, yellowtail-damselfish)
// ============================================================================

export const buildBlueTang3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const isYellowTang = species.id === 'yellow-tang';
  const isDamselfish = species.id === 'yellowtail-damselfish';
  const isBlueTang = !isYellowTang && !isDamselfish;
  const bodyLength = isYellowTang ? 1.50 : isDamselfish ? 1.48 : 1.56;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.078;
  const swimFreq = 5.2;

  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => {
      if (isYellowTang) {
        // Protruding pointed Zebrasoma snout rising steeply to high triangular crest
        const snoutPinch = smoothstep(0.0, 0.22, u);
        const crest = 0.46 * Math.sin(Math.pow(u, 0.72) * Math.PI);
        return Math.max(0.036, 0.045 * Math.pow(u / 0.15, 0.5) * (1 - snoutPinch) + crest * (0.28 + 0.72 * snoutPinch) + 0.065 * Math.pow(u, 2.2));
      }
      if (isDamselfish) {
        const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.54);
        return Math.max(0.048, 0.33 * Math.sin(Math.pow(u, 0.78) * Math.PI) * nose + 0.065 * Math.pow(u, 2.1));
      }
      // Hero Regal Blue Tang: steep convex surgeonfish forehead + smooth oval-disc back
      const brow = Math.pow(clamp(u / 0.15, 0, 1), 0.48);
      const oval = 0.43 * Math.sin(Math.pow(u, 0.76) * Math.PI);
      const peduncle = 0.078 * Math.pow(u, 2.4);
      return Math.max(0.045, oval * brow + peduncle);
    },
    ventralY: (u) => {
      if (isYellowTang) {
        const snoutPinch = smoothstep(0.0, 0.2, u);
        const belly = 0.42 * Math.sin(Math.pow(u, 0.78) * Math.PI);
        return Math.max(0.036, 0.04 * (1 - snoutPinch) + belly * (0.25 + 0.75 * snoutPinch) + 0.062 * Math.pow(u, 2.2));
      }
      if (isDamselfish) {
        const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.56);
        return Math.max(0.048, 0.30 * Math.sin(Math.pow(u, 0.82) * Math.PI) * nose + 0.062 * Math.pow(u, 2.1));
      }
      const chin = Math.pow(clamp(u / 0.14, 0, 1), 0.54);
      const belly = 0.375 * Math.sin(Math.pow(u, 0.82) * Math.PI);
      const peduncle = 0.075 * Math.pow(u, 2.4);
      return Math.max(0.045, belly * chin + peduncle);
    },
    halfWidthZ: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.52);
      const maxW = isYellowTang ? 0.155 : isDamselfish ? 0.185 : 0.185;
      return Math.max(0.032, maxW * Math.sin(Math.pow(u, 0.74) * Math.PI) * nose + 0.036 * (1 - u * 0.35));
    },
    superPower: () => (isYellowTang ? 1.65 : isBlueTang ? 1.78 : 1.92),
    spineCurveY: (u) => (isYellowTang ? -0.055 * Math.pow(1 - u, 2.4) : -0.035 * Math.pow(1 - u, 2.2)),
    mouthIndent: {
      uMax: 0.072,
      depth: 0.025,
      yOffset: isYellowTang ? -0.035 : -0.028,
    },
    operculumFlare: {
      u: 0.24,
      width: 0.046,
      amount: 0.012,
    },
  };

  // Materials
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: 0.24,
    metalness: 0.16,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
    bumpScale: 0.022,
    rimColor: isYellowTang ? '#fef08a' : '#60a5fa',
    rimStrength: 0.52,
  });

  // Tail fin material: vivid canary-yellow wedge for Blue Tang & Yellowtail Damselfish, lemon-gold for Yellow Tang
  const tailFinMatRes = isDamselfish
    ? createTintedRayFinMaterial({
        species,
        textures,
        swimMode,
        bodyLength,
        followBodyWave: true,
        swimAmp,
        swimFreq,
        color: '#fde047',
        opacity: 0.92,
        sssColor: '#fef08a',
        sssStrength: 0.65,
      })
    : createUnderwaterFishMaterial({
        species,
        textures,
        swimMode,
        isFin: true,
        bodyLength,
        followBodyWave: true,
        swimAmp,
        swimFreq,
        opacity: 0.94,
        sssColor: '#fde047',
        sssStrength: 0.62,
      });

  // Dorsal & anal ribbons: rich cobalt blue for Blue Tang & Damselfish; lemon yellow for Yellow Tang
  const ribbonFinMatRes = isYellowTang
    ? tailFinMatRes
    : createTintedRayFinMaterial({
        species,
        textures,
        swimMode,
        bodyLength,
        followBodyWave: true,
        swimAmp,
        swimFreq,
        color: isBlueTang ? '#1d4ed8' : '#1e40af',
        opacity: 0.90,
        sssColor: '#38bdf8',
        sssStrength: 0.58,
        rimColor: '#93c5fd',
      });

  // Pectorals: use species fin map for Blue Tang (blue root -> yellow tip!) and Yellow Tang; tinted blue for damselfish
  const pectoralFinMatRes = isDamselfish
    ? createTintedRayFinMaterial({
        species,
        textures,
        swimMode,
        bodyLength,
        followBodyWave: false,
        swimAmp,
        swimFreq,
        color: '#3b82f6',
        opacity: 0.78,
        sssColor: '#93c5fd',
        sssStrength: 0.66,
      })
    : createUnderwaterFishMaterial({
        species,
        textures,
        swimMode,
        isFin: true,
        bodyLength,
        followBodyWave: false,
        swimAmp,
        swimFreq,
        opacity: 0.86,
        sssColor: '#fde047',
        sssStrength: 0.66,
      });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    tailFinMatRes.uniforms,
    pectoralFinMatRes.uniforms,
  ];
  if (ribbonFinMatRes !== tailFinMatRes) {
    allUniforms.push(ribbonFinMatRes.uniforms);
  }

  // Body mesh
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // Tall Continuous Surgeonfish Dorsal Ribbon Fin
  const dorsalBoost = isYellowTang ? 0.27 : isDamselfish ? 0.16 : 0.21;
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.24), evaluateDorsalY(profile, 0.24) - 0.025, 0],
          [stationX(bodyLength, 0.45), evaluateDorsalY(profile, 0.45) - 0.025, 0],
          [stationX(bodyLength, 0.68), evaluateDorsalY(profile, 0.68) - 0.022, 0],
          [stationX(bodyLength, 0.89), evaluateDorsalY(profile, 0.89) - 0.018, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.29), evaluateDorsalY(profile, 0.26) + dorsalBoost * 0.72, 0],
          [stationX(bodyLength, 0.49), evaluateDorsalY(profile, 0.46) + dorsalBoost, 0],
          [stationX(bodyLength, 0.73), evaluateDorsalY(profile, 0.68) + dorsalBoost * 0.96, 0],
          [stationX(bodyLength, 0.94), evaluateDorsalY(profile, 0.89) + dorsalBoost * 0.48, 0],
        ],
        baseThickness: 0.018,
        tipThickness: 0.0022,
        subdivisionsU: 12,
        subdivisionsV: 22,
        flexWeight: 1.0,
        bodyLength,
      }),
      ribbonFinMatRes.material,
    ),
  );

  // Continuous Ribbon Anal Fin
  const analBoost = isYellowTang ? 0.25 : isDamselfish ? 0.15 : 0.19;
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.42), evaluateVentralY(profile, 0.42) + 0.024, 0],
          [stationX(bodyLength, 0.66), evaluateVentralY(profile, 0.66) + 0.022, 0],
          [stationX(bodyLength, 0.89), evaluateVentralY(profile, 0.89) + 0.018, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.47), evaluateVentralY(profile, 0.44) - analBoost * 0.8, 0],
          [stationX(bodyLength, 0.70), evaluateVentralY(profile, 0.66) - analBoost, 0],
          [stationX(bodyLength, 0.94), evaluateVentralY(profile, 0.89) - analBoost * 0.45, 0],
        ],
        baseThickness: 0.016,
        tipThickness: 0.0022,
        subdivisionsU: 10,
        subdivisionsV: 18,
        flexWeight: 1.0,
        bodyLength,
      }),
      ribbonFinMatRes.material,
    ),
  );

  // Vivid Canary-Yellow Surgical Wedge Caudal Tail (forked for Yellowtail Damselfish)
  const tailBaseX = -bodyLength * 0.465;
  const tailTipX = tailBaseX - 0.42;
  const tailSpanY = isDamselfish ? 0.32 : 0.34;
  const tailCenterX = isDamselfish ? tailBaseX - 0.21 : tailTipX + 0.045;
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [tailBaseX, 0.088, 0],
          [tailBaseX - 0.03, 0.0, 0],
          [tailBaseX, -0.088, 0],
        ],
        outerCurve: [
          [tailTipX, tailSpanY, 0],
          [tailTipX + 0.02, tailSpanY * 0.5, 0],
          [tailCenterX, 0.0, 0],
          [tailTipX + 0.02, -tailSpanY * 0.5, 0],
          [tailTipX, -tailSpanY, 0],
        ],
        baseThickness: 0.02,
        tipThickness: 0.0022,
        subdivisionsU: 12,
        subdivisionsV: 22,
        flexWeight: 1.15,
        bodyLength,
      }),
      tailFinMatRes.material,
    ),
  );

  // Distinct 3D White Surgical Scalpel Spine Mesh on ±Z of Caudal Peduncle (u = 0.85)
  if (!isDamselfish) {
    const scalpelMatRes = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode,
      isFin: false,
      bodyLength,
      swimAmp,
      swimFreq,
      useSpeciesTexture: false,
      color: '#ffffff',
      roughness: 0.14,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      rimColor: '#e0f2fe',
      rimStrength: 0.55,
    });
    allUniforms.push(scalpelMatRes.uniforms);

    const uScalpel = 0.85;
    const sxRear = stationX(bodyLength, uScalpel + 0.035);
    const sxTip = stationX(bodyLength, uScalpel - 0.045);
    const szBase = evaluateLoftSurfaceZ(profile, uScalpel, 0);

    for (const side of [1, -1] as const) {
      const scalpelGeo = alignTubeSpineWeights(
        createTaperedTubeGeometry(
          [
            new THREE.Vector3(sxRear, 0.0, side * (szBase - 0.005)),
            new THREE.Vector3((sxRear + sxTip) * 0.5, 0.004, side * (szBase + 0.02)),
            new THREE.Vector3(sxTip, 0.002, side * (szBase + 0.034)),
          ],
          (t) => 0.015 * Math.pow(1 - t, 0.72) + 0.002,
          10,
          8,
          true,
        ),
        bodyLength,
        0.0,
      );
      const scalpelMesh = new THREE.Mesh(scalpelGeo, scalpelMatRes.material);
      scalpelMesh.name = side > 0 ? 'scalpel-spine-posZ' : 'scalpel-spine-negZ';
      group.add(scalpelMesh);
    }
  }

  // Paired Swept Labriform Pectoral Wings
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: 0.28,
    y: -0.055,
    embedZ: 0.015,
    rootCurvePosZ: [
      [0.025, 0.052, 0],
      [0.0, 0.0, 0],
      [-0.02, -0.048, 0],
    ],
    outerCurvePosZ: [
      [-0.14, 0.13, 0.27],
      [-0.36, 0.06, 0.30],
      [-0.32, -0.08, 0.20],
      [-0.16, -0.11, 0.10],
    ],
    baseThickness: 0.014,
    tipThickness: 0.002,
    camber: 0.016,
    flexWeight: 1.0,
    material: pectoralFinMatRes.material,
  });

  // Paired Pelvic Fins
  const pelvicRig = createMirroredPairedFinRig(group, profile, {
    name: 'pelvic',
    u: 0.33,
    y: evaluateVentralY(profile, 0.33) + 0.035,
    embedZ: 0.01,
    rootCurvePosZ: [
      [0.03, 0.01, 0],
      [-0.04, -0.01, 0],
    ],
    outerCurvePosZ: [
      [-0.12, -0.17, 0.09],
      [-0.24, -0.15, 0.06],
    ],
    baseThickness: 0.012,
    tipThickness: 0.0018,
    flexWeight: 0.85,
    material: pectoralFinMatRes.material,
  });

  // Eyes perched cleanly on steep surgeonfish brow
  const uEye = isYellowTang ? 0.185 : 0.155;
  const yEye = isYellowTang ? 0.145 : isDamselfish ? 0.095 : 0.13;
  const eyeRadius = isDamselfish ? 0.075 : 0.072;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: isYellowTang ? '#fef08a' : isDamselfish ? '#38bdf8' : '#fde047',
    yawOffset: 0.22,
  });
  group.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.04,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      // Graceful synchronized tang wing-rowing
      const ampScale = 1 + clamp(params.scaredLevel, 0, 1) * 0.45;
      const scull = Math.sin(params.phase * 1.6) * 0.38 * ampScale;
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);
      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.1 - scull * 0.42, 0.14 + scull, -0.05);
      pecRig.rightPivot.rotation.set(0.1 + scull * 0.42, -0.14 - scull, 0.05);

      const pelvSway = Math.sin(params.phase * 1.2 - 0.5) * 0.12;
      const bodyZAtPelv = computeCarangiformZ(pelvicRig.u, bodyLength, swimAmp, swimFreq, params);
      pelvicRig.leftPivot.position.z = pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.rightPivot.position.z = -pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.leftPivot.rotation.y = pelvSway;
      pelvicRig.rightPivot.rotation.y = -pelvSway;

      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 4. ANGELFISH (Hero: angel-fish | Siblings: queen-angelfish, flame-angelfish, banggai-cardinal)
// ============================================================================

export const buildAngelfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const isFlame = species.id === 'flame-angelfish';
  const isBanggai = species.id === 'banggai-cardinal';
  const isHeroRegal = !isFlame && !isBanggai; // angel-fish & queen-angelfish
  const bodyLength = isFlame ? 1.48 : isBanggai ? 1.38 : 1.44;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.072;
  const swimFreq = 4.9;

  // Dramatically tall, laterally compressed 3D diamond disc with slender pointed snout
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const snoutPinch = smoothstep(0.0, 0.18, u);
      if (isFlame) {
        const disc = 0.41 * Math.sin(Math.pow(u, 0.78) * Math.PI);
        return Math.max(0.036, 0.04 * (1 - snoutPinch) + disc * (0.28 + 0.72 * snoutPinch) + 0.068 * Math.pow(u, 2.2));
      }
      if (isBanggai) {
        const disc = 0.42 * Math.sin(Math.pow(u, 0.74) * Math.PI);
        return Math.max(0.034, 0.045 * (1 - snoutPinch) + disc * (0.3 + 0.7 * snoutPinch) + 0.055 * Math.pow(u, 2.4));
      }
      // Hero tall diamond angelfish: sharp graceful brow climbing high to ~0.56!
      const diamond = 0.56 * Math.pow(Math.sin(Math.pow(u, 0.76) * Math.PI), 0.88);
      const snoutTip = 0.038 * Math.pow(clamp(u / 0.12, 0, 1), 0.65);
      return Math.max(0.032, snoutTip * (1 - snoutPinch) + diamond * (0.2 + 0.8 * snoutPinch) + 0.072 * Math.pow(u, 2.5));
    },
    ventralY: (u) => {
      const snoutPinch = smoothstep(0.0, 0.18, u);
      if (isFlame) {
        const disc = 0.39 * Math.sin(Math.pow(u, 0.82) * Math.PI);
        return Math.max(0.036, 0.038 * (1 - snoutPinch) + disc * (0.28 + 0.72 * snoutPinch) + 0.065 * Math.pow(u, 2.2));
      }
      if (isBanggai) {
        const disc = 0.40 * Math.sin(Math.pow(u, 0.78) * Math.PI);
        return Math.max(0.034, 0.04 * (1 - snoutPinch) + disc * (0.3 + 0.7 * snoutPinch) + 0.054 * Math.pow(u, 2.4));
      }
      const diamond = 0.54 * Math.pow(Math.sin(Math.pow(u, 0.80) * Math.PI), 0.9);
      const snoutTip = 0.036 * Math.pow(clamp(u / 0.12, 0, 1), 0.65);
      return Math.max(0.032, snoutTip * (1 - snoutPinch) + diamond * (0.2 + 0.8 * snoutPinch) + 0.07 * Math.pow(u, 2.5));
    },
    halfWidthZ: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.55);
      const maxW = isFlame ? 0.175 : 0.158;
      return Math.max(0.026, maxW * Math.sin(Math.pow(u, 0.76) * Math.PI) * nose + 0.03 * (1 - u * 0.4));
    },
    superPower: () => (isHeroRegal ? 1.56 : 1.72),
    spineCurveY: (u) => -0.02 * Math.pow(1 - u, 2.2),
    mouthIndent: {
      uMax: 0.068,
      depth: 0.024,
      yOffset: -0.014,
    },
    operculumFlare: {
      u: 0.25,
      width: 0.048,
      amount: 0.012,
    },
  };

  // Materials
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: 0.22,
    metalness: 0.24,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    bumpScale: 0.024,
    rimColor: isFlame ? '#fb923c' : '#bae6fd',
    rimStrength: 0.56,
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
    opacity: isFlame ? 0.92 : 0.84,
    roughness: 0.24,
    clearcoat: 0.78,
    sssStrength: 0.72,
    sssColor: isFlame ? '#ef4444' : '#7dd3fc',
    rimStrength: 0.54,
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
    opacity: 0.78,
    roughness: 0.24,
    clearcoat: 0.74,
    sssStrength: 0.74,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Body mesh
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  if (isBanggai) {
    // Banggai Cardinalfish: twin tall ink-black & silver banner dorsal sails + long forked swallowtail
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.34), evaluateDorsalY(profile, 0.34) - 0.022, 0],
            [stationX(bodyLength, 0.45), evaluateDorsalY(profile, 0.45) - 0.022, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.46), evaluateDorsalY(profile, 0.38) + 0.42, 0],
            [stationX(bodyLength, 0.52), evaluateDorsalY(profile, 0.45) + 0.16, 0],
          ],
          baseThickness: 0.015,
          tipThickness: 0.002,
          flexWeight: 1.15,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.52), evaluateDorsalY(profile, 0.52) - 0.022, 0],
            [stationX(bodyLength, 0.68), evaluateDorsalY(profile, 0.68) - 0.02, 0],
            [stationX(bodyLength, 0.80), evaluateDorsalY(profile, 0.80) - 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.62), evaluateDorsalY(profile, 0.54) + 0.52, 0],
            [stationX(bodyLength, 0.86), evaluateDorsalY(profile, 0.68) + 0.42, 0],
            [stationX(bodyLength, 0.88), evaluateDorsalY(profile, 0.80) + 0.14, 0],
          ],
          baseThickness: 0.016,
          tipThickness: 0.002,
          flexWeight: 1.3,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.54), evaluateVentralY(profile, 0.54) + 0.022, 0],
            [stationX(bodyLength, 0.70), evaluateVentralY(profile, 0.70) + 0.02, 0],
            [stationX(bodyLength, 0.82), evaluateVentralY(profile, 0.82) + 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.64), evaluateVentralY(profile, 0.56) - 0.50, 0],
            [stationX(bodyLength, 0.86), evaluateVentralY(profile, 0.70) - 0.40, 0],
            [stationX(bodyLength, 0.88), evaluateVentralY(profile, 0.82) - 0.12, 0],
          ],
          baseThickness: 0.016,
          tipThickness: 0.002,
          flexWeight: 1.3,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  } else if (isFlame) {
    // Flame Angelfish: sleek rounded compact Centropyge dorsal & anal sails
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.25), evaluateDorsalY(profile, 0.25) - 0.024, 0],
            [stationX(bodyLength, 0.55), evaluateDorsalY(profile, 0.55) - 0.024, 0],
            [stationX(bodyLength, 0.86), evaluateDorsalY(profile, 0.86) - 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.34), evaluateDorsalY(profile, 0.28) + 0.18, 0],
            [stationX(bodyLength, 0.66), evaluateDorsalY(profile, 0.58) + 0.26, 0],
            [stationX(bodyLength, 0.96), evaluateDorsalY(profile, 0.86) + 0.16, 0],
          ],
          baseThickness: 0.016,
          tipThickness: 0.002,
          flexWeight: 1.05,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.44), evaluateVentralY(profile, 0.44) + 0.024, 0],
            [stationX(bodyLength, 0.66), evaluateVentralY(profile, 0.66) + 0.022, 0],
            [stationX(bodyLength, 0.87), evaluateVentralY(profile, 0.87) + 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.54), evaluateVentralY(profile, 0.48) - 0.20, 0],
            [stationX(bodyLength, 0.76), evaluateVentralY(profile, 0.68) - 0.26, 0],
            [stationX(bodyLength, 0.96), evaluateVentralY(profile, 0.87) - 0.15, 0],
          ],
          baseThickness: 0.016,
          tipThickness: 0.002,
          flexWeight: 1.05,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  } else {
    // Hero Angelfish & Queen Angelfish: towering graceful dorsal & anal sails with sweeping rearward filaments!
    // Total vertical span reaches y ∈ [-0.94, +0.96] ≈ 1.90 units; trailing tips reach x ≈ -1.14 (total length ≈ 1.86)
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.26), evaluateDorsalY(profile, 0.26) - 0.028, 0],
            [stationX(bodyLength, 0.48), evaluateDorsalY(profile, 0.48) - 0.028, 0],
            [stationX(bodyLength, 0.70), evaluateDorsalY(profile, 0.70) - 0.024, 0],
            [stationX(bodyLength, 0.88), evaluateDorsalY(profile, 0.88) - 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.42), 0.76, 0],
            [stationX(bodyLength, 0.74), 0.96, 0],
            [-1.14, 0.62, 0],
            [stationX(bodyLength, 0.96), 0.28, 0],
          ],
          baseThickness: 0.018,
          tipThickness: 0.0018,
          subdivisionsU: 14,
          subdivisionsV: 24,
          flexWeight: 1.35,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );

    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.40), evaluateVentralY(profile, 0.40) + 0.028, 0],
            [stationX(bodyLength, 0.58), evaluateVentralY(profile, 0.58) + 0.026, 0],
            [stationX(bodyLength, 0.76), evaluateVentralY(profile, 0.76) + 0.022, 0],
            [stationX(bodyLength, 0.89), evaluateVentralY(profile, 0.89) + 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.54), -0.78, 0],
            [stationX(bodyLength, 0.78), -0.94, 0],
            [-1.12, -0.58, 0],
            [stationX(bodyLength, 0.96), -0.26, 0],
          ],
          baseThickness: 0.018,
          tipThickness: 0.0018,
          subdivisionsU: 14,
          subdivisionsV: 24,
          flexWeight: 1.35,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  }

  // Caudal Tail (deep dramatic swallowtail for Banggai; graceful rounded/lyre fan for Angelfishes)
  const tailBaseX = -bodyLength * 0.465;
  const tailTipX = tailBaseX - (isBanggai ? 0.56 : 0.38);
  const caudalOuter: [number, number, number][] = isBanggai
    ? [
        [tailTipX, 0.42, 0],
        [tailTipX + 0.16, 0.18, 0],
        [tailBaseX - 0.14, 0.0, 0],
        [tailTipX + 0.16, -0.18, 0],
        [tailTipX, -0.42, 0],
      ]
    : [
        [tailTipX + 0.05, 0.28, 0],
        [tailTipX, 0.16, 0],
        [tailTipX + 0.02, 0.0, 0],
        [tailTipX, -0.16, 0],
        [tailTipX + 0.05, -0.28, 0],
      ];
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [tailBaseX, 0.092, 0],
          [tailBaseX - 0.028, 0.0, 0],
          [tailBaseX, -0.092, 0],
        ],
        outerCurve: caudalOuter,
        baseThickness: 0.018,
        tipThickness: 0.002,
        subdivisionsU: 12,
        subdivisionsV: 22,
        flexWeight: 1.18,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Paired Delicate Pectoral Fins
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: 0.30,
    y: -0.06,
    embedZ: 0.014,
    rootCurvePosZ: [
      [0.022, 0.048, 0],
      [0.0, 0.0, 0],
      [-0.018, -0.048, 0],
    ],
    outerCurvePosZ: [
      [-0.12, 0.11, 0.24],
      [-0.32, 0.03, 0.26],
      [-0.28, -0.10, 0.16],
    ],
    baseThickness: 0.012,
    tipThickness: 0.0018,
    camber: 0.014,
    flexWeight: 1.0,
    material: pairedFinMatRes.material,
  });

  // Paired Long Graceful Angelfish Pelvic Ribbon Streamers
  const pelvLen = isFlame ? 0.26 : 0.44;
  const pelvicRig = createMirroredPairedFinRig(group, profile, {
    name: 'pelvic',
    u: 0.32,
    y: evaluateVentralY(profile, 0.32) + 0.03,
    embedZ: 0.01,
    rootCurvePosZ: [
      [0.028, 0.01, 0],
      [-0.035, -0.01, 0],
    ],
    outerCurvePosZ: [
      [-pelvLen * 0.38, -pelvLen * 0.92, 0.08],
      [-pelvLen * 0.72, -pelvLen * 0.84, 0.06],
      [-pelvLen * 0.52, -pelvLen * 0.38, 0.04],
    ],
    baseThickness: 0.012,
    tipThickness: 0.0016,
    flexWeight: 1.25,
    material: pairedFinMatRes.material,
  });

  // Regal Eyes nested cleanly inside the head / royal eye-mask band (u ≈ 0.17)
  const uEye = 0.175;
  const yEye = isFlame ? 0.11 : 0.14;
  const eyeRadius = isBanggai ? 0.082 : 0.072;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: isFlame ? '#fb923c' : isBanggai ? '#f1f5f9' : '#fde047',
    yawOffset: 0.22,
  });
  group.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: isHeroRegal ? 1.12 : 1.04,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const ampScale = 1 + clamp(params.scaredLevel, 0, 1) * 0.4;
      const scull = Math.sin(params.phase * 1.45) * 0.32 * ampScale;
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);
      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.08 - scull * 0.3, 0.12 + scull, 0);
      pecRig.rightPivot.rotation.set(0.08 + scull * 0.3, -0.12 - scull, 0);

      // Graceful trailing ribbon pelvic sway
      const pelvSway = Math.sin(params.phase * 1.15 - 0.7) * 0.16;
      const bodyZAtPelv = computeCarangiformZ(pelvicRig.u, bodyLength, swimAmp, swimFreq, params);
      pelvicRig.leftPivot.position.z = pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.rightPivot.position.z = -pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.leftPivot.rotation.set(pelvSway * 0.45, 0.05 + pelvSway, -0.06);
      pelvicRig.rightPivot.rotation.set(-pelvSway * 0.45, -0.05 - pelvSway, 0.06);

      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 5. GOLDEN KOI (Hero: golden-koi | Siblings: tancho-koi, striped-catfish)
// ============================================================================

export const buildKoi3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const isCatfish = species.id === 'striped-catfish';
  const bodyLength = isCatfish ? 1.62 : 1.54;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * (isCatfish ? 0.098 : 0.086);
  const swimFreq = isCatfish ? 6.0 : 5.0;

  // Plump cylindrical champion Nishikigoi carp silhouette (broad rounded shoulders!)
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.15, 0, 1), 0.56);
      if (isCatfish) {
        const arch = 0.21 * Math.sin(Math.pow(u, 0.72) * Math.PI);
        return Math.max(0.036, arch * nose + 0.038 * (1 - u * 0.4));
      }
      const arch = 0.285 * Math.sin(Math.pow(u, 0.74) * Math.PI);
      const hump = 0.038 * Math.exp(-Math.pow((u - 0.34) / 0.20, 2));
      return Math.max(0.048, (arch + hump) * nose + 0.066 * Math.pow(u, 2.0));
    },
    ventralY: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.58);
      if (isCatfish) {
        const belly = 0.17 * Math.sin(Math.pow(u, 0.76) * Math.PI);
        return Math.max(0.034, belly * nose + 0.034 * (1 - u * 0.4));
      }
      const belly = 0.255 * Math.sin(Math.pow(u, 0.78) * Math.PI);
      return Math.max(0.046, belly * nose + 0.062 * Math.pow(u, 2.0));
    },
    halfWidthZ: (u) => {
      const nose = Math.pow(clamp(u / 0.13, 0, 1), 0.52);
      if (isCatfish) {
        const head = 0.20 * Math.exp(-Math.pow((u - 0.20) / 0.22, 2));
        const rear = 0.14 * Math.sin(Math.pow(u, 0.72) * Math.PI);
        return Math.max(0.03, (head * 0.65 + rear * 0.55) * nose + 0.032);
      }
      // Broad plump Nishikigoi cylindrical shoulder breadth
      const carp = 0.255 * Math.sin(Math.pow(u, 0.70) * Math.PI);
      return Math.max(0.042, carp * nose + 0.048 * Math.pow(u, 1.8));
    },
    superPower: (u) => (isCatfish ? 2.1 : 2.28 - 0.2 * u),
    spineCurveY: (u) => -0.024 * Math.pow(1 - u, 2.2),
    mouthIndent: {
      uMax: 0.09,
      depth: 0.036,
      yOffset: -0.052,
    },
    operculumFlare: {
      u: 0.24,
      width: 0.056,
      amount: 0.018,
    },
  };

  // Materials — Porcelain Wet Clearcoat Glaze (`clearcoat: 1.0, roughness: 0.16`)
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: isCatfish ? 0.28 : 0.16,
    metalness: 0.08,
    clearcoat: isCatfish ? 0.78 : 1.0,
    clearcoatRoughness: isCatfish ? 0.16 : 0.06,
    bumpScale: 0.032,
    rimColor: isCatfish ? '#fef08a' : '#fffbeb',
    rimStrength: 0.5,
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
    opacity: isCatfish ? 0.88 : 0.80,
    roughness: 0.22,
    clearcoat: 0.86,
    sssStrength: 0.72,
    sssColor: isCatfish ? '#fef08a' : '#fff7ed',
    rimStrength: 0.54,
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
    opacity: isCatfish ? 0.85 : 0.78,
    roughness: 0.22,
    clearcoat: 0.84,
    sssStrength: 0.74,
    sssColor: isCatfish ? '#fde68a' : '#fffbeb',
  });

  const barbelMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    useSpeciesTexture: false,
    color: isCatfish ? '#fde68a' : '#f9d6b8',
    roughness: 0.22,
    clearcoat: 0.88,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
    barbelMatRes.uniforms,
  ];

  // Body mesh
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // Paired Curved 3D Mouth Barbels via `createTaperedTubeGeometry`
  const barbelGroup = new THREE.Group();
  barbelGroup.name = 'koi-barbels';
  group.add(barbelGroup);

  const snoutX = stationX(bodyLength, 0.06);
  const barbelPivots: { pivot: THREE.Group; side: 1 | -1; idx: number }[] = [];

  for (const side of [1, -1] as const) {
    // Primary longer maxillary barbel sweeping gracefully outward & downward
    const p1 = new THREE.Group();
    p1.position.set(snoutX, -0.055, side * 0.088);
    const b1Len = isCatfish ? 0.26 : 0.21;
    const b1Geo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(b1Len * 0.28, -b1Len * 0.26, side * b1Len * 0.42),
        new THREE.Vector3(b1Len * 0.08, -b1Len * 0.62, side * b1Len * 0.76),
        new THREE.Vector3(-b1Len * 0.22, -b1Len * 0.85, side * b1Len * 0.82),
      ],
      (t) => (isCatfish ? 0.015 : 0.013) * Math.pow(1 - t, 0.78) + 0.0022,
      14,
      8,
      true,
    );
    p1.add(new THREE.Mesh(b1Geo, barbelMatRes.material));
    barbelGroup.add(p1);
    barbelPivots.push({ pivot: p1, side, idx: 0 });

    // Secondary cute anterior rostral / chin barbel
    const p2 = new THREE.Group();
    p2.position.set(snoutX + 0.045, isCatfish ? -0.078 : -0.032, side * 0.052);
    const b2Len = isCatfish ? 0.20 : 0.12;
    const b2Geo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(b2Len * 0.42, -b2Len * 0.35, side * b2Len * 0.38),
        new THREE.Vector3(b2Len * 0.16, -b2Len * 0.78, side * b2Len * 0.62),
      ],
      (t) => 0.01 * Math.pow(1 - t, 0.75) + 0.0018,
      10,
      8,
      true,
    );
    p2.add(new THREE.Mesh(b2Geo, barbelMatRes.material));
    barbelGroup.add(p2);
    barbelPivots.push({ pivot: p2, side, idx: 1 });
  }

  // Flowing Silk Veil Dorsal Fin (or eel-catfish dorsal ridge)
  if (isCatfish) {
    // Tall pointed anterior dorsal + long flowing rear eel-catfish ribbon
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.27), evaluateDorsalY(profile, 0.27) - 0.018, 0],
            [stationX(bodyLength, 0.39), evaluateDorsalY(profile, 0.39) - 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.34), evaluateDorsalY(profile, 0.30) + 0.24, 0],
            [stationX(bodyLength, 0.44), evaluateDorsalY(profile, 0.39) + 0.08, 0],
          ],
          baseThickness: 0.015,
          tipThickness: 0.002,
          flexWeight: 1.0,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.50), evaluateDorsalY(profile, 0.50) - 0.014, 0],
            [stationX(bodyLength, 0.75), evaluateDorsalY(profile, 0.75) - 0.014, 0],
            [stationX(bodyLength, 0.99), evaluateDorsalY(profile, 0.99) - 0.012, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.56), evaluateDorsalY(profile, 0.52) + 0.12, 0],
            [stationX(bodyLength, 0.80), evaluateDorsalY(profile, 0.75) + 0.14, 0],
            [-bodyLength * 0.5 - 0.36, 0.05, 0],
          ],
          baseThickness: 0.012,
          tipThickness: 0.0018,
          flexWeight: 1.25,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  } else {
    // Champion Kohaku / Tancho flowing silk veil dorsal fin
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.38), evaluateDorsalY(profile, 0.38) - 0.024, 0],
            [stationX(bodyLength, 0.56), evaluateDorsalY(profile, 0.56) - 0.022, 0],
            [stationX(bodyLength, 0.76), evaluateDorsalY(profile, 0.76) - 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.45), evaluateDorsalY(profile, 0.40) + 0.28, 0],
            [stationX(bodyLength, 0.65), evaluateDorsalY(profile, 0.58) + 0.25, 0],
            [stationX(bodyLength, 0.88), evaluateDorsalY(profile, 0.78) + 0.15, 0],
          ],
          baseThickness: 0.018,
          tipThickness: 0.0018,
          subdivisionsU: 12,
          subdivisionsV: 20,
          flexWeight: 1.28,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  }

  // Flowing Butterfly-Veil Crescent Caudal Tail
  const tailBaseX = -bodyLength * 0.465;
  const tailTipX = tailBaseX - (isCatfish ? 0.38 : 0.50);
  const caudalOuter: [number, number, number][] = isCatfish
    ? [
        [tailTipX + 0.08, 0.13, 0],
        [tailTipX, 0.0, 0],
        [tailTipX + 0.08, -0.13, 0],
      ]
    : [
        [tailTipX, 0.38, 0],
        [tailTipX + 0.06, 0.22, 0],
        [tailTipX + 0.20, 0.0, 0],
        [tailTipX + 0.06, -0.22, 0],
        [tailTipX, -0.38, 0],
      ];
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [tailBaseX, 0.078, 0],
          [tailBaseX - 0.03, 0.0, 0],
          [tailBaseX, -0.078, 0],
        ],
        outerCurve: caudalOuter,
        baseThickness: 0.018,
        tipThickness: 0.0018,
        subdivisionsU: 14,
        subdivisionsV: 24,
        flexWeight: 1.38,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Flowing Silk Anal Fin
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, isCatfish ? 0.54 : 0.68), evaluateVentralY(profile, isCatfish ? 0.54 : 0.68) + 0.018, 0],
          [stationX(bodyLength, 0.78), evaluateVentralY(profile, 0.78) + 0.016, 0],
          [stationX(bodyLength, isCatfish ? 0.98 : 0.87), evaluateVentralY(profile, isCatfish ? 0.98 : 0.87) + 0.014, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, isCatfish ? 0.60 : 0.74), evaluateVentralY(profile, 0.70) - (isCatfish ? 0.12 : 0.20), 0],
          [stationX(bodyLength, 0.84), evaluateVentralY(profile, 0.78) - 0.16, 0],
          [isCatfish ? -bodyLength * 0.5 - 0.35 : stationX(bodyLength, 0.94), isCatfish ? -0.05 : evaluateVentralY(profile, 0.87) - 0.08, 0],
        ],
        baseThickness: 0.014,
        tipThickness: 0.0018,
        subdivisionsU: 10,
        subdivisionsV: 16,
        flexWeight: 1.18,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Iconic Wide Translucent Fan-Silk Koi Pectoral Wings!
  const pecSpan = isCatfish ? 0.28 : 0.44;
  const pecBack = isCatfish ? 0.26 : 0.42;
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: 0.27,
    y: -0.10,
    embedZ: 0.018,
    rootCurvePosZ: [
      [0.04, 0.025, 0],
      [0.0, 0.0, 0],
      [-0.045, -0.022, 0],
    ],
    outerCurvePosZ: [
      [0.06, -0.04, pecSpan * 0.88],
      [-pecBack * 0.38, -0.08, pecSpan],
      [-pecBack * 0.88, -0.10, pecSpan * 0.76],
      [-pecBack, -0.06, pecSpan * 0.34],
    ],
    baseThickness: 0.016,
    tipThickness: 0.0018,
    subdivisionsU: 12,
    subdivisionsV: 18,
    camber: 0.02,
    flexWeight: 1.2,
    material: pairedFinMatRes.material,
  });

  // Broad Silky Paired Pelvic Fins
  const pelvicRig = createMirroredPairedFinRig(group, profile, {
    name: 'pelvic',
    u: 0.48,
    y: evaluateVentralY(profile, 0.48) + 0.025,
    embedZ: 0.012,
    rootCurvePosZ: [
      [0.035, 0.008, 0],
      [-0.045, -0.008, 0],
    ],
    outerCurvePosZ: [
      [-0.08, -0.16, 0.22],
      [-0.25, -0.18, 0.20],
      [-0.30, -0.10, 0.09],
    ],
    baseThickness: 0.012,
    tipThickness: 0.0016,
    camber: 0.012,
    flexWeight: 1.15,
    material: pairedFinMatRes.material,
  });

  // Expressive Koi Eyes
  const uEye = 0.135;
  const yEye = 0.048;
  const eyeRadius = 0.064;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: species.id === 'tancho-koi' ? '#f1f5f9' : isCatfish ? '#fef08a' : '#fbbf24',
    yawOffset: 0.22,
  });
  group.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.06,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      // Serene silky Nishikigoi gliding pectoral fan strokes
      const ampScale = 1 + clamp(params.scaredLevel, 0, 1) * 0.4;
      const glide = Math.sin(params.phase * 1.15) * 0.24 * ampScale;
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);
      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.08 - glide * 0.45, 0.06 + glide * 0.75, -0.05);
      pecRig.rightPivot.rotation.set(0.08 + glide * 0.45, -0.06 - glide * 0.75, 0.05);

      const pelvSway = Math.sin(params.phase * 1.0 - 0.8) * 0.14;
      const bodyZAtPelv = computeCarangiformZ(pelvicRig.u, bodyLength, swimAmp, swimFreq, params);
      pelvicRig.leftPivot.position.z = pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.rightPivot.position.z = -pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.leftPivot.rotation.set(-pelvSway * 0.5, pelvSway, 0);
      pelvicRig.rightPivot.rotation.set(pelvSway * 0.5, -pelvSway, 0);

      // Tactile living barbel sensory trail sway
      const headZ = computeCarangiformZ(0.06, bodyLength, swimAmp, swimFreq, params);
      barbelGroup.position.z = headZ;
      for (const bp of barbelPivots) {
        const w = Math.sin(params.timeSec * 3.2 + bp.idx * 1.1 + bp.side * 0.5) * 0.14;
        bp.pivot.rotation.set(w * 0.45 * bp.side, w * bp.side - params.turnBend * 0.16, w * 0.35);
      }
      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 6. PUFFERFISH (Hero: puffer-fish | Sibling: tiger-puffer)
// ============================================================================

interface PufferSpineRig {
  pivot: THREE.Group;
  cone: THREE.Mesh;
  basePos: THREE.Vector3;
  u: number;
  qTucked: THREE.Quaternion;
  qErect: THREE.Quaternion;
}

export const buildPufferfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const isTiger = species.id === 'tiger-puffer';
  const bodyLength = 1.52;
  const swimMode: SwimMode = 'inflate';
  const swimAmp = bodyLength * 0.072;
  const swimFreq = 5.6;

  // Plump teardrop puffer body with rounded forehead, big elastic belly, and nimble peduncle
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.16, 0, 1), 0.5);
      const dome = (isTiger ? 0.31 : 0.34) * Math.sin(Math.pow(clamp(u / 0.84, 0, 1), 0.72) * Math.PI);
      const peduncle = 0.076 * smoothstep(0.62, 0.96, u);
      return Math.max(0.05, dome * nose + peduncle);
    },
    ventralY: (u) => {
      const nose = Math.pow(clamp(u / 0.17, 0, 1), 0.52);
      const belly = (isTiger ? 0.34 : 0.38) * Math.sin(Math.pow(clamp(u / 0.82, 0, 1), 0.74) * Math.PI);
      const peduncle = 0.072 * smoothstep(0.64, 0.96, u);
      return Math.max(0.048, belly * nose + peduncle);
    },
    halfWidthZ: (u) => {
      const nose = Math.pow(clamp(u / 0.16, 0, 1), 0.5);
      const plump = (isTiger ? 0.32 : 0.36) * Math.sin(Math.pow(clamp(u / 0.82, 0, 1), 0.72) * Math.PI);
      const peduncle = 0.062 * smoothstep(0.66, 0.96, u);
      return Math.max(0.044, plump * nose + peduncle);
    },
    superPower: (u) => 2.28 - 0.32 * smoothstep(0.58, 0.95, u),
    spineCurveY: (u) => 0.025 * Math.pow(1 - u, 2.2),
    mouthIndent: {
      uMax: 0.08,
      depth: 0.026,
      yOffset: -0.02,
    },
  };

  // Materials (`swimMode: 'inflate'` drives 3D spherical puffing via `uScared`!)
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: 0.36,
    metalness: 0.04,
    clearcoat: 0.65,
    clearcoatRoughness: 0.2,
    bumpScale: 0.036,
    rimColor: isTiger ? '#e2e8f0' : '#fef08a',
    rimStrength: 0.44,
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
    opacity: 0.76,
    roughness: 0.24,
    clearcoat: 0.72,
    sssStrength: 0.68,
    sssColor: '#fef9c3',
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
    opacity: 0.72,
    roughness: 0.22,
    clearcoat: 0.74,
    sssStrength: 0.72,
    sssColor: '#fef9c3',
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Body mesh
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // Sculpted Cute Pursed Puffer Lips (mounted on a movable pivot so they ride inflation!)
  const lipsBasePos = new THREE.Vector3(stationX(bodyLength, 0.005) + 0.012, -0.018, 0);
  const lipsPivot = new THREE.Group();
  lipsPivot.name = 'puffer-pursed-lips';
  lipsPivot.position.copy(lipsBasePos);

  const lipMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(isTiger ? '#cbd5e1' : '#fde68a'),
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.75,
    clearcoatRoughness: 0.16,
  });
  const lipTorusGeo = new THREE.TorusGeometry(0.056, 0.024, 12, 22);
  lipTorusGeo.rotateY(Math.PI / 2);
  const lipRing = new THREE.Mesh(lipTorusGeo, lipMat);
  lipRing.scale.set(0.82, 0.76, 1.12);
  lipsPivot.add(lipRing);

  // Cute tiny inner dark oral recess inside pursed lips
  const oralMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2c1610'),
    roughness: 0.85,
  });
  const oralMesh = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), oralMat);
  oralMesh.position.x = -0.015;
  oralMesh.scale.set(0.6, 0.65, 0.9);
  lipsPivot.add(oralMesh);
  group.add(lipsPivot);

  // 28 Radially Mounted Articulated 3D Conical Spines (tucked flat when calm, erect when scared!)
  const spineGeo = new THREE.ConeGeometry(isTiger ? 0.018 : 0.022, isTiger ? 0.105 : 0.155, 7, 1);
  // Shift cone so base sits at y = 0 and tip extends along +Y
  spineGeo.translate(0, (isTiger ? 0.105 : 0.155) * 0.46, 0);
  const spineMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(isTiger ? '#f1f5f9' : '#fffbeb'),
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
  });

  const spineRigs: PufferSpineRig[] = [];
  const upY = new THREE.Vector3(0, 1, 0);
  const rearDir = new THREE.Vector3(-1, 0, 0);
  const spineCenter = new THREE.Vector3(bodyLength * 0.04, 0, 0);

  // 4 well-spaced anatomical rings covering dorsal crest, upper flanks, lower flanks, and elastic belly (28 spines total)
  const spineRings: { u: number; thetas: number[] }[] = [
    // Ring 1 (behind eyes, upper brow & lower cheeks — 6 spines)
    { u: 0.22, thetas: [0.0, 0.58, -0.58, 2.25, -2.25, Math.PI] },
    // Ring 2 (broadest mid-anterior body — 8 spines)
    { u: 0.34, thetas: [0.22, -0.22, 0.88, -0.88, 1.85, -1.85, 2.62, -2.62] },
    // Ring 3 (full rounded mid-posterior dome — 8 spines)
    { u: 0.48, thetas: [0.0, 0.65, -0.65, 1.38, -1.38, 2.15, -2.15, Math.PI] },
    // Ring 4 (tapering rear dome — 6 spines)
    { u: 0.61, thetas: [0.28, -0.28, 1.05, -1.05, 2.35, -2.35] },
  ];

  for (const ring of spineRings) {
    const px = stationX(bodyLength, ring.u);
    const spineY = profile.spineCurveY ? profile.spineCurveY(ring.u) : 0;
    const dH = Math.max(0.01, profile.dorsalY(ring.u));
    const vH = Math.max(0.01, Math.abs(profile.ventralY(ring.u)));
    const hW = Math.max(0.01, profile.halfWidthZ(ring.u));
    const n = profile.superPower ? profile.superPower(ring.u) : 2.0;
    const exp = 2 / n;

    for (const theta of ring.thetas) {
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const ny = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp);
      const nz = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp);
      const py = spineY + (cosT >= 0 ? dH * ny : vH * ny);
      const pz = hW * nz;

      const basePos = new THREE.Vector3(px, py, pz);
      const nOut = basePos.clone().sub(spineCenter).normalize();
      // Slightly embed spine base inside skin so roots never detach
      basePos.addScaledVector(nOut, -0.014);

      // Compute sleek tucked-rearward tangent direction lying nearly flush against the skin
      const tRear = rearDir
        .clone()
        .addScaledVector(nOut, -rearDir.dot(nOut))
        .normalize()
        .addScaledVector(nOut, 0.16)
        .normalize();

      const qErect = new THREE.Quaternion().setFromUnitVectors(upY, nOut);
      const qTucked = new THREE.Quaternion().setFromUnitVectors(upY, tRear);

      const pivot = new THREE.Group();
      pivot.position.copy(basePos);
      pivot.quaternion.copy(qTucked);
      const cone = new THREE.Mesh(spineGeo, spineMat);
      cone.scale.set(0.65, 0.28, 0.65);
      pivot.add(cone);
      group.add(pivot);

      spineRigs.push({ pivot, cone, basePos, u: ring.u, qTucked, qErect });
    }
  }

  // Rear Set Cute Rounded Dorsal & Anal Fins (classic pufferfish silhouette)
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.68), evaluateDorsalY(profile, 0.68) - 0.022, 0],
          [stationX(bodyLength, 0.77), evaluateDorsalY(profile, 0.77) - 0.02, 0],
          [stationX(bodyLength, 0.85), evaluateDorsalY(profile, 0.85) - 0.018, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.73), evaluateDorsalY(profile, 0.70) + 0.19, 0],
          [stationX(bodyLength, 0.83), evaluateDorsalY(profile, 0.78) + 0.21, 0],
          [stationX(bodyLength, 0.91), evaluateDorsalY(profile, 0.85) + 0.11, 0],
        ],
        baseThickness: 0.015,
        tipThickness: 0.002,
        subdivisionsU: 10,
        subdivisionsV: 14,
        flexWeight: 1.0,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.69), evaluateVentralY(profile, 0.69) + 0.022, 0],
          [stationX(bodyLength, 0.78), evaluateVentralY(profile, 0.78) + 0.02, 0],
          [stationX(bodyLength, 0.85), evaluateVentralY(profile, 0.85) + 0.018, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.74), evaluateVentralY(profile, 0.71) - 0.18, 0],
          [stationX(bodyLength, 0.84), evaluateVentralY(profile, 0.78) - 0.19, 0],
          [stationX(bodyLength, 0.91), evaluateVentralY(profile, 0.85) - 0.10, 0],
        ],
        baseThickness: 0.015,
        tipThickness: 0.002,
        subdivisionsU: 10,
        subdivisionsV: 14,
        flexWeight: 1.0,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Cute Rounded Fan Caudal Tail
  const tailBaseX = -bodyLength * 0.465;
  const tailTipX = tailBaseX - 0.39;
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [tailBaseX, 0.072, 0],
          [tailBaseX - 0.028, 0.0, 0],
          [tailBaseX, -0.072, 0],
        ],
        outerCurve: [
          [tailTipX + 0.07, 0.24, 0],
          [tailTipX + 0.01, 0.15, 0],
          [tailTipX, 0.0, 0],
          [tailTipX + 0.01, -0.15, 0],
          [tailTipX + 0.07, -0.24, 0],
        ],
        baseThickness: 0.016,
        tipThickness: 0.002,
        subdivisionsU: 10,
        subdivisionsV: 20,
        flexWeight: 1.15,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Rapid-Fluttering Translucent Pectoral Fans (mounted wide on plump flanks!)
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: 0.34,
    y: -0.02,
    embedZ: 0.022,
    rootCurvePosZ: [
      [0.022, 0.068, 0],
      [0.0, 0.0, 0],
      [-0.022, -0.068, 0],
    ],
    outerCurvePosZ: [
      [-0.08, 0.14, 0.22],
      [-0.25, 0.06, 0.26],
      [-0.26, -0.06, 0.25],
      [-0.12, -0.13, 0.18],
    ],
    baseThickness: 0.014,
    tipThickness: 0.0018,
    camber: 0.014,
    flexWeight: 1.0,
    material: pairedFinMatRes.material,
  });

  // Big Expressive Glossy Puffer Eyes
  const uEye = 0.165;
  const yEye = 0.115;
  const eyeRadius = 0.096;
  const eyeBaseZ = computeEyePlacementZ(profile, uEye, yEye, eyeRadius);
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: eyeBaseZ,
    radius: eyeRadius,
    irisColor: isTiger ? '#fef08a' : '#7dd3fc',
    yawOffset: 0.32,
  });
  group.add(eyes);

  // Scratch vectors to avoid per-frame allocations
  const tmpOffset = new THREE.Vector3();
  const tmpEyeRefPos = new THREE.Vector3(stationX(bodyLength, uEye), yEye, eyeBaseZ);
  const tmpPecRefPos = new THREE.Vector3(pecRig.baseX, pecRig.baseY, pecRig.baseZ);
  const eyeChildren = eyes.children; // [posZ eye, negZ eye]

  return {
    group,
    species,
    hitRadiusScale: 1.06,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const scared = clamp(params.scaredLevel, 0, 1);
      const erectT = smoothstep(0.02, 0.85, scared);

      // Update all 28 articulated conical spines: tucked flat when calm -> radially erect & pushed outward when inflated!
      const puffSwimAmp = swimAmp * (1 + scared * 0.58);
      for (let i = 0; i < spineRigs.length; i++) {
        const rig = spineRigs[i];
        computePufferInflateOffset(rig.basePos, rig.u, bodyLength, scared, tmpOffset);
        const t = clamp(rig.u, 0, 1.5);
        const waveZ =
          Math.sin(t * swimFreq - params.phase) * puffSwimAmp * Math.pow(t, 1.95) +
          clamp(params.turnBend, -1.25, 1.25) * bodyLength * 0.18 * Math.pow(t, 1.5);
        rig.pivot.position.set(
          rig.basePos.x + tmpOffset.x,
          rig.basePos.y + tmpOffset.y,
          rig.basePos.z + tmpOffset.z + waveZ,
        );
        rig.pivot.quaternion.slerpQuaternions(rig.qTucked, rig.qErect, erectT);
        const sLat = 0.65 + erectT * 0.42;
        const sLen = 0.28 + erectT * 0.98;
        rig.cone.scale.set(sLat, sLen, sLat);
      }

      // Track pursed lips outward on snout during inflation
      computePufferInflateOffset(lipsBasePos, 0.01, bodyLength, scared, tmpOffset);
      lipsPivot.position.set(
        lipsBasePos.x + tmpOffset.x,
        lipsBasePos.y + tmpOffset.y,
        lipsBasePos.z + tmpOffset.z,
      );

      // Track eyes symmetrically outward with inflated cheeks so they stay wide-eyed & expressive!
      computePufferInflateOffset(tmpEyeRefPos, uEye, bodyLength, scared, tmpOffset);
      if (eyeChildren.length >= 2) {
        eyeChildren[0].position.set(
          tmpEyeRefPos.x + tmpOffset.x,
          tmpEyeRefPos.y + tmpOffset.y,
          eyeBaseZ + tmpOffset.z,
        );
        eyeChildren[1].position.set(
          tmpEyeRefPos.x + tmpOffset.x,
          tmpEyeRefPos.y + tmpOffset.y,
          -(eyeBaseZ + tmpOffset.z),
        );
      }

      // Rapid hummingbird-like puffer pectoral flutter + inflation tracking
      computePufferInflateOffset(tmpPecRefPos, pecRig.u, bodyLength, scared, tmpOffset);
      const flutter = Math.sin(params.phase * 3.25) * (0.42 + scared * 0.22);
      pecRig.leftPivot.position.set(
        pecRig.baseX + tmpOffset.x,
        pecRig.baseY + tmpOffset.y,
        pecRig.baseZ + tmpOffset.z,
      );
      pecRig.rightPivot.position.set(
        pecRig.baseX + tmpOffset.x,
        pecRig.baseY + tmpOffset.y,
        -(pecRig.baseZ + tmpOffset.z),
      );
      pecRig.leftPivot.rotation.set(-0.08 - flutter * 0.4, 0.16 + flutter, 0);
      pecRig.rightPivot.rotation.set(0.08 + flutter * 0.4, -0.16 - flutter, 0);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 7. LIONFISH (Hero: lion-fish — 13 individually curved venomous dorsal feather-spines!)
// ============================================================================

export const buildLionfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 1.48;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.068;
  const swimFreq = 4.7;

  // Sculpted banded scorpionfish body profile
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 46,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.15, 0, 1), 0.52);
      const browDip = -0.025 * Math.exp(-Math.pow((u - 0.11) / 0.06, 2));
      const arch = 0.295 * Math.sin(Math.pow(u, 0.76) * Math.PI);
      const peduncle = 0.072 * Math.pow(u, 2.2);
      return Math.max(0.044, (arch + browDip) * nose + peduncle);
    },
    ventralY: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.56);
      const belly = 0.265 * Math.sin(Math.pow(u, 0.8) * Math.PI);
      const peduncle = 0.068 * Math.pow(u, 2.2);
      return Math.max(0.044, belly * nose + peduncle);
    },
    halfWidthZ: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.52);
      const w = 0.22 * Math.sin(Math.pow(u, 0.72) * Math.PI);
      return Math.max(0.036, w * nose + 0.042 * Math.pow(u, 1.8));
    },
    superPower: () => 2.02,
    spineCurveY: (u) => 0.03 * Math.pow(1 - u, 2.2),
    mouthIndent: {
      uMax: 0.095,
      depth: 0.036,
      yOffset: 0.012,
    },
    operculumFlare: {
      u: 0.26,
      width: 0.056,
      amount: 0.024,
    },
  };

  // Materials
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: 0.28,
    metalness: 0.1,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
    bumpScale: 0.032,
    rimColor: '#fda4af',
    rimStrength: 0.48,
  });

  // Banded maroon-and-ivory spine plumes (uses finAlbedoMap which paints 10 zebra cross-bars along u!)
  const spinePlumeMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    opacity: 0.96,
    depthWrite: true,
    roughness: 0.26,
    clearcoat: 0.74,
    sssColor: '#fb7185',
    sssStrength: 0.52,
    side: THREE.FrontSide,
  });

  // Delicate translucent feather-webbing along dorsal spines
  const webMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    opacity: 0.68,
    roughness: 0.26,
    clearcoat: 0.72,
    sssColor: '#fda4af',
    sssStrength: 0.72,
  });

  // Broad fanned zebra-striped pectoral wing membrane & rays (`followBodyWave: false`)
  const pecWingMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    opacity: 0.84,
    roughness: 0.24,
    clearcoat: 0.76,
    sssColor: '#fda4af',
    sssStrength: 0.68,
  });

  const pecRayMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    opacity: 0.96,
    depthWrite: true,
    roughness: 0.24,
    clearcoat: 0.78,
    sssColor: '#fff1f2',
    sssStrength: 0.45,
    side: THREE.FrontSide,
  });

  // Translucent gossamer caudal / soft-dorsal / anal fins
  const gossamerFinMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: '#fff1f2',
    opacity: 0.66,
    roughness: 0.22,
    clearcoat: 0.76,
    sssColor: '#fda4af',
    sssStrength: 0.75,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    spinePlumeMatRes.uniforms,
    webMatRes.uniforms,
    pecWingMatRes.uniforms,
    pecRayMatRes.uniforms,
    gossamerFinMatRes.uniforms,
  ];

  // Body mesh
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // 13 Individually Curved Tall 3D Venomous Dorsal Feather-Spines + Delicate Translucent Webbing!
  const spineCount = 13;
  const spineBases: THREE.Vector3[] = [];
  const spineMids: THREE.Vector3[] = [];

  for (let i = 0; i < spineCount; i++) {
    const t = i / (spineCount - 1); // 0..1 across dorsal spine crest
    const u = 0.21 + t * 0.50; // u ∈ [0.21, 0.71]
    const bx = stationX(bodyLength, u);
    const by = evaluateDorsalY(profile, u) - 0.022;

    // Dramatic fan crown height envelope (tallest spines 3..7 up to +0.62 above back!)
    const hEnv = 0.36 + 0.27 * Math.sin(Math.pow(t, 0.76) * Math.PI);
    // Fan lean: front 2 spines sweep slightly forward, mid-rear spines sweep gracefully back!
    const xSweep = (0.14 - t * 0.44) * hEnv;
    // Natural alternating ±Z feather splay so the crown looks wildly sculptural in 360°!
    const zSplay = (i % 2 === 0 ? 1 : -1) * (0.028 + 0.024 * Math.sin(t * Math.PI));

    const p0 = new THREE.Vector3(bx, by, 0);
    const p1 = new THREE.Vector3(bx + xSweep * 0.35, by + hEnv * 0.42, zSplay * 0.45);
    const p2 = new THREE.Vector3(bx + xSweep * 0.82 - 0.03, by + hEnv * 0.80, zSplay * 0.92);
    const p3 = new THREE.Vector3(bx + xSweep * 1.15 - 0.08, by + hEnv, zSplay);

    const spineTubeGeo = alignTubeSpineWeights(
      createTaperedTubeGeometry(
        [p0, p1, p2, p3],
        (s) => 0.0155 * Math.pow(1 - s, 0.78) + 0.0022,
        12,
        7,
        true,
      ),
      bodyLength,
      1.15,
    );
    const spineMesh = new THREE.Mesh(spineTubeGeo, spinePlumeMatRes.material);
    spineMesh.name = `dorsal-spine-${i + 1}`;
    group.add(spineMesh);

    // Individual trailing translucent feather-banner membrane behind each tall spine!
    const bannerGeo = createCurvedFinGeometry({
      rootCurve: [
        [p0.x, p0.y, p0.z],
        [p1.x, p1.y, p1.z],
        [p2.x, p2.y, p2.z],
        [p3.x, p3.y, p3.z],
      ],
      outerCurve: [
        [p0.x - 0.045, p0.y + 0.02, p0.z],
        [p1.x - 0.068, p1.y - 0.01, p1.z * 0.9],
        [p2.x - 0.056, p2.y - 0.015, p2.z * 0.9],
        [p3.x - 0.018, p3.y - 0.02, p3.z],
      ],
      baseThickness: 0.004,
      tipThickness: 0.0014,
      subdivisionsU: 5,
      subdivisionsV: 10,
      flexWeight: 1.15,
      bodyLength,
    });
    group.add(new THREE.Mesh(bannerGeo, webMatRes.material));

    spineBases.push(p0);
    spineMids.push(p1);
  }

  // Continuous scalloped translucent lower dorsal web uniting the bases of all 13 spines
  const webRoot: [number, number, number][] = [];
  const webOuter: [number, number, number][] = [];
  for (let i = 0; i < spineCount; i += 2) {
    webRoot.push([spineBases[i].x, spineBases[i].y, 0]);
    webOuter.push([spineMids[i].x, spineMids[i].y * 0.92, 0]);
  }
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: webRoot,
        outerCurve: webOuter,
        baseThickness: 0.01,
        tipThickness: 0.0018,
        subdivisionsU: 6,
        subdivisionsV: 20,
        flexWeight: 0.85,
        bodyLength,
      }),
      webMatRes.material,
    ),
  );

  // Subtle Iconic Lionfish Supraorbital Brow Tassels above the eyes
  const uBrow = 0.16;
  const browY = evaluateDorsalY(profile, uBrow) - 0.02;
  const browZ = evaluateLoftSurfaceZ(profile, uBrow, browY) * 0.62;
  for (const side of [1, -1] as const) {
    const tasselGeo = alignTubeSpineWeights(
      createTaperedTubeGeometry(
        [
          new THREE.Vector3(stationX(bodyLength, uBrow), browY, side * browZ),
          new THREE.Vector3(stationX(bodyLength, uBrow) + 0.04, browY + 0.11, side * (browZ + 0.04)),
          new THREE.Vector3(stationX(bodyLength, uBrow) + 0.01, browY + 0.19, side * (browZ + 0.06)),
        ],
        (t) => 0.012 * Math.pow(1 - t, 0.75) + 0.002,
        8,
        6,
        true,
      ),
      bodyLength,
      0.8,
    );
    group.add(new THREE.Mesh(tasselGeo, spinePlumeMatRes.material));
  }

  // Soft Posterior Translucent Dorsal Fin
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.72), evaluateDorsalY(profile, 0.72) - 0.018, 0],
          [stationX(bodyLength, 0.82), evaluateDorsalY(profile, 0.82) - 0.016, 0],
          [stationX(bodyLength, 0.91), evaluateDorsalY(profile, 0.91) - 0.014, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.78), evaluateDorsalY(profile, 0.74) + 0.28, 0],
          [stationX(bodyLength, 0.90), evaluateDorsalY(profile, 0.82) + 0.25, 0],
          [stationX(bodyLength, 0.99), evaluateDorsalY(profile, 0.91) + 0.13, 0],
        ],
        baseThickness: 0.012,
        tipThickness: 0.0018,
        subdivisionsU: 10,
        subdivisionsV: 14,
        flexWeight: 1.2,
        bodyLength,
      }),
      gossamerFinMatRes.material,
    ),
  );

  // Translucent Lacy Anal Fin
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.60), evaluateVentralY(profile, 0.60) + 0.018, 0],
          [stationX(bodyLength, 0.76), evaluateVentralY(profile, 0.76) + 0.016, 0],
          [stationX(bodyLength, 0.90), evaluateVentralY(profile, 0.90) + 0.014, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.68), evaluateVentralY(profile, 0.62) - 0.28, 0],
          [stationX(bodyLength, 0.85), evaluateVentralY(profile, 0.78) - 0.26, 0],
          [stationX(bodyLength, 0.97), evaluateVentralY(profile, 0.90) - 0.12, 0],
        ],
        baseThickness: 0.012,
        tipThickness: 0.0018,
        subdivisionsU: 10,
        subdivisionsV: 16,
        flexWeight: 1.2,
        bodyLength,
      }),
      gossamerFinMatRes.material,
    ),
  );

  // Gossamer Fan Caudal Tail
  const tailBaseX = -bodyLength * 0.465;
  const tailTipX = tailBaseX - 0.44;
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [tailBaseX, 0.075, 0],
          [tailBaseX - 0.025, 0.0, 0],
          [tailBaseX, -0.075, 0],
        ],
        outerCurve: [
          [tailTipX + 0.09, 0.31, 0],
          [tailTipX + 0.01, 0.19, 0],
          [tailTipX, 0.0, 0],
          [tailTipX + 0.01, -0.19, 0],
          [tailTipX + 0.09, -0.31, 0],
        ],
        baseThickness: 0.015,
        tipThickness: 0.0018,
        subdivisionsU: 12,
        subdivisionsV: 20,
        flexWeight: 1.25,
        bodyLength,
      }),
      gossamerFinMatRes.material,
    ),
  );

  // Broad Fanned Zebra-Striped Pectoral Wings + 6 Individually Curved Feather Rays per Wing!
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: 0.29,
    y: -0.04,
    embedZ: 0.018,
    rootCurvePosZ: [
      [0.035, 0.068, 0],
      [0.0, 0.0, 0],
      [-0.035, -0.068, 0],
    ],
    outerCurvePosZ: [
      [0.14, 0.22, 0.56],
      [-0.14, 0.12, 0.68],
      [-0.44, -0.04, 0.64],
      [-0.58, -0.20, 0.44],
      [-0.44, -0.26, 0.22],
    ],
    baseThickness: 0.014,
    tipThickness: 0.0018,
    subdivisionsU: 12,
    subdivisionsV: 20,
    camber: 0.024,
    flexWeight: 1.15,
    material: pecWingMatRes.material,
  });

  // Add 6 sweeping 3D zebra-banded feather-plume rays extending gracefully across & past each pectoral wing
  const pecRayTargets: [number, number, number][] = [
    [0.18, 0.28, 0.64],
    [-0.04, 0.19, 0.74],
    [-0.28, 0.06, 0.76],
    [-0.48, -0.07, 0.70],
    [-0.62, -0.20, 0.52],
    [-0.52, -0.28, 0.30],
  ];
  for (const side of [1, -1] as const) {
    const pivot = side > 0 ? pecRig.leftPivot : pecRig.rightPivot;
    for (let r = 0; r < pecRayTargets.length; r++) {
      const [tx, ty, tz] = pecRayTargets[r];
      const frac = r / (pecRayTargets.length - 1);
      const ry0 = (0.5 - frac) * 0.12;
      const rx0 = (0.5 - frac) * 0.05;
      const rayGeo = createTaperedTubeGeometry(
        [
          new THREE.Vector3(rx0, ry0, 0),
          new THREE.Vector3((rx0 + tx) * 0.45, (ry0 + ty) * 0.55 + 0.04, side * tz * 0.52),
          new THREE.Vector3(tx, ty, side * tz),
        ],
        (s) => 0.0115 * Math.pow(1 - s, 0.75) + 0.002,
        10,
        6,
        true,
      );
      pivot.add(new THREE.Mesh(rayGeo, pecRayMatRes.material));
    }
  }

  // Sweeping Banded Pelvic Fan Fins
  const pelvicRig = createMirroredPairedFinRig(group, profile, {
    name: 'pelvic',
    u: 0.34,
    y: evaluateVentralY(profile, 0.34) + 0.03,
    embedZ: 0.012,
    rootCurvePosZ: [
      [0.04, 0.012, 0],
      [-0.05, -0.012, 0],
    ],
    outerCurvePosZ: [
      [-0.08, -0.32, 0.18],
      [-0.30, -0.38, 0.22],
      [-0.44, -0.22, 0.12],
    ],
    baseThickness: 0.012,
    tipThickness: 0.0018,
    camber: 0.014,
    flexWeight: 1.15,
    material: pecWingMatRes.material,
  });

  // Fierce Golden-Amber Lionfish Eyes (aligned cleanly with ocular zebra band u ≈ 0.185)
  const uEye = 0.185;
  const yEye = 0.098;
  const eyeRadius = 0.072;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: '#fbbf24',
    yawOffset: 0.25,
  });
  group.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.18,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      // Regal slow hypnotic lionfish hovering wing sweeps
      const ampScale = 1 + clamp(params.scaredLevel, 0, 1) * 0.35;
      const sweep = Math.sin(params.phase * 0.95) * 0.22 * ampScale;
      const lift = Math.cos(params.phase * 0.95) * 0.12 * ampScale;
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);

      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.06 - lift, 0.08 + sweep, -0.04);
      pecRig.rightPivot.rotation.set(0.06 + lift, -0.08 - sweep, 0.04);

      const pelvSway = Math.sin(params.phase * 0.9 - 0.7) * 0.14;
      const bodyZAtPelv = computeCarangiformZ(pelvicRig.u, bodyLength, swimAmp, swimFreq, params);
      pelvicRig.leftPivot.position.z = pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.rightPivot.position.z = -pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.leftPivot.rotation.set(-pelvSway * 0.5, 0.05 + pelvSway, 0);
      pelvicRig.rightPivot.rotation.set(pelvSway * 0.5, -0.05 - pelvSway, 0);

      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 8. ANGLERFISH (Hero: anglerfish | Sibling: fangtooth)
// ============================================================================

export const buildAnglerfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const isFangtooth = species.id === 'fangtooth' || species.traits?.headStyle === 'fangtooth';
  const bodyLength = isFangtooth ? 1.50 : 1.44;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * (isFangtooth ? 0.078 : 0.068);
  const swimFreq = 4.6;

  // Craggy abyssal globular body (or armored Fangtooth deep-sea profile)
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.45);
      if (isFangtooth) {
        const hump = 0.35 * Math.sin(Math.pow(clamp(u / 0.9, 0, 1), 0.65) * Math.PI);
        return Math.max(0.055, hump * nose + 0.072 * smoothstep(0.65, 1.0, u));
      }
      // Hero Humpback Anglerfish: massive bulbous craggy anterior globe tapering to compact peduncle
      const globe = 0.41 * Math.sin(Math.pow(clamp(u / 0.80, 0, 1), 0.66) * Math.PI);
      const peduncle = 0.088 * smoothstep(0.60, 0.96, u);
      return Math.max(0.058, globe * nose + peduncle);
    },
    ventralY: (u) => {
      const nose = Math.pow(clamp(u / 0.15, 0, 1), 0.46);
      if (isFangtooth) {
        const belly = 0.33 * Math.sin(Math.pow(clamp(u / 0.88, 0, 1), 0.7) * Math.PI);
        return Math.max(0.055, belly * nose + 0.068 * smoothstep(0.66, 1.0, u));
      }
      const belly = 0.45 * Math.sin(Math.pow(clamp(u / 0.78, 0, 1), 0.68) * Math.PI);
      const peduncle = 0.084 * smoothstep(0.62, 0.96, u);
      return Math.max(0.056, belly * nose + peduncle);
    },
    halfWidthZ: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.46);
      if (isFangtooth) {
        const w = 0.25 * Math.sin(Math.pow(clamp(u / 0.88, 0, 1), 0.66) * Math.PI);
        return Math.max(0.044, w * nose + 0.048 * smoothstep(0.66, 1.0, u));
      }
      const globe = 0.375 * Math.sin(Math.pow(clamp(u / 0.80, 0, 1), 0.66) * Math.PI);
      const peduncle = 0.064 * smoothstep(0.64, 0.96, u);
      return Math.max(0.046, globe * nose + peduncle);
    },
    superPower: (u) => (isFangtooth ? 1.88 : 2.25 - 0.3 * smoothstep(0.55, 0.95, u)),
    spineCurveY: (u) => -0.02 * Math.sin(u * Math.PI),
    mouthIndent: {
      uMax: 0.24,
      depth: isFangtooth ? 0.11 : 0.15,
      yOffset: -0.015,
    },
    operculumFlare: {
      u: 0.34,
      width: 0.075,
      amount: 0.022,
    },
  };

  // Materials — craggy obsidian-plum abyssal skin with glowing icy-cyan sensory pores
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: isFangtooth ? 0.44 : 0.54,
    metalness: isFangtooth ? 0.22 : 0.08,
    clearcoat: 0.42,
    clearcoatRoughness: 0.28,
    bumpScale: 0.048,
    emissiveIntensity: isFangtooth ? 0.0 : 1.35,
    rimColor: isFangtooth ? '#94a3b8' : '#67e8f9',
    rimStrength: isFangtooth ? 0.42 : 0.58,
    causticsIntensity: 0.16,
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
    opacity: 0.78,
    roughness: 0.38,
    clearcoat: 0.46,
    sssColor: isFangtooth ? '#64748b' : '#4c1d95',
    sssStrength: 0.45,
    rimColor: '#67e8f9',
    rimStrength: 0.44,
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
    opacity: 0.76,
    roughness: 0.38,
    clearcoat: 0.45,
    sssColor: '#4c1d95',
    sssStrength: 0.42,
  });

  const jawMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    useSpeciesTexture: false,
    color: isFangtooth ? '#1e293b' : '#1b1538',
    roughness: 0.52,
    metalness: 0.12,
    clearcoat: 0.44,
    rimColor: isFangtooth ? '#94a3b8' : '#38bdf8',
    rimStrength: 0.48,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
    jawMatRes.uniforms,
  ];

  // Main craggy abyssal body mesh
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // Sculpted Cavernous Lower Jaw Mandible + Dark Abyssal Throat Cavity + Needle Fang Arrays!
  const jawGroup = new THREE.Group();
  jawGroup.name = 'abyssal-jaw-assembly';
  group.add(jawGroup);

  const jawWidth = isFangtooth ? 0.20 : 0.285;
  const jawFrontX = bodyLength * 0.5 + (isFangtooth ? 0.04 : 0.075);
  const jawBackX = bodyLength * 0.5 - (isFangtooth ? 0.24 : 0.28);

  // Dark cavernous interior throat backdrop recessed behind teeth
  const throatMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#04050c'),
    roughness: 0.95,
    metalness: 0.0,
  });
  const throatMesh = new THREE.Mesh(new THREE.SphereGeometry(jawWidth * 0.78, 16, 12), throatMat);
  throatMesh.position.set(jawBackX + 0.08, -0.02, 0);
  throatMesh.scale.set(0.85, 0.72, 0.96);
  jawGroup.add(throatMesh);

  // Sculpted thick horseshoe lower jaw arch (prognathous jutting abyssal mandible!)
  const lowerMandibleGeo = alignTubeSpineWeights(
    createTaperedTubeGeometry(
      [
        new THREE.Vector3(jawBackX, -0.14, -jawWidth * 0.92),
        new THREE.Vector3((jawBackX + jawFrontX) * 0.5, -0.21, -jawWidth * 0.86),
        new THREE.Vector3(jawFrontX, -0.145, -jawWidth * 0.34),
        new THREE.Vector3(jawFrontX + 0.025, -0.12, 0),
        new THREE.Vector3(jawFrontX, -0.145, jawWidth * 0.34),
        new THREE.Vector3((jawBackX + jawFrontX) * 0.5, -0.21, jawWidth * 0.86),
        new THREE.Vector3(jawBackX, -0.14, jawWidth * 0.92),
      ],
      (t) => 0.048 + 0.024 * Math.sin(t * Math.PI),
      22,
      10,
      true,
    ),
    bodyLength,
    0.0,
  );
  group.add(new THREE.Mesh(lowerMandibleGeo, jawMatRes.material));

  // Upper jaw brow lip ridge framing the top fang arcade
  const upperLipGeo = alignTubeSpineWeights(
    createTaperedTubeGeometry(
      [
        new THREE.Vector3(jawBackX + 0.02, 0.04, -jawWidth * 0.84),
        new THREE.Vector3(jawFrontX - 0.06, 0.11, -jawWidth * 0.62),
        new THREE.Vector3(jawFrontX - 0.03, 0.125, 0),
        new THREE.Vector3(jawFrontX - 0.06, 0.11, jawWidth * 0.62),
        new THREE.Vector3(jawBackX + 0.02, 0.04, jawWidth * 0.84),
      ],
      (t) => 0.032 + 0.012 * Math.sin(t * Math.PI),
      18,
      8,
      true,
    ),
    bodyLength,
    0.0,
  );
  group.add(new THREE.Mesh(upperLipGeo, jawMatRes.material));

  // Upper & Lower Rows of Translucent Curved Glassy Needle Fangs (`ConeGeometry`)
  const fangUnitGeo = new THREE.ConeGeometry(0.017, 1.0, 7, 1);
  fangUnitGeo.translate(0, 0.48, 0); // Base at y = 0, needle tip at y = +0.98
  const fangMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#e6f4ff'),
    emissive: new THREE.Color(isFangtooth ? '#334155' : '#164e63'),
    emissiveIntensity: 0.25,
    roughness: 0.12,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.88,
  });

  const upAxis = new THREE.Vector3(0, 1, 0);
  const placeFang = (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    length: number,
    radiusScale: number,
  ) => {
    const fang = new THREE.Mesh(fangUnitGeo, fangMat);
    fang.position.copy(origin);
    fang.quaternion.setFromUnitVectors(upAxis, dir.clone().normalize());
    fang.scale.set(radiusScale, length, radiusScale);
    jawGroup.add(fang);
  };

  // Lower jaw fang row (dramatic inward-curving needle fangs!)
  const lowerAngles = [-1.18, -0.88, -0.58, -0.28, -0.09, 0.09, 0.28, 0.58, 0.88, 1.18];
  for (let i = 0; i < lowerAngles.length; i++) {
    const a = lowerAngles[i];
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const fx = jawBackX + 0.04 + (jawFrontX - jawBackX - 0.02) * Math.pow(Math.max(0, cosA), 0.72);
    const fz = sinA * jawWidth * 0.86;
    const fy = -0.145 + 0.03 * cosA;
    // Fangtooth has iconic colossal front saber fangs!
    const isHeroSaber = isFangtooth && Math.abs(Math.abs(a) - 0.28) < 0.05;
    const fangLen = isHeroSaber
      ? 0.255
      : (isFangtooth ? 0.13 : 0.125) + 0.068 * Math.pow(cosA, 1.2) + (i % 2 === 0 ? 0.022 : -0.015);
    const fangRad = isHeroSaber ? 1.22 : 0.78 + 0.25 * cosA;
    // Curve inward toward mouth throat and upward!
    const dir = new THREE.Vector3(-0.32 - 0.16 * cosA, 1.0, -sinA * 0.24);
    placeFang(new THREE.Vector3(fx, fy, fz), dir, fangLen, fangRad);
  }

  // Upper jaw fang row (interlocking downward-inward glassy needles!)
  const upperAngles = [-1.05, -0.74, -0.44, -0.16, 0.16, 0.44, 0.74, 1.05];
  for (let i = 0; i < upperAngles.length; i++) {
    const a = upperAngles[i];
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const fx = jawBackX + 0.06 + (jawFrontX - jawBackX - 0.08) * Math.pow(Math.max(0, cosA), 0.74);
    const fz = sinA * jawWidth * 0.76;
    const fy = 0.075 + 0.032 * cosA;
    const isUpperSaber = isFangtooth && Math.abs(Math.abs(a) - 0.44) < 0.05;
    const fangLen = isUpperSaber
      ? 0.20
      : (isFangtooth ? 0.105 : 0.095) + 0.052 * cosA + (i % 2 === 0 ? 0.016 : -0.01);
    const fangRad = isUpperSaber ? 1.1 : 0.72 + 0.22 * cosA;
    const dir = new THREE.Vector3(-0.34 - 0.12 * cosA, -1.0, -sinA * 0.22);
    placeFang(new THREE.Vector3(fx, fy, fz), dir, fangLen, fangRad);
  }

  // Arching 3D `illicium` Fishing Rod + Glowing Cyan `esca` Bioluminescent Lantern (hero anglerfish only!)
  let lurePivot: THREE.Group | null = null;
  let escaCoreMat: THREE.MeshStandardMaterial | null = null;
  let escaInnerBloom: THREE.Sprite | null = null;
  let escaInnerBloomMat: THREE.SpriteMaterial | null = null;
  let escaOuterBloom: THREE.Sprite | null = null;
  let escaOuterBloomMat: THREE.SpriteMaterial | null = null;

  if (!isFangtooth) {
    lurePivot = new THREE.Group();
    lurePivot.name = 'angler-lure-rig';
    const rootU = 0.20;
    lurePivot.position.set(stationX(bodyLength, rootU), evaluateDorsalY(profile, rootU) - 0.03, 0);
    group.add(lurePivot);

    // Arching 3D `illicium` fishing stalk sweeping high above forehead and dangling over the jaws
    const escaTip = new THREE.Vector3(0.56, 0.12, 0);
    const rodGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.06, 0.26, 0),
        new THREE.Vector3(0.28, 0.41, 0),
        new THREE.Vector3(0.49, 0.31, 0),
        escaTip,
      ],
      (t) => 0.025 * Math.pow(1 - t, 0.65) + 0.0085,
      20,
      10,
      true,
    );
    const rodMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#272356'),
      emissive: new THREE.Color('#0e7490'),
      emissiveIntensity: 0.32,
      roughness: 0.36,
      clearcoat: 0.68,
    });
    lurePivot.add(new THREE.Mesh(rodGeo, rodMat));

    // Glowing Cyan `esca` Bioluminescent Lantern Orb
    const escaGroup = new THREE.Group();
    escaGroup.name = 'angler-esca-lantern';
    escaGroup.position.copy(escaTip);
    lurePivot.add(escaGroup);

    escaCoreMat = createBioluminescentGlowMaterial('#67e8f9', 2.35);
    const escaBulb = new THREE.Mesh(new THREE.SphereGeometry(0.064, 20, 16), escaCoreMat);
    escaBulb.scale.set(0.9, 1.18, 0.9);
    escaGroup.add(escaBulb);

    // Incandescent bright heart inside esca
    const escaHeartMat = createBioluminescentGlowMaterial('#ffffff', 2.8);
    const escaHeart = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), escaHeartMat);
    escaHeart.position.y = -0.01;
    escaGroup.add(escaHeart);

    // Soft Gaussian Radial-Gradient Bioluminescent Bloom Sprites (zero hard bubble edge!)
    const bloomTex = getOrCreateBiolumBloomTexture();
    if (bloomTex) {
      escaInnerBloomMat = new THREE.SpriteMaterial({
        map: bloomTex,
        color: new THREE.Color('#a5f3fc'),
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      escaInnerBloom = new THREE.Sprite(escaInnerBloomMat);
      escaInnerBloom.name = 'angler-esca-inner-bloom';
      escaInnerBloom.scale.set(0.25, 0.25, 1);
      escaGroup.add(escaInnerBloom);

      escaOuterBloomMat = new THREE.SpriteMaterial({
        map: bloomTex,
        color: new THREE.Color('#38bdf8'),
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      escaOuterBloom = new THREE.Sprite(escaOuterBloomMat);
      escaOuterBloom.name = 'angler-esca-outer-bloom';
      escaOuterBloom.scale.set(0.48, 0.48, 1);
      escaGroup.add(escaOuterBloom);
    }

    // 3 Tiny Luminous `esca` Filament Tassels dangling beneath the lantern
    const filamentMat = createBioluminescentGlowMaterial('#a5f3fc', 1.9);
    for (let f = -1; f <= 1; f++) {
      const fGeo = createTaperedTubeGeometry(
        [
          new THREE.Vector3(0, -0.05, 0),
          new THREE.Vector3(f * 0.025, -0.10, f * 0.018),
          new THREE.Vector3(f * 0.042, -0.155, -f * 0.012),
        ],
        (t) => 0.006 * (1 - t * 0.72),
        8,
        6,
        true,
      );
      escaGroup.add(new THREE.Mesh(fGeo, filamentMat));
    }
  }

  // Ragged Posterior Dorsal Fin
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.62), evaluateDorsalY(profile, 0.62) - 0.022, 0],
          [stationX(bodyLength, 0.76), evaluateDorsalY(profile, 0.76) - 0.02, 0],
          [stationX(bodyLength, 0.89), evaluateDorsalY(profile, 0.89) - 0.016, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.69), evaluateDorsalY(profile, 0.64) + 0.24, 0],
          [stationX(bodyLength, 0.84), evaluateDorsalY(profile, 0.78) + 0.26, 0],
          [stationX(bodyLength, 0.96), evaluateDorsalY(profile, 0.89) + 0.14, 0],
        ],
        baseThickness: 0.016,
        tipThickness: 0.0022,
        subdivisionsU: 10,
        subdivisionsV: 16,
        flexWeight: 1.1,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Ragged Posterior Anal Fin
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.65), evaluateVentralY(profile, 0.65) + 0.022, 0],
          [stationX(bodyLength, 0.78), evaluateVentralY(profile, 0.78) + 0.018, 0],
          [stationX(bodyLength, 0.89), evaluateVentralY(profile, 0.89) + 0.016, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.72), evaluateVentralY(profile, 0.67) - 0.22, 0],
          [stationX(bodyLength, 0.85), evaluateVentralY(profile, 0.78) - 0.23, 0],
          [stationX(bodyLength, 0.96), evaluateVentralY(profile, 0.89) - 0.12, 0],
        ],
        baseThickness: 0.016,
        tipThickness: 0.0022,
        subdivisionsU: 10,
        subdivisionsV: 14,
        flexWeight: 1.1,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Fan-Shaped Deep-Sea Caudal Tail (slightly forked for Fangtooth, rugged rounded fan for Anglerfish)
  const tailBaseX = -bodyLength * 0.465;
  const tailTipX = tailBaseX - 0.44;
  const caudalOuter: [number, number, number][] = isFangtooth
    ? [
        [tailTipX, 0.30, 0],
        [tailTipX + 0.08, 0.14, 0],
        [tailBaseX - 0.22, 0.0, 0],
        [tailTipX + 0.08, -0.14, 0],
        [tailTipX, -0.30, 0],
      ]
    : [
        [tailTipX + 0.08, 0.29, 0],
        [tailTipX + 0.01, 0.17, 0],
        [tailTipX, 0.0, 0],
        [tailTipX + 0.01, -0.17, 0],
        [tailTipX + 0.08, -0.29, 0],
      ];
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [tailBaseX, 0.095, 0],
          [tailBaseX - 0.03, 0.0, 0],
          [tailBaseX, -0.095, 0],
        ],
        outerCurve: caudalOuter,
        baseThickness: 0.018,
        tipThickness: 0.0022,
        subdivisionsU: 12,
        subdivisionsV: 20,
        flexWeight: 1.2,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Sturdy Paired Pectoral Fins
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: isFangtooth ? 0.36 : 0.44,
    y: -0.075,
    embedZ: 0.022,
    rootCurvePosZ: [
      [0.03, 0.06, 0],
      [0.0, 0.0, 0],
      [-0.03, -0.06, 0],
    ],
    outerCurvePosZ: [
      [-0.08, 0.10, 0.22],
      [-0.28, 0.04, 0.28],
      [-0.30, -0.08, 0.24],
      [-0.14, -0.14, 0.14],
    ],
    baseThickness: 0.016,
    tipThickness: 0.002,
    camber: 0.016,
    flexWeight: 1.0,
    material: pairedFinMatRes.material,
  });

  // Small Paired Pelvic Fins (Fangtooth carries modest ventral pelvics)
  const pelvicRig = isFangtooth
    ? createMirroredPairedFinRig(group, profile, {
        name: 'pelvic',
        u: 0.42,
        y: evaluateVentralY(profile, 0.42) + 0.03,
        embedZ: 0.012,
        rootCurvePosZ: [
          [0.03, 0.008, 0],
          [-0.035, -0.008, 0],
        ],
        outerCurvePosZ: [
          [-0.10, -0.16, 0.09],
          [-0.22, -0.14, 0.06],
        ],
        baseThickness: 0.012,
        tipThickness: 0.002,
        flexWeight: 0.9,
        material: pairedFinMatRes.material,
      })
    : null;

  // Haunting Pale Abyssal Eyes
  const uEye = isFangtooth ? 0.175 : 0.205;
  const yEye = isFangtooth ? 0.145 : 0.175;
  const eyeRadius = isFangtooth ? 0.072 : 0.056;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: isFangtooth ? '#94a3b8' : '#bae6fd',
    yawOffset: 0.34,
  });
  group.add(eyes);

  // Ensure any procedural cones/spheres also meet clean geometry invariants
  sanitizeBufferGeometry(fangUnitGeo);

  return {
    group,
    species,
    hitRadiusScale: 1.1,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const scared = clamp(params.scaredLevel, 0, 1);

      // Slow lurking pectoral rowing
      const scull = Math.sin(params.phase * 1.35) * (0.28 + scared * 0.18);
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);
      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.08 - scull * 0.35, 0.12 + scull, 0);
      pecRig.rightPivot.rotation.set(0.08 + scull * 0.35, -0.12 - scull, 0);

      if (pelvicRig) {
        const pelvSway = Math.sin(params.phase * 1.1 - 0.5) * 0.12;
        const bodyZAtPelv = computeCarangiformZ(pelvicRig.u, bodyLength, swimAmp, swimFreq, params);
        pelvicRig.leftPivot.position.z = pelvicRig.baseZ + bodyZAtPelv;
        pelvicRig.rightPivot.position.z = -pelvicRig.baseZ + bodyZAtPelv;
        pelvicRig.leftPivot.rotation.y = pelvSway;
        pelvicRig.rightPivot.rotation.y = -pelvSway;
      }

      // Smooth hypnotic bioluminescent `illicium` bob + pulsing soft Gaussian `esca` bloom!
      if (lurePivot && escaCoreMat) {
        const bob = Math.sin(params.timeSec * 2.1 + params.phase * 0.35) * 0.11;
        const swayY =
          Math.cos(params.timeSec * 1.45) * 0.09 - clamp(params.turnBend, -1, 1) * 0.24;
        lurePivot.rotation.set(0, swayY, bob);
        lurePivot.position.z = computeCarangiformZ(0.20, bodyLength, swimAmp, swimFreq, params);

        const pulseFreq = 2.8 + scared * 3.4;
        const pulse = 0.5 + 0.5 * Math.sin(params.timeSec * pulseFreq);
        escaCoreMat.emissiveIntensity = 1.9 + pulse * 1.15 + scared * 0.65;

        if (escaInnerBloom && escaInnerBloomMat && escaOuterBloom && escaOuterBloomMat) {
          const innerSize = 0.23 + pulse * 0.055 + scared * 0.04;
          const outerSize = 0.44 + pulse * 0.12 + scared * 0.08;
          escaInnerBloom.scale.set(innerSize, innerSize, 1);
          escaOuterBloom.scale.set(outerSize, outerSize, 1);
          const modeScale = params.lightMode ? 0.72 : 1.0;
          escaInnerBloomMat.opacity = (0.68 + pulse * 0.22) * modeScale;
          escaOuterBloomMat.opacity = (0.38 + pulse * 0.22) * modeScale;
        }
      }

      const headZ = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
      eyes.position.z = headZ;
      jawGroup.position.z = computeCarangiformZ(0.08, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};
