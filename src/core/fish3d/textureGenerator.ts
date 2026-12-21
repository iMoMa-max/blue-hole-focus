/**
 * Procedural PBR Texture Generator for Blue Hole Focus 3D Marine Creatures.
 *
 * Pure HTML5 Canvas2D — ZERO `three` imports so this module remains decoupled
 * and safely returns `null` in non-DOM environments (Node / Vitest).
 *
 * ============================================================================
 * SHARED UV COORDINATE CONVENTIONS (with `tex.flipY = false` in Three.js)
 * ============================================================================
 * All Canvas2D pixel coordinates map 1:1 to UV `(u, v) = (x / W, y / H)`:
 *
 * 1. Standard Lofted Fish / Cetacean / Cephalopod / Seahorse Body (512 × 512):
 *    - Horizontal X (`u = 0 → 1`): `x = 0` is Snout / Head tip (+X in 3D),
 *      `x = 512` is Tail / Caudal peduncle (-X in 3D).
 *    - Vertical Y (`v = 0 → 1`): `y = 0` is Dorsal Ridge (+Y top),
 *      `y = 256` (`v = 0.5`) is Lateral Midline,
 *      `y = 512` (`v = 1.0`) is Ventral Belly (-Y bottom),
 *      mirrored symmetrically across left (+Z) and right (-Z) flanks.
 *
 * 2. Manta & Eagle Ray (`kind === 'manta'`, 512 × 512):
 *    - `v ∈ [0.00, 0.50]` (`y = 0..256`): Dorsal top wing surface
 *      (`v = 0.0` dorsal centerline spine → `v = 0.5` outer wingtip edge).
 *    - `v ∈ [0.50, 1.00]` (`y = 256..512`): Ventral belly wing surface
 *      (`v = 0.5` outer wingtip edge → `v = 1.0` ventral belly centerline).
 *      Smoky wingtip border wraps continuously across `v = 0.5` with zero seam;
 *      5 pairs of ventral gill slits sit at `u ∈ [0.25, 0.48], v ∈ [0.72, 0.93]`.
 *
 * 3. Sea Turtle (`kind === 'turtle'`, 512 × 512):
 *    - `v ∈ [0.00, 0.55]` (`y = 0..282`): Domed dorsal carapace
 *      (vertebral scutes `v = 0..0.18`, costal scutes `v = 0.18..0.44`,
 *      marginal rim scutes `v = 0.44..0.55`).
 *    - `v ∈ [0.55, 1.00]` (`y = 282..512`): Segmented sandy-cream plastron belly.
 *
 * 4. Jellyfish Bell (`kind === 'jellyfish'`, 512 × 512):
 *    - `u ∈ [0, 1]` wraps seamlessly 360° around bell circumference (strictly
 *      periodic at `u = 0` and `u = 1` for zero vertical seam).
 *    - `v ∈ [0, 1]` runs from bell apex (`v = 0`) to scalloped bell rim (`v = 1`).
 *
 * 5. Chambered Nautilus Shell (`kind === 'nautilus'`, 512 × 512):
 *    - Longitudinal tubular spiral: `u = 0` inner spiral apex → `u = 1` outer aperture;
 *      `v = 0` outer dorsal keel → `v = 0.5` lateral flank → `v = 1` inner umbilical seam.
 *      Chestnut tiger-flame radial bands & calcareous growth ribs run across `u`.
 *
 * 6. Fin Maps (`finAlbedoCanvas` & `finAlphaCanvas`, 256 × 256):
 *    - Horizontal X (`u = 0 → 1`): `x = 0` is Fleshy fin base attached to body,
 *      `x = 256` is Outer membranous fin edge / tip.
 *    - Vertical Y (`v = 0 → 1`): Along fin span (front/top → rear/bottom).
 */

import { FishPatternKind, FishSpecies } from '../fishCatalog';

export interface SpeciesCanvasTextureSet {
  albedoCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
  emissiveCanvas: HTMLCanvasElement | null;
  finAlbedoCanvas: HTMLCanvasElement;
  finAlphaCanvas: HTMLCanvasElement;
}

const BODY_SIZE = 512;
const FIN_SIZE = 256;

// ============================================================================
// Deterministic PRNG, Noise & Color Helpers
// ============================================================================

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [isNaN(r) ? 128 : r, isNaN(g) ? 128 : g, isNaN(b) ? 128 : b];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (isNaN(num)) return [128, 160, 200];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  const k = clamp(t, 0, 1);
  return rgbToHex(lerp(r1, r2, k), lerp(g1, g2, k), lerp(b1, b2, k));
}

function darkenHex(hex: string, amount: number): string {
  return mixHex(hex, '#050a14', amount);
}

function lightenHex(hex: string, amount: number): string {
  return mixHex(hex, '#ffffff', amount);
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return [canvas, ctx];
}

/**
 * Fast 2D periodic value noise + 3-octave fBm rendered at `res × res` and
 * smoothly drawn onto target canvases for organic mottling, dappling, and
 * painterly skin texture without slow per-pixel 512² loops.
 */
function valueNoise2D(x: number, y: number, periodX: number, periodY: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = smoothstep(xf);
  const v = smoothstep(yf);

  const hash = (ix: number, iy: number): number => {
    const px = ((ix % periodX) + periodX) % periodX;
    const py = ((iy % periodY) + periodY) % periodY;
    let h = Math.imul(px, 374761393) + Math.imul(py, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };

  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

function fbm2D(x: number, y: number, baseFreqX: number, baseFreqY: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let fx = baseFreqX;
  let fy = baseFreqY;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2D(x * fx, y * fy, Math.max(2, Math.round(fx)), Math.max(2, Math.round(fy)), seed + o * 97);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

function applyOrganicMottling(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  darkColor: string,
  lightColor: string,
  strength: number,
  freqX = 8,
  freqY = 8,
  yMin = 0,
  yMax = h
): void {
  const res = 96;
  const pair = createCanvas(res, res);
  if (!pair) return;
  const [tmp, tctx] = pair;
  const img = tctx.createImageData(res, res);
  const data = img.data;
  const [dr, dg, db] = parseHex(darkColor);
  const [lr, lg, lb] = parseHex(lightColor);

  for (let py = 0; py < res; py++) {
    const ny = py / res;
    for (let px = 0; px < res; px++) {
      const nx = px / res;
      const n = fbm2D(nx, ny, freqX, freqY, seed, 3);
      const idx = (py * res + px) * 4;
      if (n >= 0.5) {
        const k = clamp((n - 0.5) * 2.1, 0, 1);
        data[idx] = lr;
        data[idx + 1] = lg;
        data[idx + 2] = lb;
        data[idx + 3] = Math.round(k * strength * 255);
      } else {
        const k = clamp((0.5 - n) * 2.1, 0, 1);
        data[idx] = dr;
        data[idx + 1] = dg;
        data[idx + 2] = db;
        data[idx + 3] = Math.round(k * strength * 255);
      }
    }
  }
  tctx.putImageData(img, 0, 0);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, yMin, w, yMax - yMin);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(tmp, 0, 0, w, h);
  ctx.restore();
}

function applyBumpNoiseOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  amplitude: number,
  freqX = 14,
  freqY = 14,
  yMin = 0,
  yMax = h
): void {
  const res = 128;
  const pair = createCanvas(res, res);
  if (!pair) return;
  const [tmp, tctx] = pair;
  const img = tctx.createImageData(res, res);
  const data = img.data;

  for (let py = 0; py < res; py++) {
    const ny = py / res;
    for (let px = 0; px < res; px++) {
      const nx = px / res;
      const n = fbm2D(nx, ny, freqX, freqY, seed, 3);
      const val = n >= 0.5 ? 255 : 0;
      const a = Math.abs(n - 0.5) * 2 * amplitude;
      const idx = (py * res + px) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = Math.round(clamp(a, 0, 1) * 255);
    }
  }
  tctx.putImageData(img, 0, 0);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, yMin, w, yMax - yMin);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(tmp, 0, 0, w, h);
  ctx.restore();
}

// ============================================================================
// Shared Anatomical Helpers (Operculum, Lateral Line, Gills, Pleats, Scutes)
// ============================================================================

function paintCountershadedBase(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dorsalHex: string,
  midHex: string,
  bellyHex: string,
  sheenHex?: string
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, dorsalHex);
  grad.addColorStop(0.24, mixHex(dorsalHex, midHex, 0.55));
  grad.addColorStop(0.52, midHex);
  grad.addColorStop(0.76, mixHex(midHex, bellyHex, 0.65));
  grad.addColorStop(1.0, bellyHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle pearlescent flank sheen band along upper midline
  if (sheenHex) {
    const sheen = ctx.createLinearGradient(0, h * 0.14, 0, h * 0.54);
    sheen.addColorStop(0.0, rgba(sheenHex, 0));
    sheen.addColorStop(0.42, rgba(sheenHex, 0.22));
    sheen.addColorStop(0.72, rgba(sheenHex, 0.12));
    sheen.addColorStop(1.0, rgba(sheenHex, 0));
    ctx.fillStyle = sheen;
    ctx.fillRect(0, h * 0.14, w, h * 0.4);
  }
}

function paintOperculumAndCheek(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  uPos = 0.255,
  darkness = 0.34,
  highlightHex = '#ffffff'
): void {
  const gx = w * uPos;
  ctx.save();
  // Soft recessed gill-cover shadow crescent
  ctx.beginPath();
  ctx.moveTo(gx - w * 0.025, h * 0.2);
  ctx.bezierCurveTo(gx + w * 0.042, h * 0.36, gx + w * 0.036, h * 0.64, gx - w * 0.038, h * 0.8);
  ctx.strokeStyle = `rgba(4, 10, 22, ${darkness.toFixed(3)})`;
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Delicate specular highlight ridge just anterior to operculum rim
  ctx.beginPath();
  ctx.moveTo(gx - w * 0.03, h * 0.22);
  ctx.bezierCurveTo(gx + w * 0.033, h * 0.37, gx + w * 0.027, h * 0.63, gx - w * 0.042, h * 0.78);
  ctx.strokeStyle = rgba(highlightHex, 0.18);
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Subtle mouth corner shading at snout tip
  const mouthGrad = ctx.createRadialGradient(w * 0.03, h * 0.54, 2, w * 0.04, h * 0.54, w * 0.09);
  mouthGrad.addColorStop(0, `rgba(6, 12, 24, ${(darkness * 0.65).toFixed(3)})`);
  mouthGrad.addColorStop(1, 'rgba(6, 12, 24, 0)');
  ctx.fillStyle = mouthGrad;
  ctx.fillRect(0, h * 0.38, w * 0.16, h * 0.32);
  ctx.restore();
}

function paintSubtleLateralLine(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tintHex: string,
  alpha = 0.22
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w * 0.26, h * 0.42);
  ctx.bezierCurveTo(w * 0.42, h * 0.34, w * 0.65, h * 0.43, w * 0.93, h * 0.48);
  ctx.strokeStyle = rgba(tintHex, alpha);
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 3]);
  ctx.stroke();
  ctx.restore();
}

function paintSubtleScaleAlbedoOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scaleW: number,
  scaleH: number,
  highlightHex: string,
  shadowHex: string,
  alpha = 0.14,
  startU = 0.22
): void {
  ctx.save();
  const startX = w * startU;
  const cols = Math.ceil((w - startX) / scaleW) + 2;
  const rows = Math.ceil(h / (scaleH * 0.52)) + 2;
  ctx.lineWidth = 1.1;

  for (let r = 0; r < rows; r++) {
    const cy = r * scaleH * 0.52;
    const rowOffset = (r % 2) * (scaleW * 0.5);
    // Fade scales gently toward extreme dorsal & ventral edges
    const vNorm = cy / h;
    const edgeFade = Math.sin(clamp(vNorm, 0, 1) * Math.PI);
    const localAlpha = alpha * (0.35 + 0.65 * edgeFade);

    for (let c = -1; c < cols; c++) {
      const cx = startX + c * scaleW + rowOffset;
      const headFade = smoothstep((cx - startX) / (w * 0.08));
      const a = localAlpha * headFade;
      if (a < 0.01) continue;

      ctx.beginPath();
      ctx.arc(cx, cy, scaleH * 0.52, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.strokeStyle = rgba(shadowHex, a * 0.9);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx - 1.2, cy - 0.8, scaleH * 0.46, -Math.PI * 0.35, Math.PI * 0.32);
      ctx.strokeStyle = rgba(highlightHex, a * 0.72);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function paintSharkGillSlits(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  mode: 'albedo' | 'bump',
  uStart = 0.24,
  uEnd = 0.34,
  vTop = 0.37,
  vBottom = 0.59
): void {
  ctx.save();
  const count = 5;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const x = w * lerp(uStart, uEnd, t);
    const topY = h * (vTop + t * 0.018);
    const botY = h * (vBottom - t * 0.022);
    const midY = (topY + botY) * 0.5;
    const curve = -w * 0.008;

    if (mode === 'albedo') {
      // Soft ambient shadow behind slit
      ctx.beginPath();
      ctx.moveTo(x, topY);
      ctx.quadraticCurveTo(x + curve, midY, x + 2, botY);
      ctx.strokeStyle = 'rgba(10, 16, 28, 0.32)';
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Deep crisp dark gill slit opening
      ctx.beginPath();
      ctx.moveTo(x, topY);
      ctx.quadraticCurveTo(x + curve, midY, x + 2, botY);
      ctx.strokeStyle = '#090e1a';
      ctx.lineWidth = 2.8;
      ctx.stroke();

      // Pale anterior flap rim highlight
      ctx.beginPath();
      ctx.moveTo(x - 2.4, topY + 2);
      ctx.quadraticCurveTo(x + curve - 2.4, midY, x - 0.6, botY - 2);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.34)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      // Deep recessed valley in bump map
      ctx.beginPath();
      ctx.moveTo(x, topY);
      ctx.quadraticCurveTo(x + curve, midY, x + 2, botY);
      ctx.strokeStyle = '#1a1a1a';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Raised anterior dermal flap lip
      ctx.beginPath();
      ctx.moveTo(x - 3.2, topY + 1);
      ctx.quadraticCurveTo(x + curve - 3.2, midY, x - 1.2, botY - 1);
      ctx.strokeStyle = '#d4d4d4';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function paintMantaVentralGillSlits(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  mode: 'albedo' | 'bump'
): void {
  // Ventral surface is v ∈ [0.5, 1.0], where v = 1.0 is ventral centerline.
  // 5 crisp gill slit pairs near u = 0.25..0.48, v = 0.72..0.93.
  ctx.save();
  const count = 5;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const x = w * lerp(0.255, 0.468, t);
    const spanShrink = 1 - t * 0.26;
    const yOuter = h * lerp(0.73, 0.785, t);
    const yInner = h * (0.925 - t * 0.012);
    const midY = (yOuter + yInner) * 0.5;
    const bow = w * 0.011 * spanShrink;

    if (mode === 'albedo') {
      ctx.beginPath();
      ctx.moveTo(x - 1, yOuter);
      ctx.quadraticCurveTo(x + bow, midY, x - 3, yInner);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.lineWidth = 7.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x - 1, yOuter);
      ctx.quadraticCurveTo(x + bow, midY, x - 3, yInner);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x - 3.6, yOuter + 3);
      ctx.quadraticCurveTo(x + bow - 3.6, midY, x - 5.4, yInner - 3);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x - 1, yOuter);
      ctx.quadraticCurveTo(x + bow, midY, x - 3, yInner);
      ctx.strokeStyle = '#202020';
      ctx.lineWidth = 5.0;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x - 4.0, yOuter + 2);
      ctx.quadraticCurveTo(x + bow - 4.0, midY, x - 6.0, yInner - 2);
      ctx.strokeStyle = '#d8d8d8';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function paintRorqualPleats(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  mode: 'albedo' | 'bump',
  grooveColor = '#0c2742',
  ridgeColor = '#dbeafe'
): void {
  // Longitudinal ventral throat pleats from u = 0.08..0.58, v = 0.62..0.98
  ctx.save();
  const pleatCount = 17;
  for (let i = 0; i < pleatCount; i++) {
    const t = i / (pleatCount - 1); // 0 = upper lateral pleat (v=0.63), 1 = ventral midline (v=0.97)
    const yBase = h * lerp(0.63, 0.97, t);
    const xStart = w * lerp(0.11, 0.075, Math.sin(t * Math.PI * 0.65));
    const xEnd = w * lerp(0.45, 0.585, Math.pow(t, 0.6));
    const yStart = yBase - h * 0.022 * (1 - t);
    const yMid = yBase + h * 0.008 * Math.sin(t * Math.PI);
    const yEnd = yBase + h * 0.014 * (1 - t);

    const drawPath = (dy: number) => {
      ctx.beginPath();
      ctx.moveTo(xStart, yStart + dy);
      ctx.bezierCurveTo(
        lerp(xStart, xEnd, 0.35),
        yMid + dy,
        lerp(xStart, xEnd, 0.72),
        yMid + dy,
        xEnd,
        yEnd + dy
      );
    };

    if (mode === 'albedo') {
      const grad = ctx.createLinearGradient(xStart, 0, xEnd, 0);
      grad.addColorStop(0, rgba(grooveColor, 0.15));
      grad.addColorStop(0.16, rgba(grooveColor, 0.62));
      grad.addColorStop(0.75, rgba(grooveColor, 0.52));
      grad.addColorStop(1, rgba(grooveColor, 0));

      drawPath(0);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.stroke();

      const ridgeGrad = ctx.createLinearGradient(xStart, 0, xEnd, 0);
      ridgeGrad.addColorStop(0, rgba(ridgeColor, 0));
      ridgeGrad.addColorStop(0.2, rgba(ridgeColor, 0.42));
      ridgeGrad.addColorStop(0.8, rgba(ridgeColor, 0.32));
      ridgeGrad.addColorStop(1, rgba(ridgeColor, 0));

      drawPath(-2.5);
      ctx.strokeStyle = ridgeGrad;
      ctx.lineWidth = 2.1;
      ctx.stroke();
    } else {
      // High-contrast 3D throat groove channel + raised rib in bump map
      const valleyGrad = ctx.createLinearGradient(xStart, 0, xEnd, 0);
      valleyGrad.addColorStop(0, 'rgba(32, 32, 32, 0)');
      valleyGrad.addColorStop(0.14, 'rgba(26, 26, 26, 0.92)');
      valleyGrad.addColorStop(0.78, 'rgba(34, 34, 34, 0.85)');
      valleyGrad.addColorStop(1, 'rgba(34, 34, 34, 0)');

      drawPath(0);
      ctx.strokeStyle = valleyGrad;
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.stroke();

      const crestGrad = ctx.createLinearGradient(xStart, 0, xEnd, 0);
      crestGrad.addColorStop(0, 'rgba(232, 232, 232, 0)');
      crestGrad.addColorStop(0.16, 'rgba(235, 235, 235, 0.88)');
      crestGrad.addColorStop(0.8, 'rgba(224, 224, 224, 0.78)');
      crestGrad.addColorStop(1, 'rgba(224, 224, 224, 0)');

      drawPath(-3.4);
      ctx.strokeStyle = crestGrad;
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ============================================================================
// Unified Turtle Hexagonal Scute Layout (Shared by Albedo & Bump Maps!)
// ============================================================================

interface ScutePoly {
  pts: [number, number][];
  cx: number;
  cy: number;
  tier: 'vertebral' | 'costal' | 'marginal';
}

function buildTurtleCarapaceScutes(w: number, h: number): ScutePoly[] {
  // Carapace occupies v ∈ [0, 0.55] => y ∈ [0, 282]
  const scutes: ScutePoly[] = [];
  const yRim = h * 0.55; // 281.6
  const yMid1 = h * 0.175; // ~90 (bottom of vertebral row)
  const yMid2 = h * 0.435; // ~223 (bottom of costal row)

  // 1. Central Vertebral Scutes (5 interlocking hexagons along dorsal spine y = 0..yMid1)
  const vXs = [0.04, 0.22, 0.41, 0.60, 0.79, 0.96];
  for (let i = 0; i < 5; i++) {
    const x0 = w * vXs[i];
    const x1 = w * vXs[i + 1];
    const xm = (x0 + x1) * 0.5;
    const inset = (x1 - x0) * 0.14;
    const pts: [number, number][] = [
      [x0, 0],
      [x1, 0],
      [x1 - inset, yMid1 * 0.82],
      [xm, yMid1 * 1.08],
      [x0 + inset, yMid1 * 0.82],
    ];
    scutes.push({ pts, cx: xm, cy: yMid1 * 0.44, tier: 'vertebral' });
  }

  // 2. Lateral Costal Scutes (4 large hexagonal/pentagonal flank shields)
  const cTopXs = [0.06, 0.22, 0.41, 0.60, 0.79, 0.94];
  const cBotXs = [0.05, 0.25, 0.46, 0.67, 0.88];
  for (let i = 0; i < 4; i++) {
    const tx0 = w * cTopXs[i + 0];
    const txMid = w * cTopXs[i + 1];
    const tx1 = w * cTopXs[i + 2];
    const bx0 = w * cBotXs[i];
    const bx1 = w * cBotXs[i + 1];
    const bxm = (bx0 + bx1) * 0.5;
    const pts: [number, number][] = [
      [tx0 + (txMid - tx0) * 0.42, yMid1 * 1.04],
      [txMid, yMid1 * 0.82],
      [tx1 - (tx1 - txMid) * 0.42, yMid1 * 1.04],
      [bx1, yMid2 * 0.95],
      [bxm, yMid2 * 1.05],
      [bx0, yMid2 * 0.95],
    ];
    const cx = (txMid + bxm) * 0.5;
    const cy = (yMid1 + yMid2) * 0.52;
    scutes.push({ pts, cx, cy, tier: 'costal' });
  }

  // Front & rear shoulder flank scutes to cover edges cleanly
  scutes.push({
    pts: [
      [0, 0],
      [w * 0.04, 0],
      [w * 0.09, yMid1 * 0.95],
      [w * 0.05, yMid2 * 0.95],
      [0, yMid2],
    ],
    cx: w * 0.035,
    cy: yMid2 * 0.48,
    tier: 'costal',
  });
  scutes.push({
    pts: [
      [w * 0.96, 0],
      [w, 0],
      [w, yMid2],
      [w * 0.88, yMid2 * 0.95],
      [w * 0.89, yMid1 * 1.0],
    ],
    cx: w * 0.945,
    cy: yMid2 * 0.5,
    tier: 'costal',
  });

  // 3. Marginal Rim Scutes (11 beveled edge plates bordering y = yMid2..yRim)
  const mCount = 11;
  for (let i = 0; i < mCount; i++) {
    const x0 = (w * i) / mCount;
    const x1 = (w * (i + 1)) / mCount;
    const xm = (x0 + x1) * 0.5;
    const pts: [number, number][] = [
      [x0, yMid2],
      [xm, yMid2 * 1.02],
      [x1, yMid2],
      [x1, yRim],
      [xm, yRim + 2],
      [x0, yRim],
    ];
    scutes.push({ pts, cx: xm, cy: (yMid2 + yRim) * 0.5, tier: 'marginal' });
  }

  return scutes;
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: [number, number][]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
}

function paintTurtleShellAlbedo(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  palette: {
    deepBorder: string;
    scuteOuter: string;
    scuteMid: string;
    sunburstGold: string;
    sunburstBright: string;
    plastronTop: string;
    plastronBottom: string;
    plastronSeam: string;
  }
): void {
  const rng = createRng(seed);
  const yRim = h * 0.55;

  // 1. Carapace base under scutes (deep dark suture tone)
  ctx.fillStyle = palette.deepBorder;
  ctx.fillRect(0, 0, w, yRim + 4);

  const scutes = buildTurtleCarapaceScutes(w, h);
  for (let sIdx = 0; sIdx < scutes.length; sIdx++) {
    const scute = scutes[sIdx];
    const radius = scute.tier === 'marginal' ? w * 0.08 : w * 0.16;

    ctx.save();
    tracePoly(ctx, scute.pts);
    ctx.clip();

    // Rich radial tortoiseshell gradient centered slightly posterior inside each scute
    const fx = scute.cx + (rng() - 0.5) * 10;
    const fy = scute.cy + (rng() - 0.5) * 8;
    const rad = ctx.createRadialGradient(fx, fy, radius * 0.06, scute.cx, scute.cy, radius * 1.05);
    rad.addColorStop(0.0, palette.sunburstBright);
    rad.addColorStop(0.28, palette.sunburstGold);
    rad.addColorStop(0.64, palette.scuteMid);
    rad.addColorStop(0.92, palette.scuteOuter);
    rad.addColorStop(1.0, palette.deepBorder);
    ctx.fillStyle = rad;
    ctx.fillRect(scute.cx - radius * 1.4, scute.cy - radius * 1.4, radius * 2.8, radius * 2.8);

    // Warm sunlit golden sunburst rays radiating from scute growth focus
    const rayCount = scute.tier === 'marginal' ? 9 : 16;
    for (let r = 0; r < rayCount; r++) {
      const angle = (r / rayCount) * Math.PI * 2 + (rng() - 0.5) * 0.22;
      const len = radius * (0.55 + rng() * 0.55);
      const spread = 0.06 + rng() * 0.08;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + Math.cos(angle - spread) * len, fy + Math.sin(angle - spread) * len);
      ctx.lineTo(fx + Math.cos(angle + spread) * len, fy + Math.sin(angle + spread) * len);
      ctx.closePath();
      const rayColor = r % 3 === 0 ? palette.sunburstBright : r % 2 === 0 ? palette.sunburstGold : palette.deepBorder;
      ctx.fillStyle = rgba(rayColor, r % 2 === 0 ? 0.34 : 0.24);
      ctx.fill();
    }

    // Subtle concentric growth rings inside scute
    for (let ring = 1; ring <= 3; ring++) {
      ctx.beginPath();
      ctx.ellipse(fx, fy, radius * ring * 0.26, radius * ring * 0.2, 0, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(palette.deepBorder, 0.16);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Beveled inner rim highlight
    tracePoly(ctx, scute.pts);
    ctx.strokeStyle = rgba(palette.sunburstBright, 0.32);
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();

    // Deeply etched dark scute border seam
    tracePoly(ctx, scute.pts);
    ctx.strokeStyle = palette.deepBorder;
    ctx.lineWidth = scute.tier === 'marginal' ? 4.0 : 5.2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Subtle carapace mottling patina
  applyOrganicMottling(ctx, w, h, seed + 51, palette.deepBorder, palette.sunburstBright, 0.16, 10, 8, 0, yRim);

  // 2. Plastron Ventral Belly (y = yRim..h, v ∈ [0.55, 1.0])
  const plGrad = ctx.createLinearGradient(0, yRim, 0, h);
  plGrad.addColorStop(0.0, mixHex(palette.plastronSeam, palette.plastronTop, 0.4));
  plGrad.addColorStop(0.08, palette.plastronTop);
  plGrad.addColorStop(0.55, mixHex(palette.plastronTop, palette.plastronBottom, 0.55));
  plGrad.addColorStop(1.0, palette.plastronBottom);
  ctx.fillStyle = plGrad;
  ctx.fillRect(0, yRim, w, h - yRim);

  // Crisp transition rim crease separating carapace from plastron
  const rimShadow = ctx.createLinearGradient(0, yRim - 4, 0, yRim + 18);
  rimShadow.addColorStop(0, rgba(palette.deepBorder, 0.75));
  rimShadow.addColorStop(0.45, rgba(palette.plastronSeam, 0.35));
  rimShadow.addColorStop(1, rgba(palette.plastronSeam, 0));
  ctx.fillStyle = rimShadow;
  ctx.fillRect(0, yRim - 4, w, 22);

  // Segmented plastron plate sutures (paired ventral shields)
  ctx.save();
  ctx.strokeStyle = rgba(palette.plastronSeam, 0.45);
  ctx.lineWidth = 2.6;
  const plSplits = [0.22, 0.40, 0.60, 0.78];
  for (const u of plSplits) {
    ctx.beginPath();
    ctx.moveTo(w * u, yRim + 4);
    ctx.quadraticCurveTo(w * (u + 0.025), lerp(yRim, h, 0.55), w * (u - 0.01), h);
    ctx.stroke();
  }
  // Longitudinal inframarginal suture line near bridge
  ctx.beginPath();
  ctx.moveTo(0, yRim + 34);
  ctx.quadraticCurveTo(w * 0.5, yRim + 46, w, yRim + 32);
  ctx.strokeStyle = rgba(palette.plastronSeam, 0.32);
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();

  applyOrganicMottling(ctx, w, h, seed + 88, palette.plastronSeam, '#ffffff', 0.1, 8, 6, yRim, h);
}

// ============================================================================
// Deterministic Blue-Ringed Octopus Ring Placement (Shared by Albedo & Emissive)
// ============================================================================

interface BlueRingSpot {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
  isOval: boolean;
}

function generateOctopusRings(w: number, h: number, seed: number): BlueRingSpot[] {
  const rng = createRng(seed + 409);
  const rings: BlueRingSpot[] = [];

  // Hand-seeded hero rings on mantle crown & upper flanks + Poisson-rejected scatter
  const attempts = 260;
  for (let i = 0; i < attempts && rings.length < 40; i++) {
    const u = 0.04 + rng() * 0.92;
    const v = 0.04 + rng() * 0.71; // Keep ventral sucker zone (v > 0.78) clean
    const x = u * w;
    const y = v * h;
    const baseR = 9 + rng() * 11;
    const isOval = rng() > 0.45;
    const rx = baseR * (isOval ? 1.18 + rng() * 0.28 : 1.0);
    const ry = baseR * (isOval ? 0.76 + rng() * 0.16 : 0.94 + rng() * 0.12);
    const minDist = (rx + ry) * 1.15 + 10;

    let tooClose = false;
    for (let j = 0; j < rings.length; j++) {
      const dx = rings[j].x - x;
      const dy = rings[j].y - y;
      if (dx * dx + dy * dy < minDist * minDist) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      rings.push({ x, y, rx, ry, rot: (rng() - 0.5) * Math.PI, isOval });
    }
  }
  return rings;
}

// ============================================================================
// High-Frequency Procedural Bump Map Generators (512 × 512)
// Neutral mid-grey = #808080, Raised = lighter, Recessed = darker
// ============================================================================

function paintFishScaleBump(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  scaleW: number,
  scaleH: number,
  intensity = 1.0,
  scalpelRidge = false
): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  // Subtle dorsal/midline musculature contour
  const bodyGrad = ctx.createLinearGradient(0, 0, 0, h);
  bodyGrad.addColorStop(0.0, '#747474');
  bodyGrad.addColorStop(0.35, '#8c8c8c');
  bodyGrad.addColorStop(0.55, '#8a8a8a');
  bodyGrad.addColorStop(1.0, '#727272');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, w, h);

  // Overlapping diamond / cycloid fish scales posterior to gill cover
  const startX = w * 0.22;
  const cols = Math.ceil((w - startX) / scaleW) + 2;
  const rows = Math.ceil(h / (scaleH * 0.5)) + 2;
  const hiAlpha = clamp(0.45 * intensity, 0.12, 0.75);
  const loAlpha = clamp(0.42 * intensity, 0.12, 0.72);

  ctx.save();
  for (let r = 0; r < rows; r++) {
    const cy = r * scaleH * 0.5;
    const rowShift = (r % 2) * (scaleW * 0.5);
    for (let c = -1; c < cols; c++) {
      const cx = startX + c * scaleW + rowShift;
      const headFade = smoothstep((cx - startX) / (w * 0.08));
      if (headFade <= 0.02) continue;

      const rad = scaleH * 0.52;
      // Soft convex scale pillow
      const g = ctx.createRadialGradient(cx - rad * 0.22, cy - rad * 0.12, 0.5, cx, cy, rad);
      g.addColorStop(0, `rgba(235, 235, 235, ${(hiAlpha * 0.55 * headFade).toFixed(3)})`);
      g.addColorStop(0.7, `rgba(140, 140, 140, ${(0.08 * headFade).toFixed(3)})`);
      g.addColorStop(1, `rgba(25, 25, 25, ${(loAlpha * 0.75 * headFade).toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, -Math.PI * 0.48, Math.PI * 0.48);
      ctx.fill();

      // Crisp posterior scale rim groove
      ctx.beginPath();
      ctx.arc(cx, cy, rad, -Math.PI * 0.44, Math.PI * 0.44);
      ctx.strokeStyle = `rgba(28, 28, 28, ${(loAlpha * headFade).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Raised scale crown bevel
      ctx.beginPath();
      ctx.arc(cx - 1.2, cy - 0.6, rad * 0.86, -Math.PI * 0.36, Math.PI * 0.36);
      ctx.strokeStyle = `rgba(235, 235, 235, ${(hiAlpha * 0.7 * headFade).toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
  }

  // Anatomical gill cover (operculum) groove & raised anterior ridge
  const gx = w * 0.255;
  ctx.beginPath();
  ctx.moveTo(gx - w * 0.024, h * 0.2);
  ctx.bezierCurveTo(gx + w * 0.042, h * 0.36, gx + w * 0.036, h * 0.64, gx - w * 0.036, h * 0.8);
  ctx.strokeStyle = 'rgba(24, 24, 24, 0.82)';
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(gx - w * 0.031, h * 0.21);
  ctx.bezierCurveTo(gx + w * 0.034, h * 0.36, gx + w * 0.028, h * 0.64, gx - w * 0.043, h * 0.79);
  ctx.strokeStyle = 'rgba(225, 225, 225, 0.68)';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Subtle anatomical lateral line indentation
  ctx.beginPath();
  ctx.moveTo(w * 0.27, h * 0.42);
  ctx.bezierCurveTo(w * 0.44, h * 0.35, w * 0.66, h * 0.44, w * 0.92, h * 0.48);
  ctx.strokeStyle = 'rgba(42, 42, 42, 0.42)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Optional Blue Tang caudal scalpel spine ridge
  if (scalpelRidge) {
    ctx.beginPath();
    ctx.ellipse(w * 0.85, h * 0.5, 18, 4.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#e8e8e8';
    ctx.fill();
    ctx.strokeStyle = '#252525';
    ctx.lineWidth = 2.0;
    ctx.stroke();
  }
  ctx.restore();

  applyBumpNoiseOverlay(ctx, w, h, seed + 17, 0.14, 18, 18);
}

function paintSharkDenticleBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  // Fine directional dermal denticle grain (horizontal hydro-striations)
  applyBumpNoiseOverlay(ctx, w, h, seed + 23, 0.18, 42, 22);
  applyBumpNoiseOverlay(ctx, w, h, seed + 41, 0.1, 14, 10);

  // Subtle lateral musculature keel
  const keel = ctx.createLinearGradient(0, h * 0.36, 0, h * 0.64);
  keel.addColorStop(0, 'rgba(220,220,220,0)');
  keel.addColorStop(0.5, 'rgba(210,210,210,0.22)');
  keel.addColorStop(1, 'rgba(220,220,220,0)');
  ctx.fillStyle = keel;
  ctx.fillRect(w * 0.34, h * 0.36, w * 0.62, h * 0.28);

  // 5 deeply sculpted vertical gill slits
  paintSharkGillSlits(ctx, w, h, 'bump', 0.24, 0.34, 0.37, 0.59);

  // Subtle battle-scar grooves on flanks
  const rng = createRng(seed + 71);
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const x0 = w * (0.38 + rng() * 0.34);
    const y0 = h * (0.18 + rng() * 0.26);
    const len = 24 + rng() * 34;
    const ang = (rng() - 0.5) * 0.7;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    ctx.strokeStyle = 'rgba(40, 40, 40, 0.42)';
    ctx.lineWidth = 2.0;
    ctx.stroke();
  }
  ctx.restore();
}

function paintWhaleSkinBump(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  hasRorqualPleats: boolean,
  hasBarnacles = false
): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  // Organic dappled cetacean blubber relief
  applyBumpNoiseOverlay(ctx, w, h, seed + 31, 0.16, 12, 10);
  applyBumpNoiseOverlay(ctx, w, h, seed + 53, 0.1, 28, 24);

  // Subtle jaw / mouthline crease
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w * 0.02, h * 0.56);
  ctx.bezierCurveTo(w * 0.12, h * 0.58, w * 0.22, h * 0.54, w * 0.29, h * 0.58);
  ctx.strokeStyle = 'rgba(35, 35, 35, 0.55)';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.restore();

  if (hasRorqualPleats) {
    paintRorqualPleats(ctx, w, h, 'bump');
  }

  if (hasBarnacles) {
    const rng = createRng(seed + 199);
    for (let i = 0; i < 28; i++) {
      const bx = w * (0.04 + rng() * 0.26);
      const by = h * (0.14 + rng() * 0.52);
      const r = 2.2 + rng() * 3.5;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = '#d8d8d8';
      ctx.fill();
      ctx.strokeStyle = '#3c3c3c';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
}

function paintMantaSkinBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  const ySplit = h * 0.5;
  // Dorsal (y = 0..256): velvety dermal micro-grain + subtle radiating wing cartilage ribs
  applyBumpNoiseOverlay(ctx, w, h, seed + 61, 0.15, 22, 18, 0, ySplit);

  ctx.save();
  // Central dorsal ridge along v = 0
  const spineGrad = ctx.createLinearGradient(0, 0, 0, h * 0.09);
  spineGrad.addColorStop(0, 'rgba(215, 215, 215, 0.45)');
  spineGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(w * 0.12, 0, w * 0.78, h * 0.09);

  // Subtle wing radial cartilage lines on dorsal surface
  for (let i = 0; i < 12; i++) {
    const u0 = 0.24 + i * 0.052;
    ctx.beginPath();
    ctx.moveTo(w * u0, h * 0.05);
    ctx.quadraticCurveTo(w * (u0 + 0.04), h * 0.24, w * (u0 + 0.09), ySplit - 6);
    ctx.strokeStyle = 'rgba(195, 195, 195, 0.22)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  // Ventral (y = 256..512): smooth satin belly + 5 recessed gill slits
  applyBumpNoiseOverlay(ctx, w, h, seed + 79, 0.08, 16, 16, ySplit, h);
  paintMantaVentralGillSlits(ctx, w, h, 'bump');
  ctx.restore();
}

function paintTurtleShellBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  const yRim = h * 0.55;
  ctx.fillStyle = '#202020';
  ctx.fillRect(0, 0, w, yRim + 2);

  // Carapace hexagonal beveled scutes matching albedo pixel-for-pixel
  const scutes = buildTurtleCarapaceScutes(w, h);
  for (const scute of scutes) {
    const radius = scute.tier === 'marginal' ? w * 0.08 : w * 0.16;
    ctx.save();
    tracePoly(ctx, scute.pts);
    ctx.clip();

    // Raised convex beveled dome per scute
    const g = ctx.createRadialGradient(scute.cx, scute.cy, radius * 0.05, scute.cx, scute.cy, radius * 1.05);
    g.addColorStop(0.0, '#eaeaea');
    g.addColorStop(0.55, '#c4c4c4');
    g.addColorStop(0.86, '#8c8c8c');
    g.addColorStop(1.0, '#3a3a3a');
    ctx.fillStyle = g;
    ctx.fillRect(scute.cx - radius * 1.4, scute.cy - radius * 1.4, radius * 2.8, radius * 2.8);

    // Subtle concentric growth ridges
    for (let ring = 1; ring <= 4; ring++) {
      ctx.beginPath();
      ctx.ellipse(scute.cx, scute.cy, radius * ring * 0.21, radius * ring * 0.16, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(42, 42, 42, 0.22)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // Subtle radial striations
    for (let a = 0; a < 14; a++) {
      const ang = (a / 14) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(scute.cx, scute.cy);
      ctx.lineTo(scute.cx + Math.cos(ang) * radius, scute.cy + Math.sin(ang) * radius);
      ctx.strokeStyle = a % 2 === 0 ? 'rgba(240, 240, 240, 0.16)' : 'rgba(45, 45, 45, 0.14)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();

    // Deeply etched suture channel
    tracePoly(ctx, scute.pts);
    ctx.strokeStyle = '#181818';
    ctx.lineWidth = scute.tier === 'marginal' ? 4.4 : 5.6;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Plastron (y = yRim..h) smooth segmented ventral plates
  ctx.fillStyle = '#929292';
  ctx.fillRect(0, yRim, w, h - yRim);

  // Carapace-to-plastron rim groove
  ctx.fillStyle = '#242424';
  ctx.fillRect(0, yRim - 2, w, 5);

  ctx.save();
  ctx.strokeStyle = '#484848';
  ctx.lineWidth = 3.2;
  for (const u of [0.22, 0.40, 0.60, 0.78]) {
    ctx.beginPath();
    ctx.moveTo(w * u, yRim + 3);
    ctx.quadraticCurveTo(w * (u + 0.025), lerp(yRim, h, 0.55), w * (u - 0.01), h);
    ctx.stroke();
  }
  ctx.restore();

  applyBumpNoiseOverlay(ctx, w, h, seed + 109, 0.1, 18, 18);
}

function paintSeahorseArmorBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.fillStyle = '#767676';
  ctx.fillRect(0, 0, w, h);

  // ~22 raised segmented bony trunk armor rings along u = 0.12..0.98
  const ringCount = 22;
  const startX = w * 0.12;
  const ringStep = (w - startX) / ringCount;

  for (let i = 0; i < ringCount; i++) {
    const xCenter = startX + (i + 0.5) * ringStep;
    const g = ctx.createLinearGradient(xCenter - ringStep * 0.5, 0, xCenter + ringStep * 0.5, 0);
    g.addColorStop(0.0, '#2a2a2a');
    g.addColorStop(0.24, '#a6a6a6');
    g.addColorStop(0.5, '#ebebeb');
    g.addColorStop(0.76, '#a6a6a6');
    g.addColorStop(1.0, '#2a2a2a');
    ctx.fillStyle = g;
    ctx.fillRect(xCenter - ringStep * 0.5, 0, ringStep + 1, h);
  }

  // Longitudinal octagonal armored keel ridges
  const keelVs = [0.16, 0.44, 0.74];
  for (const kv of keelVs) {
    const ky = h * kv;
    const kg = ctx.createLinearGradient(0, ky - 14, 0, ky + 14);
    kg.addColorStop(0, 'rgba(255,255,255,0)');
    kg.addColorStop(0.5, 'rgba(240,240,240,0.45)');
    kg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = kg;
    ctx.fillRect(startX, ky - 14, w - startX, 28);

    // Raised dermal tubercle nodes at every ring × keel intersection
    for (let i = 0; i < ringCount; i++) {
      const xCenter = startX + (i + 0.5) * ringStep;
      const tr = 4.6;
      const tg = ctx.createRadialGradient(xCenter, ky, 0.6, xCenter, ky, tr);
      tg.addColorStop(0, '#ffffff');
      tg.addColorStop(0.65, '#c0c0c0');
      tg.addColorStop(1, 'rgba(40,40,40,0)');
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.arc(xCenter, ky, tr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  applyBumpNoiseOverlay(ctx, w, h, seed + 131, 0.14, 24, 20);
}

function paintOctopusSkinBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  // Velvety organic cephalopod dermal granules & papillae
  applyBumpNoiseOverlay(ctx, w, h, seed + 149, 0.2, 26, 26, 0, h * 0.8);
  const rng = createRng(seed + 157);
  for (let i = 0; i < 85; i++) {
    const x = rng() * w;
    const y = rng() * h * 0.78;
    const r = 2.5 + rng() * 5.5;
    const g = ctx.createRadialGradient(x, y, 0.4, x, y, r);
    g.addColorStop(0, 'rgba(220,220,220,0.48)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle rounded ventral sucker dimples along underside (v > 0.82)
  for (let i = 0; i < 24; i++) {
    const sx = w * (0.06 + (i / 24) * 0.9);
    const sy = h * (0.87 + (i % 2) * 0.06);
    ctx.beginPath();
    ctx.arc(sx, sy, 6.2, 0, Math.PI * 2);
    ctx.fillStyle = '#bdbdbd';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx, sy, 3.0, 0, Math.PI * 2);
    ctx.fillStyle = '#3c3c3c';
    ctx.fill();
  }
}

function paintPufferSkinBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  // Dimpled dorsal skin with small circular spine-socket dimples (v < 0.58)
  applyBumpNoiseOverlay(ctx, w, h, seed + 163, 0.18, 22, 20, 0, h * 0.6);
  const rng = createRng(seed + 173);
  for (let i = 0; i < 110; i++) {
    const x = w * (0.08 + rng() * 0.84);
    const y = h * (0.04 + rng() * 0.52);
    const r = 3.2 + rng() * 2.8;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(225, 225, 225, 0.58)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(38, 38, 38, 0.72)';
    ctx.fill();
  }

  // Elastic ribbed ventral belly grooves (v > 0.58)
  const ribCount = 14;
  for (let i = 0; i < ribCount; i++) {
    const y = h * lerp(0.61, 0.97, i / (ribCount - 1));
    ctx.beginPath();
    ctx.moveTo(w * 0.08, y);
    ctx.quadraticCurveTo(w * 0.5, y + 6, w * 0.88, y);
    ctx.strokeStyle = 'rgba(42, 42, 42, 0.42)';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(w * 0.08, y - 3);
    ctx.quadraticCurveTo(w * 0.5, y + 3, w * 0.88, y - 3);
    ctx.strokeStyle = 'rgba(218, 218, 218, 0.36)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }
}

function paintAnglerSkinBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.fillStyle = '#787878';
  ctx.fillRect(0, 0, w, h);

  // Heavy craggy abyssal roughness
  applyBumpNoiseOverlay(ctx, w, h, seed + 181, 0.34, 16, 16);
  applyBumpNoiseOverlay(ctx, w, h, seed + 193, 0.24, 34, 34);

  // Prominent organic dermal warts / tubercles
  const rng = createRng(seed + 197);
  for (let i = 0; i < 95; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const r = 4.5 + rng() * 11;
    const g = ctx.createRadialGradient(x - r * 0.15, y - r * 0.15, 0.5, x, y, r);
    g.addColorStop(0, '#f2f2f2');
    g.addColorStop(0.55, '#b8b8b8');
    g.addColorStop(0.85, '#383838');
    g.addColorStop(1, 'rgba(60, 60, 60, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Deep craggy jaw folds near snout / mouth (u < 0.34)
  ctx.save();
  for (let i = 0; i < 6; i++) {
    const u0 = 0.04 + i * 0.048;
    ctx.beginPath();
    ctx.moveTo(w * u0, h * 0.32);
    ctx.quadraticCurveTo(w * (u0 + 0.03), h * 0.54, w * (u0 - 0.01), h * 0.78);
    ctx.strokeStyle = 'rgba(22, 22, 22, 0.68)';
    ctx.lineWidth = 3.5;
    ctx.stroke();
  }
  ctx.restore();
}

function paintJellyBump(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  // 16 strictly periodic radial canal ridges from apex (v=0) to rim (v=1)
  const spokes = 16;
  for (let i = 0; i < spokes; i++) {
    const x = (i / spokes) * w;
    const drawSpoke = (sx: number) => {
      const g = ctx.createLinearGradient(sx - 6, 0, sx + 6, 0);
      g.addColorStop(0, 'rgba(128,128,128,0)');
      g.addColorStop(0.5, 'rgba(218,218,218,0.55)');
      g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx - 6, h * 0.05, 12, h * 0.92);
    };
    drawSpoke(x);
    if (i === 0) drawSpoke(w);
  }

  // Subtle scalloped lappet waves along bell rim (v = 0.84..1.0)
  for (let i = 0; i < 8; i++) {
    const cx = ((i + 0.5) / 8) * w;
    const g = ctx.createRadialGradient(cx, h * 0.96, 4, cx, h * 0.96, w * 0.08);
    g.addColorStop(0, 'rgba(230,230,230,0.45)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - w * 0.09, h * 0.82, w * 0.18, h * 0.18);
  }
}

function paintHexCarapaceBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number, hexRadius = 22): void {
  ctx.fillStyle = '#363636';
  ctx.fillRect(0, 0, w, h);

  const dx = hexRadius * 1.732;
  const dy = hexRadius * 1.5;
  const cols = Math.ceil(w / dx) + 2;
  const rows = Math.ceil(h / dy) + 2;

  for (let r = -1; r < rows; r++) {
    for (let c = -1; c < cols; c++) {
      const cx = c * dx + (r % 2 === 0 ? 0 : dx * 0.5);
      const cy = r * dy;

      ctx.save();
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const px = cx + Math.cos(a) * (hexRadius * 0.93);
        const py = cy + Math.sin(a) * (hexRadius * 0.93);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, hexRadius);
      g.addColorStop(0.0, '#e8e8e8');
      g.addColorStop(0.65, '#bdbdbd');
      g.addColorStop(0.92, '#707070');
      g.addColorStop(1.0, '#323232');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#222222';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }
  }
  applyBumpNoiseOverlay(ctx, w, h, seed + 211, 0.12, 22, 22);
}

function paintNautilusShellBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.fillStyle = '#848484';
  ctx.fillRect(0, 0, w, h);

  // Calcareous shell radial growth ribs running vertically across u (longitudinal spiral UV)
  const ribCount = 52;
  for (let i = 0; i < ribCount; i++) {
    const x = (i / ribCount) * w;
    const rw = w / ribCount;
    const g = ctx.createLinearGradient(x, 0, x + rw, 0);
    g.addColorStop(0.0, '#5a5a5a');
    g.addColorStop(0.35, '#bcbcbc');
    g.addColorStop(0.68, '#d4d4d4');
    g.addColorStop(1.0, '#5a5a5a');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, rw + 0.5, h);
  }

  // Subtle recessed umbilical shadow depression along v → 1.0
  const umb = ctx.createLinearGradient(0, h * 0.78, 0, h);
  umb.addColorStop(0, 'rgba(40, 40, 40, 0)');
  umb.addColorStop(1, 'rgba(30, 30, 30, 0.55)');
  ctx.fillStyle = umb;
  ctx.fillRect(0, h * 0.78, w, h * 0.22);

  applyBumpNoiseOverlay(ctx, w, h, seed + 223, 0.08, 28, 16);
}

function paintCrustaceanArmorBump(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  style: 'crab' | 'mantis' | 'lobster' | 'shrimp'
): void {
  ctx.fillStyle = '#828282';
  ctx.fillRect(0, 0, w, h);

  if (style === 'crab') {
    // Knobby spider crab carapace tubercles & grooves
    applyBumpNoiseOverlay(ctx, w, h, seed + 233, 0.26, 14, 14);
    const rng = createRng(seed + 241);
    for (let i = 0; i < 110; i++) {
      const x = rng() * w;
      const y = rng() * h * 0.75;
      const r = 3.5 + rng() * 8.5;
      const g = ctx.createRadialGradient(x, y, 0.5, x, y, r);
      g.addColorStop(0, '#f4f4f4');
      g.addColorStop(0.6, '#b0b0b0');
      g.addColorStop(0.88, '#3a3a3a');
      g.addColorStop(1, 'rgba(60,60,60,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Segmented overlapping chitin armor tergites (mantis / lobster / shrimp)
    const segCount = style === 'shrimp' ? 7 : 8;
    const startU = style === 'lobster' ? 0.36 : 0.32;
    const segW = (w * (1 - startU)) / segCount;

    // Smooth glossy anterior cephalothorax shield (u = 0..startU)
    const headGrad = ctx.createLinearGradient(0, 0, w * startU, 0);
    headGrad.addColorStop(0, '#969696');
    headGrad.addColorStop(0.85, '#b8b8b8');
    headGrad.addColorStop(1, '#323232');
    ctx.fillStyle = headGrad;
    ctx.fillRect(0, 0, w * startU, h);

    for (let i = 0; i < segCount; i++) {
      const x0 = w * startU + i * segW;
      const sg = ctx.createLinearGradient(x0, 0, x0 + segW, 0);
      sg.addColorStop(0.0, '#2a2a2a');
      sg.addColorStop(0.18, '#a4a4a4');
      sg.addColorStop(0.74, '#dcdcdc');
      sg.addColorStop(0.92, '#b0b0b0');
      sg.addColorStop(1.0, '#242424');
      ctx.fillStyle = sg;
      ctx.fillRect(x0, 0, segW + 1, h);
    }

    if (style === 'lobster') {
      // Spiny lobster knobby anterior carapace spines
      const rng = createRng(seed + 257);
      for (let i = 0; i < 42; i++) {
        const x = w * (0.04 + rng() * 0.30);
        const y = h * (0.06 + rng() * 0.65);
        const r = 3 + rng() * 5;
        const g = ctx.createRadialGradient(x, y, 0.4, x, y, r);
        g.addColorStop(0, '#f5f5f5');
        g.addColorStop(0.7, '#999999');
        g.addColorStop(1, 'rgba(30,30,30,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    applyBumpNoiseOverlay(ctx, w, h, seed + 263, 0.12, 24, 20);
  }
}

function paintSunfishDermalBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  // Heavy rough pebbled Mola mola dermal hide
  applyBumpNoiseOverlay(ctx, w, h, seed + 271, 0.28, 38, 38);
  applyBumpNoiseOverlay(ctx, w, h, seed + 277, 0.22, 14, 14);

  // Scalloped vertical clavus rudder lobes along rear u = 0.82..1.0
  const lobes = 9;
  for (let i = 0; i < lobes; i++) {
    const y = ((i + 0.5) / lobes) * h;
    const g = ctx.createRadialGradient(w * 0.91, y, 4, w * 0.91, y, h * 0.075);
    g.addColorStop(0, '#dcdcdc');
    g.addColorStop(0.65, '#8a8a8a');
    g.addColorStop(1, '#323232');
    ctx.fillStyle = g;
    ctx.fillRect(w * 0.80, y - h * 0.06, w * 0.20, h * 0.12);
  }
}

function paintEelSmoothSkinBump(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  hasJawPleats = false
): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  // Smooth muscular serpentine hide with subtle vertical flexural skin folds
  applyBumpNoiseOverlay(ctx, w, h, seed + 283, 0.14, 24, 14);
  for (let i = 0; i < 32; i++) {
    const x = w * (0.12 + (i / 32) * 0.84);
    ctx.beginPath();
    ctx.moveTo(x, h * 0.08);
    ctx.quadraticCurveTo(x + 4, h * 0.5, x, h * 0.92);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(205, 205, 205, 0.16)' : 'rgba(45, 45, 45, 0.16)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  if (hasJawPleats) {
    // Stretchy pelican-eel ventral throat pouch folds (u = 0.04..0.38, v = 0.55..0.98)
    for (let i = 0; i < 12; i++) {
      const y = h * lerp(0.56, 0.96, i / 11);
      ctx.beginPath();
      ctx.moveTo(w * 0.03, y);
      ctx.quadraticCurveTo(w * 0.20, y + 6, w * 0.40, y - 4);
      ctx.strokeStyle = 'rgba(24, 24, 24, 0.72)';
      ctx.lineWidth = 3.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w * 0.03, y - 3);
      ctx.quadraticCurveTo(w * 0.20, y + 3, w * 0.40, y - 7);
      ctx.strokeStyle = 'rgba(218, 218, 218, 0.65)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }
}

function paintDunkleosteusArmorBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  // Rugged rear Devonian hide (u = 0.44..1.0)
  ctx.fillStyle = '#7c7c7c';
  ctx.fillRect(0, 0, w, h);
  applyBumpNoiseOverlay(ctx, w, h, seed + 293, 0.24, 26, 20, 0, h);

  // Heavy raised armored bony thoracic & skull plates (u = 0.0..0.46)
  const armorW = w * 0.46;
  const plateGrad = ctx.createLinearGradient(0, 0, armorW, 0);
  plateGrad.addColorStop(0.0, '#c2c2c2');
  plateGrad.addColorStop(0.84, '#d8d8d8');
  plateGrad.addColorStop(0.95, '#ececec');
  plateGrad.addColorStop(1.0, '#262626');
  ctx.fillStyle = plateGrad;
  ctx.fillRect(0, 0, armorW, h);

  // Carved interlocking Devonian bony armor suture seams
  ctx.save();
  ctx.strokeStyle = '#181818';
  ctx.lineWidth = 5.0;
  ctx.lineJoin = 'round';
  const seams: [number, number, number, number, number, number][] = [
    [0.16, 0.0, 0.20, 0.28, 0.14, 0.54],
    [0.30, 0.0, 0.34, 0.34, 0.28, 0.72],
    [0.44, 0.0, 0.46, 0.46, 0.39, 0.96],
    [0.04, 0.42, 0.24, 0.38, 0.45, 0.46],
    [0.14, 0.68, 0.28, 0.64, 0.42, 0.72],
  ];
  for (const [u0, v0, uc, vc, u1, v1] of seams) {
    ctx.beginPath();
    ctx.moveTo(w * u0, h * v0);
    ctx.quadraticCurveTo(w * uc, h * vc, w * u1, h * v1);
    ctx.stroke();

    // Beveled raised edge next to seam
    ctx.beginPath();
    ctx.moveTo(w * u0 - 3, h * v0);
    ctx.quadraticCurveTo(w * uc - 3, h * vc, w * u1 - 3, h * v1);
    ctx.strokeStyle = '#f2f2f2';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.strokeStyle = '#181818';
    ctx.lineWidth = 5.0;
  }

  // Forged bony dermal tubercles / rivets along armor edges
  const rng = createRng(seed + 311);
  for (let i = 0; i < 55; i++) {
    const x = w * (0.04 + rng() * 0.40);
    const y = h * (0.05 + rng() * 0.82);
    const r = 2.5 + rng() * 3.8;
    const rg = ctx.createRadialGradient(x - 1, y - 1, 0.3, x, y, r);
    rg.addColorStop(0, '#ffffff');
    rg.addColorStop(0.65, '#b8b8b8');
    rg.addColorStop(1, '#2a2a2a');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function paintAnomalocarisSegmentBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  ctx.fillStyle = '#7e7e7e';
  ctx.fillRect(0, 0, w, h);

  // 11 articulated Cambrian dorsal tergite armor rings along u = 0.16..0.92
  const segCount = 11;
  const x0 = w * 0.16;
  const segW = (w * 0.76) / segCount;
  for (let i = 0; i < segCount; i++) {
    const sx = x0 + i * segW;
    const g = ctx.createLinearGradient(sx, 0, sx + segW, 0);
    g.addColorStop(0.0, '#282828');
    g.addColorStop(0.22, '#a8a8a8');
    g.addColorStop(0.62, '#e8e8e8');
    g.addColorStop(0.88, '#9c9c9c');
    g.addColorStop(1.0, '#242424');
    ctx.fillStyle = g;
    ctx.fillRect(sx, 0, segW + 1, h);
  }
  applyBumpNoiseOverlay(ctx, w, h, seed + 317, 0.14, 20, 18);
}

function paintBenthicWartyBump(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number, strength = 0.25): void {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  applyBumpNoiseOverlay(ctx, w, h, seed + 331, strength, 18, 18);
  const rng = createRng(seed + 337);
  for (let i = 0; i < 65; i++) {
    const x = rng() * w;
    const y = rng() * h * 0.72;
    const r = 3 + rng() * 7;
    const g = ctx.createRadialGradient(x, y, 0.5, x, y, r);
    g.addColorStop(0, '#dcdcdc');
    g.addColorStop(0.7, '#909090');
    g.addColorStop(1, 'rgba(60,60,60,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ============================================================================
// Anatomical Fin Albedo & Alpha Generator (256 × 256)
// x = 0: Fleshy fin base | x = 256: Outer membranous fin edge/tip
// ============================================================================

interface FinSpec {
  baseColor: string;
  midColor: string;
  tipColor: string;
  rayColor: string;
  rimBorderColor?: string;
  rimBorderStart?: number;
  whiteHairlineTip?: boolean;
  /** 'solid' for shark/whale/manta/turtle flippers; 'membrane' for bony reef fins; 'gossamer' for tetra/koi/jelly */
  opacityStyle: 'solid' | 'membrane' | 'gossamer';
  rayCount: number;
  bandedZebra?: { dark: string; light: string };
  turtleScales?: { scaleDark: string; scaleMid: string; suture: string };
  blacktipDip?: boolean;
  speckleColor?: string;
  sailfishSpots?: boolean;
  bettaSilk?: boolean;
  mantisRainbow?: boolean;
  parrotRainbow?: boolean;
}

function resolveFinSpec(species: FishSpecies): FinSpec {
  const id = species.id;
  const finStyle = species.traits?.finStyle;

  if (id === 'clownfish') {
    return {
      baseColor: '#ea580c',
      midColor: '#fb923c',
      tipColor: '#f97316',
      rayColor: '#fed7aa',
      rimBorderColor: '#090d16',
      rimBorderStart: 0.76,
      whiteHairlineTip: true,
      opacityStyle: 'membrane',
      rayCount: 15,
    };
  }
  if (id === 'neon-tetra' || id === 'cardinal-tetra') {
    return {
      baseColor: '#bae6fd',
      midColor: '#e0f2fe',
      tipColor: '#f8fafc',
      rayColor: '#ffffff',
      opacityStyle: 'gossamer',
      rayCount: 13,
    };
  }
  if (id === 'blue-tang') {
    return {
      baseColor: '#1d4ed8',
      midColor: '#facc15',
      tipColor: '#fde047',
      rayColor: '#fef9c3',
      rimBorderColor: '#0b1120',
      rimBorderStart: 0.88,
      opacityStyle: 'membrane',
      rayCount: 16,
    };
  }
  if (id === 'manta-ray' || id === 'spotted-eagle-ray') {
    return {
      baseColor: '#172554',
      midColor: '#1e3a5f',
      tipColor: '#64748b',
      rayColor: '#94a3b8',
      opacityStyle: 'solid',
      rayCount: 10,
    };
  }
  if (id === 'great-white-shark') {
    return {
      baseColor: '#475569',
      midColor: '#64748b',
      tipColor: '#1e293b',
      rayColor: '#94a3b8',
      opacityStyle: 'solid',
      rayCount: 12,
    };
  }
  if (id === 'blacktip-shark' || finStyle === 'blacktip') {
    return {
      baseColor: '#64748b',
      midColor: '#94a3b8',
      tipColor: '#090d16',
      rayColor: '#cbd5e1',
      opacityStyle: 'solid',
      rayCount: 12,
      blacktipDip: true,
    };
  }
  if (species.kind === 'shark') {
    return {
      baseColor: species.primaryColor,
      midColor: mixHex(species.primaryColor, species.secondaryColor, 0.35),
      tipColor: darkenHex(species.secondaryColor, 0.25),
      rayColor: lightenHex(species.primaryColor, 0.25),
      opacityStyle: 'solid',
      rayCount: 12,
    };
  }
  if (id === 'humpback-whale') {
    return {
      baseColor: '#e2e8f0',
      midColor: '#f8fafc',
      tipColor: '#cbd5e1',
      rayColor: '#ffffff',
      opacityStyle: 'solid',
      rayCount: 8,
      speckleColor: '#1e293b',
    };
  }
  if (id === 'blue-whale' || species.kind === 'whale') {
    return {
      baseColor: mixHex(species.primaryColor, species.secondaryColor, 0.35),
      midColor: species.primaryColor,
      tipColor: mixHex(species.primaryColor, species.accentColor, 0.45),
      rayColor: species.accentColor,
      opacityStyle: 'solid',
      rayCount: 9,
      speckleColor: species.accentColor,
    };
  }
  if (id === 'moon-jelly' || species.kind === 'jellyfish') {
    return {
      baseColor: species.primaryColor,
      midColor: species.secondaryColor,
      tipColor: species.accentColor,
      rayColor: '#ffffff',
      opacityStyle: 'gossamer',
      rayCount: 14,
    };
  }
  if (id === 'pearl-turtle') {
    return {
      baseColor: '#065f46',
      midColor: '#10b981',
      tipColor: '#34d399',
      rayColor: '#fef3c7',
      opacityStyle: 'solid',
      rayCount: 8,
      turtleScales: { scaleDark: '#064e3b', scaleMid: '#0f766e', suture: '#fef3c7' },
    };
  }
  if (id === 'hawksbill-turtle' || species.kind === 'turtle') {
    return {
      baseColor: '#78350f',
      midColor: '#b45309',
      tipColor: '#d97706',
      rayColor: '#fde68a',
      opacityStyle: 'solid',
      rayCount: 8,
      turtleScales: { scaleDark: '#451a03', scaleMid: '#92400e', suture: '#fef3c7' },
    };
  }
  if (id === 'sea-horse' || species.kind === 'seahorse') {
    return {
      baseColor: species.primaryColor,
      midColor: lightenHex(species.primaryColor, 0.3),
      tipColor: species.accentColor,
      rayColor: '#fffbeb',
      opacityStyle: 'gossamer',
      rayCount: 14,
    };
  }
  if (id === 'blue-ringed-octopus' || species.kind === 'octopus') {
    return {
      baseColor: species.primaryColor,
      midColor: lightenHex(species.primaryColor, 0.2),
      tipColor: mixHex(species.primaryColor, '#fef3c7', 0.45),
      rayColor: species.accentColor,
      opacityStyle: 'membrane',
      rayCount: 10,
      speckleColor: species.accentColor,
    };
  }
  if (id === 'angel-fish') {
    return {
      baseColor: '#e2e8f0',
      midColor: '#facc15',
      tipColor: '#38bdf8',
      rayColor: '#ffffff',
      rimBorderColor: '#0f172a',
      rimBorderStart: 0.84,
      opacityStyle: 'gossamer',
      rayCount: 22,
    };
  }
  if (id === 'golden-koi' || id === 'tancho-koi') {
    return {
      baseColor: '#fffbeb',
      midColor: '#fafaf9',
      tipColor: '#ffffff',
      rayColor: '#ffffff',
      opacityStyle: 'gossamer',
      rayCount: 20,
    };
  }
  if (id === 'puffer-fish' || species.kind === 'pufferfish') {
    return {
      baseColor: mixHex(species.primaryColor, '#fef3c7', 0.45),
      midColor: '#fef9c3',
      tipColor: '#ffffff',
      rayColor: '#fef08a',
      opacityStyle: 'gossamer',
      rayCount: 14,
    };
  }
  if (id === 'lion-fish' || species.kind === 'lionfish') {
    return {
      baseColor: '#9f1239',
      midColor: '#e11d48',
      tipColor: '#fff1f2',
      rayColor: '#ffffff',
      opacityStyle: 'membrane',
      rayCount: 16,
      bandedZebra: { dark: '#881337', light: '#fff1f2' },
    };
  }
  if (id === 'anglerfish' || species.kind === 'anglerfish') {
    return {
      baseColor: '#1e1b4b',
      midColor: '#312e81',
      tipColor: '#0f172a',
      rayColor: '#94a3b8',
      opacityStyle: 'membrane',
      rayCount: 13,
    };
  }

  // ---- Phase-2 Bespoke Fin Specs (all 17 remaining kinds / 49 species) ----
  if (id === 'halfmoon-betta' || species.kind === 'betta') {
    return {
      baseColor: '#4338ca',
      midColor: '#ec4899',
      tipColor: '#67e8f9',
      rayColor: '#f5d0fe',
      opacityStyle: 'gossamer',
      rayCount: 26,
      bettaSilk: true,
    };
  }
  if (id === 'moorish-idol' || species.kind === 'moorish-idol') {
    return {
      baseColor: '#0f172a',
      midColor: '#f8fafc',
      tipColor: '#fef9c3',
      rayColor: '#ffffff',
      rimBorderColor: '#090d16',
      rimBorderStart: 0.88,
      opacityStyle: 'gossamer',
      rayCount: 18,
    };
  }
  if (id === 'sailfish') {
    return {
      baseColor: '#1e1b4b',
      midColor: '#2563eb',
      tipColor: '#38bdf8',
      rayColor: '#bae6fd',
      opacityStyle: 'membrane',
      rayCount: 22,
      sailfishSpots: true,
    };
  }
  if (id === 'swordfish' || id === 'barracuda') {
    return {
      baseColor: id === 'swordfish' ? '#334155' : '#64748b',
      midColor: id === 'swordfish' ? '#1e293b' : '#94a3b8',
      tipColor: '#0f172a',
      rayColor: '#e2e8f0',
      opacityStyle: 'solid',
      rayCount: 14,
    };
  }
  if (id === 'yellowfin-tuna') {
    return {
      baseColor: '#eab308',
      midColor: '#facc15',
      tipColor: '#fef08a',
      rayColor: '#ffffff',
      rimBorderColor: '#1e293b',
      rimBorderStart: 0.90,
      opacityStyle: 'solid',
      rayCount: 14,
    };
  }
  if (id === 'mahi-mahi') {
    return {
      baseColor: '#059669',
      midColor: '#06b6d4',
      tipColor: '#facc15',
      rayColor: '#a7f3d0',
      opacityStyle: 'membrane',
      rayCount: 20,
      speckleColor: '#1d4ed8',
    };
  }
  if (id === 'bluefin-tuna' || id === 'blue-mackerel' || id === 'atlantic-bonito') {
    return {
      baseColor: '#1e3a8a',
      midColor: '#334155',
      tipColor: '#0f172a',
      rayColor: '#bae6fd',
      opacityStyle: 'solid',
      rayCount: 14,
    };
  }
  if (id === 'golden-trevally' || id === 'yellowtail-amberjack') {
    return {
      baseColor: '#eab308',
      midColor: '#fde047',
      tipColor: '#fef9c3',
      rayColor: '#ffffff',
      opacityStyle: 'membrane',
      rayCount: 16,
    };
  }
  if (id === 'parrotfish') {
    return {
      baseColor: '#06b6d4',
      midColor: '#10b981',
      tipColor: '#f472b6',
      rayColor: '#a7f3d0',
      opacityStyle: 'membrane',
      rayCount: 16,
      parrotRainbow: true,
    };
  }
  if (id === 'humphead-wrasse') {
    return {
      baseColor: '#0d9488',
      midColor: '#0ea5e9',
      tipColor: '#fde047',
      rayColor: '#bae6fd',
      opacityStyle: 'membrane',
      rayCount: 16,
      speckleColor: '#facc15',
    };
  }
  if (id === 'coral-grouper') {
    return {
      baseColor: '#b91c1c',
      midColor: '#dc2626',
      tipColor: '#ef4444',
      rayColor: '#fca5a5',
      rimBorderColor: '#1d4ed8',
      rimBorderStart: 0.90,
      opacityStyle: 'membrane',
      rayCount: 16,
      speckleColor: '#38bdf8',
    };
  }
  if (id === 'red-snapper' || id === 'bigeye-scad') {
    return {
      baseColor: '#dc2626',
      midColor: '#fb7185',
      tipColor: id === 'bigeye-scad' ? '#fde047' : '#fecdd3',
      rayColor: '#fff1f2',
      opacityStyle: 'membrane',
      rayCount: 15,
    };
  }
  if (id === 'clown-triggerfish') {
    return {
      baseColor: '#0f172a',
      midColor: '#fef08a',
      tipColor: '#fef9c3',
      rayColor: '#ffffff',
      rimBorderColor: '#f59e0b',
      rimBorderStart: 0.86,
      opacityStyle: 'membrane',
      rayCount: 16,
    };
  }
  if (id === 'picasso-triggerfish') {
    return {
      baseColor: '#f5f5f4',
      midColor: '#fde68a',
      tipColor: '#bae6fd',
      rayColor: '#ffffff',
      opacityStyle: 'membrane',
      rayCount: 16,
    };
  }
  if (species.kind === 'butterflyfish') {
    return {
      baseColor: id === 'copperband-butterfly' ? '#f97316' : '#facc15',
      midColor: id === 'copperband-butterfly' ? '#fed7aa' : '#fde047',
      tipColor: '#fef9c3',
      rayColor: '#ffffff',
      rimBorderColor: id === 'threadfin-butterfly' || id === 'raccoon-butterfly' ? '#0f172a' : undefined,
      rimBorderStart: 0.88,
      opacityStyle: 'membrane',
      rayCount: 16,
    };
  }
  if (species.kind === 'boxfish') {
    return {
      baseColor: '#fde047',
      midColor: '#fef9c3',
      tipColor: '#ffffff',
      rayColor: '#fef08a',
      opacityStyle: 'gossamer',
      rayCount: 13,
    };
  }
  if (id === 'giant-oarfish' || species.kind === 'oarfish') {
    return {
      baseColor: '#dc2626',
      midColor: '#ef4444',
      tipColor: '#fb7185',
      rayColor: '#fecdd3',
      opacityStyle: 'gossamer',
      rayCount: 22,
    };
  }
  if (id === 'ribbon-eel') {
    return {
      baseColor: '#eab308',
      midColor: '#facc15',
      tipColor: '#fef08a',
      rayColor: '#ffffff',
      opacityStyle: 'membrane',
      rayCount: 18,
    };
  }
  if (species.kind === 'ribbon-eel') {
    return {
      baseColor: species.primaryColor,
      midColor: mixHex(species.primaryColor, species.secondaryColor, 0.4),
      tipColor: species.accentColor,
      rayColor: lightenHex(species.accentColor, 0.35),
      opacityStyle: id === 'pelican-eel' ? 'membrane' : 'solid',
      rayCount: 12,
    };
  }
  if (id === 'ocean-sunfish' || species.kind === 'sunfish') {
    return {
      baseColor: '#64748b',
      midColor: '#94a3b8',
      tipColor: '#475569',
      rayColor: '#cbd5e1',
      opacityStyle: 'solid',
      rayCount: 10,
      speckleColor: '#e2e8f0',
    };
  }
  if (id === 'chambered-nautilus' || species.kind === 'nautilus') {
    return {
      baseColor: '#92400e',
      midColor: '#b45309',
      tipColor: '#fef3c7',
      rayColor: '#fde68a',
      opacityStyle: 'solid',
      rayCount: 8,
      speckleColor: '#fffbeb',
    };
  }
  if (id === 'sea-angel' || species.kind === 'sea-angel') {
    return {
      baseColor: '#fed7aa',
      midColor: '#e0f2fe',
      tipColor: '#f0f9ff',
      rayColor: '#ffffff',
      opacityStyle: 'gossamer',
      rayCount: 12,
    };
  }
  if (id === 'mantis-shrimp') {
    return {
      baseColor: '#10b981',
      midColor: '#2563eb',
      tipColor: '#f43f5e',
      rayColor: '#67e8f9',
      opacityStyle: 'membrane',
      rayCount: 18,
      mantisRainbow: true,
    };
  }
  if (id === 'spider-crab') {
    return {
      baseColor: '#ea580c',
      midColor: '#c2410c',
      tipColor: '#fef3c7',
      rayColor: '#fed7aa',
      opacityStyle: 'solid',
      rayCount: 8,
      bandedZebra: { dark: '#c2410c', light: '#fef3c7' },
    };
  }
  if (species.kind === 'crustacean') {
    return {
      baseColor: species.primaryColor,
      midColor: species.secondaryColor,
      tipColor: species.accentColor,
      rayColor: '#ffffff',
      opacityStyle: id === 'cleaner-shrimp' ? 'gossamer' : 'solid',
      rayCount: 14,
      speckleColor: species.accentColor,
    };
  }
  if (id === 'cuttlefish') {
    return {
      baseColor: '#a21caf',
      midColor: '#f43f5e',
      tipColor: '#fde047',
      rayColor: '#fef08a',
      rimBorderColor: '#38bdf8',
      rimBorderStart: 0.88,
      opacityStyle: 'membrane',
      rayCount: 18,
      bandedZebra: { dark: '#4a044e', light: '#f43f5e' },
    };
  }
  if (species.kind === 'squid') {
    return {
      baseColor: species.primaryColor,
      midColor: species.secondaryColor,
      tipColor: species.accentColor,
      rayColor: lightenHex(species.accentColor, 0.4),
      opacityStyle: id === 'giant-squid' ? 'solid' : 'gossamer',
      rayCount: 12,
      speckleColor: species.accentColor,
    };
  }
  if (id === 'barreleye' || species.kind === 'barreleye') {
    return {
      baseColor: '#334155',
      midColor: '#94a3b8',
      tipColor: '#e2e8f0',
      rayColor: '#f8fafc',
      opacityStyle: 'gossamer',
      rayCount: 16,
    };
  }
  if (id === 'blobfish') {
    return {
      baseColor: '#f9a8d4',
      midColor: '#fbcfe8',
      tipColor: '#fdf2f8',
      rayColor: '#ffffff',
      opacityStyle: 'gossamer',
      rayCount: 12,
    };
  }
  if (species.kind === 'blobfish') {
    return {
      baseColor: species.primaryColor,
      midColor: species.secondaryColor,
      tipColor: species.accentColor,
      rayColor: '#e2e8f0',
      opacityStyle: 'solid',
      rayCount: 12,
      speckleColor: species.accentColor,
    };
  }
  if (id === 'coelacanth') {
    return {
      baseColor: '#1e3a8a',
      midColor: '#1d4ed8',
      tipColor: '#60a5fa',
      rayColor: '#bae6fd',
      opacityStyle: 'membrane',
      rayCount: 16,
      speckleColor: '#e0f2fe',
    };
  }
  if (id === 'dunkleosteus') {
    return {
      baseColor: '#44403c',
      midColor: '#292524',
      tipColor: '#78350f',
      rayColor: '#d6d3d1',
      opacityStyle: 'solid',
      rayCount: 12,
    };
  }
  if (id === 'anomalocaris') {
    return {
      baseColor: '#c2410c',
      midColor: '#f59e0b',
      tipColor: '#38bdf8',
      rayColor: '#bae6fd',
      opacityStyle: 'gossamer',
      rayCount: 16,
    };
  }

  // Generic trait-driven fin spec
  const isVeil = finStyle === 'veil' || finStyle === 'streamer' || species.traits?.translucent;
  return {
    baseColor: species.primaryColor,
    midColor: mixHex(species.primaryColor, species.accentColor, 0.45),
    tipColor: species.accentColor,
    rayColor: lightenHex(species.accentColor, 0.45),
    opacityStyle: isVeil ? 'gossamer' : 'membrane',
    rayCount: isVeil ? 20 : 15,
  };
}

function paintFinTextures(
  albedoCtx: CanvasRenderingContext2D,
  alphaCtx: CanvasRenderingContext2D,
  species: FishSpecies,
  seed: number
): void {
  const w = FIN_SIZE;
  const h = FIN_SIZE;
  const spec = resolveFinSpec(species);

  // ---------------- 1. FIN ALBEDO (256 × 256) ----------------
  const baseGrad = albedoCtx.createLinearGradient(0, 0, w, 0);
  baseGrad.addColorStop(0.0, spec.baseColor);
  baseGrad.addColorStop(0.45, spec.midColor);
  baseGrad.addColorStop(0.85, spec.tipColor);
  baseGrad.addColorStop(1.0, spec.tipColor);
  albedoCtx.fillStyle = baseGrad;
  albedoCtx.fillRect(0, 0, w, h);

  // Subtle span gradient for depth
  const spanShade = albedoCtx.createLinearGradient(0, 0, 0, h);
  spanShade.addColorStop(0.0, 'rgba(255, 255, 255, 0.14)');
  spanShade.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  spanShade.addColorStop(1.0, 'rgba(6, 12, 24, 0.2)');
  albedoCtx.fillStyle = spanShade;
  albedoCtx.fillRect(0, 0, w, h);

  // Special fin surface patterns
  if (spec.bandedZebra) {
    // Lionfish alternating maroon & ivory venomous fin plume cross-bars
    const bands = 10;
    for (let i = 0; i < bands; i++) {
      const x0 = (w * i) / bands;
      const bw = w / bands;
      albedoCtx.fillStyle = i % 2 === 0 ? spec.bandedZebra.dark : spec.bandedZebra.light;
      albedoCtx.beginPath();
      albedoCtx.moveTo(x0, 0);
      albedoCtx.quadraticCurveTo(x0 + bw * 0.4, h * 0.5, x0 + bw * 0.12, h);
      albedoCtx.lineTo(x0 + bw + bw * 0.12, h);
      albedoCtx.quadraticCurveTo(x0 + bw * 1.4, h * 0.5, x0 + bw, 0);
      albedoCtx.closePath();
      albedoCtx.fill();
    }
    // Fine crimson peppering near outer plume
    const rng = createRng(seed + 501);
    for (let i = 0; i < 45; i++) {
      albedoCtx.fillStyle = rgba(spec.bandedZebra.dark, 0.55);
      albedoCtx.beginPath();
      albedoCtx.arc(w * (0.45 + rng() * 0.52), rng() * h, 1.4 + rng() * 2.4, 0, Math.PI * 2);
      albedoCtx.fill();
    }
  } else if (spec.turtleScales) {
    // Sea turtle polygonal scaly flipper skin
    const rng = createRng(seed + 521);
    albedoCtx.fillStyle = spec.turtleScales.suture;
    albedoCtx.fillRect(0, 0, w, h);
    const cols = 9;
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const leadingEdgeFactor = 1 - r / rows; // Larger armored scales along leading edge v=0
      for (let c = 0; c < cols; c++) {
        const cx = ((c + (r % 2) * 0.5) / cols) * w;
        const cy = ((r + 0.5) / rows) * h;
        const rx = (w / cols) * (0.42 + leadingEdgeFactor * 0.08);
        const ry = (h / rows) * (0.4 + leadingEdgeFactor * 0.06);
        const sg = albedoCtx.createRadialGradient(cx - rx * 0.2, cy - ry * 0.2, 1, cx, cy, rx * 1.15);
        sg.addColorStop(0, lightenHex(spec.turtleScales.scaleMid, 0.14 + rng() * 0.12));
        sg.addColorStop(0.65, spec.turtleScales.scaleMid);
        sg.addColorStop(1, spec.turtleScales.scaleDark);
        albedoCtx.fillStyle = sg;
        albedoCtx.beginPath();
        albedoCtx.ellipse(cx, cy, rx, ry, (rng() - 0.5) * 0.25, 0, Math.PI * 2);
        albedoCtx.fill();
      }
    }
  } else if (spec.blacktipDip) {
    // Blacktip reef shark dipped charcoal-black fin apex with white sub-marginal band
    const whiteBand = albedoCtx.createLinearGradient(w * 0.56, 0, w * 0.72, 0);
    whiteBand.addColorStop(0, 'rgba(248, 250, 252, 0)');
    whiteBand.addColorStop(0.5, 'rgba(248, 250, 252, 0.85)');
    whiteBand.addColorStop(1, 'rgba(15, 23, 42, 0)');
    albedoCtx.fillStyle = whiteBand;
    albedoCtx.fillRect(w * 0.54, 0, w * 0.2, h);

    const blackDip = albedoCtx.createLinearGradient(w * 0.66, 0, w * 0.82, 0);
    blackDip.addColorStop(0, 'rgba(9, 13, 22, 0)');
    blackDip.addColorStop(0.55, '#090d16');
    blackDip.addColorStop(1, '#090d16');
    albedoCtx.fillStyle = blackDip;
    albedoCtx.fillRect(w * 0.64, 0, w * 0.36, h);
  } else if (species.id === 'angel-fish') {
    // Regal curved black/gold/cyan bands sweeping along fin rays
    const bandGrad = albedoCtx.createLinearGradient(0, 0, w, 0);
    bandGrad.addColorStop(0.0, '#e2e8f0');
    bandGrad.addColorStop(0.28, '#facc15');
    bandGrad.addColorStop(0.52, '#0f172a');
    bandGrad.addColorStop(0.76, '#1d4ed8');
    bandGrad.addColorStop(0.92, '#38bdf8');
    bandGrad.addColorStop(1.0, '#bae6fd');
    albedoCtx.fillStyle = bandGrad;
    albedoCtx.fillRect(0, 0, w, h);
  } else if (species.id === 'golden-koi') {
    // Subtle warm coral basal blush on porcelain silk veil fin
    const blush = albedoCtx.createLinearGradient(0, 0, w * 0.28, 0);
    blush.addColorStop(0, 'rgba(249, 115, 22, 0.38)');
    blush.addColorStop(1, 'rgba(249, 115, 22, 0)');
    albedoCtx.fillStyle = blush;
    albedoCtx.fillRect(0, 0, w * 0.3, h);
  } else if (spec.bettaSilk) {
    // Flowing translucent Halfmoon Betta silk gradient (sapphire → magenta → electric cyan)
    const silk = albedoCtx.createLinearGradient(0, 0, w, 0);
    silk.addColorStop(0.0, '#312e81');
    silk.addColorStop(0.24, '#6366f1');
    silk.addColorStop(0.58, '#ec4899');
    silk.addColorStop(0.84, '#38bdf8');
    silk.addColorStop(1.0, '#a5f3fc');
    albedoCtx.fillStyle = silk;
    albedoCtx.fillRect(0, 0, w, h);
  } else if (spec.sailfishSpots) {
    // Indo-Pacific Sailfish electric cobalt dorsal sail dotted with dark midnight spots
    const sailGrad = albedoCtx.createLinearGradient(0, 0, w, 0);
    sailGrad.addColorStop(0.0, '#172554');
    sailGrad.addColorStop(0.45, '#1d4ed8');
    sailGrad.addColorStop(0.85, '#2563eb');
    sailGrad.addColorStop(1.0, '#38bdf8');
    albedoCtx.fillStyle = sailGrad;
    albedoCtx.fillRect(0, 0, w, h);
    const rng = createRng(seed + 557);
    for (let i = 0; i < 64; i++) {
      albedoCtx.fillStyle = 'rgba(9, 13, 28, 0.78)';
      albedoCtx.beginPath();
      albedoCtx.arc(w * (0.12 + rng() * 0.8), rng() * h, 2.5 + rng() * 4.5, 0, Math.PI * 2);
      albedoCtx.fill();
    }
  } else if (spec.mantisRainbow) {
    // Peacock Mantis Shrimp psychedelic emerald-cobalt-magenta uropod blades
    const mr = albedoCtx.createLinearGradient(0, 0, w, 0);
    mr.addColorStop(0.0, '#059669');
    mr.addColorStop(0.32, '#06b6d4');
    mr.addColorStop(0.62, '#2563eb');
    mr.addColorStop(0.84, '#f43f5e');
    mr.addColorStop(1.0, '#fde047');
    albedoCtx.fillStyle = mr;
    albedoCtx.fillRect(0, 0, w, h);
  } else if (spec.parrotRainbow) {
    // Rainbow Parrotfish banded emerald-turquoise-magenta-gold fins
    const pr = albedoCtx.createLinearGradient(0, 0, w, 0);
    pr.addColorStop(0.0, '#0d9488');
    pr.addColorStop(0.35, '#06b6d4');
    pr.addColorStop(0.68, '#f472b6');
    pr.addColorStop(0.88, '#facc15');
    pr.addColorStop(1.0, '#38bdf8');
    albedoCtx.fillStyle = pr;
    albedoCtx.fillRect(0, 0, w, h);
  } else if (spec.speckleColor) {
    const rng = createRng(seed + 541);
    for (let i = 0; i < 36; i++) {
      albedoCtx.fillStyle = rgba(spec.speckleColor, 0.25 + rng() * 0.35);
      albedoCtx.beginPath();
      albedoCtx.arc(w * (0.1 + rng() * 0.85), rng() * h, 2 + rng() * 5, 0, Math.PI * 2);
      albedoCtx.fill();
    }
  }

  // Optional bold outer fin trim border (clownfish black trim, blue-tang dark rim)
  if (spec.rimBorderColor && spec.rimBorderStart !== undefined) {
    const rx = w * spec.rimBorderStart;
    const rimGrad = albedoCtx.createLinearGradient(rx - 8, 0, rx + 10, 0);
    rimGrad.addColorStop(0, rgba(spec.rimBorderColor, 0));
    rimGrad.addColorStop(0.6, spec.rimBorderColor);
    rimGrad.addColorStop(1, spec.rimBorderColor);
    albedoCtx.fillStyle = rimGrad;
    albedoCtx.fillRect(rx - 8, 0, w - (rx - 8), h);

    if (spec.whiteHairlineTip) {
      albedoCtx.fillStyle = 'rgba(248, 250, 252, 0.72)';
      albedoCtx.fillRect(w * 0.955, 0, w * 0.045, h);
    }
  }

  // Paint delicate curved fin rays onto fin albedo
  albedoCtx.save();
  for (let i = 0; i < spec.rayCount; i++) {
    const vNorm = (i + 0.5) / spec.rayCount;
    const y0 = vNorm * h;
    const fanDelta = (vNorm - 0.5) * h * 0.14;
    albedoCtx.beginPath();
    albedoCtx.moveTo(0, y0);
    albedoCtx.bezierCurveTo(w * 0.34, y0 + fanDelta * 0.25, w * 0.68, y0 + fanDelta * 0.75, w * 0.98, y0 + fanDelta);
    albedoCtx.strokeStyle = rgba(spec.rayColor, spec.opacityStyle === 'solid' ? 0.18 : 0.48);
    albedoCtx.lineWidth = spec.opacityStyle === 'gossamer' ? 1.5 : 2.1;
    albedoCtx.stroke();
  }
  albedoCtx.restore();

  // ---------------- 2. FIN ALPHA (256 × 256) ----------------
  // White (#ffffff) = opaque, Black (#000000) = fully transparent.
  // Also doubles as bumpMap for fins in underwaterMaterial.ts!
  if (spec.opacityStyle === 'solid') {
    // Solid fleshy/cartilaginous fins (sharks, whales, mantas, sea turtle flippers):
    // stay fully opaque across sealed 3D edges so alphaTest never clips solid tips,
    // while carrying subtle cartilaginous / scale relief for bump mapping.
    const ag = alphaCtx.createLinearGradient(0, 0, w, 0);
    ag.addColorStop(0.0, '#ffffff');
    ag.addColorStop(0.75, '#f2f2f2');
    ag.addColorStop(1.0, '#e6e6e6');
    alphaCtx.fillStyle = ag;
    alphaCtx.fillRect(0, 0, w, h);

    if (spec.turtleScales) {
      // Raised scaly flipper bump relief in finAlphaCanvas (stays > #cfcfcf so fully opaque!)
      const rng = createRng(seed + 521);
      const cols = 9;
      const rows = 8;
      for (let r = 0; r < rows; r++) {
        const leadingEdgeFactor = 1 - r / rows;
        for (let c = 0; c < cols; c++) {
          const cx = ((c + (r % 2) * 0.5) / cols) * w;
          const cy = ((r + 0.5) / rows) * h;
          const rx = (w / cols) * (0.42 + leadingEdgeFactor * 0.08);
          const ry = (h / rows) * (0.4 + leadingEdgeFactor * 0.06);
          alphaCtx.beginPath();
          alphaCtx.ellipse(cx, cy, rx, ry, (rng() - 0.5) * 0.25, 0, Math.PI * 2);
          alphaCtx.fillStyle = '#ffffff';
          alphaCtx.fill();
          alphaCtx.strokeStyle = '#c8c8c8';
          alphaCtx.lineWidth = 2.0;
          alphaCtx.stroke();
        }
      }
    } else {
      // Subtle cartilaginous fin-ray striations for sharks/whales/mantas
      for (let i = 0; i < spec.rayCount; i++) {
        const vNorm = (i + 0.5) / spec.rayCount;
        const y0 = vNorm * h;
        const fanDelta = (vNorm - 0.5) * h * 0.12;
        alphaCtx.beginPath();
        alphaCtx.moveTo(0, y0);
        alphaCtx.quadraticCurveTo(w * 0.5, y0 + fanDelta * 0.45, w, y0 + fanDelta);
        alphaCtx.strokeStyle = '#ffffff';
        alphaCtx.lineWidth = 2.2;
        alphaCtx.stroke();
      }
    }
  } else {
    const midGrey = spec.opacityStyle === 'gossamer' ? '#8c8c8c' : '#b8b8b8';
    const outerGrey = spec.opacityStyle === 'gossamer' ? '#7a7a7a' : '#a6a6a6';
    const ag = alphaCtx.createLinearGradient(0, 0, w, 0);
    ag.addColorStop(0.0, '#ffffff');
    ag.addColorStop(0.14, '#f0f0f0');
    ag.addColorStop(0.36, midGrey);
    ag.addColorStop(0.86, outerGrey);
    ag.addColorStop(0.95, spec.rimBorderColor ? '#dcdcdc' : '#787878');
    ag.addColorStop(1.0, '#141414');
    alphaCtx.fillStyle = ag;
    alphaCtx.fillRect(0, 0, w, h);

    // Crisp bright white curved fin-ray lines radiating along u from fleshy base
    alphaCtx.save();
    for (let i = 0; i < spec.rayCount; i++) {
      const vNorm = (i + 0.5) / spec.rayCount;
      const y0 = vNorm * h;
      const fanDelta = (vNorm - 0.5) * h * 0.14;
      const rayGrad = alphaCtx.createLinearGradient(0, 0, w, 0);
      rayGrad.addColorStop(0.0, '#ffffff');
      rayGrad.addColorStop(0.75, '#f4f4f4');
      rayGrad.addColorStop(0.95, '#d8d8d8');
      rayGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.25)');

      alphaCtx.beginPath();
      alphaCtx.moveTo(0, y0);
      alphaCtx.bezierCurveTo(w * 0.34, y0 + fanDelta * 0.25, w * 0.68, y0 + fanDelta * 0.75, w * 0.97, y0 + fanDelta);
      alphaCtx.strokeStyle = rayGrad;
      alphaCtx.lineWidth = spec.opacityStyle === 'gossamer' ? 2.2 : 2.8;
      alphaCtx.stroke();

      // Secondary bifurcating outer ray branch for ultra-organic realism
      if (i % 2 === 0) {
        alphaCtx.beginPath();
        alphaCtx.moveTo(w * 0.45, y0 + fanDelta * 0.38);
        alphaCtx.quadraticCurveTo(w * 0.74, y0 + fanDelta * 0.7 + 4.5, w * 0.96, y0 + fanDelta + 6);
        alphaCtx.strokeStyle = 'rgba(240, 240, 240, 0.75)';
        alphaCtx.lineWidth = 1.4;
        alphaCtx.stroke();
      }
    }

    // Subtle scalloped soft outer membrane margin along x = 244..256
    const scallopCount = Math.max(6, Math.round(spec.rayCount * 0.75));
    const scallopH = h / scallopCount;
    alphaCtx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    for (let s = 0; s < scallopCount; s++) {
      const sy = (s + 0.5) * scallopH;
      alphaCtx.beginPath();
      alphaCtx.ellipse(w + 2, sy, 9, scallopH * 0.36, 0, 0, Math.PI * 2);
      alphaCtx.fill();
    }
    alphaCtx.restore();

    // Soft vertical edge feather (5px) on delicate membranous fins
    const topFeather = alphaCtx.createLinearGradient(0, 0, 0, 5);
    topFeather.addColorStop(0, 'rgba(0, 0, 0, 0.32)');
    topFeather.addColorStop(1, 'rgba(0, 0, 0, 0)');
    alphaCtx.fillStyle = topFeather;
    alphaCtx.fillRect(0, 0, w, 5);

    const botFeather = alphaCtx.createLinearGradient(0, h - 5, 0, h);
    botFeather.addColorStop(0, 'rgba(0, 0, 0, 0)');
    botFeather.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
    alphaCtx.fillStyle = botFeather;
    alphaCtx.fillRect(0, h - 5, w, 5);
  }
}

// ============================================================================
// 15 Bespoke Hero Species Body Painters (+ Iconic Sibling Species)
// ============================================================================

function paintHeroClownfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Rich tangerine-orange-vermilion dorsal-to-mid-to-belly gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#c2410c');
  grad.addColorStop(0.18, '#ea580c');
  grad.addColorStop(0.46, '#ff731d');
  grad.addColorStop(0.76, '#fb923c');
  grad.addColorStop(1.0, '#fdba74');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle pearlescent sunlit warmth across flank + delicate reef scales
  const warmSheen = ctx.createRadialGradient(w * 0.45, h * 0.32, 10, w * 0.45, h * 0.36, w * 0.42);
  warmSheen.addColorStop(0, 'rgba(254, 215, 170, 0.28)');
  warmSheen.addColorStop(1, 'rgba(254, 215, 170, 0)');
  ctx.fillStyle = warmSheen;
  ctx.fillRect(0, 0, w, h);

  applyOrganicMottling(ctx, w, h, seed, '#9a3412', '#fed7aa', 0.14, 10, 8);
  paintSubtleScaleAlbedoOverlay(ctx, w, h, 16, 16, '#ffedd5', '#9a3412', 0.16, 0.24);

  // Helper to draw organically curved white saddle band with crisp ink-black borders
  const drawSaddleBand = (
    leftPts: [number, number][],
    rightPts: [number, number][]
  ) => {
    const traceBand = (expandPx: number) => {
      ctx.beginPath();
      ctx.moveTo(leftPts[0][0] - expandPx, leftPts[0][1]);
      ctx.bezierCurveTo(
        leftPts[1][0] - expandPx, leftPts[1][1],
        leftPts[2][0] - expandPx, leftPts[2][1],
        leftPts[3][0] - expandPx, leftPts[3][1]
      );
      ctx.lineTo(rightPts[3][0] + expandPx, rightPts[3][1]);
      ctx.bezierCurveTo(
        rightPts[2][0] + expandPx, rightPts[2][1],
        rightPts[1][0] + expandPx, rightPts[1][1],
        rightPts[0][0] + expandPx, rightPts[0][1]
      );
      ctx.closePath();
    };

    // Subtle soft dark halo under ink border
    ctx.save();
    traceBand(10.5);
    ctx.fillStyle = 'rgba(12, 18, 34, 0.35)';
    ctx.fill();

    // Crisp organic ink-black border margin
    traceBand(7.0);
    ctx.fillStyle = '#0b1120';
    ctx.fill();

    // Luminous pearl-white band interior with soft dorsal/ventral shading
    traceBand(0);
    const wg = ctx.createLinearGradient(0, 0, 0, h);
    wg.addColorStop(0.0, '#e2e8f0');
    wg.addColorStop(0.24, '#ffffff');
    wg.addColorStop(0.68, '#f8fafc');
    wg.addColorStop(1.0, '#cbd5e1');
    ctx.fillStyle = wg;
    ctx.fill();
    ctx.restore();
  };

  // Band 1: Head collar curving gracefully behind eye
  drawSaddleBand(
    [
      [w * 0.225, -4],
      [w * 0.258, h * 0.30],
      [w * 0.245, h * 0.68],
      [w * 0.205, h + 4],
    ],
    [
      [w * 0.285, -4],
      [w * 0.312, h * 0.30],
      [w * 0.300, h * 0.68],
      [w * 0.268, h + 4],
    ]
  );

  // Band 2: Iconic middle saddle with forward rounded bulge on midline!
  ctx.save();
  const traceMidBand = (pad: number) => {
    ctx.beginPath();
    ctx.moveTo(w * 0.475 - pad, -4);
    ctx.bezierCurveTo(
      w * 0.455 - pad, h * 0.24,
      w * 0.395 - pad, h * 0.40,
      w * 0.415 - pad, h * 0.50
    );
    ctx.bezierCurveTo(
      w * 0.435 - pad, h * 0.60,
      w * 0.480 - pad, h * 0.78,
      w * 0.492 - pad, h + 4
    );
    ctx.lineTo(w * 0.578 + pad, h + 4);
    ctx.bezierCurveTo(
      w * 0.588 + pad, h * 0.72,
      w * 0.596 + pad, h * 0.32,
      w * 0.572 + pad, -4
    );
    ctx.closePath();
  };
  traceMidBand(11);
  ctx.fillStyle = 'rgba(11, 17, 32, 0.32)';
  ctx.fill();
  traceMidBand(7.2);
  ctx.fillStyle = '#0b1120';
  ctx.fill();
  traceMidBand(0);
  const midWhite = ctx.createLinearGradient(0, 0, 0, h);
  midWhite.addColorStop(0.0, '#e2e8f0');
  midWhite.addColorStop(0.28, '#ffffff');
  midWhite.addColorStop(0.75, '#f8fafc');
  midWhite.addColorStop(1.0, '#cbd5e1');
  ctx.fillStyle = midWhite;
  ctx.fill();
  ctx.restore();

  // Band 3: Tail-base caudal peduncle band
  drawSaddleBand(
    [
      [w * 0.800, -4],
      [w * 0.782, h * 0.34],
      [w * 0.784, h * 0.66],
      [w * 0.804, h + 4],
    ],
    [
      [w * 0.864, -4],
      [w * 0.850, h * 0.34],
      [w * 0.852, h * 0.66],
      [w * 0.870, h + 4],
    ]
  );

  // Dark lip & dorsal spine contour accent
  const dorsalDark = ctx.createLinearGradient(0, 0, 0, h * 0.08);
  dorsalDark.addColorStop(0, 'rgba(15, 23, 42, 0.34)');
  dorsalDark.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = dorsalDark;
  ctx.fillRect(0, 0, w, h * 0.08);

  paintOperculumAndCheek(ctx, w, h, 0.275, 0.25, '#fff7ed');
  paintFishScaleBump(bumpCtx, w, h, seed, 16, 16, 0.9);
}

function paintHeroNeonTetra(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number,
  isCardinal = false
): void {
  // Translucent silver-blue dorsal back fading into pearly white belly
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#0f3d5e');
  baseGrad.addColorStop(0.18, '#2b6d96');
  baseGrad.addColorStop(0.36, '#93c5fd');
  baseGrad.addColorStop(0.54, '#e0f2fe');
  baseGrad.addColorStop(0.8, '#f8fafc');
  baseGrad.addColorStop(1.0, '#dbeafe');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  applyOrganicMottling(ctx, w, h, seed, '#0c4a6e', '#e0f2fe', 0.14, 12, 8);
  paintSubtleScaleAlbedoOverlay(ctx, w, h, 11, 11, '#ffffff', '#0369a1', 0.14, 0.2);

  // Luminous crimson-ruby lower rear half (full belly for cardinal-tetra!)
  const redStartU = isCardinal ? 0.10 : 0.42;
  const redGrad = ctx.createLinearGradient(w * (redStartU - 0.06), h * 0.5, w * 0.96, h * 0.82);
  redGrad.addColorStop(0.0, 'rgba(244, 63, 94, 0)');
  redGrad.addColorStop(0.14, '#fb7185');
  redGrad.addColorStop(0.45, '#e11d48');
  redGrad.addColorStop(0.85, '#be123c');
  redGrad.addColorStop(1.0, '#9f1239');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w * (redStartU - 0.04), h * 0.56);
  ctx.bezierCurveTo(w * (redStartU + 0.18), h * 0.49, w * 0.72, h * 0.48, w * 0.98, h * 0.52);
  ctx.lineTo(w * 0.98, h * 0.94);
  ctx.bezierCurveTo(w * 0.74, h * 0.96, w * (redStartU + 0.14), h * 0.92, w * (redStartU - 0.04), h * 0.84);
  ctx.closePath();
  ctx.fillStyle = redGrad;
  ctx.fill();
  ctx.restore();

  // Vivid glowing electric cyan-turquoise lateral band from snout to mid-tail
  const drawNeonBand = (targetCtx: CanvasRenderingContext2D, isEmissive: boolean) => {
    targetCtx.save();
    // Outer soft cyan bloom
    const outerGrad = targetCtx.createLinearGradient(w * 0.02, 0, w * 0.82, 0);
    outerGrad.addColorStop(0.0, isEmissive ? 'rgba(6, 182, 212, 0.4)' : 'rgba(6, 182, 212, 0.35)');
    outerGrad.addColorStop(0.15, isEmissive ? '#00f0ff' : '#06b6d4');
    outerGrad.addColorStop(0.62, isEmissive ? '#22d3ee' : '#22d3ee');
    outerGrad.addColorStop(0.86, isEmissive ? 'rgba(34, 211, 238, 0.25)' : 'rgba(56, 189, 248, 0.2)');
    outerGrad.addColorStop(1.0, 'rgba(34, 211, 238, 0)');

    targetCtx.beginPath();
    targetCtx.moveTo(w * 0.02, h * 0.42);
    targetCtx.bezierCurveTo(w * 0.24, h * 0.30, w * 0.56, h * 0.32, w * 0.82, h * 0.42);
    targetCtx.lineTo(w * 0.82, h * 0.52);
    targetCtx.bezierCurveTo(w * 0.55, h * 0.48, w * 0.24, h * 0.48, w * 0.02, h * 0.50);
    targetCtx.closePath();
    targetCtx.fillStyle = outerGrad;
    targetCtx.fill();

    // Intense incandescent core streak
    const coreGrad = targetCtx.createLinearGradient(w * 0.04, 0, w * 0.74, 0);
    coreGrad.addColorStop(0.0, 'rgba(165, 243, 252, 0.35)');
    coreGrad.addColorStop(0.2, isEmissive ? '#a5f3fc' : '#67e8f9');
    coreGrad.addColorStop(0.58, isEmissive ? '#cffafe' : '#a5f3fc');
    coreGrad.addColorStop(1.0, 'rgba(165, 243, 252, 0)');
    targetCtx.beginPath();
    targetCtx.moveTo(w * 0.05, h * 0.43);
    targetCtx.bezierCurveTo(w * 0.28, h * 0.36, w * 0.52, h * 0.37, w * 0.74, h * 0.44);
    targetCtx.lineTo(w * 0.74, h * 0.48);
    targetCtx.bezierCurveTo(w * 0.52, h * 0.44, w * 0.28, h * 0.44, w * 0.05, h * 0.47);
    targetCtx.closePath();
    targetCtx.fillStyle = coreGrad;
    targetCtx.fill();
    targetCtx.restore();
  };

  drawNeonBand(ctx, false);
  paintOperculumAndCheek(ctx, w, h, 0.24, 0.18, '#e0f2fe');

  // Emissive Canvas
  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
    drawNeonBand(emissiveCtx, true);

    // Subtle luminous ruby self-glow on rear lower flank
    const emRed = emissiveCtx.createRadialGradient(w * 0.7, h * 0.72, 10, w * 0.68, h * 0.72, w * 0.28);
    emRed.addColorStop(0, 'rgba(244, 63, 94, 0.42)');
    emRed.addColorStop(0.6, 'rgba(225, 29, 72, 0.2)');
    emRed.addColorStop(1, 'rgba(0, 0, 0, 0)');
    emissiveCtx.fillStyle = emRed;
    emissiveCtx.fillRect(w * 0.32, h * 0.48, w * 0.68, h * 0.5);
  }

  paintFishScaleBump(bumpCtx, w, h, seed, 11, 11, 0.65);
}

function paintHeroBlueTang(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Deep velvety royal cobalt blue body
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#172554');
  baseGrad.addColorStop(0.22, '#1e40af');
  baseGrad.addColorStop(0.50, '#2563eb');
  baseGrad.addColorStop(0.80, '#1d4ed8');
  baseGrad.addColorStop(1.0, '#3b82f6');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Iridescent royal sapphire sheen & subtle leathery micro-mottling
  const sheen = ctx.createRadialGradient(w * 0.46, h * 0.52, 12, w * 0.48, h * 0.52, w * 0.42);
  sheen.addColorStop(0, 'rgba(96, 165, 250, 0.32)');
  sheen.addColorStop(1, 'rgba(30, 58, 138, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);
  applyOrganicMottling(ctx, w, h, seed, '#0f172a', '#60a5fa', 0.14, 14, 12);

  // Iconic sweeping black artist-palette saddle wrapping from eye across upper flank
  // to tail peduncle, leaving a vivid royal-blue oval window inside the flank!
  ctx.save();
  ctx.beginPath();
  // Outer sweeping black palette silhouette
  ctx.moveTo(w * 0.08, h * 0.34);
  ctx.bezierCurveTo(w * 0.22, h * 0.10, w * 0.56, h * 0.07, w * 0.78, h * 0.22);
  ctx.bezierCurveTo(w * 0.88, h * 0.29, w * 0.96, h * 0.30, w * 1.0, h * 0.28);
  ctx.lineTo(w * 1.0, h * 0.42);
  ctx.bezierCurveTo(w * 0.88, h * 0.42, w * 0.82, h * 0.46, w * 0.76, h * 0.54);
  ctx.bezierCurveTo(w * 0.62, h * 0.62, w * 0.34, h * 0.54, w * 0.20, h * 0.45);
  ctx.bezierCurveTo(w * 0.14, h * 0.41, w * 0.08, h * 0.38, w * 0.08, h * 0.34);
  ctx.closePath();

  // Soft edge feather
  ctx.shadowColor = 'rgba(9, 13, 22, 0.7)';
  ctx.shadowBlur = 7;
  ctx.fillStyle = '#090d16';
  ctx.fill();
  ctx.shadowBlur = 0;

  // Lower black tail-peduncle border stripe framing the yellow wedge
  ctx.beginPath();
  ctx.moveTo(w * 0.74, h * 0.53);
  ctx.bezierCurveTo(w * 0.84, h * 0.58, w * 0.92, h * 0.64, w * 1.0, h * 0.68);
  ctx.lineTo(w * 1.0, h * 0.78);
  ctx.bezierCurveTo(w * 0.88, h * 0.74, w * 0.78, h * 0.65, w * 0.70, h * 0.56);
  ctx.closePath();
  ctx.fillStyle = '#090d16';
  ctx.fill();

  // Carve out the iconic royal-blue oval window inside the black artist-palette!
  const winGrad = ctx.createRadialGradient(w * 0.48, h * 0.33, 6, w * 0.48, h * 0.33, w * 0.16);
  winGrad.addColorStop(0, '#3b82f6');
  winGrad.addColorStop(0.65, '#2563eb');
  winGrad.addColorStop(1, '#1d4ed8');
  ctx.beginPath();
  ctx.ellipse(w * 0.47, h * 0.34, w * 0.145, h * 0.105, -0.06, 0, Math.PI * 2);
  ctx.fillStyle = winGrad;
  ctx.shadowColor = 'rgba(29, 78, 216, 0.65)';
  ctx.shadowBlur = 5;
  ctx.fill();
  ctx.shadowBlur = 0;

  // Vivid canary-yellow caudal triangle at tail base
  const yelGrad = ctx.createLinearGradient(w * 0.76, h * 0.5, w * 1.0, h * 0.5);
  yelGrad.addColorStop(0.0, '#eab308');
  yelGrad.addColorStop(0.35, '#facc15');
  yelGrad.addColorStop(1.0, '#fef08a');
  ctx.beginPath();
  ctx.moveTo(w * 0.755, h * 0.50);
  ctx.bezierCurveTo(w * 0.84, h * 0.42, w * 0.92, h * 0.34, w * 1.0, h * 0.30);
  ctx.lineTo(w * 1.0, h * 0.70);
  ctx.bezierCurveTo(w * 0.92, h * 0.66, w * 0.84, h * 0.58, w * 0.755, h * 0.50);
  ctx.closePath();
  ctx.fillStyle = yelGrad;
  ctx.fill();

  // Crisp white surgical scalpel mark at tail base (u = 0.85, v = 0.50)
  ctx.beginPath();
  ctx.ellipse(w * 0.85, h * 0.50, 17, 4.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(w * 0.85, h * 0.50, 14.5, 2.7, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  paintOperculumAndCheek(ctx, w, h, 0.24, 0.28, '#93c5fd');
  paintFishScaleBump(bumpCtx, w, h, seed, 9, 9, 0.55, true);
}

function paintHeroMantaRay(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  isSpottedEagle = false
): void {
  const ySplit = h * 0.5; // v = 0.50: exact dorsal/ventral wingtip seam

  // ==================== DORSAL SURFACE (v = 0.0..0.5, y = 0..256) ====================
  const dorsalGrad = ctx.createLinearGradient(0, 0, 0, ySplit);
  if (isSpottedEagle) {
    dorsalGrad.addColorStop(0.0, '#0f172a');
    dorsalGrad.addColorStop(0.42, '#172554');
    dorsalGrad.addColorStop(0.85, '#1e3a8a');
    dorsalGrad.addColorStop(1.0, '#0c162d');
  } else {
    dorsalGrad.addColorStop(0.0, '#0d1829');
    dorsalGrad.addColorStop(0.32, '#172947');
    dorsalGrad.addColorStop(0.75, '#1e3a5f');
    dorsalGrad.addColorStop(1.0, '#0f172a');
  }
  ctx.fillStyle = dorsalGrad;
  ctx.fillRect(0, 0, w, ySplit);

  // Subtle midnight-indigo velvety dorsal mottling
  applyOrganicMottling(ctx, w, h, seed + 7, '#060c18', '#60a5fa', 0.16, 10, 8, 0, ySplit);

  if (isSpottedEagle) {
    // Spotted Eagle Ray: starry pale-ivory rings & ocelli across dorsal wings
    const rng = createRng(seed + 83);
    for (let i = 0; i < 72; i++) {
      const sx = w * (0.14 + rng() * 0.78);
      const sy = ySplit * (0.06 + rng() * 0.86);
      const r = 3.2 + rng() * 6.0;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.86)';
      ctx.lineWidth = 2.0;
      ctx.stroke();
      if (rng() > 0.45) {
        ctx.fillStyle = 'rgba(248, 250, 252, 0.42)';
        ctx.fill();
      }
    }
  } else {
    // Giant Manta Ray: Iconic pale misty-silver twin V-chevron shoulder patches!
    ctx.save();
    const shoulderGrad = ctx.createLinearGradient(w * 0.12, 0, w * 0.48, ySplit * 0.65);
    shoulderGrad.addColorStop(0.0, 'rgba(224, 242, 254, 0.86)');
    shoulderGrad.addColorStop(0.55, 'rgba(186, 230, 253, 0.76)');
    shoulderGrad.addColorStop(1.0, 'rgba(147, 197, 253, 0.28)');

    ctx.beginPath();
    ctx.moveTo(w * 0.14, ySplit * 0.09);
    ctx.bezierCurveTo(w * 0.24, ySplit * 0.08, w * 0.36, ySplit * 0.12, w * 0.46, ySplit * 0.24);
    ctx.bezierCurveTo(w * 0.42, ySplit * 0.46, w * 0.30, ySplit * 0.56, w * 0.19, ySplit * 0.52);
    ctx.bezierCurveTo(w * 0.15, ySplit * 0.36, w * 0.11, ySplit * 0.20, w * 0.14, ySplit * 0.09);
    ctx.closePath();
    ctx.shadowColor = 'rgba(186, 230, 253, 0.55)';
    ctx.shadowBlur = 12;
    ctx.fillStyle = shoulderGrad;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Dark central dorsal stripe cleanly separating left/right mirrored chevrons
    const spineBand = ctx.createLinearGradient(0, 0, 0, ySplit * 0.16);
    spineBand.addColorStop(0, '#09111f');
    spineBand.addColorStop(0.6, 'rgba(15, 23, 42, 0.78)');
    spineBand.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = spineBand;
    ctx.fillRect(0, 0, w, ySplit * 0.16);

    // Subtle pale misty silvery-cyan edge speckling across mid-wings
    const rng = createRng(seed + 91);
    for (let i = 0; i < 42; i++) {
      const sx = w * (0.42 + rng() * 0.46);
      const sy = ySplit * (0.14 + rng() * 0.74);
      const r = 1.6 + rng() * 4.2;
      ctx.fillStyle = `rgba(186, 230, 253, ${(0.12 + rng() * 0.22).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ==================== VENTRAL SURFACE (v = 0.5..1.0, y = 256..512) ====================
  // Luminous ivory-cream ventral belly
  const bellyGrad = ctx.createLinearGradient(0, ySplit, 0, h);
  bellyGrad.addColorStop(0.0, '#111c30'); // Seamless wrap from dark wingtip!
  bellyGrad.addColorStop(0.14, '#334155');
  bellyGrad.addColorStop(0.28, '#cbd5e1');
  bellyGrad.addColorStop(0.45, '#f8fafc');
  bellyGrad.addColorStop(1.0, '#fffdf7');
  ctx.fillStyle = bellyGrad;
  ctx.fillRect(0, ySplit, w, h - ySplit);

  // Organic smoky charcoal wingtip & trailing-edge border on ventral wing
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ySplit, w, h - ySplit);
  ctx.clip();

  const trailingShade = ctx.createLinearGradient(w * 0.62, ySplit, w, ySplit + h * 0.28);
  trailingShade.addColorStop(0, 'rgba(30, 41, 59, 0)');
  trailingShade.addColorStop(0.65, 'rgba(30, 41, 59, 0.52)');
  trailingShade.addColorStop(1, 'rgba(15, 23, 42, 0.85)');
  ctx.fillStyle = trailingShade;
  ctx.fillRect(w * 0.58, ySplit, w * 0.42, h - ySplit);

  // Unique dark organic belly blotches (manta ventral spot pattern)
  const rngB = createRng(seed + 113);
  for (let i = 0; i < 14; i++) {
    const bx = w * (0.48 + rngB() * 0.34);
    const by = lerp(ySplit + 58, h - 22, rngB());
    const rx = 6 + rngB() * 16;
    const ry = 4 + rngB() * 11;
    ctx.beginPath();
    ctx.ellipse(bx, by, rx, ry, (rngB() - 0.5) * 1.4, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(30, 41, 59, ${(0.22 + rngB() * 0.28).toFixed(3)})`;
    ctx.fill();
  }
  ctx.restore();

  // 5 pairs of crisp dark anatomical ventral gill slits near u = 0.25..0.48
  paintMantaVentralGillSlits(ctx, w, h, 'albedo');

  paintMantaSkinBump(bumpCtx, w, h, seed);
}

function paintHeroGreatWhiteShark(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Steely pelagic slate-blue-grey dorsal upper body
  const upperGrad = ctx.createLinearGradient(0, 0, 0, h * 0.65);
  upperGrad.addColorStop(0.0, '#1e2c3d');
  upperGrad.addColorStop(0.24, '#364a60');
  upperGrad.addColorStop(0.58, '#55697e');
  upperGrad.addColorStop(1.0, '#6c8094');
  ctx.fillStyle = upperGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle pelagic metallic sheen & mottled depth on upper back
  applyOrganicMottling(ctx, w, h, seed + 13, '#0f172a', '#94a3b8', 0.16, 12, 10, 0, h * 0.64);

  // Iconic jagged organic counter-shaded snow-white belly around v ≈ 0.56!
  ctx.save();
  ctx.beginPath();
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = u * w;
    // Macro contour: dips slightly lower at snout/gills, rises near pectoral, settles along rear
    const macro =
      0.56 +
      0.04 * Math.sin(u * Math.PI * 2.2 - 0.6) -
      0.03 * Math.exp(-Math.pow((u - 0.42) / 0.14, 2));
    // Authentic serrated organic ragged countershading edge
    const jagged =
      (valueNoise2D(u * 26, 1.5, 32, 4, seed + 37) - 0.5) * 0.055 +
      (valueNoise2D(u * 54, 3.2, 64, 4, seed + 59) - 0.5) * 0.024;
    const y = h * clamp(macro + jagged, 0.46, 0.68);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();

  const bellyGrad = ctx.createLinearGradient(0, h * 0.50, 0, h);
  bellyGrad.addColorStop(0.0, '#f1f5f9');
  bellyGrad.addColorStop(0.35, '#ffffff');
  bellyGrad.addColorStop(1.0, '#e2e8f0');
  ctx.fillStyle = bellyGrad;
  ctx.shadowColor = 'rgba(241, 245, 249, 0.45)';
  ctx.shadowBlur = 3;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();

  // Authentic dark pectoral axillary smudge behind gill zone
  const axil = ctx.createRadialGradient(w * 0.39, h * 0.58, 2, w * 0.39, h * 0.58, 22);
  axil.addColorStop(0, 'rgba(15, 23, 42, 0.58)');
  axil.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = axil;
  ctx.fillRect(w * 0.32, h * 0.5, 60, 60);

  // Subtle pale healed battle scars across upper flank
  const rng = createRng(seed + 71);
  ctx.save();
  for (let i = 0; i < 5; i++) {
    const x0 = w * (0.36 + rng() * 0.38);
    const y0 = h * (0.16 + rng() * 0.28);
    const len = 22 + rng() * 34;
    const ang = (rng() - 0.5) * 0.7;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();

  // 5 crisp dark vertical gill slits (u = 0.24..0.34)
  paintSharkGillSlits(ctx, w, h, 'albedo', 0.24, 0.34, 0.37, 0.59);

  // Dark mouth recess under snout
  const mouth = ctx.createRadialGradient(w * 0.08, h * 0.66, 3, w * 0.09, h * 0.66, 36);
  mouth.addColorStop(0, 'rgba(15, 23, 42, 0.55)');
  mouth.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = mouth;
  ctx.fillRect(0, h * 0.56, w * 0.22, h * 0.22);

  paintSharkDenticleBump(bumpCtx, w, h, seed);
}

function paintHeroBlueWhale(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number
): void {
  // Majestic steel-azure & pelagic blue-grey dorsal-to-ventral gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#0f2d4a');
  baseGrad.addColorStop(0.22, '#1d547c');
  baseGrad.addColorStop(0.48, '#2f7ba8');
  baseGrad.addColorStop(0.70, '#6bb5d8');
  baseGrad.addColorStop(0.88, '#bae6fd');
  baseGrad.addColorStop(1.0, '#e0f2fe');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Rich dappled mottled cetacean skin (pale silver-cyan & deep slate-blue blotches)
  applyOrganicMottling(ctx, w, h, seed + 29, '#08223a', '#bae6fd', 0.34, 10, 8, 0, h * 0.72);
  applyOrganicMottling(ctx, w, h, seed + 67, '#164e63', '#e0f2fe', 0.22, 20, 16, 0, h * 0.66);

  // Crisp painterly pale silver-cyan oceanic speckles & mottled dapples across flanks
  const rng = createRng(seed + 101);
  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
  }

  for (let i = 0; i < 95; i++) {
    const sx = w * (0.08 + rng() * 0.86);
    const sy = h * (0.06 + rng() * 0.56);
    const rx = 2.5 + rng() * 9.5;
    const ry = 1.6 + rng() * 5.2;
    const rot = (rng() - 0.5) * 0.6;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, rot, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(186, 230, 253, ${(0.16 + rng() * 0.28).toFixed(3)})`;
    ctx.fill();

    // Subtle poetic "星海蓝鲸" starlight speckles on emissive map (selected tiny stars)
    if (emissiveCtx && i % 3 === 0) {
      const sr = 1.6 + rng() * 2.4;
      const sg = emissiveCtx.createRadialGradient(sx, sy, 0.2, sx, sy, sr * 2.8);
      sg.addColorStop(0, 'rgba(186, 230, 253, 0.72)');
      sg.addColorStop(0.45, 'rgba(56, 189, 248, 0.32)');
      sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      emissiveCtx.fillStyle = sg;
      emissiveCtx.beginPath();
      emissiveCtx.arc(sx, sy, sr * 2.8, 0, Math.PI * 2);
      emissiveCtx.fill();
    }
  }

  // Graceful baleen jaw curve
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w * 0.02, h * 0.54);
  ctx.bezierCurveTo(w * 0.12, h * 0.57, w * 0.22, h * 0.53, w * 0.29, h * 0.58);
  ctx.strokeStyle = 'rgba(8, 25, 46, 0.55)';
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.restore();

  // Longitudinal pleated ventral throat grooves (rorqual pleats: u = 0.08..0.58, v = 0.62..0.98)
  paintRorqualPleats(ctx, w, h, 'albedo', '#0c3556', '#e0f2fe');
  paintWhaleSkinBump(bumpCtx, w, h, seed, true, false);
}

function paintHeroMoonJelly(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  species: FishSpecies
): void {
  const id = species.id;
  const isComb = id === 'comb-jelly';
  const isNettle = id === 'sea-nettle';
  const isLionsMane = id === 'lions-mane-jelly';

  // Periodic cylindrical dome map: u ∈ [0,1] wraps 360°, v = 0 apex → v = 1 bell rim
  const bellGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (isComb) {
    bellGrad.addColorStop(0.0, '#9f1239');
    bellGrad.addColorStop(0.45, '#be123c');
    bellGrad.addColorStop(0.78, '#4c0519');
    bellGrad.addColorStop(1.0, '#38bdf8');
  } else if (isNettle) {
    bellGrad.addColorStop(0.0, '#fef3c7');
    bellGrad.addColorStop(0.32, '#fbbf24');
    bellGrad.addColorStop(0.72, '#ea580c');
    bellGrad.addColorStop(1.0, '#9a3412');
  } else if (isLionsMane) {
    bellGrad.addColorStop(0.0, '#fde68a');
    bellGrad.addColorStop(0.35, '#f59e0b');
    bellGrad.addColorStop(0.75, '#dc2626');
    bellGrad.addColorStop(1.0, '#7f1d1d');
  } else {
    // Hero Moon Jelly: translucent opalescent lavender-aqua bell
    bellGrad.addColorStop(0.0, '#f5e8ff');
    bellGrad.addColorStop(0.26, '#d8b4fe');
    bellGrad.addColorStop(0.58, '#93c5fd');
    bellGrad.addColorStop(0.84, '#67e8f9');
    bellGrad.addColorStop(1.0, '#f0abfc');
  }
  ctx.fillStyle = bellGrad;
  ctx.fillRect(0, 0, w, h);

  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
  }

  // 16 delicate strictly-periodic radial canal spokes radiating from apex (v=0) to rim (v=1)
  const spokes = 16;
  for (let i = 0; i < spokes; i++) {
    const x = (i / spokes) * w;
    const drawSpoke = (sx: number) => {
      const spGrad = ctx.createLinearGradient(0, h * 0.04, 0, h * 0.96);
      spGrad.addColorStop(0, 'rgba(255, 255, 255, 0.52)');
      spGrad.addColorStop(0.65, isNettle ? 'rgba(154, 52, 18, 0.45)' : 'rgba(165, 243, 252, 0.45)');
      spGrad.addColorStop(1, 'rgba(240, 171, 252, 0.65)');
      ctx.beginPath();
      ctx.moveTo(sx, h * 0.04);
      ctx.lineTo(sx, h * 0.96);
      ctx.strokeStyle = spGrad;
      ctx.lineWidth = i % 2 === 0 ? 2.6 : 1.5;
      ctx.stroke();

      // Delicate emissive canal glow (rainbow comb rows for comb-jelly!)
      if (emissiveCtx) {
        if (isComb && i % 2 === 0) {
          const combGrad = emissiveCtx.createLinearGradient(0, h * 0.08, 0, h * 0.92);
          combGrad.addColorStop(0.0, '#38bdf8');
          combGrad.addColorStop(0.25, '#34d399');
          combGrad.addColorStop(0.5, '#facc15');
          combGrad.addColorStop(0.75, '#f472b6');
          combGrad.addColorStop(1.0, '#a855f7');
          emissiveCtx.beginPath();
          emissiveCtx.moveTo(sx, h * 0.08);
          emissiveCtx.lineTo(sx, h * 0.92);
          emissiveCtx.strokeStyle = combGrad;
          emissiveCtx.lineWidth = 6.5;
          emissiveCtx.stroke();
        } else {
          emissiveCtx.beginPath();
          emissiveCtx.moveTo(sx, h * 0.08);
          emissiveCtx.lineTo(sx, h * 0.96);
          emissiveCtx.strokeStyle = isNettle
            ? 'rgba(251, 191, 36, 0.25)'
            : 'rgba(103, 232, 249, 0.24)';
          emissiveCtx.lineWidth = 2.0;
          emissiveCtx.stroke();
        }
      }
    };
    drawSpoke(x);
    if (i === 0) drawSpoke(w);
  }

  // Iconic 4-lobed glowing clover gonads (periodic at u = 0.125, 0.375, 0.625, 0.875)
  const paintCloverGonads = (targetCtx: CanvasRenderingContext2D, isEmissive: boolean) => {
    for (let k = 0; k < 4; k++) {
      const cx = ((k + 0.5) / 4) * w;
      const cy = h * 0.31;
      const rx = w * 0.072;
      const ry = h * 0.092;

      // Soft luminous outer aura
      const aura = targetCtx.createRadialGradient(cx, cy, rx * 0.2, cx, cy, rx * 1.65);
      aura.addColorStop(0, isEmissive ? 'rgba(244, 114, 182, 0.62)' : 'rgba(232, 121, 249, 0.42)');
      aura.addColorStop(0.55, isEmissive ? 'rgba(56, 189, 248, 0.38)' : 'rgba(192, 132, 252, 0.22)');
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      targetCtx.fillStyle = aura;
      targetCtx.beginPath();
      targetCtx.arc(cx, cy, rx * 1.65, 0, Math.PI * 2);
      targetCtx.fill();

      // Horseshoe / clover-ring gonad loop
      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.ellipse(cx, cy, rx, ry, 0, Math.PI * 0.16, Math.PI * 1.84);
      targetCtx.strokeStyle = isEmissive ? '#f0abfc' : '#e879f9';
      targetCtx.lineWidth = isEmissive ? 11 : 9;
      targetCtx.lineCap = 'round';
      targetCtx.stroke();

      targetCtx.beginPath();
      targetCtx.ellipse(cx, cy, rx, ry, 0, Math.PI * 0.2, Math.PI * 1.8);
      targetCtx.strokeStyle = isEmissive ? '#67e8f9' : '#f5d0fe';
      targetCtx.lineWidth = 4.5;
      targetCtx.stroke();
      targetCtx.restore();
    }
  };

  if (!isComb) {
    paintCloverGonads(ctx, false);
    if (emissiveCtx) paintCloverGonads(emissiveCtx, true);
  }

  // Iridescent opalescent rim band & glowing scallops (v = 0.84..1.0)
  const rimGrad = ctx.createLinearGradient(0, h * 0.82, 0, h);
  rimGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
  rimGrad.addColorStop(0.55, isNettle ? 'rgba(251, 146, 60, 0.55)' : 'rgba(103, 232, 249, 0.55)');
  rimGrad.addColorStop(1, isNettle ? 'rgba(254, 243, 199, 0.85)' : 'rgba(244, 114, 182, 0.82)');
  ctx.fillStyle = rimGrad;
  ctx.fillRect(0, h * 0.82, w, h * 0.18);

  if (emissiveCtx) {
    const emRim = emissiveCtx.createLinearGradient(0, h * 0.82, 0, h);
    emRim.addColorStop(0, 'rgba(0, 0, 0, 0)');
    emRim.addColorStop(0.5, isNettle ? 'rgba(249, 115, 22, 0.35)' : 'rgba(56, 189, 248, 0.45)');
    emRim.addColorStop(1, isNettle ? 'rgba(253, 224, 71, 0.72)' : 'rgba(232, 121, 249, 0.78)');
    emissiveCtx.fillStyle = emRim;
    emissiveCtx.fillRect(0, h * 0.82, w, h * 0.18);
  }

  paintJellyBump(bumpCtx, w, h);
}

function paintHeroPearlTurtle(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  isHawksbill = false
): void {
  if (isHawksbill) {
    paintTurtleShellAlbedo(ctx, w, h, seed, {
      deepBorder: '#271204',
      scuteOuter: '#78350f',
      scuteMid: '#b45309',
      sunburstGold: '#f59e0b',
      sunburstBright: '#fef08a',
      plastronTop: '#fef3c7',
      plastronBottom: '#fde68a',
      plastronSeam: '#92400e',
    });
  } else {
    // Hero Pearl Green Sea Turtle: emerald-jade & warm olive-amber tortoiseshell
    paintTurtleShellAlbedo(ctx, w, h, seed, {
      deepBorder: '#052e1c',
      scuteOuter: '#065f46',
      scuteMid: '#15803d',
      sunburstGold: '#ca8a04',
      sunburstBright: '#d9f99d',
      plastronTop: '#fef9e7',
      plastronBottom: '#f5e4bc',
      plastronSeam: '#a18050',
    });
  }
  paintTurtleShellBump(bumpCtx, w, h, seed);
}

function paintHeroSeahorse(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;
  const isLeafy = id === 'leafy-seadragon';
  const isRuby = id === 'ruby-seadragon';
  const isDwarf = id === 'dwarf-seahorse';

  // Warm golden-amber to coral-pink organic gradient (or variant palette)
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (isLeafy) {
    baseGrad.addColorStop(0.0, '#4d7c0f');
    baseGrad.addColorStop(0.42, '#84cc16');
    baseGrad.addColorStop(0.75, '#eab308');
    baseGrad.addColorStop(1.0, '#fef08a');
  } else if (isRuby) {
    baseGrad.addColorStop(0.0, '#881337');
    baseGrad.addColorStop(0.4, '#e11d48');
    baseGrad.addColorStop(0.78, '#fb7185');
    baseGrad.addColorStop(1.0, '#fda4af');
  } else if (isDwarf) {
    baseGrad.addColorStop(0.0, '#b45309');
    baseGrad.addColorStop(0.4, '#f59e0b');
    baseGrad.addColorStop(0.76, '#fbbf24');
    baseGrad.addColorStop(1.0, '#fef08a');
  } else {
    // Hero Luminous Coral Seahorse (golden-amber to coral-pink)
    baseGrad.addColorStop(0.0, '#e11d48');
    baseGrad.addColorStop(0.28, '#fb7185');
    baseGrad.addColorStop(0.58, '#fb923c');
    baseGrad.addColorStop(0.82, '#fbbf24');
    baseGrad.addColorStop(1.0, '#fef08a');
  }
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  applyOrganicMottling(ctx, w, h, seed + 19, '#9f1239', '#fef08a', 0.16, 12, 10);

  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
  }

  // Segmented bony trunk armor rings (matching paintSeahorseArmorBump pixel-for-pixel!)
  const ringCount = 22;
  const startX = w * 0.12;
  const ringStep = (w - startX) / ringCount;
  const grooveCol = isLeafy ? '#365314' : isDwarf ? '#78350f' : '#881337';
  const crestCol = isLeafy ? '#d9f99d' : '#fef08a';

  for (let i = 0; i < ringCount; i++) {
    const xc = startX + (i + 0.5) * ringStep;
    const rg = ctx.createLinearGradient(xc - ringStep * 0.5, 0, xc + ringStep * 0.5, 0);
    rg.addColorStop(0.0, rgba(grooveCol, 0.42));
    rg.addColorStop(0.28, rgba(grooveCol, 0));
    rg.addColorStop(0.5, rgba(crestCol, 0.36));
    rg.addColorStop(0.72, rgba(grooveCol, 0));
    rg.addColorStop(1.0, rgba(grooveCol, 0.42));
    ctx.fillStyle = rg;
    ctx.fillRect(xc - ringStep * 0.5, 0, ringStep + 1, h);

    if (emissiveCtx) {
      const eg = emissiveCtx.createLinearGradient(xc - ringStep * 0.35, 0, xc + ringStep * 0.35, 0);
      eg.addColorStop(0, 'rgba(0, 0, 0, 0)');
      eg.addColorStop(0.5, isRuby ? 'rgba(251, 113, 133, 0.38)' : 'rgba(251, 146, 60, 0.24)');
      eg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      emissiveCtx.fillStyle = eg;
      emissiveCtx.fillRect(xc - ringStep * 0.35, h * 0.08, ringStep * 0.7, h * 0.76);
    }

    // Tiny pearlescent dermal tubercles at armor intersections
    for (const kv of [0.16, 0.44, 0.74]) {
      const ky = h * kv;
      ctx.beginPath();
      ctx.arc(xc, ky, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = rgba('#fffbeb', 0.72);
      ctx.fill();
      ctx.strokeStyle = rgba(grooveCol, 0.45);
      ctx.lineWidth = 1.1;
      ctx.stroke();

      if (emissiveCtx) {
        const tg = emissiveCtx.createRadialGradient(xc, ky, 0.4, xc, ky, 6);
        tg.addColorStop(0, isRuby ? 'rgba(253, 164, 175, 0.75)' : 'rgba(254, 240, 138, 0.65)');
        tg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        emissiveCtx.fillStyle = tg;
        emissiveCtx.beginPath();
        emissiveCtx.arc(xc, ky, 6, 0, Math.PI * 2);
        emissiveCtx.fill();
      }
    }
  }

  // Delicate coral freckles on head & snout
  const rng = createRng(seed + 137);
  for (let i = 0; i < 24; i++) {
    ctx.beginPath();
    ctx.arc(w * (0.02 + rng() * 0.14), h * (0.14 + rng() * 0.7), 1.4 + rng() * 2.2, 0, Math.PI * 2);
    ctx.fillStyle = rgba('#fffbeb', 0.48);
    ctx.fill();
  }

  paintSeahorseArmorBump(bumpCtx, w, h, seed);
}

function paintHeroBlueRingedOctopus(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number
): void {
  // Warm ochre-gold / sand velvety cephalopod skin
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#b45309');
  baseGrad.addColorStop(0.24, '#d97706');
  baseGrad.addColorStop(0.55, '#f59e0b');
  baseGrad.addColorStop(0.78, '#fbbf24');
  baseGrad.addColorStop(0.86, '#fde68a');
  baseGrad.addColorStop(1.0, '#fef3c7');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Rich dappled dark caramel maculae mottling across mantle & arms
  applyOrganicMottling(ctx, w, h, seed + 23, '#78350f', '#fde68a', 0.28, 8, 8, 0, h * 0.8);

  const rings = generateOctopusRings(w, h, seed);

  // Paint organic caramel maculae patches anchoring clusters of rings
  const rng = createRng(seed + 251);
  for (let i = 0; i < rings.length; i += 2) {
    const r = rings[i];
    const mac = ctx.createRadialGradient(r.x, r.y, r.rx * 0.4, r.x, r.y, r.rx * 2.4);
    mac.addColorStop(0, 'rgba(120, 53, 15, 0.52)');
    mac.addColorStop(0.65, 'rgba(146, 64, 14, 0.26)');
    mac.addColorStop(1, 'rgba(146, 64, 14, 0)');
    ctx.fillStyle = mac;
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, r.rx * 2.4, r.ry * 2.2, (rng() - 0.5) * 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
  }

  // 36+ vivid electric-cyan / cobalt glowing rings with dark outer halos (ALBEDO + EMISSIVE!)
  for (const r of rings) {
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.rot);

    // Outer dark charcoal-chocolate halo
    ctx.beginPath();
    ctx.ellipse(0, 0, r.rx + 4.2, r.ry + 4.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(28, 12, 2, 0.88)';
    ctx.fill();

    // Inner dark caramel ring interior
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(2, r.rx - 3.6), Math.max(2, r.ry - 3.6), 0, 0, Math.PI * 2);
    ctx.fillStyle = '#5c2808';
    ctx.fill();

    // Electric cobalt outer ring + neon cyan core ring
    ctx.beginPath();
    ctx.ellipse(0, 0, r.rx, r.ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 4.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, r.rx, r.ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, r.rx, r.ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#a5f3fc';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();

    // Matching glowing ring on EMISSIVE canvas at exact sub-pixel coordinates!
    if (emissiveCtx) {
      emissiveCtx.save();
      emissiveCtx.translate(r.x, r.y);
      emissiveCtx.rotate(r.rot);
      emissiveCtx.shadowColor = '#0ea5e9';
      emissiveCtx.shadowBlur = 10;

      emissiveCtx.beginPath();
      emissiveCtx.ellipse(0, 0, r.rx, r.ry, 0, 0, Math.PI * 2);
      emissiveCtx.strokeStyle = '#0ea5e9';
      emissiveCtx.lineWidth = 5.2;
      emissiveCtx.stroke();

      emissiveCtx.shadowBlur = 4;
      emissiveCtx.beginPath();
      emissiveCtx.ellipse(0, 0, r.rx, r.ry, 0, 0, Math.PI * 2);
      emissiveCtx.strokeStyle = '#67e8f9';
      emissiveCtx.lineWidth = 2.4;
      emissiveCtx.stroke();
      emissiveCtx.restore();
    }
  }

  paintOctopusSkinBump(bumpCtx, w, h, seed);
}

function paintHeroAngelfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Silvery-pearl metallic compressed flank with warm champagne-gold luster
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#1e3a8a');
  baseGrad.addColorStop(0.16, '#0284c7');
  baseGrad.addColorStop(0.32, '#e2e8f0');
  baseGrad.addColorStop(0.54, '#f8fafc');
  baseGrad.addColorStop(0.76, '#fef08a');
  baseGrad.addColorStop(1.0, '#eab308');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Iridescent royal-blue & cyan dorsal sheen
  const dorsalSheen = ctx.createLinearGradient(0, 0, 0, h * 0.34);
  dorsalSheen.addColorStop(0.0, 'rgba(30, 58, 138, 0.85)');
  dorsalSheen.addColorStop(0.45, 'rgba(56, 189, 248, 0.42)');
  dorsalSheen.addColorStop(1.0, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = dorsalSheen;
  ctx.fillRect(0, 0, w, h * 0.34);

  // Fine shimmering horizontal gold & turquoise Emperor pin-stripes across mid-rear flank
  ctx.save();
  for (let i = 0; i < 16; i++) {
    const y0 = h * (0.16 + (i / 16) * 0.68);
    ctx.beginPath();
    ctx.moveTo(w * 0.24, y0);
    ctx.bezierCurveTo(w * 0.48, y0 - 12, w * 0.72, y0 - 20, w * 0.98, y0 - 8);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(250, 204, 21, 0.48)' : 'rgba(56, 189, 248, 0.34)';
    ctx.lineWidth = 3.6;
    ctx.stroke();
  }
  ctx.restore();

  // Regal ink-black & molten-gold vertical curved bands!
  const drawRegalBand = (uCenter: number, halfW: number, curve: number, goldTrim: string, cyanTrim: string) => {
    const trace = (pad: number) => {
      ctx.beginPath();
      ctx.moveTo(w * (uCenter - halfW) - pad, -4);
      ctx.bezierCurveTo(
        w * (uCenter - halfW + curve) - pad, h * 0.35,
        w * (uCenter - halfW + curve * 0.5) - pad, h * 0.70,
        w * (uCenter - halfW * 0.8) - pad, h + 4
      );
      ctx.lineTo(w * (uCenter + halfW * 0.8) + pad, h + 4);
      ctx.bezierCurveTo(
        w * (uCenter + halfW + curve * 0.5) + pad, h * 0.70,
        w * (uCenter + halfW + curve) + pad, h * 0.35,
        w * (uCenter + halfW) + pad, -4
      );
      ctx.closePath();
    };

    ctx.save();
    trace(7);
    ctx.fillStyle = rgba(goldTrim, 0.85);
    ctx.fill();
    trace(3.2);
    ctx.fillStyle = rgba(cyanTrim, 0.75);
    ctx.fill();
    trace(0);
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#090d16');
    bg.addColorStop(0.45, '#111827');
    bg.addColorStop(1.0, '#0f172a');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.restore();
  };

  // Band 1: Royal eye-mask band
  drawRegalBand(0.18, 0.042, 0.032, '#facc15', '#38bdf8');
  // Band 2: Broad majestic central band
  drawRegalBand(0.45, 0.056, -0.025, '#fde047', '#60a5fa');
  // Band 3: Posterior royal band
  drawRegalBand(0.73, 0.048, -0.035, '#facc15', '#38bdf8');

  paintSubtleScaleAlbedoOverlay(ctx, w, h, 13, 13, '#ffffff', '#1e3a8a', 0.16, 0.22);
  paintOperculumAndCheek(ctx, w, h, 0.25, 0.28, '#fef08a');
  paintFishScaleBump(bumpCtx, w, h, seed, 13, 13, 0.82);
}

function paintHeroGoldenKoi(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  isTancho = false
): void {
  // Glossy porcelain snow-white body
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#fffefb');
  baseGrad.addColorStop(0.42, '#faf8f3');
  baseGrad.addColorStop(0.82, '#f1eee8');
  baseGrad.addColorStop(1.0, '#e7e2d9');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle translucent porcelain blush near cheeks
  const cheek = ctx.createRadialGradient(w * 0.22, h * 0.5, 4, w * 0.22, h * 0.5, 42);
  cheek.addColorStop(0, 'rgba(251, 146, 60, 0.16)');
  cheek.addColorStop(1, 'rgba(251, 146, 60, 0)');
  ctx.fillStyle = cheek;
  ctx.fillRect(w * 0.12, h * 0.36, 95, 110);

  if (isTancho) {
    // Tancho Koi: Single iconic vermilion-red circular crest on forehead (u = 0.09..0.22, v = 0..0.22)
    const cg = ctx.createRadialGradient(w * 0.155, h * 0.08, 6, w * 0.155, h * 0.09, w * 0.085);
    cg.addColorStop(0.0, '#ef4444');
    cg.addColorStop(0.75, '#dc2626');
    cg.addColorStop(1.0, '#b91c1c');
    ctx.beginPath();
    ctx.ellipse(w * 0.155, h * 0.075, w * 0.068, h * 0.11, 0, 0, Math.PI * 2);
    ctx.fillStyle = cg;
    ctx.fill();
  } else {
    // Champion Kohaku Koi: Crisp bold organically curved vermilion-crimson saddle patches
    const paintHiPatch = (buildPath: () => void) => {
      ctx.save();
      buildPath();
      const hg = ctx.createLinearGradient(0, 0, 0, h * 0.6);
      hg.addColorStop(0.0, '#dc2626');
      hg.addColorStop(0.45, '#ef4444');
      hg.addColorStop(0.85, '#f97316');
      hg.addColorStop(1.0, '#ea580c');
      ctx.fillStyle = hg;
      ctx.fill();

      // Crisp Kiwa outline sheen
      ctx.strokeStyle = 'rgba(185, 28, 28, 0.45)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    };

    // Patch 1: Forehead / shoulder Hi blaze
    paintHiPatch(() => {
      ctx.beginPath();
      ctx.moveTo(w * 0.08, -4);
      ctx.bezierCurveTo(w * 0.06, h * 0.22, w * 0.14, h * 0.36, w * 0.22, h * 0.30);
      ctx.bezierCurveTo(w * 0.28, h * 0.24, w * 0.27, h * 0.08, w * 0.25, -4);
      ctx.closePath();
    });

    // Patch 2: Sweeping main Kohaku dorsal-flank saddle
    paintHiPatch(() => {
      ctx.beginPath();
      ctx.moveTo(w * 0.33, -4);
      ctx.bezierCurveTo(w * 0.30, h * 0.26, w * 0.36, h * 0.56, w * 0.47, h * 0.54);
      ctx.bezierCurveTo(w * 0.57, h * 0.52, w * 0.65, h * 0.36, w * 0.64, -4);
      ctx.closePath();
    });

    // Patch 3: Rear peduncle vermilion saddle
    paintHiPatch(() => {
      ctx.beginPath();
      ctx.moveTo(w * 0.72, -4);
      ctx.bezierCurveTo(w * 0.71, h * 0.22, w * 0.76, h * 0.44, w * 0.83, h * 0.38);
      ctx.bezierCurveTo(w * 0.90, h * 0.32, w * 0.90, h * 0.14, w * 0.88, -4);
      ctx.closePath();
    });

    // Tasteful Sumi ink brush accents (Sanke elegance)
    const sumiSpots: [number, number, number, number, number][] = [
      [0.31, 0.22, 14, 9, 0.3],
      [0.57, 0.36, 17, 11, -0.4],
      [0.71, 0.28, 12, 8, 0.2],
    ];
    for (const [u, v, rx, ry, rot] of sumiSpots) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(w * u, h * v, rx, ry, rot, 0, Math.PI * 2);
      ctx.fillStyle = '#18181b';
      ctx.fill();
      ctx.restore();
    }
  }

  // Glossy porcelain overlapping diamond carp scale luster
  paintSubtleScaleAlbedoOverlay(ctx, w, h, 20, 20, '#ffffff', '#b45309', 0.16, 0.22);
  paintOperculumAndCheek(ctx, w, h, 0.24, 0.18, '#ffffff');
  // Larger plump overlapping Nishikigoi diamond scales in bump map
  paintFishScaleBump(bumpCtx, w, h, seed, 20, 20, 1.0);
}

function paintHeroPufferfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  isTigerPuffer = false
): void {
  // Warm honey-gold / olive-amber dorsal fading smoothly into creamy pale-ivory ribbed belly
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (isTigerPuffer) {
    baseGrad.addColorStop(0.0, '#1e293b');
    baseGrad.addColorStop(0.28, '#334155');
    baseGrad.addColorStop(0.54, '#64748b');
    baseGrad.addColorStop(0.64, '#e2e8f0');
    baseGrad.addColorStop(1.0, '#ffffff');
  } else {
    baseGrad.addColorStop(0.0, '#854d0e');
    baseGrad.addColorStop(0.20, '#ca8a04');
    baseGrad.addColorStop(0.46, '#eab308');
    baseGrad.addColorStop(0.58, '#fde047');
    baseGrad.addColorStop(0.68, '#fef9c3');
    baseGrad.addColorStop(1.0, '#fffdf5');
  }
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  applyOrganicMottling(
    ctx,
    w,
    h,
    seed + 33,
    isTigerPuffer ? '#0f172a' : '#713f12',
    '#fef9c3',
    0.2,
    10,
    8,
    0,
    h * 0.62
  );

  // Dark organic dorsal saddles + leopard / porcupine speckles (v < 0.58)
  const rng = createRng(seed + 307);
  if (!isTigerPuffer) {
    // Soft dusky olive-amber dorsal blotches
    for (const u of [0.22, 0.48, 0.74]) {
      const dg = ctx.createRadialGradient(w * u, h * 0.14, 10, w * u, h * 0.16, 62);
      dg.addColorStop(0, 'rgba(113, 63, 18, 0.42)');
      dg.addColorStop(1, 'rgba(113, 63, 18, 0)');
      ctx.fillStyle = dg;
      ctx.fillRect(w * u - 70, 0, 140, h * 0.4);
    }
  }

  const spotCount = isTigerPuffer ? 42 : 76;
  for (let i = 0; i < spotCount; i++) {
    const sx = w * (0.06 + rng() * 0.88);
    const sy = h * (0.04 + rng() * 0.52);
    const vFactor = 1 - sy / (h * 0.6);
    const rx = (3.0 + rng() * 6.5) * (0.65 + vFactor * 0.55);
    const ry = rx * (0.72 + rng() * 0.35);

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate((rng() - 0.5) * 1.4);
    if (isTigerPuffer && rx > 6.5) {
      // White-rimmed dark jaguar blotches for Tiger Puffer
      ctx.beginPath();
      ctx.ellipse(0, 0, rx + 2.4, ry + 2.4, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(248, 250, 252, 0.75)';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = isTigerPuffer
      ? 'rgba(15, 23, 42, 0.85)'
      : `rgba(69, 26, 3, ${(0.52 + rng() * 0.36).toFixed(3)})`;
    ctx.fill();
    ctx.restore();
  }

  // Subtle ribbed pale-ivory belly shading (v > 0.60)
  for (let i = 0; i < 12; i++) {
    const y = h * lerp(0.63, 0.96, i / 11);
    ctx.beginPath();
    ctx.moveTo(w * 0.08, y);
    ctx.quadraticCurveTo(w * 0.5, y + 6, w * 0.88, y);
    ctx.strokeStyle = 'rgba(180, 150, 95, 0.16)';
    ctx.lineWidth = 2.0;
    ctx.stroke();
  }

  paintPufferSkinBump(bumpCtx, w, h, seed);
}

function paintHeroLionfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Warm creamy-ivory base
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#fff1f2');
  baseGrad.addColorStop(0.5, '#fefce8');
  baseGrad.addColorStop(1.0, '#fde68a');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Dramatic alternating maroon-crimson, warm terracotta & crisp ivory vertical zebra bands!
  const bands: { u: number; width: number; color: string; curve: number }[] = [
    { u: 0.06, width: 0.032, color: '#9f1239', curve: 0.015 },
    { u: 0.13, width: 0.022, color: '#c2410c', curve: 0.018 },
    { u: 0.19, width: 0.044, color: '#7f1d1d', curve: 0.022 }, // Bold ocular eye bar
    { u: 0.27, width: 0.026, color: '#b45309', curve: 0.015 },
    { u: 0.34, width: 0.048, color: '#881337', curve: 0.012 },
    { u: 0.42, width: 0.024, color: '#c2410c', curve: 0.008 },
    { u: 0.49, width: 0.052, color: '#9f1239', curve: 0.004 },
    { u: 0.58, width: 0.025, color: '#b45309', curve: -0.005 },
    { u: 0.65, width: 0.048, color: '#881337', curve: -0.012 },
    { u: 0.73, width: 0.024, color: '#c2410c', curve: -0.016 },
    { u: 0.80, width: 0.046, color: '#9f1239', curve: -0.02 },
    { u: 0.88, width: 0.024, color: '#b45309', curve: -0.02 },
    { u: 0.94, width: 0.040, color: '#7f1d1d', curve: -0.018 },
  ];

  for (const b of bands) {
    const xL = w * (b.u - b.width * 0.5);
    const xR = w * (b.u + b.width * 0.5);
    const cx = w * b.curve;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(xL, -4);
    ctx.bezierCurveTo(xL + cx, h * 0.35, xL + cx * 0.7, h * 0.72, xL - cx * 0.2, h + 4);
    ctx.lineTo(xR - cx * 0.2, h + 4);
    ctx.bezierCurveTo(xR + cx * 0.7, h * 0.72, xR + cx, h * 0.35, xR, -4);
    ctx.closePath();

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, darkenHex(b.color, 0.2));
    bg.addColorStop(0.45, b.color);
    bg.addColorStop(0.85, lightenHex(b.color, 0.12));
    bg.addColorStop(1.0, darkenHex(b.color, 0.1));
    ctx.fillStyle = bg;
    ctx.fill();

    // Crisp hairline espresso-maroon edging for anatomical jewel precision
    ctx.strokeStyle = 'rgba(59, 7, 24, 0.65)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  paintSubtleScaleAlbedoOverlay(ctx, w, h, 14, 14, '#fff1f2', '#4c0519', 0.14, 0.22);
  paintOperculumAndCheek(ctx, w, h, 0.26, 0.32, '#fff1f2');
  paintFishScaleBump(bumpCtx, w, h, seed, 14, 14, 0.9);
}

function paintHeroAnglerfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number
): void {
  // Craggy abyssal obsidian-plum textured deep-sea skin
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#0f0c24');
  baseGrad.addColorStop(0.32, '#1e1b4b');
  baseGrad.addColorStop(0.66, '#271a42');
  baseGrad.addColorStop(1.0, '#111827');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  applyOrganicMottling(ctx, w, h, seed + 43, '#05040d', '#4c1d95', 0.36, 10, 10);
  applyOrganicMottling(ctx, w, h, seed + 77, '#090d16', '#6366f1', 0.16, 22, 18);

  // Subtle craggy wart highlights & dark abyssal jaw crevices
  const rng = createRng(seed + 197);
  for (let i = 0; i < 75; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const r = 4 + rng() * 9;
    const wg = ctx.createRadialGradient(x - r * 0.2, y - r * 0.2, 0.5, x, y, r);
    wg.addColorStop(0, 'rgba(129, 140, 248, 0.24)');
    wg.addColorStop(0.6, 'rgba(49, 46, 129, 0.16)');
    wg.addColorStop(1, 'rgba(9, 13, 22, 0.35)');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Deep jaw fold shadows near snout/mouth
  for (let i = 0; i < 6; i++) {
    const u0 = 0.04 + i * 0.048;
    ctx.beginPath();
    ctx.moveTo(w * u0, h * 0.32);
    ctx.quadraticCurveTo(w * (u0 + 0.03), h * 0.54, w * (u0 - 0.01), h * 0.78);
    ctx.strokeStyle = 'rgba(4, 6, 16, 0.65)';
    ctx.lineWidth = 3.2;
    ctx.stroke();
  }

  // Faint bioluminescent icy-cyan lateral sensory pores (albedo + emissive)
  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
  }

  const pores: [number, number][] = [];
  // Upper lateral-line constellation
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    pores.push([w * lerp(0.18, 0.88, t), h * (0.40 - 0.06 * Math.sin(t * Math.PI))]);
  }
  // Jaw sensory curve pores
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    pores.push([w * lerp(0.08, 0.30, t), h * lerp(0.64, 0.54, t)]);
  }
  // Lure forehead crest faint glow
  if (emissiveCtx) {
    const crestGlow = emissiveCtx.createRadialGradient(w * 0.08, h * 0.06, 2, w * 0.08, h * 0.06, 36);
    crestGlow.addColorStop(0, 'rgba(103, 232, 249, 0.58)');
    crestGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    emissiveCtx.fillStyle = crestGlow;
    emissiveCtx.fillRect(0, 0, w * 0.22, h * 0.2);
  }

  for (const [px, py] of pores) {
    ctx.beginPath();
    ctx.arc(px, py, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(103, 232, 249, 0.68)';
    ctx.fill();

    if (emissiveCtx) {
      const pg = emissiveCtx.createRadialGradient(px, py, 0.5, px, py, 9);
      pg.addColorStop(0, 'rgba(165, 243, 252, 0.92)');
      pg.addColorStop(0.4, 'rgba(56, 189, 248, 0.45)');
      pg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      emissiveCtx.fillStyle = pg;
      emissiveCtx.beginPath();
      emissiveCtx.arc(px, py, 9, 0, Math.PI * 2);
      emissiveCtx.fill();
    }
  }

  paintAnglerSkinBump(bumpCtx, w, h, seed);
}

// ============================================================================
// Iconic Sibling Painters (Orca, Whale Shark, Humpback, Mandarinfish, etc.)
// ============================================================================

function paintOrcaBody(ctx: CanvasRenderingContext2D, bumpCtx: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  // Glossy obsidian-black cetacean body
  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0.0, '#050810');
  base.addColorStop(0.55, '#0f172a');
  base.addColorStop(1.0, '#1e293b');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Soft misty-grey dorsal saddle patch behind dorsal fin (u = 0.44..0.60, v = 0..0.24)
  const saddle = ctx.createRadialGradient(w * 0.52, h * 0.08, 8, w * 0.52, h * 0.11, w * 0.11);
  saddle.addColorStop(0, 'rgba(203, 213, 225, 0.65)');
  saddle.addColorStop(0.65, 'rgba(148, 163, 184, 0.35)');
  saddle.addColorStop(1, 'rgba(148, 163, 184, 0)');
  ctx.fillStyle = saddle;
  ctx.beginPath();
  ctx.ellipse(w * 0.52, h * 0.09, w * 0.11, h * 0.15, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Iconic crisp snow-white post-ocular eye patch (u = 0.14..0.25, v = 0.25..0.38)
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(w * 0.195, h * 0.31, w * 0.062, h * 0.056, -0.14, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Dramatic snow-white belly + upward sweeping flank blaze!
  ctx.beginPath();
  ctx.moveTo(0, h * 0.66);
  ctx.bezierCurveTo(w * 0.18, h * 0.68, w * 0.36, h * 0.72, w * 0.48, h * 0.68);
  ctx.bezierCurveTo(w * 0.55, h * 0.64, w * 0.58, h * 0.46, w * 0.69, h * 0.44);
  ctx.bezierCurveTo(w * 0.74, h * 0.44, w * 0.68, h * 0.62, w * 0.65, h * 0.74);
  ctx.bezierCurveTo(w * 0.74, h * 0.78, w * 0.86, h * 0.84, w * 0.94, h * 0.88);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.restore();

  paintWhaleSkinBump(bumpCtx, w, h, seed, false, false);
}

function paintWhaleSharkBody(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#0f1c3a');
  grad.addColorStop(0.32, '#1e3a5f');
  grad.addColorStop(0.60, '#2c4c72');
  grad.addColorStop(0.68, '#e2e8f0');
  grad.addColorStop(1.0, '#f8fafc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  applyOrganicMottling(ctx, w, h, seed + 11, '#091124', '#60a5fa', 0.14, 12, 8, 0, h * 0.64);

  // Iconic whale-shark pale checkerboard grid bars + starry polka dots!
  ctx.save();
  for (let c = 0; c < 15; c++) {
    const x = w * (0.14 + c * 0.056);
    ctx.beginPath();
    ctx.moveTo(x, h * 0.02);
    ctx.quadraticCurveTo(x + 6, h * 0.30, x - 3, h * 0.60);
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.28)';
    ctx.lineWidth = 2.8;
    ctx.stroke();
  }
  for (let r = 0; r < 4; r++) {
    const y = h * (0.12 + r * 0.13);
    ctx.beginPath();
    ctx.moveTo(w * 0.14, y);
    ctx.lineTo(w * 0.94, y + 6);
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.22)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  const rng = createRng(seed + 419);
  for (let c = 0; c < 18; c++) {
    for (let r = 0; r < 8; r++) {
      const x = w * (0.08 + c * 0.05) + (rng() - 0.5) * 9;
      const y = h * (0.05 + r * 0.072) + (rng() - 0.5) * 7;
      const rad = 2.2 + rng() * 3.8;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(240, 249, 255, 0.85)';
      ctx.fill();
    }
  }
  ctx.restore();

  paintSharkGillSlits(ctx, w, h, 'albedo', 0.22, 0.33, 0.36, 0.60);
  paintSharkDenticleBump(bumpCtx, w, h, seed);
}

// ============================================================================
// Phase 2 Bespoke Species Painters (All 17 Remaining Kinds / 49 Species)
// ============================================================================

function paintPhase2Butterflyfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;

  if (id === 'copperband-butterfly') {
    // Gleaming pearlescent snow-white body with 4 crisp warm copper-orange vertical bands + false eyespot
    paintCountershadedBase(ctx, w, h, '#e2e8f0', '#ffffff', '#f8fafc', '#ffffff');
    const bands: [number, number, number][] = [
      [0.18, 0.052, 0.025], // Eye bar
      [0.37, 0.068, 0.015], // Front torso
      [0.60, 0.078, -0.015], // Rear torso
      [0.84, 0.056, -0.02], // Caudal peduncle
    ];
    for (const [uc, bw, curve] of bands) {
      const xL = w * (uc - bw * 0.5);
      const xR = w * (uc + bw * 0.5);
      const cx = w * curve;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(xL, -4);
      ctx.bezierCurveTo(xL + cx, h * 0.36, xL + cx * 0.6, h * 0.72, xL - cx * 0.2, h + 4);
      ctx.lineTo(xR - cx * 0.2, h + 4);
      ctx.bezierCurveTo(xR + cx * 0.6, h * 0.72, xR + cx, h * 0.36, xR, -4);
      ctx.closePath();
      const cg = ctx.createLinearGradient(0, 0, 0, h);
      cg.addColorStop(0.0, '#c2410c');
      cg.addColorStop(0.45, '#f97316');
      cg.addColorStop(0.85, '#fb923c');
      cg.addColorStop(1.0, '#ea580c');
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(41, 18, 6, 0.78)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }
    // Iconic velvety-black white-ringed false eyespot (ocellus) on rear dorsal flank
    ctx.beginPath();
    ctx.arc(w * 0.72, h * 0.24, 24, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(w * 0.72, h * 0.24, 17.5, 0, Math.PI * 2);
    ctx.fillStyle = '#090d16';
    ctx.fill();
  } else if (id === 'threadfin-butterfly') {
    // Pearl-white front transitioning to radiant canary-gold rear + crisscrossing dark chevron lines + eyespot + eye mask
    const fg = ctx.createLinearGradient(w * 0.42, 0, w * 0.76, 0);
    fg.addColorStop(0.0, '#f8fafc');
    fg.addColorStop(0.55, '#fef9c3');
    fg.addColorStop(1.0, '#facc15');
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, w, h);

    // Crisscrossing dark herringbone chevron pinstripes
    ctx.save();
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.52)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 6; i++) {
      const x = w * (0.26 + i * 0.075);
      ctx.beginPath();
      ctx.moveTo(x - 18, h * 0.08);
      ctx.lineTo(x + 42, h * 0.48);
      ctx.stroke();
    }
    for (let i = 0; i < 9; i++) {
      const x = w * (0.28 + i * 0.068);
      ctx.beginPath();
      ctx.moveTo(x + 36, h * 0.42);
      ctx.lineTo(x - 24, h * 0.88);
      ctx.stroke();
    }
    ctx.restore();

    // Bold jet-black vertical eye mask bar
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(w * 0.14, -4);
    ctx.quadraticCurveTo(w * 0.22, h * 0.44, w * 0.17, h + 4);
    ctx.lineTo(w * 0.25, h + 4);
    ctx.quadraticCurveTo(w * 0.29, h * 0.44, w * 0.22, -4);
    ctx.closePath();
    ctx.fillStyle = '#090d16';
    ctx.fill();
    ctx.restore();

    // False eyespot on upper rear golden zone
    ctx.beginPath();
    ctx.arc(w * 0.74, h * 0.22, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#fef08a';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(w * 0.74, h * 0.22, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#090d16';
    ctx.fill();
  } else if (id === 'raccoon-butterfly') {
    // Warm sunlit golden-amber body with oblique honey stripes + iconic black raccoon mask & snow-white collar
    paintCountershadedBase(ctx, w, h, '#b45309', '#f59e0b', '#fef08a', '#fde047');
    for (let i = 0; i < 10; i++) {
      const y = h * (0.14 + i * 0.074);
      ctx.beginPath();
      ctx.moveTo(w * 0.30, y + 26);
      ctx.lineTo(w * 0.86, y - 22);
      ctx.strokeStyle = 'rgba(146, 64, 14, 0.34)';
      ctx.lineWidth = 4.2;
      ctx.stroke();
    }
    // Snow-white collar behind raccoon mask
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(w * 0.18, -4);
    ctx.quadraticCurveTo(w * 0.31, h * 0.36, w * 0.26, h * 0.74);
    ctx.lineTo(w * 0.33, h * 0.70);
    ctx.quadraticCurveTo(w * 0.37, h * 0.34, w * 0.26, -4);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // Jet-black raccoon eye mask
    ctx.beginPath();
    ctx.moveTo(w * 0.10, -4);
    ctx.quadraticCurveTo(w * 0.23, h * 0.38, w * 0.18, h * 0.76);
    ctx.lineTo(w * 0.26, h * 0.72);
    ctx.quadraticCurveTo(w * 0.30, h * 0.36, w * 0.19, -4);
    ctx.closePath();
    ctx.fillStyle = '#090d16';
    ctx.fill();

    // Dark caudal saddle band
    ctx.beginPath();
    ctx.ellipse(w * 0.84, h * 0.44, w * 0.05, h * 0.28, -0.1, 0, Math.PI * 2);
    ctx.fillStyle = '#090d16';
    ctx.fill();
    ctx.restore();
  } else if (id === 'clown-triggerfish') {
    // Iconic Clown Triggerfish: jet-black lower flank/belly with bold snow-white polka dots,
    // sunshine-yellow reticulated leopard dorsal saddle, bright tangerine lips & white snout ring!
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, w, h);

    // Bright sunshine-yellow dorsal saddle (v < 0.43, u = 0.22..0.78)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(w * 0.20, 0);
    ctx.lineTo(w * 0.80, 0);
    ctx.bezierCurveTo(w * 0.76, h * 0.32, w * 0.62, h * 0.44, w * 0.48, h * 0.43);
    ctx.bezierCurveTo(w * 0.32, h * 0.42, w * 0.22, h * 0.26, w * 0.20, 0);
    ctx.closePath();
    const sg = ctx.createLinearGradient(0, 0, 0, h * 0.44);
    sg.addColorStop(0.0, '#eab308');
    sg.addColorStop(0.65, '#facc15');
    sg.addColorStop(1.0, '#fde047');
    ctx.fillStyle = sg;
    ctx.fill();

    // Black reticulated leopard spots inside yellow dorsal saddle
    ctx.clip();
    const rngD = createRng(seed + 701);
    for (let i = 0; i < 32; i++) {
      const sx = w * (0.22 + rngD() * 0.56);
      const sy = h * (0.04 + rngD() * 0.37);
      ctx.beginPath();
      ctx.ellipse(sx, sy, 7 + rngD() * 10, 5 + rngD() * 7, (rngD() - 0.5) * 1.4, 0, Math.PI * 2);
      ctx.fillStyle = '#0b1120';
      ctx.fill();
    }
    ctx.restore();

    // Bold crisp snow-white polka dots across jet-black lower flank & belly (v > 0.45)
    const rngP = createRng(seed + 709);
    const polkaSpots: [number, number, number][] = [];
    for (let tries = 0; tries < 220 && polkaSpots.length < 34; tries++) {
      const px = w * (0.14 + rngP() * 0.74);
      const py = h * (0.48 + rngP() * 0.46);
      const pr = 11 + rngP() * 11;
      let ok = true;
      for (const [ox, oy, or] of polkaSpots) {
        if (Math.hypot(px - ox, py - oy) < pr + or + 6) {
          ok = false;
          break;
        }
      }
      if (ok) polkaSpots.push([px, py, pr]);
    }
    for (const [px, py, pr] of polkaSpots) {
      const dg = ctx.createRadialGradient(px - 2, py - 2, 1, px, py, pr);
      dg.addColorStop(0.0, '#ffffff');
      dg.addColorStop(0.84, '#f1f5f9');
      dg.addColorStop(1.0, '#cbd5e1');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Vivid tangerine-orange lips (u < 0.09) + crisp white snout ring + yellow eye bridge & peduncle
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.ellipse(w * 0.04, h * 0.48, w * 0.06, h * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(w * 0.11, h * 0.34);
    ctx.quadraticCurveTo(w * 0.09, h * 0.48, w * 0.12, h * 0.62);
    ctx.stroke();

    // Yellow-gold caudal peduncle ring
    ctx.fillStyle = '#facc15';
    ctx.fillRect(w * 0.86, h * 0.30, w * 0.09, h * 0.40);
  } else if (id === 'picasso-triggerfish') {
    // Cubist Picasso Triggerfish masterpiece!
    paintCountershadedBase(ctx, w, h, '#d6d3d1', '#f5f5f4', '#ffffff', '#ffffff');

    // Royal sapphire-blue & jet-black forehead crown band across eye
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(w * 0.16, 0);
    ctx.lineTo(w * 0.29, 0);
    ctx.lineTo(w * 0.27, h * 0.44);
    ctx.lineTo(w * 0.15, h * 0.44);
    ctx.closePath();
    ctx.fillStyle = '#0ea5e9';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Diagonal geometric black, electric-cyan & golden-ochre Picasso wedges
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(w * 0.32, h * 0.34);
    ctx.lineTo(w * 0.74, h * 0.88);
    ctx.lineTo(w * 0.56, h * 0.98);
    ctx.lineTo(w * 0.22, h * 0.48);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.moveTo(w * 0.20, h * 0.44);
    ctx.lineTo(w * 0.56, h * 0.96);
    ctx.lineTo(w * 0.46, h * 0.98);
    ctx.lineTo(w * 0.14, h * 0.50);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(w * 0.42, h * 0.24);
    ctx.lineTo(w * 0.84, h * 0.64);
    ctx.lineTo(w * 0.74, h * 0.74);
    ctx.lineTo(w * 0.34, h * 0.34);
    ctx.closePath();
    ctx.fill();

    // Tangerine-gold lips & cheek streak
    ctx.beginPath();
    ctx.moveTo(0, h * 0.48);
    ctx.lineTo(w * 0.24, h * 0.56);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.stroke();

    // 3 crisp black horizontal caudal-peduncle wedge stripes
    for (const vRow of [0.42, 0.50, 0.58]) {
      ctx.beginPath();
      ctx.moveTo(w * 0.78, h * vRow);
      ctx.lineTo(w * 0.96, h * vRow);
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 5.5;
      ctx.stroke();
    }
    ctx.restore();
  } else if (id === 'sergeant-major') {
    // Bright sunshine yellow dorsal blending cleanly into silvery-white flanks + 5 crisp black vertical bars
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#eab308');
    bg.addColorStop(0.32, '#fde047');
    bg.addColorStop(0.56, '#e2e8f0');
    bg.addColorStop(1.0, '#ffffff');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 5; i++) {
      const u = 0.24 + i * 0.145;
      const bw = w * 0.044;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(w * u - bw * 0.5, -4);
      ctx.quadraticCurveTo(w * u + 4, h * 0.42, w * u - bw * 0.15, h * 0.82);
      ctx.lineTo(w * u + bw * 0.25, h * 0.82);
      ctx.quadraticCurveTo(w * u + bw * 0.65, h * 0.42, w * u + bw * 0.5, -4);
      ctx.closePath();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fill();
      ctx.restore();
    }
  } else {
    // Golden Butterflyfish (红海黄金蝶): molten lemon-gold + delicate amber chevrons + sapphire blue cheek blush!
    paintCountershadedBase(ctx, w, h, '#d97706', '#facc15', '#fef08a', '#fef9c3');
    for (let i = 0; i < 12; i++) {
      const x = w * (0.28 + i * 0.056);
      ctx.beginPath();
      ctx.moveTo(x - 10, h * 0.1);
      ctx.lineTo(x + 12, h * 0.48);
      ctx.lineTo(x - 10, h * 0.86);
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.35)';
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }
    // Iconic velvety sapphire-cobalt blue cheek/eye blush patch
    const blush = ctx.createRadialGradient(w * 0.20, h * 0.39, 6, w * 0.21, h * 0.40, 46);
    blush.addColorStop(0.0, 'rgba(37, 99, 235, 0.92)');
    blush.addColorStop(0.55, 'rgba(56, 189, 248, 0.72)');
    blush.addColorStop(1.0, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = blush;
    ctx.beginPath();
    ctx.ellipse(w * 0.21, h * 0.40, 44, 52, -0.15, 0, Math.PI * 2);
    ctx.fill();
  }

  paintSubtleScaleAlbedoOverlay(ctx, w, h, 14, 14, '#ffffff', '#0f172a', 0.14, 0.22);
  paintOperculumAndCheek(ctx, w, h, 0.25, 0.22, '#ffffff');
  paintFishScaleBump(bumpCtx, w, h, seed, 14, 14, 0.85);
}

function paintPhase2Tuna(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;

  if (id === 'mahi-mahi') {
    // Iridescent emerald-turquoise dorsal → sunlit molten gold flank + 55+ electric blue/emerald speckles
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#047857');
    bg.addColorStop(0.24, '#06b6d4');
    bg.addColorStop(0.46, '#10b981');
    bg.addColorStop(0.64, '#facc15');
    bg.addColorStop(1.0, '#fef08a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Metallic golden lateral sheen
    const sheen = ctx.createLinearGradient(0, h * 0.38, 0, h * 0.72);
    sheen.addColorStop(0, 'rgba(254, 240, 138, 0)');
    sheen.addColorStop(0.5, 'rgba(254, 240, 138, 0.35)');
    sheen.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, h * 0.38, w, h * 0.34);

    const rng = createRng(seed + 733);
    for (let i = 0; i < 62; i++) {
      const sx = w * (0.12 + rng() * 0.82);
      const sy = h * (0.08 + rng() * 0.62);
      ctx.beginPath();
      ctx.arc(sx, sy, 2.2 + rng() * 4.5, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(29, 78, 216, 0.78)' : 'rgba(56, 189, 248, 0.85)';
      ctx.fill();
    }
  } else if (id === 'blue-mackerel') {
    // Metallic oceanic blue-green dorsal with classic Scomber wavy dark tiger vermiculations + mirror silver belly
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#0c4a6e');
    bg.addColorStop(0.26, '#0284c7');
    bg.addColorStop(0.44, '#2dd4bf');
    bg.addColorStop(0.54, '#e2e8f0');
    bg.addColorStop(1.0, '#ffffff');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 18; i++) {
      const x = w * (0.16 + i * 0.046);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + 14, h * 0.15, x - 12, h * 0.30, x + 6, h * 0.44);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.lineWidth = 6.2;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  } else if (id === 'yellowtail-amberjack') {
    // Sleek sky-blue/slate dorsal + mirror silver flank + iconic luminous amber-gold lateral stripe
    paintCountershadedBase(ctx, w, h, '#075985', '#38bdf8', '#f8fafc', '#e0f2fe');
    const silverLower = ctx.createLinearGradient(0, h * 0.44, 0, h);
    silverLower.addColorStop(0, 'rgba(241, 245, 249, 0)');
    silverLower.addColorStop(0.2, '#f1f5f9');
    silverLower.addColorStop(1, '#ffffff');
    ctx.fillStyle = silverLower;
    ctx.fillRect(0, h * 0.44, w, h * 0.56);

    const stripeGrad = ctx.createLinearGradient(0, h * 0.39, 0, h * 0.54);
    stripeGrad.addColorStop(0, 'rgba(250, 204, 21, 0)');
    stripeGrad.addColorStop(0.35, '#facc15');
    stripeGrad.addColorStop(0.65, '#fde047');
    stripeGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = stripeGrad;
    ctx.fillRect(w * 0.06, h * 0.39, w * 0.92, h * 0.15);
  } else if (id === 'golden-trevally') {
    // Radiant metallic sunlit gold with 7 alternating wide & narrow soft charcoal-olive vertical bars
    paintCountershadedBase(ctx, w, h, '#a16207', '#facc15', '#fef9c3', '#fef08a');
    for (let i = 0; i < 7; i++) {
      const u = 0.20 + i * 0.11;
      const bw = i % 2 === 0 ? w * 0.036 : w * 0.018;
      ctx.fillStyle = 'rgba(30, 41, 59, 0.68)';
      ctx.fillRect(w * u - bw * 0.5, 0, bw, h * 0.84);
    }
  } else if (id === 'atlantic-bonito') {
    // Steel-cobalt dorsal with 9 crisp dark-navy oblique diagonal torpedo stripes + chrome silver belly
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#172554');
    bg.addColorStop(0.32, '#1d4ed8');
    bg.addColorStop(0.48, '#cbd5e1');
    bg.addColorStop(1.0, '#f8fafc');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 9; i++) {
      const x = w * (0.20 + i * 0.082);
      ctx.beginPath();
      ctx.moveTo(x + 28, h * 0.04);
      ctx.lineTo(x - 22, h * 0.44);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.lineWidth = 6.0;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  } else {
    // Bluefin Tuna & Yellowfin Tuna: deep metallic cobalt-indigo dorsal → blazing chrome-silver flank!
    const isYellowfin = id === 'yellowfin-tuna';
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#081229');
    bg.addColorStop(0.24, '#1e3a8a');
    bg.addColorStop(0.42, isYellowfin ? '#2563eb' : '#1d4ed8');
    bg.addColorStop(0.52, '#cbd5e1');
    bg.addColorStop(0.74, '#f1f5f9');
    bg.addColorStop(1.0, '#ffffff');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Iridescent cyan (bluefin) or luminous golden (yellowfin) lateral stripe
    const lat = ctx.createLinearGradient(0, h * 0.36, 0, h * 0.52);
    const bandCol = isYellowfin ? '#facc15' : '#38bdf8';
    lat.addColorStop(0, rgba(bandCol, 0));
    lat.addColorStop(0.5, rgba(bandCol, isYellowfin ? 0.82 : 0.55));
    lat.addColorStop(1, rgba(bandCol, 0));
    ctx.fillStyle = lat;
    ctx.fillRect(w * 0.14, h * 0.36, w * 0.80, h * 0.16);

    // Faint translucent vertical pelagic flank shimmer dashes
    for (let i = 0; i < 14; i++) {
      const x = w * (0.32 + i * 0.045);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(x, h * 0.52);
      ctx.lineTo(x - 4, h * 0.80);
      ctx.stroke();
    }
  }

  paintSubtleScaleAlbedoOverlay(ctx, w, h, 10, 10, '#ffffff', '#0f172a', 0.1, 0.24);
  paintOperculumAndCheek(ctx, w, h, 0.24, 0.24, '#e0f2fe');
  paintSubtleLateralLine(ctx, w, h, '#e0f2fe', 0.24);
  paintFishScaleBump(bumpCtx, w, h, seed, 10, 10, 0.6);
}

function paintPhase2Parrotfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;

  if (id === 'parrotfish') {
    // Rainbow Parrotfish: turquoise, emerald & neon-magenta sculpted large cycloid scale mosaic!
    paintCountershadedBase(ctx, w, h, '#0f766e', '#06b6d4', '#a7f3d0', '#67e8f9');

    // Rosy-magenta cheek & glowing emerald beak highlight
    const cheek = ctx.createRadialGradient(w * 0.18, h * 0.44, 6, w * 0.18, h * 0.44, 58);
    cheek.addColorStop(0, 'rgba(244, 114, 182, 0.72)');
    cheek.addColorStop(1, 'rgba(244, 114, 182, 0)');
    ctx.fillStyle = cheek;
    ctx.fillRect(0, h * 0.24, w * 0.36, h * 0.44);

    // Individual iridescent rainbow cycloid scales (turquoise center + rose-magenta/gold crescent margin!)
    const sw = 24;
    const sh = 24;
    const startX = w * 0.22;
    const cols = Math.ceil((w - startX) / sw) + 2;
    const rows = Math.ceil(h / (sh * 0.54)) + 2;
    for (let r = 0; r < rows; r++) {
      const cy = r * sh * 0.54;
      const shift = (r % 2) * (sw * 0.5);
      for (let c = -1; c < cols; c++) {
        const cx = startX + c * sw + shift;
        const rad = sh * 0.52;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, -Math.PI * 0.46, Math.PI * 0.46);
        ctx.fillStyle = (r + c) % 3 === 0 ? 'rgba(16, 185, 129, 0.52)' : 'rgba(6, 182, 212, 0.48)';
        ctx.fill();
        ctx.strokeStyle = (r + c) % 2 === 0 ? 'rgba(244, 114, 182, 0.75)' : 'rgba(250, 204, 21, 0.65)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
    }
    paintOperculumAndCheek(ctx, w, h, 0.25, 0.24, '#f472b6');
    paintFishScaleBump(bumpCtx, w, h, seed, 24, 24, 1.05);
    return;
  }

  if (id === 'humphead-wrasse') {
    // Napoleon Wrasse: turquoise-jade body with dark vertical barred scales + intricate golden-azure facial maze!
    paintCountershadedBase(ctx, w, h, '#0e7490', '#0ea5e9', '#bae6fd', '#34d399');
    applyOrganicMottling(ctx, w, h, seed + 11, '#065f46', '#67e8f9', 0.22, 10, 8);

    // Large barred trunk scales (u > 0.30)
    const sw = 22;
    const sh = 22;
    const startX = w * 0.30;
    for (let r = 0; r < Math.ceil(h / (sh * 0.54)) + 2; r++) {
      const cy = r * sh * 0.54;
      const shift = (r % 2) * (sw * 0.5);
      for (let c = 0; c < Math.ceil((w - startX) / sw) + 1; c++) {
        const cx = startX + c * sw + shift;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 8);
        ctx.lineTo(cx, cy + 8);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
        ctx.lineWidth = 4.0;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, 10, -Math.PI * 0.42, Math.PI * 0.42);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.52)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    // Intricate golden-yellow & electric-azure labyrinthine maze markings across forehead hump & cheeks (u < 0.33)
    const rng = createRng(seed + 751);
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const x0 = w * (0.04 + rng() * 0.24);
      const y0 = h * (0.08 + rng() * 0.72);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(
        x0 + (rng() - 0.5) * 46, y0 + (rng() - 0.5) * 46,
        x0 + (rng() - 0.5) * 58, y0 + (rng() - 0.5) * 58,
        x0 + (rng() - 0.3) * 52, y0 + (rng() - 0.5) * 44
      );
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(253, 224, 71, 0.78)' : 'rgba(56, 189, 248, 0.82)';
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }
    ctx.restore();
    paintOperculumAndCheek(ctx, w, h, 0.29, 0.28, '#fde047');
    paintFishScaleBump(bumpCtx, w, h, seed, 22, 22, 0.95);
    return;
  }

  if (id === 'coral-grouper') {
    // Vivid scarlet-crimson Coral Hind studded with 90+ electric neon-blue star-spots ringed in dark navy!
    paintCountershadedBase(ctx, w, h, '#991b1b', '#dc2626', '#f87171', '#fca5a5');
    applyOrganicMottling(ctx, w, h, seed + 19, '#7f1d1d', '#fb923c', 0.18, 10, 8);
    const rng = createRng(seed + 761);
    for (let i = 0; i < 95; i++) {
      const sx = w * (0.05 + rng() * 0.90);
      const sy = h * (0.05 + rng() * 0.84);
      const r = 3.2 + rng() * 4.2;
      ctx.beginPath();
      ctx.arc(sx, sy, r + 1.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.68)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx - 0.8, sy - 0.8, r * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = '#e0f2fe';
      ctx.fill();
    }
    paintOperculumAndCheek(ctx, w, h, 0.27, 0.28, '#fca5a5');
    paintFishScaleBump(bumpCtx, w, h, seed, 14, 14, 0.85);
    return;
  }

  // Red Snapper & Bigeye Scad: gleaming metallic crimson-silver reef & pelagic countershading
  const isScad = id === 'bigeye-scad';
  paintCountershadedBase(
    ctx,
    w,
    h,
    isScad ? '#be123c' : '#b91c1c',
    isScad ? '#fb7185' : '#ef4444',
    isScad ? '#fff1f2' : '#fee2e2',
    '#ffffff'
  );
  if (isScad) {
    // Luminous golden-amber lateral band for Bigeye Scad
    const gs = ctx.createLinearGradient(0, h * 0.40, 0, h * 0.56);
    gs.addColorStop(0, 'rgba(253, 224, 71, 0)');
    gs.addColorStop(0.5, 'rgba(253, 224, 71, 0.55)');
    gs.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = gs;
    ctx.fillRect(w * 0.16, h * 0.40, w * 0.80, h * 0.16);
  }
  paintSubtleScaleAlbedoOverlay(ctx, w, h, 18, 18, '#ffffff', '#991b1b', 0.22, 0.22);
  paintOperculumAndCheek(ctx, w, h, 0.25, 0.24, '#ffffff');
  paintFishScaleBump(bumpCtx, w, h, seed, 18, 18, 0.92);
}

function paintPhase2Boxfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  isCowfish: boolean
): void {
  const hexR = isCowfish ? 22 : 20;
  if (isCowfish) {
    // Longhorn Cowfish: warm sunlit honey-gold & chartreuse carapace with glowing turquoise honeycomb rings
    paintCountershadedBase(ctx, w, h, '#a16207', '#eab308', '#fef08a', '#bef264');
  } else {
    // Yellow Boxfish: radiant bright sunshine yellow armored cube carapace
    paintCountershadedBase(ctx, w, h, '#ca8a04', '#facc15', '#fef9c3', '#fef08a');
  }

  // Sculpted hexagonal carapace plate borders matching paintHexCarapaceBump pixel-for-pixel!
  const dx = hexR * 1.732;
  const dy = hexR * 1.5;
  const cols = Math.ceil(w / dx) + 2;
  const rows = Math.ceil(h / dy) + 2;
  const rng = createRng(seed + 773);

  for (let r = -1; r < rows; r++) {
    for (let c = -1; c < cols; c++) {
      const cx = c * dx + (r % 2 === 0 ? 0 : dx * 0.5);
      const cy = r * dy;

      ctx.save();
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const px = cx + Math.cos(a) * (hexR * 0.93);
        const py = cy + Math.sin(a) * (hexR * 0.93);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = isCowfish ? 'rgba(6, 182, 212, 0.68)' : 'rgba(161, 98, 7, 0.36)';
      ctx.lineWidth = isCowfish ? 2.4 : 1.6;
      ctx.stroke();

      if (isCowfish) {
        // Luminous electric turquoise ocelli center dot inside cowfish hex armor cells
        if (rng() > 0.22 && cy < h * 0.82) {
          ctx.beginPath();
          ctx.arc(cx, cy, 4.5 + rng() * 2.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(12, 74, 110, 0.45)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      } else if (rng() > 0.36) {
        // Crisp dark-ringed charcoal polka dots for Yellow Boxfish!
        const pr = 4.8 + rng() * 4.5;
        ctx.beginPath();
        ctx.arc(cx + (rng() - 0.5) * 8, cy + (rng() - 0.5) * 8, pr + 2.0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(224, 242, 254, 0.52)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx + (rng() - 0.5) * 8, cy + (rng() - 0.5) * 8, pr, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
      }
      ctx.restore();
    }
  }

  paintHexCarapaceBump(bumpCtx, w, h, seed, hexR);
}

function paintPhase2MoorishIdol(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Crisp porcelain-ivory front & radiant sunlit lemon-gold rear flank
  const bg = ctx.createLinearGradient(w * 0.25, 0, w * 0.78, 0);
  bg.addColorStop(0.0, '#ffffff');
  bg.addColorStop(0.38, '#f8fafc');
  bg.addColorStop(0.68, '#fef08a');
  bg.addColorStop(1.0, '#facc15');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Band 1: Massive sweeping jet-black facial / ocular & chest band (u = 0.14..0.34)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w * 0.14, -4);
  ctx.bezierCurveTo(w * 0.16, h * 0.36, w * 0.14, h * 0.72, w * 0.18, h + 4);
  ctx.lineTo(w * 0.35, h + 4);
  ctx.bezierCurveTo(w * 0.32, h * 0.68, w * 0.34, h * 0.32, w * 0.31, -4);
  ctx.closePath();
  ctx.fillStyle = '#090d16';
  ctx.fill();

  // Band 2: Broad dramatic jet-black posterior vertical band (u = 0.56..0.77)
  ctx.beginPath();
  ctx.moveTo(w * 0.56, -4);
  ctx.bezierCurveTo(w * 0.52, h * 0.38, w * 0.55, h * 0.74, w * 0.60, h + 4);
  ctx.lineTo(w * 0.79, h + 4);
  ctx.bezierCurveTo(w * 0.75, h * 0.70, w * 0.73, h * 0.34, w * 0.76, -4);
  ctx.closePath();
  ctx.fillStyle = '#090d16';
  ctx.fill();

  // Crisp bright orange-amber snout saddle (u = 0.04..0.12) + jet-black lip tip
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.ellipse(w * 0.08, h * 0.34, w * 0.042, h * 0.11, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, h * 0.36, w * 0.045, h * 0.26);

  // Subtle turquoise-white eyebrow highlight inside Band 1
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.75)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(w * 0.19, h * 0.12);
  ctx.quadraticCurveTo(w * 0.22, h * 0.26, w * 0.17, h * 0.38);
  ctx.stroke();
  ctx.restore();

  paintSubtleScaleAlbedoOverlay(ctx, w, h, 11, 11, '#ffffff', '#0f172a', 0.1, 0.24);
  paintFishScaleBump(bumpCtx, w, h, seed, 11, 11, 0.7);
}

function paintPhase2HalfmoonBetta(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Opulent iridescent metallic royal-indigo, cobalt-violet & electric-cyan body with magenta throat sheen!
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0.0, '#1e1b4b');
  bg.addColorStop(0.28, '#4338ca');
  bg.addColorStop(0.56, '#6366f1');
  bg.addColorStop(0.80, '#ec4899');
  bg.addColorStop(1.0, '#38bdf8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Prismatic cyan-turquoise dorsal luster + rosy-magenta belly glow
  const dorsalGlow = ctx.createLinearGradient(0, 0, 0, h * 0.42);
  dorsalGlow.addColorStop(0, 'rgba(56, 189, 248, 0.65)');
  dorsalGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = dorsalGlow;
  ctx.fillRect(0, 0, w, h * 0.42);

  const bellyGlow = ctx.createLinearGradient(0, h * 0.58, 0, h);
  bellyGlow.addColorStop(0, 'rgba(236, 72, 153, 0)');
  bellyGlow.addColorStop(1, 'rgba(236, 72, 153, 0.65)');
  ctx.fillStyle = bellyGlow;
  ctx.fillRect(0, h * 0.58, w, h * 0.42);

  // Overlapping jewel-like metallic betta scales (electric cyan/violet rims!)
  paintSubtleScaleAlbedoOverlay(ctx, w, h, 15, 15, '#67e8f9', '#1e1b4b', 0.34, 0.2);
  paintOperculumAndCheek(ctx, w, h, 0.25, 0.32, '#f472b6');
  paintFishScaleBump(bumpCtx, w, h, seed, 15, 15, 0.95);
}

function paintPhase2Squid(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;
  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
  }

  if (id === 'firefly-squid') {
    // Deep sapphire-indigo translucent mantle peppered with 75+ glowing electric-cyan photophores!
    paintCountershadedBase(ctx, w, h, '#0c1c4e', '#1d4ed8', '#38bdf8', '#7dd3fc');
    applyOrganicMottling(ctx, w, h, seed + 17, '#091233', '#60a5fa', 0.2, 12, 10);

    const rng = createRng(seed + 809);
    for (let i = 0; i < 82; i++) {
      const sx = w * (0.06 + rng() * 0.88);
      const sy = h * (0.08 + rng() * 0.84);
      const r = 2.4 + rng() * 3.8;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#a5f3fc';
      ctx.fill();

      if (emissiveCtx) {
        const eg = emissiveCtx.createRadialGradient(sx, sy, 0.5, sx, sy, r * 3.2);
        eg.addColorStop(0.0, '#e0f2fe');
        eg.addColorStop(0.35, '#38bdf8');
        eg.addColorStop(0.7, 'rgba(37, 99, 235, 0.45)');
        eg.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
        emissiveCtx.fillStyle = eg;
        emissiveCtx.beginPath();
        emissiveCtx.arc(sx, sy, r * 3.2, 0, Math.PI * 2);
        emissiveCtx.fill();
      }
    }
  } else if (id === 'cuttlefish') {
    // Flamboyant Cuttlefish: hypnotic obsidian-plum, neon-magenta & canary-gold tiger zebra alarm bands!
    ctx.fillStyle = '#180924';
    ctx.fillRect(0, 0, w, h);

    const bandCount = 11;
    for (let i = 0; i < bandCount; i++) {
      const u = 0.06 + (i / bandCount) * 0.90;
      const x = w * u;
      const bw = w * 0.042;
      const col = i % 3 === 0 ? '#f43f5e' : i % 3 === 1 ? '#facc15' : '#d946ef';

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x - bw * 0.5, -4);
      ctx.bezierCurveTo(x + 14, h * 0.30, x - 18, h * 0.66, x + 6, h + 4);
      ctx.lineTo(x + bw + 6, h + 4);
      ctx.bezierCurveTo(x + bw - 18, h * 0.66, x + bw + 14, h * 0.30, x + bw * 0.5, -4);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.restore();

      if (emissiveCtx) {
        emissiveCtx.save();
        emissiveCtx.beginPath();
        emissiveCtx.moveTo(x, -4);
        emissiveCtx.bezierCurveTo(x + 14, h * 0.30, x - 18, h * 0.66, x + 6, h + 4);
        emissiveCtx.strokeStyle = rgba(col, 0.55);
        emissiveCtx.lineWidth = bw * 0.65;
        emissiveCtx.stroke();
        emissiveCtx.restore();
      }
    }
    applyOrganicMottling(ctx, w, h, seed + 29, '#090412', '#fde047', 0.16, 12, 10);
  } else if (id === 'giant-squid') {
    // Deep abyssal crimson-burgundy mottled mantle with organic chromatophore speckles
    paintCountershadedBase(ctx, w, h, '#5b0e18', '#b91c1c', '#ef4444', '#fca5a5');
    applyOrganicMottling(ctx, w, h, seed + 37, '#450a0a', '#fca5a5', 0.34, 9, 8);
    applyOrganicMottling(ctx, w, h, seed + 53, '#7f1d1d', '#fde68a', 0.16, 20, 16);

    const rng = createRng(seed + 821);
    for (let i = 0; i < 60; i++) {
      const sx = w * (0.05 + rng() * 0.90);
      const sy = h * (0.06 + rng() * 0.84);
      const r = 2 + rng() * 5;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = i % 3 === 0 ? 'rgba(254, 202, 202, 0.36)' : 'rgba(69, 10, 10, 0.42)';
      ctx.fill();
    }
    if (emissiveCtx) {
      // Subtle crimson-amber bioluminescent mantle glimmer
      const eg = emissiveCtx.createLinearGradient(0, h * 0.3, 0, h * 0.7);
      eg.addColorStop(0, 'rgba(0,0,0,0)');
      eg.addColorStop(0.5, 'rgba(220, 38, 38, 0.22)');
      eg.addColorStop(1, 'rgba(0,0,0,0)');
      emissiveCtx.fillStyle = eg;
      emissiveCtx.fillRect(0, h * 0.3, w, h * 0.4);
    }
  } else {
    // Reef Squid: opalescent translucent pearl-ice mantle with pastel iridescent rose/cyan chromatophores
    paintCountershadedBase(ctx, w, h, '#38bdf8', '#bae6fd', '#f8fafc', '#ffffff');
    applyOrganicMottling(ctx, w, h, seed + 41, '#0284c7', '#fdf2f8', 0.22, 10, 8);
    const rng = createRng(seed + 829);
    for (let i = 0; i < 75; i++) {
      const sx = w * (0.05 + rng() * 0.90);
      const sy = h * (0.06 + rng() * 0.84);
      const r = 2 + rng() * 4.2;
      const col = i % 3 === 0 ? '#f472b6' : i % 3 === 1 ? '#38bdf8' : '#ffffff';
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = rgba(col, 0.65);
      ctx.fill();

      if (emissiveCtx && i % 2 === 0) {
        const eg = emissiveCtx.createRadialGradient(sx, sy, 0.4, sx, sy, r * 2.4);
        eg.addColorStop(0, rgba(col, 0.55));
        eg.addColorStop(1, 'rgba(0,0,0,0)');
        emissiveCtx.fillStyle = eg;
        emissiveCtx.beginPath();
        emissiveCtx.arc(sx, sy, r * 2.4, 0, Math.PI * 2);
        emissiveCtx.fill();
      }
    }
  }

  paintOctopusSkinBump(bumpCtx, w, h, seed);
}

function paintPhase2Nautilus(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Longitudinal tubular spiral UV (#30):
  // u = 0 (inner apex) → u = 1 (outer aperture)
  // v = 0 (outer dorsal keel) → v = 0.5 (lateral flank) → v = 1 (inner umbilical seam)
  const shellGrad = ctx.createLinearGradient(0, 0, 0, h);
  shellGrad.addColorStop(0.0, '#fffbeb');
  shellGrad.addColorStop(0.42, '#fef3c7');
  shellGrad.addColorStop(0.74, '#f5e4be');
  shellGrad.addColorStop(0.92, '#78350f');
  shellGrad.addColorStop(1.0, '#271104'); // Deep dark smoky umbilical callus
  ctx.fillStyle = shellGrad;
  ctx.fillRect(0, 0, w, h);

  // Sweeping chestnut-amber & burnt-mahogany tiger-flame radial bands running vertically across u!
  const stripeCount = 26;
  const rng = createRng(seed + 853);
  for (let i = 0; i < stripeCount; i++) {
    const u = (i + 0.35) / stripeCount;
    const x = u * w;
    const bw = (w / stripeCount) * (0.42 + rng() * 0.22);
    // Authentic Nautilus countershading: tiger flames taper off near lower/outer aperture pearl belly!
    const reachV = u > 0.72 ? lerp(0.82, 0.42, (u - 0.72) / 0.28) : 0.86;
    const maxY = h * reachV;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x - bw * 0.5, -2);
    ctx.bezierCurveTo(
      x - bw * 0.9, maxY * 0.35,
      x + bw * 0.6, maxY * 0.72,
      x - bw * 0.1, maxY
    );
    ctx.lineTo(x + bw * 0.35, maxY * 0.94);
    ctx.bezierCurveTo(
      x + bw * 1.15, maxY * 0.68,
      x + bw * 0.35, maxY * 0.32,
      x + bw * 0.5, -2
    );
    ctx.closePath();

    const fg = ctx.createLinearGradient(0, 0, 0, maxY);
    fg.addColorStop(0.0, '#78350f');
    fg.addColorStop(0.38, '#b45309');
    fg.addColorStop(0.78, '#c2410c');
    fg.addColorStop(1.0, 'rgba(180, 83, 9, 0.2)');
    ctx.fillStyle = fg;
    ctx.fill();

    // Subtle forked secondary flame branch on alternating bands
    if (i % 2 === 0 && u < 0.88) {
      ctx.beginPath();
      ctx.moveTo(x + bw * 0.1, maxY * 0.25);
      ctx.quadraticCurveTo(x + bw * 1.1, maxY * 0.52, x + bw * 0.75, maxY * 0.78);
      ctx.strokeStyle = 'rgba(146, 64, 14, 0.72)';
      ctx.lineWidth = bw * 0.32;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }

  // Luminous pearlescent sheen along outer shell keel & aperture belly
  const pearl = ctx.createRadialGradient(w * 0.88, h * 0.65, 10, w * 0.88, h * 0.65, w * 0.24);
  pearl.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
  pearl.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = pearl;
  ctx.fillRect(w * 0.62, h * 0.36, w * 0.38, h * 0.52);

  paintNautilusShellBump(bumpCtx, w, h, seed);
}

function paintPhase2SeaAngel(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number
): void {
  // Gossamer crystal ice-blue pearlescent sheen (u = 0 head → u = 1 tail)
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0.0, '#f0f9ff');
  bg.addColorStop(0.35, '#e0f2fe');
  bg.addColorStop(0.75, '#bae6fd');
  bg.addColorStop(1.0, '#f0f9ff');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Warm glowing tangerine-rose visceral heart luminescence centered at u ∈ [0.24, 0.54]
  const heart = ctx.createRadialGradient(w * 0.39, h * 0.48, 8, w * 0.39, h * 0.48, w * 0.22);
  heart.addColorStop(0.0, 'rgba(251, 113, 133, 0.85)');
  heart.addColorStop(0.45, 'rgba(251, 146, 60, 0.62)');
  heart.addColorStop(0.85, 'rgba(253, 186, 116, 0.18)');
  heart.addColorStop(1.0, 'rgba(253, 186, 116, 0)');
  ctx.fillStyle = heart;
  ctx.fillRect(w * 0.12, h * 0.14, w * 0.54, h * 0.72);

  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
    const emHeart = emissiveCtx.createRadialGradient(w * 0.39, h * 0.48, 6, w * 0.39, h * 0.48, w * 0.22);
    emHeart.addColorStop(0.0, '#fb923c');
    emHeart.addColorStop(0.4, '#fb7185');
    emHeart.addColorStop(0.8, 'rgba(244, 63, 94, 0.22)');
    emHeart.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
    emissiveCtx.fillStyle = emHeart;
    emissiveCtx.fillRect(w * 0.12, h * 0.14, w * 0.54, h * 0.72);

    // Subtle icy ethereal glow along crown & tail tip
    const ice = emissiveCtx.createLinearGradient(0, 0, w, 0);
    ice.addColorStop(0, 'rgba(186, 230, 253, 0.35)');
    ice.addColorStop(0.18, 'rgba(0, 0, 0, 0)');
    ice.addColorStop(0.82, 'rgba(0, 0, 0, 0)');
    ice.addColorStop(1, 'rgba(186, 230, 253, 0.38)');
    emissiveCtx.fillStyle = ice;
    emissiveCtx.fillRect(0, 0, w, h);
  }

  // Ultra-smooth glassy bump map
  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, w, h);
}

function paintPhase2Crustacean(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;

  if (id === 'spider-crab') {
    // Japanese Spider Crab: knobby burnt-orange/vermilion armored carapace dappled with sandy-cream blotches
    paintCountershadedBase(ctx, w, h, '#9a3412', '#ea580c', '#fed7aa', '#fb923c');
    applyOrganicMottling(ctx, w, h, seed + 61, '#7c2d12', '#fef3c7', 0.36, 9, 9);
    const rng = createRng(seed + 863);
    for (let i = 0; i < 65; i++) {
      const sx = rng() * w;
      const sy = rng() * h * 0.76;
      const r = 3 + rng() * 9;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(254, 243, 199, 0.65)' : 'rgba(124, 45, 18, 0.45)';
      ctx.fill();
    }
    paintCrustaceanArmorBump(bumpCtx, w, h, seed, 'crab');
  } else if (id === 'mantis-shrimp') {
    // Peacock Mantis Shrimp: vivid emerald-teal carapace + leopard spots on anterior + crimson segment trim!
    paintCountershadedBase(ctx, w, h, '#047857', '#10b981', '#06b6d4', '#34d399');
    applyOrganicMottling(ctx, w, h, seed + 67, '#064e3b', '#38bdf8', 0.22, 12, 10);

    // Leopard spots on anterior carapace (u < 0.36)
    const rng = createRng(seed + 877);
    for (let i = 0; i < 28; i++) {
      const sx = w * (0.04 + rng() * 0.30);
      const sy = h * (0.08 + rng() * 0.68);
      const r = 4.5 + rng() * 5.5;
      ctx.beginPath();
      ctx.arc(sx, sy, r + 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
    }

    // Crimson-rose & electric-blue segment trim lines bordering overlapping abdominal plates
    const segCount = 8;
    const startU = 0.32;
    const segW = (w * (1 - startU)) / segCount;
    for (let i = 0; i < segCount; i++) {
      const x = w * startU + i * segW;
      ctx.fillStyle = 'rgba(244, 63, 94, 0.78)';
      ctx.fillRect(x, 0, 4.5, h);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.fillRect(x + 4.5, 0, 3.0, h);
    }
    paintCrustaceanArmorBump(bumpCtx, w, h, seed, 'mantis');
  } else if (id === 'spiny-lobster') {
    // Ornate Spiny Lobster: enameled teal-turquoise & royal-sapphire armor mottled with bright orange & cream spots!
    paintCountershadedBase(ctx, w, h, '#1e3a8a', '#0d9488', '#38bdf8', '#2dd4bf');
    applyOrganicMottling(ctx, w, h, seed + 71, '#0f172a', '#f97316', 0.28, 10, 8);

    const segCount = 8;
    const startU = 0.36;
    const segW = (w * (1 - startU)) / segCount;
    for (let i = 0; i < segCount; i++) {
      const x = w * startU + i * segW;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(x, 0, 5, h);
      // Ornate creamy-gold & tangerine banded spots along each tail tergite
      for (const kv of [0.16, 0.36, 0.58, 0.78]) {
        ctx.beginPath();
        ctx.ellipse(x + segW * 0.52, h * kv, 8, 5, 0, 0, Math.PI * 2);
        ctx.fillStyle = kv < 0.4 ? '#fef3c7' : '#f97316';
        ctx.fill();
      }
    }
    paintCrustaceanArmorBump(bumpCtx, w, h, seed, 'lobster');
  } else {
    // White-Sock Cleaner Shrimp: vivid crimson carapace split cleanly along dorsal spine by pure-white racing stripe!
    paintCountershadedBase(ctx, w, h, '#dc2626', '#ef4444', '#fde047', '#fca5a5');
    // Iconic crisp pure-white dorsal racing stripe (v = 0..0.18) flanked by deep ruby
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h * 0.16);
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(0, h * 0.16, w, h * 0.10);

    // Subtle white transverse segment flecks
    const segCount = 7;
    const startU = 0.32;
    const segW = (w * (1 - startU)) / segCount;
    for (let i = 0; i < segCount; i++) {
      const x = w * startU + i * segW;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.fillRect(x, h * 0.26, 3.5, h * 0.55);
    }
    paintCrustaceanArmorBump(bumpCtx, w, h, seed, 'shrimp');
  }
}

function paintPhase2RibbonEel(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;
  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
  }

  if (id === 'ribbon-eel') {
    // Electric cobalt-blue body crowned by blazing bright golden-yellow dorsal ribbon margin!
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#fde047');
    bg.addColorStop(0.14, '#facc15');
    bg.addColorStop(0.20, '#0284c7');
    bg.addColorStop(0.55, '#1d4ed8');
    bg.addColorStop(0.88, '#0ea5e9');
    bg.addColorStop(1.0, '#1e3a8a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Golden-yellow snout/jaw highlight
    const snout = ctx.createLinearGradient(0, h * 0.25, w * 0.14, h * 0.65);
    snout.addColorStop(0, '#facc15');
    snout.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = snout;
    ctx.fillRect(0, h * 0.2, w * 0.14, h * 0.55);

    if (emissiveCtx) {
      const em = emissiveCtx.createLinearGradient(0, 0, 0, h * 0.5);
      em.addColorStop(0.0, 'rgba(250, 204, 21, 0.52)');
      em.addColorStop(0.18, 'rgba(14, 165, 233, 0.32)');
      em.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      emissiveCtx.fillStyle = em;
      emissiveCtx.fillRect(0, 0, w, h * 0.5);
    }
    paintEelSmoothSkinBump(bumpCtx, w, h, seed, false);
  } else if (id === 'snowflake-moray') {
    // Creamy porcelain-white eel skin dappled with 30+ jagged snowflake/star charcoal blotches with golden centers!
    paintCountershadedBase(ctx, w, h, '#e2e8f0', '#f8fafc', '#ffffff', '#ffffff');
    const rng = createRng(seed + 887);
    for (let i = 0; i < 34; i++) {
      const cx = w * (0.06 + rng() * 0.88);
      const cy = h * (0.06 + rng() * 0.82);
      const r = 10 + rng() * 14;
      ctx.save();
      ctx.beginPath();
      const spikes = 7;
      for (let k = 0; k < spikes * 2; k++) {
        const a = (k / (spikes * 2)) * Math.PI * 2;
        const rad = k % 2 === 0 ? r * (0.85 + rng() * 0.35) : r * 0.45;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#0f172a';
      ctx.fill();

      // Golden starburst flecks inside charcoal snowflake blotch
      for (let d = 0; d < 3; d++) {
        ctx.beginPath();
        ctx.arc(cx + (rng() - 0.5) * r * 0.65, cy + (rng() - 0.5) * r * 0.65, 2.2 + rng() * 1.8, 0, Math.PI * 2);
        ctx.fillStyle = '#facc15';
        ctx.fill();
      }
      ctx.restore();
    }
    paintEelSmoothSkinBump(bumpCtx, w, h, seed, false);
  } else if (id === 'green-moray') {
    // Vibrant chartreuse-lime & deep emerald-olive mottled mucus-sheen moray skin
    paintCountershadedBase(ctx, w, h, '#365314', '#65a30d', '#a3e635', '#bef264');
    applyOrganicMottling(ctx, w, h, seed + 83, '#1a2e05', '#d9f99d', 0.34, 10, 8);
    applyOrganicMottling(ctx, w, h, seed + 97, '#3f6212', '#bef264', 0.22, 22, 16);
    paintEelSmoothSkinBump(bumpCtx, w, h, seed, false);
  } else {
    // Pelican Eel: velvety abyssal jet-obsidian hide + subtle rose-crimson glowing lateral pores & tail flare
    paintCountershadedBase(ctx, w, h, '#020617', '#0f172a', '#1e293b');
    applyOrganicMottling(ctx, w, h, seed + 103, '#000000', '#334155', 0.22, 12, 10);

    if (emissiveCtx) {
      // Faint rose-crimson lateral line pores + glowing whip-tail flare at u > 0.88
      for (let i = 0; i < 16; i++) {
        const px = w * (0.24 + (i / 15) * 0.68);
        const py = h * 0.44;
        const pg = emissiveCtx.createRadialGradient(px, py, 0.4, px, py, 6);
        pg.addColorStop(0, 'rgba(244, 63, 94, 0.8)');
        pg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        emissiveCtx.fillStyle = pg;
        emissiveCtx.beginPath();
        emissiveCtx.arc(px, py, 6, 0, Math.PI * 2);
        emissiveCtx.fill();
      }
      const tailGlow = emissiveCtx.createLinearGradient(w * 0.86, 0, w, 0);
      tailGlow.addColorStop(0, 'rgba(244, 63, 94, 0)');
      tailGlow.addColorStop(1, '#fb7185');
      emissiveCtx.fillStyle = tailGlow;
      emissiveCtx.fillRect(w * 0.86, 0, w * 0.14, h);
    }
    paintEelSmoothSkinBump(bumpCtx, w, h, seed, true);
  }
}

function paintPhase2GiantOarfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Mirror-chrome pure silver metallic sea-serpent ribbon with subtle prismatic blue-silver luster!
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, '#94a3b8');
  bg.addColorStop(0.22, '#f1f5f9');
  bg.addColorStop(0.48, '#ffffff');
  bg.addColorStop(0.76, '#e2e8f0');
  bg.addColorStop(1.0, '#cbd5e1');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Prismatic pearl-cyan sheen ribbon
  const sheen = ctx.createLinearGradient(0, h * 0.18, 0, h * 0.56);
  sheen.addColorStop(0, 'rgba(186, 230, 253, 0)');
  sheen.addColorStop(0.5, 'rgba(186, 230, 253, 0.34)');
  sheen.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, h * 0.18, w, h * 0.38);

  // Subtle faint dark pewter oblique wave streaks & dusky speckles along the sleek scaleless ribbon
  const rng = createRng(seed + 907);
  ctx.save();
  for (let i = 0; i < 24; i++) {
    const x = w * (0.14 + (i / 24) * 0.82);
    const y = h * (0.16 + rng() * 0.54);
    ctx.beginPath();
    ctx.moveTo(x - 14, y - 16);
    ctx.quadraticCurveTo(x + 4, y, x + 16, y + 20);
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.34)';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();

  // Faint crimson crown-base blush along dorsal ridge (v = 0..0.06)
  const crest = ctx.createLinearGradient(0, 0, 0, h * 0.07);
  crest.addColorStop(0, 'rgba(239, 68, 68, 0.55)');
  crest.addColorStop(1, 'rgba(239, 68, 68, 0)');
  ctx.fillStyle = crest;
  ctx.fillRect(0, 0, w, h * 0.07);

  paintOperculumAndCheek(ctx, w, h, 0.16, 0.22, '#ffffff');
  paintEelSmoothSkinBump(bumpCtx, w, h, seed, false);
}

function paintPhase2Billfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;

  if (id === 'sailfish') {
    // Metallic royal-cobalt dorsal with 16 vertical rows of luminous pale ice-blue flank beads → chrome silver belly
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#172554');
    bg.addColorStop(0.28, '#1d4ed8');
    bg.addColorStop(0.46, '#60a5fa');
    bg.addColorStop(0.60, '#e2e8f0');
    bg.addColorStop(1.0, '#ffffff');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    for (let c = 0; c < 16; c++) {
      const x = w * (0.24 + c * 0.044);
      for (let r = 0; r < 6; r++) {
        const y = h * (0.18 + r * 0.082);
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
        ctx.fill();
      }
    }
  } else if (id === 'swordfish') {
    // Sleek gunmetal steel-blue metallic dorsal countershading cleanly into platinum-silver flanks & pearl belly
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#0f172a');
    bg.addColorStop(0.28, '#334155');
    bg.addColorStop(0.48, '#64748b');
    bg.addColorStop(0.62, '#cbd5e1');
    bg.addColorStop(1.0, '#f8fafc');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    applyOrganicMottling(ctx, w, h, seed + 47, '#0f172a', '#bae6fd', 0.14, 14, 10, 0, h * 0.55);
  } else {
    // Great Barracuda: mirror chrome-silver torpedo with 18 crisp dark graphite vertical chevron bars & ink spots!
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0.0, '#1e293b');
    bg.addColorStop(0.24, '#64748b');
    bg.addColorStop(0.44, '#e2e8f0');
    bg.addColorStop(0.75, '#f8fafc');
    bg.addColorStop(1.0, '#ffffff');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 18; i++) {
      const x = w * (0.20 + i * 0.042);
      ctx.beginPath();
      ctx.moveTo(x - 4, h * 0.04);
      ctx.lineTo(x + 5, h * 0.28);
      ctx.lineTo(x - 3, h * 0.50);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.lineWidth = 4.6;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    const rng = createRng(seed + 919);
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.arc(w * (0.52 + rng() * 0.36), h * (0.48 + rng() * 0.26), 2.5 + rng() * 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
    }
  }

  paintOperculumAndCheek(ctx, w, h, 0.24, 0.22, '#ffffff');
  paintSubtleLateralLine(ctx, w, h, '#e2e8f0', 0.24);
  paintFishScaleBump(bumpCtx, w, h, seed, 10, 10, 0.5);
}

function paintPhase2OceanSunfish(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number
): void {
  // Dappled silvery-slate & oceanic pewter rough dermal Mola mola skin
  paintCountershadedBase(ctx, w, h, '#334155', '#94a3b8', '#f1f5f9', '#e2e8f0');
  applyOrganicMottling(ctx, w, h, seed + 127, '#1e293b', '#f8fafc', 0.34, 8, 8);
  applyOrganicMottling(ctx, w, h, seed + 139, '#475569', '#e0f2fe', 0.22, 18, 16);

  // Subtle silvery pelagic blotches across mid-disc
  const rng = createRng(seed + 929);
  for (let i = 0; i < 38; i++) {
    const sx = w * (0.14 + rng() * 0.70);
    const sy = h * (0.14 + rng() * 0.68);
    ctx.beginPath();
    ctx.ellipse(sx, sy, 8 + rng() * 18, 6 + rng() * 14, (rng() - 0.5) * 1.4, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(241, 245, 249, 0.26)' : 'rgba(51, 65, 85, 0.22)';
    ctx.fill();
  }

  // Darkened scalloped rear clavus rudder shading (u > 0.84)
  const clavus = ctx.createLinearGradient(w * 0.80, 0, w, 0);
  clavus.addColorStop(0, 'rgba(30, 41, 59, 0)');
  clavus.addColorStop(1, 'rgba(30, 41, 59, 0.58)');
  ctx.fillStyle = clavus;
  ctx.fillRect(w * 0.80, 0, w * 0.20, h);

  paintSunfishDermalBump(bumpCtx, w, h, seed);
}

function paintPhase2Barreleye(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number
): void {
  // Velvety dark charcoal-obsidian & deep abyssal slate-indigo rear scales
  paintCountershadedBase(ctx, w, h, '#090d16', '#1e293b', '#334155', '#475569');
  applyOrganicMottling(ctx, w, h, seed + 151, '#020617', '#64748b', 0.2, 14, 12);
  paintSubtleScaleAlbedoOverlay(ctx, w, h, 20, 20, '#94a3b8', '#020617', 0.26, 0.24);
  paintOperculumAndCheek(ctx, w, h, 0.28, 0.36, '#64748b');

  if (emissiveCtx) {
    // Subtle eerie emerald-green optical reflection glint along anterior brow & lateral line
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
    const glint = emissiveCtx.createRadialGradient(w * 0.16, h * 0.26, 4, w * 0.16, h * 0.26, 48);
    glint.addColorStop(0, 'rgba(52, 211, 153, 0.42)');
    glint.addColorStop(1, 'rgba(0, 0, 0, 0)');
    emissiveCtx.fillStyle = glint;
    emissiveCtx.fillRect(0, 0, w * 0.34, h * 0.54);
  }
  paintFishScaleBump(bumpCtx, w, h, seed, 20, 20, 0.9);
}

function paintPhase2BlobfishFamily(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;
  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
  }

  if (id === 'blobfish') {
    // Soft blush-pink translucent gelatinous skin with rosy cheeks
    paintCountershadedBase(ctx, w, h, '#f472b6', '#fbcfe8', '#fdf2f8', '#ffffff');
    applyOrganicMottling(ctx, w, h, seed + 163, '#ec4899', '#ffffff', 0.16, 8, 8);
    // Cute soft grumpy mouth shadow crease & rosy blush
    const blush = ctx.createRadialGradient(w * 0.18, h * 0.52, 6, w * 0.18, h * 0.52, 54);
    blush.addColorStop(0, 'rgba(244, 114, 182, 0.38)');
    blush.addColorStop(1, 'rgba(244, 114, 182, 0)');
    ctx.fillStyle = blush;
    ctx.fillRect(0, h * 0.28, w * 0.36, h * 0.48);

    bumpCtx.fillStyle = '#808080';
    bumpCtx.fillRect(0, 0, w, h);
    applyBumpNoiseOverlay(bumpCtx, w, h, seed + 167, 0.1, 10, 10);
  } else if (id === 'red-lipped-batfish') {
    // Sandy-taupe mottled warty dorsal skin + creamy belly + dark dorsal stripe + crimson snout hint!
    paintCountershadedBase(ctx, w, h, '#44403c', '#78716c', '#e7e5e4', '#d6d3d1');
    applyOrganicMottling(ctx, w, h, seed + 173, '#292524', '#d6d3d1', 0.32, 12, 10, 0, h * 0.65);

    // Dark dorsal ridge stripe
    ctx.fillStyle = 'rgba(28, 25, 23, 0.65)';
    ctx.fillRect(w * 0.18, 0, w * 0.68, h * 0.08);

    // Dark benthic spots across dorsal warty back
    const rng = createRng(seed + 941);
    for (let i = 0; i < 42; i++) {
      ctx.beginPath();
      ctx.arc(w * (0.1 + rng() * 0.8), h * (0.06 + rng() * 0.52), 3 + rng() * 5.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(28, 25, 23, 0.48)';
      ctx.fill();
    }
    // Subtle crimson lipstick blush right at anterior snout tip
    const lip = ctx.createRadialGradient(w * 0.03, h * 0.52, 4, w * 0.04, h * 0.52, 34);
    lip.addColorStop(0, '#ef4444');
    lip.addColorStop(0.65, 'rgba(239, 68, 68, 0.45)');
    lip.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = lip;
    ctx.fillRect(0, h * 0.36, w * 0.16, h * 0.32);

    paintBenthicWartyBump(bumpCtx, w, h, seed, 0.28);
  } else {
    // Blue Stargazer: deep petrol-teal slate skin speckled with pale ivory & glowing electric-cyan dots!
    paintCountershadedBase(ctx, w, h, '#134e4a', '#0f766e', '#cbd5e1', '#5eead4');
    applyOrganicMottling(ctx, w, h, seed + 181, '#042f2e', '#38bdf8', 0.28, 12, 10, 0, h * 0.68);
    const rng = createRng(seed + 953);
    for (let i = 0; i < 72; i++) {
      const sx = w * (0.06 + rng() * 0.88);
      const sy = h * (0.04 + rng() * 0.58);
      const r = 2.4 + rng() * 4.5;
      const isCyan = i % 2 === 0;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = isCyan ? 'rgba(103, 232, 249, 0.85)' : 'rgba(241, 245, 249, 0.72)';
      ctx.fill();

      if (emissiveCtx && isCyan) {
        const eg = emissiveCtx.createRadialGradient(sx, sy, 0.4, sx, sy, r * 2.6);
        eg.addColorStop(0, '#67e8f9');
        eg.addColorStop(0.45, 'rgba(56, 189, 248, 0.45)');
        eg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        emissiveCtx.fillStyle = eg;
        emissiveCtx.beginPath();
        emissiveCtx.arc(sx, sy, r * 2.6, 0, Math.PI * 2);
        emissiveCtx.fill();
      }
    }
    paintBenthicWartyBump(bumpCtx, w, h, seed, 0.22);
  }
}

function paintPhase2Prehistoric(
  ctx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  seed: number,
  species: FishSpecies
): void {
  const id = species.id;
  if (emissiveCtx) {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
  }

  if (id === 'coelacanth') {
    // Deep sapphire-indigo armored ancient cosmoid scales + chalky pale silver-white fossil speckles!
    paintCountershadedBase(ctx, w, h, '#0f172a', '#1e3a8a', '#60a5fa', '#93c5fd');
    applyOrganicMottling(ctx, w, h, seed + 191, '#081024', '#38bdf8', 0.22, 12, 10);
    // Heavy ancient cosmoid scales (24×24)
    paintSubtleScaleAlbedoOverlay(ctx, w, h, 24, 24, '#bae6fd', '#090d16', 0.34, 0.22);

    const rng = createRng(seed + 967);
    for (let i = 0; i < 88; i++) {
      const sx = w * (0.06 + rng() * 0.88);
      const sy = h * (0.06 + rng() * 0.78);
      const rx = 3 + rng() * 7;
      const ry = 2.2 + rng() * 5;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, (rng() - 0.5) * 1.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(224, 242, 254, ${(0.55 + rng() * 0.35).toFixed(3)})`;
      ctx.fill();
    }
    paintOperculumAndCheek(ctx, w, h, 0.27, 0.36, '#bae6fd');
    paintFishScaleBump(bumpCtx, w, h, seed, 24, 24, 1.12);
  } else if (id === 'dunkleosteus') {
    // Dunkleosteus: riveted weathered bronze-copper Devonian head/thoracic armor (u=0..0.46) + dark slate trunk (u=0.46..1)!
    paintCountershadedBase(ctx, w, h, '#1c1917', '#44403c', '#d6d3d1', '#78716c');
    applyOrganicMottling(ctx, w, h, seed + 199, '#0c0a09', '#a8a29e', 0.28, 12, 10);

    // Armored anterior bronze-copper thoracic shield (u = 0..0.46)
    const armorW = w * 0.46;
    const armorGrad = ctx.createLinearGradient(0, 0, 0, h);
    armorGrad.addColorStop(0.0, '#451a03');
    armorGrad.addColorStop(0.32, '#92400e');
    armorGrad.addColorStop(0.64, '#b45309');
    armorGrad.addColorStop(0.86, '#78350f');
    armorGrad.addColorStop(1.0, '#a8a29e');
    ctx.fillStyle = armorGrad;
    ctx.fillRect(0, 0, armorW, h);

    applyOrganicMottling(ctx, w, h, seed + 211, '#292524', '#f59e0b', 0.32, 10, 10, 0, h);

    // Interlocking plate sutures matching paintDunkleosteusArmorBump pixel-for-pixel!
    ctx.save();
    const seams: [number, number, number, number, number, number][] = [
      [0.16, 0.0, 0.20, 0.28, 0.14, 0.54],
      [0.30, 0.0, 0.34, 0.34, 0.28, 0.72],
      [0.44, 0.0, 0.46, 0.46, 0.39, 0.96],
      [0.04, 0.42, 0.24, 0.38, 0.45, 0.46],
      [0.14, 0.68, 0.28, 0.64, 0.42, 0.72],
    ];
    for (const [u0, v0, uc, vc, u1, v1] of seams) {
      ctx.beginPath();
      ctx.moveTo(w * u0, h * v0);
      ctx.quadraticCurveTo(w * uc, h * vc, w * u1, h * v1);
      ctx.strokeStyle = '#1c1008';
      ctx.lineWidth = 4.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(w * u0 - 2.6, h * v0);
      ctx.quadraticCurveTo(w * uc - 2.6, h * vc, w * u1 - 2.6, h * v1);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.58)';
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    // Weathered bronze patina & bony rivets
    const rng = createRng(seed + 311);
    for (let i = 0; i < 55; i++) {
      const x = w * (0.04 + rng() * 0.40);
      const y = h * (0.05 + rng() * 0.82);
      const r = 2.4 + rng() * 3.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(28, 16, 8, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();

    paintDunkleosteusArmorBump(bumpCtx, w, h, seed);
  } else {
    // Anomalocaris: iridescent burnt-amber, terracotta-crimson & electric teal Cambrian segmented carapace!
    paintCountershadedBase(ctx, w, h, '#7c2d12', '#ea580c', '#fbbf24', '#38bdf8');
    applyOrganicMottling(ctx, w, h, seed + 223, '#7f1d1d', '#fde047', 0.24, 12, 10);

    // 11 articulated Cambrian dorsal armor segments with iridescent teal-cyan trim!
    const segCount = 11;
    const x0 = w * 0.16;
    const segW = (w * 0.76) / segCount;
    for (let i = 0; i < segCount; i++) {
      const sx = x0 + i * segW;
      const sg = ctx.createLinearGradient(sx, 0, sx + segW, 0);
      sg.addColorStop(0.0, 'rgba(69, 10, 10, 0.72)');
      sg.addColorStop(0.25, 'rgba(234, 88, 12, 0.15)');
      sg.addColorStop(0.62, 'rgba(251, 191, 36, 0.35)');
      sg.addColorStop(0.88, 'rgba(56, 189, 248, 0.62)');
      sg.addColorStop(1.0, 'rgba(69, 10, 10, 0.78)');
      ctx.fillStyle = sg;
      ctx.fillRect(sx, 0, segW + 1, h);

      if (emissiveCtx) {
        const eg = emissiveCtx.createLinearGradient(sx + segW * 0.7, 0, sx + segW, 0);
        eg.addColorStop(0, 'rgba(0,0,0,0)');
        eg.addColorStop(0.55, 'rgba(56, 189, 248, 0.58)');
        eg.addColorStop(1, 'rgba(0,0,0,0)');
        emissiveCtx.fillStyle = eg;
        emissiveCtx.fillRect(sx + segW * 0.7, h * 0.08, segW * 0.3, h * 0.74);
      }
    }
    paintAnomalocarisSegmentBump(bumpCtx, w, h, seed);
  }
}

// ============================================================================
// Comprehensive Trait-Driven Parametric Pattern Engine (All 25 Pattern Kinds!)
// ============================================================================

function paintGenericPattern(
  ctx: CanvasRenderingContext2D,
  emissiveCtx: CanvasRenderingContext2D | null,
  w: number,
  h: number,
  species: FishSpecies,
  seed: number
): void {
  const pattern: FishPatternKind = species.traits?.pattern ?? 'countershade';
  const primary = species.primaryColor;
  const secondary = species.secondaryColor;
  const accent = species.accentColor;
  const belly = species.traits?.bellyColor ?? lightenHex(primary, 0.55);
  const rng = createRng(seed + 601);

  // Base countershaded gradient
  paintCountershadedBase(
    ctx,
    w,
    h,
    darkenHex(primary, 0.22),
    primary,
    belly,
    species.traits?.scaleSheen && species.traits.scaleSheen > 0.7 ? lightenHex(primary, 0.45) : undefined
  );
  applyOrganicMottling(ctx, w, h, seed + 17, secondary, lightenHex(primary, 0.35), 0.16, 10, 8);

  switch (pattern) {
    case 'clown-bars': {
      for (const u of [0.24, 0.52, 0.82]) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(w * (u - 0.045), 0);
        ctx.quadraticCurveTo(w * (u - 0.02), h * 0.5, w * (u - 0.045), h);
        ctx.lineTo(w * (u + 0.045), h);
        ctx.quadraticCurveTo(w * (u + 0.07), h * 0.5, w * (u + 0.045), 0);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case 'bars': {
      const count = species.id === 'banggai-cardinal' ? 3 : 5;
      const barColor =
        species.id === 'flame-angelfish' ? '#0f172a' :
        species.id === 'banggai-cardinal' ? '#0f172a' : secondary;
      for (let i = 0; i < count; i++) {
        const u = 0.18 + (i / count) * 0.68;
        const bw = w * (species.id === 'banggai-cardinal' ? 0.052 : 0.042);
        const curve = w * 0.025 * (i % 2 === 0 ? 1 : -0.6);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(w * u - bw * 0.5, 0);
        ctx.bezierCurveTo(w * u + curve - bw * 0.5, h * 0.35, w * u + curve - bw * 0.4, h * 0.7, w * u - bw * 0.3, h * 0.9);
        ctx.lineTo(w * u + bw * 0.3, h * 0.9);
        ctx.bezierCurveTo(w * u + curve + bw * 0.4, h * 0.7, w * u + curve + bw * 0.5, h * 0.35, w * u + bw * 0.5, 0);
        ctx.closePath();
        ctx.fillStyle = rgba(barColor, 0.85);
        ctx.fill();
        ctx.restore();
      }
      // Banggai Cardinal starry pearl spots
      if (species.id === 'banggai-cardinal') {
        for (let i = 0; i < 36; i++) {
          ctx.beginPath();
          ctx.arc(w * (0.28 + rng() * 0.64), h * (0.12 + rng() * 0.74), 2.2 + rng() * 3.2, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.fill();
        }
      }
      // Flame Angelfish electric royal-blue rear rim
      if (species.id === 'flame-angelfish') {
        const rearBlue = ctx.createLinearGradient(w * 0.72, 0, w, 0);
        rearBlue.addColorStop(0, 'rgba(29, 78, 216, 0)');
        rearBlue.addColorStop(0.7, 'rgba(29, 78, 216, 0.72)');
        rearBlue.addColorStop(1, '#1d4ed8');
        ctx.fillStyle = rearBlue;
        ctx.fillRect(w * 0.72, 0, w * 0.28, h);
      }
      break;
    }

    case 'stripes': {
      const stripes = 6;
      for (let i = 0; i < stripes; i++) {
        const y = h * (0.14 + (i / stripes) * 0.66);
        ctx.beginPath();
        ctx.moveTo(w * 0.08, y);
        ctx.bezierCurveTo(w * 0.35, y - 10, w * 0.68, y + 8, w * 0.96, y);
        ctx.strokeStyle = rgba(i % 2 === 0 ? secondary : accent, 0.78);
        ctx.lineWidth = h * 0.036;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      break;
    }

    case 'neon-stripe': {
      const bandGrad = ctx.createLinearGradient(0, h * 0.34, 0, h * 0.56);
      bandGrad.addColorStop(0, rgba(primary, 0));
      bandGrad.addColorStop(0.5, lightenHex(primary, 0.35));
      bandGrad.addColorStop(1, rgba(primary, 0));
      ctx.fillStyle = bandGrad;
      ctx.fillRect(w * 0.04, h * 0.34, w * 0.86, h * 0.22);

      if (emissiveCtx) {
        emissiveCtx.fillStyle = '#000000';
        emissiveCtx.fillRect(0, 0, w, h);
        emissiveCtx.fillStyle = bandGrad;
        emissiveCtx.fillRect(w * 0.04, h * 0.34, w * 0.86, h * 0.22);
      }
      break;
    }

    case 'spots': {
      for (let i = 0; i < 65; i++) {
        const sx = w * (0.08 + rng() * 0.84);
        const sy = h * (0.06 + rng() * 0.66);
        const r = 3.5 + rng() * 7.5;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = rgba(accent, 0.78);
        ctx.fill();
        ctx.strokeStyle = rgba(darkenHex(secondary, 0.25), 0.32);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      break;
    }

    case 'leopard': {
      // Rich dark saddles & organic rosette clusters
      for (let i = 0; i < 42; i++) {
        const sx = w * (0.08 + rng() * 0.84);
        const sy = h * (0.05 + rng() * 0.54);
        const rx = 6 + rng() * 14;
        const ry = 4.5 + rng() * 9.5;
        const rot = (rng() - 0.5) * 1.2;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = rgba(secondary, 0.75);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.45, ry * 0.45, 0, 0, Math.PI * 2);
        ctx.fillStyle = rgba(primary, 0.45);
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case 'tiger': {
      // Organic wavy charcoal vertical tiger stripes across dorsal/upper flanks
      const stripeCount = 13;
      for (let i = 0; i < stripeCount; i++) {
        const u = 0.18 + (i / stripeCount) * 0.72;
        const x = w * u;
        const depth = h * (0.38 + (rng() - 0.3) * 0.16);
        ctx.beginPath();
        ctx.moveTo(x - 5, 0);
        ctx.bezierCurveTo(x + 10, depth * 0.35, x - 9, depth * 0.72, x + 2, depth);
        ctx.lineTo(x + 9, depth * 0.92);
        ctx.bezierCurveTo(x + 1, depth * 0.65, x + 18, depth * 0.32, x + 8, 0);
        ctx.closePath();
        ctx.fillStyle = rgba(darkenHex(secondary, 0.3), 0.72);
        ctx.fill();
      }
      break;
    }

    case 'rings': {
      const rings = generateOctopusRings(w, h, seed);
      if (emissiveCtx) {
        emissiveCtx.fillStyle = '#000000';
        emissiveCtx.fillRect(0, 0, w, h);
      }
      for (const r of rings) {
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.rotate(r.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, r.rx + 3, r.ry + 3, 0, 0, Math.PI * 2);
        ctx.fillStyle = rgba(darkenHex(secondary, 0.5), 0.7);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(0, 0, r.rx, r.ry, 0, 0, Math.PI * 2);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.restore();

        if (emissiveCtx) {
          emissiveCtx.save();
          emissiveCtx.translate(r.x, r.y);
          emissiveCtx.rotate(r.rot);
          emissiveCtx.beginPath();
          emissiveCtx.ellipse(0, 0, r.rx, r.ry, 0, 0, Math.PI * 2);
          emissiveCtx.strokeStyle = accent;
          emissiveCtx.lineWidth = 4;
          emissiveCtx.stroke();
          emissiveCtx.restore();
        }
      }
      break;
    }

    case 'polka-whale': {
      for (let c = 0; c < 16; c++) {
        for (let r = 0; r < 7; r++) {
          ctx.beginPath();
          ctx.arc(w * (0.1 + c * 0.054), h * (0.06 + r * 0.08), 3 + rng() * 3, 0, Math.PI * 2);
          ctx.fillStyle = rgba(accent, 0.8);
          ctx.fill();
        }
      }
      break;
    }

    case 'patches': {
      for (let i = 0; i < 5; i++) {
        const cx = w * (0.14 + i * 0.18 + (rng() - 0.5) * 0.05);
        const cy = h * (0.06 + rng() * 0.34);
        ctx.beginPath();
        ctx.ellipse(cx, cy, 42 + rng() * 28, 32 + rng() * 26, (rng() - 0.5) * 0.8, 0, Math.PI * 2);
        ctx.fillStyle = rgba(i % 2 === 0 ? secondary : accent, 0.88);
        ctx.fill();
      }
      break;
    }

    case 'koi-tancho': {
      ctx.beginPath();
      ctx.ellipse(w * 0.155, h * 0.08, w * 0.068, h * 0.11, 0, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      break;
    }

    case 'bicolor': {
      // Smooth organic front-to-back bicolor fade (Royal Gramma, Firefish Goby)
      const bi = ctx.createLinearGradient(0, 0, w, 0);
      bi.addColorStop(0.0, primary);
      bi.addColorStop(0.42, primary);
      bi.addColorStop(0.56, mixHex(primary, secondary, 0.55));
      bi.addColorStop(0.72, secondary);
      bi.addColorStop(1.0, mixHex(secondary, accent, 0.45));
      ctx.fillStyle = bi;
      ctx.fillRect(0, 0, w, h);

      // Preserve soft belly lightness
      const bv = ctx.createLinearGradient(0, h * 0.68, 0, h);
      bv.addColorStop(0, 'rgba(255,255,255,0)');
      bv.addColorStop(1, rgba(belly, 0.35));
      ctx.fillStyle = bv;
      ctx.fillRect(0, h * 0.68, w, h * 0.32);
      break;
    }

    case 'eye-mask': {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(w * 0.14, 0);
      ctx.quadraticCurveTo(w * 0.24, h * 0.45, w * 0.16, h * 0.92);
      ctx.lineTo(w * 0.26, h * 0.92);
      ctx.quadraticCurveTo(w * 0.32, h * 0.45, w * 0.22, 0);
      ctx.closePath();
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'saddle-orca': {
      // Delegated for non-orca species sharing saddle-orca trait
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(w * 0.2, h * 0.3, 28, 18, -0.15, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'iridescent': {
      // Shimmering pearlescent jewel bands
      const iri = ctx.createLinearGradient(0, 0, w, h);
      iri.addColorStop(0.0, rgba(lightenHex(primary, 0.3), 0.35));
      iri.addColorStop(0.35, rgba(accent, 0.28));
      iri.addColorStop(0.7, rgba(primary, 0.15));
      iri.addColorStop(1.0, rgba(belly, 0.32));
      ctx.fillStyle = iri;
      ctx.fillRect(0, 0, w, h);

      // Queen Angelfish sapphire blue forehead crown ocellus!
      if (species.id === 'queen-angelfish') {
        ctx.beginPath();
        ctx.ellipse(w * 0.22, h * 0.12, 24, 18, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#1e3a8a';
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 4.5;
        ctx.stroke();
      }
      // Yellow Tang crisp white caudal scalpel mark
      if (species.id === 'yellow-tang') {
        ctx.beginPath();
        ctx.ellipse(w * 0.85, h * 0.5, 15, 3.2, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
      // Yellowtail Damselfish canary yellow tail wedge
      if (species.id === 'yellowtail-damselfish') {
        const yTail = ctx.createLinearGradient(w * 0.72, 0, w, 0);
        yTail.addColorStop(0, 'rgba(253, 224, 71, 0)');
        yTail.addColorStop(0.45, '#fde047');
        yTail.addColorStop(1, '#facc15');
        ctx.fillStyle = yTail;
        ctx.fillRect(w * 0.72, 0, w * 0.28, h);
      }
      break;
    }

    case 'chevron': {
      for (let i = 0; i < 8; i++) {
        const x = w * (0.2 + i * 0.09);
        ctx.beginPath();
        ctx.moveTo(x - 16, h * 0.08);
        ctx.lineTo(x + 18, h * 0.45);
        ctx.lineTo(x - 16, h * 0.82);
        ctx.strokeStyle = rgba(accent, 0.58);
        ctx.lineWidth = 5;
        ctx.stroke();
      }
      break;
    }

    case 'zebra': {
      const zCount = 12;
      for (let i = 0; i < zCount; i++) {
        const x = (w * i) / zCount;
        ctx.fillStyle = i % 2 === 0 ? primary : secondary;
        ctx.fillRect(x, 0, w / zCount + 1, h);
      }
      break;
    }

    case 'glow-dots': {
      if (emissiveCtx) {
        emissiveCtx.fillStyle = '#000000';
        emissiveCtx.fillRect(0, 0, w, h);
      }
      for (let i = 0; i < 54; i++) {
        const sx = w * (0.08 + rng() * 0.84);
        const sy = h * (0.1 + rng() * 0.76);
        const r = 2 + rng() * 4;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = rgba(accent, 0.85);
        ctx.fill();

        if (emissiveCtx) {
          const eg = emissiveCtx.createRadialGradient(sx, sy, 0.5, sx, sy, r * 2.8);
          eg.addColorStop(0, accent);
          eg.addColorStop(1, 'rgba(0,0,0,0)');
          emissiveCtx.fillStyle = eg;
          emissiveCtx.beginPath();
          emissiveCtx.arc(sx, sy, r * 2.8, 0, Math.PI * 2);
          emissiveCtx.fill();
        }
      }
      break;
    }

    case 'marbled': {
      applyOrganicMottling(ctx, w, h, seed + 88, secondary, accent, 0.36, 7, 7);
      applyOrganicMottling(ctx, w, h, seed + 144, darkenHex(secondary, 0.25), belly, 0.22, 16, 12);
      break;
    }

    case 'tang-swoosh': {
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.35, w * 0.3, h * 0.16, -0.05, 0, Math.PI * 2);
      ctx.strokeStyle = secondary;
      ctx.lineWidth = 22;
      ctx.stroke();
      break;
    }

    case 'picasso': {
      // Bold diagonal geometric Picasso Triggerfish color blocks
      ctx.save();
      ctx.fillStyle = secondary;
      ctx.beginPath();
      ctx.moveTo(w * 0.12, h * 0.3);
      ctx.lineTo(w * 0.52, h * 0.88);
      ctx.lineTo(w * 0.42, h * 0.94);
      ctx.lineTo(w * 0.04, h * 0.36);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(w * 0.36, h * 0.38);
      ctx.lineTo(w * 0.78, h * 0.84);
      ctx.lineTo(w * 0.62, h * 0.96);
      ctx.lineTo(w * 0.24, h * 0.5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(w * 0.44, h * 0.26);
      ctx.lineTo(w * 0.88, h * 0.64);
      ctx.lineTo(w * 0.8, h * 0.74);
      ctx.lineTo(w * 0.36, h * 0.36);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'mandarin': {
      // Psychedelic electric-cyan, neon-orange & cobalt labyrinthine swirls (Mandarinfish!)
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(0, 0, w, h);

      const drawRibbon = (pts: [number, number][], width: number, fill: string, rim: string) => {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i += 2) {
          const p1 = pts[i];
          const p2 = pts[Math.min(i + 1, pts.length - 1)];
          ctx.quadraticCurveTo(p1[0], p1[1], p2[0], p2[1]);
        }
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = rim;
        ctx.lineWidth = width + 9;
        ctx.stroke();
        ctx.strokeStyle = fill;
        ctx.lineWidth = width;
        ctx.stroke();
        ctx.restore();
      };

      drawRibbon([[w * 0.06, h * 0.2], [w * 0.24, h * 0.52], [w * 0.14, h * 0.86]], 18, '#06b6d4', '#0f172a');
      drawRibbon([[w * 0.30, h * 0.12], [w * 0.46, h * 0.38], [w * 0.34, h * 0.68], [w * 0.52, h * 0.88]], 20, '#22d3ee', '#1e3a8a');
      drawRibbon([[w * 0.58, h * 0.14], [w * 0.74, h * 0.44], [w * 0.60, h * 0.74], [w * 0.82, h * 0.90]], 19, '#38bdf8', '#0f172a');
      drawRibbon([[w * 0.78, h * 0.12], [w * 0.92, h * 0.38], [w * 0.84, h * 0.68]], 16, '#10b981', '#1e3a8a');
      break;
    }

    case 'honeycomb': {
      ctx.save();
      const step = 28;
      for (let r = 0; r < Math.ceil(h / step) + 1; r++) {
        for (let c = 0; c < Math.ceil(w / step) + 1; c++) {
          const cx = c * step + (r % 2) * (step * 0.5);
          const cy = r * step * 0.86;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            const px = cx + Math.cos(a) * (step * 0.45);
            const py = cy + Math.sin(a) * (step * 0.45);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = rgba(accent, 0.55);
          ctx.lineWidth = 2.0;
          ctx.stroke();
        }
      }
      ctx.restore();
      break;
    }

    case 'countershade':
    case 'none':
    default:
      break;
  }

  // Generic bioluminescent fallback glow if species has bioluminescent trait and emissive wasn't populated yet
  if (emissiveCtx && pattern !== 'neon-stripe' && pattern !== 'rings' && pattern !== 'glow-dots') {
    emissiveCtx.fillStyle = '#000000';
    emissiveCtx.fillRect(0, 0, w, h);
    for (let i = 0; i < 36; i++) {
      const sx = w * (0.1 + rng() * 0.8);
      const sy = h * (0.15 + rng() * 0.65);
      const r = 4 + rng() * 7;
      const eg = emissiveCtx.createRadialGradient(sx, sy, 0.5, sx, sy, r);
      eg.addColorStop(0, rgba(accent, 0.65));
      eg.addColorStop(1, 'rgba(0,0,0,0)');
      emissiveCtx.fillStyle = eg;
      emissiveCtx.beginPath();
      emissiveCtx.arc(sx, sy, r, 0, Math.PI * 2);
      emissiveCtx.fill();
    }
  }
}

// ============================================================================
// Main Entry Point
// ============================================================================

function needsEmissiveMap(species: FishSpecies): boolean {
  const id = species.id;
  if (
    id === 'neon-tetra' ||
    id === 'cardinal-tetra' ||
    id === 'moon-jelly' ||
    id === 'blue-ringed-octopus' ||
    id === 'anglerfish' ||
    id === 'sea-horse' ||
    id === 'blue-whale' ||
    id === 'firefly-squid' ||
    id === 'cuttlefish' ||
    id === 'reef-squid' ||
    id === 'giant-squid' ||
    id === 'sea-angel' ||
    id === 'ribbon-eel' ||
    id === 'pelican-eel' ||
    id === 'barreleye' ||
    id === 'stargazer' ||
    id === 'anomalocaris'
  ) {
    return true;
  }
  return Boolean(species.traits?.bioluminescent || species.kind === 'jellyfish');
}

export function generateSpeciesCanvasTextures(species: FishSpecies): SpeciesCanvasTextureSet | null {
  if (typeof document === 'undefined') return null;

  const albedoPair = createCanvas(BODY_SIZE, BODY_SIZE);
  const bumpPair = createCanvas(BODY_SIZE, BODY_SIZE);
  const finAlbedoPair = createCanvas(FIN_SIZE, FIN_SIZE);
  const finAlphaPair = createCanvas(FIN_SIZE, FIN_SIZE);

  if (!albedoPair || !bumpPair || !finAlbedoPair || !finAlphaPair) {
    return null;
  }

  const [albedoCanvas, albedoCtx] = albedoPair;
  const [bumpCanvas, bumpCtx] = bumpPair;
  const [finAlbedoCanvas, finAlbedoCtx] = finAlbedoPair;
  const [finAlphaCanvas, finAlphaCtx] = finAlphaPair;

  let emissiveCanvas: HTMLCanvasElement | null = null;
  let emissiveCtx: CanvasRenderingContext2D | null = null;
  if (needsEmissiveMap(species)) {
    const emPair = createCanvas(BODY_SIZE, BODY_SIZE);
    if (emPair) {
      emissiveCanvas = emPair[0];
      emissiveCtx = emPair[1];
    }
  }

  const seed = hashString(species.id);
  const w = BODY_SIZE;
  const h = BODY_SIZE;
  const id = species.id;

  // Dispatch bespoke Golden Showcase heroes + specialized anatomical archetypes
  if (id === 'clownfish') {
    paintHeroClownfish(albedoCtx, bumpCtx, w, h, seed);
  } else if (id === 'neon-tetra' || id === 'cardinal-tetra') {
    paintHeroNeonTetra(albedoCtx, bumpCtx, emissiveCtx, w, h, seed, id === 'cardinal-tetra');
  } else if (id === 'blue-tang') {
    paintHeroBlueTang(albedoCtx, bumpCtx, w, h, seed);
  } else if (id === 'manta-ray' || id === 'spotted-eagle-ray' || species.kind === 'manta') {
    paintHeroMantaRay(albedoCtx, bumpCtx, w, h, seed, id === 'spotted-eagle-ray');
  } else if (id === 'great-white-shark') {
    paintHeroGreatWhiteShark(albedoCtx, bumpCtx, w, h, seed);
  } else if (id === 'whale-shark') {
    paintWhaleSharkBody(albedoCtx, bumpCtx, w, h, seed);
  } else if (id === 'blue-whale') {
    paintHeroBlueWhale(albedoCtx, bumpCtx, emissiveCtx, w, h, seed);
  } else if (id === 'orca') {
    paintOrcaBody(albedoCtx, bumpCtx, w, h, seed);
  } else if (id === 'moon-jelly' || species.kind === 'jellyfish') {
    paintHeroMoonJelly(albedoCtx, bumpCtx, emissiveCtx, w, h, species);
  } else if (id === 'pearl-turtle' || id === 'hawksbill-turtle' || species.kind === 'turtle') {
    paintHeroPearlTurtle(albedoCtx, bumpCtx, w, h, seed, id === 'hawksbill-turtle');
  } else if (id === 'sea-horse' || species.kind === 'seahorse') {
    paintHeroSeahorse(albedoCtx, bumpCtx, emissiveCtx, w, h, seed, species);
  } else if (id === 'blue-ringed-octopus') {
    paintHeroBlueRingedOctopus(albedoCtx, bumpCtx, emissiveCtx, w, h, seed);
  } else if (id === 'angel-fish') {
    paintHeroAngelfish(albedoCtx, bumpCtx, w, h, seed);
  } else if (id === 'golden-koi' || id === 'tancho-koi') {
    paintHeroGoldenKoi(albedoCtx, bumpCtx, w, h, seed, id === 'tancho-koi');
  } else if (id === 'puffer-fish' || id === 'tiger-puffer' || species.kind === 'pufferfish') {
    paintHeroPufferfish(albedoCtx, bumpCtx, w, h, seed, id === 'tiger-puffer');
  } else if (id === 'lion-fish' || species.kind === 'lionfish') {
    paintHeroLionfish(albedoCtx, bumpCtx, w, h, seed);
  } else if (id === 'anglerfish') {
    paintHeroAnglerfish(albedoCtx, bumpCtx, emissiveCtx, w, h, seed);
  } else if (species.kind === 'butterflyfish') {
    paintPhase2Butterflyfish(albedoCtx, bumpCtx, w, h, seed, species);
  } else if (species.kind === 'tuna') {
    paintPhase2Tuna(albedoCtx, bumpCtx, w, h, seed, species);
  } else if (species.kind === 'parrotfish') {
    paintPhase2Parrotfish(albedoCtx, bumpCtx, w, h, seed, species);
  } else if (species.kind === 'boxfish') {
    paintPhase2Boxfish(albedoCtx, bumpCtx, w, h, seed, id === 'longhorn-cowfish');
  } else if (species.kind === 'moorish-idol') {
    paintPhase2MoorishIdol(albedoCtx, bumpCtx, w, h, seed);
  } else if (species.kind === 'betta') {
    paintPhase2HalfmoonBetta(albedoCtx, bumpCtx, w, h, seed);
  } else if (species.kind === 'squid') {
    paintPhase2Squid(albedoCtx, bumpCtx, emissiveCtx, w, h, seed, species);
  } else if (species.kind === 'nautilus') {
    paintPhase2Nautilus(albedoCtx, bumpCtx, w, h, seed);
  } else if (species.kind === 'sea-angel') {
    paintPhase2SeaAngel(albedoCtx, bumpCtx, emissiveCtx, w, h);
  } else if (species.kind === 'crustacean') {
    paintPhase2Crustacean(albedoCtx, bumpCtx, w, h, seed, species);
  } else if (species.kind === 'ribbon-eel') {
    paintPhase2RibbonEel(albedoCtx, bumpCtx, emissiveCtx, w, h, seed, species);
  } else if (species.kind === 'oarfish') {
    paintPhase2GiantOarfish(albedoCtx, bumpCtx, w, h, seed);
  } else if (species.kind === 'billfish') {
    paintPhase2Billfish(albedoCtx, bumpCtx, w, h, seed, species);
  } else if (species.kind === 'sunfish') {
    paintPhase2OceanSunfish(albedoCtx, bumpCtx, w, h, seed);
  } else if (species.kind === 'barreleye') {
    paintPhase2Barreleye(albedoCtx, bumpCtx, emissiveCtx, w, h, seed);
  } else if (species.kind === 'blobfish') {
    paintPhase2BlobfishFamily(albedoCtx, bumpCtx, emissiveCtx, w, h, seed, species);
  } else if (species.kind === 'prehistoric') {
    paintPhase2Prehistoric(albedoCtx, bumpCtx, emissiveCtx, w, h, seed, species);
  } else {
    // Rich trait-driven parametric body albedo + archetype-accurate anatomical bump map!
    paintGenericPattern(albedoCtx, emissiveCtx, w, h, species, seed);

    if (species.kind === 'shark') {
      paintSharkGillSlits(albedoCtx, w, h, 'albedo', 0.24, 0.34, 0.37, 0.59);
      paintSharkDenticleBump(bumpCtx, w, h, seed);
    } else if (species.kind === 'whale') {
      const hasPleats = id === 'humpback-whale';
      if (hasPleats) {
        paintRorqualPleats(albedoCtx, w, h, 'albedo', '#0f172a', '#e2e8f0');
      }
      paintWhaleSkinBump(bumpCtx, w, h, seed, hasPleats, id === 'humpback-whale');
    } else if (species.kind === 'octopus') {
      paintOctopusSkinBump(bumpCtx, w, h, seed);
    } else if (species.kind === 'anglerfish') {
      paintAnglerSkinBump(bumpCtx, w, h, seed);
    } else {
      const scaleSize = species.kind === 'koi' ? 19 : species.kind === 'neon-tetra' ? 11 : 15;
      paintSubtleScaleAlbedoOverlay(
        albedoCtx,
        w,
        h,
        scaleSize,
        scaleSize,
        lightenHex(species.primaryColor, 0.45),
        darkenHex(species.secondaryColor, 0.35),
        0.14,
        0.22
      );
      paintOperculumAndCheek(albedoCtx, w, h, 0.25, 0.24, lightenHex(species.primaryColor, 0.5));
      paintSubtleLateralLine(albedoCtx, w, h, lightenHex(species.primaryColor, 0.55), 0.18);
      paintFishScaleBump(bumpCtx, w, h, seed, scaleSize, scaleSize, 0.85, species.kind === 'blue-tang');
    }
  }

  // Paint species-matched fin albedo + organic membranous fin alpha
  paintFinTextures(finAlbedoCtx, finAlphaCtx, species, seed);

  return {
    albedoCanvas,
    bumpCanvas,
    emissiveCanvas,
    finAlbedoCanvas,
    finAlphaCanvas,
  };
}
