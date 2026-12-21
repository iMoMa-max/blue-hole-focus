import * as THREE from 'three';
import { FISH_SPECIES, type FishSpecies } from '../src/core/fishCatalog';
import { createFish3DInstance } from '../src/core/fish3d/fish3DFactory';
import {
  setActiveRenderTier,
  setGeometryLodScaleOverride,
} from '../src/core/fish3d/perfProfile';
import type { Fish3DInstance } from '../src/core/fish3d/types';

declare global {
  interface Window {
    __BAKE_READY__?: boolean;
    __BAKE_RENDERER__?: string;
    __BAKE_SPECIES_META__?: Array<{ id: string; kind: string; name: string }>;
    __BAKE_SPECIES__?: (
      index: number,
      variant?: 'normal' | 'inflated',
    ) => BakedSpeciesResult;
  }
}

export interface BakedSpeciesResult {
  id: string;
  variant: 'normal' | 'inflated';
  frameW: number;
  frameH: number;
  frames: number;
  worldW: number;
  worldH: number;
  anchorX: number;
  anchorY: number;
  upright: boolean;
  hitRadiusScale: number;
  tankScaleMult: number;
  clipped: boolean;
  dataUrl: string;
}

const SRC_SIZE = 384;
const FRAMES = 12;
const CAMERA_FOV_DEG = 26;
const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV_DEG) * 0.5);

function getBakeCameraAngles(species: FishSpecies): {
  azimuth: number;
  elevation: number;
  safetyFill: number;
} {
  const headStyle = species.traits?.headStyle;
  let azimuth = 0.14;
  let elevation = 0.07;
  let safetyFill = 0.72;

  if (species.kind === 'manta') {
    azimuth = 0.16;
    elevation = 0.28;
    safetyFill = 0.68;
  } else if (species.kind === 'turtle') {
    azimuth = 0.16;
    elevation = 0.24;
    safetyFill = 0.70;
  } else if (species.kind === 'jellyfish') {
    azimuth = 0.10;
    elevation = 0.14;
    safetyFill = 0.66;
  } else if (species.kind === 'sea-angel') {
    azimuth = 0.12;
    elevation = 0.08;
    safetyFill = 0.70;
  } else if (species.kind === 'crustacean') {
    azimuth = headStyle === 'crab' ? 0.22 : 0.16;
    elevation = headStyle === 'crab' ? 0.34 : 0.18;
    safetyFill = 0.68;
  } else if (species.kind === 'prehistoric') {
    azimuth = headStyle === 'anomalocaris' ? 0.16 : 0.14;
    elevation = headStyle === 'anomalocaris' ? 0.28 : 0.08;
    safetyFill = 0.68;
  } else if (species.kind === 'squid') {
    azimuth = 0.16;
    elevation = headStyle === 'cuttlefish' ? 0.20 : 0.09;
    safetyFill = 0.70;
  } else if (species.kind === 'blobfish') {
    azimuth = headStyle === 'stargazer' || headStyle === 'batfish-lips' ? 0.20 : 0.16;
    elevation = headStyle === 'stargazer' || headStyle === 'batfish-lips' ? 0.26 : 0.08;
    safetyFill = 0.70;
  } else if (species.kind === 'pufferfish') {
    azimuth = 0.16;
    elevation = 0.08;
    safetyFill = 0.60;
  } else if (species.kind === 'ribbon-eel' || species.kind === 'oarfish') {
    azimuth = 0.10;
    elevation = 0.06;
    safetyFill = 0.66;
  }

  return { azimuth, elevation, safetyFill };
}

function getTankScaleMultiplier(species: FishSpecies): number {
  if (species.kind === 'oarfish') return 1.32;
  if (species.kind === 'ribbon-eel') return 1.16;
  if (species.kind === 'sunfish') return 0.92;
  if (species.kind === 'crustacean' && species.traits?.headStyle === 'crab') return 0.86;
  return 1.0;
}

function computeBaseDistance(
  size: THREE.Vector3,
  azimuth: number,
  elevation: number,
  safetyFill: number,
): number {
  const cosAz = Math.cos(azimuth);
  const sinAz = Math.abs(Math.sin(azimuth));
  const cosEl = Math.cos(elevation);
  const sinEl = Math.abs(Math.sin(elevation));

  const projectedW = Math.max(0.55, size.x * cosAz + size.z * sinAz);
  const projectedH = Math.max(0.45, size.y * cosEl + (size.x * sinAz + size.z * cosAz) * sinEl);
  const depthHalf = Math.max(size.x, size.z) * 0.45;

  const distH = (projectedH * 0.5) / (TAN_HALF_FOV * safetyFill);
  const distW = (projectedW * 0.5) / (TAN_HALF_FOV * safetyFill);
  return Math.max(2.1, Math.max(distH, distW) + depthHalf * 0.55);
}

// Force ultra high-3D studio fidelity for offline baking
setActiveRenderTier('baked-3d');
setGeometryLodScaleOverride(1.0);

const glCanvas = document.createElement('canvas');
glCanvas.width = SRC_SIZE;
glCanvas.height = SRC_SIZE;

const renderer = new THREE.WebGLRenderer({
  canvas: glCanvas,
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance',
});
renderer.setClearColor(0x000000, 0);
renderer.setClearAlpha(0);
renderer.setPixelRatio(1);
renderer.setSize(SRC_SIZE, SRC_SIZE, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const hemi = new THREE.HemisphereLight('#a8f4ff', '#0a2540', 1.38);
scene.add(hemi);

const key = new THREE.DirectionalLight('#ffffff', 2.45);
key.position.set(3.6, 5.0, 4.6);
scene.add(key);

const rim = new THREE.DirectionalLight('#67e8f9', 1.65);
rim.position.set(-3.2, 2.5, -4.0);
scene.add(rim);

const bounce = new THREE.DirectionalLight('#38bdf8', 1.05);
bounce.position.set(-2.2, -3.4, 2.6);
scene.add(bounce);

const camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.1, 40);

// Reusable frame scratch buffers
const frameCanvases: HTMLCanvasElement[] = Array.from({ length: FRAMES }, () => {
  const c = document.createElement('canvas');
  c.width = SRC_SIZE;
  c.height = SRC_SIZE;
  return c;
});
const frameContexts = frameCanvases.map((c) => c.getContext('2d', { willReadFrequently: true })!);
const stripCanvas = document.createElement('canvas');

function inspectAlphaBounds(ctx: CanvasRenderingContext2D): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const data = ctx.getImageData(0, 0, SRC_SIZE, SRC_SIZE).data;
  let minX = SRC_SIZE;
  let minY = SRC_SIZE;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < SRC_SIZE; y += 1) {
    const rowOff = y * SRC_SIZE * 4;
    for (let x = 0; x < SRC_SIZE; x += 1) {
      if (data[rowOff + x * 4 + 3] > 4) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

function renderAllFrames(
  instance: Fish3DInstance,
  fitDistance: number,
  azimuth: number,
  elevation: number,
  scaredLevel: number,
): { minX: number; minY: number; maxX: number; maxY: number; clipped: boolean } {
  camera.position.set(
    fitDistance * Math.cos(elevation) * Math.sin(azimuth),
    fitDistance * Math.sin(elevation),
    fitDistance * Math.cos(elevation) * Math.cos(azimuth),
  );
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);

  let uMinX = SRC_SIZE;
  let uMinY = SRC_SIZE;
  let uMaxX = -1;
  let uMaxY = -1;

  for (let k = 0; k < FRAMES; k += 1) {
    const theta = (k / FRAMES) * Math.PI * 2;
    const periodicTimeSec = 1.2 + Math.sin(theta) * 0.45;
    instance.update({
      timeSec: periodicTimeSec,
      dt: 1 / 12,
      phase: theta,
      speed: 1.0,
      turnBend: 0,
      scaredLevel,
      lightMode: false,
      causticsIntensity: 0.38,
    });

    renderer.clear();
    renderer.render(scene, camera);

    const fCtx = frameContexts[k];
    fCtx.clearRect(0, 0, SRC_SIZE, SRC_SIZE);
    fCtx.drawImage(glCanvas, 0, 0);

    const b = inspectAlphaBounds(fCtx);
    if (b.maxX >= b.minX) {
      if (b.minX < uMinX) uMinX = b.minX;
      if (b.minY < uMinY) uMinY = b.minY;
      if (b.maxX > uMaxX) uMaxX = b.maxX;
      if (b.maxY > uMaxY) uMaxY = b.maxY;
    }
  }

  const clipped = uMinX <= 2 || uMinY <= 2 || uMaxX >= SRC_SIZE - 3 || uMaxY >= SRC_SIZE - 3;
  return { minX: uMinX, minY: uMinY, maxX: uMaxX, maxY: uMaxY, clipped };
}

function roundEven(val: number, minVal = 48): number {
  const n = Math.max(minVal, Math.round(val / 2) * 2);
  return n;
}

window.__BAKE_SPECIES_META__ = FISH_SPECIES.map((sp) => ({
  id: sp.id,
  kind: sp.kind,
  name: sp.name,
}));

try {
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  window.__BAKE_RENDERER__ = String(
    (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ??
      'unknown',
  );
} catch {
  window.__BAKE_RENDERER__ = 'unknown';
}

window.__BAKE_SPECIES__ = (
  index: number,
  variant: 'normal' | 'inflated' = 'normal',
): BakedSpeciesResult => {
  const species = FISH_SPECIES[index];
  if (!species) {
    throw new Error(`Invalid species index ${index}`);
  }

  setActiveRenderTier('baked-3d');
  setGeometryLodScaleOverride(1.0);
  const instance = createFish3DInstance(species);
  if (!instance) {
    throw new Error(`createFish3DInstance returned null for ${species.id}`);
  }

  const scaredLevel = variant === 'inflated' ? 0.92 : 0;

  // Warm up in target state so resting bounding box includes scared inflation/extensions
  instance.update({
    timeSec: 1.2,
    dt: 1 / 60,
    phase: 0,
    speed: 1.0,
    turnBend: 0,
    scaredLevel,
    lightMode: false,
    causticsIntensity: 0.38,
  });
  instance.group.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(instance.group);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3(2.0, 1.0, 0.6);
  if (!box.isEmpty()) {
    box.getCenter(center);
    box.getSize(size);
  }

  const wrapper = new THREE.Group();
  instance.group.position.set(-center.x, -center.y, -center.z);
  wrapper.add(instance.group);
  scene.add(wrapper);

  const { azimuth, elevation, safetyFill } = getBakeCameraAngles(species);
  let fitDistance = computeBaseDistance(size, azimuth, elevation, safetyFill);

  try {
    let bounds = renderAllFrames(instance, fitDistance, azimuth, elevation, scaredLevel);
    for (let attempt = 0; attempt < 3 && bounds.clipped; attempt += 1) {
      fitDistance *= 1.28;
      bounds = renderAllFrames(instance, fitDistance, azimuth, elevation, scaredLevel);
    }

    if (bounds.maxX < bounds.minX) {
      bounds = { minX: 48, minY: 48, maxX: SRC_SIZE - 48, maxY: SRC_SIZE - 48, clipped: false };
    }

    const rawW = bounds.maxX - bounds.minX + 1;
    const rawH = bounds.maxY - bounds.minY + 1;
    const pad = Math.max(4, Math.ceil(Math.max(rawW, rawH) * 0.06));
    const cropX = Math.max(0, bounds.minX - pad);
    const cropY = Math.max(0, bounds.minY - pad);
    const cropRight = Math.min(SRC_SIZE, bounds.maxX + 1 + pad);
    const cropBottom = Math.min(SRC_SIZE, bounds.maxY + 1 + pad);
    const cropW = Math.max(16, cropRight - cropX);
    const cropH = Math.max(16, cropBottom - cropY);

    // Compute world dimensions & projected local-origin anchor at exact baked camera distance
    const worldUnitsPerSrcPx = (2 * fitDistance * TAN_HALF_FOV) / SRC_SIZE;
    const worldW = Number((cropW * worldUnitsPerSrcPx).toFixed(4));
    const worldH = Number((cropH * worldUnitsPerSrcPx).toFixed(4));

    const localOriginWorld = new THREE.Vector3(-center.x, -center.y, -center.z);
    const projectedOrigin = localOriginWorld.project(camera);
    const originSrcX = (projectedOrigin.x * 0.5 + 0.5) * SRC_SIZE;
    const originSrcY = (-projectedOrigin.y * 0.5 + 0.5) * SRC_SIZE;
    const anchorX = Number(((originSrcX - cropX) / cropW).toFixed(4));
    const anchorY = Number(((originSrcY - cropY) / cropH).toFixed(4));

    const maxFrameDim =
      species.baseSize <= 32 ? 156 : species.baseSize <= 48 ? 204 : 256;
    const scaleOut = Math.min(1.0, maxFrameDim / Math.max(cropW, cropH));
    const frameW = roundEven(cropW * scaleOut);
    const frameH = roundEven(cropH * scaleOut);

    stripCanvas.width = frameW * FRAMES;
    stripCanvas.height = frameH;
    const sCtx = stripCanvas.getContext('2d')!;
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = 'high';
    sCtx.clearRect(0, 0, stripCanvas.width, stripCanvas.height);

    for (let k = 0; k < FRAMES; k += 1) {
      sCtx.drawImage(
        frameCanvases[k],
        cropX,
        cropY,
        cropW,
        cropH,
        k * frameW,
        0,
        frameW,
        frameH,
      );
    }

    const dataUrl = stripCanvas.toDataURL('image/webp', 0.82);
    if (!dataUrl.startsWith('data:image/webp;base64,')) {
      throw new Error(`Expected WebP data URL for ${species.id}, got ${dataUrl.slice(0, 32)}`);
    }

    return {
      id: species.id,
      variant,
      frameW,
      frameH,
      frames: FRAMES,
      worldW,
      worldH,
      anchorX,
      anchorY,
      upright: species.kind === 'jellyfish' || species.kind === 'sea-angel',
      hitRadiusScale: Number(instance.hitRadiusScale.toFixed(3)),
      tankScaleMult: getTankScaleMultiplier(species),
      clipped: bounds.clipped,
      dataUrl,
    };
  } finally {
    scene.remove(wrapper);
    instance.dispose();
  }
};

window.__BAKE_READY__ = true;
const statusEl = document.getElementById('status');
if (statusEl) {
  statusEl.textContent = `Ready to bake ${FISH_SPECIES.length} species on ${window.__BAKE_RENDERER__}`;
}
