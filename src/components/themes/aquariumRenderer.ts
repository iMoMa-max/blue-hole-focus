import { drawExoticCreature } from './aquariumExoticDrawers';
import {
  buildSpineContour,
  Bubble,
  drawFinRays,
  drawGillOperculum,
  drawRealisticEye,
  drawScaleIridescence,
  drawSpeciesPattern,
  FishEntity,
  FoodPellet,
  Shockwave,
  SiltPuff,
  SparkParticle,
  SpineNode,
  traceSpineBodyPath,
} from './aquariumPrimitives';

export type {
  Bubble,
  FishEntity,
  FoodPellet,
  Shockwave,
  SiltPuff,
  SparkParticle,
  SpineNode,
};

/**
 * Computes a frame-rate-independent, biologically natural side-view spine curve.
 * Unlike top-down Verlet chains (which cause unrealistic vertical worm-flopping and
 * turning inversions in a side-view tank), bony fish keep a poised, streamlined torso
 * with subtle 3D lateral tail foreshortening while whales, oarfish, and ribbon eels
 * use bounded, species-accurate undulation.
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
  const isEel = kind === 'ribbon-eel' || kind === 'oarfish';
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
      // Smooth, bounded liquid S-curve for eels & oarfish (never compounds across frames)
      const amp =
        Math.min(segSpacing * 0.78, waveAmp * 1.15) *
        (0.12 + 0.88 * Math.pow(t, 1.35)) *
        fleeBoost;
      verticalOffset = Math.sin(fish.phase * 0.72 - i * 0.52) * amp;
    } else if (isWhale) {
      // Slow, stately vertical fluke wave restricted to rear half of whales & dolphins
      const amp = segSpacing * 0.42 * Math.pow(t, 2.2) * fleeBoost;
      verticalOffset = Math.sin(fish.phase * 0.42 - t * 2.1) * amp;
    } else {
      // Bony fish, tuna, sharks & billfish: poised torso, subtle tail micro-flex + gentle pitch follow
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
  if (kind === 'jellyfish' && fish.species.traits?.headStyle !== 'comb-jelly') {
    const isLionsMane = fish.species.traits?.headStyle === 'lions-mane';
    const tentacleCount = isLionsMane ? 9 : 6;
    const nodesPerTentacle = isLionsMane ? 9 : 8;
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
      const spread = (k / (tentacleCount - 1) - 0.5) * segSpacing * (isLionsMane ? 2.7 : 2.3);
      chain[0].x = fish.x + spread;
      chain[0].y = fish.y + segSpacing * 0.35;
      for (let j = 1; j < chain.length; j += 1) {
        const prev = chain[j - 1];
        const curr = chain[j];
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

/** Renders any of the 100 marine species across 32 anatomical archetypes with realistic detail. */
export function drawArticulatedCreature(
  ctx: CanvasRenderingContext2D,
  fish: FishEntity,
  growthScale: number,
  timeSec: number,
  viewScale: number,
): void {
  const { species, spine, facing, scaredLevel, sizeJitter, depth, phase } = fish;
  const traits = species.traits;
  const headStyle = traits?.headStyle ?? 'default';
  const finStyle = traits?.finStyle ?? 'default';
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

  // Dispatch 15 specialized non-spine / exotic anatomical archetypes first
  if (drawExoticCreature(ctx, fish, size, timeSec, yawSign, turnWidth, smoothPitch)) {
    ctx.restore();
    return;
  }

  // Smooth 3D horizontal perspective foreshortening during direction turns
  if (turnWidth < 0.999) {
    ctx.translate(fish.x, fish.y);
    ctx.scale(turnWidth, 1);
    ctx.translate(-fish.x, -fish.y);
  }

  if (spine.length < 4) {
    ctx.restore();
    return;
  }

  const n = spine.length;

  // =========================================================================
  // 1) RIBBON EEL / MORAY EEL / PELICAN GULPER EEL
  // =========================================================================
  if (species.kind === 'ribbon-eel') {
    const isMoray = headStyle === 'moray';
    const isGulper = headStyle === 'gulper';
    const bodyWidth = isMoray ? 0.28 : isGulper ? 0.16 : 0.22;
    const contour = buildSpineContour(spine, yawSign, (t) => {
      if (isGulper && t < 0.18) return size * (0.34 - t * 0.95);
      return size * bodyWidth * (1 - t * (isGulper ? 0.85 : 0.7));
    });
    const { dorsal, ventral, normals, tangents } = contour;

    // Continuous dorsal ribbon fin crest
    if (!isGulper) {
      ctx.beginPath();
      ctx.moveTo(dorsal[0].x, dorsal[0].y);
      for (let i = 1; i < dorsal.length; i += 1) {
        const wave = Math.sin(phase * 0.85 - i * 0.45) * size * 0.05;
        const finH = size * ((isMoray ? 0.18 : 0.26) - (i / dorsal.length) * 0.12) + wave;
        ctx.lineTo(dorsal[i].x + normals[i].x * finH, dorsal[i].y + normals[i].y * finH);
      }
      for (let i = dorsal.length - 1; i >= 0; i -= 1) {
        ctx.lineTo(dorsal[i].x, dorsal[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = isMoray ? `${species.accentColor}99` : 'rgba(250, 204, 21, 0.78)';
      ctx.fill();
    }

    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * (isGulper ? 0.55 : 0.3));
    const eelGrad = ctx.createLinearGradient(spine[0].x, spine[0].y, spine[n - 1].x, spine[n - 1].y);
    eelGrad.addColorStop(0, species.primaryColor);
    eelGrad.addColorStop(0.55, species.primaryColor);
    eelGrad.addColorStop(1, species.secondaryColor);
    if (traits?.bioluminescent) {
      ctx.shadowColor = species.primaryColor;
      ctx.shadowBlur = 11;
    }
    ctx.fillStyle = eelGrad;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Clipped moray markings
    if (traits?.pattern) {
      ctx.save();
      ctx.clip();
      drawSpeciesPattern(ctx, species, spine, contour, size, bodyWidth);
      ctx.restore();
    }

    // Pelican eel dramatic oversized jaw pouch + glowing rose tail-tip photophore!
    if (isGulper) {
      const head = spine[0];
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(head.x + tangents[0].x * size * 0.55, head.y + tangents[0].y * size * 0.55);
      ctx.quadraticCurveTo(
        head.x + tangents[0].x * size * 0.18 - normals[0].x * size * 0.56,
        head.y + tangents[0].y * size * 0.18 - normals[0].y * size * 0.56,
        spine[2].x - normals[2].x * size * 0.18,
        spine[2].y - normals[2].y * size * 0.18,
      );
      ctx.lineTo(head.x, head.y);
      ctx.closePath();
      ctx.fill();

      const tailEnd = spine[n - 1];
      ctx.shadowColor = '#f43f5e';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(tailEnd.x, tailEnd.y, Math.max(2.5, size * 0.11), 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    const head = spine[0];
    drawRealisticEye(
      ctx,
      head.x + tangents[0].x * size * (isGulper ? 0.34 : 0.1) + normals[0].x * size * 0.08,
      head.y + tangents[0].y * size * (isGulper ? 0.34 : 0.1) + normals[0].y * size * 0.08,
      Math.max(1.8, size * 0.08),
      scaredLevel,
      traits?.eyeColor ?? '#fef08a',
    );
    ctx.restore();
    return;
  }

  // =========================================================================
  // 2) GIANT OARFISH (Mirror-silver dragon ribbon + crimson crown plumes!)
  // =========================================================================
  if (species.kind === 'oarfish') {
    const contour = buildSpineContour(spine, yawSign, (t) => size * 0.24 * (1 - t * 0.74));
    const { dorsal, ventral, normals, tangents } = contour;

    // Flowing blazing crimson dorsal ribbon fin along entire dragon body
    ctx.beginPath();
    ctx.moveTo(dorsal[0].x, dorsal[0].y);
    for (let i = 1; i < dorsal.length; i += 1) {
      const wave = Math.sin(phase * 0.85 - i * 0.42) * size * 0.06;
      const finH = size * (0.28 - (i / dorsal.length) * 0.16) + wave;
      ctx.lineTo(dorsal[i].x + normals[i].x * finH, dorsal[i].y + normals[i].y * finH);
    }
    for (let i = dorsal.length - 1; i >= 0; i -= 1) {
      ctx.lineTo(dorsal[i].x, dorsal[i].y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.84)';
    ctx.fill();

    // Iconic blazing scarlet royal crown plumes atop head!
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = Math.max(1.8, size * 0.068);
    ctx.lineCap = 'round';
    for (let p = 0; p < 4; p += 1) {
      const sway = Math.sin(phase * 0.8 - p * 0.4) * size * 0.08;
      const len = size * (0.72 - p * 0.11);
      ctx.beginPath();
      ctx.moveTo(dorsal[0].x - tangents[0].x * p * size * 0.04, dorsal[0].y - tangents[0].y * p * size * 0.04);
      ctx.quadraticCurveTo(
        dorsal[0].x + normals[0].x * len * 0.65 - tangents[0].x * len * 0.2,
        dorsal[0].y + normals[0].y * len * 0.65 - tangents[0].y * len * 0.2,
        dorsal[0].x + normals[0].x * len - tangents[0].x * (len * 0.55) + sway,
        dorsal[0].y + normals[0].y * len - tangents[0].y * (len * 0.55) + sway,
      );
      ctx.stroke();
    }

    // Mirror-silver iridescent serpent torso
    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * 0.26);
    const oarGrad = ctx.createLinearGradient(dorsal[2].x, dorsal[2].y, ventral[2].x, ventral[2].y);
    oarGrad.addColorStop(0, '#f8fafc');
    oarGrad.addColorStop(0.5, '#cbd5e1');
    oarGrad.addColorStop(1, '#64748b');
    ctx.fillStyle = oarGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    drawScaleIridescence(ctx, spine, normals, tangents, size, 0.24, 1.0);
    ctx.restore();

    drawRealisticEye(
      ctx,
      spine[0].x + tangents[0].x * size * 0.08 + normals[0].x * size * 0.06,
      spine[0].y + tangents[0].y * size * 0.08 + normals[0].y * size * 0.06,
      Math.max(2, size * 0.085),
      scaredLevel,
      '#fef08a',
    );
    ctx.restore();
    return;
  }

  // =========================================================================
  // 3) CETACEAN FAMILY (Blue Whale, Humpback, Orca, Beluga, Narwhal, Dolphin)
  // =========================================================================
  if (species.kind === 'whale') {
    const isOrca = headStyle === 'orca';
    const isHumpback = headStyle === 'humpback';
    const isBeluga = headStyle === 'melon';
    const isNarwhal = headStyle === 'tusk';
    const isDolphin = headStyle === 'dolphin';

    const contour = buildSpineContour(spine, yawSign, (t) => {
      if (isDolphin) {
        if (t < 0.2) return size * (0.14 + Math.sin((t / 0.2) * Math.PI * 0.5) * 0.19);
        return size * 0.33 * Math.pow(1 - (t - 0.2) / 0.86, 1.2);
      }
      if (t < 0.25) return size * (0.28 + Math.sin((t / 0.25) * Math.PI * 0.5) * (isBeluga ? 0.22 : 0.2));
      return size * 0.48 * Math.pow(1 - (t - 0.25) / 0.82, 1.15);
    });
    const { dorsal, ventral, normals, tangents } = contour;

    const tail = spine[n - 1];
    const tailT = tangents[n - 1];
    const tailN = normals[n - 1];

    // Majestic horizontal whale tail flukes
    const flukeSway = Math.sin(phase * 0.42 - 1.9) * size * 0.08;
    ctx.fillStyle = isBeluga ? '#e2e8f0' : species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.quadraticCurveTo(
      tail.x - tailT.x * size * 0.35 + tailN.x * (size * 0.46 + flukeSway),
      tail.y - tailT.y * size * 0.35 + tailN.y * (size * 0.46 + flukeSway),
      tail.x - tailT.x * size * 0.56 + tailN.x * (size * 0.54 + flukeSway),
      tail.y - tailT.y * size * 0.56 + tailN.y * (size * 0.54 + flukeSway),
    );
    ctx.lineTo(tail.x - tailT.x * size * 0.26, tail.y - tailT.y * size * 0.26);
    ctx.quadraticCurveTo(
      tail.x - tailT.x * size * 0.35 - tailN.x * (size * 0.44 - flukeSway),
      tail.y - tailT.y * size * 0.35 - tailN.y * (size * 0.44 - flukeSway),
      tail.x - tailT.x * size * 0.54 - tailN.x * (size * 0.49 - flukeSway),
      tail.y - tailT.y * size * 0.54 - tailN.y * (size * 0.49 - flukeSway),
    );
    ctx.closePath();
    ctx.fill();

    // Tall sword dorsal fin for Orca, falcate dorsal fin for Dolphin
    if (isOrca || isDolphin) {
      const dIdx = Math.min(4, n - 4);
      const dH = isOrca ? size * 0.84 : size * 0.46;
      ctx.fillStyle = isOrca ? '#020617' : species.secondaryColor;
      ctx.beginPath();
      ctx.moveTo(dorsal[dIdx - 1].x, dorsal[dIdx - 1].y);
      ctx.quadraticCurveTo(
        dorsal[dIdx].x - tangents[dIdx].x * size * 0.1 + normals[dIdx].x * dH,
        dorsal[dIdx].y - tangents[dIdx].y * size * 0.1 + normals[dIdx].y * dH,
        dorsal[dIdx + 1].x - tangents[dIdx + 1].x * size * 0.18 + normals[dIdx + 1].x * (dH * 0.45),
        dorsal[dIdx + 1].y - tangents[dIdx + 1].y * size * 0.18 + normals[dIdx + 1].y * (dH * 0.45),
      );
      ctx.lineTo(dorsal[dIdx + 2].x, dorsal[dIdx + 2].y);
      ctx.closePath();
      ctx.fill();
    }

    // Narwhal iconic spiraled ivory unicorn tusk!
    if (isNarwhal) {
      const tuskStartX = spine[0].x + tangents[0].x * size * 0.34;
      const tuskStartY = spine[0].y + tangents[0].y * size * 0.34;
      const tuskEndX = tuskStartX + tangents[0].x * size * 1.15;
      const tuskEndY = tuskStartY + tangents[0].y * size * 1.15;
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = Math.max(2.2, size * 0.07);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tuskStartX, tuskStartY);
      ctx.lineTo(tuskEndX, tuskEndY);
      ctx.stroke();

      // Subtle spiral grooves on ivory tusk
      ctx.strokeStyle = 'rgba(180, 83, 9, 0.42)';
      ctx.lineWidth = 1;
      for (let g = 1; g <= 5; g += 1) {
        const f = g / 6;
        const gx = tuskStartX + (tuskEndX - tuskStartX) * f;
        const gy = tuskStartY + (tuskEndY - tuskStartY) * f;
        ctx.beginPath();
        ctx.moveTo(gx + normals[0].x * size * 0.03, gy + normals[0].y * size * 0.03);
        ctx.lineTo(gx - normals[0].x * size * 0.03 - tangents[0].x * size * 0.05, gy - normals[0].y * size * 0.03 - tangents[0].y * size * 0.05);
        ctx.stroke();
      }
    }

    // Main cetacean body
    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * (isDolphin ? 0.52 : 0.42));
    const whaleGrad = ctx.createLinearGradient(dorsal[2].x, dorsal[2].y, ventral[2].x, ventral[2].y);
    whaleGrad.addColorStop(0, species.primaryColor);
    whaleGrad.addColorStop(0.55, isBeluga ? '#f1f5f9' : species.secondaryColor);
    whaleGrad.addColorStop(1, traits?.bellyColor ?? species.secondaryColor);
    ctx.fillStyle = whaleGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    drawSpeciesPattern(ctx, species, spine, contour, size, isDolphin ? 0.33 : 0.48);
    drawScaleIridescence(ctx, spine, normals, tangents, size, 0.42, 0.45);
    ctx.restore();

    // Beluga bulbous smiling melon forehead
    if (isBeluga) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(
        spine[0].x + tangents[0].x * size * 0.26 + normals[0].x * size * 0.08,
        spine[0].y + tangents[0].y * size * 0.26 + normals[0].y * size * 0.08,
        size * 0.24,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }

    // Ventral throat pleats for Baleen Whales (Blue Whale & Humpback)
    if (!isOrca && !isBeluga && !isNarwhal && !isDolphin) {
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
    }

    // Pectoral flipper (dramatically long white-edged wing for Humpback!)
    const pec = spine[3];
    const pecReach = isHumpback ? 1.15 : isDolphin ? 0.54 : 0.72;
    ctx.fillStyle = isOrca ? '#020617' : isHumpback ? '#e0f2fe' : species.accentColor;
    ctx.beginPath();
    ctx.moveTo(pec.x - normals[3].x * size * 0.2, pec.y - normals[3].y * size * 0.2);
    ctx.quadraticCurveTo(
      pec.x - tangents[3].x * size * 0.14 - normals[3].x * size * pecReach,
      pec.y - tangents[3].y * size * 0.14 - normals[3].y * size * pecReach,
      pec.x - tangents[3].x * size * (isHumpback ? 0.78 : 0.5) - normals[3].x * size * (pecReach * 0.78),
      pec.y - tangents[3].y * size * (isHumpback ? 0.78 : 0.5) - normals[3].y * size * (pecReach * 0.78),
    );
    ctx.quadraticCurveTo(
      pec.x - tangents[3].x * size * 0.34 - normals[3].x * size * 0.2,
      pec.y - tangents[3].y * size * 0.34 - normals[3].y * size * 0.2,
      pec.x - normals[3].x * size * 0.2,
      pec.y - normals[3].y * size * 0.2,
    );
    ctx.fill();

    drawRealisticEye(
      ctx,
      spine[1].x + tangents[1].x * size * 0.18 - normals[1].x * size * 0.03,
      spine[1].y + tangents[1].y * size * 0.18 - normals[1].y * size * 0.03,
      Math.max(2.1, size * 0.048),
      scaredLevel,
      traits?.eyeColor ?? '#bae6fd',
    );
    ctx.restore();
    return;
  }

  // =========================================================================
  // 4) SHARK & SAWFISH FAMILY (Hammerhead, Great White, Whale Shark, Thresher,
  //    Tiger, Blacktip, Leopard, Sawfish)
  // =========================================================================
  if (species.kind === 'shark') {
    const isHammer = headStyle === 'hammer';
    const isGreatWhite = headStyle === 'great-white';
    const isWhaleShark = headStyle === 'whale-shark';
    const isThresher = headStyle === 'thresher';
    const isSaw = headStyle === 'saw';
    const isBlacktip = finStyle === 'blacktip';
    const isWhipTail = finStyle === 'whip-tail' || isThresher;

    const girth = isWhaleShark ? 0.38 : isGreatWhite ? 0.34 : 0.3;
    const contour = buildSpineContour(spine, yawSign, (t) => {
      if (t < 0.22) return size * ((isWhaleShark ? 0.24 : 0.14) + (t / 0.22) * (girth - 0.14));
      return size * girth * Math.pow(1 - (t - 0.22) / 0.85, 1.25);
    });
    const { dorsal, ventral, normals, tangents } = contour;

    const tail = spine[n - 1];
    const tailT = tangents[n - 1];
    const tailN = normals[n - 1];

    // Tall triangular shark dorsal fin
    const dAnchor = spine[3];
    const dNext = spine[5];
    const dHeight = isGreatWhite ? 0.8 : 0.72;
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(dorsal[3].x, dorsal[3].y);
    ctx.quadraticCurveTo(
      dAnchor.x - tangents[3].x * size * 0.14 + normals[3].x * size * dHeight,
      dAnchor.y - tangents[3].y * size * 0.14 + normals[3].y * size * dHeight,
      dNext.x - tangents[5].x * size * 0.16 + normals[5].x * size * 0.14,
      dNext.y - tangents[5].y * size * 0.16 + normals[5].y * size * 0.14,
    );
    ctx.lineTo(dorsal[5].x, dorsal[5].y);
    ctx.closePath();
    ctx.fill();

    if (isBlacktip) {
      // Ink-black dorsal tip accent
      ctx.fillStyle = '#020617';
      ctx.beginPath();
      ctx.arc(
        dAnchor.x - tangents[3].x * size * 0.11 + normals[3].x * size * (dHeight * 0.78),
        dAnchor.y - tangents[3].y * size * 0.11 + normals[3].y * size * (dHeight * 0.78),
        size * 0.11,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }

    // Swept pectoral wing fin
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(ventral[2].x, ventral[2].y);
    ctx.lineTo(
      spine[4].x - tangents[4].x * size * 0.24 - normals[4].x * size * 0.68,
      spine[4].y - tangents[4].y * size * 0.24 - normals[4].y * size * 0.68,
    );
    ctx.lineTo(ventral[4].x, ventral[4].y);
    ctx.closePath();
    ctx.fill();

    // Asymmetric heterocercal tail (extra-long sweeping whip tail for Thresher & Leopard!)
    const sharkSweep = 0.88 + 0.12 * Math.cos(phase * 0.9 - 2.2);
    const upperTailLen = isThresher ? 1.55 : isWhipTail ? 1.15 : 0.64;
    const upperTailRise = isThresher ? 0.78 : isWhipTail ? 0.68 : 0.64;
    ctx.fillStyle = isBlacktip ? '#0f172a' : species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.quadraticCurveTo(
      tail.x - tailT.x * size * (upperTailLen * 0.5) * sharkSweep + tailN.x * size * (upperTailRise * 0.95),
      tail.y - tailT.y * size * (upperTailLen * 0.5) * sharkSweep + tailN.y * size * (upperTailRise * 0.95),
      tail.x - tailT.x * size * upperTailLen * sharkSweep + tailN.x * size * upperTailRise,
      tail.y - tailT.y * size * upperTailLen * sharkSweep + tailN.y * size * upperTailRise,
    );
    ctx.lineTo(tail.x - tailT.x * size * 0.26 * sharkSweep, tail.y - tailT.y * size * 0.26 * sharkSweep);
    ctx.lineTo(
      tail.x - tailT.x * size * 0.44 * sharkSweep - tailN.x * size * 0.34,
      tail.y - tailT.y * size * 0.44 * sharkSweep - tailN.y * size * 0.34,
    );
    ctx.closePath();
    ctx.fill();

    // Sawfish iconic toothed rostrum!
    if (isSaw) {
      const sawBaseX = spine[0].x + tangents[0].x * size * 0.28;
      const sawBaseY = spine[0].y + tangents[0].y * size * 0.28;
      const sawTipX = sawBaseX + tangents[0].x * size * 0.95;
      const sawTipY = sawBaseY + tangents[0].y * size * 0.95;
      ctx.strokeStyle = species.primaryColor;
      ctx.lineWidth = Math.max(3, size * 0.1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sawBaseX, sawBaseY);
      ctx.lineTo(sawTipX, sawTipY);
      ctx.stroke();

      // Symmetrical ivory saw teeth along rostrum
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = Math.max(1.2, size * 0.032);
      for (let st = 1; st <= 6; st += 1) {
        const f = st / 7;
        const px = sawBaseX + (sawTipX - sawBaseX) * f;
        const py = sawBaseY + (sawTipY - sawBaseY) * f;
        ctx.beginPath();
        ctx.moveTo(px + normals[0].x * size * 0.11, py + normals[0].y * size * 0.11);
        ctx.lineTo(px - normals[0].x * size * 0.11, py - normals[0].y * size * 0.11);
        ctx.stroke();
      }
    }

    // Counter-shaded muscular shark body
    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * (isWhaleShark ? 0.24 : 0.38));
    const sharkGrad = ctx.createLinearGradient(dorsal[2].x, dorsal[2].y, ventral[2].x, ventral[2].y);
    sharkGrad.addColorStop(0, species.secondaryColor);
    sharkGrad.addColorStop(isGreatWhite ? 0.52 : 0.56, species.primaryColor);
    sharkGrad.addColorStop(isGreatWhite ? 0.58 : 1, traits?.bellyColor ?? species.accentColor);
    sharkGrad.addColorStop(1, traits?.bellyColor ?? species.accentColor);
    ctx.fillStyle = sharkGrad;
    ctx.fill();

    // Clipped shark patterns (Tiger stripes, Whale Shark starry polka-grid, Leopard spots)
    ctx.save();
    ctx.clip();
    drawSpeciesPattern(ctx, species, spine, contour, size, girth);
    drawScaleIridescence(ctx, spine, normals, tangents, size, girth, traits?.scaleSheen ?? 0.65);
    ctx.restore();

    // Great White crescent toothy jaw hint
    if (isGreatWhite) {
      const mx = spine[0].x + tangents[0].x * size * 0.12 - normals[0].x * size * 0.1;
      const my = spine[0].y + tangents[0].y * size * 0.12 - normals[0].y * size * 0.1;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.8, size * 0.05);
      ctx.beginPath();
      ctx.moveTo(mx + tangents[0].x * size * 0.16, my + tangents[0].y * size * 0.16);
      ctx.quadraticCurveTo(mx, my - normals[0].y * size * 0.08, mx - tangents[0].x * size * 0.14, my - tangents[0].y * size * 0.14);
      ctx.stroke();
    }

    // Hammerhead T-bar cephalofoil
    const noseX = spine[0].x + tangents[0].x * size * 0.32;
    const noseY = spine[0].y + tangents[0].y * size * 0.32;
    if (isHammer) {
      ctx.strokeStyle = species.primaryColor;
      ctx.lineWidth = Math.max(4, size * 0.14);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(noseX + normals[0].x * size * 0.24, noseY + normals[0].y * size * 0.24);
      ctx.lineTo(noseX - normals[0].x * size * 0.2, noseY - normals[0].y * size * 0.2);
      ctx.stroke();
    }

    // 5 authentic gill slits
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.lineWidth = 1.2;
    for (let g = 0; g < 5; g += 1) {
      const gx = spine[1].x - tangents[1].x * (g * size * 0.048);
      const gy = spine[1].y - tangents[1].y * (g * size * 0.048);
      ctx.beginPath();
      ctx.moveTo(gx + normals[1].x * size * 0.08, gy + normals[1].y * size * 0.08);
      ctx.lineTo(gx - normals[1].x * size * 0.1, gy - normals[1].y * size * 0.1);
      ctx.stroke();
    }

    drawRealisticEye(
      ctx,
      isHammer ? noseX + normals[0].x * size * 0.22 : spine[0].x + tangents[0].x * size * 0.16 + normals[0].x * size * 0.07,
      isHammer ? noseY + normals[0].y * size * 0.22 : spine[0].y + tangents[0].y * size * 0.16 + normals[0].y * size * 0.07,
      Math.max(1.8, size * (isThresher ? 0.07 : 0.046)),
      scaredLevel,
      isThresher ? '#0f172a' : '#cbd5e1',
    );
    ctx.restore();
    return;
  }

  // =========================================================================
  // 5) TUNA / MACKEREL / MAHI-MAHI PELAGIC SPEEDSTER FAMILY
  // =========================================================================
  if (species.kind === 'tuna') {
    const isMahi = headStyle === 'hump';
    const hRatio = traits?.bodyHeightRatio ?? 0.36;
    const contour = buildSpineContour(spine, yawSign, (t) => {
      if (isMahi && t < 0.22) return size * (0.34 + (t / 0.22) * 0.06);
      const bell = Math.sin(Math.pow(t, 0.72) * Math.PI);
      return Math.max(size * 0.04, size * hRatio * (0.2 + bell * 0.92) * (1 - t * 0.52));
    });
    const { dorsal, ventral, normals, tangents } = contour;
    const tail = spine[n - 1];
    const tailT = tangents[n - 1];
    const tailN = normals[n - 1];

    // Mahi-Mahi dramatic full-length sail crest OR Tuna sickle dorsal + authentic finlets!
    if (isMahi) {
      ctx.fillStyle = `${species.primaryColor}dd`;
      ctx.beginPath();
      ctx.moveTo(dorsal[0].x, dorsal[0].y);
      for (let i = 0; i < n - 1; i += 1) {
        const crestH = size * (0.32 - (i / n) * 0.18);
        ctx.lineTo(dorsal[i].x + normals[i].x * crestH, dorsal[i].y + normals[i].y * crestH);
      }
      ctx.lineTo(dorsal[n - 1].x, dorsal[n - 1].y);
      ctx.closePath();
      ctx.fill();
    } else {
      // Swept sickle dorsal & anal fins
      ctx.fillStyle = species.accentColor;
      const dStart = dorsal[Math.min(2, n - 4)];
      const dMid = dorsal[Math.min(4, n - 3)];
      ctx.beginPath();
      ctx.moveTo(dStart.x, dStart.y);
      ctx.quadraticCurveTo(
        dMid.x + normals[4].x * size * 0.44 - tangents[4].x * size * 0.14,
        dMid.y + normals[4].y * size * 0.44 - tangents[4].y * size * 0.14,
        dorsal[Math.min(6, n - 2)].x,
        dorsal[Math.min(6, n - 2)].y,
      );
      ctx.closePath();
      ctx.fill();

      // Authentic row of tiny triangular tuna/mackerel finlets along tail stock!
      for (let f = Math.max(4, n - 4); f < n - 1; f += 1) {
        const finletH = size * 0.095;
        ctx.beginPath();
        ctx.moveTo(dorsal[f].x, dorsal[f].y);
        ctx.lineTo(dorsal[f].x + normals[f].x * finletH - tangents[f].x * finletH * 0.5, dorsal[f].y + normals[f].y * finletH - tangents[f].y * finletH * 0.5);
        ctx.lineTo(dorsal[f].x - tangents[f].x * finletH, dorsal[f].y - tangents[f].y * finletH);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(ventral[f].x, ventral[f].y);
        ctx.lineTo(ventral[f].x - normals[f].x * finletH - tangents[f].x * finletH * 0.5, ventral[f].y - normals[f].y * finletH - tangents[f].y * finletH * 0.5);
        ctx.lineTo(ventral[f].x - tangents[f].x * finletH, ventral[f].y - tangents[f].y * finletH);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Razor-sharp lunate crescent tail (signature of fast pelagic swimmers!)
    const sweep = 0.88 + 0.12 * Math.cos(phase - n * 0.45);
    ctx.fillStyle = species.accentColor === '#facc15' ? '#facc15' : species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.quadraticCurveTo(
      tail.x - tailT.x * size * 0.24 * sweep + tailN.x * size * 0.52,
      tail.y - tailT.y * size * 0.24 * sweep + tailN.y * size * 0.52,
      tail.x - tailT.x * size * 0.56 * sweep + tailN.x * size * 0.58,
      tail.y - tailT.y * size * 0.56 * sweep + tailN.y * size * 0.58,
    );
    ctx.quadraticCurveTo(
      tail.x - tailT.x * size * 0.26 * sweep,
      tail.y - tailT.y * size * 0.26 * sweep,
      tail.x - tailT.x * size * 0.56 * sweep - tailN.x * size * 0.58,
      tail.y - tailT.y * size * 0.56 * sweep - tailN.y * size * 0.58,
    );
    ctx.quadraticCurveTo(
      tail.x - tailT.x * size * 0.24 * sweep - tailN.x * size * 0.52,
      tail.y - tailT.y * size * 0.24 * sweep - tailN.y * size * 0.52,
      tail.x,
      tail.y,
    );
    ctx.closePath();
    ctx.fill();

    // Streamlined metallic torpedo body
    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * (isMahi ? 0.18 : 0.34));
    const tGrad = ctx.createLinearGradient(dorsal[2].x, dorsal[2].y, ventral[2].x, ventral[2].y);
    tGrad.addColorStop(0, species.primaryColor);
    tGrad.addColorStop(0.5, species.secondaryColor);
    tGrad.addColorStop(1, traits?.bellyColor ?? '#f1f5f9');
    ctx.fillStyle = tGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    drawSpeciesPattern(ctx, species, spine, contour, size, hRatio);
    drawScaleIridescence(ctx, spine, normals, tangents, size, hRatio, traits?.scaleSheen ?? 0.95);
    ctx.restore();

    drawGillOperculum(ctx, spine, normals, tangents, size, hRatio, 0.38);
    drawRealisticEye(
      ctx,
      spine[0].x + tangents[0].x * size * 0.08 + normals[0].x * size * hRatio * 0.24,
      spine[0].y + tangents[0].y * size * 0.08 + normals[0].y * size * hRatio * 0.24,
      Math.max(1.8, size * 0.085),
      scaredLevel,
      traits?.eyeColor ?? '#fef08a',
    );
    ctx.restore();
    return;
  }

  // =========================================================================
  // 6) BILLFISH & BARRACUDA FAMILY (Sailfish, Swordfish, Great Barracuda)
  // =========================================================================
  if (species.kind === 'billfish') {
    const isSail = headStyle === 'sail';
    const isSword = headStyle === 'sword';
    const isBarracuda = headStyle === 'barracuda';
    const hRatio = traits?.bodyHeightRatio ?? 0.25;
    const contour = buildSpineContour(spine, yawSign, (t) => {
      const bell = Math.sin(Math.pow(t, 0.72) * Math.PI);
      return Math.max(size * 0.04, size * hRatio * (0.24 + bell * 0.84) * (1 - t * 0.52));
    });
    const { dorsal, ventral, normals, tangents } = contour;
    const tail = spine[n - 1];
    const tailT = tangents[n - 1];
    const tailN = normals[n - 1];

    // Iconic Sailfish billowing spotted sail OR Swordfish tall rigid dorsal!
    if (isSail) {
      ctx.fillStyle = 'rgba(37, 99, 235, 0.88)';
      ctx.beginPath();
      ctx.moveTo(dorsal[1].x, dorsal[1].y);
      for (let i = 1; i < n - 2; i += 1) {
        const sailH = size * (0.85 * Math.sin(((i - 0.4) / (n - 2)) * Math.PI) + 0.16);
        const ripple = Math.sin(phase * 0.7 - i * 0.5) * size * 0.04;
        ctx.lineTo(dorsal[i].x + normals[i].x * (sailH + ripple), dorsal[i].y + normals[i].y * (sailH + ripple));
      }
      ctx.lineTo(dorsal[n - 2].x, dorsal[n - 2].y);
      ctx.closePath();
      ctx.fill();

      // Cobalt sail fin rays & dark dots
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.4)';
      ctx.lineWidth = 1;
      for (let i = 2; i < n - 2; i += 1) {
        const sailH = size * (0.8 * Math.sin(((i - 0.4) / (n - 2)) * Math.PI) + 0.12);
        ctx.beginPath();
        ctx.moveTo(dorsal[i].x, dorsal[i].y);
        ctx.lineTo(dorsal[i].x + normals[i].x * sailH, dorsal[i].y + normals[i].y * sailH);
        ctx.stroke();
      }
    } else if (isSword) {
      ctx.fillStyle = species.secondaryColor;
      ctx.beginPath();
      ctx.moveTo(dorsal[2].x, dorsal[2].y);
      ctx.quadraticCurveTo(
        dorsal[3].x + normals[3].x * size * 0.68,
        dorsal[3].y + normals[3].y * size * 0.68,
        dorsal[5].x,
        dorsal[5].y,
      );
      ctx.closePath();
      ctx.fill();
    }

    // Deeply forked lunate tail
    const sweep = 0.88 + 0.12 * Math.cos(phase - n * 0.45);
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.lineTo(tail.x - tailT.x * size * 0.58 * sweep + tailN.x * size * 0.52, tail.y - tailT.y * size * 0.58 * sweep + tailN.y * size * 0.52);
    ctx.lineTo(tail.x - tailT.x * size * 0.22 * sweep, tail.y - tailT.y * size * 0.22 * sweep);
    ctx.lineTo(tail.x - tailT.x * size * 0.58 * sweep - tailN.x * size * 0.52, tail.y - tailT.y * size * 0.58 * sweep - tailN.y * size * 0.52);
    ctx.closePath();
    ctx.fill();

    // Long spear / broadsword rostrum!
    if (!isBarracuda) {
      const billLen = isSword ? 0.96 : 0.82;
      ctx.fillStyle = species.secondaryColor;
      ctx.beginPath();
      ctx.moveTo(dorsal[0].x, dorsal[0].y);
      ctx.lineTo(spine[0].x + tangents[0].x * size * (0.3 + billLen), spine[0].y + tangents[0].y * size * (0.3 + billLen));
      ctx.lineTo(ventral[0].x + tangents[0].x * size * 0.12, ventral[0].y + tangents[0].y * size * 0.12);
      ctx.closePath();
      ctx.fill();
    }

    // Sleek hydrodynamic torso
    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * (isBarracuda ? 0.48 : 0.34));
    const bfGrad = ctx.createLinearGradient(dorsal[2].x, dorsal[2].y, ventral[2].x, ventral[2].y);
    bfGrad.addColorStop(0, species.primaryColor);
    bfGrad.addColorStop(0.55, species.secondaryColor);
    bfGrad.addColorStop(1, traits?.bellyColor ?? '#f1f5f9');
    ctx.fillStyle = bfGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    drawSpeciesPattern(ctx, species, spine, contour, size, hRatio);
    drawScaleIridescence(ctx, spine, normals, tangents, size, hRatio, 1.0);
    ctx.restore();

    drawGillOperculum(ctx, spine, normals, tangents, size, hRatio, 0.35);
    drawRealisticEye(
      ctx,
      spine[0].x + tangents[0].x * size * 0.12 + normals[0].x * size * hRatio * 0.22,
      spine[0].y + tangents[0].y * size * 0.12 + normals[0].y * size * hRatio * 0.22,
      Math.max(1.8, size * 0.08),
      scaredLevel,
      '#bae6fd',
    );
    ctx.restore();
    return;
  }

  // =========================================================================
  // 7) PREHISTORIC LEGENDS (Coelacanth, Dunkleosteus, Anomalocaris)
  // =========================================================================
  if (species.kind === 'prehistoric') {
    const isCoelacanth = headStyle === 'coelacanth';
    const isDunk = headStyle === 'dunkleosteus';
    const isAnom = headStyle === 'anomalocaris';

    const hRatio = isAnom ? 0.24 : isDunk ? 0.38 : 0.36;
    const contour = buildSpineContour(spine, yawSign, (t) => {
      if (isDunk && t < 0.32) return size * (0.28 + Math.sin((t / 0.32) * Math.PI * 0.6) * 0.16);
      const bell = Math.sin(Math.pow(t, 0.72) * Math.PI);
      return Math.max(size * 0.06, size * hRatio * (0.26 + bell * 0.85) * (1 - t * 0.45));
    });
    const { dorsal, ventral, normals, tangents } = contour;
    const tail = spine[n - 1];
    const tailT = tangents[n - 1];
    const tailN = normals[n - 1];

    if (isAnom) {
      // Anomalocaris: 11 undulating iridescent Cambrian lateral swimming flaps!
      for (let i = 1; i < n - 1; i += 1) {
        const flapLen = size * (0.48 * Math.sin((i / (n - 1)) * Math.PI) + 0.15);
        const flapWave = Math.sin(phase * 1.15 - i * 0.6) * size * 0.1;
        ctx.fillStyle = i % 2 === 0 ? `${species.primaryColor}cc` : `${species.accentColor}88`;
        // Dorsal & ventral undulating side lobes
        ctx.beginPath();
        ctx.ellipse(
          dorsal[i].x + normals[i].x * (flapLen * 0.42),
          dorsal[i].y + normals[i].y * (flapLen * 0.42) + flapWave * 0.4,
          size * 0.14,
          flapLen * 0.55,
          -0.25,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(
          ventral[i].x - normals[i].x * (flapLen * 0.42),
          ventral[i].y - normals[i].y * (flapLen * 0.42) - flapWave * 0.4,
          size * 0.14,
          flapLen * 0.55,
          0.25,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      // Segmented fan tail
      ctx.fillStyle = species.primaryColor;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(tail.x - tailT.x * size * 0.55 + tailN.x * size * 0.42, tail.y - tailT.y * size * 0.55 + tailN.y * size * 0.42);
      ctx.lineTo(tail.x - tailT.x * size * 0.62, tail.y - tailT.y * size * 0.62);
      ctx.lineTo(tail.x - tailT.x * size * 0.55 - tailN.x * size * 0.42, tail.y - tailT.y * size * 0.55 - tailN.y * size * 0.42);
      ctx.closePath();
      ctx.fill();
    } else if (isCoelacanth) {
      // Distinctive 3-lobed ancient diphycercal tail + fleshy lobed limb-fins!
      ctx.fillStyle = species.secondaryColor;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.quadraticCurveTo(tail.x - tailT.x * size * 0.45 + tailN.x * size * 0.44, tail.y - tailT.y * size * 0.45 + tailN.y * size * 0.44, tail.x - tailT.x * size * 0.64, tail.y - tailT.y * size * 0.64);
      ctx.quadraticCurveTo(tail.x - tailT.x * size * 0.45 - tailN.x * size * 0.44, tail.y - tailT.y * size * 0.45 - tailN.y * size * 0.44, tail.x, tail.y);
      ctx.fill();
      // Iconic fleshy lobed dorsal & pelvic fins
      [2, 5].forEach((idx) => {
        ctx.fillStyle = species.primaryColor;
        ctx.beginPath();
        ctx.ellipse(dorsal[idx].x + normals[idx].x * size * 0.22, dorsal[idx].y + normals[idx].y * size * 0.22, size * 0.19, size * 0.13, -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(ventral[idx].x - normals[idx].x * size * 0.22, ventral[idx].y - normals[idx].y * size * 0.22, size * 0.19, size * 0.13, 0.35, 0, Math.PI * 2);
        ctx.fill();
      });
    } else {
      // Dunkleosteus powerful heterocercal ancient tail
      ctx.fillStyle = species.secondaryColor;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(tail.x - tailT.x * size * 0.62 + tailN.x * size * 0.54, tail.y - tailT.y * size * 0.62 + tailN.y * size * 0.54);
      ctx.lineTo(tail.x - tailT.x * size * 0.25, tail.y - tailT.y * size * 0.25);
      ctx.lineTo(tail.x - tailT.x * size * 0.4 - tailN.x * size * 0.28, tail.y - tailT.y * size * 0.4 - tailN.y * size * 0.28);
      ctx.closePath();
      ctx.fill();
    }

    // Main prehistoric body
    traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, size * 0.34);
    const prGrad = ctx.createLinearGradient(dorsal[2].x, dorsal[2].y, ventral[2].x, ventral[2].y);
    prGrad.addColorStop(0, species.primaryColor);
    prGrad.addColorStop(0.6, species.secondaryColor);
    prGrad.addColorStop(1, traits?.bellyColor ?? species.secondaryColor);
    ctx.fillStyle = prGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    drawSpeciesPattern(ctx, species, spine, contour, size, hRatio);
    drawScaleIridescence(ctx, spine, normals, tangents, size, hRatio, 0.8);
    ctx.restore();

    if (isDunk) {
      // Segmented bronze Devonian placoderm armor plate lines & shearing jaw blade!
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(1.4, size * 0.042);
      ctx.beginPath();
      ctx.moveTo(dorsal[2].x, dorsal[2].y);
      ctx.quadraticCurveTo(spine[2].x + tangents[2].x * size * 0.14, spine[2].y + tangents[2].y * size * 0.14, ventral[2].x, ventral[2].y);
      ctx.stroke();

      // Shearing bony jaw line
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = Math.max(1.8, size * 0.052);
      ctx.beginPath();
      ctx.moveTo(spine[0].x + tangents[0].x * size * 0.32 - normals[0].x * size * 0.06, spine[0].y + tangents[0].y * size * 0.32 - normals[0].y * size * 0.06);
      ctx.lineTo(spine[1].x - normals[1].x * size * 0.14, spine[1].y - normals[1].y * size * 0.14);
      ctx.stroke();
    } else if (isAnom) {
      // Twin curled Cambrian front grasping appendages + glowing blue stalked eyes!
      ctx.strokeStyle = species.primaryColor;
      ctx.lineWidth = Math.max(2.2, size * 0.085);
      ctx.lineCap = 'round';
      const curl = Math.sin(phase * 0.9) * size * 0.06;
      ctx.beginPath();
      ctx.moveTo(spine[0].x + tangents[0].x * size * 0.25, spine[0].y + tangents[0].y * size * 0.25);
      ctx.quadraticCurveTo(
        spine[0].x + tangents[0].x * size * 0.65 - normals[0].x * size * 0.08,
        spine[0].y + tangents[0].y * size * 0.65 - normals[0].y * size * 0.08,
        spine[0].x + tangents[0].x * size * 0.58 - normals[0].x * (size * 0.34 + curl),
        spine[0].y + tangents[0].y * size * 0.58 - normals[0].y * (size * 0.34 + curl),
      );
      ctx.stroke();

      drawRealisticEye(
        ctx,
        spine[0].x + tangents[0].x * size * 0.22 + normals[0].x * size * 0.26,
        spine[0].y + tangents[0].y * size * 0.22 + normals[0].y * size * 0.26,
        Math.max(2.3, size * 0.095),
        scaredLevel,
        '#38bdf8',
      );
      ctx.restore();
      return;
    }

    drawRealisticEye(
      ctx,
      spine[0].x + tangents[0].x * size * 0.1 + normals[0].x * size * 0.09,
      spine[0].y + tangents[0].y * size * 0.1 + normals[0].y * size * 0.09,
      Math.max(2, size * 0.075),
      scaredLevel,
      traits?.eyeColor ?? '#fef08a',
    );
    ctx.restore();
    return;
  }

  // =========================================================================
  // 8) REEF, BUTTERFLY, PARROTFISH & ORNAMENTAL ARTICULATED FISH FAMILY
  // (clownfish, neon-tetra, koi, angelfish, blue-tang, betta, moorish-idol,
  //  lionfish, butterflyfish, parrotfish)
  // =========================================================================
  const defaultHeightMult =
    species.kind === 'angelfish' || species.kind === 'moorish-idol' || species.kind === 'butterflyfish'
      ? 0.56
      : species.kind === 'blue-tang' || species.kind === 'clownfish' || species.kind === 'parrotfish'
        ? 0.46
        : species.kind === 'lionfish'
          ? 0.44
          : species.kind === 'koi'
            ? 0.34
            : 0.32;
  const heightMult = traits?.bodyHeightRatio ?? defaultHeightMult;

  const contour = buildSpineContour(spine, yawSign, (t) => {
    const bell = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const humpBoost = headStyle === 'hump' && t < 0.26 ? 1.24 : 1;
    return Math.max(size * 0.05, size * heightMult * humpBoost * (0.28 + bell * 0.85) * (1 - t * 0.42));
  });
  const { dorsal, ventral, normals, tangents } = contour;

  const tail = spine[n - 1];
  const tailT = tangents[n - 1];
  const tailN = normals[n - 1];

  // --- Species-specific Ornamental Fins behind body ---
  if (species.kind === 'lionfish') {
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

      ctx.fillStyle = species.accentColor;
      ctx.beginPath();
      ctx.arc(anchor.x + rx * rayLen, anchor.y + ry * rayLen, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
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
  } else if (species.kind === 'angelfish' || species.kind === 'moorish-idol' || species.kind === 'butterflyfish') {
    const trail = Math.sin(phase * 0.55) * size * 0.055;
    const hasStreamer = species.kind === 'moorish-idol' || finStyle === 'streamer';
    const crownColor =
      species.kind === 'moorish-idol'
        ? 'rgba(248, 250, 252, 0.92)'
        : `${species.primaryColor}dd`;
    ctx.fillStyle = crownColor;

    // Upper sweeping dorsal fin / streamer
    const dLift = hasStreamer ? 1.38 : species.kind === 'butterflyfish' ? 0.78 : 1.05;
    ctx.beginPath();
    ctx.moveTo(dorsal[1].x, dorsal[1].y);
    ctx.quadraticCurveTo(
      dorsal[2].x + normals[2].x * size * (dLift * 0.85) - tangents[2].x * size * 0.24,
      dorsal[2].y + normals[2].y * size * (dLift * 0.85) - tangents[2].y * size * 0.24,
      tail.x + tailN.x * (size * dLift + trail) - tailT.x * size * (hasStreamer ? 0.52 : 0.26),
      tail.y + tailN.y * (size * dLift + trail) - tailT.y * size * (hasStreamer ? 0.52 : 0.26),
    );
    ctx.lineTo(dorsal[n - 2].x, dorsal[n - 2].y);
    ctx.closePath();
    ctx.fill();

    // Lower sweeping anal fin
    const aLift = species.kind === 'butterflyfish' ? 0.68 : 0.92;
    ctx.fillStyle = species.kind === 'butterflyfish' ? `${species.secondaryColor}dd` : crownColor;
    ctx.beginPath();
    ctx.moveTo(ventral[2].x, ventral[2].y);
    ctx.quadraticCurveTo(
      ventral[3].x - normals[3].x * size * aLift - tangents[3].x * size * 0.2,
      ventral[3].y - normals[3].y * size * aLift - tangents[3].y * size * 0.2,
      tail.x - tailN.x * (size * aLift - trail * 0.6) - tailT.x * size * 0.28,
      tail.y - tailN.y * (size * aLift - trail * 0.6) - tailT.y * size * 0.28,
    );
    ctx.lineTo(ventral[n - 2].x, ventral[n - 2].y);
    ctx.closePath();
    ctx.fill();
  } else if (species.kind === 'betta') {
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

    // Delicate radial silk fin rays inside halfmoon betta caudal
    drawFinRays(ctx, tail.x, tail.y, [
      { x: tail.x - tailT.x * size * 0.8 + tailN.x * size * 0.65, y: tail.y - tailT.y * size * 0.8 + tailN.y * size * 0.65 },
      { x: tail.x - tailT.x * size * 1.0 + tailN.x * size * 0.24, y: tail.y - tailT.y * size * 1.0 + tailN.y * size * 0.24 },
      { x: tail.x - tailT.x * size * 1.0 - tailN.x * size * 0.24, y: tail.y - tailT.y * size * 1.0 - tailN.y * size * 0.24 },
      { x: tail.x - tailT.x * size * 0.8 - tailN.x * size * 0.65, y: tail.y - tailT.y * size * 0.8 - tailN.y * size * 0.65 },
    ], 'rgba(255, 255, 255, 0.28)', 0.9);
  }

  // --- Caudal Tail Fin with realistic translucent rays ---
  if (species.kind !== 'betta') {
    const tailSweep = Math.cos(phase - n * 0.45);
    const tailLen = (species.kind === 'koi' ? size * 0.74 : size * 0.56) * (0.86 + 0.14 * tailSweep);
    const tailSpread = (species.kind === 'koi' ? size * 0.52 : size * 0.4) * (0.94 + 0.06 * tailSweep);
    const tailFlick = Math.sin(phase - n * 0.45) * size * 0.042;
    const isRounded = finStyle === 'rounded';
    const tailColor =
      species.kind === 'blue-tang'
        ? species.accentColor
        : species.kind === 'neon-tetra'
          ? `${species.accentColor}cc`
          : species.kind === 'koi'
            ? 'rgba(255, 251, 235, 0.78)'
            : `${species.primaryColor}cc`;

    const tipTop = {
      x: tail.x - tailT.x * tailLen + tailN.x * (tailSpread * 0.92 + tailFlick),
      y: tail.y - tailT.y * tailLen + tailN.y * (tailSpread * 0.92 + tailFlick),
    };
    const tipMid = {
      x: tail.x - tailT.x * tailLen * (isRounded ? 1.05 : 0.58),
      y: tail.y - tailT.y * tailLen * (isRounded ? 1.05 : 0.58),
    };
    const tipBot = {
      x: tail.x - tailT.x * tailLen - tailN.x * (tailSpread * 0.92 - tailFlick),
      y: tail.y - tailT.y * tailLen - tailN.y * (tailSpread * 0.92 - tailFlick),
    };

    ctx.fillStyle = tailColor;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.quadraticCurveTo(
      tail.x - tailT.x * tailLen * 0.55 + tailN.x * (tailSpread + tailFlick),
      tail.y - tailT.y * tailLen * 0.55 + tailN.y * (tailSpread + tailFlick),
      tipTop.x,
      tipTop.y,
    );
    if (isRounded) {
      ctx.quadraticCurveTo(tipMid.x, tipMid.y, tipBot.x, tipBot.y);
    } else {
      ctx.lineTo(tipMid.x, tipMid.y);
      ctx.lineTo(tipBot.x, tipBot.y);
    }
    ctx.quadraticCurveTo(
      tail.x - tailT.x * tailLen * 0.55 - tailN.x * (tailSpread - tailFlick),
      tail.y - tailT.y * tailLen * 0.55 - tailN.y * (tailSpread - tailFlick),
      tail.x,
      tail.y,
    );
    ctx.closePath();
    ctx.fill();

    drawFinRays(ctx, tail.x, tail.y, [
      { x: (tipTop.x + tipMid.x) * 0.5, y: (tipTop.y + tipMid.y) * 0.5 },
      tipMid,
      { x: (tipBot.x + tipMid.x) * 0.5, y: (tipBot.y + tipMid.y) * 0.5 },
    ]);

    // Standard translucent dorsal fin + firefish antenna streamer
    if (
      species.kind === 'koi' ||
      species.kind === 'clownfish' ||
      species.kind === 'blue-tang' ||
      species.kind === 'neon-tetra' ||
      species.kind === 'parrotfish'
    ) {
      const dStart = dorsal[Math.min(2, n - 3)];
      const dMidIdx = Math.min(4, n - 2);
      const dMid = dorsal[dMidIdx];
      const dEnd = dorsal[Math.min(n - 2, 5)];
      const dLift = finStyle === 'streamer' ? 0.78 : 0.36;
      ctx.fillStyle = species.kind === 'koi' ? 'rgba(255, 251, 235, 0.68)' : `${species.primaryColor}aa`;
      ctx.beginPath();
      ctx.moveTo(dStart.x, dStart.y);
      ctx.quadraticCurveTo(
        dMid.x + normals[dMidIdx].x * size * dLift,
        dMid.y + normals[dMidIdx].y * size * dLift,
        dEnd.x,
        dEnd.y,
      );
      ctx.closePath();
      ctx.fill();
    }
  }

  // --- Articulated Curved Main Body with 3-Stop Realistic Countershading ---
  const noseLen = headStyle === 'beak' ? size * 0.4 : size * 0.25;
  traceSpineBodyPath(ctx, spine, dorsal, ventral, tangents, noseLen);
  const bGrad = ctx.createLinearGradient(dorsal[2].x, dorsal[2].y, ventral[2].x, ventral[2].y);
  bGrad.addColorStop(0, species.primaryColor);
  bGrad.addColorStop(0.58, species.kind === 'koi' ? species.primaryColor : species.secondaryColor);
  bGrad.addColorStop(1, traits?.bellyColor ?? species.secondaryColor);
  ctx.fillStyle = bGrad;
  ctx.fill();

  // Clipped realistic markings + subtle scale iridescence & lateral line!
  ctx.save();
  ctx.clip();
  drawSpeciesPattern(ctx, species, spine, contour, size, heightMult);
  drawScaleIridescence(ctx, spine, normals, tangents, size, heightMult, traits?.scaleSheen ?? 0.72);
  ctx.restore();

  // Anatomical gill cover (operculum)
  drawGillOperculum(ctx, spine, normals, tangents, size, heightMult, 0.32);

  // Koi & Catfish delicate whiskers (barbels)!
  if (species.kind === 'koi') {
    const mouthX = spine[0].x + tangents[0].x * size * 0.22 - normals[0].x * size * 0.08;
    const mouthY = spine[0].y + tangents[0].y * size * 0.22 - normals[0].y * size * 0.08;
    ctx.strokeStyle = species.accentColor;
    ctx.lineWidth = Math.max(1, size * 0.032);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mouthX, mouthY);
    ctx.quadraticCurveTo(
      mouthX + tangents[0].x * size * 0.14 - normals[0].x * size * 0.12,
      mouthY + tangents[0].y * size * 0.14 - normals[0].y * size * 0.12,
      mouthX + tangents[0].x * size * 0.08 - normals[0].x * size * 0.24,
      mouthY + tangents[0].y * size * 0.08 - normals[0].y * size * 0.24,
    );
    ctx.stroke();
  }

  // Translucent gently sculling pectoral fin with subtle rays on foreground side
  const pecIdx = Math.min(2, n - 2);
  const pSwing = Math.sin(phase * 0.85) * size * 0.042;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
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

  // Multi-layer realistic eye on upper-head side
  const eyeX = spine[0].x + tangents[0].x * size * 0.05 + normals[0].x * size * heightMult * 0.24;
  const eyeY = spine[0].y + tangents[0].y * size * 0.05 + normals[0].y * size * heightMult * 0.24;
  drawRealisticEye(
    ctx,
    eyeX,
    eyeY,
    Math.max(1.8, size * (species.id === 'bigeye-scad' ? 0.15 : 0.11)),
    scaredLevel,
    traits?.eyeColor ?? '#fef08a',
  );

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

    // Fast double-circle soft bioluminescent glow (eliminates expensive per-tip shadowBlur)
    const prevAlpha = ctx.globalAlpha;
    ctx.fillStyle = tipColor;
    ctx.globalAlpha = prevAlpha * 0.28;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 6.6 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = prevAlpha;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 3.2 * scale, 0, Math.PI * 2);
    ctx.fill();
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

  ctx.fillStyle = 'rgba(2, 6, 15, 0.75)';
  ctx.beginPath();
  ctx.ellipse(cx + width * 0.18 * flip, cy + 8, width * 0.28, 22, 0, Math.PI, 0);
  ctx.fill();

  ctx.strokeStyle = lightMode ? 'rgba(224, 242, 254, 0.25)' : 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - width * 0.65 * flip, cy - 22);
  ctx.quadraticCurveTo(cx - width * 0.35 * flip, cy - 58, cx + width * 0.12 * flip, cy - 34);
  ctx.stroke();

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
