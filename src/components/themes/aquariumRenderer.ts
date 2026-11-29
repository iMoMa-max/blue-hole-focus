import { FishSpecies } from '../../core/aquarium';

export interface SpineNode {
  x: number;
  y: number;
}

export interface FishEntity {
  uid: string;
  species: FishSpecies;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  /** Smooth 3D yaw orientation in [-1, 1] (-1 facing left, +1 facing right). */
  turnScale?: number;
  /** Smooth body pitch angle in radians (positive = nose angled gently downward). */
  pitch?: number;
  /** Stable per-fish phase seed for independent gentle depth wandering. */
  driftSeed?: number;
  phase: number;
  hideCornerX: number;
  hideCornerY: number;
  scaredLevel: number;
  panicTimer: number;
  fleeing?: boolean;
  fleeSide?: -1 | 1;
  entryGlow?: number;
  sizeJitter: number;
  depth: number; // 0 = far bg, 1 = close fg
  spine: SpineNode[];
  tentacles?: SpineNode[][];
}

export interface Bubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  wobble: number;
  isPanic?: boolean;
  life?: number;
}

export interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
  hue: string;
}

export interface FoodPellet {
  id: number;
  x: number;
  y: number;
  vy: number;
  vx: number;
  eaten: boolean;
  glow: number;
}

export interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  color: string;
}

export interface SiltPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
}

/**
 * Computes a frame-rate-independent, biologically natural side-view spine curve.
 * Unlike top-down Verlet chains (which cause unrealistic vertical worm-flopping and
 * turning inversions in a side-view tank), bony fish keep a poised, streamlined torso
 * with subtle 3D lateral tail foreshortening while whales and ribbon eels use bounded,
 * species-accurate undulation.
 */
export function updateFishSpine(
  fish: FishEntity,
  segSpacing: number,
  waveAmp: number,
  waveFreq: number,
  dt = 1 / 60,
): void {
  const segCount = Math.max(4, fish.species.spineSegments);
  const rawTurn = fish.turnScale ?? (fish.facing >= 0 ? 1 : -1);
  const yawSign = rawTurn >= 0 ? 1 : -1;

  if (fish.spine.length !== segCount) {
    fish.spine = Array.from({ length: segCount }, (_, i) => ({
      x: fish.x - yawSign * i * segSpacing,
      y: fish.y,
    }));
  }

  const pitch = Math.max(-0.24, Math.min(0.24, fish.pitch ?? 0));
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  // Backward axis from head to tail & upward dorsal normal (always points up in water)
  const backX = -yawSign * cosP;
  const backY = -sinP;
  const upX = yawSign * sinP;
  const upY = -cosP;

  const kind = fish.species.kind;
  const isEel = kind === 'ribbon-eel';
  const isWhale = kind === 'whale';
  const fleeBoost = fish.fleeing ? 1.25 : 1.0;

  let cursorX = fish.x;
  let cursorY = fish.y;
  fish.spine[0].x = cursorX;
  fish.spine[0].y = cursorY;

  for (let i = 1; i < segCount; i += 1) {
    const t = i / (segCount - 1);
    const lateralWave = Math.sin(fish.phase - i * waveFreq);
    // Subtle 3D side-to-side perspective foreshortening toward the tail
    const foreshorten = isEel ? 0.04 : isWhale ? 0.02 : 0.075 * fleeBoost;
    const stepLen = segSpacing * (1 - foreshorten * t * t * lateralWave * lateralWave);

    cursorX += backX * stepLen;
    cursorY += backY * stepLen;

    let verticalOffset = 0;
    if (isEel) {
      // Smooth, bounded liquid S-curve for ribbon eels (never compounds across frames)
      const amp =
        Math.min(segSpacing * 0.78, waveAmp * 1.15) *
        (0.12 + 0.88 * Math.pow(t, 1.35)) *
        fleeBoost;
      verticalOffset = Math.sin(fish.phase * 0.72 - i * 0.52) * amp;
    } else if (isWhale) {
      // Slow, stately vertical fluke wave restricted to rear half of the whale
      const amp = segSpacing * 0.42 * Math.pow(t, 2.2) * fleeBoost;
      verticalOffset = Math.sin(fish.phase * 0.42 - t * 2.1) * amp;
    } else {
      // Bony fish & sharks: poised torso, ultra-subtle tail micro-flex + gentle pitch follow
      const tailFlex =
        Math.sin(fish.phase - i * 0.52) *
        Math.min(segSpacing * 0.14, waveAmp * 0.22) *
        Math.pow(t, 2.6) *
        fleeBoost;
      const pitchArch = -pitch * segSpacing * 0.55 * t * t;
      verticalOffset = tailFlex + pitchArch;
    }

    fish.spine[i].x = cursorX + upX * verticalOffset;
    fish.spine[i].y = cursorY + upY * verticalOffset;
  }

  // Update frame-rate-independent trailing tentacles for jellyfish
  if (kind === 'jellyfish') {
    const tentacleCount = 6;
    const nodesPerTentacle = 8;
    const tSpacing = segSpacing * 0.9;
    const clampedDt = Math.min(0.05, Math.max(0.004, dt));
    if (!fish.tentacles || fish.tentacles.length !== tentacleCount) {
      fish.tentacles = Array.from({ length: tentacleCount }, (_, k) => {
        const offsetX = (k / (tentacleCount - 1) - 0.5) * segSpacing * 2.6;
        return Array.from({ length: nodesPerTentacle }, (_, j) => ({
          x: fish.x + offsetX,
          y: fish.y + j * tSpacing,
        }));
      });
    }
    for (let k = 0; k < tentacleCount; k += 1) {
      const chain = fish.tentacles[k];
      const spread = (k / (tentacleCount - 1) - 0.5) * segSpacing * 2.3;
      chain[0].x = fish.x + spread;
      chain[0].y = fish.y + segSpacing * 0.35;
      for (let j = 1; j < chain.length; j += 1) {
        const prev = chain[j - 1];
        const curr = chain[j];
        // Soft natural buoyancy drift downward + subtle current sway
        curr.y += 42 * clampedDt;
        curr.x += Math.sin(fish.phase * 0.4 - j * 0.5 + k * 0.85) * 11 * clampedDt;
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const d = Math.hypot(dx, dy) || 1;
        curr.x = prev.x + (dx / d) * tSpacing;
        curr.y = prev.y + (dy / d) * tSpacing;
      }
    }
  }
}

/** Computes dorsal (always pointing upward in water) and ventral contour points along a curved spine. */
function buildSpineContour(
  spine: SpineNode[],
  facing: number,
  radiusFn: (t: number) => number,
): {
  dorsal: SpineNode[];
  ventral: SpineNode[];
  normals: SpineNode[];
  tangents: SpineNode[];
} {
  const n = spine.length;
  const dorsal: SpineNode[] = [];
  const ventral: SpineNode[] = [];
  const normals: SpineNode[] = [];
  const tangents: SpineNode[] = [];
  const upSign = facing >= 0 ? -1 : 1;

  for (let i = 0; i < n; i += 1) {
    const prev = spine[Math.max(0, i - 1)];
    const next = spine[Math.min(n - 1, i + 1)];
    let tx = prev.x - next.x; // Points forward toward head
    let ty = prev.y - next.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;

    // Perpendicular vector pointing toward dorsal (top of water)
    const dx = -ty * upSign;
    const dy = tx * upSign;
    const t = i / Math.max(1, n - 1);
    const r = radiusFn(t);

    tangents.push({ x: tx, y: ty });
    normals.push({ x: dx, y: dy });
    dorsal.push({ x: spine[i].x + dx * r, y: spine[i].y + dy * r });
    ventral.push({ x: spine[i].x - dx * r, y: spine[i].y - dy * r });
  }

  return { dorsal, ventral, normals, tangents };
}

/** Traces a closed smooth organic polygon around dorsal & ventral spline rails with rounded nose. */
function traceSpineBodyPath(
  ctx: CanvasRenderingContext2D,
  spine: SpineNode[],
  dorsal: SpineNode[],
  ventral: SpineNode[],
  tangents: SpineNode[],
  noseExtend: number,
): void {
  const n = spine.length;
  const noseX = spine[0].x + tangents[0].x * noseExtend;
  const noseY = spine[0].y + tangents[0].y * noseExtend;

  ctx.beginPath();
  ctx.moveTo(noseX, noseY);

  // Dorsal edge from head to tail
  for (let i = 0; i < n - 1; i += 1) {
    const midX = (dorsal[i].x + dorsal[i + 1].x) * 0.5;
    const midY = (dorsal[i].y + dorsal[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(dorsal[i].x, dorsal[i].y, midX, midY);
  }
  ctx.lineTo(spine[n - 1].x, spine[n - 1].y);

  // Ventral edge from tail back to nose
  for (let i = n - 1; i > 0; i -= 1) {
    const midX = (ventral[i].x + ventral[i - 1].x) * 0.5;
    const midY = (ventral[i].y + ventral[i - 1].y) * 0.5;
    ctx.quadraticCurveTo(ventral[i].x, ventral[i].y, midX, midY);
  }
  ctx.quadraticCurveTo(ventral[0].x, ventral[0].y, noseX, noseY);
  ctx.closePath();
}

function drawRealisticEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  scaredLevel: number,
  irisColor = '#fef08a',
): void {
  const eyeR = r * (1 + scaredLevel * 0.25);
  ctx.fillStyle = irisColor;
  ctx.beginPath();
  ctx.arc(x, y, eyeR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#020617';
  ctx.beginPath();
  ctx.arc(x, y, eyeR * (scaredLevel > 0.5 ? 0.52 : 0.65), 0, Math.PI * 2);
  ctx.fill();

  // Specular highlight catchlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.beginPath();
  ctx.arc(x - eyeR * 0.28, y - eyeR * 0.28, Math.max(0.8, eyeR * 0.28), 0, Math.PI * 2);
  ctx.fill();
}

/** Renders any of the 16 articulated marine creatures with realistic anatomy & bioluminescence. */
export function drawArticulatedCreature(
  ctx: CanvasRenderingContext2D,
  fish: FishEntity,
  growthScale: number,
  _timeSec: number,
  viewScale: number,
): void {
  const { species, spine, facing, scaredLevel, sizeJitter, depth, phase } = fish;
  const depthScale = 0.72 + depth * 0.38;
  const size = species.baseSize * growthScale * viewScale * sizeJitter * depthScale;
  const alpha = (0.68 + depth * 0.32) * (1 - Math.max(0, scaredLevel - 0.6) * 0.14);
  const rawTurn = fish.turnScale ?? (facing >= 0 ? 1 : -1);
  const yawSign = rawTurn >= 0 ? 1 : -1;
  const turnWidth = 0.34 + 0.66 * Math.abs(rawTurn);
  const smoothPitch = Math.max(-0.22, Math.min(0.22, fish.pitch ?? 0));

  ctx.save();
  ctx.globalAlpha = alpha;

  // Soft bioluminescent arrival halo when a new fish swims into the tank
  if (fish.entryGlow && fish.entryGlow > 0.02) {
    const haloR = size * (1.2 + (1 - fish.entryGlow) * 0.6);
    const haloGrad = ctx.createRadialGradient(fish.x, fish.y, 2, fish.x, fish.y, haloR);
    haloGrad.addColorStop(0, `rgba(125, 211, 252, ${(fish.entryGlow * 0.42).toFixed(3)})`);
    haloGrad.addColorStop(1, 'rgba(125, 211, 252, 0)');
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(fish.x, fish.y, haloR, 0, Math.PI * 2);
    ctx.fill();
  }

  // --- 1) BIOLUMINESCENT JELLYFISH (Verlet trailing tentacles + serene slow bell pulse) ---
  if (species.kind === 'jellyfish') {
    const pulse = Math.sin(phase * 0.38);
    const bellW = size * (0.95 + pulse * 0.075);
    const bellH = size * (0.72 - pulse * 0.048);
    const glowColor = species.primaryColor;

    // Verlet tentacles
    if (fish.tentacles) {
      for (let k = 0; k < fish.tentacles.length; k += 1) {
        const chain = fish.tentacles[k];
        ctx.beginPath();
        ctx.moveTo(chain[0].x, chain[0].y);
        for (let j = 1; j < chain.length - 1; j += 1) {
          const mx = (chain[j].x + chain[j + 1].x) * 0.5;
          const my = (chain[j].y + chain[j + 1].y) * 0.5;
          ctx.quadraticCurveTo(chain[j].x, chain[j].y, mx, my);
        }
        const last = chain[chain.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.strokeStyle = k % 2 === 0 ? `${species.secondaryColor}aa` : `${glowColor}bb`;
        ctx.lineWidth = k === 2 || k === 3 ? 2.4 : 1.4;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Bioluminescent bead at tentacle tip
        ctx.fillStyle = species.accentColor;
        ctx.beginPath();
        ctx.arc(last.x, last.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.translate(fish.x, fish.y);
    ctx.rotate(Math.max(-0.14, Math.min(0.14, fish.vx * 0.0022)));

    // Outer translucent bell glow
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 18 + scaredLevel * 14;
    const grad = ctx.createRadialGradient(0, -bellH * 0.3, 2, 0, 0, bellW * 1.1);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    grad.addColorStop(0.35, `${species.accentColor}cc`);
    grad.addColorStop(0.7, `${glowColor}88`);
    grad.addColorStop(1, `${species.secondaryColor}22`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, bellW, Math.PI, 0);
    ctx.bezierCurveTo(bellW, bellH * 0.42, bellW * 0.35, bellH * 0.16, 0, bellH * 0.28);
    ctx.bezierCurveTo(-bellW * 0.35, bellH * 0.16, -bellW, bellH * 0.42, -bellW, 0);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;

    // 4 internal glowing clover gonads
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.lineWidth = 1.4;
    for (let g = -1; g <= 1; g += 2) {
      ctx.beginPath();
      ctx.ellipse(g * bellW * 0.26, -bellH * 0.26, bellW * 0.14, bellH * 0.16, g * 0.3, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Specular rim highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, -bellH * 0.05, bellW * 0.86, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();

    ctx.restore();
    return;
  }

  // Smooth 3D horizontal perspective foreshortening during direction turns (never snaps or folds)
  if (turnWidth < 0.999) {
    ctx.translate(fish.x, fish.y);
    ctx.scale(turnWidth, 1);
    ctx.translate(-fish.x, -fish.y);
  }

  // --- 2) LUMINOUS SEAHORSE (Calm upright hover + delicate dorsal fin flutter) ---
  if (species.kind === 'seahorse') {
    const bob = Math.sin(phase * 0.45) * 1.3;
    const finBuzz = Math.sin(phase * 3.4) * size * 0.055;
    ctx.translate(fish.x, fish.y + bob);
    ctx.scale(yawSign, 1);
    ctx.rotate(Math.max(-0.11, Math.min(0.11, fish.vx * 0.0022)));

    // Rapid fluttering translucent dorsal fin
    ctx.fillStyle = `${species.accentColor}99`;
    ctx.beginPath();
    ctx.moveTo(-size * 0.2, -size * 0.08);
    ctx.quadraticCurveTo(-size * 0.54, -size * 0.16 + finBuzz, -size * 0.46, size * 0.18 + finBuzz * 0.6);
    ctx.lineTo(-size * 0.16, size * 0.16);
    ctx.closePath();
    ctx.fill();

    // S-curved body + snout + curled prehensile tail
    const shGrad = ctx.createLinearGradient(0, -size * 0.7, 0, size * 0.85);
    shGrad.addColorStop(0, species.primaryColor);
    shGrad.addColorStop(0.55, species.secondaryColor);
    shGrad.addColorStop(1, species.accentColor);
    ctx.strokeStyle = shGrad;
    ctx.lineWidth = size * 0.28;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = species.primaryColor;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(size * 0.44, -size * 0.42); // Snout
    ctx.lineTo(size * 0.1, -size * 0.46); // Head
    ctx.bezierCurveTo(-size * 0.12, -size * 0.48, -size * 0.22, -size * 0.12, 0.08 * size, size * 0.14); // Belly
    ctx.bezierCurveTo(size * 0.12, size * 0.45, -size * 0.24, size * 0.75, 0.02 * size, size * 0.82); // Curled tail
    ctx.quadraticCurveTo(size * 0.18, size * 0.84, size * 0.14, size * 0.68);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Crown coronet spikes
    ctx.fillStyle = species.accentColor;
    ctx.beginPath();
    ctx.moveTo(-size * 0.05, -size * 0.58);
    ctx.lineTo(0, -size * 0.76);
    ctx.lineTo(size * 0.09, -size * 0.56);
    ctx.fill();

    drawRealisticEye(ctx, size * 0.14, -size * 0.48, Math.max(2, size * 0.11), scaredLevel, '#fef08a');
    ctx.restore();
    return;
  }

  // --- 3) EMERALD SEA TURTLE (Hexagonal scute shell + unhurried serene flipper glide) ---
  if (species.kind === 'turtle') {
    const strokePhase = phase * 0.36;
    const paddle = Math.sin(strokePhase) * 0.28;
    const angle = Math.max(-0.16, Math.min(0.16, smoothPitch * 0.85));
    ctx.translate(fish.x, fish.y);
    ctx.scale(yawSign, 1);
    ctx.rotate(angle);

    // Back flipper
    ctx.fillStyle = species.secondaryColor;
    ctx.save();
    ctx.translate(-size * 0.48, size * 0.18);
    ctx.rotate(-paddle * 0.45 + 0.35);
    ctx.beginPath();
    ctx.ellipse(-size * 0.14, size * 0.08, size * 0.2, size * 0.09, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Far front flipper
    ctx.fillStyle = '#059669';
    ctx.save();
    ctx.translate(size * 0.22, size * 0.12);
    ctx.rotate(-paddle * 0.7);
    ctx.beginPath();
    ctx.ellipse(0, size * 0.22, size * 0.14, size * 0.34, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Head & neck
    const headGrad = ctx.createRadialGradient(size * 0.72, -size * 0.08, 2, size * 0.65, 0, size * 0.34);
    headGrad.addColorStop(0, species.accentColor);
    headGrad.addColorStop(1, '#059669');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(size * 0.66, -size * 0.04, size * 0.25, size * 0.15, -0.08, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted domed carapace shell
    const shellGrad = ctx.createRadialGradient(-size * 0.14, -size * 0.28, 2, 0, 0, size * 0.78);
    shellGrad.addColorStop(0, '#a7f3d0');
    shellGrad.addColorStop(0.45, species.primaryColor);
    shellGrad.addColorStop(1, species.secondaryColor);
    ctx.fillStyle = shellGrad;
    ctx.beginPath();
    ctx.ellipse(-size * 0.02, 0, size * 0.62, size * 0.42, 0, Math.PI, 0);
    ctx.quadraticCurveTo(size * 0.6, size * 0.18, 0, size * 0.2);
    ctx.quadraticCurveTo(-size * 0.62, size * 0.16, -size * 0.64, 0);
    ctx.closePath();
    ctx.fill();

    // Hexagonal scute plates
    ctx.strokeStyle = 'rgba(6, 78, 59, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-size * 0.4, -size * 0.06);
    ctx.lineTo(-size * 0.18, -size * 0.26);
    ctx.lineTo(size * 0.16, -size * 0.26);
    ctx.lineTo(size * 0.38, -size * 0.06);
    ctx.lineTo(size * 0.18, size * 0.1);
    ctx.lineTo(-size * 0.18, size * 0.1);
    ctx.closePath();
    ctx.moveTo(-size * 0.18, -size * 0.26);
    ctx.lineTo(-size * 0.22, size * 0.1);
    ctx.moveTo(size * 0.16, -size * 0.26);
    ctx.lineTo(size * 0.18, size * 0.1);
    ctx.stroke();

    // Near front flipper (rowing hero wing)
    ctx.fillStyle = species.accentColor;
    ctx.save();
    ctx.translate(size * 0.16, size * 0.14);
    ctx.rotate(paddle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(size * 0.26, size * 0.24, size * 0.04, size * 0.56);
    ctx.quadraticCurveTo(-size * 0.16, size * 0.34, -size * 0.12, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    drawRealisticEye(ctx, size * 0.78, -size * 0.08, Math.max(2, size * 0.065), scaredLevel, '#d1fae5');
    ctx.restore();
    return;
  }

  // --- 4) GIANT MANTA RAY (Hypnotic slow oceanic wing glide + cephalic horns + whip tail) ---
  if (species.kind === 'manta') {
    const wave1 = Math.sin(phase * 0.34);
    const wave2 = Math.sin(phase * 0.34 - 0.9);
    const pitch = Math.max(-0.16, Math.min(0.16, smoothPitch * 0.85));
    ctx.translate(fish.x, fish.y);
    ctx.scale(yawSign, 1);
    ctx.rotate(pitch);

    // Long slender whip tail
    ctx.strokeStyle = species.secondaryColor;
    ctx.lineWidth = Math.max(1.6, size * 0.045);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-size * 0.45, 0);
    ctx.quadraticCurveTo(-size * 0.95, wave2 * size * 0.08, -size * 1.55, wave1 * size * 0.11);
    ctx.stroke();

    // Far wing (upper/back perspective with gentle phase lag)
    const farWingY = -size * (0.88 + wave2 * 0.14);
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(size * 0.65, -size * 0.04);
    ctx.bezierCurveTo(size * 0.32, farWingY * 0.65, -size * 0.08, farWingY, -size * 0.46, -size * 0.08);
    ctx.closePath();
    ctx.fill();

    // Near wing & main body with radiant sapphire gradient
    const nearWingY = size * (0.92 - wave1 * 0.16);
    const bodyGrad = ctx.createLinearGradient(-size * 0.4, -size * 0.4, size * 0.65, size * 0.6);
    bodyGrad.addColorStop(0, species.secondaryColor);
    bodyGrad.addColorStop(0.5, species.primaryColor);
    bodyGrad.addColorStop(1, species.accentColor);
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(size * 0.72, 0);
    ctx.bezierCurveTo(size * 0.36, nearWingY * 0.62, -size * 0.06, nearWingY, -size * 0.52, size * 0.06);
    ctx.quadraticCurveTo(-size * 0.1, -size * 0.18, size * 0.72, 0);
    ctx.closePath();
    ctx.fill();

    // Cephalic horn fins
    ctx.fillStyle = species.accentColor;
    ctx.beginPath();
    ctx.moveTo(size * 0.66, -size * 0.06);
    ctx.quadraticCurveTo(size * 0.92, -size * 0.12, size * 0.88, -size * 0.02);
    ctx.lineTo(size * 0.68, size * 0.02);
    ctx.fill();

    // Pale glowing ventral markings & dorsal spots
    ctx.fillStyle = 'rgba(224, 242, 254, 0.38)';
    ctx.beginPath();
    ctx.ellipse(size * 0.06, size * 0.14, size * 0.32, size * 0.1, 0.15, 0, Math.PI * 2);
    ctx.fill();
    for (let s = 0; s < 5; s += 1) {
      ctx.beginPath();
      ctx.arc(-size * 0.12 + s * size * 0.11, -size * 0.04 + (s % 2) * size * 0.08, size * 0.024, 0, Math.PI * 2);
      ctx.fill();
    }

    drawRealisticEye(ctx, size * 0.62, -size * 0.04, Math.max(1.8, size * 0.04), scaredLevel, '#e0f2fe');
    ctx.restore();
    return;
  }

  // --- 5) INFLATABLE PORCUPINE PUFFERFISH (Calm hovering; puffs up & pops spines on noise!) ---
  if (species.kind === 'pufferfish') {
    const puff = Math.min(1, scaredLevel * 1.45);
    const bodyRx = size * (0.58 + puff * 0.42);
    const bodyRy = size * (0.44 + puff * 0.52);
    const tailSweep = 0.88 + 0.12 * Math.cos(phase * 0.9);
    const wag = Math.sin(phase * 0.9) * size * 0.05;
    ctx.translate(fish.x, fish.y);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.55);

    // Tail fin (gentle 3D foreshortened scull)
    ctx.fillStyle = `${species.primaryColor}cc`;
    ctx.beginPath();
    ctx.moveTo(-bodyRx * 0.82, 0);
    ctx.lineTo(-bodyRx * (0.82 + 0.44 * tailSweep), -bodyRy * 0.34 + wag);
    ctx.lineTo(-bodyRx * (0.82 + 0.44 * tailSweep), bodyRy * 0.34 + wag);
    ctx.closePath();
    ctx.fill();

    // Spines pop out dynamically when startled!
    if (puff > 0.12) {
      const spineCount = 20;
      const spikeLen = size * 0.28 * puff;
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.8;
      for (let i = 0; i < spineCount; i += 1) {
        const a = (i / spineCount) * Math.PI * 2;
        const sx = Math.cos(a) * bodyRx * 0.94;
        const sy = Math.sin(a) * bodyRy * 0.94;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(a) * spikeLen, sy + Math.sin(a) * spikeLen);
        ctx.stroke();
      }
    }

    // Plump two-tone body
    const pGrad = ctx.createRadialGradient(bodyRx * 0.15, -bodyRy * 0.3, 2, 0, 0, Math.max(bodyRx, bodyRy) * 1.1);
    pGrad.addColorStop(0, '#fef08a');
    pGrad.addColorStop(0.55, species.primaryColor);
    pGrad.addColorStop(1, '#d97706');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, bodyRx, bodyRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cream belly
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.ellipse(0, bodyRy * 0.32, bodyRx * 0.84, bodyRy * 0.56, 0, 0, Math.PI);
    ctx.fill();

    // Cute leopard spots on back
    ctx.fillStyle = 'rgba(146, 64, 14, 0.42)';
    [
      [-0.35, -0.35, 0.1],
      [-0.08, -0.46, 0.11],
      [0.2, -0.36, 0.09],
      [-0.22, -0.14, 0.08],
    ].forEach(([dx, dy, sr]) => {
      ctx.beginPath();
      ctx.arc(dx * bodyRx, dy * bodyRy, sr * size, 0, Math.PI * 2);
      ctx.fill();
    });

    // Calm sculling pectoral fin
    const pFin = Math.sin(phase * 1.15) * 0.22;
    ctx.fillStyle = 'rgba(254, 249, 195, 0.72)';
    ctx.save();
    ctx.translate(bodyRx * 0.04, bodyRy * 0.1);
    ctx.rotate(pFin);
    ctx.beginPath();
    ctx.ellipse(-size * 0.08, 0, size * 0.18, size * 0.12, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawRealisticEye(ctx, bodyRx * 0.52, -bodyRy * 0.2, Math.max(2.6, size * 0.14), scaredLevel, '#ffffff');
    ctx.restore();
    return;
  }

  // =========================================================================
  // ARTICULATED MULTI-SEGMENT SPINE CREATURES (TRUE CURVING SWIM BIOMECHANICS)
  // =========================================================================
  if (spine.length < 4) {
    ctx.restore();
    return;
  }

  // --- 6) BLUE RIBBON EEL (18-segment sinuous liquid-neon ribbon!) ---
  if (species.kind === 'ribbon-eel') {
    const { dorsal, ventral, normals, tangents } = buildSpineContour(spine, yawSign, (t) =>
      size * 0.22 * (1 - t * 0.72),
    );

    // Golden translucent dorsal ribbon fin along entire spine
    ctx.beginPath();
    ctx.moveTo(dorsal[0].x, dorsal[0].y);
    for (let i = 1; i < dorsal.length; i += 1) {
      const wave = Math.sin(phase * 0.85 - i * 0.45) * size * 0.055;
      const finH = size * (0.26 - (i / dorsal.length) * 0.14) + wave;
      ctx.lineTo(dorsal[i].x + normals[i].x * finH, dorsal[i].y + normals[i].y * finH);
    }
    for (let i = dorsal.length - 1; i >= 0; i -= 1) {
      ctx.lineTo(dorsal[i].x, dorsal[i].y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(250, 204, 21, 0.76)';
    ctx.fill();

    // Glowing cobalt-cyan sinuous body
    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * 0.28);
    const eelGrad = ctx.createLinearGradient(spine[0].x, spine[0].y, spine[spine.length - 1].x, spine[spine.length - 1].y);
    eelGrad.addColorStop(0, '#38bdf8');
    eelGrad.addColorStop(0.5, species.primaryColor);
    eelGrad.addColorStop(1, species.secondaryColor);
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 12;
    ctx.fillStyle = eelGrad;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Yellow nose flair & eye
    const head = spine[0];
    drawRealisticEye(
      ctx,
      head.x + tangents[0].x * size * 0.08 + normals[0].x * size * 0.07,
      head.y + tangents[0].y * size * 0.08 + normals[0].y * size * 0.07,
      Math.max(1.8, size * 0.08),
      scaredLevel,
      '#fef08a',
    );
    ctx.restore();
    return;
  }

  // --- 7) ABYSSAL BLUE WHALE (14-segment gentle giant with throat pleats & plankton glow) ---
  if (species.kind === 'whale') {
    const { dorsal, ventral, normals, tangents } = buildSpineContour(spine, yawSign, (t) => {
      if (t < 0.25) return size * (0.28 + Math.sin((t / 0.25) * Math.PI * 0.5) * 0.2);
      return size * 0.48 * Math.pow(1 - (t - 0.25) / 0.82, 1.15);
    });

    const tail = spine[spine.length - 1];
    const tailT = tangents[spine.length - 1];
    const tailN = normals[spine.length - 1];

    // Majestic whale tail flukes (slow stately vertical stroke)
    const flukeSway = Math.sin(phase * 0.42 - 1.9) * size * 0.08;
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.quadraticCurveTo(
      tail.x - tailT.x * size * 0.35 + tailN.x * (size * 0.48 + flukeSway),
      tail.y - tailT.y * size * 0.35 + tailN.y * (size * 0.48 + flukeSway),
      tail.x - tailT.x * size * 0.58 + tailN.x * (size * 0.55 + flukeSway),
      tail.y - tailT.y * size * 0.58 + tailN.y * (size * 0.55 + flukeSway),
    );
    ctx.lineTo(tail.x - tailT.x * size * 0.28, tail.y - tailT.y * size * 0.28);
    ctx.quadraticCurveTo(
      tail.x - tailT.x * size * 0.35 - tailN.x * (size * 0.45 - flukeSway),
      tail.y - tailT.y * size * 0.35 - tailN.y * (size * 0.45 - flukeSway),
      tail.x - tailT.x * size * 0.56 - tailN.x * (size * 0.5 - flukeSway),
      tail.y - tailT.y * size * 0.56 - tailN.y * (size * 0.5 - flukeSway),
    );
    ctx.closePath();
    ctx.fill();

    // Sculpted blue whale body
    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * 0.42);
    const whaleGrad = ctx.createLinearGradient(
      dorsal[2].x,
      dorsal[2].y,
      ventral[2].x,
      ventral[2].y,
    );
    whaleGrad.addColorStop(0, species.primaryColor);
    whaleGrad.addColorStop(0.55, '#1d6fa5');
    whaleGrad.addColorStop(1, species.secondaryColor);
    ctx.fillStyle = whaleGrad;
    ctx.fill();

    // Pale ventral throat grooves
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.34)';
    ctx.lineWidth = 1.4;
    for (let g = 0; g < 3; g += 1) {
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const px = spine[i].x - normals[i].x * size * (0.2 + g * 0.07);
        const py = spine[i].y - normals[i].y * size * (0.2 + g * 0.07);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Sweeping pectoral flipper
    const pec = spine[3];
    ctx.fillStyle = species.accentColor;
    ctx.beginPath();
    ctx.moveTo(pec.x - normals[3].x * size * 0.22, pec.y - normals[3].y * size * 0.22);
    ctx.quadraticCurveTo(
      pec.x - tangents[3].x * size * 0.12 - normals[3].x * size * 0.72,
      pec.y - tangents[3].y * size * 0.12 - normals[3].y * size * 0.72,
      pec.x - tangents[3].x * size * 0.52 - normals[3].x * size * 0.56,
      pec.y - tangents[3].y * size * 0.52 - normals[3].y * size * 0.56,
    );
    ctx.quadraticCurveTo(
      pec.x - tangents[3].x * size * 0.34 - normals[3].x * size * 0.2,
      pec.y - tangents[3].y * size * 0.34 - normals[3].y * size * 0.2,
      pec.x - normals[3].x * size * 0.22,
      pec.y - normals[3].y * size * 0.22,
    );
    ctx.fill();

    // Gentle glowing constellation speckles on whale back
    ctx.fillStyle = 'rgba(224, 242, 254, 0.65)';
    for (let i = 2; i < 9; i += 2) {
      ctx.beginPath();
      ctx.arc(
        spine[i].x + normals[i].x * size * 0.18,
        spine[i].y + normals[i].y * size * 0.18,
        Math.max(1.2, size * 0.025),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }

    drawRealisticEye(
      ctx,
      spine[1].x + tangents[1].x * size * 0.16 - normals[1].x * size * 0.04,
      spine[1].y + tangents[1].y * size * 0.16 - normals[1].y * size * 0.04,
      Math.max(2.2, size * 0.045),
      scaredLevel,
      '#bae6fd',
    );
    ctx.restore();
    return;
  }

  // --- 8) SCALLOPED HAMMERHEAD SHARK (12-segment sleek metallic predator!) ---
  if (species.kind === 'shark') {
    const { dorsal, ventral, normals, tangents } = buildSpineContour(spine, yawSign, (t) => {
      if (t < 0.22) return size * (0.14 + (t / 0.22) * 0.16);
      return size * 0.3 * Math.pow(1 - (t - 0.22) / 0.85, 1.25);
    });

    const tail = spine[spine.length - 1];
    const tailT = tangents[spine.length - 1];
    const tailN = normals[spine.length - 1];

    // Iconic tall dorsal fin
    const dAnchor = spine[3];
    const dNext = spine[5];
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(dorsal[3].x, dorsal[3].y);
    ctx.quadraticCurveTo(
      dAnchor.x - tangents[3].x * size * 0.14 + normals[3].x * size * 0.72,
      dAnchor.y - tangents[3].y * size * 0.14 + normals[3].y * size * 0.72,
      dNext.x - tangents[5].x * size * 0.16 + normals[5].x * size * 0.14,
      dNext.y - tangents[5].y * size * 0.16 + normals[5].y * size * 0.14,
    );
    ctx.lineTo(dorsal[5].x, dorsal[5].y);
    ctx.closePath();
    ctx.fill();

    // Swept pectoral fin
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(ventral[2].x, ventral[2].y);
    ctx.lineTo(
      spine[4].x - tangents[4].x * size * 0.24 - normals[4].x * size * 0.68,
      spine[4].y - tangents[4].y * size * 0.24 - normals[4].y * size * 0.68,
    );
    ctx.lineTo(ventral[4].x, ventral[4].y);
    ctx.closePath();
    ctx.fill();

    // Asymmetric heterocercal crescent tail (subtle 3D lateral sweep)
    const sharkSweep = 0.88 + 0.12 * Math.cos(phase * 0.9 - 2.2);
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.quadraticCurveTo(
      tail.x - tailT.x * size * 0.25 * sharkSweep + tailN.x * size * 0.56,
      tail.y - tailT.y * size * 0.25 * sharkSweep + tailN.y * size * 0.56,
      tail.x - tailT.x * size * 0.64 * sharkSweep + tailN.x * size * 0.64,
      tail.y - tailT.y * size * 0.64 * sharkSweep + tailN.y * size * 0.64,
    );
    ctx.lineTo(tail.x - tailT.x * size * 0.26 * sharkSweep, tail.y - tailT.y * size * 0.26 * sharkSweep);
    ctx.lineTo(
      tail.x - tailT.x * size * 0.44 * sharkSweep - tailN.x * size * 0.34,
      tail.y - tailT.y * size * 0.44 * sharkSweep - tailN.y * size * 0.34,
    );
    ctx.closePath();
    ctx.fill();

    // Sleek metallic counter-shaded body
    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * 0.35);
    const sharkGrad = ctx.createLinearGradient(dorsal[2].x, dorsal[2].y, ventral[2].x, ventral[2].y);
    sharkGrad.addColorStop(0, species.secondaryColor);
    sharkGrad.addColorStop(0.55, species.primaryColor);
    sharkGrad.addColorStop(1, species.accentColor);
    ctx.fillStyle = sharkGrad;
    ctx.fill();

    // Distinctive hammerhead cephalofoil T-bar
    const noseX = spine[0].x + tangents[0].x * size * 0.32;
    const noseY = spine[0].y + tangents[0].y * size * 0.32;
    ctx.strokeStyle = species.primaryColor;
    ctx.lineWidth = Math.max(4, size * 0.14);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(noseX + normals[0].x * size * 0.24, noseY + normals[0].y * size * 0.24);
    ctx.lineTo(noseX - normals[0].x * size * 0.2, noseY - normals[0].y * size * 0.2);
    ctx.stroke();

    // 4 subtle gill slits
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
    ctx.lineWidth = 1.2;
    for (let g = 0; g < 4; g += 1) {
      const gx = spine[1].x - tangents[1].x * (g * size * 0.055);
      const gy = spine[1].y - tangents[1].y * (g * size * 0.055);
      ctx.beginPath();
      ctx.moveTo(gx + normals[1].x * size * 0.08, gy + normals[1].y * size * 0.08);
      ctx.lineTo(gx - normals[1].x * size * 0.1, gy - normals[1].y * size * 0.1);
      ctx.stroke();
    }

    drawRealisticEye(
      ctx,
      noseX + normals[0].x * size * 0.22,
      noseY + normals[0].y * size * 0.22,
      Math.max(1.8, size * 0.045),
      scaredLevel,
      '#cbd5e1',
    );
    ctx.restore();
    return;
  }

  // --- 9) STANDARD & ORNAMENTAL ARTICULATED FISH FAMILY ---
  // (neon-tetra, clownfish, koi, angelfish, blue-tang, betta, moorish-idol, lionfish)
  const heightMult =
    species.kind === 'angelfish' || species.kind === 'moorish-idol'
      ? 0.56
      : species.kind === 'blue-tang' || species.kind === 'clownfish'
        ? 0.46
        : species.kind === 'lionfish'
          ? 0.44
          : species.kind === 'koi'
            ? 0.34
            : 0.32;

  const { dorsal, ventral, normals, tangents } = buildSpineContour(spine, yawSign, (t) => {
    const bell = Math.sin(Math.pow(t, 0.72) * Math.PI);
    return Math.max(size * 0.05, size * heightMult * (0.28 + bell * 0.85) * (1 - t * 0.42));
  });

  const n = spine.length;
  const tail = spine[n - 1];
  const tailT = tangents[n - 1];
  const tailN = normals[n - 1];

  // --- Species-specific Ornamental Fins behind body ---
  if (species.kind === 'lionfish') {
    // 11 dignified fanned venomous fin rays (gentle current sway)
    ctx.save();
    for (let r = 0; r < 11; r += 1) {
      const segIdx = Math.min(n - 2, Math.max(1, Math.floor((r / 10) * (n - 2))));
      const anchor = dorsal[segIdx];
      const fanAngle = (r / 10 - 0.5) * 1.1;
      const sway = Math.sin(phase * 0.45 - r * 0.35) * 0.055;
      const rx = normals[segIdx].x * Math.cos(fanAngle + sway) - tangents[segIdx].x * Math.sin(fanAngle + sway);
      const ry = normals[segIdx].y * Math.cos(fanAngle + sway) - tangents[segIdx].y * Math.sin(fanAngle + sway);
      const rayLen = size * (0.95 - Math.abs(r - 5) * 0.06);
      ctx.strokeStyle = r % 2 === 0 ? species.primaryColor : species.secondaryColor;
      ctx.lineWidth = Math.max(1.8, size * 0.065);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.lineTo(anchor.x + rx * rayLen, anchor.y + ry * rayLen);
      ctx.stroke();

      // Tip glow
      ctx.fillStyle = species.accentColor;
      ctx.beginPath();
      ctx.arc(anchor.x + rx * rayLen, anchor.y + ry * rayLen, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
    // Sweeping fanned ventral rays
    for (let r = 0; r < 5; r += 1) {
      const segIdx = Math.min(n - 2, 1 + r);
      const anchor = ventral[segIdx];
      const rayLen = size * (0.72 - r * 0.06);
      ctx.strokeStyle = r % 2 === 0 ? 'rgba(244, 63, 94, 0.75)' : 'rgba(255, 241, 242, 0.72)';
      ctx.lineWidth = Math.max(1.5, size * 0.055);
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.lineTo(
        anchor.x - normals[segIdx].x * rayLen - tangents[segIdx].x * size * 0.25,
        anchor.y - normals[segIdx].y * rayLen - tangents[segIdx].y * size * 0.25,
      );
      ctx.stroke();
    }
    ctx.restore();
  } else if (species.kind === 'angelfish' || species.kind === 'moorish-idol') {
    // Sweeping vertical dorsal & anal crown filaments (soft trailing motion)
    const trail = Math.sin(phase * 0.55) * size * 0.055;
    const crownColor = species.kind === 'angelfish' ? `${species.primaryColor}dd` : 'rgba(248, 250, 252, 0.92)';
    ctx.fillStyle = crownColor;
    // Upper tall streamer
    ctx.beginPath();
    ctx.moveTo(dorsal[1].x, dorsal[1].y);
    ctx.quadraticCurveTo(
      dorsal[2].x + normals[2].x * size * 1.18 - tangents[2].x * size * 0.3,
      dorsal[2].y + normals[2].y * size * 1.18 - tangents[2].y * size * 0.3,
      tail.x + tailN.x * (size * (species.kind === 'moorish-idol' ? 1.45 : 1.05) + trail) - tailT.x * size * 0.5,
      tail.y + tailN.y * (size * (species.kind === 'moorish-idol' ? 1.45 : 1.05) + trail) - tailT.y * size * 0.5,
    );
    ctx.lineTo(dorsal[n - 2].x, dorsal[n - 2].y);
    ctx.closePath();
    ctx.fill();

    // Lower sweeping anal fin
    ctx.beginPath();
    ctx.moveTo(ventral[2].x, ventral[2].y);
    ctx.quadraticCurveTo(
      ventral[3].x - normals[3].x * size * 0.98 - tangents[3].x * size * 0.22,
      ventral[3].y - normals[3].y * size * 0.98 - tangents[3].y * size * 0.22,
      tail.x - tailN.x * (size * 0.92 - trail * 0.6) - tailT.x * size * 0.3,
      tail.y - tailN.y * (size * 0.92 - trail * 0.6) - tailT.y * size * 0.3,
    );
    ctx.lineTo(ventral[n - 2].x, ventral[n - 2].y);
    ctx.closePath();
    ctx.fill();
  } else if (species.kind === 'betta') {
    // Luxurious flowing multi-layer halfmoon silk veil fins
    const silkGrad = ctx.createLinearGradient(
      spine[2].x,
      spine[2].y,
      tail.x - tailT.x * size * 1.2,
      tail.y - tailT.y * size * 1.2,
    );
    silkGrad.addColorStop(0, `${species.primaryColor}dd`);
    silkGrad.addColorStop(0.55, `${species.secondaryColor}cc`);
    silkGrad.addColorStop(1, `${species.accentColor}aa`);

    const r1 = Math.sin(phase * 0.6) * size * 0.06;
    const r2 = Math.cos(phase * 0.55) * size * 0.06;
    ctx.fillStyle = silkGrad;
    ctx.shadowColor = species.secondaryColor;
    ctx.shadowBlur = 12;

    // Flowing upper veil
    ctx.beginPath();
    ctx.moveTo(dorsal[2].x, dorsal[2].y);
    ctx.bezierCurveTo(
      dorsal[4].x + normals[4].x * size * 0.95,
      dorsal[4].y + normals[4].y * size * 0.95,
      tail.x + tailN.x * (size * 0.9 + r1) - tailT.x * size * 0.35,
      tail.y + tailN.y * (size * 0.9 + r1) - tailT.y * size * 0.35,
      tail.x,
      tail.y,
    );
    ctx.closePath();
    ctx.fill();

    // Flowing lower veil
    ctx.beginPath();
    ctx.moveTo(ventral[3].x, ventral[3].y);
    ctx.bezierCurveTo(
      ventral[5].x - normals[5].x * size * 0.92,
      ventral[5].y - normals[5].y * size * 0.92,
      tail.x - tailN.x * (size * 0.95 + r2) - tailT.x * size * 0.4,
      tail.y - tailN.y * (size * 0.95 + r2) - tailT.y * size * 0.4,
      tail.x,
      tail.y,
    );
    ctx.closePath();
    ctx.fill();

    // Giant translucent halfmoon caudal fan
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.bezierCurveTo(
      tail.x - tailT.x * size * 0.72 + tailN.x * (size * 1.05 + r1),
      tail.y - tailT.y * size * 0.72 + tailN.y * (size * 1.05 + r1),
      tail.x - tailT.x * size * 1.15 + tailN.x * (size * 0.45 + r2),
      tail.y - tailT.y * size * 1.15 + tailN.y * (size * 0.45 + r2),
      tail.x - tailT.x * size * 1.05 + tailN.x * r1 * 0.5,
      tail.y - tailT.y * size * 1.05 + tailN.y * r1 * 0.5,
    );
    ctx.bezierCurveTo(
      tail.x - tailT.x * size * 1.15 - tailN.x * (size * 0.45 - r2),
      tail.y - tailT.y * size * 1.15 - tailN.y * (size * 0.45 - r2),
      tail.x - tailT.x * size * 0.72 - tailN.x * (size * 1.05 - r1),
      tail.y - tailT.y * size * 0.72 - tailN.y * (size * 1.05 - r1),
      tail.x,
      tail.y,
    );
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // --- Caudal Tail Fin (for non-betta articulated fish: realistic 3D lateral perspective sweep) ---
  if (species.kind !== 'betta') {
    const tailSweep = Math.cos(phase - n * 0.45);
    const tailLen = (species.kind === 'koi' ? size * 0.74 : size * 0.56) * (0.86 + 0.14 * tailSweep);
    const tailSpread = (species.kind === 'koi' ? size * 0.52 : size * 0.4) * (0.94 + 0.06 * tailSweep);
    const tailFlick = Math.sin(phase - n * 0.45) * size * 0.042;
    const tailColor =
      species.kind === 'blue-tang'
        ? species.accentColor
        : species.kind === 'neon-tetra'
          ? `${species.accentColor}cc`
          : species.kind === 'koi'
            ? 'rgba(255, 251, 235, 0.75)'
            : `${species.primaryColor}cc`;

    ctx.fillStyle = tailColor;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.quadraticCurveTo(
      tail.x - tailT.x * tailLen * 0.55 + tailN.x * (tailSpread + tailFlick),
      tail.y - tailT.y * tailLen * 0.55 + tailN.y * (tailSpread + tailFlick),
      tail.x - tailT.x * tailLen + tailN.x * (tailSpread * 0.92 + tailFlick),
      tail.y - tailT.y * tailLen + tailN.y * (tailSpread * 0.92 + tailFlick),
    );
    ctx.lineTo(tail.x - tailT.x * tailLen * 0.58, tail.y - tailT.y * tailLen * 0.58);
    ctx.lineTo(
      tail.x - tailT.x * tailLen - tailN.x * (tailSpread * 0.92 - tailFlick),
      tail.y - tailT.y * tailLen - tailN.y * (tailSpread * 0.92 - tailFlick),
    );
    ctx.quadraticCurveTo(
      tail.x - tailT.x * tailLen * 0.55 - tailN.x * (tailSpread - tailFlick),
      tail.y - tailT.y * tailLen * 0.55 - tailN.y * (tailSpread - tailFlick),
      tail.x,
      tail.y,
    );
    ctx.closePath();
    ctx.fill();

    // Small translucent dorsal fin for standard swimmers
    if (species.kind === 'koi' || species.kind === 'clownfish' || species.kind === 'blue-tang' || species.kind === 'neon-tetra') {
      const dStart = dorsal[Math.min(2, n - 3)];
      const dMid = dorsal[Math.min(4, n - 2)];
      const dEnd = dorsal[Math.min(5, n - 1)];
      ctx.fillStyle = species.kind === 'koi' ? 'rgba(255, 251, 235, 0.65)' : `${species.primaryColor}aa`;
      ctx.beginPath();
      ctx.moveTo(dStart.x, dStart.y);
      ctx.quadraticCurveTo(
        dMid.x + normals[Math.min(4, n - 2)].x * size * 0.34,
        dMid.y + normals[Math.min(4, n - 2)].y * size * 0.34,
        dEnd.x,
        dEnd.y,
      );
      ctx.closePath();
      ctx.fill();
    }
  }

  // --- Articulated Curved Main Body ---
  traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * 0.24);
  const bGrad = ctx.createLinearGradient(dorsal[2].x, dorsal[2].y, ventral[2].x, ventral[2].y);
  bGrad.addColorStop(0, species.primaryColor);
  bGrad.addColorStop(0.65, species.kind === 'koi' ? species.primaryColor : species.secondaryColor);
  bGrad.addColorStop(1, species.secondaryColor);
  ctx.fillStyle = bGrad;
  ctx.fill();

  // Clip anatomical stripes/spots strictly inside the curved body silhouette!
  ctx.save();
  ctx.clip();

  if (species.kind === 'clownfish') {
    // Authentic white bands with crisp obsidian outline
    [2, 5].forEach((idx) => {
      if (idx >= n) return;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = size * 0.26;
      ctx.beginPath();
      ctx.moveTo(dorsal[idx].x, dorsal[idx].y);
      ctx.lineTo(ventral[idx].x, ventral[idx].y);
      ctx.stroke();

      ctx.strokeStyle = '#fff7ed';
      ctx.lineWidth = size * 0.17;
      ctx.beginPath();
      ctx.moveTo(dorsal[idx].x, dorsal[idx].y);
      ctx.lineTo(ventral[idx].x, ventral[idx].y);
      ctx.stroke();
    });
  } else if (species.kind === 'koi') {
    // Kohaku crimson & warm gold organic patches pinned along spine
    ctx.fillStyle = species.accentColor;
    [1, 4, 7].forEach((idx, k) => {
      if (idx >= n) return;
      ctx.beginPath();
      ctx.ellipse(
        spine[idx].x + normals[idx].x * size * 0.08,
        spine[idx].y + normals[idx].y * size * 0.08,
        size * (0.28 - k * 0.04),
        size * 0.2,
        0.2,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    });
    ctx.fillStyle = species.secondaryColor;
    if (spine[3]) {
      ctx.beginPath();
      ctx.arc(spine[3].x - normals[3].x * size * 0.05, spine[3].y - normals[3].y * size * 0.05, size * 0.18, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (species.kind === 'neon-tetra') {
    // Bioluminescent ruby tail lower half + glowing electric cyan lateral neon stripe
    ctx.fillStyle = species.accentColor;
    ctx.beginPath();
    ctx.arc(spine[n - 2].x, spine[n - 2].y, size * 0.44, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#67e8f9';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 10;
    ctx.lineWidth = Math.max(2, size * 0.14);
    ctx.beginPath();
    for (let i = 0; i < n - 1; i += 1) {
      const lx = spine[i].x + normals[i].x * size * 0.08;
      const ly = spine[i].y + normals[i].y * size * 0.08;
      if (i === 0) ctx.moveTo(lx, ly);
      else ctx.lineTo(lx, ly);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  } else if (species.kind === 'blue-tang') {
    // Royal palette obsidian swoosh along upper flank
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = size * 0.24;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 1; i < n - 1; i += 1) {
      const sx = spine[i].x + normals[i].x * size * 0.14;
      const sy = spine[i].y + normals[i].y * size * 0.14;
      if (i === 1) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  } else if (species.kind === 'angelfish' || species.kind === 'moorish-idol') {
    // High-contrast vertical obsidian bars + saffron/cyan accent
    [1, 4].forEach((idx) => {
      if (idx >= n) return;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = size * 0.24;
      ctx.beginPath();
      ctx.moveTo(dorsal[idx].x, dorsal[idx].y);
      ctx.lineTo(ventral[idx].x, ventral[idx].y);
      ctx.stroke();
    });
    if (species.kind === 'moorish-idol' && spine[3]) {
      ctx.strokeStyle = species.accentColor;
      ctx.lineWidth = size * 0.18;
      ctx.beginPath();
      ctx.moveTo(dorsal[3].x, dorsal[3].y);
      ctx.lineTo(ventral[3].x, ventral[3].y);
      ctx.stroke();
    }
  } else if (species.kind === 'lionfish') {
    // Bold crimson/ivory zebra striping
    for (let i = 1; i < n - 1; i += 1) {
      ctx.strokeStyle = i % 2 === 0 ? species.secondaryColor : '#881337';
      ctx.lineWidth = size * 0.14;
      ctx.beginPath();
      ctx.moveTo(dorsal[i].x, dorsal[i].y);
      ctx.lineTo(ventral[i].x, ventral[i].y);
      ctx.stroke();
    }
  }

  // Subtle wet iridescent dorsal specular sheen across ALL spine fish
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = Math.max(1.2, size * 0.08);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < Math.min(n - 2, 5); i += 1) {
    const sx = spine[i].x + normals[i].x * size * heightMult * 0.45;
    const sy = spine[i].y + normals[i].y * size * heightMult * 0.45;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();
  ctx.restore();

  // Translucent gently sculling pectoral fin on foreground side
  const pecIdx = Math.min(2, n - 2);
  const pSwing = Math.sin(phase * 0.85) * size * 0.042;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.beginPath();
  ctx.moveTo(spine[pecIdx].x, spine[pecIdx].y);
  ctx.quadraticCurveTo(
    spine[pecIdx].x - tangents[pecIdx].x * size * 0.25 - normals[pecIdx].x * (size * 0.34 + pSwing),
    spine[pecIdx].y - tangents[pecIdx].y * size * 0.25 - normals[pecIdx].y * (size * 0.34 + pSwing),
    spine[pecIdx].x - tangents[pecIdx].x * size * 0.38 - normals[pecIdx].x * size * 0.08,
    spine[pecIdx].y - tangents[pecIdx].y * size * 0.38 - normals[pecIdx].y * size * 0.08,
  );
  ctx.closePath();
  ctx.fill();

  // Eye on upper-head side
  const eyeX = spine[0].x + tangents[0].x * size * 0.04 + normals[0].x * size * heightMult * 0.25;
  const eyeY = spine[0].y + tangents[0].y * size * 0.04 + normals[0].y * size * heightMult * 0.25;
  drawRealisticEye(ctx, eyeX, eyeY, Math.max(1.8, size * 0.11), scaredLevel);

  ctx.restore();
}

/** Draws animated procedural caustics web over the coral seabed at a steady natural ocean pace. */
export function drawUnderwaterCaustics(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  timeSec: number,
  lightMode: boolean,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.lineWidth = 1.6;
  const baseY = h * 0.87;
  for (let band = 0; band < 4; band += 1) {
    ctx.beginPath();
    for (let x = 0; x <= w; x += 22) {
      const y =
        baseY +
        band * 15 +
        Math.sin(x * 0.016 + timeSec * 1.05 + band * 1.7) * 8.5 +
        Math.cos(x * 0.031 - timeSec * 0.72 + band) * 4.5;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = lightMode
      ? `rgba(224, 242, 254, ${0.22 - band * 0.035})`
      : `rgba(56, 189, 248, ${0.18 - band * 0.03})`;
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws a glowing bioluminescent sea anemone colony swaying gently in steady ocean current. */
export function drawGlowingAnemone(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  timeSec: number,
  hueColor: string,
  tipColor: string,
): void {
  ctx.save();
  const count = 11;
  for (let i = 0; i < count; i += 1) {
    const spread = (i / (count - 1) - 0.5) * 1.45;
    const sway = Math.sin(timeSec * 1.35 + i * 0.7 + cx * 0.02) * 8.5 * scale;
    const h = (26 + Math.sin(i * 1.3) * 8) * scale;
    const baseX = cx + spread * 18 * scale;
    const tipX = baseX + spread * 24 * scale + sway;
    const tipY = cy - h;

    ctx.strokeStyle = hueColor;
    ctx.lineWidth = Math.max(2.2, 4.2 * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, cy);
    ctx.quadraticCurveTo(baseX + sway * 0.4, cy - h * 0.55, tipX, tipY);
    ctx.stroke();

    // Glowing anemone bulb tip
    ctx.fillStyle = tipColor;
    ctx.shadowColor = tipColor;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 3.2 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

/** Draws a rich parallax foreground coral reef cave shelter. */
export function drawCoralShelter(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  flip: number,
  lightMode: boolean,
  timeSec: number,
): void {
  ctx.save();
  const rockGrad = ctx.createLinearGradient(cx - width, cy - 55, cx + width, cy + 50);
  rockGrad.addColorStop(0, lightMode ? '#475569' : '#1e3a52');
  rockGrad.addColorStop(0.6, lightMode ? '#1e293b' : '#0d2033');
  rockGrad.addColorStop(1, '#050d17');
  ctx.fillStyle = rockGrad;

  ctx.beginPath();
  ctx.moveTo(cx - width * flip, cy + 54);
  ctx.quadraticCurveTo(cx - width * 0.54 * flip, cy - 76, cx + width * 0.14 * flip, cy - 34);
  ctx.quadraticCurveTo(cx + width * 0.72 * flip, cy - 64, cx + width * flip, cy + 54);
  ctx.closePath();
  ctx.fill();

  // Cave interior dark hollow
  ctx.fillStyle = 'rgba(2, 6, 15, 0.75)';
  ctx.beginPath();
  ctx.ellipse(cx + width * 0.18 * flip, cy + 8, width * 0.28, 22, 0, Math.PI, 0);
  ctx.fill();

  // Rim highlight from top light rays
  ctx.strokeStyle = lightMode ? 'rgba(224, 242, 254, 0.25)' : 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - width * 0.65 * flip, cy - 22);
  ctx.quadraticCurveTo(cx - width * 0.35 * flip, cy - 58, cx + width * 0.12 * flip, cy - 34);
  ctx.stroke();

  // Bioluminescent anemone perched on the cave rim
  drawGlowingAnemone(
    ctx,
    cx - width * 0.16 * flip,
    cy - 22,
    0.85,
    timeSec,
    flip > 0 ? 'rgba(244, 114, 182, 0.78)' : 'rgba(56, 189, 248, 0.75)',
    flip > 0 ? '#f9a8d4' : '#7dd3fc',
  );
  ctx.restore();
}
