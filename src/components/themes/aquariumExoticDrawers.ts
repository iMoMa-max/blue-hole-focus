import {
  drawFinRays,
  drawRealisticEye,
  FishEntity,
} from './aquariumPrimitives';

/**
 * Renders specialized anatomical marine creatures whose biomechanics rely on bells,
 * shells, wings, radial arms, armor carapaces, or globular bodies rather than linear spines.
 * Returns `true` if handled, or `false` to fall through to multi-segment spine renderers.
 */
export function drawExoticCreature(
  ctx: CanvasRenderingContext2D,
  fish: FishEntity,
  size: number,
  timeSec: number,
  yawSign: number,
  turnWidth: number,
  smoothPitch: number,
): boolean {
  const { species, scaredLevel, phase } = fish;
  const traits = species.traits;
  const headStyle = traits?.headStyle ?? 'default';

  // --- 1) JELLYFISH FAMILY (Moon Jelly, Sea Nettle, Bloodbelly Comb Jelly, Lion's Mane) ---
  if (species.kind === 'jellyfish') {
    const isComb = headStyle === 'comb-jelly';
    const isLionsMane = headStyle === 'lions-mane';
    const pulse = Math.sin(phase * 0.38);
    const bellW = size * (isComb ? 0.78 : isLionsMane ? 1.08 : 0.95) * (1 + pulse * 0.075);
    const bellH = size * (isComb ? 1.05 : isLionsMane ? 0.65 : 0.72) * (1 - pulse * 0.048);
    const glowColor = species.primaryColor;

    // Verlet trailing tentacles (omitted for comb-jelly lobes)
    if (!isComb && fish.tentacles) {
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
        ctx.strokeStyle =
          k % 2 === 0 ? `${species.secondaryColor}bb` : `${glowColor}cc`;
        ctx.lineWidth = isLionsMane
          ? k % 2 === 0
            ? 2.8
            : 1.5
          : k === 2 || k === 3
            ? 2.4
            : 1.4;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.fillStyle = species.accentColor;
        ctx.beginPath();
        ctx.arc(last.x, last.y, isLionsMane ? 2.1 : 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.translate(fish.x, fish.y);
    ctx.rotate(Math.max(-0.14, Math.min(0.14, fish.vx * 0.0022)));

    if (isComb) {
      // Bloodbelly Comb Jelly: translucent teardrop outer body + crimson stomach + rainbow shimmering ctene rows!
      ctx.shadowColor = '#e11d48';
      ctx.shadowBlur = 16;
      const outerGrad = ctx.createRadialGradient(0, -bellH * 0.2, 2, 0, 0, bellH * 1.05);
      outerGrad.addColorStop(0, 'rgba(255, 228, 230, 0.42)');
      outerGrad.addColorStop(0.5, 'rgba(225, 29, 72, 0.34)');
      outerGrad.addColorStop(1, 'rgba(136, 19, 55, 0.14)');
      ctx.fillStyle = outerGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, bellW, bellH, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glowing blood-red inner stomach core
      const coreGrad = ctx.createRadialGradient(0, -bellH * 0.05, 1, 0, 0, bellW * 0.56);
      coreGrad.addColorStop(0, '#fb7185');
      coreGrad.addColorStop(0.55, '#be123c');
      coreGrad.addColorStop(1, 'rgba(136, 19, 55, 0.1)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, bellW * 0.48, bellH * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // 4 rainbow bioluminescent comb-row shimmer strips
      const combCols = ['#38bdf8', '#34d399', '#facc15', '#f472b6'];
      for (let row = -1.5; row <= 1.5; row += 1) {
        const rx = row * bellW * 0.42;
        for (let dot = 0; dot < 6; dot += 1) {
          const dy = -bellH * 0.68 + (dot / 5) * bellH * 1.36;
          const colorIdx = (dot + Math.floor(timeSec * 8)) % combCols.length;
          ctx.fillStyle = combCols[colorIdx];
          ctx.beginPath();
          ctx.arc(rx * (1 - Math.abs(dy / bellH) * 0.35), dy, Math.max(1.2, size * 0.052), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      return true;
    }

    // Standard / Sea Nettle / Lion's Mane translucent umbrella bell
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 18 + scaredLevel * 12;
    const grad = ctx.createRadialGradient(0, -bellH * 0.3, 2, 0, 0, bellW * 1.12);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.88)');
    grad.addColorStop(0.36, `${species.accentColor}cc`);
    grad.addColorStop(0.72, `${glowColor}8c`);
    grad.addColorStop(1, `${species.secondaryColor}26`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, bellW, Math.PI, 0);
    if (isLionsMane) {
      // Scalloped 8-lobe umbrella margin
      for (let s = 4; s >= -4; s -= 1) {
        const sx = (s / 4) * bellW;
        const sy = bellH * (s % 2 === 0 ? 0.14 : 0.36);
        ctx.lineTo(sx, sy);
      }
    } else {
      ctx.bezierCurveTo(bellW, bellH * 0.42, bellW * 0.35, bellH * 0.16, 0, bellH * 0.28);
      ctx.bezierCurveTo(-bellW * 0.35, bellH * 0.16, -bellW, bellH * 0.42, -bellW, 0);
    }
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;

    // 4 internal glowing clover gonads & radial canals
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1.3;
    for (let g = -1; g <= 1; g += 2) {
      ctx.beginPath();
      ctx.ellipse(g * bellW * 0.26, -bellH * 0.26, bellW * 0.14, bellH * 0.16, g * 0.3, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Delicate frilled oral ribbon arms underneath bell
    ctx.strokeStyle = `${species.accentColor}88`;
    ctx.lineWidth = Math.max(1.8, size * 0.08);
    for (let a = -1; a <= 1; a += 2) {
      const sway = Math.sin(phase * 0.55 + a) * bellW * 0.16;
      ctx.beginPath();
      ctx.moveTo(a * bellW * 0.16, bellH * 0.15);
      ctx.quadraticCurveTo(a * bellW * 0.22 + sway, bellH * 0.85, a * bellW * 0.1 - sway * 0.6, bellH * 1.45);
      ctx.stroke();
    }

    // Specular rim highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, -bellH * 0.05, bellW * 0.86, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    return true;
  }

  // --- 2) ARCTIC SEA ANGEL (Translucent fairy body + warm heart glow + flapping wings) ---
  if (species.kind === 'sea-angel') {
    const flap = Math.sin(phase * 0.95);
    const bob = Math.sin(phase * 0.45) * 2.2;
    ctx.translate(fish.x, fish.y + bob);
    ctx.rotate(Math.max(-0.18, Math.min(0.18, fish.vx * 0.0028)));

    // Translucent flapping angel wings (parapodia)
    for (let side = -1; side <= 1; side += 2) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.rotate(flap * 0.42);
      const wingGrad = ctx.createLinearGradient(0, -size * 0.1, size * 0.95, 0);
      wingGrad.addColorStop(0, 'rgba(224, 242, 254, 0.65)');
      wingGrad.addColorStop(0.7, 'rgba(186, 230, 253, 0.34)');
      wingGrad.addColorStop(1, 'rgba(251, 113, 133, 0.22)');
      ctx.fillStyle = wingGrad;
      ctx.beginPath();
      ctx.moveTo(size * 0.12, -size * 0.12);
      ctx.bezierCurveTo(size * 0.65, -size * 0.48, size * 1.02, -size * 0.08, size * 0.82, size * 0.24);
      ctx.quadraticCurveTo(size * 0.46, size * 0.28, size * 0.12, size * 0.14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }

    // Gossamer translucent torpedo body
    ctx.shadowColor = '#fb7185';
    ctx.shadowBlur = 14;
    const bodyGrad = ctx.createLinearGradient(0, -size * 0.85, 0, size * 0.95);
    bodyGrad.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
    bodyGrad.addColorStop(0.45, 'rgba(224, 242, 254, 0.52)');
    bodyGrad.addColorStop(1, 'rgba(186, 230, 253, 0.22)');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.72);
    ctx.bezierCurveTo(size * 0.36, -size * 0.55, size * 0.32, size * 0.15, 0, size * 0.98);
    ctx.bezierCurveTo(-size * 0.32, size * 0.15, -size * 0.36, -size * 0.55, 0, -size * 0.72);
    ctx.closePath();
    ctx.fill();

    // Twin cute little rhinophore horns on head
    ctx.strokeStyle = 'rgba(253, 186, 116, 0.85)';
    ctx.lineWidth = Math.max(1.4, size * 0.07);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-size * 0.12, -size * 0.62);
    ctx.lineTo(-size * 0.22, -size * 0.88);
    ctx.moveTo(size * 0.12, -size * 0.62);
    ctx.lineTo(size * 0.22, -size * 0.88);
    ctx.stroke();

    // Warm bioluminescent orange-pink heart core inside translucent body
    const heartGrad = ctx.createRadialGradient(0, -size * 0.08, 1, 0, 0, size * 0.36);
    heartGrad.addColorStop(0, '#fde047');
    heartGrad.addColorStop(0.45, '#fb923c');
    heartGrad.addColorStop(1, 'rgba(251, 113, 133, 0)');
    ctx.fillStyle = heartGrad;
    ctx.beginPath();
    ctx.ellipse(0, -size * 0.06, size * 0.2, size * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    return true;
  }

  // Smooth horizontal 3D perspective turn foreshortening for side-view creatures
  if (turnWidth < 0.999) {
    ctx.translate(fish.x, fish.y);
    ctx.scale(turnWidth, 1);
    ctx.translate(-fish.x, -fish.y);
  }

  // --- 3) CHAMBERED NAUTILUS (Logarithmic spiral tiger shell + hood + waving cirri) ---
  if (species.kind === 'nautilus') {
    const bob = Math.sin(phase * 0.5) * 1.8;
    ctx.translate(fish.x, fish.y + bob);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.45);

    // Waving tuft of cirri tentacles extending forward/downward
    ctx.strokeStyle = '#fed7aa';
    ctx.lineWidth = Math.max(1.2, size * 0.055);
    ctx.lineCap = 'round';
    for (let t = 0; t < 7; t += 1) {
      const spread = (t / 6 - 0.5) * 0.95;
      const sway = Math.sin(phase * 0.9 + t * 0.8) * size * 0.12;
      ctx.beginPath();
      ctx.moveTo(size * 0.32, size * 0.18);
      ctx.quadraticCurveTo(
        size * 0.65,
        size * (0.24 + spread * 0.34) + sway,
        size * (0.86 - Math.abs(spread) * 0.14),
        size * (0.36 + spread * 0.45) - sway * 0.5,
      );
      ctx.stroke();
    }

    // Creamy spiral shell base
    const shellGrad = ctx.createRadialGradient(-size * 0.1, -size * 0.16, size * 0.06, 0, 0, size * 0.72);
    shellGrad.addColorStop(0, '#fffbeb');
    shellGrad.addColorStop(0.65, species.primaryColor);
    shellGrad.addColorStop(1, '#d97706');
    ctx.fillStyle = shellGrad;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.62, 0, Math.PI * 2);
    ctx.fill();

    // Warm chestnut radial tiger-flame shell stripes clipped inside shell
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.61, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = species.secondaryColor;
    ctx.lineWidth = Math.max(1.6, size * 0.085);
    for (let s = 0; s < 10; s += 1) {
      const a = Math.PI * 0.85 + (s / 9) * Math.PI * 1.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * size * 0.18, Math.sin(a) * size * 0.18);
      ctx.quadraticCurveTo(
        Math.cos(a + 0.2) * size * 0.4,
        Math.sin(a + 0.2) * size * 0.4,
        Math.cos(a - 0.1) * size * 0.66,
        Math.sin(a - 0.1) * size * 0.66,
      );
      ctx.stroke();
    }
    // Logarithmic inner spiral whorl crease
    ctx.strokeStyle = species.accentColor;
    ctx.lineWidth = Math.max(1.3, size * 0.055);
    ctx.beginPath();
    for (let step = 0; step <= 26; step += 1) {
      const theta = step * 0.36;
      const rr = size * 0.05 * Math.exp(theta * 0.25);
      if (rr > size * 0.58) break;
      const sx = Math.cos(theta) * rr;
      const sy = Math.sin(theta) * rr;
      if (step === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Soft fleshy hood & pinhole eye
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.ellipse(size * 0.36, -size * 0.08, size * 0.26, size * 0.16, 0.35, 0, Math.PI * 2);
    ctx.fill();
    drawRealisticEye(ctx, size * 0.34, size * 0.06, Math.max(2.2, size * 0.1), scaredLevel, '#fef3c7');
    return true;
  }

  // --- 4) SEAHORSE & SEADRAGON FAMILY (Seahorse, Leafy Seadragon, Ruby Seadragon) ---
  if (species.kind === 'seahorse') {
    const isLeafy = headStyle === 'leafy';
    const isRuby = headStyle === 'ruby-dragon';
    const bob = Math.sin(phase * 0.45) * 1.5;
    const finBuzz = Math.sin(phase * 3.4) * size * 0.055;
    ctx.translate(fish.x, fish.y + bob);
    ctx.scale(yawSign, 1);
    ctx.rotate(Math.max(-0.12, Math.min(0.12, fish.vx * 0.0022)));

    if (isLeafy || isRuby) {
      // Graceful horizontal-arched Seadragon body!
      const sway = Math.sin(phase * 0.65) * size * 0.08;
      if (isLeafy) {
        // Floating emerald kelp-leaf fronds!
        const frondAnchors = [
          [-0.52, -0.18, -0.5],
          [-0.22, -0.28, -0.1],
          [0.08, -0.22, 0.25],
          [-0.36, 0.16, 2.7],
          [-0.02, 0.18, 2.2],
          [-0.78, 0.02, -2.5],
        ];
        frondAnchors.forEach(([fx, fy, ang], idx) => {
          ctx.save();
          ctx.translate(fx * size, fy * size);
          ctx.rotate(ang + Math.sin(phase * 0.7 + idx) * 0.18);
          ctx.fillStyle = idx % 2 === 0 ? `${species.primaryColor}cc` : `${species.accentColor}bb`;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(size * 0.14, -size * 0.32, size * 0.04, -size * 0.56);
          ctx.quadraticCurveTo(-size * 0.16, -size * 0.3, 0, 0);
          ctx.fill();
          ctx.restore();
        });
      }

      // Sleek arched seadragon spine
      const dgGrad = ctx.createLinearGradient(size * 0.8, 0, -size * 0.95, 0);
      dgGrad.addColorStop(0, species.accentColor);
      dgGrad.addColorStop(0.5, species.primaryColor);
      dgGrad.addColorStop(1, species.secondaryColor);
      ctx.strokeStyle = dgGrad;
      ctx.lineWidth = size * 0.2;
      ctx.lineCap = 'round';
      if (isRuby) {
        ctx.shadowColor = '#f43f5e';
        ctx.shadowBlur = 12;
      }
      ctx.beginPath();
      ctx.moveTo(size * 0.88, -size * 0.14); // Long delicate snout
      ctx.lineTo(size * 0.42, -size * 0.18); // Head
      ctx.bezierCurveTo(size * 0.12, -size * 0.34, -size * 0.22, size * 0.14, -size * 0.62, -size * 0.04 + sway);
      ctx.quadraticCurveTo(-size * 0.88, -size * 0.12 + sway, -size * 1.08, size * 0.08 - sway * 0.6);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Delicate translucent buzzing dorsal & neck fins
      ctx.fillStyle = `${species.accentColor}99`;
      ctx.beginPath();
      ctx.ellipse(-size * 0.28, -size * 0.22 + finBuzz * 0.5, size * 0.2, size * 0.1, -0.2, 0, Math.PI * 2);
      ctx.fill();

      drawRealisticEye(ctx, size * 0.46, -size * 0.2, Math.max(2, size * 0.095), scaredLevel, traits?.eyeColor ?? '#fef08a');
      return true;
    }

    // Classic armored Seahorse with bony segment rings
    ctx.fillStyle = `${species.accentColor}99`;
    ctx.beginPath();
    ctx.moveTo(-size * 0.2, -size * 0.08);
    ctx.quadraticCurveTo(-size * 0.54, -size * 0.16 + finBuzz, -size * 0.46, size * 0.18 + finBuzz * 0.6);
    ctx.lineTo(-size * 0.16, size * 0.16);
    ctx.closePath();
    ctx.fill();

    const shGrad = ctx.createLinearGradient(0, -size * 0.7, 0, size * 0.85);
    shGrad.addColorStop(0, species.primaryColor);
    shGrad.addColorStop(0.55, species.secondaryColor);
    shGrad.addColorStop(1, species.accentColor);
    ctx.strokeStyle = shGrad;
    ctx.lineWidth = size * 0.28;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = species.primaryColor;
    ctx.shadowBlur = 9;
    ctx.beginPath();
    ctx.moveTo(size * 0.45, -size * 0.42);
    ctx.lineTo(size * 0.1, -size * 0.46);
    ctx.bezierCurveTo(-size * 0.12, -size * 0.48, -size * 0.22, -size * 0.12, 0.08 * size, size * 0.14);
    ctx.bezierCurveTo(size * 0.12, size * 0.45, -size * 0.24, size * 0.75, 0.02 * size, size * 0.82);
    ctx.quadraticCurveTo(size * 0.18, size * 0.84, size * 0.14, size * 0.68);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Subtle armored belly plates
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 1.1;
    for (let r = 0; r < 5; r += 1) {
      const ry = -size * 0.22 + r * size * 0.13;
      ctx.beginPath();
      ctx.moveTo(-size * 0.16, ry);
      ctx.lineTo(size * 0.12, ry + size * 0.04);
      ctx.stroke();
    }

    // Crown coronet spikes
    ctx.fillStyle = species.accentColor;
    ctx.beginPath();
    ctx.moveTo(-size * 0.06, -size * 0.56);
    ctx.lineTo(0, -size * 0.78);
    ctx.lineTo(size * 0.09, -size * 0.55);
    ctx.fill();

    drawRealisticEye(ctx, size * 0.14, -size * 0.48, Math.max(2, size * 0.11), scaredLevel, traits?.eyeColor ?? '#fef08a');
    return true;
  }

  // --- 5) SEA TURTLE FAMILY (Emerald Green & Amber Hawksbill) ---
  if (species.kind === 'turtle') {
    const isHawksbill = headStyle === 'hawksbill';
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
    ctx.fillStyle = species.secondaryColor;
    ctx.save();
    ctx.translate(size * 0.22, size * 0.12);
    ctx.rotate(-paddle * 0.7);
    ctx.beginPath();
    ctx.ellipse(0, size * 0.22, size * 0.14, size * 0.34, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Head & neck (pointed beak for Hawksbill!)
    const headGrad = ctx.createRadialGradient(size * 0.72, -size * 0.08, 2, size * 0.65, 0, size * 0.34);
    headGrad.addColorStop(0, species.accentColor);
    headGrad.addColorStop(1, species.secondaryColor);
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(size * 0.66, -size * 0.04, size * 0.25, size * 0.15, -0.08, 0, Math.PI * 2);
    ctx.fill();
    if (isHawksbill) {
      ctx.beginPath();
      ctx.moveTo(size * 0.84, -size * 0.08);
      ctx.lineTo(size * 0.98, size * 0.02);
      ctx.lineTo(size * 0.82, size * 0.06);
      ctx.closePath();
      ctx.fill();
    }

    // Sculpted domed carapace shell
    const shellGrad = ctx.createRadialGradient(-size * 0.14, -size * 0.28, 2, 0, 0, size * 0.78);
    shellGrad.addColorStop(0, species.accentColor);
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
    ctx.strokeStyle = isHawksbill ? 'rgba(69, 26, 3, 0.72)' : 'rgba(6, 78, 59, 0.65)';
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

    // Near front rowing flipper with scale pattern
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

    drawRealisticEye(ctx, size * 0.78, -size * 0.08, Math.max(2, size * 0.065), scaredLevel, traits?.eyeColor ?? '#d1fae5');
    return true;
  }

  // --- 6) MANTA & EAGLE RAY FAMILY (Giant Manta Ray & Spotted Eagle Ray) ---
  if (species.kind === 'manta') {
    const isEagle = headStyle === 'eagle-ray';
    const wave1 = Math.sin(phase * 0.34);
    const wave2 = Math.sin(phase * 0.34 - 0.9);
    const pitch = Math.max(-0.16, Math.min(0.16, smoothPitch * 0.85));
    ctx.translate(fish.x, fish.y);
    ctx.scale(yawSign, 1);
    ctx.rotate(pitch);

    // Long slender whip tail
    ctx.strokeStyle = species.secondaryColor;
    ctx.lineWidth = Math.max(1.5, size * 0.042);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-size * 0.45, 0);
    ctx.quadraticCurveTo(-size * 1.02, wave2 * size * 0.09, -size * (isEagle ? 1.85 : 1.55), wave1 * size * 0.12);
    ctx.stroke();

    // Far wing
    const farWingY = -size * (0.88 + wave2 * 0.14);
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(size * 0.62, -size * 0.04);
    ctx.bezierCurveTo(size * 0.32, farWingY * 0.65, -size * 0.08, farWingY, -size * 0.46, -size * 0.08);
    ctx.closePath();
    ctx.fill();

    // Near wing & main body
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

    if (isEagle) {
      // Distinctive eagle-ray protruding duck-bill snout & starry white dorsal rings
      ctx.fillStyle = species.primaryColor;
      ctx.beginPath();
      ctx.ellipse(size * 0.78, -size * 0.02, size * 0.2, size * 0.09, -0.06, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = Math.max(1.1, size * 0.032);
      for (let s = 0; s < 10; s += 1) {
        const sx = -size * 0.25 + (s % 5) * size * 0.16;
        const sy = -size * 0.08 + Math.floor(s / 5) * size * 0.22 + (s % 2) * size * 0.06;
        ctx.beginPath();
        ctx.arc(sx, sy, size * 0.04, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
      // Manta cephalic horn fins
      ctx.fillStyle = species.accentColor;
      ctx.beginPath();
      ctx.moveTo(size * 0.66, -size * 0.06);
      ctx.quadraticCurveTo(size * 0.92, -size * 0.12, size * 0.88, -size * 0.02);
      ctx.lineTo(size * 0.68, size * 0.02);
      ctx.fill();

      // Glowing ventral chevron & shoulder speckles
      ctx.fillStyle = 'rgba(224, 242, 254, 0.38)';
      ctx.beginPath();
      ctx.ellipse(size * 0.06, size * 0.14, size * 0.32, size * 0.1, 0.15, 0, Math.PI * 2);
      ctx.fill();
      for (let s = 0; s < 5; s += 1) {
        ctx.beginPath();
        ctx.arc(-size * 0.12 + s * size * 0.11, -size * 0.04 + (s % 2) * size * 0.08, size * 0.024, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawRealisticEye(ctx, size * (isEagle ? 0.68 : 0.62), -size * 0.04, Math.max(1.8, size * 0.045), scaredLevel, traits?.eyeColor ?? '#e0f2fe');
    return true;
  }

  // --- 7) INFLATABLE PUFFERFISH FAMILY (Porcupine & Tiger Puffer) ---
  if (species.kind === 'pufferfish') {
    const puff = Math.min(1, scaredLevel * 1.45);
    const bodyRx = size * (0.58 + puff * 0.42);
    const bodyRy = size * (0.44 + puff * 0.52);
    const tailSweep = 0.88 + 0.12 * Math.cos(phase * 0.9);
    const wag = Math.sin(phase * 0.9) * size * 0.05;
    ctx.translate(fish.x, fish.y);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.55);

    // Caudal fan with delicate fin rays
    ctx.fillStyle = `${species.primaryColor}cc`;
    ctx.beginPath();
    ctx.moveTo(-bodyRx * 0.82, 0);
    ctx.lineTo(-bodyRx * (0.82 + 0.44 * tailSweep), -bodyRy * 0.36 + wag);
    ctx.lineTo(-bodyRx * (0.82 + 0.44 * tailSweep), bodyRy * 0.36 + wag);
    ctx.closePath();
    ctx.fill();
    drawFinRays(ctx, -bodyRx * 0.82, 0, [
      { x: -bodyRx * (0.82 + 0.42 * tailSweep), y: -bodyRy * 0.24 + wag },
      { x: -bodyRx * (0.82 + 0.44 * tailSweep), y: wag },
      { x: -bodyRx * (0.82 + 0.42 * tailSweep), y: bodyRy * 0.24 + wag },
    ]);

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

    const pGrad = ctx.createRadialGradient(bodyRx * 0.15, -bodyRy * 0.3, 2, 0, 0, Math.max(bodyRx, bodyRy) * 1.1);
    pGrad.addColorStop(0, species.primaryColor);
    pGrad.addColorStop(0.6, species.primaryColor);
    pGrad.addColorStop(1, species.accentColor);
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, bodyRx, bodyRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Creamy ventral belly
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.ellipse(0, bodyRy * 0.32, bodyRx * 0.85, bodyRy * 0.56, 0, 0, Math.PI);
    ctx.fill();

    // Cute markings (white-rimmed tiger saddle or leopard spots)
    if (traits?.pattern === 'leopard') {
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.3;
      [
        [-0.28, -0.22, 0.12],
        [0.08, -0.34, 0.13],
        [-0.04, -0.06, 0.11],
      ].forEach(([dx, dy, sr]) => {
        ctx.beginPath();
        ctx.arc(dx * bodyRx, dy * bodyRy, sr * size, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    } else {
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
    }

    // Little pursed puffer smile mouth
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(bodyRx * 0.88, bodyRy * 0.08, size * 0.08, Math.PI * 0.7, Math.PI * 1.45);
    ctx.stroke();

    const pFin = Math.sin(phase * 1.15) * 0.22;
    ctx.fillStyle = 'rgba(254, 249, 195, 0.72)';
    ctx.save();
    ctx.translate(bodyRx * 0.04, bodyRy * 0.1);
    ctx.rotate(pFin);
    ctx.beginPath();
    ctx.ellipse(-size * 0.08, 0, size * 0.18, size * 0.12, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawRealisticEye(ctx, bodyRx * 0.52, -bodyRy * 0.2, Math.max(2.6, size * 0.14), scaredLevel, traits?.eyeColor ?? '#ffffff');
    return true;
  }

  // --- 8) BOXFISH & LONGHORN COWFISH (Polygonal armored cube body + cute pursed lips + horns) ---
  if (species.kind === 'boxfish') {
    const isCowfish = headStyle === 'horns';
    const scull = Math.sin(phase * 1.4) * size * 0.05;
    ctx.translate(fish.x, fish.y + Math.sin(phase * 0.6) * 1.4);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.45);

    // Tiny paddling tail fin
    ctx.fillStyle = `${species.primaryColor}cc`;
    ctx.beginPath();
    ctx.moveTo(-size * 0.56, 0);
    ctx.quadraticCurveTo(-size * 0.88, -size * 0.24 + scull, -size * 0.94, scull * 0.5);
    ctx.quadraticCurveTo(-size * 0.88, size * 0.24 + scull, -size * 0.56, 0);
    ctx.fill();

    // Rounded rectangular armored carapace silhouette
    const bxGrad = ctx.createLinearGradient(0, -size * 0.48, 0, size * 0.48);
    bxGrad.addColorStop(0, species.primaryColor);
    bxGrad.addColorStop(0.75, species.secondaryColor);
    bxGrad.addColorStop(1, '#a16207');
    ctx.fillStyle = bxGrad;
    ctx.beginPath();
    ctx.roundRect(-size * 0.58, -size * 0.42, size * 1.18, size * 0.84, [size * 0.28, size * 0.22, size * 0.24, size * 0.2]);
    ctx.fill();

    // Cute protruding kissing lips
    ctx.fillStyle = species.secondaryColor;
    ctx.beginPath();
    ctx.ellipse(size * 0.62, size * 0.12, size * 0.12, size * 0.08, 0.1, 0, Math.PI * 2);
    ctx.fill();

    // Iconic front cowfish horns!
    if (isCowfish) {
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = Math.max(2, size * 0.09);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(size * 0.42, -size * 0.34);
      ctx.lineTo(size * 0.86, -size * 0.46);
      ctx.moveTo(-size * 0.45, size * 0.34);
      ctx.lineTo(-size * 0.78, size * 0.42);
      ctx.stroke();
    }

    // Honeycomb/polka dots across boxy carapace
    ctx.fillStyle = species.accentColor;
    for (let gx = -2; gx <= 1; gx += 1) {
      for (let gy = -1; gy <= 1; gy += 1) {
        const px = gx * size * 0.22 + (gy % 2 === 0 ? size * 0.06 : 0);
        const py = gy * size * 0.2;
        ctx.beginPath();
        ctx.arc(px, py, size * (isCowfish ? 0.055 : 0.065), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Tiny translucent busy side fin
    ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.beginPath();
    ctx.ellipse(size * 0.08, size * 0.12 + scull * 0.5, size * 0.14, size * 0.1, -0.3, 0, Math.PI * 2);
    ctx.fill();

    drawRealisticEye(ctx, size * 0.36, -size * 0.16, Math.max(2.4, size * 0.13), scaredLevel, traits?.eyeColor ?? '#fef08a');
    return true;
  }

  // --- 9) OCEAN SUNFISH (Mola Mola: giant vertical silver oval disc + tall rocking paddle fins) ---
  if (species.kind === 'sunfish') {
    const rock = Math.sin(phase * 0.52) * 0.24;
    ctx.translate(fish.x, fish.y + Math.sin(phase * 0.4) * 2);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.4);

    // Towering dorsal & anal paddle fins (Mola mola signature!)
    ctx.fillStyle = species.secondaryColor;
    // Upper tall paddle fin
    ctx.save();
    ctx.translate(-size * 0.16, -size * 0.46);
    ctx.rotate(rock);
    ctx.beginPath();
    ctx.moveTo(size * 0.16, 0);
    ctx.quadraticCurveTo(size * 0.06, -size * 0.82, -size * 0.14, -size * 0.88);
    ctx.quadraticCurveTo(-size * 0.22, -size * 0.4, -size * 0.18, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Lower tall paddle fin
    ctx.save();
    ctx.translate(-size * 0.16, size * 0.46);
    ctx.rotate(-rock);
    ctx.beginPath();
    ctx.moveTo(size * 0.16, 0);
    ctx.quadraticCurveTo(size * 0.06, size * 0.82, -size * 0.14, size * 0.88);
    ctx.quadraticCurveTo(-size * 0.22, size * 0.4, -size * 0.18, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Rounded vertical disc torso with scalloped rear clavus rudder
    const sunGrad = ctx.createLinearGradient(0, -size * 0.62, 0, size * 0.62);
    sunGrad.addColorStop(0, species.secondaryColor);
    sunGrad.addColorStop(0.55, species.primaryColor);
    sunGrad.addColorStop(1, species.accentColor);
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.moveTo(size * 0.62, 0);
    ctx.bezierCurveTo(size * 0.56, -size * 0.62, -size * 0.26, -size * 0.64, -size * 0.46, -size * 0.46);
    // Scalloped clavus edge (no regular tail!)
    for (let c = -3; c <= 3; c += 1) {
      const cy = (c / 3) * size * 0.44;
      const cx = -size * (0.48 + (c % 2 === 0 ? 0.08 : 0.02));
      ctx.lineTo(cx, cy);
    }
    ctx.bezierCurveTo(-size * 0.26, size * 0.64, size * 0.56, size * 0.62, size * 0.62, 0);
    ctx.closePath();
    ctx.fill();

    // Marbled dappled silver-grey spots
    ctx.fillStyle = 'rgba(241, 245, 249, 0.26)';
    for (let m = 0; m < 6; m += 1) {
      ctx.beginPath();
      ctx.ellipse(-size * 0.18 + (m % 3) * size * 0.2, -size * 0.16 + Math.floor(m / 3) * size * 0.28, size * 0.11, size * 0.07, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Small round pectoral flipper & tiny surprised "o" mouth
    ctx.fillStyle = 'rgba(226, 232, 240, 0.68)';
    ctx.beginPath();
    ctx.ellipse(size * 0.08, size * 0.06, size * 0.11, size * 0.09, -0.3 + rock * 0.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(size * 0.58, size * 0.05, size * 0.045, size * 0.065, 0, 0, Math.PI * 2);
    ctx.fill();

    drawRealisticEye(ctx, size * 0.34, -size * 0.14, Math.max(2.6, size * 0.1), scaredLevel, traits?.eyeColor ?? '#fef08a');
    return true;
  }

  // --- 10) OCTOPUS FAMILY (Blue-Ringed, Dumbo Octopus, Vampire Squid) ---
  if (species.kind === 'octopus') {
    const isDumbo = headStyle === 'dumbo-ears';
    const isVampire = headStyle === 'vampire';
    const isBlueRing = traits?.pattern === 'rings';
    const pulse = Math.sin(phase * 0.68);
    ctx.translate(fish.x, fish.y + Math.sin(phase * 0.5) * 1.8);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.5);

    if (isDumbo || isVampire) {
      // Cute umbrella webbed bell + flapping ear fins!
      const earFlap = Math.sin(phase * 1.1) * 0.45;
      for (let side = -1; side <= 1; side += 2) {
        ctx.save();
        ctx.translate(side * size * 0.26, -size * 0.32);
        ctx.rotate(side * (-0.35 + earFlap));
        ctx.fillStyle = isVampire ? species.primaryColor : species.secondaryColor;
        ctx.beginPath();
        ctx.ellipse(side * size * 0.24, 0, size * 0.28, size * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Soft domed head + flowing webbed cloak skirt
      const oGrad = ctx.createRadialGradient(size * 0.08, -size * 0.32, 2, 0, 0, size * 0.9);
      oGrad.addColorStop(0, species.accentColor);
      oGrad.addColorStop(0.5, species.primaryColor);
      oGrad.addColorStop(1, species.secondaryColor);
      ctx.fillStyle = oGrad;
      ctx.beginPath();
      ctx.arc(0, -size * 0.16, size * 0.48, Math.PI, 0);
      ctx.bezierCurveTo(
        size * 0.56,
        size * (0.32 + pulse * 0.08),
        size * 0.72,
        size * 0.65,
        size * 0.46,
        size * 0.68,
      );
      for (let w = 2; w >= -2; w -= 1) {
        const wx = (w / 2.5) * size * 0.56;
        const wy = size * (w % 2 === 0 ? 0.74 : 0.56) + Math.sin(phase + w) * size * 0.05;
        ctx.lineTo(wx, wy);
      }
      ctx.bezierCurveTo(-size * 0.72, size * 0.65, -size * 0.56, size * (0.32 + pulse * 0.08), -size * 0.48, -size * 0.16);
      ctx.closePath();
      ctx.fill();

      if (isVampire) {
        // Bioluminescent pale blue photophores along vampire cloak
        ctx.fillStyle = '#38bdf8';
        for (let p = -2; p <= 2; p += 1) {
          ctx.beginPath();
          ctx.arc(p * size * 0.18, size * 0.45, Math.max(1.3, size * 0.045), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      drawRealisticEye(ctx, size * 0.22, -size * 0.08, Math.max(2.3, size * 0.12), scaredLevel, traits?.eyeColor ?? '#1e293b');
      return true;
    }

    // Classic 8-armed swimming Octopus (Blue-Ringed Octopus!)
    for (let arm = 0; arm < 6; arm += 1) {
      const spread = (arm / 5 - 0.5) * 0.85;
      const sway = Math.sin(phase * 0.9 - arm * 0.65) * size * 0.18;
      ctx.strokeStyle = arm % 2 === 0 ? species.primaryColor : species.secondaryColor;
      ctx.lineWidth = Math.max(2.2, size * 0.12);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-size * 0.1, size * (0.04 + spread * 0.25));
      ctx.quadraticCurveTo(
        -size * 0.62,
        size * (0.1 + spread * 0.55) + sway,
        -size * 1.15,
        size * (0.08 + spread * 0.72) - sway * 0.6,
      );
      ctx.stroke();

      if (isBlueRing) {
        ctx.strokeStyle = '#38bdf8';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 7;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(-size * 0.58, size * (0.1 + spread * 0.42) + sway * 0.45, size * 0.055, 0, Math.PI * 2);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    }

    // Bulbous swimming mantle
    const mGrad = ctx.createRadialGradient(size * 0.18, -size * 0.22, 2, size * 0.1, -size * 0.05, size * 0.6);
    mGrad.addColorStop(0, '#fde68a');
    mGrad.addColorStop(0.45, species.primaryColor);
    mGrad.addColorStop(1, species.secondaryColor);
    ctx.fillStyle = mGrad;
    ctx.beginPath();
    ctx.ellipse(size * 0.18, -size * 0.08, size * 0.44, size * 0.34, -0.18, 0, Math.PI * 2);
    ctx.fill();

    if (isBlueRing) {
      ctx.strokeStyle = '#38bdf8';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 10;
      ctx.lineWidth = 1.7;
      [
        [0.05, -0.18],
        [0.28, -0.22],
        [0.4, -0.02],
        [0.14, 0.04],
      ].forEach(([rx, ry]) => {
        ctx.beginPath();
        ctx.arc(rx * size, ry * size, size * 0.068, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.shadowBlur = 0;
    }

    drawRealisticEye(ctx, size * 0.06, -size * 0.04, Math.max(2.2, size * 0.1), scaredLevel, '#fef08a', true);
    return true;
  }

  // --- 11) SQUID & CUTTLEFISH FAMILY (Reef Squid, Firefly Squid, Cuttlefish, Giant Squid) ---
  if (species.kind === 'squid') {
    const isCuttle = headStyle === 'cuttlefish';
    const isGiant = headStyle === 'giant-squid';
    const isFirefly = traits?.pattern === 'glow-dots';
    const finRipple = Math.sin(phase * 1.2) * size * 0.08;
    ctx.translate(fish.x, fish.y);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.55);

    // Trailing arms & 2 longer feeding tentacles behind head
    const armCount = isGiant ? 7 : 5;
    for (let a = 0; a < armCount; a += 1) {
      const spread = (a / (armCount - 1) - 0.5) * 0.55;
      const sway = Math.sin(phase * 0.85 - a * 0.6) * size * 0.12;
      const len = a === 1 || a === armCount - 2 ? size * (isGiant ? 1.55 : 1.08) : size * (isGiant ? 1.05 : 0.72);
      ctx.strokeStyle = a % 2 === 0 ? species.primaryColor : species.secondaryColor;
      ctx.lineWidth = Math.max(1.5, size * (isGiant ? 0.065 : 0.07));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-size * 0.35, spread * size * 0.25);
      ctx.quadraticCurveTo(-size * 0.35 - len * 0.5, spread * size * 0.45 + sway, -size * 0.35 - len, spread * size * 0.52 - sway * 0.5);
      ctx.stroke();
    }

    if (isCuttle) {
      // Undulating neon rainbow skirt fin around oval cuttlefish body
      ctx.strokeStyle = species.accentColor;
      ctx.lineWidth = Math.max(2.4, size * 0.11);
      ctx.beginPath();
      ctx.ellipse(size * 0.08, 0, size * 0.56, size * (0.34 + Math.sin(phase) * 0.04), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Diamond/arrowhead stabilizing side fins at mantle tip
      ctx.fillStyle = `${species.secondaryColor}bb`;
      ctx.beginPath();
      ctx.moveTo(size * 0.92, 0);
      ctx.quadraticCurveTo(size * 0.45, -size * 0.44 + finRipple, size * 0.14, -size * 0.08);
      ctx.lineTo(size * 0.14, size * 0.08);
      ctx.quadraticCurveTo(size * 0.45, size * 0.44 - finRipple, size * 0.92, 0);
      ctx.closePath();
      ctx.fill();
    }

    // Streamlined torpedo mantle
    if (traits?.bioluminescent) {
      ctx.shadowColor = species.secondaryColor;
      ctx.shadowBlur = 12;
    }
    const sqGrad = ctx.createLinearGradient(size * 0.9, -size * 0.28, -size * 0.4, size * 0.28);
    sqGrad.addColorStop(0, species.accentColor);
    sqGrad.addColorStop(0.45, species.primaryColor);
    sqGrad.addColorStop(1, species.secondaryColor);
    ctx.fillStyle = sqGrad;
    ctx.beginPath();
    ctx.moveTo(size * (isCuttle ? 0.58 : 0.94), 0);
    ctx.quadraticCurveTo(size * 0.35, -size * (isCuttle ? 0.34 : 0.26), -size * 0.36, -size * 0.18);
    ctx.lineTo(-size * 0.36, size * 0.18);
    ctx.quadraticCurveTo(size * 0.35, size * (isCuttle ? 0.34 : 0.26), size * (isCuttle ? 0.58 : 0.94), 0);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;

    if (isFirefly) {
      // Sparkling sapphire firefly photophores!
      ctx.fillStyle = '#a5f3fc';
      for (let p = 0; p < 8; p += 1) {
        const px = -size * 0.2 + (p / 7) * size * 0.85;
        const py = (p % 2 === 0 ? -1 : 1) * size * 0.09;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.2, size * 0.045), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (isCuttle) {
      // Bold flashy tiger bands across flamboyant cuttlefish
      ctx.strokeStyle = species.accentColor;
      ctx.lineWidth = size * 0.08;
      for (let b = -1; b <= 2; b += 1) {
        ctx.beginPath();
        ctx.moveTo(b * size * 0.18, -size * 0.22);
        ctx.lineTo(b * size * 0.14, size * 0.22);
        ctx.stroke();
      }
    }

    drawRealisticEye(ctx, -size * 0.24, -size * 0.06, Math.max(2.4, size * (isGiant ? 0.13 : 0.1)), scaredLevel, traits?.eyeColor ?? '#fde047', isCuttle);
    return true;
  }

  // --- 12) BARRELEYE FISH (Dark deep-sea body + CRYSTAL TRANSPARENT DOME HEAD + green tubular eyes!) ---
  if (species.kind === 'barreleye') {
    const wag = Math.sin(phase * 0.9) * size * 0.07;
    ctx.translate(fish.x, fish.y + Math.sin(phase * 0.45) * 1.4);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.5);

    // Translucent forked tail & wide stabilizing deep-sea fins
    ctx.fillStyle = 'rgba(148, 163, 184, 0.52)';
    ctx.beginPath();
    ctx.moveTo(-size * 0.58, 0);
    ctx.lineTo(-size * 0.98, -size * 0.34 + wag);
    ctx.lineTo(-size * 0.8, wag * 0.4);
    ctx.lineTo(-size * 0.98, size * 0.34 + wag);
    ctx.closePath();
    ctx.fill();

    // Wide pale lower paddle fins
    ctx.fillStyle = 'rgba(203, 213, 225, 0.42)';
    ctx.beginPath();
    ctx.ellipse(-size * 0.12, size * 0.36, size * 0.28, size * 0.14, 0.2, 0, Math.PI * 2);
    ctx.fill();

    // Dark velvety rear body
    const bGrad = ctx.createLinearGradient(0, -size * 0.36, 0, size * 0.36);
    bGrad.addColorStop(0, species.primaryColor);
    bGrad.addColorStop(1, species.secondaryColor);
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.ellipse(-size * 0.14, size * 0.04, size * 0.52, size * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // ICONIC TRANSPARENT GLASS FOREHEAD DOME!
    const domeGrad = ctx.createRadialGradient(size * 0.32, -size * 0.18, 2, size * 0.26, -size * 0.04, size * 0.44);
    domeGrad.addColorStop(0, 'rgba(224, 242, 254, 0.46)');
    domeGrad.addColorStop(0.65, 'rgba(148, 163, 184, 0.22)');
    domeGrad.addColorStop(1, 'rgba(56, 189, 248, 0.38)');
    ctx.fillStyle = domeGrad;
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(size * 0.3, -size * 0.04, size * 0.38, size * 0.32, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Twin GLOWING EMERALD-GREEN upward-gazing tubular barrel eyes inside the glass head!
    ctx.shadowColor = '#34d399';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.ellipse(size * 0.26, -size * 0.08, size * 0.09, size * 0.15, -0.1, 0, Math.PI * 2);
    ctx.ellipse(size * 0.42, -size * 0.06, size * 0.08, size * 0.14, 0.08, 0, Math.PI * 2);
    ctx.fill();
    // Bright neon lens caps on top of each barrel eye
    ctx.fillStyle = '#a7f3d0';
    ctx.beginPath();
    ctx.arc(size * 0.26, -size * 0.18, size * 0.065, 0, Math.PI * 2);
    ctx.arc(size * 0.42, -size * 0.16, size * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Two tiny dark nostril dots in front (often mistaken for eyes in real life!)
    ctx.fillStyle = '#020617';
    ctx.beginPath();
    ctx.arc(size * 0.58, size * 0.04, Math.max(1.2, size * 0.04), 0, Math.PI * 2);
    ctx.fill();
    return true;
  }

  // --- 13) BLOBFISH / RED-LIPPED BATFISH / BLUE STARGAZER ---
  if (species.kind === 'blobfish') {
    const isBatfish = headStyle === 'batfish-lips';
    const isStargazer = headStyle === 'stargazer';
    const wag = Math.sin(phase * 0.85) * size * 0.06;
    ctx.translate(fish.x, fish.y + Math.sin(phase * 0.5) * 1.4);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.45);

    // Tail fin
    ctx.fillStyle = `${species.secondaryColor}cc`;
    ctx.beginPath();
    ctx.moveTo(-size * 0.5, 0);
    ctx.lineTo(-size * 0.88, -size * 0.24 + wag);
    ctx.lineTo(-size * 0.88, size * 0.24 + wag);
    ctx.closePath();
    ctx.fill();

    // Soft rounded teardrop body
    const bfGrad = ctx.createRadialGradient(size * 0.15, -size * 0.18, 2, 0, 0, size * 0.72);
    bfGrad.addColorStop(0, species.accentColor === '#ef4444' ? species.secondaryColor : species.accentColor);
    bfGrad.addColorStop(0.55, species.primaryColor);
    bfGrad.addColorStop(1, species.secondaryColor);
    ctx.fillStyle = bfGrad;
    ctx.beginPath();
    ctx.ellipse(size * 0.04, 0, size * 0.62, size * (isBatfish ? 0.34 : 0.42), 0, 0, Math.PI * 2);
    ctx.fill();

    if (isBatfish) {
      // Red-Lipped Batfish walking limb-fins + ICONIC BRIGHT CRIMSON LIPSTICK!
      ctx.strokeStyle = species.primaryColor;
      ctx.lineWidth = Math.max(2.4, size * 0.12);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(size * 0.06, size * 0.24);
      ctx.lineTo(-size * 0.14, size * 0.52);
      ctx.moveTo(size * 0.28, size * 0.24);
      ctx.lineTo(size * 0.38, size * 0.5);
      ctx.stroke();

      // Famous bright red lipstick lips!
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.ellipse(size * 0.62, size * 0.08, size * 0.13, size * 0.075, -0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#991b1b';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, size * 0.08);
      ctx.lineTo(size * 0.72, size * 0.08);
      ctx.stroke();
      drawRealisticEye(ctx, size * 0.42, -size * 0.14, Math.max(2.2, size * 0.1), scaredLevel, '#fef08a');
    } else if (isStargazer) {
      // Blue Stargazer: spots + upward-looking electric cyan eyes + blue electric arc shimmer
      ctx.fillStyle = 'rgba(103, 232, 249, 0.42)';
      for (let s = 0; s < 6; s += 1) {
        ctx.beginPath();
        ctx.arc(-size * 0.35 + s * size * 0.14, (s % 2 === 0 ? -1 : 1) * size * 0.12, size * 0.045, 0, Math.PI * 2);
        ctx.fill();
      }
      drawRealisticEye(ctx, size * 0.34, -size * 0.3, Math.max(2.4, size * 0.11), scaredLevel, '#67e8f9');
      drawRealisticEye(ctx, size * 0.48, -size * 0.25, Math.max(2, size * 0.09), scaredLevel, '#67e8f9');
    } else {
      // Classic endearing Blobfish: drooping nose & grumpy-cute downturned mouth!
      ctx.fillStyle = species.secondaryColor;
      ctx.beginPath();
      ctx.ellipse(size * 0.52, size * 0.06, size * 0.16, size * 0.14, 0.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#be185d';
      ctx.lineWidth = Math.max(1.5, size * 0.06);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(size * 0.48, size * 0.26, size * 0.16, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      drawRealisticEye(ctx, size * 0.36, -size * 0.12, Math.max(2.2, size * 0.095), scaredLevel, '#ffffff');
    }
    return true;
  }

  // --- 14) ANGLERFISH & FANGTOOTH (Bioluminescent lantern lure + translucent needle fangs!) ---
  if (species.kind === 'anglerfish') {
    const isFangtooth = headStyle === 'fangtooth';
    const wag = Math.sin(phase * 0.9) * size * 0.07;
    const lureBob = Math.sin(phase * 1.2) * size * 0.08;
    ctx.translate(fish.x, fish.y);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.5);

    // Ragged deep-sea tail fin
    ctx.fillStyle = `${species.primaryColor}cc`;
    ctx.beginPath();
    ctx.moveTo(-size * 0.48, 0);
    ctx.lineTo(-size * 0.92, -size * 0.34 + wag);
    ctx.lineTo(-size * 0.78, wag * 0.4);
    ctx.lineTo(-size * 0.92, size * 0.34 + wag);
    ctx.closePath();
    ctx.fill();

    // Globular dark abyssal torso
    const aGrad = ctx.createRadialGradient(size * 0.1, -size * 0.2, 2, 0, 0, size * 0.68);
    aGrad.addColorStop(0, species.primaryColor);
    aGrad.addColorStop(0.75, species.secondaryColor);
    aGrad.addColorStop(1, '#020617');
    ctx.fillStyle = aGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, size * 0.58, size * (isFangtooth ? 0.42 : 0.48), 0, 0, Math.PI * 2);
    ctx.fill();

    // Fierce gaping abyssal jaw & translucent crystal needle teeth
    ctx.fillStyle = '#020617';
    ctx.beginPath();
    ctx.moveTo(size * 0.22, size * 0.04);
    ctx.quadraticCurveTo(size * 0.58, -size * 0.06, size * 0.62, size * 0.14);
    ctx.quadraticCurveTo(size * 0.48, size * 0.36, size * 0.2, size * 0.26);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
    const toothCount = isFangtooth ? 4 : 5;
    for (let t = 0; t < toothCount; t += 1) {
      const tx = size * (0.28 + t * 0.075);
      const tLen = isFangtooth ? size * 0.18 : size * 0.11;
      // Lower upward fangs
      ctx.beginPath();
      ctx.moveTo(tx, size * 0.26);
      ctx.lineTo(tx + size * 0.025, size * 0.26 - tLen);
      ctx.lineTo(tx + size * 0.05, size * 0.24);
      ctx.closePath();
      ctx.fill();
      // Upper downward fangs
      ctx.beginPath();
      ctx.moveTo(tx + size * 0.02, size * 0.02);
      ctx.lineTo(tx + size * 0.04, size * 0.02 + tLen * 0.78);
      ctx.lineTo(tx + size * 0.065, size * 0.02);
      ctx.closePath();
      ctx.fill();
    }

    if (!isFangtooth) {
      // Iconic arching bioluminescent illicium fishing rod & glowing esca lantern!
      const lureX = size * 0.86;
      const lureY = -size * 0.12 + lureBob;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1.4, size * 0.045);
      ctx.beginPath();
      ctx.moveTo(size * 0.18, -size * 0.4);
      ctx.bezierCurveTo(size * 0.48, -size * 0.85, size * 0.95, -size * 0.55, lureX, lureY);
      ctx.stroke();

      // Radiant cyan glowing esca bulb
      const escaGlow = ctx.createRadialGradient(lureX, lureY, 1, lureX, lureY, size * 0.34);
      escaGlow.addColorStop(0, '#ffffff');
      escaGlow.addColorStop(0.32, '#67e8f9');
      escaGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = escaGlow;
      ctx.beginPath();
      ctx.arc(lureX, lureY, size * 0.34, 0, Math.PI * 2);
      ctx.fill();
    }

    drawRealisticEye(ctx, size * 0.3, -size * 0.18, Math.max(2.2, size * 0.09), scaredLevel, traits?.eyeColor ?? '#bae6fd');
    return true;
  }

  // --- 15) CRUSTACEANS (Cleaner Shrimp, Ornate Spiny Lobster, Peacock Mantis Shrimp, Giant Spider Crab) ---
  if (species.kind === 'crustacean') {
    const legCycle = phase * 1.4;
    ctx.translate(fish.x, fish.y + Math.sin(phase * 0.6) * 1.2);
    ctx.scale(yawSign, 1);
    ctx.rotate(smoothPitch * 0.35);

    if (headStyle === 'crab') {
      // Japanese Giant Spider Crab with 8 long white-banded jointed spider legs + twin claws!
      for (let side = -1; side <= 1; side += 2) {
        for (let leg = 0; leg < 4; leg += 1) {
          const swing = Math.sin(legCycle + leg * 1.1 + side) * size * 0.08;
          const kx = side * size * (0.45 + leg * 0.14);
          const ky = -size * 0.25 + leg * size * 0.14 + swing;
          const fx = side * size * (0.85 + leg * 0.16);
          const fy = size * (0.35 + leg * 0.12) - swing * 0.5;
          ctx.strokeStyle = species.primaryColor;
          ctx.lineWidth = Math.max(2, size * 0.065);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(side * size * 0.2, size * (0.02 + leg * 0.06));
          ctx.lineTo(kx, ky);
          ctx.lineTo(fx, fy);
          ctx.stroke();

          // Cream joint band
          ctx.fillStyle = species.accentColor;
          ctx.beginPath();
          ctx.arc(kx, ky, size * 0.04, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Armored triangular carapace
      const cGrad = ctx.createRadialGradient(0, -size * 0.12, 2, 0, 0, size * 0.45);
      cGrad.addColorStop(0, '#fb923c');
      cGrad.addColorStop(0.65, species.primaryColor);
      cGrad.addColorStop(1, species.secondaryColor);
      ctx.fillStyle = cGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, size * 0.36, size * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();

      // Stalked eyes
      drawRealisticEye(ctx, -size * 0.11, -size * 0.26, Math.max(1.8, size * 0.065), scaredLevel, '#fef3c7');
      drawRealisticEye(ctx, size * 0.11, -size * 0.26, Math.max(1.8, size * 0.065), scaredLevel, '#fef3c7');
      return true;
    }

    // Shrimp / Spiny Lobster / Peacock Mantis Shrimp articulated plated body
    const isMantis = headStyle === 'mantis';
    const isLobster = headStyle === 'lobster';

    // Long sweeping antennae
    ctx.strokeStyle = isMantis ? species.accentColor : '#f8fafc';
    ctx.lineWidth = Math.max(1, size * 0.036);
    for (let a = -1; a <= 1; a += 2) {
      const sway = Math.sin(phase * 1.1 + a) * size * 0.14;
      ctx.beginPath();
      ctx.moveTo(size * 0.46, -size * 0.06);
      ctx.quadraticCurveTo(size * 0.95, a * size * 0.32 + sway, size * (isLobster ? 1.45 : 1.25), a * size * 0.44 - sway * 0.4);
      ctx.stroke();
    }

    // Walking legs / swimmerets underneath
    ctx.strokeStyle = isMantis ? species.secondaryColor : species.accentColor;
    ctx.lineWidth = Math.max(1.3, size * 0.05);
    for (let l = 0; l < 5; l += 1) {
      const lx = size * (0.28 - l * 0.16);
      const kick = Math.sin(legCycle + l * 0.8) * size * 0.09;
      ctx.beginPath();
      ctx.moveTo(lx, size * 0.12);
      ctx.lineTo(lx - size * 0.06 + kick, size * 0.38);
      ctx.stroke();
    }

    // Tail fan
    ctx.fillStyle = isMantis ? species.accentColor : species.secondaryColor;
    ctx.beginPath();
    ctx.moveTo(-size * 0.56, 0);
    ctx.lineTo(-size * 0.92, -size * 0.24);
    ctx.lineTo(-size * 0.92, size * 0.24);
    ctx.closePath();
    ctx.fill();

    // Segmented armored carapace & abdomen
    for (let seg = 0; seg < 5; seg += 1) {
      const sx = size * (0.34 - seg * 0.2);
      const sy = seg === 0 ? -size * 0.02 : size * 0.02 * seg;
      const rx = size * (seg === 0 ? 0.28 : 0.16 - seg * 0.014);
      const ry = size * (seg === 0 ? 0.22 : 0.19 - seg * 0.018);
      ctx.fillStyle = isMantis
        ? seg % 2 === 0
          ? species.primaryColor
          : species.secondaryColor
        : seg % 2 === 0
          ? species.primaryColor
          : species.secondaryColor;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, -0.08 * seg, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // Mantis shrimp iconic folded peacock hammer-clubs!
    if (isMantis) {
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = Math.max(2.2, size * 0.1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(size * 0.42, size * 0.08);
      ctx.lineTo(size * 0.68, size * 0.22);
      ctx.lineTo(size * 0.48, size * 0.28);
      ctx.stroke();
    }

    drawRealisticEye(ctx, size * 0.48, -size * 0.18, Math.max(2, size * 0.09), scaredLevel, traits?.eyeColor ?? '#38bdf8');
    return true;
  }

  return false;
}
