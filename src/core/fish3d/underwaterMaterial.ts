import * as THREE from 'three';
import type { FishSpecies } from '../fishCatalog';
import { getActiveRenderTier, getRenderTierBudget } from './perfProfile';
import { generateSpeciesCanvasTextures } from './textureGenerator';
import type {
  Fish3DUpdateParams,
  SpeciesThreeTextures,
  SwimMode,
  UnderwaterMaterialOptions,
  UnderwaterUniforms,
} from './types';

// ---------------------------------------------------------------------------
// Species Three.js CanvasTexture Cache
// ---------------------------------------------------------------------------

const speciesTextureCache = new Map<string, SpeciesThreeTextures>();

function createConfiguredCanvasTexture(
  canvas: HTMLCanvasElement,
  isColorData: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  // CRITICAL: Canvas2D paints y=0 at top (Dorsal, v=0) -> y=H at bottom (Ventral, v=1).
  // Setting flipY = false aligns WebGL UV v=0..1 directly with Canvas2D y=0..H without inversion.
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const budget = getRenderTierBudget(getActiveRenderTier());
  tex.anisotropy = budget.maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = isColorData ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createEmptyTextureBundle(): SpeciesThreeTextures {
  return {
    albedoMap: null,
    bumpMap: null,
    emissiveMap: null,
    finAlbedoMap: null,
    finAlphaMap: null,
    dispose: () => {
      // No GPU textures allocated in headless/Node environments.
    },
  };
}

/**
 * Returns a cached `SpeciesThreeTextures` bundle for `species.id`.
 * Gracefully returns null texture maps in headless/Node environments (Vitest)
 * where `document` / HTML5 Canvas2D is unavailable.
 *
 * NOTE: Returned textures are shared across all live instances of the same species.
 * Individual `Fish3DInstance.dispose()` implementations should NOT call `textures.dispose()`;
 * use `clearSpeciesTextureCache()` only on full engine teardown.
 */
export function getOrCreateSpeciesTextures(species: FishSpecies): SpeciesThreeTextures {
  if (typeof document === 'undefined') {
    return createEmptyTextureBundle();
  }

  const cached = speciesTextureCache.get(species.id);
  if (cached) {
    return cached;
  }

  const canvases = generateSpeciesCanvasTextures(species);
  if (!canvases) {
    return createEmptyTextureBundle();
  }

  const albedoMap = createConfiguredCanvasTexture(canvases.albedoCanvas, true);
  const bumpMap = createConfiguredCanvasTexture(canvases.bumpCanvas, false);
  const emissiveMap = canvases.emissiveCanvas
    ? createConfiguredCanvasTexture(canvases.emissiveCanvas, true)
    : null;
  const finAlbedoMap = createConfiguredCanvasTexture(canvases.finAlbedoCanvas, true);
  const finAlphaMap = createConfiguredCanvasTexture(canvases.finAlphaCanvas, false);

  const bundle: SpeciesThreeTextures = {
    albedoMap,
    bumpMap,
    emissiveMap,
    finAlbedoMap,
    finAlphaMap,
    dispose: () => {
      albedoMap.dispose();
      bumpMap.dispose();
      emissiveMap?.dispose();
      finAlbedoMap.dispose();
      finAlphaMap.dispose();
      if (speciesTextureCache.get(species.id) === bundle) {
        speciesTextureCache.delete(species.id);
      }
    },
  };

  speciesTextureCache.set(species.id, bundle);
  return bundle;
}

/**
 * Disposes and clears all cached species textures from GPU memory.
 */
export function clearSpeciesTextureCache(): void {
  for (const bundle of Array.from(speciesTextureCache.values())) {
    bundle.dispose();
  }
  speciesTextureCache.clear();
}

// ---------------------------------------------------------------------------
// Swim Mode Shader Code Generators
// ---------------------------------------------------------------------------

function getDefaultSwimAmp(swimMode: SwimMode, bodyLength: number): number {
  switch (swimMode) {
    case 'carangiform':
      return bodyLength * 0.085;
    case 'thunniform':
      return bodyLength * 0.072;
    case 'cetacean':
      return bodyLength * 0.068;
    case 'rajiform':
      return bodyLength * 0.22;
    case 'medusa':
      return bodyLength * 0.24;
    case 'inflate':
      return bodyLength * 0.075;
    case 'seahorse':
      return bodyLength * 0.06;
    case 'octopus':
      return bodyLength * 0.14;
    case 'turtle':
      return bodyLength * 0.05;
  }
}

function getDefaultSwimFreq(swimMode: SwimMode): number {
  switch (swimMode) {
    case 'carangiform':
      return 5.4;
    case 'thunniform':
      return 4.6;
    case 'cetacean':
      return 4.1;
    case 'rajiform':
      return 3.4;
    case 'medusa':
      return 3.6;
    case 'inflate':
      return 5.6;
    case 'seahorse':
      return 4.2;
    case 'octopus':
      return 4.8;
    case 'turtle':
      return 2.6;
  }
}

/**
 * Generates the GLSL deformation function `void uwDeform(inout vec3 pos, inout vec3 norm, out float outSpineT, out float outFlex)`
 * tailored to the specific `(swimMode, isFin)` pair.
 */
function buildVertexDeformFunctionGLSL(swimMode: SwimMode, isFin: boolean): string {
  const header = /* glsl */ `
float uwPow(float x, float p) {
  return x <= 0.00001 ? 0.0 : pow(x, p);
}

vec3 uwNormalizeSafe(vec3 v) {
  float len = length(v);
  return len > 0.00001 ? (v / len) : vec3(0.0, 1.0, 0.0);
}

void uwDeform(inout vec3 pos, inout vec3 norm, out float outSpineT, out float outFlex) {
  float uwLen = max(uBodyLength, 0.05);
  float uwGeoT = clamp((uwLen * 0.5 - pos.x) / uwLen, 0.0, 1.65);
  float uwT = aSpineT > 0.0001 ? aSpineT : uwGeoT;
  float uwFlex = clamp(aFinFlex, 0.0, 1.5);
  float uwAmp = uSwimAmp * (1.0 + uScared * 0.58);
  outSpineT = uwT;
  outFlex = uwFlex;
`;

  let body = '';

  switch (swimMode) {
    case 'carangiform': {
      body = isFin
        ? /* glsl */ `
  if (uFollowBodyWave > 0.5) {
    float env = uwPow(clamp(uwT, 0.0, 1.5), 1.8);
    float arg = uwT * uSwimFreq - uPhase;
    float waveZ = sin(arg) * uwAmp * env;
    float bendEnv = uwPow(clamp(uwT, 0.0, 1.5), 1.45) - 0.18 * clamp(uwT, 0.0, 1.0);
    float bendZ = uTurnBend * uwLen * 0.22 * bendEnv;
    float flutter = sin(arg - 0.85 * uwFlex) * uwAmp * 0.44 * uwFlex;
    pos.z += waveZ + bendZ + flutter;
    float slope = (cos(arg) * uwAmp * env * (uSwimFreq / uwLen)) + (uTurnBend * 0.28 * clamp(uwT, 0.0, 1.2));
    norm = uwNormalizeSafe(vec3(norm.x + norm.z * slope * 0.65, norm.y, norm.z - norm.x * slope * 0.65));
  } else {
    // JS-pivoted paired fin: local trailing membrane ripple without displacing root from body
    float ripple = sin(uPhase * 1.15 - uwFlex * 2.3) * uwAmp * 0.45 * uwFlex;
    pos += norm * (ripple * 0.55);
    pos.y += ripple * 0.25;
  }
`
        : /* glsl */ `
  float env = uwPow(clamp(uwT, 0.0, 1.5), 1.8);
  float arg = uwT * uSwimFreq - uPhase;
  float waveZ = sin(arg) * uwAmp * env;
  float bendEnv = uwPow(clamp(uwT, 0.0, 1.5), 1.45) - 0.18 * clamp(uwT, 0.0, 1.0);
  float bendZ = uTurnBend * uwLen * 0.22 * bendEnv;
  pos.z += waveZ + bendZ;
  float slope = (cos(arg) * uwAmp * env * (uSwimFreq / uwLen)) + (uTurnBend * 0.28 * clamp(uwT, 0.0, 1.2));
  norm = uwNormalizeSafe(vec3(norm.x + norm.z * slope * 0.65, norm.y, norm.z - norm.x * slope * 0.65));
`;
      break;
    }

    case 'thunniform': {
      body = isFin
        ? /* glsl */ `
  if (uFollowBodyWave > 0.5) {
    float tRear = clamp((uwT - 0.16) / 0.84, 0.0, 1.45);
    float env = uwPow(tRear, 2.2);
    float arg = uwT * uSwimFreq - uPhase;
    float waveZ = sin(arg) * uwAmp * env;
    float bendZ = uTurnBend * uwLen * 0.18 * uwPow(clamp(uwT, 0.0, 1.45), 1.6);
    float flutter = sin(arg - 0.7 * uwFlex) * uwAmp * 0.32 * uwFlex * (0.25 + 0.75 * env);
    pos.z += waveZ + bendZ + flutter;
    float slope = (cos(arg) * uwAmp * env * (uSwimFreq / uwLen)) + (uTurnBend * 0.22 * clamp(uwT, 0.0, 1.2));
    norm = uwNormalizeSafe(vec3(norm.x + norm.z * slope * 0.6, norm.y, norm.z - norm.x * slope * 0.6));
  } else {
    float ripple = sin(uPhase * 0.9 - uwFlex * 1.9) * uwAmp * 0.24 * uwFlex;
    pos.y += ripple;
  }
`
        : /* glsl */ `
  float tRear = clamp((uwT - 0.16) / 0.84, 0.0, 1.45);
  float env = uwPow(tRear, 2.2);
  float arg = uwT * uSwimFreq - uPhase;
  float waveZ = sin(arg) * uwAmp * env;
  float bendZ = uTurnBend * uwLen * 0.18 * uwPow(clamp(uwT, 0.0, 1.45), 1.6);
  pos.z += waveZ + bendZ;
  float slope = (cos(arg) * uwAmp * env * (uSwimFreq / uwLen)) + (uTurnBend * 0.22 * clamp(uwT, 0.0, 1.2));
  norm = uwNormalizeSafe(vec3(norm.x + norm.z * slope * 0.6, norm.y, norm.z - norm.x * slope * 0.6));
`;
      break;
    }

    case 'cetacean': {
      body = isFin
        ? /* glsl */ `
  if (uFollowBodyWave > 0.5) {
    float tRear = clamp((uwT - 0.20) / 0.80, 0.0, 1.45);
    float env = uwPow(tRear, 1.9);
    float arg = uwT * uSwimFreq - uPhase;
    float waveY = sin(arg) * uwAmp * env;
    float flukeFlex = sin(arg - 0.75 * uwFlex) * uwAmp * 0.34 * uwFlex;
    pos.y += waveY + flukeFlex;
    pos.z += uTurnBend * uwLen * 0.14 * uwPow(clamp(uwT, 0.0, 1.4), 1.5);
    float slopeY = cos(arg) * uwAmp * env * (uSwimFreq / uwLen);
    norm = uwNormalizeSafe(vec3(norm.x + norm.y * slopeY * 0.6, norm.y - norm.x * slopeY * 0.6, norm.z));
  } else {
    float ripple = sin(uPhase * 0.85 - uwFlex * 1.8) * uwAmp * 0.26 * uwFlex;
    pos.y += ripple;
  }
`
        : /* glsl */ `
  float tRear = clamp((uwT - 0.20) / 0.80, 0.0, 1.45);
  float env = uwPow(tRear, 1.9);
  float arg = uwT * uSwimFreq - uPhase;
  float waveY = sin(arg) * uwAmp * env;
  pos.y += waveY;
  pos.z += uTurnBend * uwLen * 0.14 * uwPow(clamp(uwT, 0.0, 1.4), 1.5);
  float slopeY = cos(arg) * uwAmp * env * (uSwimFreq / uwLen);
  norm = uwNormalizeSafe(vec3(norm.x + norm.y * slopeY * 0.6, norm.y - norm.x * slopeY * 0.6, norm.z));
`;
      break;
    }

    case 'rajiform': {
      body = /* glsl */ `
  float spanT = clamp(abs(pos.z) / max(uwLen * 0.62, 0.05), 0.0, 1.45);
  float chordT = clamp((uwLen * 0.5 - pos.x) / uwLen, 0.0, 1.65);
  float wingEnv = uwPow(max(spanT, uwFlex * 0.9), 1.38);
  float flapArg = uPhase - chordT * uSwimFreq - spanT * 1.35;
  float flapY = sin(flapArg) * uwAmp * wingEnv;
  // Subtle natural arc conservation at wingtips + gentle turn banking
  pos.y += flapY + uTurnBend * pos.z * 0.15;
  pos.z *= 1.0 - 0.055 * abs(sin(flapArg)) * clamp(wingEnv, 0.0, 1.2);
  // Subtle trailing whip-tail undulation behind main disc
  float tailMask = smoothstep(0.85, 1.15, chordT) * (1.0 - smoothstep(0.04, 0.22, spanT));
  if (tailMask > 0.001) {
    pos.y += sin(uPhase - chordT * 4.5) * uwAmp * 0.26 * tailMask;
    pos.z += (cos(uPhase * 0.7 - chordT * 3.8) * uwAmp * 0.18 + uTurnBend * uwLen * 0.16) * tailMask;
  }
  float dzSlope = cos(flapArg) * uwAmp * wingEnv * (1.35 / max(uwLen * 0.62, 0.05)) * sign(pos.z);
  norm = uwNormalizeSafe(vec3(norm.x, norm.y - norm.z * dzSlope * 0.5, norm.z + norm.y * dzSlope * 0.5));
`;
      break;
    }

    case 'medusa': {
      body = isFin
        ? /* glsl */ `
  // Trailing oral arms & filamentous tentacles
  float pulse = 0.5 + 0.5 * sin(uPhase - 0.35 * sin(uPhase));
  float t = clamp(max(aSpineT, uwFlex), 0.0, 1.2);
  float lag = uPhase - t * uSwimFreq;
  float seed = pos.x * 6.1 + pos.z * 7.3;
  float env = uwPow(t, 1.35);
  pos.x += sin(lag + seed) * uwAmp * 0.58 * env;
  pos.z += (cos(lag * 0.85 + seed * 1.15) * uwAmp * 0.58 + uTurnBend * uwLen * 0.14) * env;
  pos.y += (pulse - 0.5) * uwAmp * 0.18 * (1.0 - 0.45 * t);
`
        : /* glsl */ `
  // Double-walled translucent umbrella bell contraction
  float pulse = 0.5 + 0.5 * sin(uPhase - 0.35 * sin(uPhase));
  float halfL = max(uwLen * 0.5, 0.05);
  float heightNorm = clamp(pos.y / halfL, -1.0, 1.0);
  float marginMask = smoothstep(0.65, -0.35, heightNorm);
  float azim = atan(pos.z, pos.x);
  float rimWave = sin(azim * 8.0 + uTime * 2.1) * 0.032 * marginMask;
  float radialScale = 1.0 - (pulse - 0.42) * clamp(uwAmp / halfL, 0.0, 0.65) * 0.52 * marginMask + rimWave;
  pos.xz *= radialScale;
  pos.y += (pulse - 0.45) * uwAmp * 0.26 * (0.35 + 0.65 * smoothstep(-0.3, 0.7, heightNorm));
`;
      break;
    }

    case 'inflate': {
      body = isFin
        ? /* glsl */ `
  if (uFollowBodyWave > 0.5) {
    float env = uwPow(clamp(uwT, 0.0, 1.5), 1.9);
    float arg = uwT * uSwimFreq - uPhase;
    pos.z += sin(arg) * uwAmp * env + uTurnBend * uwLen * 0.16 * env;
    pos.z += sin(arg - 0.9 * uwFlex) * uwAmp * 0.48 * uwFlex;
    // Push fins outward gently during spherical inflation so they stay outside inflated belly
    float bodyMask = 1.0 - smoothstep(0.68, 0.95, uwT);
    vec3 dir = uwNormalizeSafe(pos - vec3(uwLen * 0.04, 0.0, 0.0));
    pos += dir * (uScared * uwLen * 0.16 * bodyMask);
  } else {
    // High-frequency cute puffer pectoral flutter
    float buzz = sin(uPhase * 2.8 - uwFlex * 2.4) * uwAmp * 0.5 * uwFlex;
    pos.y += buzz * 0.55;
    pos.x += buzz * 0.35;
  }
`
        : /* glsl */ `
  // 3D spherical inflation driven by uScared (keeps caudal peduncle articulated)
  float bodyMask = 1.0 - smoothstep(0.66, 0.95, uwT);
  vec3 center = vec3(uwLen * 0.04, 0.0, 0.0);
  vec3 dir = uwNormalizeSafe(pos - center);
  float bellyBoost = pos.y < 0.0 ? 1.25 : 0.92;
  float puff = uScared * uwLen * 0.24 * bodyMask * bellyBoost;
  pos += vec3(dir.x * puff * 0.62, dir.y * puff * 1.05, dir.z * puff * 1.12);
  // Agile tail wiggle on top of inflation
  float env = uwPow(clamp(uwT, 0.0, 1.5), 1.95);
  float arg = uwT * uSwimFreq - uPhase;
  pos.z += sin(arg) * uwAmp * env + uTurnBend * uwLen * 0.18 * uwPow(clamp(uwT, 0.0, 1.4), 1.5);
`;
      break;
    }

    case 'seahorse': {
      body = isFin
        ? /* glsl */ `
  // Rapid hummingbird-like dorsal/pectoral fin shimmer
  float shimmer = sin(uPhase * 4.4 - uwFlex * 3.4) * uwAmp * 0.68 * uwFlex;
  pos.z += shimmer;
  pos.y += sin(uPhase * 0.9) * uwAmp * 0.22;
`
        : /* glsl */ `
  // Gentle upright buoyancy bob + curled prehensile tail sway
  float tailMask = smoothstep(0.52, 1.0, clamp(aSpineT, 0.0, 1.0));
  pos.y += sin(uPhase * 0.9) * uwAmp * 0.24;
  pos.x += sin(uPhase * 1.05 - aSpineT * 2.6) * uwAmp * 0.36 * tailMask;
  pos.z += (sin(uPhase * 0.72) * uwAmp * 0.16 + uTurnBend * uwLen * 0.14) * tailMask;
`;
      break;
    }

    case 'octopus': {
      body = isFin
        ? /* glsl */ `
  // Sinuous traveling wave along all 8 tapered arms
  float t = clamp(max(aSpineT, uwFlex), 0.0, 1.2);
  float env = uwPow(t, 1.28);
  float armAngle = atan(pos.z, pos.x);
  float w1 = sin(uPhase * 1.25 - t * uSwimFreq + armAngle * 2.0);
  float w2 = cos(uPhase * 0.92 - t * uSwimFreq * 0.72 + armAngle * 1.6);
  pos.y += w1 * uwAmp * 0.62 * env;
  pos.z += (w2 * uwAmp * 0.48 + uTurnBend * uwLen * 0.18) * env;
  pos.x -= abs(w1) * uwAmp * 0.15 * env;
`
        : /* glsl */ `
  // Rhythmic cephalopod mantle breathing pulse
  float breath = sin(uPhase * 1.15);
  float pulseMask = smoothstep(0.05, 0.65, 1.0 - uwT);
  pos += norm * (breath * uwAmp * 0.15 * pulseMask);
  pos.y += sin(uPhase * 0.8) * uwAmp * 0.09;
`;
      break;
    }

    case 'turtle': {
      body = isFin
        ? /* glsl */ `
  // Hydrofoil flipper tip flex complementing shoulder wingbeat
  float tipEnv = uwPow(uwFlex, 1.35);
  pos.y += sin(uPhase - uwFlex * 1.7) * uwAmp * 0.55 * tipEnv;
  pos.x += cos(uPhase - uwFlex * 1.3) * uwAmp * 0.18 * uwFlex;
`
        : /* glsl */ `
  // Rigid armored carapace stays solid with serene ocean glider pitch & heave
  float pitch = sin(uPhase) * uwAmp * 0.18;
  pos.y += pitch * (pos.x / max(uwLen * 0.5, 0.1)) + sin(uPhase - 0.55) * uwAmp * 0.14;
`;
      break;
    }
  }

  return `${header}${body}}\n`;
}

const FRAGMENT_BASE_HELPERS_GLSL = /* glsl */ `
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uRimPower;
uniform vec3 uSssColor;
uniform float uSssStrength;

varying vec3 vUwWorldNormal;
varying float vUwFinFlex;
varying float vUwSpineT;

float uwFragPow(float x, float p) {
  return x <= 0.00001 ? 0.0 : pow(x, p);
}
`;

const FRAGMENT_CAUSTICS_HELPERS_GLSL = /* glsl */ `
${FRAGMENT_BASE_HELPERS_GLSL}
uniform float uTime;
uniform float uCausticsIntensity;
uniform float uLightMode;

varying vec2 vUwCausticUv;

float uwCausticRibbons(vec2 uv, float t) {
  vec2 p = uv * 1.55;
  float w1 = sin(p.x * 2.35 + t * 1.12 + sin(p.y * 1.95 - t * 0.84));
  float w2 = sin(p.y * 2.65 - t * 1.04 + cos(p.x * 2.15 + t * 0.91));
  float w3 = sin((p.x + p.y) * 1.85 + t * 0.76 + sin((p.x - p.y) * 1.62 - t * 1.08));
  float ridge = abs(w1 + w2 + w3 * 0.62) / 2.62;
  float primary = uwFragPow(clamp(1.0 - ridge, 0.0, 1.0), 4.0);
  float shimmer = uwFragPow(
    clamp(1.0 - abs(sin(p.x * 4.05 - t * 1.55 + cos(p.y * 3.65 + t * 1.28))), 0.0, 1.0),
    5.0
  );
  return primary * 0.86 + shimmer * 0.34;
}
`;

// ---------------------------------------------------------------------------
// Underwater PBR + GPU Swim Material Factory
// ---------------------------------------------------------------------------

/**
 * Creates a customized `THREE.MeshPhysicalMaterial` enhanced via `onBeforeCompile` with:
 * - Biomechanical GPU vertex swimming deformation across all 9 `SwimMode`s (zero CPU mesh rebuild).
 * - Animated procedural underwater caustics projected onto upward-facing (`worldNormal.y > 0.05`) surfaces.
 * - Fresnel wet clearcoat rim-lighting catching bump-mapped scales and fin rays.
 * - Backlit translucent subsurface scattering (SSS) glow for fins, membranes, and jellyfish bells.
 */
export function createUnderwaterFishMaterial(
  opts: UnderwaterMaterialOptions,
): { material: THREE.MeshPhysicalMaterial; uniforms: UnderwaterUniforms } {
  const {
    species,
    textures,
    swimMode,
    isFin = false,
    bodyLength = 2.0,
    useSpeciesTexture = true,
  } = opts;

  const budget = getRenderTierBudget(getActiveRenderTier());
  const useClearcoat = budget.useClearcoat;
  const useBumpMap = budget.useBumpMap;
  const useCaustics = budget.useCaustics;

  const isMedusa = swimMode === 'medusa';
  const isTranslucent = Boolean(species.traits?.translucent || isMedusa);
  const sheen = species.traits?.scaleSheen ?? 0.55;

  const map = useSpeciesTexture
    ? isFin
      ? textures.finAlbedoMap
      : textures.albedoMap
    : null;
  const alphaMap = useSpeciesTexture && isFin ? textures.finAlphaMap : null;
  const bumpMap =
    useBumpMap && useSpeciesTexture
      ? isFin
        ? textures.finAlphaMap
        : textures.bumpMap
      : null;
  const emissiveMap = useSpeciesTexture && !isFin ? textures.emissiveMap : null;

  const baseColor =
    opts.color !== undefined
      ? new THREE.Color(opts.color)
      : map
        ? new THREE.Color('#ffffff')
        : new THREE.Color(isFin ? species.secondaryColor : species.primaryColor);

  const defaultOpacity = isFin
    ? isTranslucent
      ? 0.72
      : 0.92
    : isMedusa
      ? 0.66
      : isTranslucent
        ? 0.85
        : 1.0;

  const opacity = opts.opacity ?? defaultOpacity;
  const transparent = opts.transparent ?? (isFin || opacity < 0.99 || alphaMap !== null);
  const depthWrite =
    opts.depthWrite ?? !(isFin || isMedusa || (transparent && opacity < 0.88));

  const defaultEmissiveIntensity =
    opts.emissiveIntensity ??
    (emissiveMap ? (species.traits?.bioluminescent ? 1.45 : 1.05) : 0.0);

  const material = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    map,
    alphaMap,
    bumpMap,
    bumpScale: opts.bumpScale ?? (isFin ? 0.015 : 0.028),
    emissive: emissiveMap ? new THREE.Color('#ffffff') : new THREE.Color('#000000'),
    emissiveMap,
    emissiveIntensity: defaultEmissiveIntensity,
    roughness: opts.roughness ?? (isFin ? 0.30 : Math.max(0.14, 0.34 - sheen * 0.16)),
    metalness: opts.metalness ?? (isFin ? 0.06 : Math.min(0.30, 0.06 + sheen * 0.16)),
    clearcoat: useClearcoat ? (opts.clearcoat ?? (isMedusa ? 0.95 : isFin ? 0.62 : 0.78)) : 0,
    clearcoatRoughness: useClearcoat
      ? (opts.clearcoatRoughness ?? (isMedusa ? 0.08 : isFin ? 0.22 : 0.14))
      : 1.0,
    transparent,
    opacity,
    alphaTest: isFin ? 0.015 : 0.0,
    depthWrite,
    side: opts.side ?? (isFin || isMedusa ? THREE.DoubleSide : THREE.FrontSide),
  });

  // Derive natural rim & backlit SSS tints harmonized with the species palette
  const defaultRimColor = new THREE.Color(
    species.traits?.bioluminescent || isMedusa ? '#a5f3fc' : '#7dd3fc',
  );
  if (opts.rimColor !== undefined) {
    defaultRimColor.set(opts.rimColor);
  }

  const defaultSssColor = new THREE.Color(
    isMedusa
      ? species.accentColor
      : isFin
        ? species.primaryColor
        : species.accentColor,
  );
  if (opts.sssColor !== undefined) {
    defaultSssColor.set(opts.sssColor);
  } else {
    // Lift SSS tint slightly toward sunlit aqua-gold so thin fins glow luminously
    defaultSssColor.lerp(new THREE.Color('#d8f8ff'), isMedusa ? 0.35 : 0.22);
  }

  const uniforms: UnderwaterUniforms = {
    uTime: { value: 0 },
    uPhase: { value: 0 },
    uSwimAmp: { value: opts.swimAmp ?? getDefaultSwimAmp(swimMode, bodyLength) },
    uSwimFreq: { value: opts.swimFreq ?? getDefaultSwimFreq(swimMode) },
    uTurnBend: { value: 0 },
    uScared: { value: 0 },
    uBodyLength: { value: bodyLength },
    uFollowBodyWave: { value: (opts.followBodyWave ?? true) ? 1.0 : 0.0 },
    uCausticsIntensity: { value: useCaustics ? (opts.causticsIntensity ?? (isFin ? 0.22 : 0.42)) : 0.0 },
    uRimColor: { value: defaultRimColor },
    uRimStrength: { value: opts.rimStrength ?? (isMedusa ? 0.88 : isFin ? 0.44 : 0.48) },
    uRimPower: { value: isMedusa ? 2.4 : 3.0 },
    uSssColor: { value: defaultSssColor },
    uSssStrength: { value: opts.sssStrength ?? (isMedusa ? 0.68 : isFin ? 0.56 : 0.16) },
    uLightMode: { value: 0.0 },
  };

  // Unique shader program cache key per biomechanical swim mode, fin/body variant, and caustics path
  const programCacheKey = `underwater_fish_v2_${swimMode}_${isFin ? 'fin' : 'body'}_caustics${useCaustics ? 1 : 0}`;
  material.customProgramCacheKey = () => programCacheKey;

  const deformGLSL = buildVertexDeformFunctionGLSL(swimMode, isFin);
  const vertVaryingDecl = useCaustics
    ? `varying vec3 vUwWorldNormal;\nvarying vec2 vUwCausticUv;\nvarying float vUwFinFlex;\nvarying float vUwSpineT;`
    : `varying vec3 vUwWorldNormal;\nvarying float vUwFinFlex;\nvarying float vUwSpineT;`;

  const vertWorldExport = useCaustics
    ? /* glsl */ `
vec4 uwWorldPos = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  uwWorldPos = batchingMatrix * uwWorldPos;
#endif
#ifdef USE_INSTANCING
  uwWorldPos = instanceMatrix * uwWorldPos;
#endif
uwWorldPos = modelMatrix * uwWorldPos;

float uwScale = max( length( modelMatrix[0].xyz ), 0.001 );
vUwCausticUv = ( uwWorldPos.xz / uwScale ) * ( 1.25 / max( uBodyLength, 0.6 ) );
vUwWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
vUwFinFlex = uwOutFlex;
vUwSpineT = uwOutSpineT;
`
    : /* glsl */ `
vUwWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
vUwFinFlex = uwOutFlex;
vUwSpineT = uwOutSpineT;
`;

  const fragHelpers = useCaustics ? FRAGMENT_CAUSTICS_HELPERS_GLSL : FRAGMENT_BASE_HELPERS_GLSL;
  const fragCausticsBlock = useCaustics
    ? /* glsl */ `
// (a) Animated overhead underwater caustics on upward-facing dorsal surfaces
float uwUpMask = smoothstep( 0.05, 0.72, uwWN.y );
if ( uwUpMask > 0.001 && uCausticsIntensity > 0.001 ) {
  float uwCaustic = uwCausticRibbons( vUwCausticUv + vec2( uTime * 0.08, uTime * 0.05 ), uTime );
  vec3 uwCausticTint = mix( vec3( 0.34, 0.86, 1.0 ), vec3( 0.78, 0.98, 1.0 ), uLightMode );
  outgoingLight += uwCausticTint * uwCaustic * uwUpMask * uCausticsIntensity;
}
`
    : '';

  material.onBeforeCompile = (shader) => {
    // Bind live uniforms directly by object reference so per-frame updates need zero recompiles
    Object.assign(shader.uniforms, uniforms);

    // 1. Vertex shader declarations
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
#include <common>
attribute float aSpineT;
attribute float aFinFlex;

uniform float uTime;
uniform float uPhase;
uniform float uSwimAmp;
uniform float uSwimFreq;
uniform float uTurnBend;
uniform float uScared;
uniform float uBodyLength;
uniform float uFollowBodyWave;

${vertVaryingDecl}

${deformGLSL}
`,
    );

    // 2. Deform objectNormal & transformed consistently before Three.js normal/projection steps
    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      /* glsl */ `
#include <beginnormal_vertex>
vec3 uwDeformedPos = vec3( position );
float uwOutSpineT = 0.0;
float uwOutFlex = 0.0;
uwDeform( uwDeformedPos, objectNormal, uwOutSpineT, uwOutFlex );
`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
vec3 transformed = uwDeformedPos;
#ifdef USE_ALPHAHASH
  vPosition = uwDeformedPos;
#endif
`,
    );

    // 3. Export world normal & optional scale-normalized caustic UVs without colliding with worldPosition
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
#include <worldpos_vertex>
${vertWorldExport}
`,
    );

    // 4. Fragment shader underwater optics declarations
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
#include <common>
${fragHelpers}
`,
    );

    // 5. Inject optional caustics + Fresnel wet rim + backlit subsurface scattering right before output
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
vec3 uwWN = normalize( vUwWorldNormal );
#ifdef DOUBLE_SIDED
  uwWN *= ( gl_FrontFacing ? 1.0 : -1.0 );
#endif
vec3 uwViewDir = normalize( vViewPosition );
vec3 uwViewNorm = normalize( normal );
float uwNdotV = clamp( dot( uwViewNorm, uwViewDir ), 0.0, 1.0 );
${fragCausticsBlock}
// (b) Wet aquatic Fresnel rim-light catching scales & silhouette contours
float uwFresnel = uwFragPow( 1.0 - uwNdotV, uRimPower );
float uwRimBias = 0.45 + 0.55 * smoothstep( -0.35, 0.75, uwWN.y );
outgoingLight += uRimColor * uwFresnel * uRimStrength * uwRimBias;

// (c) Backlit translucent subsurface scattering (especially vivid on thin fins & jellies)
if ( uSssStrength > 0.001 ) {
  float uwWrapTop = clamp( ( uwWN.y + 0.45 ) / 1.45, 0.0, 1.0 );
  float uwThin = clamp( 0.35 + vUwFinFlex * 0.85, 0.0, 1.25 );
  float uwSss = ( 0.32 + 0.68 * uwFragPow( 1.0 - uwNdotV, 1.65 ) ) * uwWrapTop * uwThin;
  vec3 uwBaseTint = mix( vec3( 0.36 ), diffuseColor.rgb, 0.72 );
  outgoingLight += uSssColor * uwBaseTint * uwSss * uSssStrength;
}

#include <opaque_fragment>
`,
    );
  };

  return { material, uniforms };
}

/**
 * Convenience per-frame updater syncing `Fish3DUpdateParams` into an `UnderwaterUniforms` dictionary.
 */
export function updateUnderwaterUniforms(
  uniforms: UnderwaterUniforms,
  params: Fish3DUpdateParams,
  options?: { causticsMultiplier?: number },
): void {
  uniforms.uTime.value = params.timeSec;
  uniforms.uPhase.value = params.phase;
  uniforms.uTurnBend.value = THREE.MathUtils.clamp(params.turnBend, -1.25, 1.25);
  uniforms.uScared.value = THREE.MathUtils.clamp(params.scaredLevel, 0, 1);
  uniforms.uLightMode.value = params.lightMode ? 1.0 : 0.0;

  if (params.causticsIntensity !== undefined) {
    const mult = options?.causticsMultiplier ?? 1.0;
    uniforms.uCausticsIntensity.value = Math.max(0, params.causticsIntensity * mult);
  }
}

/**
 * Creates a crystal-clear wet specular corneal glass material for 3D anatomical eyes.
 */
export function createGlassCorneaMaterial(): THREE.MeshPhysicalMaterial {
  const useClearcoat = getRenderTierBudget(getActiveRenderTier()).useClearcoat;
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#eef9ff'),
    roughness: 0.02,
    metalness: 0.0,
    clearcoat: useClearcoat ? 1.0 : 0.0,
    clearcoatRoughness: 0.02,
    reflectivity: 1.0,
    ior: 1.42,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
}

/**
 * Creates a luminous bioluminescent material for anglerfish esca lures, glowing photophores,
 * jellyfish gonads, and abyssal accents.
 */
export function createBioluminescentGlowMaterial(
  color: THREE.ColorRepresentation,
  intensity = 1.8,
): THREE.MeshStandardMaterial {
  const glowColor = new THREE.Color(color);
  return new THREE.MeshStandardMaterial({
    color: glowColor.clone().lerp(new THREE.Color('#ffffff'), 0.45),
    emissive: glowColor,
    emissiveIntensity: intensity,
    roughness: 0.15,
    metalness: 0.0,
    transparent: true,
    opacity: 0.94,
  });
}
