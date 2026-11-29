import React, { useEffect, useMemo, useRef } from 'react';
import { AudioWaveform, Compass, FlaskConical, Radio, Sparkles } from 'lucide-react';
import {
  classifyAcousticSignature,
  createIdleTelemetry,
  frequencyToNote,
} from '../../core/acoustics';
import { formatDuration } from '../../core/QuietEngine';
import { getStatusAccent, getStatusLabel, ThemeVisualProps } from './themeProps';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface GeodesicMesh {
  vertices: Vec3[];
  edges: [number, number][];
}

/** Builds a subdivided unit icosahedron (42 vertices, 120 edges) for the 3D holographic core. */
function buildGeodesicMesh(): GeodesicMesh {
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawVerts: Vec3[] = [
    { x: -1, y: phi, z: 0 },
    { x: 1, y: phi, z: 0 },
    { x: -1, y: -phi, z: 0 },
    { x: 1, y: -phi, z: 0 },
    { x: 0, y: -1, z: phi },
    { x: 0, y: 1, z: phi },
    { x: 0, y: -1, z: -phi },
    { x: 0, y: 1, z: -phi },
    { x: phi, y: 0, z: -1 },
    { x: phi, y: 0, z: 1 },
    { x: -phi, y: 0, z: -1 },
    { x: -phi, y: 0, z: 1 },
  ].map((v) => {
    const l = Math.hypot(v.x, v.y, v.z);
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  });

  const baseFaces: [number, number, number][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  const vertices = [...rawVerts];
  const midpointCache = new Map<string, number>();

  const getMidpoint = (a: number, b: number): number => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    const existing = midpointCache.get(key);
    if (existing !== undefined) return existing;
    const va = vertices[a];
    const vb = vertices[b];
    const mx = (va.x + vb.x) * 0.5;
    const my = (va.y + vb.y) * 0.5;
    const mz = (va.z + vb.z) * 0.5;
    const len = Math.hypot(mx, my, mz) || 1;
    const idx = vertices.length;
    vertices.push({ x: mx / len, y: my / len, z: mz / len });
    midpointCache.set(key, idx);
    return idx;
  };

  const edgeSet = new Set<string>();
  const edges: [number, number][] = [];
  const addEdge = (a: number, b: number) => {
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (!edgeSet.has(k)) {
      edgeSet.add(k);
      edges.push(a < b ? [a, b] : [b, a]);
    }
  };

  for (const [a, b, c] of baseFaces) {
    const ab = getMidpoint(a, b);
    const bc = getMidpoint(b, c);
    const ca = getMidpoint(c, a);
    const subFaces: [number, number, number][] = [
      [a, ab, ca],
      [b, bc, ab],
      [c, ca, bc],
      [ab, bc, ca],
    ];
    for (const [f0, f1, f2] of subFaces) {
      addEdge(f0, f1);
      addEdge(f1, f2);
      addEdge(f2, f0);
    }
  }

  return { vertices, edges };
}

function heatColor(v: number, alpha = 1): string {
  const clamped = Math.min(1, Math.max(0, v));
  if (clamped < 0.35) {
    const t = clamped / 0.35;
    const r = Math.round(14 + t * 42);
    const g = Math.round(165 + t * 48);
    const b = Math.round(233 - t * 40);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clamped < 0.7) {
    const t = (clamped - 0.35) / 0.35;
    const r = Math.round(56 + t * 195);
    const g = Math.round(213 - t * 22);
    const b = Math.round(193 - t * 155);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const t = (clamped - 0.7) / 0.3;
  const r = Math.round(251 - t * 3);
  const g = Math.round(191 - t * 105);
  const b = Math.round(38 + t * 144);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const TERRAIN_ROWS = 26;
const TERRAIN_COLS = 20;

export const HoloAcousticTheme: React.FC<ThemeVisualProps> = ({
  snapshot,
  settings,
  bands,
  audioLive = false,
  liveRawDb,
  telemetry,
  classification,
  onOpenAcousticLab,
}) => {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waterfallCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const mesh = useMemo(() => buildGeodesicMesh(), []);
  const activeTelemetry = telemetry ?? createIdleTelemetry();
  const displayDb = audioLive && typeof liveRawDb === 'number' ? liveRawDb : snapshot.currentDb;
  const activeClass =
    classification ??
    classifyAcousticSignature({
      rawDb: displayDb,
      baselineDb: settings.baselineDb,
      warningDb: settings.warningDb,
      breachDb: settings.breachDb,
      dbAttackRate: 0,
      telemetry: activeTelemetry,
    });

  const stateRef = useRef({
    snapshot,
    settings,
    bands,
    audioLive,
    displayDb,
    telemetry: activeTelemetry,
    classification: activeClass,
  });
  stateRef.current = {
    snapshot,
    settings,
    bands,
    audioLive,
    displayDb,
    telemetry: activeTelemetry,
    classification: activeClass,
  };

  // Interactive 3D orbit camera state
  const cameraRef = useRef({
    yaw: 0,
    pitch: 0.42,
    targetYaw: 0,
    targetPitch: 0.42,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  // Scrolling 3D terrain history ring buffer (26 rows x 20 bands)
  const terrainRef = useRef<number[][]>(
    Array.from({ length: TERRAIN_ROWS }, () => Array(TERRAIN_COLS).fill(0.05)),
  );
  // Mini waterfall buffer (90 columns x 20 bands)
  const waterfallRef = useRef<number[][]>(
    Array.from({ length: 90 }, () => Array(20).fill(0.04)),
  );

  // Main 3D Holographic Canvas loop
  useEffect(() => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;

    let rafId = 0;
    let lastSlicePush = 0;
    let lastTime = performance.now();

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
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      const t = now * 0.001;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;

      const {
        snapshot: snap,
        settings: cfg,
        bands: curBands,
        displayDb: curDb,
        telemetry: curTel,
      } = stateRef.current;

      const cam = cameraRef.current;
      if (!cam.dragging) {
        cam.targetYaw = Math.sin(t * 0.28) * 0.24;
      }
      cam.yaw += (cam.targetYaw - cam.yaw) * Math.min(1, dt * 6);
      cam.pitch += (cam.targetPitch - cam.pitch) * Math.min(1, dt * 6);

      // Push terrain & waterfall slices at ~18 Hz
      if (now - lastSlicePush >= 55) {
        lastSlicePush = now;
        const row = Array.from({ length: TERRAIN_COLS }, (_, i) => curBands[i] ?? 0.04);
        terrainRef.current.pop();
        terrainRef.current.unshift(row);

        waterfallRef.current.shift();
        waterfallRef.current.push(row);
      }

      const energy = Math.min(
        1,
        Math.max(0.05, (curDb - cfg.baselineDb + 4) / Math.max(16, cfg.breachDb - cfg.baselineDb + 12)),
      );
      const accent = getStatusAccent(snap.status);
      const lightMode = cfg.displayMode === 'light';

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      // Deep holographic backdrop glow
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 20, w * 0.5, h * 0.48, Math.max(w, h) * 0.72);
      if (lightMode) {
        bg.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
        bg.addColorStop(0.55, 'rgba(99, 102, 241, 0.06)');
        bg.addColorStop(1, 'rgba(241, 245, 249, 0)');
      } else {
        bg.addColorStop(0, snap.status === 'breach' ? 'rgba(244, 63, 94, 0.22)' : 'rgba(14, 165, 233, 0.18)');
        bg.addColorStop(0.5, 'rgba(88, 28, 135, 0.11)');
        bg.addColorStop(1, 'rgba(2, 6, 16, 0)');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const cosY = Math.cos(cam.yaw);
      const sinY = Math.sin(cam.yaw);
      const cosP = Math.cos(cam.pitch);
      const sinP = Math.sin(cam.pitch);
      const fov = Math.min(w, h) * 0.92;
      const cx = w * 0.5;
      const cy = h * 0.46;

      const project = (x: number, y: number, z: number) => {
        // Rotate Y then X
        const rx = x * cosY - z * sinY;
        const rz1 = x * sinY + z * cosY;
        const ry = y * cosP - rz1 * sinP;
        const rz = y * sinP + rz1 * cosP;
        const depth = rz + 4.4;
        if (depth <= 0.4) return null;
        const scale = fov / depth;
        return {
          sx: cx + rx * scale,
          sy: cy + ry * scale,
          depth,
          scale,
        };
      };

      // 1) 3D Perspective Scrolling Acoustic Frequency Terrain
      const rows = terrainRef.current;
      const projectedGrid: ({ sx: number; sy: number; val: number } | null)[][] = [];
      for (let r = 0; r < TERRAIN_ROWS; r += 1) {
        const z = -1.7 + (r / (TERRAIN_ROWS - 1)) * 4.1;
        const rowPts: ({ sx: number; sy: number; val: number } | null)[] = [];
        for (let c = 0; c < TERRAIN_COLS; c += 1) {
          const nx = (c / (TERRAIN_COLS - 1)) * 2 - 1;
          const x = nx * 2.95;
          const val = rows[r][c] ?? 0.04;
          const ridgeBoost = Math.pow(val, 1.35) * (0.95 + energy * 0.75);
          const y = 0.88 - ridgeBoost;
          const p = project(x, y, z);
          rowPts.push(p ? { sx: p.sx, sy: p.sy, val } : null);
        }
        projectedGrid.push(rowPts);
      }

      // Draw longitudinal wireframe lines (subtle depth columns)
      ctx.lineWidth = 0.85;
      for (let c = 0; c < TERRAIN_COLS; c += 2) {
        ctx.beginPath();
        let started = false;
        for (let r = TERRAIN_ROWS - 1; r >= 0; r -= 1) {
          const pt = projectedGrid[r][c];
          if (!pt) continue;
          if (!started) {
            ctx.moveTo(pt.sx, pt.sy);
            started = true;
          } else {
            ctx.lineTo(pt.sx, pt.sy);
          }
        }
        ctx.strokeStyle = lightMode ? 'rgba(30, 64, 175, 0.14)' : 'rgba(56, 189, 248, 0.14)';
        ctx.stroke();
      }

      // Draw back-to-front frequency ridge lines with neon heat gradient
      for (let r = TERRAIN_ROWS - 1; r >= 0; r -= 1) {
        const depthFade = 1 - r / TERRAIN_ROWS;
        const rowPts = projectedGrid[r];
        let rowPeak = 0;
        for (let c = 0; c < TERRAIN_COLS; c += 1) {
          const v = rowPts[c]?.val ?? 0;
          if (v > rowPeak) rowPeak = v;
        }
        ctx.beginPath();
        let started = false;
        for (let c = 0; c < TERRAIN_COLS; c += 1) {
          const pt = rowPts[c];
          if (!pt) continue;
          if (!started) {
            ctx.moveTo(pt.sx, pt.sy);
            started = true;
          } else {
            ctx.lineTo(pt.sx, pt.sy);
          }
        }
        ctx.strokeStyle = heatColor(rowPeak * 0.85 + energy * 0.2, 0.14 + depthFade * 0.65);
        ctx.lineWidth = r === 0 ? 2.4 : 1.0 + depthFade * 0.8;
        ctx.stroke();

        // Spark nodes on front-most live crests
        if (r < 4) {
          for (let c = 0; c < TERRAIN_COLS; c += 1) {
            const pt = rowPts[c];
            if (pt && pt.val > 0.36) {
              ctx.fillStyle = heatColor(pt.val, (1 - r * 0.22) * 0.85);
              ctx.beginPath();
              ctx.arc(pt.sx, pt.sy, 1.8 + pt.val * 2.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      // 2) 3D Orbiting Gyroscopic Rings around the Holographic Core
      const coreY = -0.34;
      const coreZ = 0.05;
      const drawGyroRing = (radius: number, tiltA: number, tiltB: number, speed: number, color: string) => {
        ctx.beginPath();
        const segs = 72;
        for (let i = 0; i <= segs; i += 1) {
          const a = (i / segs) * Math.PI * 2 + t * speed;
          let x = Math.cos(a) * radius;
          let y = Math.sin(a) * radius * Math.cos(tiltA);
          let z = Math.sin(a) * radius * Math.sin(tiltA);
          // Second tilt around Z
          const tx = x * Math.cos(tiltB) - y * Math.sin(tiltB);
          const ty = x * Math.sin(tiltB) + y * Math.cos(tiltB);
          x = tx;
          y = ty;
          const p = project(x, coreY + y, coreZ + z);
          if (!p) continue;
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      };

      const ringRadius = 1.05 + energy * 0.18;
      drawGyroRing(ringRadius, 1.15, 0.35 + Math.sin(t * 0.7) * 0.2, 0.55, 'rgba(56, 189, 248, 0.36)');
      drawGyroRing(ringRadius * 1.18, 0.75, -0.55 + Math.cos(t * 0.5) * 0.2, -0.38, 'rgba(167, 139, 250, 0.28)');

      // 3) 3D Displaced Geodesic Acoustic Core
      const spinY = t * (0.45 + energy * 0.9);
      const spinX = t * 0.26;
      const cosSY = Math.cos(spinY);
      const sinSY = Math.sin(spinY);
      const cosSX = Math.cos(spinX);
      const sinSX = Math.sin(spinX);
      const baseRadius = 0.66 + energy * 0.16;

      const projVerts = mesh.vertices.map((v, idx) => {
        const bandVal = curBands[idx % curBands.length] ?? 0.05;
        const waveVal = curTel.wave[idx % curTel.wave.length] ?? 0;
        const disp = baseRadius + bandVal * 0.32 + Math.abs(waveVal) * 0.08;
        const vx = v.x * disp;
        const vy = v.y * disp;
        const vz = v.z * disp;
        // Local core spin
        const rx = vx * cosSY - vz * sinSY;
        const rz1 = vx * sinSY + vz * cosSY;
        const ry = vy * cosSX - rz1 * sinSX;
        const rz = vy * sinSX + rz1 * cosSX;
        const p = project(rx, coreY + ry, coreZ + rz);
        return p ? { ...p, bandVal } : null;
      });

      // Inner glowing plasma sphere aura
      const coreCenter = project(0, coreY, coreZ);
      if (coreCenter) {
        const auraR = coreCenter.scale * (0.68 + energy * 0.32);
        const coreGrad = ctx.createRadialGradient(
          coreCenter.sx,
          coreCenter.sy,
          auraR * 0.08,
          coreCenter.sx,
          coreCenter.sy,
          auraR,
        );
        coreGrad.addColorStop(0, `${accent}55`);
        coreGrad.addColorStop(0.55, 'rgba(56, 189, 248, 0.18)');
        coreGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(coreCenter.sx, coreCenter.sy, auraR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Depth-sorted edges of the 3D acoustic sphere
      const sortedEdges = mesh.edges
        .map(([a, b]) => {
          const pa = projVerts[a];
          const pb = projVerts[b];
          if (!pa || !pb) return null;
          return {
            pa,
            pb,
            avgDepth: (pa.depth + pb.depth) * 0.5,
            val: (pa.bandVal + pb.bandVal) * 0.5,
          };
        })
        .filter((e): e is NonNullable<typeof e> => e !== null)
        .sort((a, b) => b.avgDepth - a.avgDepth);

      for (const edge of sortedEdges) {
        const frontness = Math.min(1, Math.max(0.16, 1 - (edge.avgDepth - 3.4) / 2.2));
        ctx.strokeStyle = heatColor(edge.val * 0.8 + energy * 0.25, frontness * 0.82);
        ctx.lineWidth = 0.8 + frontness * 1.4;
        ctx.beginPath();
        ctx.moveTo(edge.pa.sx, edge.pa.sy);
        ctx.lineTo(edge.pb.sx, edge.pb.sy);
        ctx.stroke();
      }

      // Highlight glowing vertices on the front hemisphere
      for (const pv of projVerts) {
        if (!pv) continue;
        const front = Math.min(1, Math.max(0, 1 - (pv.depth - 3.5) / 1.9));
        if (front > 0.35) {
          ctx.fillStyle = heatColor(pv.bandVal + 0.15, front * 0.92);
          ctx.beginPath();
          ctx.arc(pv.sx, pv.sy, 1.4 + pv.bandVal * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();

      // 4) Update mini Triggered Oscilloscope canvas
      const scopeCanvas = scopeCanvasRef.current;
      if (scopeCanvas) {
        const sctx = scopeCanvas.getContext('2d');
        const sw = scopeCanvas.clientWidth;
        const sh = scopeCanvas.clientHeight;
        if (sctx && sw > 0 && sh > 0) {
          const nextSW = Math.floor(sw * dpr);
          const nextSH = Math.floor(sh * dpr);
          if (scopeCanvas.width !== nextSW || scopeCanvas.height !== nextSH) {
            scopeCanvas.width = nextSW;
            scopeCanvas.height = nextSH;
          }
          sctx.save();
          sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          sctx.clearRect(0, 0, sw, sh);

          // Center hairline
          sctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
          sctx.lineWidth = 1;
          sctx.beginPath();
          sctx.moveTo(0, sh * 0.5);
          sctx.lineTo(sw, sh * 0.5);
          sctx.stroke();

          const wave = curTel.wave;
          sctx.beginPath();
          for (let i = 0; i < wave.length; i += 1) {
            const px = (i / Math.max(1, wave.length - 1)) * sw;
            const py = sh * 0.5 - wave[i] * (sh * 0.42);
            if (i === 0) sctx.moveTo(px, py);
            else sctx.lineTo(px, py);
          }
          sctx.strokeStyle = stateRef.current.classification.color;
          sctx.lineWidth = 2;
          sctx.shadowColor = stateRef.current.classification.color;
          sctx.shadowBlur = 8;
          sctx.stroke();
          sctx.restore();
        }
      }

      // 5) Update mini 2D Spectrogram Waterfall canvas
      const wfCanvas = waterfallCanvasRef.current;
      if (wfCanvas) {
        const wctx = wfCanvas.getContext('2d');
        const ww = wfCanvas.clientWidth;
        const wh = wfCanvas.clientHeight;
        if (wctx && ww > 0 && wh > 0) {
          const nextWW = Math.floor(ww * dpr);
          const nextWH = Math.floor(wh * dpr);
          if (wfCanvas.width !== nextWW || wfCanvas.height !== nextWH) {
            wfCanvas.width = nextWW;
            wfCanvas.height = nextWH;
          }
          wctx.save();
          wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          wctx.clearRect(0, 0, ww, wh);
          const cols = waterfallRef.current;
          const colW = ww / cols.length;
          const rowH = wh / 20;
          for (let x = 0; x < cols.length; x += 1) {
            const bandsCol = cols[x];
            for (let b = 0; b < 20; b += 1) {
              const v = bandsCol[b] ?? 0.04;
              if (v < 0.06) continue;
              wctx.fillStyle = heatColor(v, 0.25 + v * 0.75);
              wctx.fillRect(x * colW, wh - (b + 1) * rowH, Math.ceil(colW + 0.5), Math.ceil(rowH + 0.4));
            }
          }
          wctx.restore();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [mesh]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    cameraRef.current.dragging = true;
    cameraRef.current.lastX = e.clientX;
    cameraRef.current.lastY = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const cam = cameraRef.current;
    if (!cam.dragging) return;
    const dx = e.clientX - cam.lastX;
    const dy = e.clientY - cam.lastY;
    cam.lastX = e.clientX;
    cam.lastY = e.clientY;
    cam.targetYaw = Math.max(-1.2, Math.min(1.2, cam.targetYaw + dx * 0.006));
    cam.targetPitch = Math.max(0.05, Math.min(1.05, cam.targetPitch + dy * 0.005));
  };

  const handlePointerUp = () => {
    cameraRef.current.dragging = false;
  };

  const noteName = frequencyToNote(activeTelemetry.pitchHz);

  return (
    <div
      className="holo-theme"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <canvas ref={mainCanvasRef} className="theme-canvas holo-canvas" />

      {/* Top center floating holographic HUD */}
      <div className="holo-top-hud">
        <div className={`status-pill ${snapshot.running ? snapshot.status : 'idle'}`}>
          <Sparkles size={15} />
          <span>{getStatusLabel(snapshot.status, snapshot.graceRemainingSeconds)}</span>
        </div>

        <div className="holo-readout-row">
          <div className="holo-big-db tabular-nums">
            {audioLive || snapshot.running || snapshot.totalSeconds > 0
              ? displayDb.toFixed(1)
              : '--.-'}
            <small>dB</small>
          </div>
          <div className="holo-streak-box">
            <span>连续安静</span>
            <strong className="tabular-nums">{formatDuration(snapshot.currentStreakSeconds)}</strong>
          </div>
          {onOpenAcousticLab && (
            <button
              type="button"
              className="btn holo-lab-trigger"
              onClick={(e) => {
                e.stopPropagation();
                onOpenAcousticLab();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              title="打开全屏声学频谱实验室与测试信号发生器（快捷键 L）"
            >
              <FlaskConical size={14} />
              <span>声学实验室 (L)</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom-left: Live Oscilloscope + AI Sound Signature Classifier */}
      <aside className="holo-card holo-card--left glass-panel" onPointerDown={(e) => e.stopPropagation()}>
        <div className="holo-card-head">
          <span className="holo-card-title">
            <AudioWaveform size={13} />
            实时示波器 · 声纹识别
          </span>
          <span className="holo-card-meta tabular-nums">
            {activeTelemetry.pitchHz > 0
              ? `${Math.round(activeTelemetry.pitchHz)} Hz · ${noteName}`
              : 'NO PITCH'}
          </span>
        </div>
        <div className="holo-scope-wrap">
          <canvas ref={scopeCanvasRef} className="holo-mini-canvas" />
        </div>
        <div className="holo-ai-row">
          <span
            className="holo-ai-badge"
            style={{
              color: activeClass.color,
              borderColor: `${activeClass.color}55`,
              background: `${activeClass.color}16`,
            }}
          >
            <Radio size={11} />
            {activeClass.label}
          </span>
          <span className="holo-ai-conf tabular-nums">
            {Math.round(activeClass.confidence * 100)}%
          </span>
        </div>
      </aside>

      {/* Bottom-right: Live 2D Waterfall Spectrogram + DSP Metrics */}
      <aside className="holo-card holo-card--right glass-panel" onPointerDown={(e) => e.stopPropagation()}>
        <div className="holo-card-head">
          <span className="holo-card-title">
            <Compass size={13} />
            热力瀑布图 · 声学遥测
          </span>
          <span className="holo-card-meta">拖曳画面可旋转 3D 视角</span>
        </div>
        <div className="holo-scope-wrap">
          <canvas ref={waterfallCanvasRef} className="holo-mini-canvas" />
        </div>
        <div className="holo-dsp-grid tabular-nums">
          <div>
            <span>频谱质心</span>
            <b>{activeTelemetry.centroidHz > 0 ? `${Math.round(activeTelemetry.centroidHz)} Hz` : '--'}</b>
          </div>
          <div>
            <span>波峰因数</span>
            <b>+{activeTelemetry.crestDb.toFixed(1)} dB</b>
          </div>
          <div>
            <span>平坦度</span>
            <b>{(activeTelemetry.flatness * 100).toFixed(0)}%</b>
          </div>
          <div>
            <span>过零率</span>
            <b>{(activeTelemetry.zcr * 100).toFixed(1)}%</b>
          </div>
        </div>
      </aside>
    </div>
  );
};
