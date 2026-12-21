import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { FishSpecies } from '../core/aquarium';
import { createFish3DInstance, hasFish3DModel } from '../core/fish3d/fish3DFactory';
import {
  getRenderTierBudget,
  type ResolvedRenderTier,
  setActiveRenderTier,
  setGeometryLodScaleOverride,
} from '../core/fish3d/perfProfile';
import { drawBioShowcaseBackdrop } from './fishBioBackdrop';

const BIO_3D_FOV_DEG = 30;
const BIO_3D_TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(BIO_3D_FOV_DEG) * 0.5);

export interface FishBio3DTurntableProps {
  species: FishSpecies;
  renderTier: ResolvedRenderTier;
  onInteractive3DChange?: (active: boolean) => void;
  onFallback: () => void;
}

/**
 * Lazy-loaded interactive 360° Three.js WebGL turntable for FishBioModal.
 * Dynamically imported ONLY when opening the encyclopedia detail card on hardware
 * WebGL devices so initial startup transfers zero `vendor-three` bytes.
 */
const FishBio3DTurntable: React.FC<FishBio3DTurntableProps> = ({
  species,
  renderTier,
  onInteractive3DChange,
  onFallback,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const onInteractiveRef = useRef(onInteractive3DChange);
  onInteractiveRef.current = onInteractive3DChange;
  const onFallbackRef = useRef(onFallback);
  onFallbackRef.current = onFallback;

  const orbitRef = useRef({
    azimuth: 0.36,
    elevation: 0.14,
    defaultAzimuth: 0.36,
    defaultElevation: 0.14,
    velAz: 0,
    velEl: 0,
    dragging: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    lastMoveMs: 0,
    lastInteractMs: 0,
  });

  useEffect(() => {
    const stageEl = stageRef.current;
    const bgCanvas = bgCanvasRef.current;
    const glCanvas = glCanvasRef.current;
    if (!stageEl || !bgCanvas || !glCanvas) return;

    if (typeof WebGLRenderingContext === 'undefined' || !hasFish3DModel(species)) {
      onInteractiveRef.current?.(false);
      onFallbackRef.current();
      return;
    }

    const budget = getRenderTierBudget(renderTier);
    setActiveRenderTier(renderTier);
    // Always use full 1.0 geometry detail inside BioModal since only 1 hero specimen is on screen!
    setGeometryLodScaleOverride(1.0);
    let instance: ReturnType<typeof createFish3DInstance> = null;
    try {
      instance = createFish3DInstance(species);
    } finally {
      setGeometryLodScaleOverride(null);
    }
    if (!instance) {
      onInteractiveRef.current?.(false);
      onFallbackRef.current();
      return;
    }

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: glCanvas,
        alpha: true,
        antialias: budget.antialias,
        powerPreference: 'high-performance',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.setClearAlpha(0);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } catch {
      instance.dispose();
      onInteractiveRef.current?.(false);
      onFallbackRef.current();
      return;
    }

    onInteractiveRef.current?.(true);

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      onInteractiveRef.current?.(false);
      onFallbackRef.current();
    };
    glCanvas.addEventListener('webglcontextlost', handleContextLost, false);

    const scene = new THREE.Scene();

    const useFourLights = budget.lightCount >= 4;
    const hemi = new THREE.HemisphereLight('#94f2ff', '#0a213c', useFourLights ? 1.28 : 1.62);
    scene.add(hemi);

    const key = new THREE.DirectionalLight('#f8fdff', useFourLights ? 2.3 : 2.62);
    key.position.set(3.6, 4.8, 4.4);
    scene.add(key);

    if (useFourLights) {
      const rim = new THREE.DirectionalLight('#67e8f9', 1.6);
      rim.position.set(-3.4, 2.5, -4.2);
      scene.add(rim);

      const bounce = new THREE.DirectionalLight('#38bdf8', 0.98);
      bounce.position.set(-2.4, -3.6, 2.5);
      scene.add(bounce);
    }

    instance.update({
      timeSec: 0,
      dt: 1 / 60,
      phase: 0,
      speed: 1.0,
      turnBend: 0,
      scaredLevel: 0,
      lightMode: false,
      causticsIntensity: 0.6,
    });
    instance.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(instance.group);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3(2.0, 1.0, 0.6);
    if (!box.isEmpty()) {
      box.getCenter(center);
      box.getSize(size);
    }

    const wrapper = new THREE.Group();
    instance.group.position.set(-center.x, -center.y, -center.z);
    wrapper.add(instance.group);
    scene.add(wrapper);

    const headStyle = species.traits?.headStyle;
    const defaultAzimuth =
      species.kind === 'manta' || species.kind === 'turtle'
        ? 0.44
        : species.kind === 'sea-angel'
          ? 0.18
          : species.kind === 'jellyfish'
            ? 0.24
            : species.kind === 'blobfish'
              ? headStyle === 'batfish-lips'
                ? 0.46
                : headStyle === 'stargazer'
                  ? 0.4
                  : 0.44
              : species.kind === 'crustacean'
                ? headStyle === 'crab'
                  ? 0.42
                  : 0.38
                : species.kind === 'prehistoric' && headStyle === 'anomalocaris'
                  ? 0.42
                  : species.kind === 'squid' && headStyle === 'cuttlefish'
                    ? 0.4
                    : species.kind === 'boxfish'
                      ? 0.4
                      : 0.36;
    const defaultElevation =
      species.kind === 'manta'
        ? 0.34
        : species.kind === 'turtle'
          ? 0.28
          : species.kind === 'crustacean'
            ? headStyle === 'crab'
              ? 0.38
              : 0.24
            : species.kind === 'prehistoric' && headStyle === 'anomalocaris'
              ? 0.34
              : species.kind === 'squid' && headStyle === 'cuttlefish'
                ? 0.28
                : species.kind === 'blobfish'
                  ? headStyle === 'stargazer'
                    ? 0.34
                    : headStyle === 'batfish-lips'
                      ? 0.27
                      : 0.08
                  : species.kind === 'boxfish'
                    ? 0.2
                    : species.kind === 'jellyfish'
                      ? 0.18
                      : species.kind === 'sea-angel' || species.kind === 'sunfish'
                        ? 0.1
                        : 0.14;

    const orbit = orbitRef.current;
    orbit.azimuth = defaultAzimuth;
    orbit.elevation = defaultElevation;
    orbit.defaultAzimuth = defaultAzimuth;
    orbit.defaultElevation = defaultElevation;
    orbit.velAz = 0;
    orbit.velEl = 0;
    orbit.dragging = false;
    orbit.lastInteractMs = performance.now() - 4500;

    const camera = new THREE.PerspectiveCamera(BIO_3D_FOV_DEG, 440 / 212, 0.1, 40);
    let viewW = Math.max(1, stageEl.clientWidth || 440);
    let viewH = Math.max(1, stageEl.clientHeight || 212);
    let fitDistance = 3.6;

    const recalcFitDistance = (w: number, h: number) => {
      const aspect = Math.max(0.5, w / Math.max(1, h));
      const maxSpanXZ = Math.max(size.x, size.z);
      const radius = Math.max(0.6, size.length() * 0.5);
      const isTallOrWide = size.y > 1.55 || maxSpanXZ > 2.22;
      const fill = isTallOrWide ? 0.73 : 0.77;
      const distH = (Math.max(size.y, radius * 0.92) * 0.52) / (BIO_3D_TAN_HALF_FOV * fill);
      const distW =
        (Math.max(maxSpanXZ, radius * 1.15) * 0.52) / (BIO_3D_TAN_HALF_FOV * aspect * fill);
      fitDistance = THREE.MathUtils.clamp(Math.max(distH, distW) + radius * 0.4, 2.15, 6.8);
    };

    const syncSize = () => {
      const dpr2D = Math.min(window.devicePixelRatio || 1, budget.canvas2DMaxDpr);
      const dprGl = Math.min(window.devicePixelRatio || 1, budget.webglMaxDpr);
      viewW = Math.max(1, stageEl.clientWidth || 440);
      viewH = Math.max(1, stageEl.clientHeight || 212);
      const nextW = Math.max(1, Math.floor(viewW * dpr2D));
      const nextH = Math.max(1, Math.floor(viewH * dpr2D));
      if (bgCanvas.width !== nextW || bgCanvas.height !== nextH) {
        bgCanvas.width = nextW;
        bgCanvas.height = nextH;
      }
      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();
      recalcFitDistance(viewW, viewH);
      if (renderer) {
        renderer.setPixelRatio(dprGl);
        renderer.setSize(viewW, viewH, false);
      }
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(stageEl);

    let rafId = 0;
    let last = performance.now();
    let phase = 0;

    const render = (now: number) => {
      if (document.hidden) {
        last = now;
        rafId = requestAnimationFrame(render);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.006, (now - last) / 1000));
      last = now;
      const t = now * 0.001;
      const dpr2D = Math.min(window.devicePixelRatio || 1, budget.canvas2DMaxDpr);

      const bgCtx = bgCanvas.getContext('2d');
      if (bgCtx) {
        bgCtx.save();
        bgCtx.setTransform(dpr2D, 0, 0, dpr2D, 0, 0);
        bgCtx.clearRect(0, 0, viewW, viewH);
        drawBioShowcaseBackdrop(bgCtx, viewW, viewH, species, t);
        bgCtx.restore();
      }

      if (!orbit.dragging) {
        orbit.azimuth += orbit.velAz * dt;
        orbit.elevation = THREE.MathUtils.clamp(orbit.elevation + orbit.velEl * dt, -0.85, 0.95);
        const decay = Math.exp(-5.2 * dt);
        orbit.velAz *= decay;
        orbit.velEl *= decay;

        const idleMs = now - orbit.lastInteractMs;
        if (idleMs > 4000) {
          const idleSec = (idleMs - 4000) * 0.001;
          const targetAz = orbit.defaultAzimuth + Math.sin(idleSec * 0.48) * 0.16;
          const deltaAz = Math.atan2(
            Math.sin(targetAz - orbit.azimuth),
            Math.cos(targetAz - orbit.azimuth),
          );
          const ease = 1 - Math.exp(-1.55 * dt);
          orbit.azimuth += deltaAz * ease;
          orbit.elevation += (orbit.defaultElevation - orbit.elevation) * ease;
        }
      }

      camera.position.set(
        fitDistance * Math.cos(orbit.elevation) * Math.sin(orbit.azimuth),
        fitDistance * Math.sin(orbit.elevation),
        fitDistance * Math.cos(orbit.elevation) * Math.cos(orbit.azimuth),
      );
      camera.lookAt(0, 0, 0);

      phase += dt * 2.85;
      wrapper.position.y = Math.sin(t * 1.65) * 0.038;

      instance.update({
        timeSec: t,
        dt,
        phase,
        speed: 1.0,
        turnBend: Math.sin(t * 0.85) * 0.14,
        scaredLevel: species.kind === 'pufferfish' ? 0.24 + Math.sin(t * 1.15) * 0.12 : 0,
        lightMode: false,
        causticsIntensity: budget.useCaustics ? 0.62 : 0,
      });

      renderer?.render(scene, camera);
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      glCanvas.removeEventListener('webglcontextlost', handleContextLost, false);
      onInteractiveRef.current?.(false);
      scene.remove(wrapper);
      instance.dispose();
      renderer?.dispose();
    };
  }, [species, renderTier]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const orbit = orbitRef.current;
    orbit.dragging = true;
    orbit.pointerId = e.pointerId;
    orbit.lastX = e.clientX;
    orbit.lastY = e.clientY;
    orbit.lastMoveMs = performance.now();
    orbit.lastInteractMs = orbit.lastMoveMs;
    orbit.velAz = 0;
    orbit.velEl = 0;
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const orbit = orbitRef.current;
    if (!orbit.dragging || orbit.pointerId !== e.pointerId) return;

    const now = performance.now();
    const dt = Math.max(0.008, (now - orbit.lastMoveMs) / 1000);
    const dx = e.clientX - orbit.lastX;
    const dy = e.clientY - orbit.lastY;
    orbit.lastX = e.clientX;
    orbit.lastY = e.clientY;
    orbit.lastMoveMs = now;
    orbit.lastInteractMs = now;

    const dAz = -dx * 0.011;
    const dEl = dy * 0.009;
    orbit.azimuth += dAz;
    orbit.elevation = THREE.MathUtils.clamp(orbit.elevation + dEl, -0.85, 0.95);
    orbit.velAz = THREE.MathUtils.clamp(dAz / dt, -6.5, 6.5);
    orbit.velEl = THREE.MathUtils.clamp(dEl / dt, -4.5, 4.5);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const orbit = orbitRef.current;
    if (!orbit.dragging || orbit.pointerId !== e.pointerId) return;
    orbit.dragging = false;
    orbit.pointerId = -1;
    orbit.lastInteractMs = performance.now();
    setIsDragging(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
  };

  return (
    <div
      ref={stageRef}
      className={`fish-bio-3d-stage ${isDragging ? 'is-dragging' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      role="img"
      aria-label={`${species.name} 360° 3D 活体观察台，可拖拽旋转`}
    >
      <canvas ref={bgCanvasRef} className="fish-bio-canvas fish-bio-bg-canvas" />
      <canvas key={renderTier} ref={glCanvasRef} className="fish-bio-canvas fish-bio-gl-canvas" />
    </div>
  );
};

export default FishBio3DTurntable;
