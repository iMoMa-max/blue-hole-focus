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
  createUnderwaterFishMaterial,
  updateUnderwaterUniforms,
} from '../underwaterMaterial';

// ============================================================================
// Shared Anatomical Surface Math, Paired Fin & Safe Instance Disposal Helpers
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
 * Evaluates exact lateral hull half-width Z on a `LoftProfile` at station `u` and world `y`,
 * matching `createLoftedBodyGeometry` superellipse cross-section math identically.
 */
function evaluateLoftSurfaceZ(profile: LoftProfile, uRaw: number, yWorld: number): number {
  const u = clamp(uRaw, 0, 1);
  const spineY = profile.spineCurveY ? profile.spineCurveY(u) : 0;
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

function evaluateDorsalY(profile: LoftProfile, u: number): number {
  const uu = clamp(u, 0, 1);
  return (profile.spineCurveY ? profile.spineCurveY(uu) : 0) + Math.max(0, profile.dorsalY(uu));
}

function evaluateVentralY(profile: LoftProfile, u: number): number {
  const uu = clamp(u, 0, 1);
  return (
    (profile.spineCurveY ? profile.spineCurveY(uu) : 0) -
    Math.max(0, Math.abs(profile.ventralY(uu)))
  );
}

function computeEyePlacementZ(
  profile: LoftProfile,
  uEye: number,
  yEye: number,
  radius: number,
): number {
  const zSurf = evaluateLoftSurfaceZ(profile, uEye, yEye);
  return Math.max(radius * 0.45, zSurf - radius * 0.2);
}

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
 * Rewrites `aSpineT` on a `createTaperedTubeGeometry` mesh from actual vertex X coordinates
 * so body-attached whips/horns/spines deform in exact lockstep with the body's GPU wave.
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
 * Creates a custom-tinted translucent fin material preserving the species' fin-ray alpha/bump map.
 * Null-safe in headless Node / Vitest environments.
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

/**
 * Disposes ONLY geometries and materials created by this instance.
 * Strictly NEVER calls `textures.dispose()` (shared global cache).
 */
function disposeInstanceHierarchy(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          if (m) materials.add(m);
        }
      } else if (obj.material) {
        materials.add(obj.material);
      }
    } else if (obj instanceof THREE.Sprite) {
      if (obj.material) materials.add(obj.material);
    }
  });

  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
}

// ============================================================================
// 1. BUTTERFLYFISH & TRIGGERFISH
//    (sergeant-major, threadfin-butterfly, raccoon-butterfly, copperband-butterfly,
//     golden-butterfly, clown-triggerfish, picasso-triggerfish)
// ============================================================================

export const buildButterflyfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const id = species.id;
  const isClownTrigger = id === 'clown-triggerfish';
  const isPicassoTrigger = id === 'picasso-triggerfish';
  const isTriggerfish = isClownTrigger || isPicassoTrigger;
  const isCopperband = id === 'copperband-butterfly';
  const isThreadfin = id === 'threadfin-butterfly';
  const isSergeant = id === 'sergeant-major';

  const bodyLength = isCopperband ? 1.58 : isTriggerfish ? 1.54 : isSergeant ? 1.48 : 1.50;
  const swimMode: SwimMode = 'carangiform';
  // Triggerfish use balistiform dorsal/anal undulation with a stouter rigid torso
  const swimAmp = bodyLength * (isTriggerfish ? 0.056 : 0.076);
  const swimFreq = isTriggerfish ? 4.8 : 5.3;

  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 32,
    dorsalY: (u) => {
      if (isTriggerfish) {
        // Stout diamond-rhomboid Balistidae torso: long sloped straight-convex brow up to trigger apex (u≈0.37)
        const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.62);
        const browRise = smoothstep(0.0, 0.36, u);
        const apex = isClownTrigger ? 0.43 : 0.40;
        const slopeDown = Math.pow(clamp(1 - (u - 0.36) / 0.64, 0, 1), 0.78);
        const core = u <= 0.36 ? 0.068 + (apex - 0.068) * Math.pow(browRise, 0.85) : apex * slopeDown;
        const peduncle = 0.085 * smoothstep(0.72, 1.0, u);
        return Math.max(0.05, core * (0.28 + 0.72 * nose) + peduncle);
      }
      if (isCopperband) {
        // Unmistakable elongated slender forceps beak (u ∈ [0, 0.22]) rising steeply into tall disc!
        const beakMask = smoothstep(0.14, 0.32, u);
        const beakH = 0.036 + 0.03 * smoothstep(0.0, 0.20, u);
        const disc = 0.48 * Math.sin(Math.pow(clamp((u - 0.14) / 0.86, 0, 1), 0.76) * Math.PI);
        const peduncle = 0.072 * smoothstep(0.78, 1.0, u);
        return Math.max(0.03, beakH * (1 - beakMask * 0.7) + disc * beakMask + peduncle);
      }
      if (isSergeant) {
        // Agile oval damselfish body
        const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.54);
        return Math.max(0.048, 0.375 * Math.sin(Math.pow(u, 0.78) * Math.PI) * nose + 0.072 * Math.pow(u, 2.2));
      }
      // Classic Butterflyfish (Threadfin, Raccoon, Golden): delicate coral-nibbling snout -> tall round-diamond disc
      const snoutPinch = smoothstep(0.04, 0.22, u);
      const snoutH = 0.044 * Math.pow(clamp(u / 0.10, 0, 1), 0.55);
      const disc = 0.47 * Math.sin(Math.pow(clamp((u - 0.06) / 0.94, 0, 1), 0.74) * Math.PI);
      const peduncle = 0.076 * smoothstep(0.76, 1.0, u);
      return Math.max(0.034, snoutH * (1 - snoutPinch * 0.65) + disc * (0.18 + 0.82 * snoutPinch) + peduncle);
    },
    ventralY: (u) => {
      if (isTriggerfish) {
        // Deep stout rhomboid triggerfish belly with prominent pelvic keel at u ≈ 0.44
        const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.62);
        const peakU = 0.44;
        const depth = isClownTrigger ? 0.42 : 0.385;
        const core =
          u <= peakU
            ? 0.065 + (depth - 0.065) * Math.pow(smoothstep(0.0, peakU, u), 0.9)
            : depth * Math.pow(clamp(1 - (u - peakU) / (1 - peakU), 0, 1), 0.82);
        const peduncle = 0.08 * smoothstep(0.74, 1.0, u);
        return Math.max(0.048, core * (0.28 + 0.72 * nose) + peduncle);
      }
      if (isCopperband) {
        const beakMask = smoothstep(0.14, 0.32, u);
        const beakH = 0.034 + 0.028 * smoothstep(0.0, 0.20, u);
        const disc = 0.45 * Math.sin(Math.pow(clamp((u - 0.14) / 0.86, 0, 1), 0.82) * Math.PI);
        const peduncle = 0.07 * smoothstep(0.78, 1.0, u);
        return Math.max(0.028, beakH * (1 - beakMask * 0.7) + disc * beakMask + peduncle);
      }
      if (isSergeant) {
        const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.56);
        return Math.max(0.046, 0.345 * Math.sin(Math.pow(u, 0.82) * Math.PI) * nose + 0.068 * Math.pow(u, 2.2));
      }
      const snoutPinch = smoothstep(0.04, 0.22, u);
      const snoutH = 0.042 * Math.pow(clamp(u / 0.10, 0, 1), 0.56);
      const disc = 0.44 * Math.sin(Math.pow(clamp((u - 0.06) / 0.94, 0, 1), 0.80) * Math.PI);
      const peduncle = 0.074 * smoothstep(0.76, 1.0, u);
      return Math.max(0.032, snoutH * (1 - snoutPinch * 0.65) + disc * (0.18 + 0.82 * snoutPinch) + peduncle);
    },
    halfWidthZ: (u) => {
      if (isTriggerfish) {
        const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.54);
        const maxW = isClownTrigger ? 0.245 : 0.22;
        return Math.max(0.042, maxW * Math.sin(Math.pow(u, 0.76) * Math.PI) * nose + 0.045 * (1 - u * 0.3));
      }
      if (isCopperband) {
        const beakMask = smoothstep(0.12, 0.30, u);
        const beakW = 0.034 + 0.02 * smoothstep(0.0, 0.18, u);
        const discW = 0.16 * Math.sin(Math.pow(clamp((u - 0.12) / 0.88, 0, 1), 0.76) * Math.PI);
        return Math.max(0.026, beakW * (1 - beakMask * 0.65) + discW * beakMask + 0.028 * (1 - u * 0.3));
      }
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.54);
      const maxW = isSergeant ? 0.195 : 0.168;
      return Math.max(0.03, maxW * Math.sin(Math.pow(u, 0.76) * Math.PI) * nose + 0.032 * (1 - u * 0.35));
    },
    superPower: () => (isTriggerfish ? 1.88 : isSergeant ? 1.86 : 1.66),
    spineCurveY: (u) =>
      isCopperband
        ? -0.055 * Math.pow(1 - u, 2.6)
        : isTriggerfish
          ? -0.018 * Math.pow(1 - u, 2.0)
          : -0.035 * Math.pow(1 - u, 2.4),
    mouthIndent: {
      uMax: isCopperband ? 0.055 : 0.075,
      depth: isTriggerfish ? 0.03 : 0.022,
      yOffset: isCopperband ? -0.048 : -0.015,
    },
    operculumFlare: {
      u: isTriggerfish ? 0.31 : isCopperband ? 0.30 : 0.25,
      width: 0.048,
      amount: isTriggerfish ? 0.014 : 0.012,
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
    roughness: isTriggerfish ? 0.34 : 0.24,
    metalness: isTriggerfish ? 0.08 : 0.18,
    clearcoat: isTriggerfish ? 0.72 : 0.88,
    clearcoatRoughness: 0.14,
    bumpScale: isTriggerfish ? 0.034 : 0.024,
    rimColor: isClownTrigger ? '#fef08a' : '#bae6fd',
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
    opacity: isTriggerfish ? 0.86 : 0.90,
    roughness: 0.24,
    clearcoat: 0.76,
    sssStrength: 0.64,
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
    sssStrength: 0.7,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Main sculpted body
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // Triggerfish-specific anatomical features: protruding plush lips + erectable 1st dorsal trigger spine!
  let triggerPivot: THREE.Group | null = null;
  let triggerLipsPivot: THREE.Group | null = null;

  if (isTriggerfish) {
    // Sculpted protruding coral-orange / golden triggerfish lips
    const lipBaseX = bodyLength * 0.5 + 0.008;
    const lipBaseY = -0.018;
    triggerLipsPivot = new THREE.Group();
    triggerLipsPivot.name = 'triggerfish-lips';
    triggerLipsPivot.position.set(lipBaseX, lipBaseY, 0);

    const lipMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(isClownTrigger ? '#fb923c' : '#facc15'),
      roughness: 0.26,
      metalness: 0.04,
      clearcoat: 0.86,
      clearcoatRoughness: 0.12,
    });
    const lipGeo = new THREE.TorusGeometry(0.058, 0.024, 12, 22);
    lipGeo.rotateY(Math.PI / 2);
    const lipMesh = new THREE.Mesh(lipGeo, lipMat);
    lipMesh.scale.set(0.86, 0.78, 1.08);
    triggerLipsPivot.add(lipMesh);

    // Subtle dark smile cleft + tiny ivory chisel teeth hint inside trigger lips
    const mouthCleft = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 12, 10),
      new THREE.MeshStandardMaterial({ color: new THREE.Color('#180e0a'), roughness: 0.9 }),
    );
    mouthCleft.position.x = -0.014;
    mouthCleft.scale.set(0.55, 0.62, 0.85);
    triggerLipsPivot.add(mouthCleft);
    group.add(triggerLipsPivot);

    // Prominent Erectable 1st Dorsal Trigger Spine (locks upright when scaredLevel > 0!)
    const uTrig = 0.37;
    triggerPivot = new THREE.Group();
    triggerPivot.name = 'trigger-dorsal-spine';
    triggerPivot.position.set(stationX(bodyLength, uTrig), evaluateDorsalY(profile, uTrig) - 0.028, 0);
    triggerPivot.rotation.z = -0.58; // Sleek alert reclined angle at rest

    const spineMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(isClownTrigger ? '#facc15' : '#e2e8f0'),
      roughness: 0.26,
      metalness: 0.1,
      clearcoat: 0.82,
    });
    const mainSpineGeo = createTaperedTubeGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-0.02, 0.16, 0),
        new THREE.Vector3(-0.06, 0.33, 0),
      ],
      (t) => 0.024 * Math.pow(1 - t, 0.72) + 0.004,
      12,
      8,
      true,
    );
    triggerPivot.add(new THREE.Mesh(mainSpineGeo, spineMat));

    // Secondary locking trigger finlet + translucent trigger membrane
    const lockWebGeo = createCurvedFinGeometry({
      rootCurve: [
        [0, 0.02, 0],
        [-0.08, -0.01, 0],
        [-0.17, -0.04, 0],
      ],
      outerCurve: [
        [-0.055, 0.31, 0],
        [-0.12, 0.19, 0],
        [-0.19, 0.04, 0],
      ],
      baseThickness: 0.01,
      tipThickness: 0.002,
      subdivisionsU: 8,
      subdivisionsV: 10,
      flexWeight: 0.45,
      bodyLength,
    });
    triggerPivot.add(new THREE.Mesh(lockWebGeo, pairedFinMatRes.material));
    group.add(triggerPivot);

    // Undulating 2nd Dorsal Balistiform Propulsion Fin
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.56), evaluateDorsalY(profile, 0.56) - 0.024, 0],
            [stationX(bodyLength, 0.72), evaluateDorsalY(profile, 0.72) - 0.022, 0],
            [stationX(bodyLength, 0.88), evaluateDorsalY(profile, 0.88) - 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.60), evaluateDorsalY(profile, 0.58) + 0.24, 0],
            [stationX(bodyLength, 0.77), evaluateDorsalY(profile, 0.74) + 0.22, 0],
            [stationX(bodyLength, 0.93), evaluateDorsalY(profile, 0.88) + 0.11, 0],
          ],
          baseThickness: 0.016,
          tipThickness: 0.002,
          subdivisionsU: 10,
          subdivisionsV: 18,
          flexWeight: 1.28,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );

    // Matching Undulating Anal Balistiform Propulsion Fin
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.58), evaluateVentralY(profile, 0.58) + 0.024, 0],
            [stationX(bodyLength, 0.73), evaluateVentralY(profile, 0.73) + 0.022, 0],
            [stationX(bodyLength, 0.88), evaluateVentralY(profile, 0.88) + 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.62), evaluateVentralY(profile, 0.60) - 0.23, 0],
            [stationX(bodyLength, 0.78), evaluateVentralY(profile, 0.74) - 0.21, 0],
            [stationX(bodyLength, 0.93), evaluateVentralY(profile, 0.88) - 0.11, 0],
          ],
          baseThickness: 0.016,
          tipThickness: 0.002,
          subdivisionsU: 10,
          subdivisionsV: 18,
          flexWeight: 1.28,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  } else {
    // Butterflyfish & Sergeant Major continuous graceful Dorsal Sail
    const dStartU = isCopperband ? 0.34 : isSergeant ? 0.26 : 0.28;
    const dHeight = isSergeant ? 0.17 : 0.24;
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, dStartU), evaluateDorsalY(profile, dStartU) - 0.024, 0],
            [stationX(bodyLength, 0.56), evaluateDorsalY(profile, 0.56) - 0.024, 0],
            [stationX(bodyLength, 0.74), evaluateDorsalY(profile, 0.74) - 0.022, 0],
            [stationX(bodyLength, 0.89), evaluateDorsalY(profile, 0.89) - 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, dStartU + 0.06), evaluateDorsalY(profile, dStartU + 0.02) + dHeight * 0.65, 0],
            [stationX(bodyLength, 0.62), evaluateDorsalY(profile, 0.58) + dHeight, 0],
            [
              isThreadfin ? -1.16 : stationX(bodyLength, 0.84),
              evaluateDorsalY(profile, 0.74) + (isThreadfin ? 0.44 : dHeight * 1.05),
              0,
            ],
            [stationX(bodyLength, 0.95), evaluateDorsalY(profile, 0.89) + dHeight * 0.48, 0],
          ],
          baseThickness: 0.016,
          tipThickness: 0.002,
          subdivisionsU: 12,
          subdivisionsV: 22,
          flexWeight: isThreadfin ? 1.32 : 1.08,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );

    // Sweeping Anal Sail
    const aHeight = isSergeant ? 0.16 : 0.24;
    group.add(
      new THREE.Mesh(
        createCurvedFinGeometry({
          rootCurve: [
            [stationX(bodyLength, 0.48), evaluateVentralY(profile, 0.48) + 0.024, 0],
            [stationX(bodyLength, 0.70), evaluateVentralY(profile, 0.70) + 0.022, 0],
            [stationX(bodyLength, 0.89), evaluateVentralY(profile, 0.89) + 0.018, 0],
          ],
          outerCurve: [
            [stationX(bodyLength, 0.54), evaluateVentralY(profile, 0.50) - aHeight * 0.82, 0],
            [stationX(bodyLength, 0.78), evaluateVentralY(profile, 0.72) - aHeight * 1.04, 0],
            [stationX(bodyLength, 0.95), evaluateVentralY(profile, 0.89) - aHeight * 0.45, 0],
          ],
          baseThickness: 0.016,
          tipThickness: 0.002,
          subdivisionsU: 10,
          subdivisionsV: 18,
          flexWeight: 1.08,
          bodyLength,
        }),
        medianFinMatRes.material,
      ),
    );
  }

  // Caudal Tail (forked for Sergeant Major; broad paddle/truncate fan for Butterflyfishes & Triggerfishes)
  const tailBaseX = -bodyLength * 0.465;
  const tailTipX = tailBaseX - (isSergeant ? 0.48 : 0.39);
  const tailSpanY = isSergeant ? 0.34 : isTriggerfish ? 0.30 : 0.27;
  const caudalOuter: [number, number, number][] = isSergeant
    ? [
        [tailTipX, tailSpanY, 0],
        [tailTipX + 0.12, tailSpanY * 0.45, 0],
        [tailBaseX - 0.18, 0.0, 0],
        [tailTipX + 0.12, -tailSpanY * 0.45, 0],
        [tailTipX, -tailSpanY, 0],
      ]
    : [
        [tailTipX + 0.03, tailSpanY, 0],
        [tailTipX, tailSpanY * 0.52, 0],
        [tailTipX + (isTriggerfish ? 0.025 : -0.015), 0.0, 0],
        [tailTipX, -tailSpanY * 0.52, 0],
        [tailTipX + 0.03, -tailSpanY, 0],
      ];
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [tailBaseX, 0.088, 0],
          [tailBaseX - 0.028, 0.0, 0],
          [tailBaseX, -0.088, 0],
        ],
        outerCurve: caudalOuter,
        baseThickness: 0.018,
        tipThickness: 0.002,
        subdivisionsU: 12,
        subdivisionsV: 22,
        flexWeight: 1.15,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Paired Pectoral Fins (JS-sculling with followBodyWave: false)
  const pecU = isTriggerfish ? 0.35 : isCopperband ? 0.34 : 0.30;
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: pecU,
    y: isTriggerfish ? -0.04 : -0.055,
    embedZ: 0.016,
    rootCurvePosZ: [
      [0.022, 0.048, 0],
      [0.0, 0.0, 0],
      [-0.02, -0.048, 0],
    ],
    outerCurvePosZ: [
      [-0.12, 0.10, 0.22],
      [-0.30, 0.02, 0.25],
      [-0.26, -0.10, 0.16],
    ],
    baseThickness: 0.013,
    tipThickness: 0.0018,
    camber: 0.014,
    flexWeight: 1.0,
    material: pairedFinMatRes.material,
  });

  // Paired Pelvic Fins (omitted on triggerfish which have a fused ventral pelvic dewlap knob!)
  const pelvicRig = isTriggerfish
    ? null
    : createMirroredPairedFinRig(group, profile, {
        name: 'pelvic',
        u: isCopperband ? 0.38 : 0.35,
        y: evaluateVentralY(profile, isCopperband ? 0.38 : 0.35) + 0.03,
        embedZ: 0.01,
        rootCurvePosZ: [
          [0.03, 0.01, 0],
          [-0.04, -0.01, 0],
        ],
        outerCurvePosZ: [
          [-0.12, -0.22, 0.09],
          [-0.26, -0.18, 0.06],
        ],
        baseThickness: 0.012,
        tipThickness: 0.0018,
        flexWeight: 0.95,
        material: pairedFinMatRes.material,
      });

  // Anatomical Eyes (set far back & high on Triggerfish; cleanly at snout base on Copperband!)
  const uEye = isTriggerfish ? 0.275 : isCopperband ? 0.255 : isSergeant ? 0.165 : 0.195;
  const yEye = isTriggerfish ? 0.205 : isCopperband ? 0.125 : isSergeant ? 0.095 : 0.12;
  const eyeRadius = isTriggerfish ? 0.068 : 0.072;
  const eyeIris =
    species.traits?.eyeColor ??
    (isClownTrigger
      ? '#facc15'
      : isPicassoTrigger
        ? '#38bdf8'
        : isSergeant
          ? '#fde047'
          : '#f59e0b');
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: eyeIris,
    yawOffset: 0.22,
  });
  group.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.05,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const scared = clamp(params.scaredLevel, 0, 1);
      const scullRate = isTriggerfish ? 2.15 : 1.65;
      const scull = Math.sin(params.phase * scullRate) * (0.34 + scared * 0.18);
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);

      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.08 - scull * 0.35, 0.12 + scull, 0);
      pecRig.rightPivot.rotation.set(0.08 + scull * 0.35, -0.12 - scull, 0);

      if (pelvicRig) {
        const pelvSway = Math.sin(params.phase * 1.2 - 0.5) * 0.12;
        const bodyZAtPelv = computeCarangiformZ(pelvicRig.u, bodyLength, swimAmp, swimFreq, params);
        pelvicRig.leftPivot.position.z = pelvicRig.baseZ + bodyZAtPelv;
        pelvicRig.rightPivot.position.z = -pelvicRig.baseZ + bodyZAtPelv;
        pelvicRig.leftPivot.rotation.y = pelvSway;
        pelvicRig.rightPivot.rotation.y = -pelvSway;
      }

      if (triggerPivot) {
        // Triggerfish locks its prominent 1st dorsal trigger spine upright when startled!
        const erect = smoothstep(0.05, 0.75, scared);
        const subtleAlert = Math.sin(params.timeSec * 1.6) * 0.04;
        triggerPivot.rotation.z = -0.58 + erect * 0.76 + subtleAlert;
        triggerPivot.position.z = computeCarangiformZ(0.37, bodyLength, swimAmp, swimFreq, params);
      }

      if (triggerLipsPivot) {
        triggerLipsPivot.position.z = computeCarangiformZ(0.01, bodyLength, swimAmp, swimFreq, params);
      }

      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 2. MOORISH IDOL (moorish-idol — 丝带角蝶镰鱼)
// ============================================================================

export const buildMoorishIdol3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const bodyLength = 1.52;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.072;
  const swimFreq = 4.8;

  // Iconic tall compressed triangular-disc torso + extended protruding striped tubular snout!
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 52,
    segmentsRadial: 32,
    dorsalY: (u) => {
      // Extended protruding snout (u ∈ [0, 0.22]) -> dramatic steep forehead climbing to tall apex at u ≈ 0.44!
      const snoutEnd = smoothstep(0.15, 0.34, u);
      const snoutH = 0.042 + 0.032 * smoothstep(0.0, 0.22, u);
      const discU = clamp((u - 0.16) / 0.84, 0, 1);
      const apex = 0.56 * Math.pow(Math.sin(Math.pow(discU, 0.68) * Math.PI), 0.86);
      const peduncle = 0.072 * smoothstep(0.78, 1.0, u);
      return Math.max(0.032, snoutH * (1 - snoutEnd * 0.7) + apex * snoutEnd + peduncle);
    },
    ventralY: (u) => {
      const snoutEnd = smoothstep(0.14, 0.32, u);
      const snoutH = 0.04 + 0.028 * smoothstep(0.0, 0.20, u);
      const discU = clamp((u - 0.15) / 0.85, 0, 1);
      const belly = 0.51 * Math.pow(Math.sin(Math.pow(discU, 0.76) * Math.PI), 0.9);
      const peduncle = 0.068 * smoothstep(0.78, 1.0, u);
      return Math.max(0.03, snoutH * (1 - snoutEnd * 0.7) + belly * snoutEnd + peduncle);
    },
    halfWidthZ: (u) => {
      const snoutEnd = smoothstep(0.14, 0.30, u);
      const snoutW = 0.038 + 0.024 * smoothstep(0.0, 0.20, u);
      const discU = clamp((u - 0.14) / 0.86, 0, 1);
      const discW = 0.15 * Math.sin(Math.pow(discU, 0.74) * Math.PI);
      return Math.max(0.026, snoutW * (1 - snoutEnd * 0.65) + discW * snoutEnd + 0.026 * (1 - u * 0.3));
    },
    superPower: () => 1.56,
    spineCurveY: (u) => -0.055 * Math.pow(1 - u, 2.5),
    mouthIndent: {
      uMax: 0.06,
      depth: 0.022,
      yOffset: -0.048,
    },
    operculumFlare: {
      u: 0.32,
      width: 0.046,
      amount: 0.011,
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
    metalness: 0.16,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
    bumpScale: 0.022,
    rimColor: '#e0f2fe',
    rimStrength: 0.52,
  });

  // Pearlescent white-cream material for the dramatic sweeping dorsal whip streamer!
  const whipFinMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: '#f8fafc',
    opacity: 0.92,
    roughness: 0.2,
    clearcoat: 0.86,
    sssColor: '#fef9c3',
    sssStrength: 0.68,
    rimColor: '#bae6fd',
    rimStrength: 0.56,
  });

  const whipSpineMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    useSpeciesTexture: false,
    color: '#ffffff',
    opacity: 0.98,
    depthWrite: true,
    roughness: 0.18,
    clearcoat: 0.92,
    sssColor: '#fffbeb',
    sssStrength: 0.52,
    side: THREE.FrontSide,
  });

  // Sleek obsidian-black tail & pelvic fins + golden-edged anal sail
  const darkTailMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    color: '#0f172a',
    opacity: 0.94,
    roughness: 0.26,
    clearcoat: 0.82,
    sssColor: '#38bdf8',
    sssStrength: 0.36,
    rimColor: '#7dd3fc',
    rimStrength: 0.52,
  });

  const analFinMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    opacity: 0.92,
    roughness: 0.24,
    clearcoat: 0.78,
    sssColor: '#fde047',
    sssStrength: 0.62,
  });

  const pairedFinMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: '#e2e8f0',
    opacity: 0.72,
    roughness: 0.22,
    clearcoat: 0.76,
    sssColor: '#ffffff',
    sssStrength: 0.74,
  });

  const darkPelvicMatRes = createTintedRayFinMaterial({
    species,
    textures,
    swimMode,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    color: '#0f172a',
    opacity: 0.92,
    roughness: 0.26,
    clearcoat: 0.82,
    sssColor: '#38bdf8',
    sssStrength: 0.36,
    rimColor: '#7dd3fc',
    rimStrength: 0.52,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    whipFinMatRes.uniforms,
    whipSpineMatRes.uniforms,
    darkTailMatRes.uniforms,
    darkPelvicMatRes.uniforms,
    analFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Sculpted Moorish Idol body
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // Signature subtle bony supraorbital brow bumps above eyes (*Zanclus cornutus*)
  const uBrow = 0.25;
  const browY = evaluateDorsalY(profile, uBrow) - 0.015;
  const browZ = evaluateLoftSurfaceZ(profile, uBrow, browY) * 0.7;
  for (const side of [1, -1] as const) {
    const bumpGeo = alignTubeSpineWeights(
      createTaperedTubeGeometry(
        [
          new THREE.Vector3(stationX(bodyLength, uBrow), browY - 0.01, side * browZ),
          new THREE.Vector3(stationX(bodyLength, uBrow) + 0.04, browY + 0.055, side * (browZ + 0.025)),
        ],
        (t) => 0.016 * (1 - t * 0.65),
        6,
        6,
        true,
      ),
      bodyLength,
      0.0,
    );
    group.add(new THREE.Mesh(bumpGeo, darkTailMatRes.material));
  }

  // SHOWSTOPPER: Towering White Dorsal Sail sweeping into a dramatic trailing whip streamer!
  const dorsalSailGeo = createCurvedFinGeometry({
    rootCurve: [
      [stationX(bodyLength, 0.36), evaluateDorsalY(profile, 0.36) - 0.026, 0],
      [stationX(bodyLength, 0.54), evaluateDorsalY(profile, 0.54) - 0.026, 0],
      [stationX(bodyLength, 0.72), evaluateDorsalY(profile, 0.72) - 0.022, 0],
      [stationX(bodyLength, 0.89), evaluateDorsalY(profile, 0.89) - 0.018, 0],
    ],
    outerCurve: [
      [stationX(bodyLength, 0.50), 0.94, 0],
      [-0.86, 0.84, 0],
      [-1.16, 0.58, 0],
      [stationX(bodyLength, 0.94), 0.26, 0],
    ],
    baseThickness: 0.016,
    tipThickness: 0.0018,
    subdivisionsU: 14,
    subdivisionsV: 26,
    flexWeight: 1.38,
    bodyLength,
  });
  group.add(new THREE.Mesh(dorsalSailGeo, whipFinMatRes.material));

  // Sculpted 3D Pearlescent Whip Spine extending far beyond the sail into a silky trailing filament!
  const whipStartX = stationX(bodyLength, 0.37);
  const whipStartY = evaluateDorsalY(profile, 0.37) - 0.02;
  const whipTubeGeo = alignTubeSpineWeights(
    createTaperedTubeGeometry(
      [
        new THREE.Vector3(whipStartX, whipStartY, 0),
        new THREE.Vector3(whipStartX - 0.14, 0.82, 0),
        new THREE.Vector3(-0.34, 0.99, 0),
        new THREE.Vector3(-0.88, 0.88, 0),
        new THREE.Vector3(-1.38, 0.54, 0),
      ],
      (t) => 0.019 * Math.pow(1 - t, 0.82) + 0.0022,
      26,
      8,
      true,
    ),
    bodyLength,
    1.4,
  );
  const whipMesh = new THREE.Mesh(whipTubeGeo, whipSpineMatRes.material);
  whipMesh.name = 'moorish-idol-dorsal-whip';
  group.add(whipMesh);

  // Broad Sweeping Anal Sail
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.44), evaluateVentralY(profile, 0.44) + 0.026, 0],
          [stationX(bodyLength, 0.66), evaluateVentralY(profile, 0.66) + 0.022, 0],
          [stationX(bodyLength, 0.89), evaluateVentralY(profile, 0.89) + 0.018, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.55), -0.76, 0],
          [stationX(bodyLength, 0.80), -0.68, 0],
          [stationX(bodyLength, 0.96), -0.25, 0],
        ],
        baseThickness: 0.016,
        tipThickness: 0.002,
        subdivisionsU: 12,
        subdivisionsV: 20,
        flexWeight: 1.24,
        bodyLength,
      }),
      analFinMatRes.material,
    ),
  );

  // Sleek Jet-Black Lyre/Concave Caudal Tail
  const tailBaseX = -bodyLength * 0.465;
  const tailTipX = tailBaseX - 0.42;
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [tailBaseX, 0.082, 0],
          [tailBaseX - 0.025, 0.0, 0],
          [tailBaseX, -0.082, 0],
        ],
        outerCurve: [
          [tailTipX, 0.34, 0],
          [tailTipX + 0.06, 0.16, 0],
          [tailTipX + 0.12, 0.0, 0],
          [tailTipX + 0.06, -0.16, 0],
          [tailTipX, -0.34, 0],
        ],
        baseThickness: 0.016,
        tipThickness: 0.002,
        subdivisionsU: 12,
        subdivisionsV: 22,
        flexWeight: 1.18,
        bodyLength,
      }),
      darkTailMatRes.material,
    ),
  );

  // Graceful Paired Pectoral Wings
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: 0.34,
    y: -0.055,
    embedZ: 0.014,
    rootCurvePosZ: [
      [0.022, 0.05, 0],
      [0.0, 0.0, 0],
      [-0.02, -0.05, 0],
    ],
    outerCurvePosZ: [
      [-0.10, 0.12, 0.24],
      [-0.32, 0.04, 0.27],
      [-0.28, -0.09, 0.16],
    ],
    baseThickness: 0.012,
    tipThickness: 0.0018,
    camber: 0.014,
    flexWeight: 1.0,
    material: pairedFinMatRes.material,
  });

  // Swept Dark Pelvic Fins
  const pelvicRig = createMirroredPairedFinRig(group, profile, {
    name: 'pelvic',
    u: 0.37,
    y: evaluateVentralY(profile, 0.37) + 0.028,
    embedZ: 0.01,
    rootCurvePosZ: [
      [0.03, 0.01, 0],
      [-0.04, -0.01, 0],
    ],
    outerCurvePosZ: [
      [-0.14, -0.28, 0.08],
      [-0.30, -0.22, 0.05],
    ],
    baseThickness: 0.012,
    tipThickness: 0.0018,
    flexWeight: 1.05,
    material: darkPelvicMatRes.material,
  });

  // Expressive Eyes nestled cleanly on the steep brow inside the black ocular bar
  const uEye = 0.265;
  const yEye = 0.19;
  const eyeRadius = 0.068;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: '#facc15',
    yawOffset: 0.22,
  });
  group.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.15,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const ampScale = 1 + clamp(params.scaredLevel, 0, 1) * 0.4;
      const scull = Math.sin(params.phase * 1.45) * 0.32 * ampScale;
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);

      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.08 - scull * 0.32, 0.12 + scull, 0);
      pecRig.rightPivot.rotation.set(0.08 + scull * 0.32, -0.12 - scull, 0);

      const pelvSway = Math.sin(params.phase * 1.15 - 0.6) * 0.15;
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
// 3. HALFMOON BETTA (halfmoon-betta — 幻羽半月斗鱼)
// ============================================================================

export const buildBetta3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  // Shift inner rig slightly forward so the colossal 180° halfmoon silk gown balances cleanly around (0,0,0)!
  const rigRoot = new THREE.Group();
  rigRoot.name = 'betta-rig-root';
  rigRoot.position.x = 0.22;
  group.add(rigRoot);

  const bodyLength = 1.24;
  const swimMode: SwimMode = 'carangiform';
  const swimAmp = bodyLength * 0.082;
  const swimFreq = 4.6;

  // Sleek iridescent Siamese fighting fish torpedo torso with upturned labyrinth mouth
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 44,
    segmentsRadial: 32,
    dorsalY: (u) => {
      const nose = Math.pow(clamp(u / 0.15, 0, 1), 0.56);
      const arch = 0.175 * Math.sin(Math.pow(u, 0.80) * Math.PI);
      return Math.max(0.036, arch * nose + 0.056 * Math.pow(u, 1.8));
    },
    ventralY: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.58);
      const belly = 0.195 * Math.sin(Math.pow(u, 0.78) * Math.PI);
      return Math.max(0.036, belly * nose + 0.056 * Math.pow(u, 1.8));
    },
    halfWidthZ: (u) => {
      const nose = Math.pow(clamp(u / 0.14, 0, 1), 0.54);
      return Math.max(0.028, 0.145 * Math.sin(Math.pow(u, 0.74) * Math.PI) * nose + 0.03 * (1 - u * 0.4));
    },
    superPower: () => 1.92,
    spineCurveY: (u) => 0.032 * Math.pow(1 - u, 2.4),
    mouthIndent: {
      uMax: 0.08,
      depth: 0.028,
      yOffset: 0.024,
    },
    operculumFlare: {
      u: 0.25,
      width: 0.055,
      amount: 0.02,
    },
  };

  // Materials — high-luster royal-indigo/violet metallic scales + gossamer iridescent silk veils!
  const bodyMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: false,
    bodyLength,
    swimAmp,
    swimFreq,
    roughness: 0.16,
    metalness: 0.34,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    bumpScale: 0.026,
    rimColor: '#c084fc',
    rimStrength: 0.68,
    sssColor: '#ec4899',
    sssStrength: 0.22,
  });

  const silkVeilMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: true,
    swimAmp,
    swimFreq,
    opacity: 0.80,
    roughness: 0.20,
    metalness: 0.12,
    clearcoat: 0.88,
    clearcoatRoughness: 0.1,
    sssColor: '#f472b6',
    sssStrength: 0.84,
    rimColor: '#67e8f9',
    rimStrength: 0.72,
  });

  const pairedSilkMatRes = createUnderwaterFishMaterial({
    species,
    textures,
    swimMode,
    isFin: true,
    bodyLength,
    followBodyWave: false,
    swimAmp,
    swimFreq,
    opacity: 0.72,
    roughness: 0.20,
    clearcoat: 0.85,
    sssColor: '#a855f7',
    sssStrength: 0.8,
    rimColor: '#bae6fd',
    rimStrength: 0.68,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    silkVeilMatRes.uniforms,
    pairedSilkMatRes.uniforms,
  ];

  // Sleek betta torso
  rigRoot.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // SHOWSTOPPER 1: Colossal 180° Billowing Halfmoon Silk Caudal Gown (true semicircular D-fan with organic 3D silk pleats!)
  const tailBaseX = -bodyLength * 0.455;
  const halfmoonRadius = 0.78;
  const halfmoonOuter: [number, number, number][] = [];
  const arcSamples = 11;
  for (let i = 0; i < arcSamples; i++) {
    const frac = i / (arcSamples - 1); // 0 = straight up (+90°), 1 = straight down (-90°)
    const angle = Math.PI * 0.5 - frac * Math.PI;
    // Slight petal fullness around ±45° & delicate organic 3D silk ruffle along Z!
    const radialFullness = 1.0 + 0.045 * Math.sin(frac * Math.PI * 2);
    const ox = tailBaseX - Math.cos(angle) * halfmoonRadius * radialFullness;
    const oy = Math.sin(angle) * halfmoonRadius * 0.96;
    const oz = Math.sin(frac * Math.PI * 4) * 0.042 * Math.sin(frac * Math.PI);
    halfmoonOuter.push([ox, oy, oz]);
  }

  const caudalVeilGeo = createCurvedFinGeometry({
    rootCurve: [
      [tailBaseX + 0.04, 0.068, 0],
      [tailBaseX, 0.036, 0],
      [tailBaseX - 0.02, 0.0, 0],
      [tailBaseX, -0.036, 0],
      [tailBaseX + 0.04, -0.068, 0],
    ],
    outerCurve: halfmoonOuter,
    baseThickness: 0.015,
    tipThickness: 0.0014,
    subdivisionsU: 16,
    subdivisionsV: 32,
    flexWeight: 1.42,
    bodyLength,
  });
  const caudalVeilMesh = new THREE.Mesh(caudalVeilGeo, silkVeilMatRes.material);
  caudalVeilMesh.name = 'betta-halfmoon-caudal-veil';
  rigRoot.add(caudalVeilMesh);

  // SHOWSTOPPER 2: Grand Sweeping Flowing Dorsal Silk Veil (billowing high & overlapping the halfmoon crown!)
  const dorsalVeilGeo = createCurvedFinGeometry({
    rootCurve: [
      [stationX(bodyLength, 0.42), evaluateDorsalY(profile, 0.42) - 0.018, 0],
      [stationX(bodyLength, 0.62), evaluateDorsalY(profile, 0.62) - 0.018, 0],
      [stationX(bodyLength, 0.80), evaluateDorsalY(profile, 0.80) - 0.016, 0],
      [stationX(bodyLength, 0.94), evaluateDorsalY(profile, 0.94) - 0.014, 0],
    ],
    outerCurve: [
      [stationX(bodyLength, 0.46), 0.56, 0.025],
      [stationX(bodyLength, 0.72), 0.74, -0.03],
      [-0.56, 0.72, 0.028],
      [-0.66, 0.46, -0.015],
    ],
    baseThickness: 0.014,
    tipThickness: 0.0014,
    subdivisionsU: 14,
    subdivisionsV: 24,
    flexWeight: 1.38,
    bodyLength,
  });
  rigRoot.add(new THREE.Mesh(dorsalVeilGeo, silkVeilMatRes.material));

  // SHOWSTOPPER 3: Broad Luxurious Flowing Anal Silk Curtain (draping beneath the belly to meet the halfmoon!)
  const analVeilGeo = createCurvedFinGeometry({
    rootCurve: [
      [stationX(bodyLength, 0.38), evaluateVentralY(profile, 0.38) + 0.018, 0],
      [stationX(bodyLength, 0.58), evaluateVentralY(profile, 0.58) + 0.018, 0],
      [stationX(bodyLength, 0.78), evaluateVentralY(profile, 0.78) + 0.016, 0],
      [stationX(bodyLength, 0.95), evaluateVentralY(profile, 0.95) + 0.014, 0],
    ],
    outerCurve: [
      [stationX(bodyLength, 0.42), -0.58, -0.024],
      [stationX(bodyLength, 0.68), -0.74, 0.032],
      [-0.54, -0.72, -0.026],
      [-0.68, -0.44, 0.016],
    ],
    baseThickness: 0.014,
    tipThickness: 0.0014,
    subdivisionsU: 14,
    subdivisionsV: 26,
    flexWeight: 1.38,
    bodyLength,
  });
  rigRoot.add(new THREE.Mesh(analVeilGeo, silkVeilMatRes.material));

  // Long Flowing Twin Ventral/Pelvic Silk Ribbons streaming elegantly beneath the chest
  const pelvicRig = createMirroredPairedFinRig(rigRoot, profile, {
    name: 'pelvic-ribbon',
    u: 0.31,
    y: evaluateVentralY(profile, 0.31) + 0.02,
    embedZ: 0.01,
    rootCurvePosZ: [
      [0.035, 0.01, 0],
      [-0.045, -0.01, 0],
    ],
    outerCurvePosZ: [
      [-0.04, -0.42, 0.11],
      [-0.18, -0.56, 0.09],
      [-0.28, -0.34, 0.05],
    ],
    baseThickness: 0.011,
    tipThickness: 0.0014,
    subdivisionsU: 10,
    subdivisionsV: 14,
    camber: 0.014,
    flexWeight: 1.3,
    material: pairedSilkMatRes.material,
  });

  // Gossamer Fluttering Translucent Pectoral Fans
  const pecRig = createMirroredPairedFinRig(rigRoot, profile, {
    name: 'pectoral',
    u: 0.28,
    y: -0.04,
    embedZ: 0.012,
    rootCurvePosZ: [
      [0.02, 0.042, 0],
      [0.0, 0.0, 0],
      [-0.02, -0.042, 0],
    ],
    outerCurvePosZ: [
      [-0.08, 0.09, 0.24],
      [-0.28, 0.03, 0.28],
      [-0.26, -0.08, 0.20],
      [-0.12, -0.11, 0.11],
    ],
    baseThickness: 0.01,
    tipThickness: 0.0014,
    camber: 0.014,
    flexWeight: 1.15,
    material: pairedSilkMatRes.material,
  });

  // Iridescent Jewelled Betta Eyes
  const uEye = 0.145;
  const yEye = 0.052;
  const eyeRadius = 0.064;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: '#38bdf8',
    yawOffset: 0.24,
  });
  rigRoot.add(eyes);

  return {
    group,
    species,
    hitRadiusScale: 1.14,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const ampScale = 1 + clamp(params.scaredLevel, 0, 1) * 0.4;
      const scull = Math.sin(params.phase * 1.65) * 0.34 * ampScale;
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);

      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.08 - scull * 0.35, 0.14 + scull, 0);
      pecRig.rightPivot.rotation.set(0.08 + scull * 0.35, -0.14 - scull, 0);

      // Graceful liquid ribbon trail on twin ventral silk streamers
      const pelvSway = Math.sin(params.phase * 1.1 - 0.7) * 0.22;
      const bodyZAtPelv = computeCarangiformZ(pelvicRig.u, bodyLength, swimAmp, swimFreq, params);
      pelvicRig.leftPivot.position.z = pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.rightPivot.position.z = -pelvicRig.baseZ + bodyZAtPelv;
      pelvicRig.leftPivot.rotation.set(pelvSway * 0.4, 0.06 + pelvSway, -0.08);
      pelvicRig.rightPivot.rotation.set(-pelvSway * 0.4, -0.06 - pelvSway, 0.08);

      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};

// ============================================================================
// 4. BOXFISH & LONGHORN COWFISH (yellow-boxfish, longhorn-cowfish)
// ============================================================================

export const buildBoxfish3D: Fish3DBuilderFn = (
  species: FishSpecies,
  textures: SpeciesThreeTextures,
): Fish3DInstance => {
  const group = new THREE.Group();
  group.name = `fish3d-${species.id}`;

  const isCowfish =
    species.id === 'longhorn-cowfish' || species.traits?.headStyle === 'horns';
  const bodyLength = isCowfish ? 1.50 : 1.46;
  const swimMode: SwimMode = 'carangiform';
  // Rigid armored bony Ostraciidae carapace stays poised while tiny fins buzz like a mini-drone!
  const swimAmp = bodyLength * 0.048;
  const swimFreq = 5.8;

  // Sculpted polygonal beveled cube-box carapace (`superPower(u) ≈ 4.2` across carapace!)
  const profile: LoftProfile = {
    length: bodyLength,
    segmentsLength: 48,
    segmentsRadial: 36,
    dorsalY: (u) => {
      // Steep beveled front face (u = 0..0.15) -> crisp flat armored box roof -> sharp pinch to peduncle (u > 0.76)
      const frontBox = smoothstep(0.0, 0.16, u);
      const rearPinch = 1 - smoothstep(0.68, 0.88, u);
      const roofH = isCowfish ? 0.305 : 0.335;
      const boxCore = roofH * (0.35 + 0.65 * Math.pow(frontBox, 0.55)) * rearPinch;
      // Subtle dorsal crest gentle camber
      const crestCam = 0.025 * Math.sin(clamp((u - 0.1) / 0.65, 0, 1) * Math.PI) * rearPinch;
      const peduncle = 0.068 * smoothstep(0.70, 0.96, u);
      return Math.max(0.052, boxCore + crestCam + peduncle);
    },
    ventralY: (u) => {
      // Flat beveled armored belly keel extending cleanly under the cube
      const frontBox = smoothstep(0.0, 0.14, u);
      const rearPinch = 1 - smoothstep(0.68, 0.88, u);
      const bellyH = isCowfish ? 0.285 : 0.325;
      const boxCore = bellyH * (0.32 + 0.68 * Math.pow(frontBox, 0.55)) * rearPinch;
      const peduncle = 0.064 * smoothstep(0.70, 0.96, u);
      return Math.max(0.048, boxCore + peduncle);
    },
    halfWidthZ: (u) => {
      const frontBox = smoothstep(0.0, 0.16, u);
      const rearPinch = 1 - smoothstep(0.66, 0.88, u);
      const boxW = isCowfish ? 0.265 : 0.305;
      // Slightly broader ventral/mid carapace tapering gracefully toward rear tail base
      const boxCore = boxW * (0.36 + 0.64 * Math.pow(frontBox, 0.58)) * (0.86 + 0.14 * Math.sin(u * Math.PI)) * rearPinch;
      const peduncle = 0.056 * smoothstep(0.70, 0.96, u);
      return Math.max(0.042, boxCore + peduncle);
    },
    // Signature high superellipse exponent (~4.2!) sculpting an authentic beveled cube-box armored carapace!
    superPower: (u) => {
      const carapaceMask = smoothstep(0.05, 0.16, u) * (1 - smoothstep(0.70, 0.88, u));
      return 2.0 + (isCowfish ? 2.05 : 2.25) * carapaceMask;
    },
    spineCurveY: (u) => -0.02 * Math.pow(1 - u, 2.2),
    mouthIndent: {
      uMax: 0.07,
      depth: 0.022,
      yOffset: -0.075,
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
    metalness: 0.06,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
    bumpScale: 0.036,
    rimColor: isCowfish ? '#67e8f9' : '#fef08a',
    rimStrength: 0.48,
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
    opacity: 0.74,
    roughness: 0.22,
    clearcoat: 0.76,
    sssColor: '#fef9c3',
    sssStrength: 0.72,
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
    opacity: 0.70,
    roughness: 0.22,
    clearcoat: 0.76,
    sssColor: '#fef9c3',
    sssStrength: 0.74,
  });

  const allUniforms: UnderwaterUniforms[] = [
    bodyMatRes.uniforms,
    medianFinMatRes.uniforms,
    pairedFinMatRes.uniforms,
  ];

  // Beveled polygonal cube-box armored carapace mesh
  group.add(new THREE.Mesh(createLoftedBodyGeometry(profile), bodyMatRes.material));

  // Adorable Protruding Kissing Lips sculpted at the lower-front bevel of the box!
  const lipsPivot = new THREE.Group();
  lipsPivot.name = 'boxfish-kissing-lips';
  lipsPivot.position.set(bodyLength * 0.5 + 0.02, -0.085, 0);

  const lipMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(isCowfish ? '#fde047' : '#f59e0b'),
    roughness: 0.26,
    metalness: 0.04,
    clearcoat: 0.88,
    clearcoatRoughness: 0.1,
  });
  const lipGeo = new THREE.TorusGeometry(0.056, 0.026, 12, 22);
  lipGeo.rotateY(Math.PI / 2);
  const lipRing = new THREE.Mesh(lipGeo, lipMat);
  lipRing.scale.set(0.95, 0.82, 1.08);
  lipsPivot.add(lipRing);

  const mouthInner = new THREE.Mesh(
    new THREE.SphereGeometry(0.036, 12, 10),
    new THREE.MeshStandardMaterial({ color: new THREE.Color('#27120c'), roughness: 0.9 }),
  );
  mouthInner.position.x = -0.016;
  mouthInner.scale.set(0.55, 0.65, 0.85);
  lipsPivot.add(mouthInner);
  group.add(lipsPivot);

  // Iconic Longhorn Cowfish Paired Curved Forward Brow Horns + Rear Ventral Tail Horns!
  if (isCowfish) {
    const hornMatRes = createUnderwaterFishMaterial({
      species,
      textures,
      swimMode,
      isFin: false,
      bodyLength,
      swimAmp,
      swimFreq,
      useSpeciesTexture: false,
      color: '#fef08a',
      roughness: 0.22,
      metalness: 0.06,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      rimColor: '#a7f3d0',
      rimStrength: 0.45,
    });
    allUniforms.push(hornMatRes.uniforms);

    const browU = 0.12;
    const bx = stationX(bodyLength, browU);
    const by = evaluateDorsalY(profile, browU) - 0.025;
    const bz = evaluateLoftSurfaceZ(profile, browU, by * 0.72) * 0.72;

    const rearU = 0.72;
    const rx = stationX(bodyLength, rearU);
    const ry = evaluateVentralY(profile, rearU) + 0.03;
    const rz = evaluateLoftSurfaceZ(profile, rearU, ry * 0.7) * 0.72;

    for (const side of [1, -1] as const) {
      // Paired curved forward cow brow horns sweeping cleanly ahead & subtly upward!
      const frontHornGeo = alignTubeSpineWeights(
        createTaperedTubeGeometry(
          [
            new THREE.Vector3(bx - 0.03, by - 0.02, side * bz),
            new THREE.Vector3(bx + 0.14, by + 0.03, side * (bz + 0.045)),
            new THREE.Vector3(bx + 0.30, by + 0.085, side * (bz + 0.075)),
            new THREE.Vector3(bx + 0.44, by + 0.135, side * (bz + 0.088)),
          ],
          (t) => 0.036 * Math.pow(1 - t, 0.72) + 0.005,
          16,
          10,
          true,
        ),
        bodyLength,
        0.0,
      );
      const frontHorn = new THREE.Mesh(frontHornGeo, hornMatRes.material);
      frontHorn.name = side > 0 ? 'cowfish-brow-horn-posZ' : 'cowfish-brow-horn-negZ';
      group.add(frontHorn);

      // Paired rear ventral tail horns projecting backward from the lower rear carapace corners!
      const rearHornGeo = alignTubeSpineWeights(
        createTaperedTubeGeometry(
          [
            new THREE.Vector3(rx + 0.04, ry + 0.02, side * rz),
            new THREE.Vector3(rx - 0.12, ry - 0.015, side * (rz + 0.03)),
            new THREE.Vector3(rx - 0.28, ry - 0.035, side * (rz + 0.042)),
          ],
          (t) => 0.028 * Math.pow(1 - t, 0.74) + 0.0045,
          12,
          8,
          true,
        ),
        bodyLength,
        0.0,
      );
      const rearHorn = new THREE.Mesh(rearHornGeo, hornMatRes.material);
      rearHorn.name = side > 0 ? 'cowfish-tail-horn-posZ' : 'cowfish-tail-horn-negZ';
      group.add(rearHorn);
    }
  }

  // Cute Small Paddling Rear Dorsal Fin (classic boxfish hover propeller)
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.73), evaluateDorsalY(profile, 0.73) - 0.022, 0],
          [stationX(bodyLength, 0.81), evaluateDorsalY(profile, 0.81) - 0.018, 0],
          [stationX(bodyLength, 0.88), evaluateDorsalY(profile, 0.88) - 0.016, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.77), evaluateDorsalY(profile, 0.75) + 0.17, 0],
          [stationX(bodyLength, 0.86), evaluateDorsalY(profile, 0.82) + 0.18, 0],
          [stationX(bodyLength, 0.93), evaluateDorsalY(profile, 0.88) + 0.09, 0],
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

  // Matching Small Rear Anal Fin
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [stationX(bodyLength, 0.74), evaluateVentralY(profile, 0.74) + 0.022, 0],
          [stationX(bodyLength, 0.82), evaluateVentralY(profile, 0.82) + 0.018, 0],
          [stationX(bodyLength, 0.89), evaluateVentralY(profile, 0.89) + 0.016, 0],
        ],
        outerCurve: [
          [stationX(bodyLength, 0.78), evaluateVentralY(profile, 0.76) - 0.16, 0],
          [stationX(bodyLength, 0.87), evaluateVentralY(profile, 0.82) - 0.17, 0],
          [stationX(bodyLength, 0.94), evaluateVentralY(profile, 0.89) - 0.08, 0],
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

  // Cute Rounded Paddle Caudal Tail (slightly longer graceful rudder for Cowfish)
  const tailBaseX = -bodyLength * 0.465;
  const tailTipX = tailBaseX - (isCowfish ? 0.44 : 0.37);
  const tailSpanY = isCowfish ? 0.25 : 0.23;
  group.add(
    new THREE.Mesh(
      createCurvedFinGeometry({
        rootCurve: [
          [tailBaseX, 0.068, 0],
          [tailBaseX - 0.024, 0.0, 0],
          [tailBaseX, -0.068, 0],
        ],
        outerCurve: [
          [tailTipX + 0.06, tailSpanY, 0],
          [tailTipX + 0.01, tailSpanY * 0.62, 0],
          [tailTipX, 0.0, 0],
          [tailTipX + 0.01, -tailSpanY * 0.62, 0],
          [tailTipX + 0.06, -tailSpanY, 0],
        ],
        baseThickness: 0.015,
        tipThickness: 0.0018,
        subdivisionsU: 10,
        subdivisionsV: 18,
        flexWeight: 1.15,
        bodyLength,
      }),
      medianFinMatRes.material,
    ),
  );

  // Adorable Tiny Rapidly-Buzzing Hover-Drone Pectoral Fans
  const pecRig = createMirroredPairedFinRig(group, profile, {
    name: 'pectoral',
    u: 0.35,
    y: -0.045,
    embedZ: 0.018,
    rootCurvePosZ: [
      [0.02, 0.055, 0],
      [0.0, 0.0, 0],
      [-0.02, -0.055, 0],
    ],
    outerCurvePosZ: [
      [-0.06, 0.11, 0.17],
      [-0.21, 0.05, 0.21],
      [-0.22, -0.05, 0.20],
      [-0.10, -0.10, 0.14],
    ],
    baseThickness: 0.012,
    tipThickness: 0.0016,
    camber: 0.012,
    flexWeight: 1.0,
    material: pairedFinMatRes.material,
  });

  // Big Expressive Wide-Set Cube-Corner Eyes
  const uEye = 0.165;
  const yEye = isCowfish ? 0.135 : 0.14;
  const eyeRadius = 0.088;
  const eyes = createAnatomicalEyePair({
    x: stationX(bodyLength, uEye),
    y: yEye,
    z: computeEyePlacementZ(profile, uEye, yEye, eyeRadius),
    radius: eyeRadius,
    irisColor: species.traits?.eyeColor ?? '#fef08a',
    yawOffset: 0.3,
  });
  group.add(eyes);

  sanitizeBufferGeometry(lipGeo);

  return {
    group,
    species,
    hitRadiusScale: isCowfish ? 1.12 : 1.04,
    update: (params: Fish3DUpdateParams) => {
      for (const u of allUniforms) {
        updateUnderwaterUniforms(u, params);
      }
      const scared = clamp(params.scaredLevel, 0, 1);
      // Signature high-frequency mini-helicopter boxfish pectoral buzz!
      const buzz = Math.sin(params.phase * 3.4) * (0.44 + scared * 0.2);
      const bodyZAtPec = computeCarangiformZ(pecRig.u, bodyLength, swimAmp, swimFreq, params);

      pecRig.leftPivot.position.z = pecRig.baseZ + bodyZAtPec;
      pecRig.rightPivot.position.z = -pecRig.baseZ + bodyZAtPec;
      pecRig.leftPivot.rotation.set(-0.08 - buzz * 0.42, 0.18 + buzz, 0);
      pecRig.rightPivot.rotation.set(0.08 + buzz * 0.42, -0.18 - buzz, 0);

      lipsPivot.position.z = computeCarangiformZ(0.01, bodyLength, swimAmp, swimFreq, params);
      eyes.position.z = computeCarangiformZ(uEye, bodyLength, swimAmp, swimFreq, params);
    },
    dispose: () => {
      disposeInstanceHierarchy(group);
    },
  };
};
