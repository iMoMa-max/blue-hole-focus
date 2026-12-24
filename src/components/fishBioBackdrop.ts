import type { FishSpecies } from '../core/aquarium';

/**
 * Computes panoramic 2D portrait framing & scale for FishBioModal's 2D vector fallback.
 */
export function getBioFraming(species: FishSpecies, w: number, h: number) {
  const isElongated = species.kind === 'ribbon-eel' || species.kind === 'oarfish';
  const isUpright =
    species.kind === 'jellyfish' ||
    species.kind === 'sea-angel' ||
    species.kind === 'seahorse' ||
    species.kind === 'sunfish' ||
    species.kind === 'nautilus';
  const isCentered =
    isUpright ||
    species.kind === 'manta' ||
    species.kind === 'turtle' ||
    species.kind === 'pufferfish' ||
    species.kind === 'boxfish' ||
    species.kind === 'octopus' ||
    species.kind === 'squid' ||
    species.kind === 'barreleye' ||
    species.kind === 'blobfish' ||
    species.kind === 'anglerfish' ||
    species.kind === 'crustacean';

  let baseScale = 1.65;
  if (species.kind === 'sunfish') baseScale = 0.78;
  else if (isElongated) baseScale = 0.88;
  else if (species.kind === 'billfish') baseScale = 0.84;
  else if (species.kind === 'whale' && species.traits?.headStyle === 'tusk') baseScale = 0.66;
  else if (species.baseSize > 58) baseScale = 0.66;
  else if (species.baseSize > 48) baseScale = 0.76;
  else if (species.baseSize > 38) baseScale = 0.94;
  else if (species.baseSize > 29) baseScale = 1.18;
  else if (species.baseSize > 22) baseScale = 1.44;

  const scale = baseScale * 1.38;

  const startX = isElongated
    ? w * 0.78
    : species.kind === 'billfish' || species.traits?.headStyle === 'saw'
      ? w * 0.58
      : isCentered
        ? w * 0.5
        : w * 0.63;
  const startY =
    species.kind === 'jellyfish'
      ? h * 0.37
      : species.kind === 'sea-angel'
        ? h * 0.48
        : h * 0.52;

  return { scale, startX, startY, isElongated };
}

/**
 * Paints the Marine-Lab deep-sea panoramic backdrop behind the BioModal showcase stage.
 */
export function drawBioShowcaseBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  species: FishSpecies,
  t: number,
): void {
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.36, 12, w * 0.5, h * 0.52, w * 0.72);
  bg.addColorStop(0, `${species.primaryColor}33`);
  bg.addColorStop(0.42, 'rgba(9, 44, 72, 0.78)');
  bg.addColorStop(0.78, 'rgba(5, 21, 39, 0.92)');
  bg.addColorStop(1, 'rgba(2, 9, 19, 0.98)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Soft feathered volumetric shafts (Gaussian-like multi-stop horizontal falloff)
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let r = 0; r < 4; r += 1) {
    const beamX = w * (0.18 + r * 0.22) + Math.sin(t * 0.45 + r * 1.3) * 14;
    const beamHalfW = w * (0.09 + (r % 2) * 0.04);
    const shimmer = 0.65 + Math.sin(t * 0.9 + r * 1.8) * 0.35;
    ctx.save();
    ctx.translate(beamX, -10);
    ctx.rotate(-0.14 + r * 0.08);
    const grad = ctx.createLinearGradient(-beamHalfW, 0, beamHalfW, 0);
    grad.addColorStop(0, 'rgba(142, 224, 255, 0)');
    grad.addColorStop(0.32, `rgba(142, 224, 255, ${(0.045 * shimmer).toFixed(3)})`);
    grad.addColorStop(0.5, `rgba(196, 244, 255, ${(0.095 * shimmer).toFixed(3)})`);
    grad.addColorStop(0.68, `rgba(142, 224, 255, ${(0.045 * shimmer).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(142, 224, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-beamHalfW, 0, beamHalfW * 2, h * 1.1);
    ctx.restore();
  }

  // Subtle vertical water attenuation mask so shafts fade softly toward bottom
  ctx.globalCompositeOperation = 'source-over';
  const fadeBottom = ctx.createLinearGradient(0, h * 0.65, 0, h);
  fadeBottom.addColorStop(0, 'rgba(2, 10, 22, 0)');
  fadeBottom.addColorStop(1, 'rgba(2, 10, 22, 0.56)');
  ctx.fillStyle = fadeBottom;
  ctx.fillRect(0, h * 0.65, w, h * 0.35);

  // Suspended marine snow motes
  for (let p = 0; p < 18; p += 1) {
    const px = ((p * 47.3 + t * (4 + (p % 3) * 2)) % (w - 14)) + 7;
    const py = ((p * 31.7 + Math.sin(t * 0.8 + p) * 9) % (h - 16)) + 8;
    const pr = 0.7 + (p % 3) * 0.55;
    ctx.fillStyle =
      p % 3 === 0 ? 'rgba(186, 240, 255, 0.34)' : 'rgba(125, 211, 252, 0.22)';
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Physically shaded rising micro-bubbles with specular highlight
  for (let b = 0; b < 11; b += 1) {
    const r = 1.4 + (b % 3) * 1.1;
    const bx = ((b * 53.1 + Math.sin(t * 1.1 + b) * 6) % (w - 20)) + 10;
    const by = h - ((b * 33.4 + t * (14 + (b % 3) * 5)) % (h + 16));
    ctx.strokeStyle = 'rgba(196, 238, 255, 0.34)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(bx, by, r * 1.08, r * 0.92, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.arc(bx - r * 0.32, by - r * 0.28, Math.max(0.55, r * 0.26), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
