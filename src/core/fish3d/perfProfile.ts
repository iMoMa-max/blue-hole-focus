/**
 * Adaptive 3D / Baked-3D / 2D Performance Profile, Hardware GPU Probe & Geometry LOD Budgeting
 * for Blue Hole Focus.
 *
 * Rendering tiers:
 * - `'baked-3d'`    : Default across all devices — 0 persistent WebGL contexts, pre-baked full-quality PBR 3D flipbooks on a single 2D Canvas, lazy 360° Bio turntable
 * - `'realtime-3d'` : Live Three.js WebGL 3D tank (lazy-loaded on demand for users with strong GPUs)
 * - `'lite-2d'`     : Classic ultra-minimal vector 2D Canvas — zero WebGL contexts everywhere
 */

export type GraphicsQualitySetting = 'auto' | 'baked-3d' | 'realtime-3d' | 'lite-2d';
export type ResolvedRenderTier = 'baked-3d' | 'realtime-3d' | 'lite-2d';

export interface RenderTierBudget {
  tier: ResolvedRenderTier;
  use3D: boolean;
  useBaked3D: boolean;
  useBio3DTurntable: boolean;
  webglMaxDpr: number;
  canvas2DMaxDpr: number;
  antialias: boolean;
  lodScale: number;
  useClearcoat: boolean;
  useBumpMap: boolean;
  useCaustics: boolean;
  maxAnisotropy: number;
  lightCount: 2 | 4;
  portraitWidth: number;
  portraitHeight: number;
  useBackdropBlur: boolean;
}

export interface DeviceGpuProbe {
  recommendedTier: ResolvedRenderTier;
  isSoftwareWebGL: boolean;
  rendererName: string;
  reason: string;
}

const SOFTWARE_WEBGL_RE =
  /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen|vmware|virtualbox/i;

const TIER_BUDGETS: Readonly<Record<ResolvedRenderTier, RenderTierBudget>> = {
  'baked-3d': {
    tier: 'baked-3d',
    use3D: false,
    useBaked3D: true,
    useBio3DTurntable: true,
    webglMaxDpr: 1.5,
    canvas2DMaxDpr: 1.25,
    antialias: true,
    lodScale: 1.0,
    useClearcoat: true,
    useBumpMap: true,
    useCaustics: true,
    maxAnisotropy: 4,
    lightCount: 4,
    portraitWidth: 420,
    portraitHeight: 196,
    useBackdropBlur: false,
  },
  'realtime-3d': {
    tier: 'realtime-3d',
    use3D: true,
    useBaked3D: false,
    useBio3DTurntable: true,
    webglMaxDpr: 1.5,
    canvas2DMaxDpr: 1.25,
    antialias: true,
    lodScale: 0.72,
    useClearcoat: true,
    useBumpMap: false,
    useCaustics: true,
    maxAnisotropy: 2,
    lightCount: 4,
    portraitWidth: 320,
    portraitHeight: 150,
    useBackdropBlur: true,
  },
  'lite-2d': {
    tier: 'lite-2d',
    use3D: false,
    useBaked3D: false,
    useBio3DTurntable: false,
    webglMaxDpr: 1.0,
    canvas2DMaxDpr: 1.0,
    antialias: false,
    lodScale: 0.56,
    useClearcoat: false,
    useBumpMap: false,
    useCaustics: false,
    maxAnisotropy: 1,
    lightCount: 2,
    portraitWidth: 240,
    portraitHeight: 112,
    useBackdropBlur: false,
  },
};

let cachedProbe: DeviceGpuProbe | null = null;
let activeRenderTier: ResolvedRenderTier = 'baked-3d';
let geometryLodScaleOverride: number | null = null;

function isResolvedRenderTier(value: unknown): value is ResolvedRenderTier {
  return value === 'baked-3d' || value === 'realtime-3d' || value === 'lite-2d';
}

/**
 * Probes the current device's WebGL hardware capabilities once (cached singleton).
 * Called lazily (e.g. when opening the interactive 360° FishBioModal turntable),
 * NEVER during `'auto'` main-tank tier resolution so startup creates zero WebGL contexts.
 */
export function detectDeviceRenderTier(): DeviceGpuProbe {
  if (cachedProbe) {
    return cachedProbe;
  }

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    cachedProbe = {
      recommendedTier: 'baked-3d',
      isSoftwareWebGL: false,
      rendererName: 'headless-node',
      reason: 'Non-browser environment',
    };
    return cachedProbe;
  }

  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  let rendererName = 'unknown';

  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const attrs: WebGLContextAttributes = {
      failIfMajorPerformanceCaveat: true,
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    };

    gl =
      (probeCanvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null) ||
      (probeCanvas.getContext('webgl', attrs) as WebGLRenderingContext | null);

    if (!gl) {
      cachedProbe = {
        recommendedTier: 'baked-3d',
        isSoftwareWebGL: true,
        rendererName: 'unavailable-or-software',
        reason: 'WebGL unavailable or major performance caveat (software rendering)',
      };
      return cachedProbe;
    }

    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      const unmasked = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.trim().length > 0) {
        rendererName = unmasked.trim();
      }
    }
    if (rendererName === 'unknown') {
      const fallbackRenderer = gl.getParameter(gl.RENDERER);
      if (typeof fallbackRenderer === 'string' && fallbackRenderer.trim().length > 0) {
        rendererName = fallbackRenderer.trim();
      }
    }
  } catch {
    cachedProbe = {
      recommendedTier: 'baked-3d',
      isSoftwareWebGL: true,
      rendererName: 'webgl-probe-error',
      reason: 'WebGL context probe failed',
    };
    return cachedProbe;
  } finally {
    if (gl) {
      try {
        const loseCtx = gl.getExtension('WEBGL_lose_context');
        loseCtx?.loseContext();
      } catch {
        // Ignore cleanup errors on already-lost contexts
      }
    }
  }

  if (SOFTWARE_WEBGL_RE.test(rendererName)) {
    cachedProbe = {
      recommendedTier: 'baked-3d',
      isSoftwareWebGL: true,
      rendererName,
      reason: 'Software WebGL rasterizer detected',
    };
    return cachedProbe;
  }

  cachedProbe = {
    recommendedTier: 'baked-3d',
    isSoftwareWebGL: false,
    rendererName,
    reason: 'Zero-WebGL baked-3d recommended across all devices for locked 60fps',
  };
  return cachedProbe;
}

/**
 * Resolves the active render tier from the user's graphics quality setting and any
 * live FPS watchdog downgrade override (applicable only in `'auto'` mode).
 *
 * Notice: `'auto'` resolves immediately to `'baked-3d'` without spawning any
 * WebGL context probe so cold startup guarantees 0 WebGL contexts.
 */
export function resolveRenderTier(
  setting: GraphicsQualitySetting,
  autoOverride?: ResolvedRenderTier | null,
): ResolvedRenderTier {
  if (isResolvedRenderTier(setting)) {
    return setting;
  }
  if (isResolvedRenderTier(autoOverride)) {
    return autoOverride;
  }
  return 'baked-3d';
}

/**
 * Returns the immutable rendering & geometry budget for a resolved render tier.
 */
export function getRenderTierBudget(tier: ResolvedRenderTier): RenderTierBudget {
  return TIER_BUDGETS[tier];
}

/**
 * Updates the module-level active render tier consulted by geometry and shader builders.
 */
export function setActiveRenderTier(tier: ResolvedRenderTier): void {
  if (isResolvedRenderTier(tier)) {
    activeRenderTier = tier;
  }
}

/**
 * Returns the currently active render tier.
 */
export function getActiveRenderTier(): ResolvedRenderTier {
  return activeRenderTier;
}

/**
 * Temporarily overrides geometry LOD scale (e.g. `1.0` inside FishBioModal hero viewer,
 * or `budget.lodScale` inside Aquarium3DStage). Pass `null` to restore tier default.
 */
export function setGeometryLodScaleOverride(scale: number | null): void {
  if (scale === null || !Number.isFinite(scale)) {
    geometryLodScaleOverride = null;
    return;
  }
  geometryLodScaleOverride = Math.max(0.25, Math.min(1.5, scale));
}

/**
 * Returns the effective geometry segment-count multiplier used by `geometryUtils.ts`.
 */
export function getEffectiveGeometryLodScale(): number {
  if (geometryLodScaleOverride !== null) {
    return geometryLodScaleOverride;
  }
  return getRenderTierBudget(activeRenderTier).lodScale;
}
