import type { Bubble, FishEntity } from './aquariumPrimitives';

export interface BiomeEnvironmentPalette {
  /** 4-stop vertical ocean water-column CSS gradient for dark mode. */
  darkStops: [string, string, string, string];
  /** 4-stop vertical ocean water-column CSS gradient for light mode. */
  lightStops: [string, string, string, string];
  /** Overhead Snell's window & god-ray tint. */
  rayRgbDark: [number, number, number];
  rayRgbLight: [number, number, number];
  /** Intensity multiplier for surface light & caustics (brighter in shallows, dimmer in abyss). */
  sunlightIntensity: number;
  /** Ambient water haze color used for underwater aerial perspective. */
  hazeDark: [number, number, number];
  hazeLight: [number, number, number];
  /** Seabed sand colors [litCrest, midTone, shadowTrough]. */
  sandDark: [string, string, string];
  sandLight: [string, string, string];
  /** Reef rock colors [litTop, midRock, deepCrevice]. */
  rockDark: [string, string, string];
  rockLight: [string, string, string];
  /** Caustics tint RGB. */
  causticRgbDark: [number, number, number];
  causticRgbLight: [number, number, number];
  /** Suspended plankton / marine snow tint. */
  planktonTint: string;
  /** Bioluminescent accent for deep levels (Lv.4–6). */
  bioAccent: string;
  /** Visibility of surface dive boat & Snell's window ripples (0..1). */
  surfaceVisibility: number;
}

export const LEVEL_BIOMES: Record<number, BiomeEnvironmentPalette> = {
  1: {
    // 0–30m Blue Hole Shallows: luminous tropical cerulean-turquoise
    darkStops: ['#0d5c78', '#083a58', '#041f36', '#020d1a'],
    lightStops: ['#cff6ff', '#42c2eb', '#0b85c2', '#094970'],
    rayRgbDark: [165, 243, 252],
    rayRgbLight: [255, 254, 242],
    sunlightIntensity: 1.0,
    hazeDark: [8, 56, 84],
    hazeLight: [34, 152, 206],
    sandDark: ['#274f66', '#163549', '#091b2b'],
    sandLight: ['#e4cfa8', '#c6a97c', '#987950'],
    rockDark: ['#2a4d61', '#152d3f', '#071421'],
    rockLight: ['#647f8f', '#3d586b', '#1b3143'],
    causticRgbDark: [132, 238, 255],
    causticRgbLight: [255, 253, 238],
    planktonTint: '#cfeffd',
    bioAccent: '#38bdf8',
    surfaceVisibility: 1.0,
  },
  2: {
    // 30–60m Sunlit Coral Reef: rich marine teal & sapphire
    darkStops: ['#0b506e', '#07314f', '#031b32', '#010b17'],
    lightStops: ['#c0f0fc', '#2cc0e3', '#0972ab', '#073959'],
    rayRgbDark: [128, 236, 248],
    rayRgbLight: [244, 252, 255],
    sunlightIntensity: 0.9,
    hazeDark: [7, 46, 74],
    hazeLight: [22, 134, 186],
    sandDark: ['#21455b', '#122d42', '#081725'],
    sandLight: ['#d6c19a', '#b3976e', '#846946'],
    rockDark: ['#25455a', '#12283b', '#06111e'],
    rockLight: ['#547285', '#324d61', '#172b3d'],
    causticRgbDark: [108, 234, 252],
    causticRgbLight: [240, 253, 255],
    planktonTint: '#99f6e4',
    bioAccent: '#2dd4bf',
    surfaceVisibility: 0.88,
  },
  3: {
    // 60–130m Blue Hole Medium Depths: dramatic cobalt sinkhole canyon
    darkStops: ['#094169', '#06264a', '#03142d', '#010814'],
    lightStops: ['#aee4fb', '#1aa2da', '#0b5d92', '#083152'],
    rayRgbDark: [125, 211, 252],
    rayRgbLight: [226, 245, 255],
    sunlightIntensity: 0.72,
    hazeDark: [6, 36, 70],
    hazeLight: [18, 108, 162],
    sandDark: ['#1c3a52', '#0f2539', '#061220'],
    sandLight: ['#b8b6a4', '#91958b', '#5e6b73'],
    rockDark: ['#1f3b54', '#0f2236', '#050e1c'],
    rockLight: ['#4c677e', '#2c445a', '#142638'],
    causticRgbDark: [100, 200, 250],
    causticRgbLight: [220, 244, 255],
    planktonTint: '#93c5fd',
    bioAccent: '#60a5fa',
    surfaceVisibility: 0.65,
  },
  4: {
    // 130–200m Blue Hole Depths: twilight mesopelagic indigo trench
    darkStops: ['#0c2f5c', '#071c40', '#040f29', '#020613'],
    lightStops: ['#9ad0fa', '#167ec0', '#193f7c', '#0d1d3b'],
    rayRgbDark: [148, 174, 252],
    rayRgbLight: [218, 232, 255],
    sunlightIntensity: 0.5,
    hazeDark: [8, 24, 58],
    hazeLight: [24, 82, 146],
    sandDark: ['#182d4a', '#0d1c33', '#050c1a'],
    sandLight: ['#91a4ba', '#6a7f98', '#3d506b'],
    rockDark: ['#1b2d4a', '#0d1930', '#040a17'],
    rockLight: ['#465b79', '#283b58', '#132038'],
    causticRgbDark: [132, 168, 250],
    causticRgbLight: [208, 228, 255],
    planktonTint: '#c4b5fd',
    bioAccent: '#a78bfa',
    surfaceVisibility: 0.38,
  },
  5: {
    // 200–350m Glacial Passage: crystalline deep ice-cyan abyss
    darkStops: ['#0b3f5e', '#062640', '#03152a', '#010712'],
    lightStops: ['#c2f4fc', '#1ca3be', '#125a75', '#082c45'],
    rayRgbDark: [128, 238, 252],
    rayRgbLight: [226, 252, 255],
    sunlightIntensity: 0.58,
    hazeDark: [7, 42, 66],
    hazeLight: [22, 118, 148],
    sandDark: ['#1e4359', '#10293b', '#061421'],
    sandLight: ['#b8dae6', '#88b4c6', '#507b91'],
    rockDark: ['#224961', '#102a3d', '#051321'],
    rockLight: ['#6a98ad', '#3f6e84', '#1d4157'],
    causticRgbDark: [108, 236, 252],
    causticRgbLight: [220, 252, 255],
    planktonTint: '#67e8f9',
    bioAccent: '#5eead4',
    surfaceVisibility: 0.34,
  },
  6: {
    // 350m+ Sea People Sanctuary: abyssal royal ocean & warm ancient stonework
    darkStops: ['#0b3058', '#071e42', '#05112c', '#020614'],
    lightStops: ['#b6e2fc', '#1273ad', '#1c3e7a', '#0b1834'],
    rayRgbDark: [252, 224, 134],
    rayRgbLight: [254, 248, 206],
    sunlightIntensity: 0.56,
    hazeDark: [8, 27, 62],
    hazeLight: [22, 84, 146],
    sandDark: ['#1d344e', '#102036', '#060e1c'],
    sandLight: ['#c4ba9f', '#9b9077', '#685f4d'],
    rockDark: ['#243850', '#122136', '#060d1b'],
    rockLight: ['#5a6e85', '#374b64', '#1a2940'],
    causticRgbDark: [250, 218, 124],
    causticRgbLight: [254, 248, 210],
    planktonTint: '#fde68a',
    bioAccent: '#fbbf24',
    surfaceVisibility: 0.32,
  },
};

/** Deterministic fast PRNG (Mulberry32) so geological textures never flicker across frames/resizes. */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rgba(rgb: [number, number, number], a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(a, 0, 1).toFixed(3)})`;
}

/** Deterministic 2D integer hash returning [0, 1). */
function hash2i(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Smooth tileable 2D value noise with period (periodX, periodY). */
function tileableValueNoise(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed: number,
): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;
  const y0 = ((yi % periodY) + periodY) % periodY;
  const y1 = (y0 + 1) % periodY;

  const n00 = hash2i(x0, y0, seed);
  const n10 = hash2i(x1, y0, seed);
  const n01 = hash2i(x0, y1, seed);
  const n11 = hash2i(x1, y1, seed);

  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
}

/** Tileable multi-octave 2D fractal Brownian motion (fBM). */
function tileableFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o += 1) {
    sum += tileableValueNoise(u * period, v * period, period, period, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

/** Smooth 1D multi-octave fractal contour noise for eroded limestone cliffs & hills. */
function organicWave(x: number, seed: number): number {
  return (
    Math.sin(x * 1.0 + seed * 1.7) * 0.48 +
    Math.sin(x * 2.31 - seed * 2.9) * 0.26 +
    Math.sin(x * 4.73 + seed * 4.1) * 0.14 +
    Math.sin(x * 9.17 - seed * 1.3) * 0.08 +
    Math.sin(x * 17.9 + seed * 2.7) * 0.04
  );
}

/** Computes the exact seabed sand height at normalized x (0..1) so corals, rocks, and fish shadows ground cleanly. */
export function sampleSeabedSurfaceY(nx: number, h: number): number {
  const base = h * 0.858;
  const bowl = Math.cos((nx - 0.5) * Math.PI * 1.15) * h * 0.026;
  const undulation =
    Math.sin(nx * Math.PI * 2.4 + 0.4) * h * 0.014 +
    Math.sin(nx * Math.PI * 5.2 - 1.1) * h * 0.005;
  return base + bowl + undulation;
}

/** Responsive flora/reef scale that keeps narrow portrait screens airy while preserving desktop density. */
export function computeEnvironmentScale(w: number, h: number): number {
  const isPortrait = w / Math.max(1, h) < 0.85;
  const minScale = isPortrait ? 0.48 : 0.76;
  return clamp(w / 1280, minScale, 1.25);
}

/** Relaxes Blue Hole limestone canyon wall width on portrait mobile screens so the water shaft stays spacious. */
function computeCanyonWidthFactor(w: number, h: number): number {
  const aspect = w / Math.max(1, h);
  if (aspect >= 0.85) return 1;
  return clamp(0.62 + ((aspect - 0.42) / 0.43) * 0.38, 0.62, 1);
}

/**
 * Computes the open-water horizontal bounds inside the Blue Hole limestone canyon walls at
 * normalized vertical depth `ny` (0 = surface, 1 = seabed) so swimming fish steer naturally
 * inside the sinkhole instead of clipping into rock walls.
 */
export function sampleCanyonSafeBounds(
  ny: number,
  w: number,
  h = w * 0.625,
): { minX: number; maxX: number } {
  const t = clamp(ny, 0, 1);
  const wallProfile =
    t < 0.16
      ? 0.28 + t * 2.1
      : t < 0.68
        ? 0.62 + (t - 0.16) * 0.32
        : 0.78 + Math.pow((t - 0.68) / 0.32, 1.45) * 0.75;
  const widthFactor = computeCanyonWidthFactor(w, h);
  const pad = w * (0.092 * wallProfile * widthFactor + 0.025 * widthFactor);
  return {
    minX: pad,
    maxX: Math.max(pad + 40, w - pad),
  };
}

/**
 * Estimates the local Tyndall sunbeam intensity (0..1) at normalized position `(nx, ny)` so
 * fish swimming through upper sunlit shafts catch subtle water-refracted caustic highlights.
 */
export function computeWaterSunbeamFactor(
  nx: number,
  ny: number,
  timeSec: number,
  level: number,
): number {
  const biome = LEVEL_BIOMES[level] ?? LEVEL_BIOMES[1];
  if (biome.sunlightIntensity <= 0.15) return 0;
  const depthFade = Math.pow(clamp(1 - ny * 1.18, 0, 1), 1.35);
  if (depthFade <= 0.02) return 0;

  let peak = 0;
  const rayCount = 7;
  for (let i = 0; i < rayCount; i += 1) {
    const frac = i / (rayCount - 1);
    const originNx = 0.1 + frac * 0.78 + Math.sin(timeSec * 0.3 + i * 1.45) * 0.025;
    const sunAngle = -0.22 + frac * 0.34;
    const beamCenterNx = originNx - Math.sin(sunAngle) * ny * 0.72;
    const dist = (nx - beamCenterNx) / (0.048 + ny * 0.045);
    const hit = Math.exp(-dist * dist * 2.4);
    if (hit > peak) peak = hit;
  }
  return clamp(peak * depthFade * biome.sunlightIntensity, 0, 1);
}

interface DistantShoal {
  cx: number;
  cy: number;
  vx: number;
  depth: number;
  count: number;
  seed: number;
  offsets: Array<{ dx: number; dy: number; scale: number; phase: number }>;
}

interface MarineSnowMote {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  size: number;
  seed: number;
  bio: boolean;
}

interface SeaFanInstance {
  nx: number;
  nyOffset: number;
  scale: number;
  spriteIdx: number;
  phase: number;
  tilt: number;
}

interface KelpStand {
  nx: number;
  heightRatio: number;
  layer: 'bg' | 'fg';
  phase: number;
  stalkCount: number;
}

interface BubbleVent {
  nx: number;
  nyOffset: number;
  rate: number;
  phase: number;
}

interface HydroPlume {
  nx: number;
  phase: number;
  intensity: number;
}

/**
 * Generates a tileable 192×192 procedural hillshaded limestone rock texture!
 * Uses finite-difference surface normals from 4-octave eroded limestone fBM + horizontal strata
 * so every rock & cliff has genuine 3D geological pitting, crevices, and top-down sunlight relief.
 */
function buildProceduralRockTexture(size = 192): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const heightField = new Float32Array(size * size);
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      // Domain-warped limestone heightmap: horizontal sedimentary strata + porous rock crags
      const warp = tileableFbm(u, v, 4, 2, 19) * 0.14;
      const strata = tileableFbm(u * 0.5, v + warp, 6, 3, 73) * 0.55;
      const crags = tileableFbm(u, v, 8, 4, 151) * 0.45;
      // Subtle porous cavities
      const pores = Math.pow(tileableFbm(u, v, 16, 2, 311), 2.2) * 0.25;
      heightField[py * size + px] = strata + crags - pores;
    }
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;
  // Top-left-overhead sunlight normal vector
  const lx = -0.35;
  const ly = -0.82;
  const lz = 0.45;

  for (let py = 0; py < size; py += 1) {
    const ym = (py - 1 + size) % size;
    const yp = (py + 1) % size;
    for (let px = 0; px < size; px += 1) {
      const xm = (px - 1 + size) % size;
      const xp = (px + 1) % size;

      const hL = heightField[py * size + xm];
      const hR = heightField[py * size + xp];
      const hU = heightField[ym * size + px];
      const hD = heightField[yp * size + px];

      const dx = (hR - hL) * 14.0;
      const dy = (hD - hU) * 14.0;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;

      const ndotl = clamp(nx * lx + ny * ly + nz * lz, -1, 1);
      const crevice = heightField[py * size + px];
      // Neutral gray centered around 128 for crisp overlay / soft-light compositing
      const shade = clamp(128 + ndotl * 88 + (crevice - 0.46) * 65, 22, 238);

      const idx = (py * size + px) * 4;
      data[idx] = Math.round(shade * 0.94);
      data[idx + 1] = Math.round(shade * 0.99);
      data[idx + 2] = Math.round(Math.min(255, shade * 1.04));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates a tileable 192×192 hillshaded underwater coral-sand ripple & grain texture!
 * Produces natural ocean-current sculpted sand waves with sunlit ridges, cool shadowed troughs,
 * and fine organic coral sand speckles.
 */
function buildProceduralSandTexture(size = 192): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const heightField = new Float32Array(size * size);
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      // Sinuous ocean-current sculpted sand ripples + fine organic mineral grain
      const warp = tileableFbm(u, v, 3, 2, 409) * 0.24;
      const ripplePhase = (v * 6 + warp * 2.6 + Math.sin(u * Math.PI * 2) * 0.32) * Math.PI * 2;
      // Asymmetric real sand-ripple profile (steeper lee face, gentler stoss slope)
      const ripple = Math.sin(ripplePhase) * 0.55 + Math.sin(ripplePhase * 2 - 0.5) * 0.16;
      const grain = (tileableFbm(u, v, 24, 2, 521) - 0.5) * 0.34;
      heightField[py * size + px] = ripple + grain;
    }
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const lx = -0.22;
  const ly = -0.88;
  const lz = 0.42;

  for (let py = 0; py < size; py += 1) {
    const ym = (py - 1 + size) % size;
    const yp = (py + 1) % size;
    for (let px = 0; px < size; px += 1) {
      const xm = (px - 1 + size) % size;
      const xp = (px + 1) % size;

      const dx = (heightField[py * size + xp] - heightField[py * size + xm]) * 6.5;
      const dy = (heightField[yp * size + px] - heightField[ym * size + px]) * 9.5;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const ndotl = clamp((-dx * lx - dy * ly + lz) * invLen, -1, 1);

      const shade = clamp(128 + ndotl * 76, 36, 232);
      const idx = (py * size + px) * 4;
      data[idx] = Math.round(shade);
      data[idx + 1] = Math.round(shade);
      data[idx + 2] = Math.round(shade);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates a tileable 192×192 procedural Worley/Voronoi underwater caustic web texture.
 * High-contrast luminous polygonal light filaments that look unmistakably like refracted ocean sun.
 */
function buildVoronoiCausticTile(size = 192): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rng = createRng(481516);
  const grid = 6;
  const cellPts: Array<{ x: number; y: number }> = [];
  for (let gy = 0; gy < grid; gy += 1) {
    for (let gx = 0; gx < grid; gx += 1) {
      cellPts.push({
        x: gx + 0.14 + rng() * 0.72,
        y: gy + 0.14 + rng() * 0.72,
      });
    }
  }

  for (let py = 0; py < size; py += 1) {
    const gyf = (py / size) * grid;
    const cy = Math.floor(gyf);
    for (let px = 0; px < size; px += 1) {
      const gxf = (px / size) * grid;
      const cx = Math.floor(gxf);

      let d1 = 99;
      let d2 = 99;

      for (let oy = -1; oy <= 1; oy += 1) {
        const ny = (cy + oy + grid) % grid;
        const wrapY = cy + oy - ny;
        for (let ox = -1; ox <= 1; ox += 1) {
          const nx = (cx + ox + grid) % grid;
          const wrapX = cx + ox - nx;
          const pt = cellPts[ny * grid + nx];
          const dx = pt.x + wrapX - gxf;
          const dy = pt.y + wrapY - gyf;
          const d = Math.hypot(dx, dy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }

      const edge = d2 - d1;
      // Crisp bright caustic mesh ridge + soft optical bloom halo
      const core = Math.pow(clamp(1 - edge / 0.19, 0, 1), 2.4);
      const bloom = Math.pow(clamp(1 - edge / 0.46, 0, 1), 2.0) * 0.34;
      const v = clamp(core * 1.15 + bloom, 0, 1);

      const idx = (py * size + px) * 4;
      data[idx] = Math.round(lerp(195, 255, core));
      data[idx + 1] = Math.round(lerp(244, 255, core));
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(v * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates a silky, feathered Gaussian volumetric sunbeam sprite (zero hard geometric edges!).
 */
function buildFeatheredGodRaySprite(w = 128, h = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(w, h);
  const data = img.data;

  for (let py = 0; py < h; py += 1) {
    const ty = py / (h - 1);
    const verticalEnvelope = Math.sin(clamp(ty * 4.8, 0, Math.PI * 0.5)) * Math.pow(1 - ty, 1.45);

    for (let px = 0; px < w; px += 1) {
      const tx = (px / (w - 1)) * 2 - 1;
      const spread = 0.36 + ty * 0.52;
      const dist = tx / spread;
      const gaussian = Math.exp(-dist * dist * 3.2);

      // Subtle multi-filament shafts from overhead wavelets focusing light
      const subFilaments =
        0.68 +
        0.2 * Math.cos(tx * 12.0 + ty * 1.2) +
        0.12 * Math.cos(tx * 23.0 - ty * 2.0);

      const alpha = clamp(gaussian * subFilaments * verticalEnvelope, 0, 1);
      const idx = (py * w + px) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates physically-shaded oblate air bubble sprites with crisp specular highlight
 * and lower refractive bounce crescent.
 */
function buildBubbleSprite(size: number, panicTint = false): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const cx = size * 0.5;
  const cy = size * 0.5;
  const rx = size * 0.41;
  const ry = size * 0.36;

  ctx.save();
  ctx.translate(cx, cy);

  const bodyGrad = ctx.createRadialGradient(-rx * 0.25, -ry * 0.25, rx * 0.08, 0, 0, rx);
  if (panicTint) {
    bodyGrad.addColorStop(0, 'rgba(255, 241, 242, 0.08)');
    bodyGrad.addColorStop(0.68, 'rgba(254, 205, 211, 0.09)');
    bodyGrad.addColorStop(0.9, 'rgba(254, 205, 211, 0.46)');
    bodyGrad.addColorStop(1, 'rgba(251, 113, 133, 0.22)');
  } else {
    bodyGrad.addColorStop(0, 'rgba(230, 248, 255, 0.04)');
    bodyGrad.addColorStop(0.62, 'rgba(180, 232, 252, 0.07)');
    bodyGrad.addColorStop(0.87, 'rgba(186, 234, 255, 0.44)');
    bodyGrad.addColorStop(0.96, 'rgba(224, 246, 255, 0.62)');
    bodyGrad.addColorStop(1, 'rgba(12, 42, 68, 0.22)');
  }

  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = panicTint ? 'rgba(254, 205, 211, 0.42)' : 'rgba(206, 242, 255, 0.38)';
  ctx.lineWidth = Math.max(0.8, size * 0.025);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = panicTint ? 'rgba(255, 228, 230, 0.48)' : 'rgba(165, 243, 252, 0.52)';
  ctx.lineWidth = Math.max(1.0, size * 0.055);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(0, 0, rx * 0.78, ry * 0.76, 0, 0.25, Math.PI * 0.68);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.beginPath();
  ctx.ellipse(-rx * 0.34, -ry * 0.34, rx * 0.24, ry * 0.14, -0.55, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.beginPath();
  ctx.arc(rx * 0.28, ry * 0.26, Math.max(0.8, rx * 0.08), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return canvas;
}

/** Generates a soft depth-of-field bokeh mote sprite for suspended underwater particulates. */
function buildBokehSprite(size = 28): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const r = size * 0.5;
  const g = ctx.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, 'rgba(232, 248, 255, 0.9)');
  g.addColorStop(0.35, 'rgba(186, 235, 252, 0.4)');
  g.addColorStop(0.75, 'rgba(125, 211, 252, 0.08)');
  g.addColorStop(1, 'rgba(125, 211, 252, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

/** Pre-bakes a soft radial contact-shadow sprite reused for seabed fish shadows & anemones (0 GC/frame). */
function buildSoftShadowSprite(w = 64, h = 24): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(1, h / w);
  const r = w * 0.5;
  const g = ctx.createRadialGradient(0, 0, r * 0.08, 0, 0, r);
  g.addColorStop(0, 'rgba(1, 10, 20, 1)');
  g.addColorStop(0.55, 'rgba(1, 10, 20, 0.48)');
  g.addColorStop(1, 'rgba(1, 10, 20, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return canvas;
}

/** Pre-bakes a delicate organic Gorgonian sea fan sprite so it can gently sway at 60fps. */
function buildSeaFanSprite(
  seed: number,
  stemColor: string,
  polypColor: string,
  highlightColor: string,
): HTMLCanvasElement {
  const w = 132;
  const h = 132;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const rng = createRng(seed);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawBranch = (
    x: number,
    y: number,
    angle: number,
    len: number,
    thickness: number,
    depth: number,
  ) => {
    if (depth <= 0 || len < 4) return;
    const ctrlAngle = angle + (rng() - 0.5) * 0.35;
    const mx = x + Math.cos(ctrlAngle) * len * 0.52;
    const my = y + Math.sin(ctrlAngle) * len * 0.52;
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;

    ctx.strokeStyle = depth > 2 ? stemColor : polypColor;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();

    if (depth <= 2) {
      ctx.strokeStyle = highlightColor;
      ctx.lineWidth = Math.max(0.6, thickness * 0.45);
      ctx.beginPath();
      ctx.moveTo(x, y - 0.6);
      ctx.quadraticCurveTo(mx, my - 0.6, ex, ey - 0.6);
      ctx.stroke();
    }

    const splits = depth >= 4 ? 3 : 2;
    for (let s = 0; s < splits; s += 1) {
      const spread = splits === 3 ? (s - 1) * 0.44 : s === 0 ? -0.34 : 0.34;
      const nextAngle = angle + spread + (rng() - 0.5) * 0.18;
      drawBranch(
        ex,
        ey,
        nextAngle,
        len * (0.66 + rng() * 0.14),
        Math.max(0.75, thickness * 0.64),
        depth - 1,
      );
    }
    if (depth === 2 || depth === 3) {
      const side = rng() > 0.5 ? 1 : -1;
      drawBranch(
        mx,
        my,
        angle + side * (0.62 + rng() * 0.25),
        len * 0.52,
        Math.max(0.7, thickness * 0.55),
        depth - 2,
      );
    }
  };

  drawBranch(w * 0.5, h - 6, -Math.PI / 2 + (rng() - 0.5) * 0.1, 24, 3.6, 5);
  return canvas;
}

/**
 * Draws a photographic, normal-mapped limestone/basalt rock formation with organic eroded silhouette,
 * real geological bump relief (via procedural rock texture), soft moss/coralline turf, and grounded
 * ambient occlusion shadow. Zero vector wireframe outlines or cartoon stripes!
 */
function drawPhotorealRock(
  ctx: CanvasRenderingContext2D,
  points: Array<{ x: number; y: number }>,
  rockTile: HTMLCanvasElement,
  litColor: string,
  midColor: string,
  deepColor: string,
  lightMode: boolean,
  seed: number,
  options?: {
    withAlgae?: boolean;
    withContactShadow?: boolean;
    topSheenRgb?: [number, number, number];
    topSheenAlpha?: number;
    textureAlpha?: number;
  },
): void {
  if (points.length < 3) return;
  const rng = createRng(seed);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  // Soft ambient-occlusion shadow grounding the boulder into the coral sand
  if (options?.withContactShadow) {
    ctx.save();
    const cx = (minX + maxX) * 0.5;
    const rx = (maxX - minX) * 0.56;
    const shadowGrad = ctx.createRadialGradient(cx, maxY - 3, rx * 0.12, cx, maxY - 3, rx);
    shadowGrad.addColorStop(0, lightMode ? 'rgba(8, 34, 52, 0.36)' : 'rgba(1, 7, 16, 0.66)');
    shadowGrad.addColorStop(0.65, lightMode ? 'rgba(8, 34, 52, 0.14)' : 'rgba(1, 7, 16, 0.28)');
    shadowGrad.addColorStop(1, 'rgba(1, 7, 16, 0)');
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.ellipse(cx, maxY - 3, rx, Math.max(9, (maxY - minY) * 0.18), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const traceSmoothRock = () => {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.closePath();
  };

  ctx.save();
  traceSmoothRock();

  // Base directional 3D volume gradient (lit from overhead-left sun)
  const baseGrad = ctx.createLinearGradient(
    minX + (maxX - minX) * 0.25,
    minY,
    minX + (maxX - minX) * 0.7,
    maxY,
  );
  baseGrad.addColorStop(0, litColor);
  baseGrad.addColorStop(0.38, midColor);
  baseGrad.addColorStop(1, deepColor);
  ctx.fillStyle = baseGrad;
  ctx.fill();

  ctx.clip();

  // Composite real hillshaded limestone relief texture (3D pores, ledges, fractures)
  const pattern = ctx.createPattern(rockTile, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = options?.textureAlpha ?? (lightMode ? 0.52 : 0.64);
    ctx.translate(seed * 17, seed * 11);
    ctx.fillStyle = pattern;
    ctx.fillRect(minX - seed * 17 - 16, minY - seed * 11 - 16, maxX - minX + 32, maxY - minY + 32);
    ctx.restore();
  }

  // Soft overhead water-scattered directional illumination on top crown
  if (options?.topSheenRgb && (options.topSheenAlpha ?? 0) > 0) {
    const sheen = ctx.createLinearGradient(0, minY, 0, minY + (maxY - minY) * 0.42);
    sheen.addColorStop(0, rgba(options.topSheenRgb, options.topSheenAlpha ?? 0.2));
    sheen.addColorStop(1, rgba(options.topSheenRgb, 0));
    ctx.fillStyle = sheen;
    ctx.fillRect(minX - 4, minY - 4, maxX - minX + 8, (maxY - minY) * 0.46);
  }

  // Soft bottom ambient occlusion darkening where rock meets sand/deep shadow
  const aoGrad = ctx.createLinearGradient(0, minY + (maxY - minY) * 0.55, 0, maxY);
  aoGrad.addColorStop(0, 'rgba(1, 8, 18, 0)');
  aoGrad.addColorStop(1, lightMode ? 'rgba(6, 26, 42, 0.42)' : 'rgba(1, 6, 14, 0.65)');
  ctx.fillStyle = aoGrad;
  ctx.fillRect(minX - 4, minY + (maxY - minY) * 0.5, maxX - minX + 8, (maxY - minY) * 0.55);

  // Soft natural encrusting coralline algae & olive sea-moss blooms
  if (options?.withAlgae) {
    const patchCount = 6;
    for (let a = 0; a < patchCount; a += 1) {
      const ax = lerp(minX + 14, maxX - 14, rng());
      const ay = lerp(minY + 6, minY + (maxY - minY) * 0.48, rng());
      const ar = 10 + rng() * 20;
      const ag = ctx.createRadialGradient(ax, ay, 1, ax, ay, ar);
      if (a % 2 === 0) {
        ag.addColorStop(0, lightMode ? 'rgba(42, 118, 96, 0.28)' : 'rgba(20, 88, 78, 0.34)');
        ag.addColorStop(1, 'rgba(20, 88, 78, 0)');
      } else {
        ag.addColorStop(0, lightMode ? 'rgba(138, 74, 108, 0.22)' : 'rgba(104, 48, 86, 0.24)');
        ag.addColorStop(1, 'rgba(104, 48, 86, 0)');
      }
      ctx.fillStyle = ag;
      ctx.beginPath();
      ctx.ellipse(ax, ay, ar, ar * 0.52, (rng() - 0.5) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/** Draws an organically shaded Acropora staghorn coral colony grounded with subtle shadow. */
function drawRealisticStaghornCoral(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  scale: number,
  shadowColor: string,
  bodyColor: string,
  tipHighlight: string,
  seed: number,
): void {
  const rng = createRng(seed);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Subtle grounded shadow at coral base
  const baseShadow = ctx.createRadialGradient(baseX, baseY + 2, 2, baseX, baseY + 2, 18 * scale);
  baseShadow.addColorStop(0, 'rgba(2, 10, 20, 0.44)');
  baseShadow.addColorStop(1, 'rgba(2, 10, 20, 0)');
  ctx.fillStyle = baseShadow;
  ctx.beginPath();
  ctx.ellipse(baseX, baseY + 2, 18 * scale, 6 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  const branch = (
    x: number,
    y: number,
    angle: number,
    length: number,
    radius: number,
    depth: number,
  ) => {
    if (depth <= 0 || length < 4) return;
    const bend = (rng() - 0.5) * 0.34;
    const mx = x + Math.cos(angle + bend) * length * 0.52;
    const my = y + Math.sin(angle + bend) * length * 0.52;
    const ex = x + Math.cos(angle) * length;
    const ey = y + Math.sin(angle) * length;

    ctx.strokeStyle = shadowColor;
    ctx.lineWidth = radius * 2.1;
    ctx.beginPath();
    ctx.moveTo(x, y + 1.2);
    ctx.quadraticCurveTo(mx, my + 1.2, ex, ey + 1.2);
    ctx.stroke();

    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = radius * 1.72;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();

    ctx.strokeStyle = tipHighlight;
    ctx.globalAlpha = depth === 1 ? 0.52 : 0.2;
    ctx.lineWidth = Math.max(0.7, radius * 0.58);
    ctx.beginPath();
    ctx.moveTo(x - 0.5, y - 0.8);
    ctx.quadraticCurveTo(mx - 0.5, my - 0.8, ex, ey - 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (depth === 1) {
      ctx.fillStyle = tipHighlight;
      ctx.globalAlpha = 0.62;
      ctx.beginPath();
      ctx.ellipse(ex, ey, radius * 0.95, radius * 0.78, angle, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    const leftAngle = angle - (0.36 + rng() * 0.28);
    const rightAngle = angle + (0.32 + rng() * 0.28);
    branch(ex, ey, leftAngle, length * (0.64 + rng() * 0.14), radius * 0.68, depth - 1);
    branch(ex, ey, rightAngle, length * (0.6 + rng() * 0.16), radius * 0.66, depth - 1);
    if (depth === 3 && rng() > 0.42) {
      branch(
        mx,
        my,
        angle + (rng() > 0.5 ? 0.55 : -0.55),
        length * 0.62,
        radius * 0.6,
        depth - 2,
      );
    }
  };

  branch(baseX - 7 * scale, baseY, -Math.PI / 2 - 0.28, 22 * scale, 3.5 * scale, 4);
  branch(baseX + 2 * scale, baseY + 2 * scale, -Math.PI / 2 + 0.08, 28 * scale, 4.0 * scale, 4);
  branch(baseX + 10 * scale, baseY + 1 * scale, -Math.PI / 2 + 0.36, 19 * scale, 3.0 * scale, 3);
  ctx.restore();
}

/** Draws layered horizontal Table / Plate Coral (`Acropora hyacinthus`) shelves. */
function drawTableCoral(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  topColor: string,
  underColor: string,
  rimColor: string,
  seed: number,
): void {
  const rng = createRng(seed);
  ctx.save();

  // Contact shadow beneath table coral
  const sh = ctx.createRadialGradient(cx, cy + 10, 4, cx, cy + 10, width * 0.52);
  sh.addColorStop(0, 'rgba(2, 10, 20, 0.45)');
  sh.addColorStop(1, 'rgba(2, 10, 20, 0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 10, width * 0.52, width * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = underColor;
  ctx.beginPath();
  ctx.moveTo(cx - width * 0.12, cy + 12);
  ctx.lineTo(cx - width * 0.07, cy - 8);
  ctx.lineTo(cx + width * 0.08, cy - 8);
  ctx.lineTo(cx + width * 0.14, cy + 12);
  ctx.closePath();
  ctx.fill();

  const tiers = [
    { dx: -width * 0.14, dy: -6, rx: width * 0.44, ry: width * 0.11 },
    { dx: width * 0.18, dy: -13, rx: width * 0.36, ry: width * 0.095 },
    { dx: -width * 0.02, dy: -20, rx: width * 0.5, ry: width * 0.115 },
  ];

  for (const tier of tiers) {
    const tx = cx + tier.dx;
    const ty = cy + tier.dy;
    ctx.fillStyle = underColor;
    ctx.beginPath();
    ctx.ellipse(tx, ty + 3.2, tier.rx * 0.96, tier.ry * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();

    const g = ctx.createLinearGradient(tx, ty - tier.ry, tx, ty + tier.ry);
    g.addColorStop(0, rimColor);
    g.addColorStop(0.45, topColor);
    g.addColorStop(1, underColor);
    ctx.fillStyle = g;
    ctx.beginPath();
    const steps = 22;
    for (let i = 0; i <= steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const wobble = 1 + Math.sin(a * 6 + seed) * 0.07 + (rng() - 0.5) * 0.04;
      const px = tx + Math.cos(a) * tier.rx * wobble;
      const py = ty + Math.sin(a) * tier.ry * wobble;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Draws a domed Brain Coral boulder with meandering grooved surface channels. */
function drawBrainCoral(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  topColor: string,
  grooveColor: string,
  seed: number,
): void {
  const rng = createRng(seed);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, radius, radius * 0.72, 0, Math.PI, 0);
  ctx.quadraticCurveTo(cx, cy + radius * 0.22, cx - radius, cy);
  ctx.closePath();

  const g = ctx.createRadialGradient(
    cx - radius * 0.22,
    cy - radius * 0.45,
    radius * 0.1,
    cx,
    cy,
    radius * 1.15,
  );
  g.addColorStop(0, topColor);
  g.addColorStop(0.7, grooveColor);
  g.addColorStop(1, 'rgba(3, 14, 26, 0.92)');
  ctx.fillStyle = g;
  ctx.fill();

  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = Math.max(1.1, radius * 0.065);
  ctx.lineCap = 'round';
  for (let row = 0; row < 5; row += 1) {
    const ry = cy - radius * (0.58 - row * 0.13);
    ctx.beginPath();
    for (let s = 0; s <= 10; s += 1) {
      const sx = cx - radius * 0.92 + (s / 10) * radius * 1.84;
      const sy = ry + Math.sin(s * 1.55 + row * 1.8 + seed) * (radius * 0.085);
      if (s === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(2, 12, 22, 0.34)';
  ctx.lineWidth = Math.max(1.0, radius * 0.05);
  for (let row = 0; row < 4; row += 1) {
    const ry = cy - radius * (0.52 - row * 0.13) + (rng() - 0.5) * 1.5;
    ctx.beginPath();
    for (let s = 0; s <= 10; s += 1) {
      const sx = cx - radius * 0.88 + (s / 10) * radius * 1.76;
      const sy = ry + Math.sin(s * 1.55 + row * 1.8 + seed) * (radius * 0.085);
      if (s === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws naturally textured, softly shaded deep-reef Tube Sponges rooted into rock crevices. */
function drawTubeSpongeCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  bodyColor: string,
  highlightColor: string,
  rimColor: string,
  seed: number,
): void {
  const rng = createRng(seed);
  ctx.save();

  // Soft crevice shadow rooting sponges to rock
  const rootSh = ctx.createRadialGradient(cx, cy + 2, 2, cx, cy + 2, 22 * scale);
  rootSh.addColorStop(0, 'rgba(2, 10, 20, 0.52)');
  rootSh.addColorStop(1, 'rgba(2, 10, 20, 0)');
  ctx.fillStyle = rootSh;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, 22 * scale, 7 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  const tubes = [
    { dx: -11 * scale, h: 25 * scale, w: 6.2 * scale, tilt: -0.26 },
    { dx: -3 * scale, h: 35 * scale, w: 7.4 * scale, tilt: -0.08 },
    { dx: 6 * scale, h: 29 * scale, w: 6.6 * scale, tilt: 0.14 },
    { dx: 13 * scale, h: 19 * scale, w: 5.2 * scale, tilt: 0.3 },
  ];

  for (const t of tubes) {
    ctx.save();
    ctx.translate(cx + t.dx, cy);
    ctx.rotate(t.tilt + (rng() - 0.5) * 0.05);

    const g = ctx.createLinearGradient(-t.w, -t.h, t.w, 2);
    g.addColorStop(0, highlightColor);
    g.addColorStop(0.48, bodyColor);
    g.addColorStop(1, 'rgba(4, 14, 26, 0.86)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-t.w * 0.6, 2);
    ctx.bezierCurveTo(-t.w * 1.08, -t.h * 0.35, -t.w * 0.94, -t.h * 0.72, -t.w * 0.72, -t.h);
    ctx.lineTo(t.w * 0.72, -t.h);
    ctx.bezierCurveTo(t.w * 0.94, -t.h * 0.72, t.w * 1.08, -t.h * 0.35, t.w * 0.6, 2);
    ctx.closePath();
    ctx.fill();

    // Subtle porous sponge surface speckles
    ctx.fillStyle = 'rgba(2, 10, 20, 0.16)';
    for (let p = 0; p < 5; p += 1) {
      ctx.beginPath();
      ctx.arc((rng() - 0.5) * t.w * 1.1, -rng() * t.h * 0.82, 0.9 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Softly shaded recessed hollow mouth (not a stark black circle)
    const mouthGrad = ctx.createRadialGradient(0, -t.h + 1, 0.5, 0, -t.h, t.w * 0.7);
    mouthGrad.addColorStop(0, 'rgba(2, 10, 20, 0.74)');
    mouthGrad.addColorStop(1, 'rgba(12, 26, 40, 0.32)');
    ctx.fillStyle = mouthGrad;
    ctx.beginPath();
    ctx.ellipse(0, -t.h, t.w * 0.64, t.w * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = rimColor;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = Math.max(0.8, 1.1 * scale);
    ctx.beginPath();
    ctx.ellipse(0, -t.h, t.w * 0.7, t.w * 0.25, 0, Math.PI * 0.95, Math.PI * 2.05);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Draws realistic Giant Kelp (`Macrocystis`) with sinuous stalks, alternating wavy leaf blades
 * (fronds), and tiny pneumatocysts (gas bladders) moving smoothly with a traveling ocean surge.
 */
function drawRealisticKelpStand(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  height: number,
  stalkCount: number,
  timeSec: number,
  phaseSeed: number,
  layer: 'bg' | 'fg',
  lightMode: boolean,
  level: number,
): void {
  const isDeep = level >= 4;
  const stemColor =
    layer === 'bg'
      ? lightMode
        ? 'rgba(14, 92, 98, 0.36)'
        : 'rgba(8, 52, 62, 0.54)'
      : lightMode
        ? 'rgba(20, 98, 74, 0.84)'
        : isDeep
          ? 'rgba(14, 72, 82, 0.84)'
          : 'rgba(16, 86, 68, 0.88)';
  const bladeLit =
    layer === 'bg'
      ? lightMode
        ? 'rgba(28, 128, 122, 0.32)'
        : 'rgba(16, 80, 84, 0.42)'
      : lightMode
        ? 'rgba(54, 168, 118, 0.76)'
        : isDeep
          ? 'rgba(32, 138, 144, 0.64)'
          : 'rgba(42, 146, 108, 0.72)';
  const bladeShade =
    layer === 'bg'
      ? 'rgba(6, 38, 46, 0.32)'
      : lightMode
        ? 'rgba(14, 84, 64, 0.7)'
        : 'rgba(7, 48, 46, 0.8)';

  ctx.save();
  for (let i = 0; i < stalkCount; i += 1) {
    const spread = stalkCount > 1 ? (i / (stalkCount - 1) - 0.5) * 26 : 0;
    const stalkH = height * (0.72 + ((i * 37 + Math.round(phaseSeed * 10)) % 10) * 0.036);
    const sx0 = baseX + spread;
    const segs = 9;
    const swayAmp = (layer === 'bg' ? 10 : 15) * (0.8 + (i % 3) * 0.14);

    const pts: Array<{ x: number; y: number }> = [];
    for (let s = 0; s <= segs; s += 1) {
      const t = s / segs;
      const surge =
        Math.sin(timeSec * 0.92 + phaseSeed + i * 0.9 - t * 2.6) * swayAmp * t * t +
        Math.cos(timeSec * 0.5 + i * 1.4 - t * 1.4) * swayAmp * 0.35 * t;
      pts.push({
        x: sx0 + surge,
        y: baseY - stalkH * t,
      });
    }

    ctx.strokeStyle = stemColor;
    ctx.lineWidth = layer === 'bg' ? 1.7 : 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let s = 1; s < pts.length; s += 1) {
      const prev = pts[s - 1];
      const curr = pts[s];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
    }
    ctx.lineTo(pts[segs].x, pts[segs].y);
    ctx.stroke();

    const bladeCount = layer === 'bg' ? 5 : 7;
    for (let b = 1; b <= bladeCount; b += 1) {
      const t = 0.14 + (b / (bladeCount + 0.5)) * 0.82;
      const idxF = t * segs;
      const idx0 = Math.min(segs - 1, Math.floor(idxF));
      const frac = idxF - idx0;
      const bx = lerp(pts[idx0].x, pts[idx0 + 1].x, frac);
      const by = lerp(pts[idx0].y, pts[idx0 + 1].y, frac);

      const side = (b + i) % 2 === 0 ? 1 : -1;
      const flutter = Math.sin(timeSec * 1.65 + phaseSeed + b * 1.2 + i) * 0.18;
      const bladeLen = (layer === 'bg' ? 17 : 23) * (1.12 - t * 0.48);
      const bladeW = bladeLen * 0.25;
      const angle = -Math.PI * 0.5 + side * (0.68 + flutter);

      const tipX = bx + Math.cos(angle) * bladeLen;
      const tipY = by + Math.sin(angle) * bladeLen;
      const perpX = -Math.sin(angle);
      const perpY = Math.cos(angle);
      const midX = (bx + tipX) * 0.5;
      const midY = (by + tipY) * 0.5;

      if (layer === 'fg') {
        ctx.fillStyle = bladeLit;
        ctx.beginPath();
        ctx.arc(bx + Math.cos(angle) * 2.2, by + Math.sin(angle) * 2.2, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = side > 0 ? bladeLit : bladeShade;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(midX + perpX * bladeW, midY + perpY * bladeW, tipX, tipY);
      ctx.quadraticCurveTo(midX - perpX * bladeW * 0.75, midY - perpY * bladeW * 0.75, bx, by);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Draws a natural organic Sea Anemone nestled into a reef crevice with irregular, softly-tapered
 * translucent tentacles (no symmetrical spokes or polka-dot circles).
 */
export function drawRealisticAnemone(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  timeSec: number,
  baseColor: string,
  tentacleColor: string,
  tipColor: string,
  bioGlow = false,
  shadowSprite?: HTMLCanvasElement,
): void {
  ctx.save();

  // Recessed shadow grounding the anemone into the reef stone (uses pre-baked sprite when supplied = 0 GC!)
  if (shadowSprite) {
    ctx.globalAlpha = 0.56;
    ctx.drawImage(
      shadowSprite,
      cx - 22 * scale,
      cy + 3 * scale - 8 * scale,
      44 * scale,
      16 * scale,
    );
    ctx.globalAlpha = 1;
  } else {
    const shadow = ctx.createRadialGradient(cx, cy + 3 * scale, 2, cx, cy + 3 * scale, 22 * scale);
    shadow.addColorStop(0, 'rgba(2, 10, 20, 0.54)');
    shadow.addColorStop(1, 'rgba(2, 10, 20, 0)');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3 * scale, 22 * scale, 8 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fleshy pedal base
  ctx.fillStyle = baseColor;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1.5 * scale, 14.2 * scale, 6.0 * scale, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();

  // Single shared vertical gradient across all 26 tentacles (replaces 26 createLinearGradient calls/frame!)
  const sharedGrad = ctx.createLinearGradient(cx, cy + 2 * scale, cx, cy - 30 * scale);
  sharedGrad.addColorStop(0, baseColor);
  sharedGrad.addColorStop(0.55, tentacleColor);
  sharedGrad.addColorStop(1, tipColor);

  // Irregular organic tentacle clusters (2 overlapping depth rows with natural S-curves)
  const layers = [
    { count: 12, heightMult: 1.05, alpha: 0.44, phaseOff: 1.7, widthMult: 0.82 },
    { count: 14, heightMult: 0.9, alpha: 0.82, phaseOff: 0.0, widthMult: 0.96 },
  ];

  for (const row of layers) {
    ctx.globalAlpha = row.alpha;
    ctx.fillStyle = sharedGrad;
    ctx.beginPath();
    const glowTips: Array<{ x: number; y: number }> | null = bioGlow ? [] : null;

    for (let i = 0; i < row.count; i += 1) {
      const jitter = Math.sin(i * 4.7 + cx * 0.13 + row.phaseOff) * 0.06;
      const frac = clamp(i / (row.count - 1) - 0.5 + jitter, -0.55, 0.55);
      const lenNoise = 0.78 + ((Math.sin(i * 3.1 + row.phaseOff) + 1) * 0.5) * 0.44;
      const surge =
        Math.sin(timeSec * 1.38 + i * 0.58 + cx * 0.015 + row.phaseOff) * 8.5 * scale +
        Math.cos(timeSec * 0.82 + i * 1.15) * 3.0 * scale;
      const len = (17 + Math.cos(frac * Math.PI * 0.95) * 10) * lenNoise * scale * row.heightMult;

      const bx = cx + frac * 22 * scale;
      const by = cy;
      const ctrlX = bx + frac * 14 * scale + surge * 0.42;
      const ctrlY = by - len * 0.62;
      const tipX = bx + frac * 24 * scale + surge;
      const tipY = by - len;

      const wBase = 2.6 * scale * row.widthMult;
      const dx = tipX - bx;
      const dy = tipY - by;
      const d = Math.hypot(dx, dy) || 1;
      const nx = -dy / d;
      const ny = dx / d;

      ctx.moveTo(bx - nx * wBase, by - ny * wBase);
      ctx.quadraticCurveTo(
        ctrlX - nx * wBase * 0.52,
        ctrlY - ny * wBase * 0.52,
        tipX,
        tipY,
      );
      ctx.quadraticCurveTo(
        ctrlX + nx * wBase * 0.52,
        ctrlY + ny * wBase * 0.52,
        bx + nx * wBase,
        by + ny * wBase,
      );
      ctx.closePath();

      if (glowTips) glowTips.push({ x: tipX, y: tipY });
    }
    ctx.fill();

    if (glowTips && glowTips.length > 0) {
      ctx.globalAlpha = row.alpha * 0.22;
      ctx.fillStyle = tipColor;
      ctx.beginPath();
      const glowR = 3.8 * scale;
      for (let g = 0; g < glowTips.length; g += 1) {
        const pt = glowTips[g];
        ctx.moveTo(pt.x + glowR, pt.y);
        ctx.arc(pt.x, pt.y, glowR, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }

  ctx.restore();
}

function copyCanvas(src: HTMLCanvasElement, dst: HTMLCanvasElement): void {
  if (src.width <= 0 || src.height <= 0) return;
  if (dst.width !== src.width || dst.height !== src.height) {
    dst.width = src.width;
    dst.height = src.height;
  }
  const dCtx = dst.getContext('2d');
  if (!dCtx) return;
  dCtx.clearRect(0, 0, dst.width, dst.height);
  dCtx.drawImage(src, 0, 0);
}

/**
 * Full-featured, locked-60fps Realistic Blue Hole Underwater Environment Renderer.
 *
 * Pre-bakes hillshaded procedural limestone & rippled coral-sand textures, multi-plane eroded
 * Blue Hole canyon walls, organic reef colonies, tileable Voronoi caustics, feathered volumetric
 * god rays, physically-shaded bubble & sea-fan sprites, smooth depth-level crossfades, plus
 * lightweight zero-GC per-frame animation.
 */
export class BlueHoleEnvironmentRenderer {
  private readonly rockTile: HTMLCanvasElement;
  private readonly sandTile: HTMLCanvasElement;
  private readonly causticTile: HTMLCanvasElement;
  private readonly godRaySprite: HTMLCanvasElement;
  private readonly bokehSprite: HTMLCanvasElement;
  private readonly shadowSprite: HTMLCanvasElement;
  private readonly bubbleSprites: HTMLCanvasElement[];
  private readonly panicBubbleSprite: HTMLCanvasElement;
  private readonly seaFanSprites: HTMLCanvasElement[];

  private readonly backdropCache: HTMLCanvasElement;
  private readonly seabedCache: HTMLCanvasElement;
  private readonly foregroundCache: HTMLCanvasElement;
  private readonly prevBackdropCache: HTMLCanvasElement;
  private readonly prevSeabedCache: HTMLCanvasElement;
  private readonly prevForegroundCache: HTMLCanvasElement;
  private readonly causticScratch: HTMLCanvasElement;

  private cacheKey = '';
  private lastGeometryKey = '';
  private lastBakedLevel = -1;
  private levelTransition = 1;
  private pendingDiveBubbles = false;
  private lastCausticUpdateSec = -999;
  private lastCausticKey = '';
  private seabedTopY = 0;
  private seabedCssH = 1;
  private fgTopY = 0;
  private fgCssH = 1;

  private readonly distantShoals: DistantShoal[];
  private readonly marineSnow: MarineSnowMote[];
  private readonly seaFans: SeaFanInstance[];
  private readonly kelpStands: KelpStand[];
  private readonly bubbleVents: BubbleVent[];
  private readonly hydroPlumes: HydroPlume[];
  private ventAccum = 0;

  constructor() {
    this.rockTile = buildProceduralRockTexture(192);
    this.sandTile = buildProceduralSandTexture(192);
    this.causticTile = buildVoronoiCausticTile(192);
    this.godRaySprite = buildFeatheredGodRaySprite(128, 256);
    this.bokehSprite = buildBokehSprite(28);
    this.shadowSprite = buildSoftShadowSprite(64, 24);
    this.bubbleSprites = [
      buildBubbleSprite(16, false),
      buildBubbleSprite(28, false),
      buildBubbleSprite(44, false),
    ];
    this.panicBubbleSprite = buildBubbleSprite(28, true);

    this.seaFanSprites = [
      buildSeaFanSprite(101, 'rgba(132, 46, 66, 0.88)', 'rgba(186, 82, 104, 0.78)', 'rgba(244, 174, 188, 0.32)'),
      buildSeaFanSprite(202, 'rgba(138, 86, 36, 0.86)', 'rgba(196, 136, 62, 0.76)', 'rgba(246, 212, 148, 0.3)'),
      buildSeaFanSprite(303, 'rgba(92, 54, 126, 0.85)', 'rgba(146, 98, 186, 0.74)', 'rgba(214, 186, 242, 0.28)'),
    ];

    this.backdropCache = document.createElement('canvas');
    this.seabedCache = document.createElement('canvas');
    this.foregroundCache = document.createElement('canvas');
    this.prevBackdropCache = document.createElement('canvas');
    this.prevSeabedCache = document.createElement('canvas');
    this.prevForegroundCache = document.createElement('canvas');
    this.causticScratch = document.createElement('canvas');

    const rng = createRng(90210);

    this.distantShoals = [
      { cx: 0.24, cy: 0.34, vx: 0.0085, depth: 0.22, count: 11, seed: 1.1, offsets: [] },
      { cx: 0.76, cy: 0.44, vx: -0.0072, depth: 0.32, count: 9, seed: 3.4, offsets: [] },
      { cx: 0.52, cy: 0.24, vx: 0.0056, depth: 0.16, count: 13, seed: 5.7, offsets: [] },
    ];
    for (const shoal of this.distantShoals) {
      for (let i = 0; i < shoal.count; i += 1) {
        shoal.offsets.push({
          dx: (rng() - 0.5) * 92,
          dy: (rng() - 0.5) * 28,
          scale: 0.75 + rng() * 0.55,
          phase: rng() * Math.PI * 2,
        });
      }
    }

    this.marineSnow = Array.from({ length: 82 }, (_, idx) => {
      const z = idx < 10 ? 0.82 + rng() * 0.18 : 0.12 + rng() * 0.68;
      return {
        x: rng(),
        y: 0.03 + rng() * 0.88,
        z,
        vx: (0.003 + rng() * 0.006) * (0.4 + z * 0.8),
        vy: -0.0012 + (rng() - 0.5) * 0.003,
        size: z > 0.82 ? 5.5 + rng() * 6.5 : 0.65 + rng() * 1.4,
        seed: rng() * Math.PI * 2,
        bio: idx % 6 === 0,
      };
    });

    this.seaFans = [
      { nx: 0.145, nyOffset: -6, scale: 0.68, spriteIdx: 0, phase: 0.4, tilt: -0.14 },
      { nx: 0.225, nyOffset: 2, scale: 0.52, spriteIdx: 1, phase: 2.1, tilt: 0.12 },
      { nx: 0.785, nyOffset: 3, scale: 0.56, spriteIdx: 2, phase: 1.5, tilt: -0.1 },
      { nx: 0.865, nyOffset: -5, scale: 0.72, spriteIdx: 0, phase: 3.4, tilt: 0.16 },
    ];

    this.kelpStands = [
      { nx: 0.055, heightRatio: 0.32, layer: 'bg', phase: 0.5, stalkCount: 3 },
      { nx: 0.125, heightRatio: 0.25, layer: 'bg', phase: 2.2, stalkCount: 2 },
      { nx: 0.865, heightRatio: 0.26, layer: 'bg', phase: 3.7, stalkCount: 2 },
      { nx: 0.942, heightRatio: 0.34, layer: 'bg', phase: 1.4, stalkCount: 3 },
      { nx: 0.025, heightRatio: 0.28, layer: 'fg', phase: 1.1, stalkCount: 3 },
      { nx: 0.095, heightRatio: 0.21, layer: 'fg', phase: 2.9, stalkCount: 2 },
      { nx: 0.905, heightRatio: 0.22, layer: 'fg', phase: 4.3, stalkCount: 2 },
      { nx: 0.972, heightRatio: 0.29, layer: 'fg', phase: 0.7, stalkCount: 3 },
    ];

    this.bubbleVents = [
      { nx: 0.115, nyOffset: -4, rate: 1.7, phase: 0.2 },
      { nx: 0.355, nyOffset: 8, rate: 0.9, phase: 1.9 },
      { nx: 0.885, nyOffset: -2, rate: 1.6, phase: 3.1 },
    ];

    this.hydroPlumes = [
      { nx: 0.355, phase: 0.4, intensity: 0.9 },
      { nx: 0.645, phase: 2.2, intensity: 0.75 },
    ];
  }

  public invalidateCaches(): void {
    this.cacheKey = '';
    this.lastCausticKey = '';
    this.levelTransition = 1;
  }

  private ensureCaches(
    w: number,
    h: number,
    dpr: number,
    level: number,
    lightMode: boolean,
  ): void {
    const geomKey = `${Math.round(w)}x${Math.round(h)}@${dpr.toFixed(2)}|M${lightMode ? 1 : 0}`;
    const nextKey = `${geomKey}|L${level}`;
    if (this.cacheKey === nextKey) return;

    // If only the depth level changed (same viewport & displayMode), snapshot previous caches for a smooth dive crossfade!
    if (this.cacheKey !== '' && this.lastGeometryKey === geomKey && this.lastBakedLevel !== level) {
      copyCanvas(this.backdropCache, this.prevBackdropCache);
      copyCanvas(this.seabedCache, this.prevSeabedCache);
      copyCanvas(this.foregroundCache, this.prevForegroundCache);
      this.levelTransition = 0;
      this.pendingDiveBubbles = true;
    } else {
      this.levelTransition = 1;
    }

    this.cacheKey = nextKey;
    this.lastGeometryKey = geomKey;
    this.lastBakedLevel = level;
    this.lastCausticKey = '';

    const biome = LEVEL_BIOMES[level] ?? LEVEL_BIOMES[1];
    this.bakeBackdropCache(w, h, dpr, level, lightMode, biome);
    this.bakeSeabedCache(w, h, dpr, level, lightMode, biome);
    this.bakeForegroundCache(w, h, dpr, level, lightMode, biome);
  }

  private bakeBackdropCache(
    w: number,
    h: number,
    dpr: number,
    level: number,
    lightMode: boolean,
    biome: BiomeEnvironmentPalette,
  ): void {
    const pxW = Math.max(1, Math.floor(w * dpr));
    const pxH = Math.max(1, Math.floor(h * dpr));
    this.backdropCache.width = pxW;
    this.backdropCache.height = pxH;
    const ctx = this.backdropCache.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 0) Base 4-stop Ocean Water Column Gradient (baked here so Lv.1->Lv.6 dive crossfade blends water smoothly!)
    const stops = lightMode ? biome.lightStops : biome.darkStops;
    const waterGrad = ctx.createLinearGradient(0, 0, 0, h);
    waterGrad.addColorStop(0, stops[0]);
    waterGrad.addColorStop(0.3, stops[1]);
    waterGrad.addColorStop(0.72, stops[2]);
    waterGrad.addColorStop(1, stops[3]);
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, 0, w, h);

    const hazeRgb = lightMode ? biome.hazeLight : biome.hazeDark;
    const rayRgb = lightMode ? biome.rayRgbLight : biome.rayRgbDark;

    // 1) Overhead Snell's Window Luminance Cone (slightly left-of-center sun source for natural depth)
    const snellGrad = ctx.createRadialGradient(
      w * 0.46,
      -h * 0.08,
      w * 0.04,
      w * 0.48,
      h * 0.14,
      Math.max(w * 0.66, h * 0.76),
    );
    const snellAlpha = (lightMode ? 0.36 : 0.24) * biome.sunlightIntensity;
    snellGrad.addColorStop(0, rgba(rayRgb, snellAlpha));
    snellGrad.addColorStop(0.45, rgba(rayRgb, snellAlpha * 0.34));
    snellGrad.addColorStop(1, rgba(rayRgb, 0));
    ctx.fillStyle = snellGrad;
    ctx.fillRect(0, 0, w, h);

    // 2) Far Eroded Blue Hole Sinkhole Canyon Drop-Off Walls (high-res organic limestone, NO vector outline!)
    const canyonWidthFactor = computeCanyonWidthFactor(w, h);
    const drawCanyonWall = (side: -1 | 1, depthLayer: 0 | 1) => {
      const isNear = depthLayer === 1;
      const wallWidth = w * (isNear ? 0.105 : 0.185) * canyonWidthFactor;
      const startX = side < 0 ? 0 : w;
      const innerSign = side < 0 ? 1 : -1;
      const seed = (side < 0 ? 17 : 53) + depthLayer * 31 + level * 7;

      const steps = 64;
      const pts: Array<{ x: number; y: number }> = [{ x: startX, y: -12 }];
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const y = t * h;
        // Organic sinkhole profile: gently receding near surface, natural rock ledges mid-depth, flaring reef slope at floor
        const profile =
          t < 0.16
            ? 0.22 + t * 2.2
            : t < 0.68
              ? 0.56 + (t - 0.16) * 0.32
              : 0.73 + Math.pow((t - 0.68) / 0.32, 1.45) * 0.92;
        const crag = organicWave(t * 8.2, seed) * 0.22 + Math.sin(t * 29 + seed) * 0.04;
        const x = startX + innerSign * wallWidth * Math.max(0.12, profile + crag);
        pts.push({ x, y });
      }
      pts.push({ x: startX, y: h + 12 });

      const wallAlpha = isNear
        ? lightMode
          ? 0.26
          : 0.48
        : lightMode
          ? 0.12
          : 0.24;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();

      // Horizontal + vertical water-haze attenuation gradient (fades smoothly into ocean mist, never sharp cutout!)
      const wallGrad = ctx.createLinearGradient(
        startX,
        0,
        startX + innerSign * wallWidth * 1.45,
        h * 0.35,
      );
      if (level === 5) {
        wallGrad.addColorStop(
          0,
          lightMode
            ? `rgba(48, 138, 168, ${(wallAlpha * 1.25).toFixed(3)})`
            : `rgba(18, 66, 98, ${(wallAlpha * 1.3).toFixed(3)})`,
        );
        wallGrad.addColorStop(
          0.65,
          lightMode
            ? `rgba(88, 178, 206, ${(wallAlpha * 0.72).toFixed(3)})`
            : `rgba(26, 86, 122, ${(wallAlpha * 0.7).toFixed(3)})`,
        );
        wallGrad.addColorStop(1, rgba(hazeRgb, 0.02));
      } else {
        wallGrad.addColorStop(
          0,
          lightMode
            ? `rgba(10, 56, 86, ${(wallAlpha * 1.3).toFixed(3)})`
            : `rgba(2, 14, 28, ${(wallAlpha * 1.35).toFixed(3)})`,
        );
        wallGrad.addColorStop(
          0.68,
          lightMode
            ? `rgba(16, 76, 112, ${(wallAlpha * 0.72).toFixed(3)})`
            : `rgba(5, 26, 46, ${(wallAlpha * 0.76).toFixed(3)})`,
        );
        wallGrad.addColorStop(1, rgba(hazeRgb, 0.04));
      }

      ctx.fillStyle = wallGrad;
      ctx.fill();

      // Clip hillshaded limestone texture softly inside nearer canyon wall
      if (isNear) {
        ctx.clip();
        const pat = ctx.createPattern(this.rockTile, 'repeat');
        if (pat) {
          ctx.globalCompositeOperation = 'overlay';
          ctx.globalAlpha = lightMode ? 0.22 : 0.28;
          ctx.fillStyle = pat;
          ctx.fillRect(0, 0, w, h);
        }
      }
      ctx.restore();
    };

    drawCanyonWall(-1, 0);
    drawCanyonWall(1, 0);
    drawCanyonWall(-1, 1);
    drawCanyonWall(1, 1);

    // 3) Far Misty Underwater Reef Horizon Ridges (NO crisp outline strokes — pure atmospheric perspective!)
    const drawFarRidge = (
      baseYRatio: number,
      ampRatio: number,
      alpha: number,
      seed: number,
    ) => {
      const steps = 68;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= steps; i += 1) {
        const nx = i / steps;
        const x = nx * w;
        const canyonLift = Math.pow(Math.abs(nx - 0.5) * 2, 1.85) * h * 0.09;
        const y =
          h * baseYRatio -
          canyonLift +
          organicWave(nx * 6.8, seed) * h * ampRatio;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();

      const rg = ctx.createLinearGradient(0, h * (baseYRatio - 0.14), 0, h * 0.94);
      rg.addColorStop(
        0,
        lightMode ? `rgba(14, 78, 114, ${(alpha * 0.72).toFixed(3)})` : `rgba(5, 28, 48, ${(alpha * 0.78).toFixed(3)})`,
      );
      rg.addColorStop(
        0.55,
        lightMode ? `rgba(10, 62, 94, ${alpha.toFixed(3)})` : `rgba(3, 18, 34, ${alpha.toFixed(3)})`,
      );
      rg.addColorStop(
        1,
        lightMode
          ? `rgba(8, 46, 74, ${Math.min(1, alpha * 1.4).toFixed(3)})`
          : `rgba(2, 11, 22, ${Math.min(1, alpha * 1.45).toFixed(3)})`,
      );
      ctx.fillStyle = rg;
      ctx.fill();
      ctx.restore();
    };

    drawFarRidge(0.735, 0.052, lightMode ? 0.16 : 0.36, 11.2 + level);
    drawFarRidge(0.798, 0.04, lightMode ? 0.28 : 0.58, 24.7 + level);

    // 4) Level 5 Glacial Passage: Translucent Crystalline Ice Formations & Underwater Icicle Shelves
    if (level === 5) {
      const drawIceShelf = (cx: number, topY: number, width: number, dropH: number, seed: number) => {
        const rng = createRng(seed);
        ctx.save();
        const ig = ctx.createLinearGradient(cx, topY, cx, topY + dropH);
        ig.addColorStop(0, lightMode ? 'rgba(218, 250, 255, 0.42)' : 'rgba(128, 232, 248, 0.26)');
        ig.addColorStop(0.6, lightMode ? 'rgba(104, 208, 232, 0.22)' : 'rgba(34, 128, 162, 0.18)');
        ig.addColorStop(1, 'rgba(14, 72, 102, 0)');
        ctx.fillStyle = ig;
        ctx.beginPath();
        ctx.moveTo(cx - width * 0.5, topY);
        const spikes = 9;
        for (let s = 0; s <= spikes; s += 1) {
          const sx = cx - width * 0.5 + (s / spikes) * width;
          const sy =
            s % 2 === 1
              ? topY + dropH * (0.45 + rng() * 0.55)
              : topY + dropH * (0.14 + rng() * 0.22);
          ctx.lineTo(sx, sy);
        }
        ctx.lineTo(cx + width * 0.5, topY);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawIceShelf(w * 0.14, 0, w * 0.24, h * 0.22, 501);
      drawIceShelf(w * 0.86, 0, w * 0.26, h * 0.24, 502);
    }

    // 5) Level 5–6 Ancient Sunken Stone Sanctuary Ruins (weathered stone pillars with rock relief)
    if (level >= 5) {
      const intensity = level >= 6 ? 1.0 : 0.55;
      const pillars = [
        { x: w * 0.275, ph: h * 0.27, pw: 28, tilt: -0.025 },
        { x: w * 0.715, ph: h * 0.31, pw: 32, tilt: 0.02 },
      ];
      for (let i = 0; i < pillars.length; i += 1) {
        const p = pillars[i];
        const baseY = sampleSeabedSurfaceY(p.x / Math.max(1, w), h) + 12;
        ctx.save();
        ctx.translate(p.x, baseY);
        ctx.rotate(p.tilt);
        ctx.globalAlpha = intensity;

        const stoneGrad = ctx.createLinearGradient(-p.pw, -p.ph, p.pw, 0);
        stoneGrad.addColorStop(0, lightMode ? 'rgba(66, 104, 128, 0.52)' : 'rgba(26, 56, 86, 0.82)');
        stoneGrad.addColorStop(0.55, lightMode ? 'rgba(34, 68, 94, 0.48)' : 'rgba(12, 32, 56, 0.86)');
        stoneGrad.addColorStop(1, lightMode ? 'rgba(18, 44, 68, 0.55)' : 'rgba(5, 16, 32, 0.92)');

        ctx.fillStyle = stoneGrad;
        ctx.fillRect(-p.pw * 0.86, -14, p.pw * 1.72, 16);

        ctx.beginPath();
        ctx.moveTo(-p.pw * 0.62, -12);
        ctx.lineTo(-p.pw * 0.5, -p.ph);
        ctx.lineTo(-p.pw * 0.14, -p.ph - 8);
        ctx.lineTo(p.pw * 0.22, -p.ph + 4);
        ctx.lineTo(p.pw * 0.52, -p.ph + 12);
        ctx.lineTo(p.pw * 0.62, -12);
        ctx.closePath();
        ctx.fill();

        ctx.save();
        ctx.clip();
        const pat = ctx.createPattern(this.rockTile, 'repeat');
        if (pat) {
          ctx.globalCompositeOperation = 'overlay';
          ctx.globalAlpha = 0.4;
          ctx.fillStyle = pat;
          ctx.fillRect(-p.pw, -p.ph - 12, p.pw * 2, p.ph + 16);
        }
        ctx.restore();

        ctx.strokeStyle = 'rgba(2, 10, 22, 0.36)';
        ctx.lineWidth = 1.2;
        for (let seg = 1; seg <= 4; seg += 1) {
          const sy = -p.ph * (seg / 5);
          ctx.beginPath();
          ctx.moveTo(-p.pw * 0.52, sy);
          ctx.lineTo(p.pw * 0.52, sy + 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 6) Underwater Mid-Distance Scattering Haze Veil
    const hazeVeil = ctx.createLinearGradient(0, h * 0.45, 0, h * 0.9);
    hazeVeil.addColorStop(0, rgba(hazeRgb, 0));
    hazeVeil.addColorStop(0.62, rgba(hazeRgb, lightMode ? 0.18 : 0.22));
    hazeVeil.addColorStop(1, rgba(hazeRgb, 0));
    ctx.fillStyle = hazeVeil;
    ctx.fillRect(0, h * 0.45, w, h * 0.46);
  }

  private bakeSeabedCache(
    w: number,
    h: number,
    dpr: number,
    level: number,
    lightMode: boolean,
    biome: BiomeEnvironmentPalette,
  ): void {
    this.seabedCssH = Math.max(1, Math.ceil(h * 0.46));
    this.seabedTopY = h - this.seabedCssH;
    const pxW = Math.max(1, Math.floor(w * dpr));
    const pxH = Math.max(1, Math.floor(this.seabedCssH * dpr));

    this.seabedCache.width = pxW;
    this.seabedCache.height = pxH;
    const ctx = this.seabedCache.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, this.seabedCssH);
    ctx.save();
    ctx.translate(0, -this.seabedTopY);

    const rng = createRng(7741 + level * 13);
    const sandColors = lightMode ? biome.sandLight : biome.sandDark;
    const rockColors = lightMode ? biome.rockLight : biome.rockDark;
    const rayRgb = lightMode ? biome.rayRgbLight : biome.rayRgbDark;
    const hazeRgb = lightMode ? biome.hazeLight : biome.hazeDark;

    // 1) Receding Back Sand Dune Shelf (softly blended into water haze)
    const steps = 64;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= steps; i += 1) {
      const nx = i / steps;
      const y = sampleSeabedSurfaceY(nx, h) - h * 0.02 + Math.sin(nx * Math.PI * 3.5 + 1.2) * 4.5;
      ctx.lineTo(nx * w, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = lightMode ? 'rgba(22, 96, 128, 0.34)' : 'rgba(6, 26, 44, 0.68)';
    ctx.fill();

    // 2) Main Sculpted Coral Sandbed with Hillshaded Procedural Ripple Relief!
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= steps; i += 1) {
      const nx = i / steps;
      ctx.lineTo(nx * w, sampleSeabedSurfaceY(nx, h));
    }
    ctx.lineTo(w, h);
    ctx.closePath();

    const sandGrad = ctx.createLinearGradient(0, h * 0.82, 0, h);
    sandGrad.addColorStop(0, sandColors[0]);
    sandGrad.addColorStop(0.45, sandColors[1]);
    sandGrad.addColorStop(1, sandColors[2]);
    ctx.fillStyle = sandGrad;
    ctx.fill();
    ctx.clip();

    // Composite perspective-foreshortened hillshaded coral sand-ripple texture!
    const sandPat = ctx.createPattern(this.sandTile, 'repeat');
    if (sandPat) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = lightMode ? 0.56 : 0.48;
      ctx.translate(0, h * 0.82);
      ctx.scale(1.35, 0.44); // realistic foreshortened horizontal sand ripples receding in perspective!
      ctx.fillStyle = sandPat;
      ctx.fillRect(0, -40, w / 1.35 + 40, (h * 0.25) / 0.44 + 80);
      ctx.restore();
    }

    // Soft underwater haze feathering along the far back edge of the sandbed so it blends naturally into deep water
    const backFade = ctx.createLinearGradient(0, h * 0.835, 0, h * 0.9);
    backFade.addColorStop(0, rgba(hazeRgb, lightMode ? 0.42 : 0.48));
    backFade.addColorStop(1, rgba(hazeRgb, 0));
    ctx.fillStyle = backFade;
    ctx.fillRect(0, h * 0.82, w, h * 0.1);

    // Fine scattered coral-gravel pebbles & shell specks grounded with micro-shadows
    const pebbleCount = 34;
    for (let p = 0; p < pebbleCount; p += 1) {
      const px = w * (0.1 + rng() * 0.8);
      const nx = px / Math.max(1, w);
      const py = sampleSeabedSurfaceY(nx, h) + 6 + rng() * (h * 0.095);
      const prx = 2.2 + rng() * 5.8;
      const pry = prx * (0.38 + rng() * 0.2);

      ctx.fillStyle = lightMode ? 'rgba(14, 42, 62, 0.24)' : 'rgba(2, 10, 20, 0.48)';
      ctx.beginPath();
      ctx.ellipse(px + 1, py + pry * 0.55, prx * 1.1, pry * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p % 3 === 0 ? rockColors[0] : p % 3 === 1 ? rockColors[1] : sandColors[0];
      ctx.beginPath();
      ctx.ellipse(px, py, prx, pry, (rng() - 0.5) * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3) Midground Eroded Organic Limestone Boulders (high-res silhouettes + real rock relief!)
    const buildOrganicBoulder = (
      cx: number,
      baseY: number,
      rw: number,
      rh: number,
      seed: number,
    ) => {
      const pts: Array<{ x: number; y: number }> = [];
      const count = 28;
      for (let i = 0; i < count; i += 1) {
        const t = i / (count - 1);
        const angle = Math.PI + t * Math.PI;
        const n = 0.84 + organicWave(t * 6.5, seed) * 0.22;
        const x = cx + Math.cos(angle) * rw * n;
        const y = baseY + Math.sin(angle) * rh * n;
        pts.push({ x, y });
      }
      pts.push({ x: cx + rw * 0.96, y: baseY + 14 });
      pts.push({ x: cx - rw * 0.96, y: baseY + 14 });
      return pts;
    };

    const topSheenAlpha = (lightMode ? 0.26 : 0.16) * biome.sunlightIntensity;
    const leftRockY = sampleSeabedSurfaceY(0.145, h) + 12;
    const rightRockY = sampleSeabedSurfaceY(0.855, h) + 12;

    drawPhotorealRock(
      ctx,
      buildOrganicBoulder(w * 0.155, leftRockY, w * 0.098, h * 0.09, 301 + level),
      this.rockTile,
      rockColors[0],
      rockColors[1],
      rockColors[2],
      lightMode,
      301,
      { withAlgae: true, withContactShadow: true, topSheenRgb: rayRgb, topSheenAlpha },
    );
    drawPhotorealRock(
      ctx,
      buildOrganicBoulder(w * 0.845, rightRockY, w * 0.102, h * 0.094, 401 + level),
      this.rockTile,
      rockColors[0],
      rockColors[1],
      rockColors[2],
      lightMode,
      401,
      { withAlgae: true, withContactShadow: true, topSheenRgb: rayRgb, topSheenAlpha },
    );

    const midOutcropY = sampleSeabedSurfaceY(0.355, h) + 8;
    drawPhotorealRock(
      ctx,
      buildOrganicBoulder(w * 0.355, midOutcropY, w * 0.052, h * 0.04, 505 + level),
      this.rockTile,
      rockColors[0],
      rockColors[1],
      rockColors[2],
      lightMode,
      505,
      { withAlgae: true, withContactShadow: true, topSheenRgb: rayRgb, topSheenAlpha },
    );
    const midRightY = sampleSeabedSurfaceY(0.645, h) + 10;
    drawPhotorealRock(
      ctx,
      buildOrganicBoulder(w * 0.645, midRightY, w * 0.056, h * 0.044, 606 + level),
      this.rockTile,
      rockColors[0],
      rockColors[1],
      rockColors[2],
      lightMode,
      606,
      { withAlgae: true, withContactShadow: true, topSheenRgb: rayRgb, topSheenAlpha },
    );

    // 4) Rich Natural Reef Coral Ecosystem (water-absorbed natural marine palette!)
    const isDeep = level >= 4;
    const scale = computeEnvironmentScale(w, h);

    drawTableCoral(
      ctx,
      w * 0.195,
      sampleSeabedSurfaceY(0.195, h) - 2,
      68 * scale,
      isDeep ? '#2f6d82' : lightMode ? '#bc875c' : '#745646',
      isDeep ? '#112c3f' : '#2a2226',
      isDeep ? '#67b8cc' : lightMode ? '#e5c69c' : '#b28b6e',
      801,
    );
    drawRealisticStaghornCoral(
      ctx,
      w * 0.11,
      sampleSeabedSurfaceY(0.11, h) - 8,
      1.05 * scale,
      isDeep ? 'rgba(32, 24, 62, 0.85)' : 'rgba(88, 34, 50, 0.85)',
      isDeep ? 'rgba(112, 76, 156, 0.84)' : 'rgba(176, 82, 102, 0.86)',
      isDeep ? '#c4b5fd' : '#ecc0c8',
      802,
    );
    drawBrainCoral(
      ctx,
      w * 0.252,
      sampleSeabedSurfaceY(0.252, h) + 6,
      21 * scale,
      isDeep ? '#3a7a8c' : lightMode ? '#ad965a' : '#667650',
      isDeep ? '#183c4c' : '#28362a',
      803,
    );
    // Companion cluster around left-mid outcrop so sponges feel organically rooted in a reef patch
    drawBrainCoral(
      ctx,
      w * 0.376,
      sampleSeabedSurfaceY(0.376, h) + 8,
      14 * scale,
      isDeep ? '#356d7e' : '#7b8a5c',
      isDeep ? '#163544' : '#273428',
      805,
    );
    drawTubeSpongeCluster(
      ctx,
      w * 0.345,
      sampleSeabedSurfaceY(0.345, h) + 1,
      0.82 * scale,
      isDeep ? '#564486' : '#854e62',
      isDeep ? '#866ebc' : '#b8788e',
      isDeep ? '#c4b5fd' : '#dfb4c4',
      804,
    );

    drawTableCoral(
      ctx,
      w * 0.79,
      sampleSeabedSurfaceY(0.79, h) - 4,
      74 * scale,
      isDeep ? '#2c6878' : lightMode ? '#b07862' : '#724d49',
      isDeep ? '#0f2838' : '#271d24',
      isDeep ? '#70c4d4' : lightMode ? '#dfb49c' : '#ae8074',
      811,
    );
    drawRealisticStaghornCoral(
      ctx,
      w * 0.885,
      sampleSeabedSurfaceY(0.885, h) - 10,
      1.08 * scale,
      isDeep ? 'rgba(20, 48, 68, 0.85)' : 'rgba(98, 46, 30, 0.85)',
      isDeep ? 'rgba(52, 142, 160, 0.82)' : 'rgba(186, 106, 64, 0.84)',
      isDeep ? '#a5f3fc' : '#ecc9aa',
      812,
    );
    drawRealisticStaghornCoral(
      ctx,
      w * 0.825,
      sampleSeabedSurfaceY(0.825, h) + 2,
      0.82 * scale,
      'rgba(62, 34, 74, 0.82)',
      'rgba(130, 82, 154, 0.8)',
      '#d8bdf0',
      813,
    );
    drawBrainCoral(
      ctx,
      w * 0.738,
      sampleSeabedSurfaceY(0.738, h) + 8,
      19 * scale,
      isDeep ? '#346e88' : lightMode ? '#a48850' : '#606a4e',
      isDeep ? '#163648' : '#222e26',
      814,
    );
    drawBrainCoral(
      ctx,
      w * 0.622,
      sampleSeabedSurfaceY(0.622, h) + 9,
      13 * scale,
      isDeep ? '#346e88' : '#7d7a58',
      isDeep ? '#163648' : '#262e26',
      816,
    );
    drawTubeSpongeCluster(
      ctx,
      w * 0.655,
      sampleSeabedSurfaceY(0.655, h) + 3,
      0.78 * scale,
      isDeep ? '#2e6e7c' : '#94663c',
      isDeep ? '#58aebf' : '#c4945e',
      isDeep ? '#a5f3fc' : '#e8caa0',
      815,
    );

    ctx.restore();
  }

  private bakeForegroundCache(
    w: number,
    h: number,
    dpr: number,
    level: number,
    lightMode: boolean,
    biome: BiomeEnvironmentPalette,
  ): void {
    this.fgCssH = Math.max(1, Math.ceil(h * 0.36));
    this.fgTopY = h - this.fgCssH;
    const pxW = Math.max(1, Math.floor(w * dpr));
    const pxH = Math.max(1, Math.floor(this.fgCssH * dpr));

    this.foregroundCache.width = pxW;
    this.foregroundCache.height = pxH;
    const ctx = this.foregroundCache.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, this.fgCssH);
    ctx.save();
    ctx.translate(0, -this.fgTopY);

    const rockColors = lightMode ? biome.rockLight : biome.rockDark;
    const rayRgb = lightMode ? biome.rayRgbLight : biome.rayRgbDark;
    const topSheenAlpha = (lightMode ? 0.28 : 0.18) * biome.sunlightIntensity;
    const scale = computeEnvironmentScale(w, h);
    const isPortrait = w / Math.max(1, h) < 0.85;

    const drawForegroundCaveOutcrop = (side: -1 | 1) => {
      const isLeft = side < 0;
      const anchorX = isLeft ? 0 : w;
      const dir = isLeft ? 1 : -1;
      const rw = Math.min(w * (isPortrait ? 0.175 : 0.2), 260 * scale);
      const baseY = h + 16;
      const topY = h * (isPortrait ? 0.815 : 0.785);
      const seed = isLeft ? 911 + level : 922 + level;

      // High-resolution organic craggy reef slope silhouette (34 points, zero blocky edges!)
      const rockPts: Array<{ x: number; y: number }> = [{ x: anchorX - dir * 14, y: topY - 14 }];
      const steps = 32;
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const x = anchorX + dir * rw * (t * 1.14);
        const slope = Math.pow(t, 1.25) * (baseY - topY + 8);
        const crag = organicWave(t * 7.4, seed) * 14 * (1 - t * 0.5);
        rockPts.push({ x, y: topY - 10 + slope + crag });
      }
      rockPts.push({ x: anchorX + dir * rw * 1.16, y: baseY });
      rockPts.push({ x: anchorX - dir * 14, y: baseY });

      drawPhotorealRock(
        ctx,
        rockPts,
        this.rockTile,
        rockColors[0],
        rockColors[1],
        rockColors[2],
        lightMode,
        seed,
        { withAlgae: true, topSheenRgb: rayRgb, topSheenAlpha, textureAlpha: lightMode ? 0.56 : 0.68 },
      );

      // Natural organic recessed underwater cave hollow (irregular darkened rocky cavern)
      const caveCx = anchorX + dir * rw * 0.42;
      const caveCy = h * 0.94;
      ctx.save();
      const caveGrad = ctx.createRadialGradient(
        caveCx,
        caveCy,
        4,
        caveCx,
        caveCy,
        rw * 0.34,
      );
      caveGrad.addColorStop(0, 'rgba(1, 5, 11, 0.92)');
      caveGrad.addColorStop(0.65, 'rgba(2, 10, 20, 0.78)');
      caveGrad.addColorStop(1, 'rgba(2, 10, 20, 0)');
      ctx.fillStyle = caveGrad;
      ctx.beginPath();
      ctx.moveTo(caveCx - dir * rw * 0.27, h + 8);
      ctx.bezierCurveTo(
        caveCx - dir * rw * 0.26,
        caveCy - 30 * scale,
        caveCx + dir * rw * 0.04,
        caveCy - 46 * scale,
        caveCx + dir * rw * 0.24,
        caveCy - 14 * scale,
      );
      ctx.lineTo(caveCx + dir * rw * 0.28, h + 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    drawForegroundCaveOutcrop(-1);
    drawForegroundCaveOutcrop(1);
    ctx.restore();
  }

  public drawBackground(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dpr: number,
    timeSec: number,
    dt: number,
    level: number,
    lightMode: boolean,
    isRealtimeTier: boolean,
    fishes: FishEntity[],
    bubbles: Bubble[],
    scareLevel: number,
    parallax?: { x: number; y: number },
  ): void {
    const biome = LEVEL_BIOMES[level] ?? LEVEL_BIOMES[1];
    this.ensureCaches(w, h, dpr, level, lightMode);

    if (this.pendingDiveBubbles) {
      this.pendingDiveBubbles = false;
      for (let i = 0; i < 16 && bubbles.length < 96; i += 1) {
        bubbles.push({
          x: 0.08 + Math.random() * 0.84,
          y: 0.72 + Math.random() * 0.24,
          r: 1.4 + Math.random() * 3.4,
          vy: 0.085 + Math.random() * 0.065,
          wobble: Math.random() * Math.PI * 2,
          isPanic: false,
          life: 11,
        });
      }
    }

    if (this.levelTransition < 1) {
      this.levelTransition = Math.min(1, this.levelTransition + dt / 1.85);
    }
    const transEase =
      this.levelTransition < 1
        ? this.levelTransition * this.levelTransition * (3 - 2 * this.levelTransition)
        : 1;

    const px = clamp(parallax?.x ?? 0, -1, 1);
    const py = clamp(parallax?.y ?? 0, -1, 1);
    const farX = px * 5;
    const farY = py * 3;
    const midX = px * 9;
    const midY = py * 4;

    // 1) Pre-baked Blue Hole water column, canyon walls, ridges, glacial ice & sunken stone pillars
    if (transEase < 0.999 && this.prevBackdropCache.width > 0) {
      ctx.drawImage(this.prevBackdropCache, -6 + farX, -4 + farY, w + 12, h + 8);
      ctx.save();
      ctx.globalAlpha = transEase;
      ctx.drawImage(this.backdropCache, -6 + farX, -4 + farY, w + 12, h + 8);
      ctx.restore();
    } else {
      ctx.drawImage(this.backdropCache, -6 + farX, -4 + farY, w + 12, h + 8);
    }

    // 2–5) Far atmospheric water-column layer (crepuscular rays, surface, distant shoals, bg kelp)
    ctx.save();
    ctx.translate(farX, farY);
    this.drawVolumetricGodRays(ctx, w, h, timeSec, lightMode, biome, isRealtimeTier);
    this.drawOceanSurfaceUnderside(ctx, w, h, timeSec, lightMode, biome);
    this.drawDistantShoals(ctx, w, h, timeSec, dt, lightMode, biome, scareLevel);

    for (const k of this.kelpStands) {
      if (k.layer !== 'bg') continue;
      drawRealisticKelpStand(
        ctx,
        w * k.nx,
        sampleSeabedSurfaceY(k.nx, h) + 6,
        h * k.heightRatio,
        k.stalkCount,
        timeSec,
        k.phase,
        'bg',
        lightMode,
        level,
      );
    }
    ctx.restore();

    // 6) Pre-baked Sculpted Coral Sandbed, Hillshaded Boulders & Organic Reef Corals (overscanned for parallax)
    if (transEase < 0.999 && this.prevSeabedCache.width > 0) {
      ctx.save();
      ctx.globalAlpha = 1 - transEase;
      ctx.drawImage(
        this.prevSeabedCache,
        -10 + midX,
        this.seabedTopY - 4 + midY,
        w + 20,
        this.seabedCssH + 8,
      );
      ctx.globalAlpha = transEase;
      ctx.drawImage(
        this.seabedCache,
        -10 + midX,
        this.seabedTopY - 4 + midY,
        w + 20,
        this.seabedCssH + 8,
      );
      ctx.restore();
    } else {
      ctx.drawImage(
        this.seabedCache,
        -10 + midX,
        this.seabedTopY - 4 + midY,
        w + 20,
        this.seabedCssH + 8,
      );
    }

    // 7–10) Seabed-locked animated layer (Voronoi caustics, runes, plumes, sea fans, kelp, anemones, fish shadows)
    ctx.save();
    ctx.translate(midX, midY);
    this.drawProjectedVoronoiCaustics(ctx, w, h, timeSec, level, lightMode, biome);

    if (level >= 5) {
      this.drawAncientRunes(ctx, w, h, level, timeSec);
    }
    if (level >= 4) {
      this.drawHydrothermalPlumes(ctx, w, h, timeSec, level, lightMode);
    }

    const scale = computeEnvironmentScale(w, h);
    for (const fan of this.seaFans) {
      const sprite = this.seaFanSprites[fan.spriteIdx];
      const fx = w * fan.nx;
      const fy = sampleSeabedSurfaceY(fan.nx, h) + fan.nyOffset;
      const sway = Math.sin(timeSec * 0.9 + fan.phase) * 0.065;
      const drawSize = 112 * fan.scale * scale;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(fan.tilt + sway);
      ctx.globalAlpha = lightMode ? 0.85 : 0.78;
      ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.94, drawSize, drawSize);
      ctx.restore();
    }

    for (const k of this.kelpStands) {
      if (k.layer !== 'fg') continue;
      drawRealisticKelpStand(
        ctx,
        w * k.nx,
        sampleSeabedSurfaceY(k.nx, h) + 14,
        h * k.heightRatio,
        k.stalkCount,
        timeSec,
        k.phase,
        'fg',
        lightMode,
        level,
      );
    }

    const isDeep = level >= 4;
    drawRealisticAnemone(
      ctx,
      w * 0.225,
      sampleSeabedSurfaceY(0.225, h) + 5,
      0.86 * scale,
      timeSec,
      isDeep ? '#164e63' : '#1b5368',
      isDeep ? 'rgba(56, 189, 248, 0.65)' : 'rgba(64, 174, 202, 0.72)',
      isDeep ? '#bae6fd' : '#d8f3fc',
      isDeep,
      this.shadowSprite,
    );
    drawRealisticAnemone(
      ctx,
      w * 0.765,
      sampleSeabedSurfaceY(0.765, h) + 7,
      0.88 * scale,
      timeSec + 1.3,
      isDeep ? '#4c1d6e' : '#643056',
      isDeep ? 'rgba(168, 118, 232, 0.68)' : 'rgba(186, 112, 168, 0.72)',
      isDeep ? '#f5d0fe' : '#f4d2e4',
      isDeep,
      this.shadowSprite,
    );

    this.drawFishSeabedShadows(ctx, w, h, fishes, lightMode);
    ctx.restore();

    // 11) Volumetric Marine Snow
    this.drawMarineSnow(ctx, w, h, timeSec, dt, lightMode, level, biome, 'bg');

    // 12) Physically-Shaded Rising Bubbles + Natural Reef Vent Streams
    this.updateAndDrawBubbles(ctx, w, h, dt, bubbles, timeSec);
  }

  public drawForeground(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number,
    dt: number,
    level: number,
    lightMode: boolean,
    parallax?: { x: number; y: number },
  ): void {
    const biome = LEVEL_BIOMES[level] ?? LEVEL_BIOMES[1];
    const scale = computeEnvironmentScale(w, h);
    const isPortrait = w / Math.max(1, h) < 0.85;
    const transEase =
      this.levelTransition < 1
        ? this.levelTransition * this.levelTransition * (3 - 2 * this.levelTransition)
        : 1;

    const px = clamp(parallax?.x ?? 0, -1, 1);
    const py = clamp(parallax?.y ?? 0, -1, 1);
    const fgX = px * 14;
    const fgY = py * 6;

    // 1) Pre-baked hillshaded foreground reef cave overhangs (overscanned for crisp parallax)
    if (transEase < 0.999 && this.prevForegroundCache.width > 0) {
      ctx.save();
      ctx.globalAlpha = 1 - transEase;
      ctx.drawImage(
        this.prevForegroundCache,
        -16 + fgX,
        this.fgTopY - 6 + fgY,
        w + 32,
        this.fgCssH + 12,
      );
      ctx.globalAlpha = transEase;
      ctx.drawImage(
        this.foregroundCache,
        -16 + fgX,
        this.fgTopY - 6 + fgY,
        w + 32,
        this.fgCssH + 12,
      );
      ctx.restore();
    } else {
      ctx.drawImage(
        this.foregroundCache,
        -16 + fgX,
        this.fgTopY - 6 + fgY,
        w + 32,
        this.fgCssH + 12,
      );
    }

    // 2–3) Foreground cave-locked caustics & rock-clinging anemones
    ctx.save();
    ctx.translate(fgX, fgY);
    if (biome.sunlightIntensity > 0.3 && this.causticScratch.width > 0) {
      const rw = Math.min(w * (isPortrait ? 0.175 : 0.2), 260 * scale);
      const topY = h * (isPortrait ? 0.81 : 0.78);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = (lightMode ? 0.28 : 0.18) * biome.sunlightIntensity;

      for (const side of [-1, 1] as const) {
        const isLeft = side < 0;
        const anchorX = isLeft ? 0 : w;
        const dir = isLeft ? 1 : -1;
        const seed = isLeft ? 911 + level : 922 + level;
        const baseY = h + 16;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(anchorX - dir * 14, topY - 10);
        const steps = 20;
        for (let i = 0; i <= steps; i += 1) {
          const t = i / steps;
          const x = anchorX + dir * rw * (t * 1.12);
          const slope = Math.pow(t, 1.25) * (baseY - topY + 8);
          const crag = organicWave(t * 7.4, seed) * 14 * (1 - t * 0.5);
          ctx.lineTo(x, topY - 6 + slope + crag);
        }
        ctx.lineTo(anchorX + dir * rw * 1.14, h);
        ctx.lineTo(anchorX - dir * 14, h);
        ctx.closePath();
        ctx.clip();

        ctx.drawImage(this.causticScratch, 0, topY - 12, w, h - topY + 18);
        ctx.restore();
      }
      ctx.restore();
    }

    const isDeep = level >= 4;
    const anemoneY = h * (isPortrait ? 0.892 : 0.878);
    drawRealisticAnemone(
      ctx,
      w * 0.062,
      anemoneY,
      0.86 * scale,
      timeSec + 0.6,
      '#642846',
      'rgba(206, 102, 144, 0.78)',
      '#f7c8de',
      isDeep,
      this.shadowSprite,
    );
    drawRealisticAnemone(
      ctx,
      w * 0.938,
      anemoneY,
      0.88 * scale,
      timeSec + 2.4,
      '#1a4b64',
      'rgba(66, 174, 218, 0.76)',
      '#bae6fd',
      isDeep,
      this.shadowSprite,
    );
    ctx.restore();

    // 4) Soft Out-of-Focus Foreground Depth-of-Field Bokeh Motes (extra shallow-DoF parallax)
    ctx.save();
    ctx.translate(fgX * 1.35, fgY * 1.35);
    this.drawMarineSnow(ctx, w, h, timeSec, dt, lightMode, level, biome, 'fg');
    ctx.restore();
  }

  private drawVolumetricGodRays(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number,
    lightMode: boolean,
    biome: BiomeEnvironmentPalette,
    isRealtimeTier: boolean,
  ): void {
    const rayCount = isRealtimeTier ? 8 : 7;
    const baseIntensity = (lightMode ? 0.36 : 0.25) * biome.sunlightIntensity;
    if (baseIntensity < 0.02) return;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    for (let i = 0; i < rayCount; i += 1) {
      const frac = i / Math.max(1, rayCount - 1);
      // Natural angled underwater crepuscular rays fanning from upper-left-center sun source
      const originX = w * (0.1 + frac * 0.78) + Math.sin(timeSec * 0.3 + i * 1.45) * 32;
      const sunAngle = -0.22 + frac * 0.34 + Math.sin(timeSec * 0.2 + i * 0.85) * 0.025;
      const beamW = w * (0.1 + (i % 3) * 0.048);
      const beamH = h * (0.8 + (i % 2) * 0.14);

      const shimmer =
        0.54 +
        0.28 * Math.sin(timeSec * 0.88 + i * 1.9) +
        0.18 * Math.cos(timeSec * 1.45 - i * 1.2);

      ctx.save();
      ctx.translate(originX, -18);
      ctx.rotate(sunAngle);
      ctx.globalAlpha = clamp(baseIntensity * shimmer, 0.02, 0.48);
      ctx.drawImage(this.godRaySprite, -beamW * 0.5, 0, beamW, beamH);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawOceanSurfaceUnderside(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number,
    lightMode: boolean,
    biome: BiomeEnvironmentPalette,
  ): void {
    const vis = biome.surfaceVisibility;
    if (vis <= 0.05) return;

    const rayRgb = lightMode ? biome.rayRgbLight : biome.rayRgbDark;

    ctx.save();
    // 1) Luminous rippled water-air boundary Snell's window sheen (visible softly below top HUD bar!)
    const surfaceBandH = Math.min(72, h * 0.098);
    const topGrad = ctx.createLinearGradient(0, 0, 0, surfaceBandH);
    topGrad.addColorStop(0, rgba(rayRgb, (lightMode ? 0.58 : 0.34) * vis));
    topGrad.addColorStop(0.5, rgba(rayRgb, (lightMode ? 0.2 : 0.11) * vis));
    topGrad.addColorStop(1, rgba(rayRgb, 0));
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, w, surfaceBandH);

    // 2) Undulating translucent wave-underside refraction ribbons (extending down to ~62px so clearly visible!)
    const layers = [
      { baseY: 22, amp: 3.8, freq: 0.01, speed: 1.25, alpha: 0.2 * vis, thickness: 9 },
      { baseY: 36, amp: 4.4, freq: 0.014, speed: -0.95, alpha: 0.14 * vis, thickness: 11 },
      { baseY: 50, amp: 3.0, freq: 0.019, speed: 1.6, alpha: 0.09 * vis, thickness: 8 },
    ];

    ctx.globalCompositeOperation = 'screen';
    for (let l = 0; l < layers.length; l += 1) {
      const layer = layers[l];
      ctx.fillStyle = rgba(rayRgb, layer.alpha * (lightMode ? 1.2 : 0.92));
      ctx.beginPath();
      for (let x = 0; x <= w; x += 20) {
        const y =
          layer.baseY +
          Math.sin(x * layer.freq + timeSec * layer.speed + l * 1.6) * layer.amp +
          Math.cos(x * layer.freq * 1.85 - timeSec * layer.speed * 0.8) * (layer.amp * 0.42);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let x = w; x >= 0; x -= 20) {
        const y =
          layer.baseY +
          layer.thickness +
          Math.sin(x * layer.freq + timeSec * layer.speed + l * 1.6 + 0.55) * (layer.amp * 0.65);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }

    // 3) Subtle sparkling silver surface glints
    ctx.fillStyle = rgba([255, 255, 255], (lightMode ? 0.5 : 0.3) * vis);
    for (let s = 0; s < 14; s += 1) {
      const sx = ((s * 137.5 + timeSec * (14 + (s % 3) * 6)) % (w + 60)) - 30;
      const sy = 18 + (s % 5) * 7.5 + Math.sin(timeSec * 2.1 + s) * 2.8;
      const sw = 14 + (s % 4) * 10;
      const pulse = Math.max(0, Math.sin(timeSec * 2.4 + s * 1.9));
      ctx.globalAlpha = pulse * (lightMode ? 0.44 : 0.28) * vis;
      ctx.beginPath();
      ctx.ellipse(sx, sy, sw, 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 4) Refracted Cobra-style dive boat hull underside (visible in shallower levels 1–3)
    if (vis >= 0.55) {
      const bx = w * 0.165;
      const bobY = 20 + Math.sin(timeSec * 1.35) * 2.2;
      const tilt = Math.sin(timeSec * 1.1 + 0.5) * 0.024;
      const boatAlpha = clamp((vis - 0.45) / 0.55, 0, 1);

      ctx.save();
      ctx.translate(bx, bobY);
      ctx.rotate(tilt);
      ctx.globalAlpha = boatAlpha;

      const hullGrad = ctx.createLinearGradient(0, -8, 0, 14);
      hullGrad.addColorStop(0, lightMode ? 'rgba(12, 36, 56, 0.3)' : 'rgba(4, 16, 30, 0.48)');
      hullGrad.addColorStop(1, lightMode ? 'rgba(12, 36, 56, 0.06)' : 'rgba(14, 52, 78, 0.14)');
      ctx.fillStyle = hullGrad;
      ctx.beginPath();
      ctx.moveTo(-48, -1);
      ctx.quadraticCurveTo(-20, 11, 4, 12);
      ctx.quadraticCurveTo(32, 10, 52, -2);
      ctx.lineTo(44, -8);
      ctx.lineTo(-42, -8);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = lightMode ? 'rgba(15, 38, 56, 0.15)' : 'rgba(186, 230, 253, 0.14)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(28, 8);
      ctx.bezierCurveTo(
        32 + Math.sin(timeSec * 0.85) * 5,
        36,
        24 + Math.cos(timeSec * 0.72) * 6,
        66,
        26 + Math.sin(timeSec * 0.6) * 4,
        92,
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawProjectedVoronoiCaustics(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number,
    level: number,
    lightMode: boolean,
    biome: BiomeEnvironmentPalette,
  ): void {
    const strength = biome.sunlightIntensity;
    if (strength < 0.2) return;

    const stripH = Math.max(1, Math.ceil(h * 0.21));
    const stripTop = h - stripH;
    const cw = Math.max(1, Math.floor(w * 0.5));
    const ch = Math.max(1, Math.floor(stripH * 0.5));

    const causticKey = `${cw}x${ch}|L${level}|M${lightMode ? 1 : 0}`;
    const needsResize = this.causticScratch.width !== cw || this.causticScratch.height !== ch;
    if (needsResize) {
      this.causticScratch.width = cw;
      this.causticScratch.height = ch;
    }

    // Re-composite offscreen caustic web at 30fps (visually identical for gentle underwater drift, half the GPU fill cost)
    const shouldRecomposite =
      needsResize ||
      this.lastCausticKey !== causticKey ||
      Math.abs(timeSec - this.lastCausticUpdateSec) >= 1 / 30;

    if (shouldRecomposite) {
      this.lastCausticKey = causticKey;
      this.lastCausticUpdateSec = timeSec;
      const sCtx = this.causticScratch.getContext('2d');
      if (sCtx) {
        sCtx.clearRect(0, 0, cw, ch);

        const tileW = 136;
        const tileH = 38;
        const driftX1 = ((timeSec * 15) % tileW + tileW) % tileW;
        const driftY1 = ((timeSec * 4.8) % tileH + tileH) % tileH;
        const driftX2 = (((-timeSec * 11) % (tileW * 1.22)) + tileW * 1.22) % (tileW * 1.22);
        const driftY2 = ((timeSec * 3.4) % (tileH * 1.15) + tileH * 1.15) % (tileH * 1.15);

        sCtx.save();
        sCtx.globalAlpha = 0.88;
        for (let y = -tileH; y < ch + tileH; y += tileH) {
          for (let x = -tileW; x < cw + tileW; x += tileW) {
            const waveShift = Math.sin(timeSec * 1.15 + y * 0.08) * 6;
            sCtx.drawImage(this.causticTile, x + driftX1 + waveShift, y + driftY1, tileW, tileH);
          }
        }

        sCtx.globalCompositeOperation = 'lighter';
        sCtx.globalAlpha = 0.62;
        const tileW2 = tileW * 1.22;
        const tileH2 = tileH * 1.15;
        for (let y = -tileH2; y < ch + tileH2; y += tileH2) {
          for (let x = -tileW2; x < cw + tileW2; x += tileW2) {
            const waveShift = Math.cos(timeSec * 0.92 - y * 0.07) * 5;
            sCtx.drawImage(this.causticTile, x + driftX2 + waveShift, y + driftY2, tileW2, tileH2);
          }
        }

        const cRgb = lightMode ? biome.causticRgbLight : biome.causticRgbDark;
        sCtx.globalCompositeOperation = 'source-in';
        const tintGrad = sCtx.createLinearGradient(0, 0, 0, ch);
        tintGrad.addColorStop(0, rgba(cRgb, 0.12));
        tintGrad.addColorStop(0.24, rgba(cRgb, 0.96));
        tintGrad.addColorStop(0.65, rgba(cRgb, 0.68));
        tintGrad.addColorStop(1, rgba(cRgb, 0.22));
        sCtx.fillStyle = tintGrad;
        sCtx.fillRect(0, 0, cw, ch);
        sCtx.restore();
      }
    }

    // Clip strictly to the actual coral sandbed contour so caustics never float in open water above the horizon
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h);
    const steps = 48;
    for (let i = 0; i <= steps; i += 1) {
      const nx = i / steps;
      ctx.lineTo(nx * w, sampleSeabedSurfaceY(nx, h) - 1);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.clip();

    ctx.globalCompositeOperation = lightMode ? 'lighter' : 'screen';
    ctx.globalAlpha = (lightMode ? 0.56 : 0.42) * strength;
    ctx.drawImage(this.causticScratch, 0, stripTop, w, stripH);
    ctx.restore();
  }

  private drawDistantShoals(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number,
    dt: number,
    lightMode: boolean,
    biome: BiomeEnvironmentPalette,
    scareLevel: number,
  ): void {
    const hazeRgb = lightMode ? biome.hazeLight : biome.hazeDark;
    const speedBoost = 1 + scareLevel * 1.4;

    ctx.save();
    for (const shoal of this.distantShoals) {
      shoal.cx += shoal.vx * speedBoost * dt;
      if (shoal.vx > 0 && shoal.cx > 1.18) shoal.cx = -0.18;
      if (shoal.vx < 0 && shoal.cx < -0.18) shoal.cx = 1.18;

      const dir = shoal.vx >= 0 ? 1 : -1;
      const baseX = shoal.cx * w;
      const baseY = shoal.cy * h + Math.sin(timeSec * 0.45 + shoal.seed) * 14;
      const alpha = (lightMode ? 0.14 : 0.17) * (0.6 + shoal.depth);

      ctx.fillStyle = lightMode
        ? `rgba(8, 52, 82, ${alpha.toFixed(3)})`
        : `rgba(${Math.max(4, hazeRgb[0] - 4)}, ${Math.max(20, hazeRgb[1] + 18)}, ${Math.min(255, hazeRgb[2] + 38)}, ${alpha.toFixed(3)})`;

      for (const m of shoal.offsets) {
        const fx = baseX + m.dx + Math.sin(timeSec * 1.2 + m.phase) * 4;
        const fy = baseY + m.dy + Math.cos(timeSec * 1.5 + m.phase) * 2.5;
        const len = 6.2 * m.scale * (0.7 + shoal.depth * 0.7);
        const hgt = len * 0.34;

        ctx.beginPath();
        ctx.moveTo(fx + dir * len, fy);
        ctx.quadraticCurveTo(fx + dir * len * 0.1, fy - hgt, fx - dir * len * 0.75, fy);
        ctx.lineTo(fx - dir * len * 1.2, fy - hgt * 0.75);
        ctx.lineTo(fx - dir * len * 1.0, fy);
        ctx.lineTo(fx - dir * len * 1.2, fy + hgt * 0.75);
        ctx.lineTo(fx - dir * len * 0.75, fy);
        ctx.quadraticCurveTo(fx + dir * len * 0.1, fy + hgt, fx + dir * len, fy);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawAncientRunes(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    level: number,
    timeSec: number,
  ): void {
    const intensity = level >= 6 ? 1 : 0.52;
    const pillars = [
      { x: w * 0.275, ph: h * 0.27 },
      { x: w * 0.715, ph: h * 0.31 },
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < pillars.length; i += 1) {
      const p = pillars[i];
      const baseY = sampleSeabedSurfaceY(p.x / Math.max(1, w), h) + 12;
      const topY = baseY - p.ph;
      const pulse = 0.52 + Math.sin(timeSec * 1.25 + i * 2.1) * 0.28;
      const rgb: [number, number, number] = level >= 6 ? [251, 191, 36] : [103, 232, 249];

      for (let r = 0; r < 3; r += 1) {
        const ry = topY + 28 + r * 28;
        const glow = ctx.createRadialGradient(p.x, ry, 1, p.x, ry, 13);
        glow.addColorStop(0, rgba(rgb, 0.26 * pulse * intensity));
        glow.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.x, ry, 13, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = rgba(rgb, 0.56 * pulse * intensity);
        ctx.beginPath();
        ctx.moveTo(p.x - 5.5, ry);
        ctx.lineTo(p.x, ry - 6);
        ctx.lineTo(p.x + 5.5, ry);
        ctx.lineTo(p.x, ry + 6);
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawHydrothermalPlumes(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number,
    level: number,
    lightMode: boolean,
  ): void {
    const rgb: [number, number, number] =
      level >= 6 ? [252, 211, 77] : level === 5 ? [103, 232, 249] : [147, 197, 253];
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const plume of this.hydroPlumes) {
      const baseX = w * plume.nx;
      const baseY = sampleSeabedSurfaceY(plume.nx, h) + 6;
      for (let k = 0; k < 4; k += 1) {
        const cycle = ((timeSec * 0.16 + plume.phase + k * 0.25) % 1 + 1) % 1;
        const px = baseX + Math.sin(timeSec * 0.7 + k * 1.6 + cycle * 4) * (10 + cycle * 18);
        const py = baseY - cycle * h * 0.22;
        const r = (16 + cycle * 38) * plume.intensity;
        const alpha = Math.sin(cycle * Math.PI) * (lightMode ? 0.06 : 0.09);
        const g = ctx.createRadialGradient(px, py, 2, px, py, r);
        g.addColorStop(0, rgba(rgb, alpha));
        g.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawFishSeabedShadows(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    fishes: FishEntity[],
    lightMode: boolean,
  ): void {
    ctx.save();
    for (let i = 0; i < fishes.length; i += 1) {
      const f = fishes[i];
      if (f.fleeing || f.x < -40 || f.x > w + 40) continue;
      const nx = clamp(f.x / Math.max(1, w), 0, 1);
      const sandY = sampleSeabedSurfaceY(nx, h) + 12 + f.depth * 24;
      const heightAboveSand = sandY - f.y;
      if (heightAboveSand < 0 || heightAboveSand > h * 0.44) continue;

      const proximity = 1 - heightAboveSand / (h * 0.44);
      const rx = Math.max(12, f.species.baseSize * (0.65 + (1 - proximity) * 0.45));
      const ry = Math.max(3.5, rx * 0.22);
      const alpha = proximity * proximity * (lightMode ? 0.24 : 0.34);

      ctx.globalAlpha = alpha;
      ctx.drawImage(this.shadowSprite, f.x - rx, sandY - ry, rx * 2, ry * 2);
    }
    ctx.restore();
  }

  private drawMarineSnow(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number,
    dt: number,
    lightMode: boolean,
    level: number,
    biome: BiomeEnvironmentPalette,
    pass: 'bg' | 'fg',
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    for (let i = 0; i < this.marineSnow.length; i += 1) {
      const m = this.marineSnow[i];
      const isFg = m.z > 0.82;
      if ((pass === 'fg') !== isFg) continue;

      m.x += m.vx * dt;
      m.y += (m.vy + Math.sin(timeSec * 0.6 + m.seed) * 0.0025) * dt;
      if (m.x > 1.04) m.x = -0.04;
      if (m.y < 0.03) m.y = 0.89;
      if (m.y > 0.91) m.y = 0.04;

      const px = m.x * w;
      const py = m.y * h;

      const centerBeam = 1 - Math.min(1, Math.abs(m.x - 0.5) * 1.9);
      const upperLit = Math.max(0, 1 - m.y * 1.15);
      const tyndallBoost = 0.45 + centerBeam * upperLit * 0.85 * biome.sunlightIntensity;

      if (isFg) {
        const size = m.size * 2.2;
        ctx.globalAlpha = clamp((lightMode ? 0.16 : 0.14) * tyndallBoost, 0.04, 0.28);
        ctx.drawImage(this.bokehSprite, px - size * 0.5, py - size * 0.5, size, size);
      } else {
        const twinkle = 0.65 + Math.sin(timeSec * 1.8 + m.seed) * 0.35;
        const alpha = clamp((0.14 + m.z * 0.24) * tyndallBoost * twinkle, 0.05, 0.55);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = m.bio && level >= 4 ? biome.bioAccent : biome.planktonTint;
        ctx.beginPath();
        ctx.ellipse(
          px,
          py,
          m.size * (0.9 + (i % 2) * 0.35),
          m.size * 0.72,
          m.seed,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private updateAndDrawBubbles(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dt: number,
    bubbles: Bubble[],
    timeSec: number,
  ): void {
    this.ventAccum += dt;
    if (this.ventAccum > 0.32 && bubbles.length < 78) {
      this.ventAccum = 0;
      for (const vent of this.bubbleVents) {
        const burstWave = 0.5 + Math.sin(timeSec * 0.8 + vent.phase) * 0.5;
        if (Math.random() < vent.rate * 0.26 * (0.4 + burstWave)) {
          const baseY = (sampleSeabedSurfaceY(vent.nx, h) + vent.nyOffset) / Math.max(1, h);
          bubbles.push({
            x: vent.nx + (Math.random() - 0.5) * 0.012,
            y: clamp(baseY, 0.75, 0.94),
            r: 1.4 + Math.random() * 3.8,
            vy: 0.042 + Math.random() * 0.048,
            wobble: Math.random() * Math.PI * 2,
            isPanic: false,
            life: 16,
          });
        }
      }
    }

    for (let i = bubbles.length - 1; i >= 0; i -= 1) {
      const b = bubbles[i];
      if (b.isPanic) {
        b.life = (b.life ?? 1) - dt;
        if (b.life <= 0 || b.y <= 0.025) {
          bubbles.splice(i, 1);
          continue;
        }
      } else if (typeof b.life === 'number') {
        b.life -= dt;
        if (b.life <= 0 || b.y <= 0.025) {
          bubbles.splice(i, 1);
          continue;
        }
      }

      const buoyancyBoost = 0.78 + Math.min(0.65, b.r * 0.11);
      b.y -= b.vy * buoyancyBoost * dt;
      b.wobble += dt * (1.8 + b.r * 0.25);

      if (!b.isPanic && typeof b.life !== 'number' && b.y < 0.03) {
        b.y = 0.91;
        b.x =
          Math.random() < 0.5
            ? (Math.random() < 0.5 ? 0.115 : 0.885) + (Math.random() - 0.5) * 0.05
            : 0.04 + Math.random() * 0.92;
      }

      const wobbleAmp = b.isPanic ? 4 : 4.5 + b.r * 0.95;
      const bx = b.x * w + Math.sin(b.wobble) * wobbleAmp;
      const by = b.y * h;

      const pressureExpand = 1 + (1 - clamp(b.y, 0, 1)) * 0.24;
      const drawDiameter = b.r * 2.55 * pressureExpand;
      const sprite = b.isPanic
        ? this.panicBubbleSprite
        : drawDiameter < 10
          ? this.bubbleSprites[0]
          : drawDiameter < 18
            ? this.bubbleSprites[1]
            : this.bubbleSprites[2];

      const osc = 1 + Math.sin(b.wobble * 1.7) * 0.075;
      const fadeTop = clamp((b.y - 0.02) * 14, 0, 1);
      ctx.save();
      ctx.globalAlpha = (b.isPanic ? 0.82 : 0.72) * fadeTop;
      ctx.drawImage(
        sprite,
        bx - (drawDiameter * osc) * 0.5,
        by - (drawDiameter / osc) * 0.5,
        drawDiameter * osc,
        drawDiameter / osc,
      );
      ctx.restore();
    }
  }
}
