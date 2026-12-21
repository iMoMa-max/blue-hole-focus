import * as THREE from 'three';
import type { FishEntity } from '../../components/themes/aquariumPrimitives';
import { createFish3DInstance, hasFish3DModel } from './fish3DFactory';
import {
  getActiveRenderTier,
  getRenderTierBudget,
  type RenderTierBudget,
  type ResolvedRenderTier,
  setActiveRenderTier,
  setGeometryLodScaleOverride,
} from './perfProfile';
import type { Fish3DInstance } from './types';

export interface Aquarium3DSyncState {
  fishes: FishEntity[];
  width: number;
  height: number;
  timeSec: number;
  dt: number;
  /** Unclamped wall-clock frame delta in seconds for the live FPS watchdog. */
  rawDt?: number;
  growthScale: number;
  viewScale: number;
  lightMode: boolean;
  currentLevel: number;
}

interface PoolEntry {
  instance: Fish3DInstance;
  smoothYaw: number;
  smoothRoll: number;
  smoothTurnBend: number;
  prevFacing: number;
}

interface LevelLightPalette {
  skyDark: string;
  groundDark: string;
  keyDark: string;
  bounceDark: string;
  rimDark: string;
  fogDark: string;
  skyLight: string;
  groundLight: string;
  keyLight: string;
  bounceLight: string;
  rimLight: string;
  fogLight: string;
}

const LEVEL_LIGHT_PALETTES: Record<number, LevelLightPalette> = {
  1: {
    skyDark: '#86f0ff',
    groundDark: '#09223b',
    keyDark: '#f4fcff',
    bounceDark: '#38bdf8',
    rimDark: '#67e8f9',
    fogDark: '#062842',
    skyLight: '#e0faff',
    groundLight: '#155e80',
    keyLight: '#ffffff',
    bounceLight: '#67e8f9',
    rimLight: '#bae6fd',
    fogLight: '#1c96cf',
  },
  2: {
    skyDark: '#6ee8f8',
    groundDark: '#071d36',
    keyDark: '#effbff',
    bounceDark: '#22d3ee',
    rimDark: '#5eead4',
    fogDark: '#05223b',
    skyLight: '#d8f8fe',
    groundLight: '#0f4f73',
    keyLight: '#ffffff',
    bounceLight: '#38bdf8',
    rimLight: '#a5f3fc',
    fogLight: '#1484bd',
  },
  3: {
    skyDark: '#7bc8ff',
    groundDark: '#071834',
    keyDark: '#edf7ff',
    bounceDark: '#38bdf8',
    rimDark: '#7dd3fc',
    fogDark: '#051b38',
    skyLight: '#cdeeff',
    groundLight: '#0e476e',
    keyLight: '#f8fcff',
    bounceLight: '#38bdf8',
    rimLight: '#bae6fd',
    fogLight: '#0e74ad',
  },
  4: {
    skyDark: '#9cb6ff',
    groundDark: '#09102c',
    keyDark: '#eef2ff',
    bounceDark: '#60a5fa',
    rimDark: '#a78bfa',
    fogDark: '#061433',
    skyLight: '#cfe2ff',
    groundLight: '#1e3a6e',
    keyLight: '#f8faff',
    bounceLight: '#60a5fa',
    rimLight: '#c4b5fd',
    fogLight: '#195a9e',
  },
  5: {
    skyDark: '#7ceeff',
    groundDark: '#061a32',
    keyDark: '#ecfeff',
    bounceDark: '#2dd4bf',
    rimDark: '#67e8f9',
    fogDark: '#041d34',
    skyLight: '#d2fbff',
    groundLight: '#114d66',
    keyLight: '#f8feff',
    bounceLight: '#2dd4bf',
    rimLight: '#a5f3fc',
    fogLight: '#0f7894',
  },
  6: {
    skyDark: '#ffe9a8',
    groundDark: '#0a1430',
    keyDark: '#fff8e1',
    bounceDark: '#38bdf8',
    rimDark: '#fde68a',
    fogDark: '#071636',
    skyLight: '#e0f2fe',
    groundLight: '#1b3564',
    keyLight: '#fffdf2',
    bounceLight: '#7dd3fc',
    rimLight: '#fef08a',
    fogLight: '#16528f',
  },
};

const CAMERA_FOV_DEG = 28;
const CAMERA_FOV_RAD = THREE.MathUtils.degToRad(CAMERA_FOV_DEG);
const TAN_HALF_FOV = Math.tan(CAMERA_FOV_RAD * 0.5);

/** Slight natural cruising yaw bias so 3D fish flanks & eyes subtly catch studio highlights. */
const CRUISE_YAW_RIGHT = -0.08;
const CRUISE_YAW_LEFT = -(Math.PI - 0.08);

/** Stagger limit: create at most 1 new 3D mesh per frame to eliminate bulk-spawn stutter. */
const MAX_NEW_FISH_PER_FRAME = 1;

/** Live FPS watchdog thresholds: downgrade tier if EMA frame time stays > 52ms (< ~19 FPS) for 3.5s. */
const WATCHDOG_SLOW_MS = 52;
const WATCHDOG_RECOVER_MS = 45;
const WATCHDOG_TRIGGER_SEC = 3.5;
const WATCHDOG_WARMUP_FRAMES = 24;

/**
 * Hardware-accelerated transparent Three.js WebGL stage synchronized frame-for-frame
 * with ZenAquariumTheme's Boids physics loop. Supports adaptive 3-tier rendering
 * (`high-3d` / `balanced-3d` / `lite-2d`), staggered 3D fish instantiation, and a live
 * FPS watchdog for automatic graceful downgrade on constrained GPUs.
 */
export class Aquarium3DStage {
  private readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly fog: THREE.FogExp2;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly bounceLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;

  private readonly pool = new Map<string, PoolEntry>();
  private readonly seenUids = new Set<string>();

  private tier: ResolvedRenderTier;
  private budget: RenderTierBudget;
  private onAutoDowngrade?: (nextTier: ResolvedRenderTier) => void;

  private width = 1;
  private height = 1;
  private cameraZ = 1400;
  private lastLightMode: boolean | null = null;
  private lastLevel = -1;
  private contextLost = false;
  private disposed = false;

  // Live FPS watchdog state
  private frameCounter = 0;
  private emaFrameMs = 16.7;
  private slowAccumSec = 0;
  private downgradeFiredForTier = false;

  private readonly handleContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
  };

  private readonly handleContextRestored = () => {
    this.contextLost = false;
    this.clearPool();
    this.lastLightMode = null;
    this.lastLevel = -1;
  };

  constructor(
    canvas: HTMLCanvasElement,
    initialTier: ResolvedRenderTier = getActiveRenderTier(),
    onAutoDowngrade?: (nextTier: ResolvedRenderTier) => void,
  ) {
    this.canvas = canvas;
    this.tier = initialTier;
    this.budget = getRenderTierBudget(initialTier);
    this.onAutoDowngrade = onAutoDowngrade;

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2('#062842', 0.00018);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 16 / 9, 10, 4000);
    this.camera.position.set(0, 0, this.cameraZ);
    this.camera.lookAt(0, 0, 0);

    // Dynamic underwater studio lighting rig (2-light fast path in balanced-3d, 4-light in high-3d)
    this.hemiLight = new THREE.HemisphereLight('#86f0ff', '#09223b', 1.2);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#f4fcff', 2.2);
    this.keyLight.position.set(280, 540, 460);
    this.scene.add(this.keyLight);

    this.bounceLight = new THREE.DirectionalLight('#38bdf8', 0.95);
    this.bounceLight.position.set(-320, -360, 260);
    this.scene.add(this.bounceLight);

    this.rimLight = new THREE.DirectionalLight('#67e8f9', 1.3);
    this.rimLight.position.set(-160, 280, -480);
    this.scene.add(this.rimLight);

    if (this.budget.use3D) {
      this.initRenderer();
    }
  }

  private initRenderer(): void {
    if (this.renderer || this.disposed || !this.budget.use3D) return;
    if (typeof WebGLRenderingContext === 'undefined') return;

    try {
      const renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: this.budget.antialias,
        powerPreference: 'high-performance',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.setClearAlpha(0);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      const dpr = Math.min(
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        this.budget.webglMaxDpr,
      );
      renderer.setPixelRatio(dpr);
      if (this.width > 1 && this.height > 1) {
        renderer.setSize(this.width, this.height, false);
      }
      this.renderer = renderer;

      this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
      this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    } catch {
      this.renderer = null;
    }
  }

  private disposeRenderer(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }

  public setAutoDowngradeCallback(cb?: (nextTier: ResolvedRenderTier) => void): void {
    this.onAutoDowngrade = cb;
  }

  public getRenderTier(): ResolvedRenderTier {
    return this.tier;
  }

  /**
   * Switches rendering tier cleanly at runtime:
   * - Entering `lite-2d` disposes the WebGLRenderer & pool completely (0 GPU memory).
   * - Switching between `high-3d` and `balanced-3d` clears & rebuilds fish meshes at the
   *   new LOD/shader budget and updates DPR + light count immediately.
   */
  public setRenderTier(nextTier: ResolvedRenderTier): void {
    if (this.disposed || nextTier === this.tier) return;

    this.tier = nextTier;
    this.budget = getRenderTierBudget(nextTier);
    setActiveRenderTier(nextTier);

    // Reset FPS watchdog for the new tier
    this.frameCounter = 0;
    this.emaFrameMs = 16.7;
    this.slowAccumSec = 0;
    this.downgradeFiredForTier = false;

    this.clearPool();
    this.lastLightMode = null;
    this.lastLevel = -1;

    if (!this.budget.use3D) {
      this.disposeRenderer();
      return;
    }

    if (!this.renderer) {
      this.initRenderer();
    }

    if (this.renderer && this.width > 0 && this.height > 0) {
      this.resize(this.width, this.height);
    }
  }

  /**
   * Returns true when WebGL is enabled for the active tier, initialized cleanly,
   * and not lost/disposed. In `'lite-2d'`, always returns `false`.
   */
  public isSupported(): boolean {
    return Boolean(this.budget.use3D && this.renderer && !this.disposed && !this.contextLost);
  }

  /**
   * Returns true if the given fish uid currently has an instantiated 3D mesh in the active pool.
   * Newly spawned fish waiting 1–2 frames for staggered instantiation return `false` so
   * ZenAquariumTheme can seamlessly draw their 2D silhouette until the 3D mesh lands.
   */
  public hasActiveMesh(uid: string): boolean {
    return this.pool.has(uid);
  }

  /**
   * Returns the species-tuned hit-testing radius scale for an active 3D fish.
   */
  public getHitRadiusScale(uid: string): number {
    return this.pool.get(uid)?.instance.hitRadiusScale ?? 1.0;
  }

  /**
   * Resizes renderer backing store (clamped to `budget.webglMaxDpr`) and calibrates
   * PerspectiveCamera so at `z = 0`, 1 Three.js world unit equals 1 CSS pixel.
   */
  public resize(width: number, height: number): void {
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      this.budget.webglMaxDpr,
    );

    this.width = safeW;
    this.height = safeH;
    this.cameraZ = (safeH * 0.5) / TAN_HALF_FOV;

    this.camera.aspect = safeW / safeH;
    this.camera.near = 10;
    this.camera.far = Math.max(4000, this.cameraZ * 3);
    this.camera.position.set(0, 0, this.cameraZ);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();

    // Keep subtle underwater depth fog resolution-independent across laptop / 4K / projector displays
    this.fog.density = (this.lastLightMode ? 0.18 : 0.24) / Math.max(800, this.cameraZ);

    if (this.renderer) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(safeW, safeH, false);
    }
  }

  private updateLighting(lightMode: boolean, currentLevel: number): void {
    const clampedLevel = Math.max(1, Math.min(6, Math.round(currentLevel)));
    if (this.lastLightMode === lightMode && this.lastLevel === clampedLevel) {
      return;
    }
    this.lastLightMode = lightMode;
    this.lastLevel = clampedLevel;

    const palette = LEVEL_LIGHT_PALETTES[clampedLevel] ?? LEVEL_LIGHT_PALETTES[1];
    const useFourLights = this.budget.lightCount >= 4;

    this.bounceLight.visible = useFourLights;
    this.rimLight.visible = useFourLights;

    if (lightMode) {
      this.hemiLight.color.set(palette.skyLight);
      this.hemiLight.groundColor.set(palette.groundLight);
      this.hemiLight.intensity = useFourLights ? 1.42 : 1.78;

      this.keyLight.color.set(palette.keyLight);
      this.keyLight.intensity = useFourLights ? 2.45 : 2.68;

      this.bounceLight.color.set(palette.bounceLight);
      this.bounceLight.intensity = 1.1;

      this.rimLight.color.set(palette.rimLight);
      this.rimLight.intensity = 1.05;

      this.fog.color.set(palette.fogLight);
      this.fog.density = 0.18 / Math.max(800, this.cameraZ);
    } else {
      this.hemiLight.color.set(palette.skyDark);
      this.hemiLight.groundColor.set(palette.groundDark);
      this.hemiLight.intensity = useFourLights ? 1.18 : 1.54;

      this.keyLight.color.set(palette.keyDark);
      this.keyLight.intensity = useFourLights ? 2.2 : 2.52;

      this.bounceLight.color.set(palette.bounceDark);
      this.bounceLight.intensity = 0.96;

      this.rimLight.color.set(palette.rimDark);
      this.rimLight.intensity = 1.32;

      this.fog.color.set(palette.fogDark);
      this.fog.density = 0.24 / Math.max(800, this.cameraZ);
    }
  }

  private getDorsalTiltMagnitude(species: FishEntity['species']): number {
    switch (species.kind) {
      case 'manta':
        return 0.2;
      case 'turtle':
        return 0.16;
      case 'crustacean':
        return species.traits?.headStyle === 'crab' ? 0.34 : 0.18;
      case 'prehistoric':
        return species.traits?.headStyle === 'anomalocaris' ? 0.28 : 0.06;
      case 'squid':
        return species.traits?.headStyle === 'cuttlefish' ? 0.16 : 0.05;
      case 'blobfish':
        if (species.traits?.headStyle === 'stargazer') return 0.28;
        if (species.traits?.headStyle === 'batfish-lips') return 0.26;
        return 0.05;
      case 'whale':
      case 'shark':
        return 0.06;
      case 'octopus':
        return 0.08;
      default:
        return 0.03;
    }
  }

  private getTankScaleMultiplier(species: FishEntity['species']): number {
    if (species.kind === 'oarfish') return 1.32;
    if (species.kind === 'ribbon-eel') return 1.16;
    if (species.kind === 'sunfish') return 0.92;
    if (species.kind === 'crustacean' && species.traits?.headStyle === 'crab') return 0.86;
    return 1.0;
  }

  private createPoolEntry(fish: FishEntity): PoolEntry | null {
    setActiveRenderTier(this.tier);
    setGeometryLodScaleOverride(this.budget.lodScale);
    let instance: Fish3DInstance | null = null;
    try {
      instance = createFish3DInstance(fish.species);
    } finally {
      setGeometryLodScaleOverride(null);
    }
    if (!instance) return null;

    const isJelly = fish.species.kind === 'jellyfish';
    const isSeaAngel = fish.species.kind === 'sea-angel';
    const initialYaw = isJelly
      ? (fish.driftSeed ?? 0) * 0.6
      : isSeaAngel
        ? Math.sin(fish.driftSeed ?? 0) * 0.25
        : fish.facing >= 0
          ? CRUISE_YAW_RIGHT
          : CRUISE_YAW_LEFT;

    instance.group.rotation.order = 'YXZ';
    this.scene.add(instance.group);
    const entry: PoolEntry = {
      instance,
      smoothYaw: initialYaw,
      smoothRoll: 0,
      smoothTurnBend: 0,
      prevFacing: fish.facing >= 0 ? 1 : -1,
    };
    this.pool.set(fish.uid, entry);
    return entry;
  }

  /**
   * Staggered pool pre-pass (call right before Layer 1 2D fallback rendering):
   * instantiates at most `MAX_NEW_FISH_PER_FRAME` (1) newly spawned 3D fish per frame
   * and sweeps departed/fled fish so 2D fallback & 3D stage never double-draw or stutter.
   */
  public preparePool(fishes: FishEntity[]): void {
    if (!this.isSupported()) return;

    this.seenUids.clear();
    let createdThisFrame = 0;

    for (let i = 0; i < fishes.length; i += 1) {
      const fish = fishes[i];
      if (!hasFish3DModel(fish.species)) continue;
      this.seenUids.add(fish.uid);

      if (!this.pool.has(fish.uid) && createdThisFrame < MAX_NEW_FISH_PER_FRAME) {
        if (this.createPoolEntry(fish)) {
          createdThisFrame += 1;
        }
      }
    }

    for (const [uid, entry] of this.pool.entries()) {
      if (!this.seenUids.has(uid)) {
        this.scene.remove(entry.instance.group);
        entry.instance.dispose();
        this.pool.delete(uid);
      }
    }
  }

  private tickFpsWatchdog(rawDtSec: number): void {
    if (this.downgradeFiredForTier || !this.onAutoDowngrade) return;
    if (!this.budget.use3D) return;
    // Ignore tab-switch / modal-pause spikes (> 250ms) and invalid deltas
    if (!Number.isFinite(rawDtSec) || rawDtSec <= 0 || rawDtSec > 0.25) return;

    this.frameCounter += 1;
    if (this.frameCounter <= WATCHDOG_WARMUP_FRAMES) return;

    const frameMs = rawDtSec * 1000;
    this.emaFrameMs = this.emaFrameMs * 0.9 + frameMs * 0.1;

    if (this.emaFrameMs > WATCHDOG_SLOW_MS) {
      this.slowAccumSec += rawDtSec;
      if (this.slowAccumSec >= WATCHDOG_TRIGGER_SEC) {
        const nextTier: ResolvedRenderTier | null =
          this.tier === 'realtime-3d' ? 'baked-3d' : null;
        if (nextTier) {
          this.downgradeFiredForTier = true;
          this.onAutoDowngrade(nextTier);
        }
      }
    } else if (this.emaFrameMs < WATCHDOG_RECOVER_MS) {
      this.slowAccumSec = Math.max(0, this.slowAccumSec - rawDtSec * 1.5);
    }
  }

  /**
   * Synchronizes all pooled 3D fish instances with the current Boids simulation state,
   * ticks the live FPS watchdog, and renders the transparent WebGL layer.
   */
  public syncAndRender(state: Aquarium3DSyncState): void {
    if (!this.isSupported() || !this.renderer) {
      return;
    }

    const {
      fishes,
      width,
      height,
      timeSec,
      dt,
      rawDt,
      growthScale,
      viewScale,
      lightMode,
      currentLevel,
    } = state;

    if (Math.round(width) !== this.width || Math.round(height) !== this.height) {
      this.resize(width, height);
    }

    this.updateLighting(lightMode, currentLevel);

    this.seenUids.clear();
    let createdThisFrame = 0;
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const halfW = this.width * 0.5;
    const halfH = this.height * 0.5;

    for (let i = 0; i < fishes.length; i += 1) {
      const fish = fishes[i];
      if (!hasFish3DModel(fish.species)) {
        continue;
      }

      this.seenUids.add(fish.uid);
      let entry = this.pool.get(fish.uid);

      if (!entry) {
        if (createdThisFrame >= MAX_NEW_FISH_PER_FRAME) {
          continue;
        }
        entry = this.createPoolEntry(fish) ?? undefined;
        if (!entry) continue;
        createdThisFrame += 1;
      }

      const kind = fish.species.kind;
      const isJelly = kind === 'jellyfish';
      const isSeaAngel = kind === 'sea-angel';
      const isSeahorse = kind === 'seahorse';
      const isSunfish = kind === 'sunfish';
      const isNautilus = kind === 'nautilus';
      const isSerpent = kind === 'ribbon-eel' || kind === 'oarfish';
      const facingSign = fish.facing >= 0 ? 1 : -1;

      // Map depth ∈ [0, 1] -> worldZ ∈ [-180, +110] with exact perspective compensation
      // on (worldX, worldY) so click hit-testing stays pixel-accurate across the full tank!
      const clampedDepth = THREE.MathUtils.clamp(fish.depth, 0, 1);
      const worldZ = -180 + clampedDepth * 290;
      const dist = Math.max(120, this.cameraZ - worldZ);
      const perspRatio = dist / this.cameraZ;

      const worldX = (fish.x - halfW) * perspRatio;
      const worldY = -(fish.y - halfH) * perspRatio;

      // Showcase-tuned 3D visual scale (~1.18x crisp readability over old 2D fish)
      const depthScale = 0.72 + clampedDepth * 0.38;
      const size = fish.species.baseSize * growthScale * viewScale * fish.sizeJitter * depthScale;
      const entryEase = fish.entryGlow ? 1 - fish.entryGlow * 0.05 : 1;
      const visualScale = Math.max(
        4,
        size * 0.96 * this.getTankScaleMultiplier(fish.species) * entryEase,
      );

      const group = entry.instance.group;
      group.position.set(worldX, worldY, worldZ);
      group.scale.setScalar(visualScale);

      if (isJelly) {
        // Upright buoyant medusa: slow hypnotic spin + gentle current drift tilt
        const seed = fish.driftSeed ?? 0;
        entry.smoothYaw += safeDt * 0.22;
        const driftTiltZ = THREE.MathUtils.clamp(-fish.vx * 0.0085, -0.24, 0.24);
        const gentleTiltX = 0.14 + Math.sin(timeSec * 0.72 + seed) * 0.07;
        entry.smoothRoll += (gentleTiltX - entry.smoothRoll) * (1 - Math.exp(-4.5 * safeDt));
        entry.smoothTurnBend += (0 - entry.smoothTurnBend) * (1 - Math.exp(-5.0 * safeDt));
        group.rotation.set(entry.smoothRoll, entry.smoothYaw, driftTiltZ, 'YXZ');
      } else if (isSeaAngel) {
        // Upright hovering sea angel: gentle sway facing viewer so translucent parapodia wings shine
        const seed = fish.driftSeed ?? 0;
        const targetYaw = Math.sin(timeSec * 0.42 + seed) * 0.32;
        entry.smoothYaw += (targetYaw - entry.smoothYaw) * (1 - Math.exp(-3.2 * safeDt));
        const driftTiltZ = THREE.MathUtils.clamp(-fish.vx * 0.009, -0.22, 0.22);
        const gentleTiltX = 0.08 + Math.sin(timeSec * 0.85 + seed) * 0.05;
        entry.smoothRoll += (gentleTiltX - entry.smoothRoll) * (1 - Math.exp(-4.0 * safeDt));
        entry.smoothTurnBend += (0 - entry.smoothTurnBend) * (1 - Math.exp(-5.0 * safeDt));
        group.rotation.set(entry.smoothRoll, entry.smoothYaw, driftTiltZ, 'YXZ');
      } else {
        // True 3D Yaw Turning along natural front-facing arc (CRUISE_YAW_RIGHT <-> CRUISE_YAW_LEFT)
        const targetYaw = facingSign >= 0 ? CRUISE_YAW_RIGHT : CRUISE_YAW_LEFT;
        const yawSpeed = fish.fleeing
          ? 11.5
          : isSunfish
            ? 2.8
            : fish.species.layer === 'bg'
              ? 3.1
              : isSerpent
                ? 3.8
                : isSeahorse || isNautilus
                  ? 4.2
                  : 5.4;
        const yawAlpha = 1 - Math.exp(-yawSpeed * safeDt);
        const prevYaw = entry.smoothYaw;
        entry.smoothYaw += (targetYaw - entry.smoothYaw) * yawAlpha;

        const yawVelocity = (entry.smoothYaw - prevYaw) / safeDt;
        const targetTurnBend = THREE.MathUtils.clamp(-yawVelocity * 0.3, -1.0, 1.0);
        entry.smoothTurnBend +=
          (targetTurnBend - entry.smoothTurnBend) * (1 - Math.exp(-8.5 * safeDt));

        // Bank naturally into turns (roll around fish's local +X forward axis)
        const bankMultiplier = isSeahorse || isNautilus ? 0.05 : kind === 'manta' ? 0.18 : 0.14;
        const targetBank = THREE.MathUtils.clamp(-yawVelocity * bankMultiplier, -0.34, 0.34);
        entry.smoothRoll += (targetBank - entry.smoothRoll) * (1 - Math.exp(-7.0 * safeDt));

        // Keep horizontal gliders / crustaceans / anomalocaris subtly tilted toward viewer regardless of facing!
        const dorsalTiltX = Math.cos(entry.smoothYaw) * this.getDorsalTiltMagnitude(fish.species);

        // Screen Y is downward (+vy => positive fish.pitch), Three.js Y is upward => negate for localPitch
        const rawPitch = -(fish.pitch ?? 0);
        const localPitch = isSeahorse
          ? rawPitch * 0.32 + Math.sin(timeSec * 1.45 + (fish.driftSeed ?? 0)) * 0.045
          : isSunfish || isNautilus
            ? rawPitch * 0.52
            : rawPitch * 0.92;

        group.rotation.set(entry.smoothRoll + dorsalTiltX, entry.smoothYaw, localPitch, 'YXZ');
      }

      entry.prevFacing = facingSign;

      // Drive GPU swim shader & articulated sub-rigs (pectorals, flippers, spines, lure)
      const baseCruise = Math.max(10, fish.species.speed * 34);
      const speedNorm = THREE.MathUtils.clamp(
        Math.hypot(fish.vx, fish.vy) / baseCruise,
        0.35,
        3.2,
      );
      const surfaceFactor = 1 - THREE.MathUtils.clamp(fish.y / Math.max(1, this.height), 0, 1);
      const causticsIntensity = this.budget.useCaustics
        ? (lightMode ? 0.56 : 0.4) * (0.42 + 0.58 * surfaceFactor)
        : 0;

      entry.instance.update({
        timeSec,
        dt: safeDt,
        phase: fish.phase,
        speed: speedNorm,
        turnBend: entry.smoothTurnBend,
        scaredLevel: fish.scaredLevel,
        lightMode,
        causticsIntensity,
      });
    }

    // Cleanly dispose removed / fled fish instances
    for (const [uid, entry] of this.pool.entries()) {
      if (!this.seenUids.has(uid)) {
        this.scene.remove(entry.instance.group);
        entry.instance.dispose();
        this.pool.delete(uid);
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.tickFpsWatchdog(rawDt ?? dt);
  }

  private clearPool(): void {
    for (const entry of this.pool.values()) {
      this.scene.remove(entry.instance.group);
      entry.instance.dispose();
    }
    this.pool.clear();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearPool();
    this.disposeRenderer();
  }
}
