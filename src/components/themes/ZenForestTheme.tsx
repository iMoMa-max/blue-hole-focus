import React, { useEffect, useMemo, useRef } from 'react';
import { Sparkles, Trees } from 'lucide-react';
import { formatDuration } from '../../core/QuietEngine';
import { StageHero } from '../StageHero';
import { ThemeVisualProps } from './themeProps';

interface Firefly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  radius: number;
}

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
}

export const ZenForestTheme: React.FC<ThemeVisualProps> = ({
  snapshot,
  settings,
  audioLive = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ snapshot, settings });
  stateRef.current = { snapshot, settings };

  const firefliesRef = useRef<Firefly[]>([]);
  const stars = useMemo<Star[]>(
    () =>
      Array.from({ length: 70 }, () => ({
        x: Math.random(),
        y: Math.random() * 0.55,
        r: 0.6 + Math.random() * 1.5,
        phase: Math.random() * Math.PI * 2,
      })),
    [],
  );

  useEffect(() => {
    if (firefliesRef.current.length === 0) {
      firefliesRef.current = Array.from({ length: 46 }, () => ({
        x: 0.12 + Math.random() * 0.76,
        y: 0.18 + Math.random() * 0.6,
        vx: (Math.random() - 0.5) * 0.026,
        vy: (Math.random() - 0.5) * 0.026,
        phase: Math.random() * Math.PI * 2,
        radius: 1.6 + Math.random() * 2.4,
      }));
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;
    let last = performance.now();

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

    const drawBranch = (
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      length: number,
      angle: number,
      depth: number,
      windOffset: number,
      growth: number,
      isNoisy: boolean,
      timeSec: number,
    ) => {
      if (depth <= 0 || length < 3.5) return;
      const sway = windOffset * (1 + (7 - depth) * 0.22);
      const endX = x + Math.cos(angle + sway) * length;
      const endY = y + Math.sin(angle + sway) * length;

      ctx.strokeStyle = depth > 3 ? '#4a3327' : depth > 1 ? '#6b4a37' : '#8a6248';
      ctx.lineWidth = Math.max(1.2, depth * 2.1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(endX, endY);
      ctx.stroke();

      if (depth <= 2) {
        const leafCount = depth === 1 ? 6 : 4;
        for (let i = 0; i < leafCount; i += 1) {
          const t = timeSec * (isNoisy ? 6 : 1.5) + i * 1.7 + endX * 0.01;
          const lx = endX + Math.sin(t) * (isNoisy ? 7 : 2.6);
          const ly = endY + Math.cos(t * 0.8) * (isNoisy ? 5 : 1.8);
          const radius = (9 + growth * 14) * (depth === 1 ? 1.12 : 0.82);
          const leafGrad = ctx.createRadialGradient(lx, ly, 0, lx, ly, radius);
          if (isNoisy) {
            leafGrad.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
            leafGrad.addColorStop(1, 'rgba(245, 158, 11, 0.06)');
          } else {
            leafGrad.addColorStop(0, depth === 1 ? 'rgba(110, 231, 183, 0.5)' : 'rgba(52, 211, 153, 0.4)');
            leafGrad.addColorStop(1, 'rgba(16, 185, 129, 0.03)');
          }
          ctx.fillStyle = leafGrad;
          ctx.beginPath();
          ctx.ellipse(lx, ly, radius, radius * 0.72, t * 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const spread = 0.34 + growth * 0.07;
      drawBranch(ctx, endX, endY, length * 0.73, angle - spread, depth - 1, windOffset, growth, isNoisy, timeSec);
      drawBranch(ctx, endX, endY, length * 0.73, angle + spread, depth - 1, windOffset, growth, isNoisy, timeSec);
      if (depth >= 4) {
        drawBranch(ctx, endX, endY, length * 0.62, angle + 0.02, depth - 2, windOffset, growth, isNoisy, timeSec);
      }
    };

    const drawMountain = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      baseY: number,
      amp: number,
      color: string,
      phase: number,
    ) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, baseY);
      for (let x = 0; x <= w; x += 24) {
        const y =
          baseY -
          Math.abs(Math.sin(x * 0.0024 + phase)) * amp -
          Math.sin(x * 0.007 + phase * 2) * amp * 0.22;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };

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

      ctx.save();
      ctx.scale(dpr, dpr);

      const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
      if (lightMode) {
        skyGrad.addColorStop(0, '#e8f7ff');
        skyGrad.addColorStop(0.5, '#d8f3ec');
        skyGrad.addColorStop(1, '#b9e6d5');
      } else {
        skyGrad.addColorStop(0, '#04121d');
        skyGrad.addColorStop(0.5, '#08211d');
        skyGrad.addColorStop(1, '#0a2a22');
      }
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);

      // Moon / morning sun
      const orbX = w * 0.79;
      const orbY = h * 0.19;
      const orbR = Math.min(w, h) * 0.055;
      const orbGlow = ctx.createRadialGradient(orbX, orbY, orbR * 0.2, orbX, orbY, orbR * 4.5);
      if (lightMode) {
        orbGlow.addColorStop(0, 'rgba(255, 251, 235, 0.95)');
        orbGlow.addColorStop(0.3, 'rgba(253, 230, 138, 0.42)');
        orbGlow.addColorStop(1, 'rgba(253, 230, 138, 0)');
      } else {
        orbGlow.addColorStop(0, 'rgba(224, 242, 254, 0.85)');
        orbGlow.addColorStop(0.3, 'rgba(186, 230, 253, 0.22)');
        orbGlow.addColorStop(1, 'rgba(186, 230, 253, 0)');
      }
      ctx.fillStyle = orbGlow;
      ctx.fillRect(0, 0, w, h * 0.6);
      ctx.fillStyle = lightMode ? '#fef9c3' : '#e0f2fe';
      ctx.beginPath();
      ctx.arc(orbX, orbY, orbR, 0, Math.PI * 2);
      ctx.fill();

      if (!lightMode) {
        stars.forEach((star, idx) => {
          const twinkle = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(timeSec * 1.4 + star.phase));
          ctx.fillStyle = `rgba(226, 240, 255, ${twinkle * (isNoisy ? 0.4 : 1)})`;
          ctx.beginPath();
          ctx.arc(star.x * w, star.y * h * 0.7, star.r, 0, Math.PI * 2);
          ctx.fill();
          if (idx % 11 === 0) {
            ctx.strokeStyle = `rgba(226, 240, 255, ${twinkle * 0.4})`;
            ctx.lineWidth = 0.7;
            ctx.beginPath();
            ctx.arc(star.x * w, star.y * h * 0.7, star.r * 3, 0, Math.PI * 2);
            ctx.stroke();
          }
        });
      }

      // Layered mountain ridges
      drawMountain(ctx, w, h, h * 0.58, h * 0.18, lightMode ? 'rgba(110, 160, 170, 0.32)' : 'rgba(11, 48, 55, 0.62)', 1.4);
      drawMountain(ctx, w, h, h * 0.67, h * 0.14, lightMode ? 'rgba(66, 129, 133, 0.35)' : 'rgba(8, 40, 42, 0.82)', 3.1);
      drawMountain(ctx, w, h, h * 0.76, h * 0.1, lightMode ? 'rgba(36, 106, 101, 0.38)' : 'rgba(5, 31, 30, 0.95)', 5.2);

      // Ground
      const groundGrad = ctx.createLinearGradient(0, h * 0.78, 0, h);
      if (lightMode) {
        groundGrad.addColorStop(0, '#86c7a8');
        groundGrad.addColorStop(1, '#3f8f78');
      } else {
        groundGrad.addColorStop(0, '#0a2a21');
        groundGrad.addColorStop(1, '#041510');
      }
      ctx.fillStyle = groundGrad;
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, h * 0.87);
      ctx.quadraticCurveTo(w * 0.24, h * 0.79, w * 0.52, h * 0.855);
      ctx.quadraticCurveTo(w * 0.8, h * 0.92, w, h * 0.84);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Tree
      const growth = Math.min(1, snap.quietSeconds / 900);
      const windAmp = isBreach ? 0.1 : isGrace ? 0.07 : isWarn ? 0.035 : 0.011;
      const windSpeed = isBreach ? 7 : isGrace ? 5 : isWarn ? 3.2 : 1.1;
      const windOffset = Math.sin(timeSec * windSpeed) * windAmp;
      const trunkLength = Math.min(h * 0.32, 238) * (0.7 + growth * 0.38);
      const treeBaseX = w * 0.64;
      const treeBaseY = h * 0.925;

      const treeGlow = ctx.createRadialGradient(treeBaseX, treeBaseY - trunkLength * 1.6, 10, treeBaseX, treeBaseY - trunkLength * 1.6, trunkLength * 2.4);
      treeGlow.addColorStop(0, isNoisy ? 'rgba(245, 158, 11, 0.08)' : 'rgba(52, 211, 153, 0.11)');
      treeGlow.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = treeGlow;
      ctx.fillRect(0, 0, w, h);

      drawBranch(ctx, treeBaseX, treeBaseY, trunkLength, -Math.PI / 2, 7, windOffset, growth, isNoisy, timeSec);

      // Ground grass
      ctx.strokeStyle = lightMode ? 'rgba(20, 90, 68, 0.55)' : 'rgba(16, 185, 129, 0.3)';
      for (let i = 0; i < 42; i += 1) {
        const gx = ((i * 137.5) % 100) / 100 * w;
        const gh = 6 + (i % 5) * 3;
        const sway = Math.sin(timeSec * (isNoisy ? 5 : 1.3) + i) * (isNoisy ? 6 : 1.4);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(gx, h * 0.9);
        ctx.quadraticCurveTo(gx + sway * 0.4, h * 0.9 - gh * 0.6, gx + sway, h * 0.9 - gh);
        ctx.stroke();
      }

      // Fireflies
      const visibleFireflies = Math.max(10, Math.floor(10 + growth * 34));
      firefliesRef.current.slice(0, visibleFireflies).forEach((f, idx) => {
        const speedMult = isBreach ? 5 : isGrace ? 3 : 1;
        f.x += f.vx * dt * speedMult;
        f.y += f.vy * dt * speedMult;
        f.phase += dt * (isNoisy ? 6 : 2.2);
        if (f.x < 0.08 || f.x > 0.92) f.vx *= -1;
        if (f.y < 0.12 || f.y > 0.82) f.vy *= -1;

        const alpha = isBreach
          ? 0.12
          : isGrace
            ? 0.3
            : 0.34 + 0.55 * (0.5 + 0.5 * Math.sin(f.phase + idx));
        const fx = f.x * w;
        const fy = f.y * h;
        const glowRadius = f.radius * (isNoisy ? 6 : 4.5);

        const glow = ctx.createRadialGradient(fx, fy, 0, fx, fy, glowRadius);
        glow.addColorStop(0, `rgba(209, 250, 229, ${alpha})`);
        glow.addColorStop(0.35, `rgba(110, 231, 183, ${alpha * 0.45})`);
        glow.addColorStop(1, 'rgba(110, 231, 183, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(fx, fy, glowRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(240, 253, 244, ${alpha})`;
        ctx.beginPath();
        ctx.arc(fx, fy, Math.max(0.8, f.radius * 0.7), 0, Math.PI * 2);
        ctx.fill();
      });

      // Wind streaks on loud noise
      if (isNoisy) {
        ctx.strokeStyle = `rgba(251, 191, 36, ${isBreach ? 0.2 : 0.12})`;
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 7; i += 1) {
          const y = h * (0.25 + i * 0.09) + Math.sin(timeSec * 2 + i) * 12;
          ctx.beginPath();
          ctx.moveTo(w * (0.06 + i * 0.02), y);
          ctx.quadraticCurveTo(w * 0.4, y - 16, w * 0.72, y + 8);
          ctx.stroke();
        }
      }

      const vignette = ctx.createRadialGradient(w / 2, h * 0.5, h * 0.2, w / 2, h * 0.5, Math.max(w, h) * 0.7);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, lightMode ? 'rgba(20, 60, 50, 0.16)' : 'rgba(0, 6, 4, 0.48)');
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
  }, [stars]);

  const growthPct = Math.min(100, Math.round((snapshot.quietSeconds / 900) * 100));

  return (
    <div className="forest-theme">
      <canvas ref={canvasRef} className="theme-canvas" />
      <div className="forest-hero">
        <StageHero snapshot={snapshot} settings={settings} audioLive={audioLive} />
      </div>

      <div className="forest-growth">
        <div className="forest-growth-head">
          <span className="forest-growth-icon">
            <Trees size={15} />
          </span>
          <div>
            <strong>静谧生态树</strong>
            <span>安静生长 · 本节成长</span>
          </div>
          <b className="tabular-nums">{growthPct}%</b>
        </div>
        <div className="forest-growth-track">
          <i style={{ width: `${Math.max(2, growthPct)}%` }} />
        </div>
        <div className="forest-growth-meta">
          <span>
            <Sparkles size={11} />
            最长连胜 {formatDuration(snapshot.longestStreakSeconds)}
          </span>
          <span>专注能量 +{snapshot.earnedEnergy}</span>
        </div>
      </div>
    </div>
  );
};
