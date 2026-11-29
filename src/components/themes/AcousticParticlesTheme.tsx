import React, { useEffect, useRef } from 'react';
import { StageHero } from '../StageHero';
import { ThemeVisualProps } from './themeProps';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hueShift: number;
  phase: number;
}

interface Ripple {
  radius: number;
  alpha: number;
}

export const AcousticParticlesTheme: React.FC<ThemeVisualProps> = ({
  snapshot,
  settings,
  audioLive = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ snapshot, settings });
  stateRef.current = { snapshot, settings };

  const particlesRef = useRef<Particle[]>([]);
  const ripplesRef = useRef<Ripple[]>([]);

  useEffect(() => {
    if (particlesRef.current.length === 0) {
      particlesRef.current = Array.from({ length: 82 }, () => ({
        x: 0.06 + Math.random() * 0.88,
        y: 0.08 + Math.random() * 0.84,
        vx: (Math.random() - 0.5) * 0.055,
        vy: (Math.random() - 0.5) * 0.055,
        radius: 3.5 + Math.random() * 7,
        hueShift: Math.random() * 34 - 17,
        phase: Math.random() * Math.PI * 2,
      }));
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;
    let last = performance.now();
    let previousStatus = stateRef.current.snapshot.status;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.max(1, Math.floor(parent.clientWidth * dpr));
      const nextH = Math.max(1, Math.floor(parent.clientHeight * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      canvas.style.width = `${parent.clientWidth}px`;
      canvas.style.height = `${parent.clientHeight}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const timeSec = now / 1000;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      const { snapshot: snap, settings: cfg } = stateRef.current;
      const lightMode = cfg.displayMode === 'light';
      const isBreach = snap.status === 'breach';
      const isGrace = snap.status === 'grace-buffer';
      const isWarn = snap.status === 'warning';
      const isNoisy = isBreach || isGrace;

      if (isBreach && previousStatus !== 'breach') {
        ripplesRef.current.push({ radius: 40, alpha: 0.6 });
        ripplesRef.current.push({ radius: 4, alpha: 0.4 });
      }
      previousStatus = snap.status;

      const energy = Math.min(
        1,
        Math.max(
          0.04,
          (snap.currentDb - cfg.baselineDb + 6) /
            Math.max(18, cfg.breachDb - cfg.baselineDb + 12),
        ),
      );
      const baseHue = isBreach ? 355 : isGrace ? 32 : isWarn ? 42 : 168;
      const speedMult = 0.55 + energy * 5.8;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Background wash
      const bg = ctx.createRadialGradient(
        w * 0.5,
        h * 0.45,
        Math.min(w, h) * 0.1,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.78,
      );
      if (lightMode) {
        bg.addColorStop(0, isNoisy ? 'rgba(255, 241, 232, 0.85)' : 'rgba(239, 253, 250, 0.9)');
        bg.addColorStop(1, isNoisy ? 'rgba(255, 228, 225, 0.4)' : 'rgba(226, 245, 248, 0.45)');
      } else {
        bg.addColorStop(0, isNoisy ? 'rgba(54, 20, 24, 0.55)' : 'rgba(7, 38, 42, 0.72)');
        bg.addColorStop(1, 'rgba(3, 8, 14, 0)');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Ripples
      ripplesRef.current = ripplesRef.current.filter((ripple) => ripple.alpha > 0.02);
      for (const ripple of ripplesRef.current) {
        ripple.radius += (isBreach ? 420 : 180) * dt;
        ripple.alpha *= 0.965;
        ctx.strokeStyle = `rgba(248, 113, 113, ${ripple.alpha * 0.7})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, ripple.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      const pts = particlesRef.current;

      // Update particles
      for (const p of pts) {
        const flow =
          Math.sin(p.y * 7 + timeSec * 0.7 + p.phase) *
          Math.cos(p.x * 6 - timeSec * 0.55);
        p.vx += Math.cos(flow * Math.PI) * 0.018 * (0.5 + energy * 2.4) * dt * 12;
        p.vy += Math.sin(flow * Math.PI) * 0.014 * (0.5 + energy * 2.4) * dt * 12;

        if (isNoisy && Math.random() < dt * 2.5) {
          p.vx += (Math.random() - 0.5) * 0.4;
          p.vy -= (0.12 + energy * 0.28) * Math.random();
        }
        if (snap.status === 'quiet') {
          p.vx *= 0.994;
          p.vy *= 0.994;
          if (Math.hypot(p.vx, p.vy) < 0.014) {
            p.vx += (Math.random() - 0.5) * 0.02;
            p.vy += (Math.random() - 0.5) * 0.02;
          }
        } else {
          p.vy += 0.22 * energy * dt;
        }

        p.x += p.vx * dt * speedMult;
        p.y += p.vy * dt * speedMult;
        p.phase += dt * (0.7 + energy * 2);

        if (p.x < 0.02) {
          p.x = 0.02;
          p.vx = Math.abs(p.vx) * 0.9;
        } else if (p.x > 0.98) {
          p.x = 0.98;
          p.vx = -Math.abs(p.vx) * 0.9;
        }
        if (p.y < 0.03) {
          p.y = 0.03;
          p.vy = Math.abs(p.vy) * 0.9;
        } else if (p.y > 0.96) {
          p.y = 0.96;
          p.vy = -Math.abs(p.vy) * (isNoisy ? 0.94 : 0.76);
        }
      }

      // Constellation links
      const maxDist = Math.min(w, h) * (isNoisy ? 0.11 : 0.15);
      ctx.lineWidth = 1;
      for (let i = 0; i < pts.length; i += 1) {
        for (let j = i + 1; j < pts.length; j += 1) {
          const dx = (pts[i].x - pts[j].x) * w;
          const dy = (pts[i].y - pts[j].y) * h;
          const dist = Math.hypot(dx, dy);
          if (dist < maxDist) {
            const alpha = (1 - dist / maxDist) * (isNoisy ? 0.18 : 0.16);
            ctx.strokeStyle = `hsla(${baseHue}, 82%, 62%, ${alpha})`;
            ctx.beginPath();
            ctx.moveTo(pts[i].x * w, pts[i].y * h);
            ctx.lineTo(pts[j].x * w, pts[j].y * h);
            ctx.stroke();
          }
        }
      }

      // Glowing motes
      for (const p of pts) {
        const px = p.x * w;
        const py = p.y * h;
        const radius = p.radius * (0.85 + energy * 0.7);
        const hue = baseHue + p.hueShift;

        const glow = ctx.createRadialGradient(px, py, 0, px, py, radius * 2.4);
        glow.addColorStop(0, `hsla(${hue}, 92%, 70%, 0.92)`);
        glow.addColorStop(0.42, `hsla(${hue}, 88%, 58%, 0.32)`);
        glow.addColorStop(1, `hsla(${hue}, 88%, 50%, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, radius * 2.4, 0, Math.PI * 2);
        ctx.fill();

        if (isNoisy) {
          ctx.fillStyle = `hsla(${hue}, 95%, 80%, ${0.4 + energy * 0.4})`;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(1, radius * 0.28), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const vignette = ctx.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, Math.max(w, h) * 0.75);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, lightMode ? 'rgba(20, 60, 60, 0.12)' : 'rgba(0, 4, 8, 0.5)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, w, h);

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  return (
    <div className="particles-theme">
      <canvas ref={canvasRef} className="theme-canvas" />
      <div className="particles-hero">
        <StageHero snapshot={snapshot} settings={settings} audioLive={audioLive} />
      </div>
    </div>
  );
};
