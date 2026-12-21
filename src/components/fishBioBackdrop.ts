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
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.44, 14, w * 0.5, h * 0.5, w * 0.65);
  bg.addColorStop(0, `${species.primaryColor}2d`);
  bg.addColorStop(0.55, 'rgba(7, 25, 44, 0.72)');
  bg.addColorStop(1, 'rgba(3, 11, 21, 0.94)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  for (let r = 0; r < 3; r += 1) {
    const beamX = w * (0.24 + r * 0.26) + Math.sin(t * 0.5 + r) * 8;
    const beamGrad = ctx.createLinearGradient(beamX, 0, beamX + 26, h);
    beamGrad.addColorStop(0, 'rgba(142, 213, 255, 0.11)');
    beamGrad.addColorStop(0.7, 'rgba(56, 189, 248, 0.03)');
    beamGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(beamX - 24, 0);
    ctx.lineTo(beamX + 22, 0);
    ctx.lineTo(beamX + 68, h);
    ctx.lineTo(beamX - 18, h);
    ctx.closePath();
    ctx.fill();
  }

  for (let p = 0; p < 12; p += 1) {
    const px = ((p * 47 + t * (5 + (p % 3) * 2)) % (w - 18)) + 9;
    const py = ((p * 31 + Math.sin(t * 0.9 + p) * 10) % (h - 20)) + 10;
    ctx.fillStyle = p % 2 === 0 ? 'rgba(165, 243, 252, 0.28)' : 'rgba(52, 211, 153, 0.22)';
    ctx.beginPath();
    ctx.arc(px, py, 1 + (p % 2) * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(186, 230, 253, 0.28)';
  ctx.lineWidth = 1;
  for (let b = 0; b < 9; b += 1) {
    const bx = ((b * 53 + Math.sin(t * 1.1 + b) * 6) % (w - 20)) + 10;
    const by = h - ((b * 33 + t * (14 + (b % 3) * 5)) % (h + 16));
    ctx.beginPath();
    ctx.arc(bx, by, 1.4 + (b % 3) * 1.0, 0, Math.PI * 2);
    ctx.stroke();
  }
}
