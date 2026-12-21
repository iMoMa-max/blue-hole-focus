import * as THREE from 'three';
import type { FishSpecies } from '../fishCatalog';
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

const STUDIO_FOV_DEG = 30;
const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(STUDIO_FOV_DEG) * 0.5);
const MAX_CACHED_SPECIES = 24;
const MAX_SNAPSHOT_CACHE = 120;
const MAX_SNAPSHOTS_PER_FRAME = 2;

interface PortraitCacheEntry {
  instance: Fish3DInstance;
  wrapper: THREE.Group;
  fitDistance: number;
  azimuth: number;
  elevation: number;
  lastTimeSec: number;
}

export type Fish3DSnapshotResult =
  | { status: 'ready'; canvas: HTMLCanvasElement }
  | { status: 'pending' }
  | { status: 'unsupported' };

/**
 * Computes hero 3/4 framing (centering offset + camera distance + viewing angles)
 * from a freshly built 3D fish instance's bounding box so every Marinca card fills
 * its showcase frame cleanly with dramatic 3D depth.
 */
function computePortraitFraming(
  species: FishSpecies,
  instance: Fish3DInstance,
  aspect: number,
): {
  center: THREE.Vector3;
  fitDistance: number;
  azimuth: number;
  elevation: number;
} {
  instance.group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(instance.group);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();

  if (box.isEmpty()) {
    center.set(0, 0, 0);
    size.set(2.0, 1.0, 0.6);
  } else {
    box.getCenter(center);
    box.getSize(size);
  }

  let azimuth = 0.34; // Heroic 3/4 front-right view showing head + patterned flank
  let elevation = 0.13;
  let fillRatio = 0.77;
  const headStyle = species.traits?.headStyle;

  if (species.kind === 'manta') {
    azimuth = 0.42;
    elevation = 0.36;
    fillRatio = 0.8;
  } else if (species.kind === 'turtle') {
    azimuth = 0.4;
    elevation = 0.3;
    fillRatio = 0.78;
  } else if (species.kind === 'jellyfish') {
    azimuth = 0.24;
    elevation = 0.18;
    fillRatio = 0.76;
  } else if (species.kind === 'sea-angel') {
    azimuth = 0.18;
    elevation = 0.1;
    fillRatio = 0.78;
  } else if (species.kind === 'seahorse') {
    azimuth = 0.3;
    elevation = 0.08;
    fillRatio = 0.78;
  } else if (species.kind === 'octopus') {
    azimuth = 0.38;
    elevation = 0.2;
    fillRatio = 0.76;
  } else if (species.kind === 'crustacean') {
    azimuth = headStyle === 'crab' ? 0.42 : 0.38;
    elevation = headStyle === 'crab' ? 0.38 : 0.24;
    fillRatio = 0.78;
  } else if (species.kind === 'squid') {
    azimuth = headStyle === 'cuttlefish' ? 0.4 : 0.34;
    elevation = headStyle === 'cuttlefish' ? 0.28 : 0.16;
    fillRatio = 0.78;
  } else if (species.kind === 'nautilus') {
    azimuth = 0.34;
    elevation = 0.14;
    fillRatio = 0.78;
  } else if (species.kind === 'prehistoric') {
    azimuth = headStyle === 'anomalocaris' ? 0.42 : headStyle === 'dunkleosteus' ? 0.38 : 0.34;
    elevation = headStyle === 'anomalocaris' ? 0.34 : 0.14;
    fillRatio = 0.78;
  } else if (species.kind === 'blobfish') {
    azimuth = headStyle === 'batfish-lips' ? 0.46 : headStyle === 'stargazer' ? 0.4 : 0.44;
    elevation = headStyle === 'stargazer' ? 0.34 : headStyle === 'batfish-lips' ? 0.27 : 0.08;
    fillRatio = 0.76;
  } else if (species.kind === 'barreleye') {
    azimuth = 0.34;
    elevation = 0.16;
    fillRatio = 0.77;
  } else if (species.kind === 'boxfish') {
    azimuth = 0.4;
    elevation = 0.2;
    fillRatio = 0.76;
  } else if (species.kind === 'sunfish' || species.kind === 'moorish-idol' || species.kind === 'betta') {
    azimuth = 0.3;
    elevation = 0.1;
    fillRatio = 0.73;
  } else if (species.kind === 'ribbon-eel' || species.kind === 'oarfish' || species.kind === 'billfish') {
    azimuth = 0.3;
    elevation = 0.14;
    fillRatio = 0.75;
  } else if (species.kind === 'angelfish' || species.kind === 'lionfish') {
    azimuth = 0.3;
    elevation = 0.1;
    fillRatio = 0.75;
  }

  // Account for 3/4 foreshortening along both X and Z axes
  const cosAz = Math.cos(azimuth);
  const sinAz = Math.abs(Math.sin(azimuth));
  const cosEl = Math.cos(elevation);
  const sinEl = Math.abs(Math.sin(elevation));

  const effectiveFill =
    size.y > 1.55 || size.x > 2.22 || size.z > 2.0 ? Math.min(fillRatio, 0.74) : fillRatio;
  const projectedW = Math.max(0.6, size.x * cosAz + size.z * sinAz);
  const projectedH = Math.max(0.5, size.y * cosEl + (size.x * sinAz + size.z * cosAz) * sinEl);
  const depthHalf = Math.max(size.x, size.z) * 0.42;

  const distForHeight = (projectedH * 0.5) / (TAN_HALF_FOV * effectiveFill);
  const distForWidth = (projectedW * 0.5) / (TAN_HALF_FOV * aspect * effectiveFill);
  const fitDistance = THREE.MathUtils.clamp(
    Math.max(distForHeight, distForWidth) + depthHalf * 0.48,
    2.2,
    6.8,
  );

  return { center, fitDistance, azimuth, elevation };
}

/**
 * Global singleton offscreen 3D portrait studio (strictly 1 shared WebGLRenderer across
 * the entire Marinca catalog, zero WebGL contexts in `lite-2d`).
 *
 * Uses a static 2D snapshot cache (`Map<speciesId:tier, HTMLCanvasElement>`) with a
 * strict 2-snapshots-per-frame rendering budget so opening the 100-species encyclopedia
 * stays silky smooth with 0% GPU idle load while browsing & scrolling.
 */
class Fish3DPortraitStudioSingleton {
  public readonly tier: ResolvedRenderTier;
  private readonly budget: RenderTierBudget;
  private readonly width: number;
  private readonly height: number;
  private readonly aspect: number;
  private readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cache = new Map<string, PortraitCacheEntry>();
  private contextLost = false;

  private readonly handleContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
  };

  private readonly handleContextRestored = () => {
    this.contextLost = false;
    this.clearCache();
  };

  constructor(tier: ResolvedRenderTier) {
    this.tier = tier;
    this.budget = getRenderTierBudget(tier);
    this.width = this.budget.portraitWidth;
    this.height = this.budget.portraitHeight;
    this.aspect = this.width / Math.max(1, this.height);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(STUDIO_FOV_DEG, this.aspect, 0.1, 40);

    const useFourLights = this.budget.lightCount >= 4;
    const hemi = new THREE.HemisphereLight('#8ceeff', '#0b223d', useFourLights ? 1.25 : 1.58);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#f8fdff', useFourLights ? 2.25 : 2.58);
    key.position.set(3.4, 4.6, 4.4);
    this.scene.add(key);

    if (useFourLights) {
      const rim = new THREE.DirectionalLight('#67e8f9', 1.55);
      rim.position.set(-3.2, 2.4, -4.0);
      this.scene.add(rim);

      const bounce = new THREE.DirectionalLight('#38bdf8', 0.95);
      bounce.position.set(-2.4, -3.4, 2.4);
      this.scene.add(bounce);
    }

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;

    if (this.budget.use3D && typeof WebGLRenderingContext !== 'undefined') {
      try {
        const renderer = new THREE.WebGLRenderer({
          canvas: this.canvas,
          alpha: true,
          antialias: this.budget.antialias,
          powerPreference: 'high-performance',
        });
        renderer.setClearColor(0x000000, 0);
        renderer.setClearAlpha(0);
        renderer.setPixelRatio(1);
        renderer.setSize(this.width, this.height, false);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.18;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer = renderer;

        this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
        this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
      } catch {
        this.renderer = null;
      }
    }
  }

  public isAvailable(): boolean {
    return Boolean(this.budget.use3D && this.renderer && !this.contextLost);
  }

  private getOrCreateEntry(species: FishSpecies): PortraitCacheEntry | null {
    const existing = this.cache.get(species.id);
    if (existing) {
      this.cache.delete(species.id);
      this.cache.set(species.id, existing);
      return existing;
    }

    setActiveRenderTier(this.tier);
    setGeometryLodScaleOverride(this.budget.lodScale);
    let instance: Fish3DInstance | null = null;
    try {
      instance = createFish3DInstance(species);
    } finally {
      setGeometryLodScaleOverride(null);
    }
    if (!instance) return null;

    // Warm up one rest-pose tick before bounding box inspection
    instance.update({
      timeSec: 0,
      dt: 1 / 60,
      phase: 0,
      speed: 1.0,
      turnBend: 0,
      scaredLevel: 0,
      lightMode: false,
      causticsIntensity: this.budget.useCaustics ? 0.5 : 0,
    });

    const { center, fitDistance, azimuth, elevation } = computePortraitFraming(
      species,
      instance,
      this.aspect,
    );
    const wrapper = new THREE.Group();
    instance.group.position.set(-center.x, -center.y, -center.z);
    wrapper.add(instance.group);

    const entry: PortraitCacheEntry = {
      instance,
      wrapper,
      fitDistance,
      azimuth,
      elevation,
      lastTimeSec: -1,
    };

    if (this.cache.size >= MAX_CACHED_SPECIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        const evicted = this.cache.get(oldestKey);
        if (evicted) {
          evicted.instance.dispose();
        }
        this.cache.delete(oldestKey);
      }
    }

    this.cache.set(species.id, entry);
    return entry;
  }

  private renderSpeciesInternal(species: FishSpecies, timeSec: number): boolean {
    if (!this.isAvailable() || !this.renderer) {
      return false;
    }

    const entry = this.getOrCreateEntry(species);
    if (!entry) {
      return false;
    }

    const dt =
      entry.lastTimeSec >= 0
        ? THREE.MathUtils.clamp(timeSec - entry.lastTimeSec, 0.008, 0.08)
        : 1 / 24;
    entry.lastTimeSec = timeSec;

    const phaseOffset = (species.points % 11) * 0.57;
    const phase = timeSec * 2.5 + phaseOffset;

    entry.instance.update({
      timeSec,
      dt,
      phase,
      speed: 1.0,
      turnBend: Math.sin(timeSec * 0.85 + phaseOffset) * 0.14,
      scaredLevel: species.kind === 'pufferfish' ? 0.25 + Math.sin(timeSec * 1.1) * 0.08 : 0,
      lightMode: false,
      causticsIntensity: this.budget.useCaustics ? 0.58 : 0,
    });

    const az = entry.azimuth + Math.sin(timeSec * 0.55 + phaseOffset) * 0.06;
    const el = entry.elevation + Math.sin(timeSec * 0.72 + phaseOffset) * 0.025;
    const d = entry.fitDistance;

    this.camera.position.set(
      d * Math.cos(el) * Math.sin(az),
      d * Math.sin(el),
      d * Math.cos(el) * Math.cos(az),
    );
    this.camera.lookAt(0, 0, 0);

    entry.wrapper.position.y = Math.sin(timeSec * 1.45 + phaseOffset) * 0.035;

    this.scene.add(entry.wrapper);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(entry.wrapper);
    return true;
  }

  public captureSnapshotCanvas(species: FishSpecies): HTMLCanvasElement | null {
    const heroTimeSec = ((species.points % 9) + 1) * 0.35;
    if (!this.renderSpeciesInternal(species, heroTimeSec)) {
      return null;
    }
    const snap = document.createElement('canvas');
    snap.width = this.width;
    snap.height = this.height;
    const snapCtx = snap.getContext('2d');
    if (!snapCtx) return null;
    snapCtx.drawImage(this.canvas, 0, 0, this.width, this.height);
    return snap;
  }

  public renderToCanvas(
    targetCtx: CanvasRenderingContext2D,
    width: number,
    height: number,
    species: FishSpecies,
    timeSec: number,
  ): boolean {
    if (!this.renderSpeciesInternal(species, timeSec)) {
      return false;
    }
    targetCtx.drawImage(this.canvas, 0, 0, width, height);
    return true;
  }

  private clearCache(): void {
    for (const entry of this.cache.values()) {
      entry.instance.dispose();
    }
    this.cache.clear();
  }

  public dispose(): void {
    this.clearCache();
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

let singletonStudio: Fish3DPortraitStudioSingleton | null = null;
let studioInitFailed = false;

/** Static 2D snapshot cache (`speciesId:tier -> HTMLCanvasElement`) for 0%-GPU idle browsing. */
const snapshotCache = new Map<string, HTMLCanvasElement>();

/** Per-animation-frame snapshot rendering budget (max 2 uncached snapshots per frame). */
let snapshotBudgetEpoch = -1;
let snapshotsRenderedInEpoch = 0;

function resetSnapshotBudgetIfNewFrame(): void {
  const nowBucket =
    typeof performance !== 'undefined' ? Math.floor(performance.now() / 14) : 0;
  if (nowBucket !== snapshotBudgetEpoch) {
    snapshotBudgetEpoch = nowBucket;
    snapshotsRenderedInEpoch = 0;
  }
}

function getPortraitStudio(tier: ResolvedRenderTier): Fish3DPortraitStudioSingleton | null {
  if (!getRenderTierBudget(tier).use3D) {
    return null;
  }
  if (
    studioInitFailed ||
    typeof document === 'undefined' ||
    typeof WebGLRenderingContext === 'undefined'
  ) {
    return null;
  }

  if (singletonStudio && singletonStudio.tier !== tier) {
    singletonStudio.dispose();
    singletonStudio = null;
  }

  if (!singletonStudio) {
    try {
      const studio = new Fish3DPortraitStudioSingleton(tier);
      if (!studio.isAvailable()) {
        studioInitFailed = true;
        return null;
      }
      singletonStudio = studio;
    } catch {
      studioInitFailed = true;
      return null;
    }
  }
  return singletonStudio;
}

/**
 * Returns a cached static 2D snapshot of the species' 3D portrait, or renders up to 2
 * uncached snapshots per animation frame so opening the 100-species Marinca modal never
 * freezes the main thread. Returns `{ status: 'unsupported' }` in `lite-2d` or without WebGL.
 */
export function getOrRenderFish3DSnapshot(
  species: FishSpecies,
  tier: ResolvedRenderTier = getActiveRenderTier(),
): Fish3DSnapshotResult {
  if (!hasFish3DModel(species) || !getRenderTierBudget(tier).use3D) {
    return { status: 'unsupported' };
  }

  const key = `${species.id}:${tier}`;
  const cached = snapshotCache.get(key);
  if (cached) {
    return { status: 'ready', canvas: cached };
  }

  const studio = getPortraitStudio(tier);
  if (!studio) {
    return { status: 'unsupported' };
  }

  resetSnapshotBudgetIfNewFrame();
  if (snapshotsRenderedInEpoch >= MAX_SNAPSHOTS_PER_FRAME) {
    return { status: 'pending' };
  }

  snapshotsRenderedInEpoch += 1;
  const snap = studio.captureSnapshotCanvas(species);
  if (!snap) {
    return { status: 'unsupported' };
  }

  if (snapshotCache.size >= MAX_SNAPSHOT_CACHE) {
    const oldestKey = snapshotCache.keys().next().value;
    if (oldestKey !== undefined) {
      snapshotCache.delete(oldestKey);
    }
  }
  snapshotCache.set(key, snap);
  return { status: 'ready', canvas: snap };
}

/**
 * Renders a live animated 3D marine creature frame onto a Marinca card's 2D canvas
 * (used strictly on the single currently hovered card in `high-3d` / `balanced-3d`).
 * Returns `false` in `lite-2d` or when WebGL is unavailable.
 */
export function renderFish3DPortraitToCanvas(
  targetCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  species: FishSpecies,
  timeSec: number,
  tier: ResolvedRenderTier = getActiveRenderTier(),
): boolean {
  if (!hasFish3DModel(species) || !getRenderTierBudget(tier).use3D) {
    return false;
  }
  const studio = getPortraitStudio(tier);
  if (!studio) {
    return false;
  }
  return studio.renderToCanvas(targetCtx, width, height, species, timeSec);
}

/**
 * Releases the singleton offscreen WebGL portrait studio, LRU 3D instances, and 2D snapshot cache.
 */
export function disposeFish3DPortraitStudio(): void {
  if (singletonStudio) {
    singletonStudio.dispose();
    singletonStudio = null;
  }
  snapshotCache.clear();
  studioInitFailed = false;
}
