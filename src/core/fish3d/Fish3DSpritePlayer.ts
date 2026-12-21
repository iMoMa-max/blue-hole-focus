import type { FishEntity } from '../../components/themes/aquariumPrimitives';
import { FISH_RARITY_META, type FishSpecies } from '../aquarium';
import {
  getFishSpriteEntry,
  hasBakedFishSprite,
  type FishSpriteManifestEntry,
} from './spriteManifest';

export { hasBakedFishSprite };

const TWO_PI = Math.PI * 2;

interface SpriteLoadEntry {
  img: HTMLImageElement | null;
  status: 'loading' | 'ready' | 'error';
  listeners: Set<() => void>;
}

const spriteCache = new Map<string, SpriteLoadEntry>();

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function getOrLoadSpriteImage(
  fileName: string,
  onReady?: () => void,
): HTMLImageElement | null {
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  let entry = spriteCache.get(fileName);
  if (entry) {
    if (entry.status === 'ready' && entry.img) {
      return entry.img;
    }
    if (entry.status === 'loading' && onReady) {
      entry.listeners.add(onReady);
    }
    return null;
  }

  const listeners = new Set<() => void>();
  if (onReady) listeners.add(onReady);

  entry = {
    img: null,
    status: 'loading',
    listeners,
  };
  spriteCache.set(fileName, entry);

  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    entry!.img = img;
    entry!.status = 'ready';
    const cbs = Array.from(entry!.listeners);
    entry!.listeners.clear();
    for (const cb of cbs) cb();
  };
  img.onerror = () => {
    entry!.img = null;
    entry!.status = 'error';
    entry!.listeners.clear();
  };
  img.src = `./sprites/${fileName}`;
  return null;
}

/**
 * Triggers non-blocking background fetch & async decode for a species' baked 3D
 * WebP flipbook (and its scared-inflated variant when present, e.g. pufferfish).
 */
export function preloadFishSprite(speciesId: string, onReady?: () => void): void {
  const meta = getFishSpriteEntry(speciesId);
  if (!meta) return;
  getOrLoadSpriteImage(meta.file, onReady);
  if (meta.inflatedFile) {
    getOrLoadSpriteImage(meta.inflatedFile);
  }
}

/**
 * Returns the species-tuned hit-testing radius multiplier recorded from its 3D model.
 */
export function getBakedFishHitRadiusScale(speciesId: string): number {
  return getFishSpriteEntry(speciesId)?.hitRadiusScale ?? 1.0;
}

function resolveTankFrameMetrics(
  meta: FishSpriteManifestEntry,
  scaredLevel: number,
): {
  fileName: string;
  frameW: number;
  frameH: number;
  worldW: number;
  worldH: number;
  anchorX: number;
  anchorY: number;
} | null {
  const preferInflated = Boolean(
    meta.inflatedFile &&
      meta.inflatedFrameW &&
      meta.inflatedFrameH &&
      meta.inflatedWorldW &&
      meta.inflatedWorldH &&
      scaredLevel > 0.35,
  );

  if (preferInflated && meta.inflatedFile) {
    const infImg = getOrLoadSpriteImage(meta.inflatedFile);
    if (infImg) {
      return {
        fileName: meta.inflatedFile,
        frameW: meta.inflatedFrameW!,
        frameH: meta.inflatedFrameH!,
        worldW: meta.inflatedWorldW!,
        worldH: meta.inflatedWorldH!,
        anchorX: meta.inflatedAnchorX ?? 0.5,
        anchorY: meta.inflatedAnchorY ?? 0.5,
      };
    }
  }

  return {
    fileName: meta.file,
    frameW: meta.frameW,
    frameH: meta.frameH,
    worldW: meta.worldW,
    worldH: meta.worldH,
    anchorX: meta.anchorX,
    anchorY: meta.anchorY,
  };
}

/**
 * Renders a pre-baked full-quality PBR 3D sprite frame onto the main tank's single
 * 2D Canvas with exact 1:1 world scale matching `Aquarium3DStage`, smooth yaw foreshortening,
 * pitch alignment, water depth attenuation, and entry bioluminescent glow.
 *
 * Returns `false` if the WebP sheet is still decoding or failed (e.g. offline `file://`
 * single-file build), allowing the caller to fall back seamlessly to 2D vector drawing.
 */
export function drawBakedFish3DSprite(
  ctx: CanvasRenderingContext2D,
  fish: FishEntity,
  growthScale: number,
  viewScale: number,
  _timeSec: number,
): boolean {
  const meta = getFishSpriteEntry(fish.species.id);
  if (!meta) return false;

  const resolved = resolveTankFrameMetrics(meta, fish.scaredLevel);
  if (!resolved) return false;

  const img = getOrLoadSpriteImage(resolved.fileName);
  if (meta.inflatedFile) {
    getOrLoadSpriteImage(meta.inflatedFile);
  }
  if (!img) return false;

  const clampedDepth = clamp(fish.depth, 0, 1);
  const depthScale = 0.72 + clampedDepth * 0.38;
  const size = fish.species.baseSize * growthScale * viewScale * fish.sizeJitter * depthScale;
  const entryEase = fish.entryGlow ? 1 - fish.entryGlow * 0.05 : 1;
  const visualScale = Math.max(4, size * 0.96 * meta.tankScaleMult * entryEase);

  const drawW = resolved.worldW * visualScale;
  const drawH = resolved.worldH * visualScale;

  const wrappedPhase = ((fish.phase % TWO_PI) + TWO_PI) % TWO_PI;
  const frameIdx = Math.floor((wrappedPhase / TWO_PI) * meta.frames) % meta.frames;
  const sx = frameIdx * resolved.frameW;

  ctx.save();
  ctx.translate(fish.x, fish.y);

  // Subtle arrival bioluminescence halo for newly spawned rare/epic/legendary visitors
  if (fish.entryGlow && fish.entryGlow > 0.02) {
    const glowR = Math.max(drawW, drawH) * 0.65;
    const rarityColor = FISH_RARITY_META[fish.species.rarity].color;
    const halo = ctx.createRadialGradient(0, 0, glowR * 0.12, 0, 0, glowR);
    halo.addColorStop(0, `${rarityColor}55`);
    halo.addColorStop(1, `${rarityColor}00`);
    ctx.save();
    ctx.globalAlpha = clamp(fish.entryGlow * 0.85, 0, 0.85);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, glowR, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }

  // Deep background attenuation for crisp spatial layering
  ctx.globalAlpha = clamp(0.8 + clampedDepth * 0.2, 0.75, 1.0);

  if (meta.upright) {
    // Upright buoyant creatures (jellyfish, sea-angel) tilt gently with horizontal drift
    ctx.rotate(clamp(fish.vx * 0.0085, -0.22, 0.22));
  } else {
    const rawTurn = fish.turnScale ?? fish.facing;
    const facingSign = rawTurn >= 0 ? 1 : -1;
    const signedTurnScale = facingSign * Math.max(0.18, Math.abs(rawTurn));

    const kind = fish.species.kind;
    const pitchMult =
      kind === 'seahorse'
        ? 0.32
        : kind === 'sunfish' || kind === 'nautilus'
          ? 0.52
          : 0.88;
    const effectivePitch = (fish.pitch ?? 0) * pitchMult;

    // Rotate before horizontal mirror scale so diving pitch points downward in both directions
    ctx.rotate(facingSign * effectivePitch);
    ctx.scale(signedTurnScale, 1);
  }

  ctx.drawImage(
    img,
    sx,
    0,
    resolved.frameW,
    resolved.frameH,
    -resolved.anchorX * drawW,
    -resolved.anchorY * drawH,
    drawW,
    drawH,
  );

  ctx.restore();
  return true;
}

/**
 * Draws a centered, crystal-clear baked 3D specimen inside a Marinca card or
 * BioModal fallback showcase without instantiating any WebGL context.
 *
 * Returns `false` if the WebP sheet is still loading or failed (caller paints 2D placeholder
 * and passes `onReady` to repaint automatically as soon as the sprite decodes).
 */
export function drawBakedFish3DPortrait(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  species: FishSpecies,
  timeSec: number,
  animate: boolean,
  onReady?: () => void,
): boolean {
  const meta = getFishSpriteEntry(species.id);
  if (!meta) return false;

  const img = getOrLoadSpriteImage(meta.file, onReady);
  if (!img) return false;

  const frameIdx = animate
    ? Math.floor(Math.max(0, timeSec) * 10 + (species.points % 7)) % meta.frames
    : 2 % meta.frames;
  const sx = frameIdx * meta.frameW;

  const padRatio =
    species.kind === 'sunfish' ||
    species.kind === 'angelfish' ||
    species.kind === 'moorish-idol' ||
    species.kind === 'betta'
      ? 0.86
      : 0.88;
  const fit = Math.min((w * padRatio) / meta.frameW, (h * padRatio) / meta.frameH);
  const drawW = meta.frameW * fit;
  const drawH = meta.frameH * fit;
  const bobY = animate ? Math.sin(timeSec * 1.65 + (species.points % 5)) * 2.5 : 0;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    sx,
    0,
    meta.frameW,
    meta.frameH,
    (w - drawW) * 0.5,
    (h - drawH) * 0.5 + bobY,
    drawW,
    drawH,
  );
  ctx.restore();
  return true;
}
