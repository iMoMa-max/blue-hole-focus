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

export interface SpineContour {
  dorsal: SpineNode[];
  ventral: SpineNode[];
  normals: SpineNode[];
  tangents: SpineNode[];
}

/** Computes dorsal (always pointing upward in water) and ventral contour points along a curved spine. */
export function buildSpineContour(
  spine: SpineNode[],
  facing: number,
  radiusFn: (t: number) => number,
  ventralScale = 1,
): SpineContour {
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
    ventral.push({ x: spine[i].x - dx * r * ventralScale, y: spine[i].y - dy * r * ventralScale });
  }

  return { dorsal, ventral, normals, tangents };
}

/** Traces a closed smooth organic polygon around dorsal & ventral spline rails with rounded nose. */
export function traceSpineBodyPath(
  ctx: CanvasRenderingContext2D,
  spine: SpineNode[],
  dorsal: SpineNode[],
  ventral: SpineNode[],
  tangents: SpineNode[],
  noseExtend: number,
  noseOffsetNormal?: SpineNode,
  noseOffsetAmt = 0,
): void {
  const n = spine.length;
  const noseX =
    spine[0].x + tangents[0].x * noseExtend + (noseOffsetNormal ? noseOffsetNormal.x * noseOffsetAmt : 0);
  const noseY =
    spine[0].y + tangents[0].y * noseExtend + (noseOffsetNormal ? noseOffsetNormal.y * noseOffsetAmt : 0);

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

/** Multi-layer anatomical eye with orbital shadow rim, radial iris depth, pupil & dual catchlights. */
export function drawRealisticEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  scaredLevel: number,
  irisColor = '#fef08a',
  slitPupil = false,
): void {
  const eyeR = Math.max(1.4, r * (1 + scaredLevel * 0.22));

  // Subtle dark orbital socket ring for 3D depth
  ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
  ctx.beginPath();
  ctx.arc(x, y, eyeR * 1.18, 0, Math.PI * 2);
  ctx.fill();

  // Radial iris sheen
  const irisGrad = ctx.createRadialGradient(
    x - eyeR * 0.22,
    y - eyeR * 0.25,
    eyeR * 0.1,
    x,
    y,
    eyeR,
  );
  irisGrad.addColorStop(0, '#ffffff');
  irisGrad.addColorStop(0.28, irisColor);
  irisGrad.addColorStop(1, 'rgba(15, 23, 42, 0.85)');
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(x, y, eyeR, 0, Math.PI * 2);
  ctx.fill();

  // Deep glossy pupil
  ctx.fillStyle = '#020617';
  ctx.beginPath();
  if (slitPupil) {
    ctx.ellipse(x, y, eyeR * 0.68, eyeR * 0.28, 0, 0, Math.PI * 2);
  } else {
    ctx.arc(x, y, eyeR * (scaredLevel > 0.5 ? 0.5 : 0.62), 0, Math.PI * 2);
  }
  ctx.fill();

  // Primary bright catchlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.beginPath();
  ctx.arc(x - eyeR * 0.28, y - eyeR * 0.28, Math.max(0.7, eyeR * 0.27), 0, Math.PI * 2);
  ctx.fill();

  // Secondary subtle underwater bounce glint
  if (eyeR > 2.2) {
    ctx.fillStyle = 'rgba(186, 230, 253, 0.65)';
    ctx.beginPath();
    ctx.arc(x + eyeR * 0.24, y + eyeR * 0.24, Math.max(0.45, eyeR * 0.13), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draws delicate radial fin rays inside a caudal/dorsal/pectoral fin for realistic membrane texture. */
export function drawFinRays(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  tips: SpineNode[],
  color = 'rgba(255, 255, 255, 0.26)',
  lineWidth = 0.85,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < tips.length; i += 1) {
    ctx.moveTo(originX, originY);
    ctx.lineTo(tips[i].x, tips[i].y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Draws a subtle anatomical operculum (gill plate) curve + soft shadow near head segment. */
export function drawGillOperculum(
  ctx: CanvasRenderingContext2D,
  spine: SpineNode[],
  normals: SpineNode[],
  tangents: SpineNode[],
  size: number,
  heightMult: number,
  alpha = 0.34,
): void {
  const idx = Math.min(1, spine.length - 1);
  const gx = spine[idx].x - tangents[idx].x * size * 0.08;
  const gy = spine[idx].y - tangents[idx].y * size * 0.08;
  const topX = gx + normals[idx].x * size * heightMult * 0.42;
  const topY = gy + normals[idx].y * size * heightMult * 0.42;
  const midX = gx - tangents[idx].x * size * 0.14;
  const midY = gy - tangents[idx].y * size * 0.14;
  const botX = gx - normals[idx].x * size * heightMult * 0.46;
  const botY = gy - normals[idx].y * size * heightMult * 0.46;

  ctx.save();
  ctx.strokeStyle = `rgba(2, 6, 23, ${alpha})`;
  ctx.lineWidth = Math.max(1, size * 0.048);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(topX, topY);
  ctx.quadraticCurveTo(midX, midY, botX, botY);
  ctx.stroke();

  // Subtle pearlescent highlight rim right in front of gill edge
  ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.55).toFixed(2)})`;
  ctx.lineWidth = Math.max(0.7, size * 0.025);
  ctx.beginPath();
  ctx.moveTo(topX + tangents[idx].x * 1.4, topY + tangents[idx].y * 1.4);
  ctx.quadraticCurveTo(midX + tangents[idx].x * 1.6, midY + tangents[idx].y * 1.6, botX + tangents[idx].x * 1.4, botY + tangents[idx].y * 1.4);
  ctx.stroke();
  ctx.restore();
}

/** Draws subtle overlapping scale sheen arcs + lateral line + dorsal wet highlight inside clipped body. */
export function drawScaleIridescence(
  ctx: CanvasRenderingContext2D,
  spine: SpineNode[],
  normals: SpineNode[],
  tangents: SpineNode[],
  size: number,
  heightMult: number,
  sheen = 0.7,
): void {
  const n = spine.length;
  if (sheen <= 0.05 || n < 4) return;

  ctx.save();
  // Subtle overlapping scale texture dots/arcs for larger fish
  if (size >= 16) {
    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.12 * sheen).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.65, size * 0.022);
    const scaleR = Math.max(2.1, size * 0.088);
    for (let i = 1; i < n - 1; i += 1) {
      const base = spine[i];
      const ang = Math.atan2(-tangents[i].y, -tangents[i].x);
      for (let row = -1; row <= 1; row += 1) {
        const sx = base.x + normals[i].x * row * size * heightMult * 0.28;
        const sy = base.y + normals[i].y * row * size * heightMult * 0.28;
        ctx.beginPath();
        ctx.arc(sx, sy, scaleR, ang - 0.85, ang + 0.85);
        ctx.stroke();
      }
    }
  }

  // Delicate biological lateral line curve
  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.16 * sheen).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.7, size * 0.024);
  ctx.beginPath();
  for (let i = 1; i < n - 1; i += 1) {
    const lx = spine[i].x + normals[i].x * size * heightMult * 0.14;
    const ly = spine[i].y + normals[i].y * size * heightMult * 0.14;
    if (i === 1) ctx.moveTo(lx, ly);
    else ctx.lineTo(lx, ly);
  }
  ctx.stroke();

  // Wet underwater dorsal specular ridge
  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.34 * sheen).toFixed(3)})`;
  ctx.lineWidth = Math.max(1.1, size * 0.075);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < Math.min(n - 2, 6); i += 1) {
    const sx = spine[i].x + normals[i].x * size * heightMult * 0.44;
    const sy = spine[i].y + normals[i].y * size * heightMult * 0.44;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Clipped realistic species pattern layer drawn strictly inside any articulated spine silhouette.
 */
export function drawSpeciesPattern(
  ctx: CanvasRenderingContext2D,
  species: FishSpecies,
  spine: SpineNode[],
  contour: SpineContour,
  size: number,
  heightMult: number,
): void {
  const { dorsal, ventral, normals, tangents } = contour;
  const n = spine.length;
  const pattern = species.traits?.pattern;
  if (!pattern || pattern === 'none') return;

  ctx.save();
  if (pattern === 'clown-bars') {
    const barIndices = [Math.min(2, n - 2), Math.min(5, n - 1)];
    barIndices.forEach((idx) => {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = size * 0.25;
      ctx.beginPath();
      ctx.moveTo(dorsal[idx].x, dorsal[idx].y);
      ctx.lineTo(ventral[idx].x, ventral[idx].y);
      ctx.stroke();

      ctx.strokeStyle = '#fff7ed';
      ctx.lineWidth = size * 0.16;
      ctx.beginPath();
      ctx.moveTo(dorsal[idx].x, dorsal[idx].y);
      ctx.lineTo(ventral[idx].x, ventral[idx].y);
      ctx.stroke();
    });
  } else if (pattern === 'bars') {
    const step = n >= 10 ? 2 : 1;
    for (let i = 1; i < n - 1; i += step) {
      if (i % 2 === 0 && n < 10) continue;
      ctx.strokeStyle = species.accentColor === '#f8fafc' ? '#0f172a' : species.accentColor;
      ctx.globalAlpha = species.kind === 'moorish-idol' ? 0.94 : 0.72;
      ctx.lineWidth = size * (species.kind === 'moorish-idol' ? 0.24 : 0.13);
      ctx.beginPath();
      ctx.moveTo(dorsal[i].x, dorsal[i].y);
      ctx.lineTo(ventral[i].x, ventral[i].y);
      ctx.stroke();
    }
    if (species.kind === 'moorish-idol' && spine[3]) {
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = species.accentColor;
      ctx.lineWidth = size * 0.18;
      ctx.beginPath();
      ctx.moveTo(dorsal[3].x, dorsal[3].y);
      ctx.lineTo(ventral[3].x, ventral[3].y);
      ctx.stroke();
    }
  } else if (pattern === 'zebra') {
    for (let i = 1; i < n - 1; i += 1) {
      ctx.strokeStyle = i % 2 === 0 ? species.secondaryColor : '#881337';
      ctx.lineWidth = size * 0.13;
      ctx.beginPath();
      ctx.moveTo(dorsal[i].x, dorsal[i].y);
      ctx.lineTo(ventral[i].x, ventral[i].y);
      ctx.stroke();
    }
  } else if (pattern === 'stripes') {
    const stripeOffsets = species.kind === 'angelfish' ? [-0.26, -0.08, 0.1, 0.28] : [0.06, -0.16];
    stripeOffsets.forEach((off, idx) => {
      ctx.strokeStyle = idx % 2 === 0 ? species.accentColor : species.secondaryColor;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = Math.max(1.2, size * (species.kind === 'angelfish' ? 0.055 : 0.11));
      ctx.beginPath();
      for (let i = 0; i < n - 1; i += 1) {
        const px = spine[i].x + normals[i].x * size * heightMult * off;
        const py = spine[i].y + normals[i].y * size * heightMult * off;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    });
  } else if (pattern === 'neon-stripe') {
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
      const lx = spine[i].x + normals[i].x * size * 0.09;
      const ly = spine[i].y + normals[i].y * size * 0.09;
      if (i === 0) ctx.moveTo(lx, ly);
      else ctx.lineTo(lx, ly);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  } else if (pattern === 'tang-swoosh') {
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = size * 0.24;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 1; i < n - 1; i += 1) {
      const sx = spine[i].x + normals[i].x * size * 0.15;
      const sy = spine[i].y + normals[i].y * size * 0.15;
      if (i === 1) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  } else if (pattern === 'bicolor') {
    const midIdx = Math.floor(n * 0.48);
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(dorsal[midIdx].x, dorsal[midIdx].y);
    for (let i = midIdx; i < n; i += 1) ctx.lineTo(dorsal[i].x, dorsal[i].y);
    for (let i = n - 1; i >= midIdx; i -= 1) ctx.lineTo(ventral[i].x, ventral[i].y);
    ctx.closePath();
    ctx.fill();
  } else if (pattern === 'eye-mask' || pattern === 'chevron') {
    // Crisp dark eye-mask bar
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = size * 0.19;
    ctx.beginPath();
    ctx.moveTo(dorsal[0].x + tangents[0].x * size * 0.08, dorsal[0].y + tangents[0].y * size * 0.08);
    ctx.lineTo(ventral[1].x, ventral[1].y);
    ctx.stroke();

    if (pattern === 'chevron') {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.46)';
      ctx.lineWidth = Math.max(1.1, size * 0.045);
      for (let i = 2; i < n - 1; i += 1) {
        ctx.beginPath();
        ctx.moveTo(dorsal[i].x, dorsal[i].y);
        ctx.lineTo(spine[Math.min(n - 1, i + 1)].x, spine[Math.min(n - 1, i + 1)].y);
        ctx.lineTo(ventral[i].x, ventral[i].y);
        ctx.stroke();
      }
      // Classic false eyespot near rear dorsal to confuse predators
      const spotIdx = Math.max(2, n - 3);
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(
        spine[spotIdx].x + normals[spotIdx].x * size * heightMult * 0.35,
        spine[spotIdx].y + normals[spotIdx].y * size * heightMult * 0.35,
        size * 0.11,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else if (pattern === 'picasso') {
    // Geometric Picasso triggerfish blocks
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(dorsal[1].x, dorsal[1].y);
    ctx.lineTo(dorsal[3].x, dorsal[3].y);
    ctx.lineTo(spine[4].x, spine[4].y);
    ctx.lineTo(spine[1].x, spine[1].y);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = species.accentColor;
    ctx.lineWidth = size * 0.11;
    ctx.beginPath();
    ctx.moveTo(spine[2].x, spine[2].y);
    ctx.lineTo(ventral[4].x, ventral[4].y);
    ctx.moveTo(dorsal[4].x, dorsal[4].y);
    ctx.lineTo(ventral[6 % n].x, ventral[6 % n].y);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(spine[Math.min(4, n - 2)].x, spine[Math.min(4, n - 2)].y + normals[3].y * -size * 0.12, size * 0.22, size * 0.12, 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (pattern === 'mandarin') {
    // Psychedelic electric-blue & neon-orange swirling labyrinth stripes
    for (let i = 1; i < n - 1; i += 1) {
      ctx.strokeStyle = i % 2 === 0 ? species.secondaryColor : species.accentColor;
      ctx.lineWidth = size * 0.12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(dorsal[i].x, dorsal[i].y);
      ctx.quadraticCurveTo(
        spine[i].x + tangents[i].x * size * 0.18,
        spine[i].y + tangents[i].y * size * 0.18,
        ventral[i].x,
        ventral[i].y,
      );
      ctx.stroke();
    }
  } else if (pattern === 'spots' || pattern === 'leopard' || pattern === 'polka-whale') {
    const isWhaleShark = pattern === 'polka-whale';
    ctx.fillStyle = isWhaleShark ? 'rgba(224, 242, 254, 0.85)' : species.accentColor;
    const step = isWhaleShark ? 1 : 1;
    for (let i = 1; i < n - 1; i += step) {
      const rows = isWhaleShark ? [-0.08, 0.12, 0.3] : [-0.14, 0.1, 0.3];
      for (let r = 0; r < rows.length; r += 1) {
        const px = spine[i].x + normals[i].x * size * heightMult * rows[r] + (r % 2 === 0 ? tangents[i].x * size * 0.05 : 0);
        const py = spine[i].y + normals[i].y * size * heightMult * rows[r] + (r % 2 === 0 ? tangents[i].y * size * 0.05 : 0);
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.2, size * (isWhaleShark ? 0.036 : 0.055)), 0, Math.PI * 2);
        ctx.fill();
      }
      if (isWhaleShark && i % 2 === 0) {
        // Pale vertical whale-shark checkerboard lines
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.34)';
        ctx.lineWidth = Math.max(0.9, size * 0.025);
        ctx.beginPath();
        ctx.moveTo(dorsal[i].x, dorsal[i].y);
        ctx.lineTo(spine[i].x, spine[i].y);
        ctx.stroke();
      }
    }
  } else if (pattern === 'tiger') {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.62)';
    ctx.lineWidth = Math.max(1.4, size * 0.075);
    ctx.lineCap = 'round';
    for (let i = 2; i < n - 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(dorsal[i].x, dorsal[i].y);
      ctx.quadraticCurveTo(
        spine[i].x + tangents[i].x * size * 0.08,
        spine[i].y + tangents[i].y * size * 0.08,
        spine[i].x - normals[i].x * size * heightMult * 0.18,
        spine[i].y - normals[i].y * size * heightMult * 0.18,
      );
      ctx.stroke();
    }
  } else if (pattern === 'patches') {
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
  } else if (pattern === 'koi-tancho') {
    // Iconic singular crimson circle on pure white head
    ctx.fillStyle = species.accentColor;
    ctx.beginPath();
    ctx.arc(
      spine[0].x + normals[0].x * size * 0.12 + tangents[0].x * size * 0.04,
      spine[0].y + normals[0].y * size * 0.12 + tangents[0].y * size * 0.04,
      size * 0.17,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  } else if (pattern === 'marbled') {
    ctx.fillStyle = `${species.secondaryColor}66`;
    for (let i = 1; i < n - 1; i += 2) {
      ctx.beginPath();
      ctx.ellipse(
        spine[i].x + normals[i].x * size * heightMult * 0.15,
        spine[i].y + normals[i].y * size * heightMult * 0.15,
        size * 0.18,
        size * 0.1,
        0.35,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  } else if (pattern === 'glow-dots') {
    ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
    for (let i = 2; i < n - 2; i += 2) {
      ctx.beginPath();
      ctx.arc(
        spine[i].x + normals[i].x * size * heightMult * 0.24,
        spine[i].y + normals[i].y * size * heightMult * 0.24,
        Math.max(1.2, size * 0.028),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  } else if (pattern === 'saddle-orca') {
    // Iconic crisp snow-white belly + sweeping flank blaze + pale grey saddle + white eye patch
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(ventral[0].x + tangents[0].x * size * 0.28, ventral[0].y + tangents[0].y * size * 0.28);
    for (let i = 0; i < Math.min(n - 2, 9); i += 1) {
      ctx.lineTo(ventral[i].x, ventral[i].y);
    }
    const blazeIdx = Math.min(n - 3, 7);
    ctx.quadraticCurveTo(
      spine[blazeIdx].x + normals[blazeIdx].x * size * 0.14,
      spine[blazeIdx].y + normals[blazeIdx].y * size * 0.14,
      spine[Math.min(n - 4, 5)].x - normals[5].x * size * 0.06,
      spine[Math.min(n - 4, 5)].y - normals[5].y * size * 0.06,
    );
    ctx.lineTo(spine[0].x + tangents[0].x * size * 0.14 - normals[0].x * size * 0.08, spine[0].y + tangents[0].y * size * 0.14 - normals[0].y * size * 0.08);
    ctx.closePath();
    ctx.fill();

    // Pale grey dorsal saddle behind dorsal fin
    const sIdx = Math.min(n - 3, 5);
    ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.beginPath();
    ctx.ellipse(
      dorsal[sIdx].x - normals[sIdx].x * size * 0.08,
      dorsal[sIdx].y - normals[sIdx].y * size * 0.08,
      size * 0.22,
      size * 0.1,
      -0.25,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // Iconic snow-white oval eye patch
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(
      spine[1].x + tangents[1].x * size * 0.06 + normals[1].x * size * 0.06,
      spine[1].y + tangents[1].y * size * 0.06 + normals[1].y * size * 0.06,
      size * 0.15,
      size * 0.075,
      -0.18,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}
