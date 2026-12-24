import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AQUARIUM_MAX_FISH,
  clampNoiseFleeCount,
  clampSpawnIntervalSec,
  computeAcousticScareTarget,
  computeFishGrowthScale,
  computeNoiseFleePlan,
  createInitialAquariumSpecies,
  FishSpecies,
  pickSpawnSpeciesForLevel,
} from '../../core/aquarium';
import type {
  Bubble,
  FishEntity,
  Shockwave,
  SiltPuff,
} from './aquariumPrimitives';
import {
  BlueHoleEnvironmentRenderer,
  computeWaterSunbeamFactor,
  LEVEL_BIOMES,
  sampleCanyonSafeBounds,
} from './blueHoleEnvironment';
import type { Aquarium3DStage as Aquarium3DStageType } from '../../core/fish3d/Aquarium3DStage';
import {
  drawBakedFish3DSprite,
  getBakedFishHitRadiusScale,
  hasBakedFishSprite,
  preloadFishSprite,
} from '../../core/fish3d/Fish3DSpritePlayer';
import {
  getActiveRenderTier,
  getRenderTierBudget,
  type ResolvedRenderTier,
  setActiveRenderTier,
} from '../../core/fish3d/perfProfile';
import { ThemeVisualProps } from './themeProps';

type VectorFishRendererModule = Pick<
  typeof import('./aquariumRenderer'),
  'drawArticulatedCreature' | 'updateFishSpine'
>;
let cachedVectorRenderer: VectorFishRendererModule | null = null;
let vectorRendererPromise: Promise<VectorFishRendererModule> | null = null;

function ensureVectorFishRenderer(): VectorFishRendererModule | null {
  if (cachedVectorRenderer) return cachedVectorRenderer;
  if (!vectorRendererPromise) {
    vectorRendererPromise = import('./aquariumRenderer').then((mod) => {
      cachedVectorRenderer = {
        drawArticulatedCreature: mod.drawArticulatedCreature,
        updateFishSpine: mod.updateFishSpine,
      };
      return cachedVectorRenderer;
    });
  }
  return null;
}

export interface ZenAquariumThemeProps extends ThemeVisualProps {
  renderTier?: ResolvedRenderTier;
  paused?: boolean;
  onAutoDowngrade?: (nextTier: ResolvedRenderTier) => void;
}

interface FoodMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  wobble: number;
  life: number;
}

function computeAquariumViewScale(w: number, h: number): number {
  if (w / Math.max(1, h) < 0.85) {
    return Math.min(0.95, Math.max(0.68, w / 520));
  }
  return Math.min(1.65, Math.max(0.95, w / 1120));
}

function getHabitatBand(species: FishSpecies): {
  minYFrac: number;
  maxYFrac: number;
  isGiant: boolean;
  isBenthic: boolean;
  isReef: boolean;
} {
  const k = species.kind;
  const isGiant =
    species.layer === 'bg' ||
    k === 'whale' ||
    k === 'shark' ||
    k === 'manta' ||
    k === 'turtle' ||
    k === 'sunfish' ||
    k === 'oarfish' ||
    k === 'prehistoric';
  if (isGiant) {
    return { minYFrac: 0.13, maxYFrac: 0.5, isGiant: true, isBenthic: false, isReef: false };
  }
  const isBenthic =
    k === 'crustacean' ||
    k === 'octopus' ||
    k === 'blobfish' ||
    k === 'ribbon-eel' ||
    k === 'anglerfish' ||
    k === 'seahorse';
  if (isBenthic) {
    return { minYFrac: 0.56, maxYFrac: 0.83, isGiant: false, isBenthic: true, isReef: true };
  }
  const isReef =
    k === 'clownfish' ||
    k === 'butterflyfish' ||
    k === 'angelfish' ||
    k === 'blue-tang' ||
    k === 'boxfish' ||
    k === 'pufferfish' ||
    k === 'parrotfish' ||
    k === 'moorish-idol' ||
    k === 'lionfish' ||
    k === 'betta';
  if (isReef) {
    return { minYFrac: 0.34, maxYFrac: 0.78, isGiant: false, isBenthic: false, isReef: true };
  }
  if (k === 'jellyfish' || k === 'sea-angel') {
    return { minYFrac: 0.16, maxYFrac: 0.74, isGiant: false, isBenthic: false, isReef: false };
  }
  return { minYFrac: 0.16, maxYFrac: 0.68, isGiant: false, isBenthic: false, isReef: false };
}

export const ZenAquariumTheme: React.FC<ZenAquariumThemeProps> = ({
  workMode,
  snapshot,
  settings,
  levelProgress,
  resetToken,
  scareToken = 0,
  audioLive = false,
  liveRawDb,
  renderTier = getActiveRenderTier(),
  paused = false,
  onAutoDowngrade,
  onFishArrived,
  onFishFled,
  onSelectFish,
  onTankResidentsChange,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stage3DRef = useRef<Aquarium3DStageType | null>(null);
  const hoveredFishUidRef = useRef<string | null>(null);
  const [hoveringFish, setHoveringFish] = useState(false);

  const currentLiveDb =
    audioLive && typeof liveRawDb === 'number' ? liveRawDb : snapshot.currentDb;
  const spawnIntervalSec = clampSpawnIntervalSec(settings.aquariumSpawnIntervalSec);
  const noiseFleeCount = clampNoiseFleeCount(settings.aquariumNoiseFleeCount);

  const stateRef = useRef({
    workMode,
    snapshot,
    settings,
    audioLive,
    currentLiveDb,
    spawnIntervalSec,
    noiseFleeCount,
    levelProgress,
    renderTier,
    paused,
    onAutoDowngrade,
    onFishArrived,
    onFishFled,
    onSelectFish,
    onTankResidentsChange,
  });
  stateRef.current = {
    workMode,
    snapshot,
    settings,
    audioLive,
    currentLiveDb,
    spawnIntervalSec,
    noiseFleeCount,
    levelProgress,
    renderTier,
    paused,
    onAutoDowngrade,
    onFishArrived,
    onFishFled,
    onSelectFish,
    onTankResidentsChange,
  };

  const entitiesRef = useRef<FishEntity[]>([]);
  const fishUidSeqRef = useRef(1);
  const bubblesRef = useRef<Bubble[]>([]);
  const shockwavesRef = useRef<Shockwave[]>([]);
  const siltsRef = useRef<SiltPuff[]>([]);
  const foodMotesRef = useRef<FoodMote[]>([]);
  const parallaxRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastWaterTapRef = useRef<{ x: number; y: number; at: number }>({ x: 0, y: 0, at: 0 });
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: -999,
    y: -999,
    active: false,
  });

  const spawnElapsedRef = useRef(0);
  const fleeCooldownRef = useRef(0);
  const lastSeverityRankRef = useRef(0);
  const prevDbRef = useRef(currentLiveDb);
  const ambientFloorRef = useRef(settings.baselineDb);
  const peakScareRef = useRef(0);

  const makeFishEntity = (
    species: FishSpecies,
    w: number,
    h: number,
    fromEdge: boolean,
  ): FishEntity => {
    const uid = `${species.id}-${fishUidSeqRef.current++}`;
    const enterFromLeft = Math.random() > 0.5;
    const dir: -1 | 1 = fromEdge ? (enterFromLeft ? 1 : -1) : Math.random() > 0.5 ? 1 : -1;
    const depthBase =
      species.layer === 'bg'
        ? 0.1 + Math.random() * 0.22
        : species.layer === 'mid'
          ? 0.36 + Math.random() * 0.32
          : 0.7 + Math.random() * 0.28;
    const habitat = getHabitatBand(species);
    const startX = fromEdge
      ? enterFromLeft
        ? -26
        : w + 26
      : w * (0.18 + Math.random() * 0.64);
    const startY =
      h * (habitat.minYFrac + Math.random() * Math.max(0.08, habitat.maxYFrac - habitat.minYFrac));
    const segSpacing = Math.max(4, species.baseSize * 0.22);
    const hideLeft = Math.random() > 0.5;

    return {
      uid,
      species,
      x: startX,
      y: startY,
      vx: dir * species.speed * (fromEdge ? 68 : 34),
      vy: (Math.random() - 0.5) * 6,
      facing: dir,
      turnScale: dir,
      pitch: 0,
      driftSeed: Math.random() * Math.PI * 2,
      phase: Math.random() * Math.PI * 2,
      hideCornerX: hideLeft ? 0.045 + Math.random() * 0.08 : 0.875 + Math.random() * 0.08,
      hideCornerY: 0.8 + Math.random() * 0.085,
      scaredLevel: 0,
      panicTimer: 0,
      fleeing: false,
      entryGlow: fromEdge ? 1 : 0,
      sizeJitter: 0.88 + Math.random() * 0.24,
      depth: depthBase,
      spine: Array.from({ length: Math.max(4, species.spineSegments) }, (_, s) => ({
        x: startX - dir * s * segSpacing,
        y: startY,
      })),
    };
  };

  // Seed a fresh Lv.1 starter tank on initial mount and whenever a new round starts
  useEffect(() => {
    const w = stageRef.current?.clientWidth || 1200;
    const h = stageRef.current?.clientHeight || 640;

    const initialSpecies = createInitialAquariumSpecies(1);
    for (const sp of initialSpecies) {
      preloadFishSprite(sp.id);
    }
    entitiesRef.current = initialSpecies.map((sp) => makeFishEntity(sp, w, h, false));
    entitiesRef.current.sort((a, b) => a.depth - b.depth);
    foodMotesRef.current = [];
    spawnElapsedRef.current = 0;
    stateRef.current.onTankResidentsChange(initialSpecies.map((sp) => sp.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken]);

  // Immediately clear acoustic panic state when switching to Focus Mode
  const prevWorkModeRef = useRef(workMode);
  useEffect(() => {
    if (prevWorkModeRef.current === workMode) return;
    prevWorkModeRef.current = workMode;
    if (workMode === 'focus') {
      peakScareRef.current = 0;
      fleeCooldownRef.current = 0;
      lastSeverityRankRef.current = 0;
      for (const f of entitiesRef.current) {
        if (!f.fleeing) {
          f.scaredLevel = 0;
          f.panicTimer = 0;
        }
      }
    }
  }, [workMode]);

  const spawnOneFish = (explicitSpecies?: FishSpecies, fromEdge = true) => {
    const w = stageRef.current?.clientWidth || 1200;
    const h = stageRef.current?.clientHeight || 640;
    const resident = entitiesRef.current.filter((f) => !f.fleeing);
    const currentLvl = stateRef.current.levelProgress.current.level;

    const presentIds = resident.map((f) => f.species.id);
    const species = explicitSpecies ?? pickSpawnSpeciesForLevel(currentLvl, presentIds);
    preloadFishSprite(species.id);

    let nextResidentIds = presentIds;
    if (resident.length < AQUARIUM_MAX_FISH) {
      const fish = makeFishEntity(species, w, h, fromEdge);
      entitiesRef.current.push(fish);
      entitiesRef.current.sort((a, b) => a.depth - b.depth);
      nextResidentIds = [...presentIds, species.id];

      if (fromEdge) {
        // Subtle organic water entry ripple with zero gamified popups or fireworks
        const isRareArrival = species.rarity === '史诗' || species.rarity === '传说';
        shockwavesRef.current.push({
          x: fish.x < w * 0.5 ? 24 : w - 24,
          y: fish.y,
          r: 6,
          maxR: isRareArrival ? 150 : 105,
          alpha: isRareArrival ? 0.42 : 0.3,
          hue: 'rgba(125, 211, 252,',
        });
      }
    }

    stateRef.current.onFishArrived(species, nextResidentIds);
  };

  const scareFishAway = (count?: number, originX?: number, originY?: number) => {
    const w = stageRef.current?.clientWidth || 1200;
    const h = stageRef.current?.clientHeight || 640;
    const bx = originX ?? w * 0.5;
    const by = originY ?? h * 0.18;
    const fleeAmount = clampNoiseFleeCount(count ?? stateRef.current.noiseFleeCount);

    shockwavesRef.current.push(
      {
        x: bx,
        y: by,
        r: 18,
        maxR: Math.max(w, h) * 0.82,
        alpha: 0.55,
        hue: 'rgba(251, 113, 133,',
      },
      {
        x: bx,
        y: by,
        r: 5,
        maxR: Math.max(w, h) * 0.58,
        alpha: 0.4,
        hue: 'rgba(56, 189, 248,',
      },
    );

    for (let i = 0; i < 6; i += 1) {
      siltsRef.current.push({
        x: w * (0.1 + Math.random() * 0.8),
        y: h * (0.86 + Math.random() * 0.05),
        vx: (Math.random() - 0.5) * 38,
        vy: -(12 + Math.random() * 20),
        r: 10 + Math.random() * 18,
        alpha: 0.28,
      });
    }

    const candidates = entitiesRef.current.filter((f) => !f.fleeing);
    if (candidates.length === 0) {
      spawnElapsedRef.current = 0;
      return;
    }

    const scoreFish = (f: FishEntity) =>
      Math.hypot(f.x - bx, f.y - by) + Math.random() * 140;
    const nonGiants = candidates
      .filter((f) => f.species.layer !== 'bg')
      .map((f) => ({ f, score: scoreFish(f) }))
      .sort((a, b) => a.score - b.score)
      .map((entry) => entry.f);
    const giants = candidates
      .filter((f) => f.species.layer === 'bg')
      .map((f) => ({ f, score: scoreFish(f) }))
      .sort((a, b) => a.score - b.score)
      .map((entry) => entry.f);

    const ordered = [...nonGiants, ...giants];
    const targetCount = Math.min(ordered.length, fleeAmount);
    const victims = ordered.slice(0, targetCount);
    const victimIds = new Set(victims.map((v) => v.uid));

    for (const victim of victims) {
      const fleeSide: -1 | 1 = victim.x < w * 0.5 ? -1 : 1;
      victim.fleeing = true;
      victim.fleeSide = fleeSide;
      victim.scaredLevel = 1;
      victim.panicTimer = 4.0;
      victim.vx = fleeSide * (460 + victim.species.speed * 130);
      victim.vy = (Math.random() - 0.5) * 32;
      victim.facing = fleeSide;

      for (let b = 0; b < 3; b += 1) {
        if (bubblesRef.current.length >= 120) break;
        bubblesRef.current.push({
          x: victim.x / Math.max(1, w) + (Math.random() - 0.5) * 0.02,
          y: victim.y / Math.max(1, h) + (Math.random() - 0.5) * 0.02,
          r: 1.8 + Math.random() * 2.6,
          vy: 0.055 + Math.random() * 0.035,
          wobble: Math.random() * Math.PI * 2,
          isPanic: true,
          life: 1.5,
        });
      }
    }

    for (const other of candidates) {
      if (victimIds.has(other.uid)) continue;
      const dx = other.x - bx;
      const dy = other.y - by;
      const d = Math.hypot(dx, dy) || 1;
      other.vx += (dx / d) * 18;
      other.vy += (dy / d) * 7;
      other.scaredLevel = Math.max(other.scaredLevel, 0.75);
      other.panicTimer = Math.max(other.panicTimer, 1.4 + Math.random() * 0.6);
    }

    // Reset quiet spawn timer when noise actually scares fish away
    const fledSpecies = victims.map((v) => v.species);
    spawnElapsedRef.current = 0;

    const remainingIds = entitiesRef.current
      .filter((f) => !f.fleeing)
      .map((f) => f.species.id);
    if (stateRef.current.onFishFled) {
      stateRef.current.onFishFled(fledSpecies, remainingIds);
    } else {
      stateRef.current.onTankResidentsChange(remainingIds);
    }
  };

  // Seed realistic hydrothermal & ambient bubbles (mostly delicate micro-bubbles + occasional medium bubbles)
  useEffect(() => {
    if (bubblesRef.current.length === 0) {
      bubblesRef.current = Array.from({ length: 34 }, (_, idx) => {
        const isLarge = idx % 6 === 0;
        const r = isLarge ? 3.2 + Math.random() * 2.4 : 1.1 + Math.random() * 2.0;
        return {
          x:
            idx % 3 === 0
              ? (idx % 2 === 0 ? 0.115 : 0.885) + (Math.random() - 0.5) * 0.05
              : 0.04 + Math.random() * 0.92,
          y: Math.random(),
          r,
          vy: 0.028 + Math.random() * 0.046,
          wobble: Math.random() * Math.PI * 2,
        };
      });
    }
  }, []);

  // Respond to scare test trigger from SettingsDrawer
  useEffect(() => {
    if (scareToken > 0 && stateRef.current.workMode === 'quiet') {
      scareFishAway(stateRef.current.noiseFleeCount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scareToken]);

  // Lazily load Aquarium3DStage ONLY when user explicitly activates `'realtime-3d'` tier
  useEffect(() => {
    setActiveRenderTier(renderTier);
    if (renderTier !== 'realtime-3d') {
      if (stage3DRef.current) {
        stage3DRef.current.dispose();
        stage3DRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let stage3D: Aquarium3DStageType | null = null;

    void import('../../core/fish3d/Aquarium3DStage').then(({ Aquarium3DStage }) => {
      if (cancelled) return;
      const glCanvas = glCanvasRef.current;
      const stageEl = stageRef.current;
      if (!glCanvas || !stageEl) return;

      stage3D = new Aquarium3DStage(glCanvas, renderTier, (nextTier) => {
        stateRef.current.onAutoDowngrade?.(nextTier);
      });
      stage3DRef.current = stage3D;

      const w = Math.max(1, stageEl.clientWidth);
      const h = Math.max(1, stageEl.clientHeight);
      glCanvas.style.width = `${w}px`;
      glCanvas.style.height = `${h}px`;
      glCanvas.style.visibility = stage3D.isSupported() ? 'visible' : 'hidden';
      stage3D.resize(w, h);
    });

    return () => {
      cancelled = true;
      if (stage3D) {
        stage3D.dispose();
        if (stage3DRef.current === stage3D) {
          stage3DRef.current = null;
        }
      }
    };
  }, [renderTier]);

  // Main 60fps Single-Canvas Blue Hole Engine (0-WebGL Baked-3D / Lite-2D + Lazy Realtime-3D)
  useEffect(() => {
    const stageEl = stageRef.current;
    const bgCanvas = bgCanvasRef.current;
    if (!stageEl || !bgCanvas) return;

    let rafId = 0;
    let lastTime = performance.now();
    let currentDpr2D = 1;
    let currentCssW = 1;
    let currentCssH = 1;

    // Multi-layered procedural underwater Blue Hole environment renderer (locked 60fps via offscreen caches)
    const envRenderer = new BlueHoleEnvironmentRenderer();

    const resize = () => {
      const budget = getRenderTierBudget(stateRef.current.renderTier);
      const dpr2D = Math.min(window.devicePixelRatio || 1, budget.canvas2DMaxDpr);
      const w = Math.max(1, stageEl.clientWidth);
      const h = Math.max(1, stageEl.clientHeight);
      const nextW = Math.max(1, Math.floor(w * dpr2D));
      const nextH = Math.max(1, Math.floor(h * dpr2D));

      currentDpr2D = dpr2D;
      currentCssW = w;
      currentCssH = h;

      if (bgCanvas.width !== nextW || bgCanvas.height !== nextH) {
        bgCanvas.width = nextW;
        bgCanvas.height = nextH;
      }
      bgCanvas.style.width = `${w}px`;
      bgCanvas.style.height = `${h}px`;

      const fgCanvas = fgCanvasRef.current;
      if (fgCanvas) {
        if (fgCanvas.width !== nextW || fgCanvas.height !== nextH) {
          fgCanvas.width = nextW;
          fgCanvas.height = nextH;
        }
        fgCanvas.style.width = `${w}px`;
        fgCanvas.style.height = `${h}px`;
      }

      const glCanvas = glCanvasRef.current;
      if (glCanvas) {
        glCanvas.style.width = `${w}px`;
        glCanvas.style.height = `${h}px`;
      }
      stage3DRef.current?.resize(w, h);
      envRenderer.invalidateCaches();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(stageEl);

    const draw = (now: number) => {
      // Pause heavy 2D & WebGL rendering completely while tab is hidden or Marinca/Bio modal is open!
      if (document.hidden || stateRef.current.paused) {
        lastTime = now;
        rafId = requestAnimationFrame(draw);
        return;
      }

      const rawDt = Math.max(0.001, (now - lastTime) / 1000);
      const dt = Math.min(0.045, Math.max(0.006, rawDt));
      lastTime = now;
      const timeSec = now / 1000;

      const activeBudget = getRenderTierBudget(stateRef.current.renderTier);
      const isRealtimeTier = activeBudget.tier === 'realtime-3d';
      const fgCanvas = fgCanvasRef.current;
      const desiredDpr2D = Math.min(window.devicePixelRatio || 1, activeBudget.canvas2DMaxDpr);
      const expectedFgW = Math.max(1, Math.floor(currentCssW * desiredDpr2D));
      if (
        Math.abs(desiredDpr2D - currentDpr2D) > 0.01 ||
        (isRealtimeTier && fgCanvas && fgCanvas.width !== expectedFgW)
      ) {
        resize();
      }

      const ctx = bgCanvas.getContext('2d');
      if (!ctx) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      const fgCtx = isRealtimeTier ? fgCanvasRef.current?.getContext('2d') ?? null : null;

      const dpr = currentDpr2D;
      const w = currentCssW;
      const h = currentCssH;
      const stage3D = stage3DRef.current;
      const use3D = Boolean(isRealtimeTier && activeBudget.use3D && stage3D?.isSupported());

      const {
        workMode: currentWorkMode,
        snapshot: snap,
        settings: cfg,
        currentLiveDb: liveDb,
        audioLive: isLive,
        spawnIntervalSec: currentSpawnInterval,
        noiseFleeCount: currentFleeCount,
        levelProgress: lvlProg,
      } = stateRef.current;

      const isFocusMode = currentWorkMode === 'focus';
      const currentLevel = lvlProg.current.level;
      const lightMode = cfg.displayMode === 'light';
      const growthScale = computeFishGrowthScale(snap.quietSeconds);
      const viewScale = computeAquariumViewScale(w, h);

      // Smoothly damp 3-layer glass-wall parallax toward pointer position (returns serenely to 0 on leave)
      const targetParallaxX = pointerRef.current.active
        ? -((pointerRef.current.x / Math.max(1, w)) * 2 - 1)
        : 0;
      const targetParallaxY = pointerRef.current.active
        ? -((pointerRef.current.y / Math.max(1, h)) * 2 - 1)
        : 0;
      const parallaxEase = 1 - Math.pow(0.05, dt);
      parallaxRef.current.x += (targetParallaxX - parallaxRef.current.x) * parallaxEase;
      parallaxRef.current.y += (targetParallaxY - parallaxRef.current.y) * parallaxEase;

      // Live decibel, rolling quiet-room ambient floor & sudden spike tracking (Quiet Mode only)
      let scare = 0;
      let fleePlan: ReturnType<typeof computeNoiseFleePlan> = null;

      if (isFocusMode || !snap.running) {
        // Focus Mode OR before session starts / paused: no noise fleeing, no auto-ticking on launch
        peakScareRef.current = Math.max(0, peakScareRef.current - dt * 2.5);
        scare = isFocusMode ? 0 : peakScareRef.current;
        if (isFocusMode) peakScareRef.current = 0;
        fleeCooldownRef.current = 0;
        lastSeverityRankRef.current = 0;

        if (isFocusMode && snap.running) {
          spawnElapsedRef.current += dt;
          if (spawnElapsedRef.current >= currentSpawnInterval) {
            spawnElapsedRef.current -= currentSpawnInterval;
            spawnOneFish(undefined, true);
          }
        }
      } else {
        const effectiveDb = isLive ? liveDb : snap.currentDb;
        const dbSpikeDelta = isLive ? Math.max(0, liveDb - prevDbRef.current) : 0;
        prevDbRef.current = prevDbRef.current + (effectiveDb - prevDbRef.current) * Math.min(1, dt * 2.2);

        if (effectiveDb < ambientFloorRef.current) {
          ambientFloorRef.current +=
            (Math.max(18, effectiveDb) - ambientFloorRef.current) * Math.min(1, dt * 1.2);
        } else if (effectiveDb < cfg.warningDb - 1) {
          ambientFloorRef.current +=
            (Math.min(cfg.baselineDb + 4, effectiveDb) - ambientFloorRef.current) *
            Math.min(1, dt * 0.08);
        }
        ambientFloorRef.current = Math.min(ambientFloorRef.current, cfg.baselineDb + 4);
        const dbAboveAmbient = Math.max(0, effectiveDb - ambientFloorRef.current);

        const liveScare = computeAcousticScareTarget({
          liveDb: effectiveDb,
          warningDb: cfg.warningDb,
          breachDb: cfg.breachDb,
          dbSpikeDelta,
          status: snap.status,
        });

        const scareRate = liveScare > peakScareRef.current ? 5.5 : 0.75;
        peakScareRef.current +=
          (liveScare - peakScareRef.current) * Math.min(1, dt * scareRate);
        scare = peakScareRef.current;

        // --- RESPONSIVE CONFIGURABLE NOISE FLEEING (strictly follows unified breachDb threshold) ---
        fleePlan = computeNoiseFleePlan({
          liveDb: effectiveDb,
          baselineDb: cfg.baselineDb,
          warningDb: cfg.warningDb,
          breachDb: cfg.breachDb,
          dbAboveAmbient,
          dbSpikeDelta,
          status: snap.status,
          configuredFleeCount: currentFleeCount,
        });

        fleeCooldownRef.current = Math.max(
          0,
          fleeCooldownRef.current - dt * (fleePlan === null ? 2.5 : 1.0),
        );

        if (fleePlan !== null) {
          const sevRank =
            fleePlan.severity === 'burst' ? 3 : fleePlan.severity === 'strong' ? 2 : 1;
          if (sevRank > lastSeverityRankRef.current && fleeCooldownRef.current > 0.12) {
            fleeCooldownRef.current = 0;
          }
          if (fleeCooldownRef.current <= 0) {
            scareFishAway(fleePlan.fleeCount, w * 0.5, h * 0.16);
            fleeCooldownRef.current = fleePlan.cooldownSec;
          }
          lastSeverityRankRef.current = sevRank;
        } else {
          lastSeverityRankRef.current = 0;
          // Only advance quiet spawn countdown when actually quiet (below warningDb)
          const isTrulyQuiet = effectiveDb < cfg.warningDb && snap.status === 'quiet';
          if (isTrulyQuiet) {
            spawnElapsedRef.current += dt;
            if (spawnElapsedRef.current >= currentSpawnInterval) {
              spawnElapsedRef.current -= currentSpawnInterval;
              spawnOneFish(undefined, true);
            }
          }
        }
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // 1–10) Realistic Blue Hole Background Environment (canyon walls, volumetric rays, Snell's surface,
      // distant shoals, textured coral sandbed, Voronoi caustics, organic reef & kelp, fish shadows, marine snow & bubbles)
      envRenderer.drawBackground(
        ctx,
        w,
        h,
        dpr,
        timeSec,
        dt,
        currentLevel,
        lightMode,
        isRealtimeTier,
        entitiesRef.current,
        bubblesRef.current,
        scare,
        parallaxRef.current,
      );

      // Seabed Silt Clouds stirred up by acoustic shockwaves
      siltsRef.current = siltsRef.current.filter((s) => s.alpha > 0.015);
      for (const s of siltsRef.current) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 0.95;
        s.vy *= 0.95;
        s.r += 14 * dt;
        s.alpha *= 0.975;
        const sg = ctx.createRadialGradient(s.x, s.y, 1, s.x, s.y, s.r);
        sg.addColorStop(
          0,
          lightMode
            ? `rgba(218, 200, 166, ${s.alpha.toFixed(3)})`
            : `rgba(116, 174, 204, ${s.alpha.toFixed(3)})`,
        );
        sg.addColorStop(1, lightMode ? 'rgba(218, 200, 166, 0)' : 'rgba(116, 174, 204, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Gently drifting micro-plankton food motes (scattered by double-tap/double-click on water)
      const motes = foodMotesRef.current;
      for (let m = motes.length - 1; m >= 0; m -= 1) {
        const mote = motes[m];
        mote.life -= dt;
        mote.wobble += dt * 2.2;
        mote.vx *= Math.pow(0.22, dt);
        mote.x += (mote.vx + Math.sin(mote.wobble) * 9) * dt;
        mote.y += mote.vy * dt;
        if (mote.y > h * 0.855 || mote.life <= 0) {
          mote.alpha -= dt * 1.4;
        }
        if (mote.alpha <= 0.02) {
          motes.splice(m, 1);
          continue;
        }

        const fade = Math.min(1, mote.alpha, mote.life * 0.7);
        ctx.save();
        ctx.fillStyle = lightMode
          ? `rgba(254, 240, 138, ${(fade * 0.28).toFixed(3)})`
          : `rgba(253, 224, 71, ${(fade * 0.22).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, mote.r * 2.1, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = lightMode
          ? `rgba(254, 249, 195, ${(fade * 0.92).toFixed(3)})`
          : `rgba(254, 243, 199, ${(fade * 0.9).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, mote.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 11) BOIDS FLOCKING + HABITAT ECOLOGY + FEEDING + ARTICULATED SPINE SIMULATION
      const fishes = entitiesRef.current;
      // Staggered 3D fish pool pre-pass (max 1 new 3D mesh per frame; others seamlessly use 2D until ready)
      if (use3D && stage3D) {
        stage3D.preparePool(fishes);
      }
      for (let i = fishes.length - 1; i >= 0; i -= 1) {
        const fish = fishes[i];
        if (fish.entryGlow && fish.entryGlow > 0) {
          fish.entryGlow = Math.max(0, fish.entryGlow - dt * 0.42);
        }

        if (fish.fleeing) {
          const side = fish.fleeSide ?? (fish.x < w * 0.5 ? -1 : 1);
          const targetVx = side * (500 + fish.species.speed * 140);
          fish.vx += (targetVx - fish.vx) * Math.min(1, dt * 7.5);
          fish.vy *= Math.pow(0.18, dt);
          fish.scaredLevel = 1;
          fish.x += fish.vx * dt;
          fish.y += fish.vy * dt;
          fish.facing = side;
          fish.turnScale =
            (fish.turnScale ?? side) + (side - (fish.turnScale ?? side)) * Math.min(1, dt * 12);
          const fleePitch = Math.max(
            -0.14,
            Math.min(0.14, Math.atan2(fish.vy, Math.max(80, Math.abs(fish.vx)))),
          );
          fish.pitch = (fish.pitch ?? 0) + (fleePitch - (fish.pitch ?? 0)) * Math.min(1, dt * 8);
          fish.phase += dt * 7.2;

          if (Math.random() < dt * 4.5 && bubblesRef.current.length < 110) {
            bubblesRef.current.push({
              x: fish.x / Math.max(1, w),
              y: fish.y / Math.max(1, h),
              r: 1.5 + Math.random() * 2.2,
              vy: 0.055 + Math.random() * 0.035,
              wobble: Math.random() * Math.PI * 2,
              isPanic: true,
              life: 1.2,
            });
          }

          if (fish.x < -140 || fish.x > w + 140) {
            fishes.splice(i, 1);
            continue;
          }
        } else {
          fish.panicTimer = Math.max(0, fish.panicTimer - dt);
          const effectiveTargetScare = fish.panicTimer > 0 ? Math.max(scare, 0.7) : scare;
          const reactRate = effectiveTargetScare > fish.scaredLevel ? 4.5 : 1.0;
          fish.scaredLevel +=
            (effectiveTargetScare - fish.scaredLevel) * Math.min(1, dt * reactRate);

          const habitat = getHabitatBand(fish.species);
          const isLargeBg = habitat.isGiant;
          const isJelly =
            fish.species.kind === 'jellyfish' || fish.species.kind === 'sea-angel';
          const baseCruise = fish.species.speed * (isLargeBg ? 26 : 36);
          const seed = fish.driftSeed ?? 0;

          if (fish.species.schooling) {
            let sepX = 0;
            let sepY = 0;
            let aliX = 0;
            let aliY = 0;
            let cohX = 0;
            let cohY = 0;
            let neighbors = 0;

            for (let j = 0; j < fishes.length; j += 1) {
              if (i === j) continue;
              const other = fishes[j];
              if (other.fleeing || other.species.id !== fish.species.id) continue;
              const dx = other.x - fish.x;
              const dy = other.y - fish.y;
              const d = Math.hypot(dx, dy);
              if (d > 0 && d < 145) {
                neighbors += 1;
                aliX += other.vx;
                aliY += other.vy;
                cohX += other.x;
                cohY += other.y;
                if (d < 46) {
                  sepX -= (dx / d) * (46 - d);
                  sepY -= (dy / d) * (46 - d);
                }
              }
            }

            if (neighbors > 0) {
              fish.vx += sepX * 1.8 * dt;
              fish.vy += sepY * 1.4 * dt;
              fish.vx += (aliX / neighbors - fish.vx) * 0.85 * dt;
              fish.vy += (aliY / neighbors - fish.vy) * 0.65 * dt;
              fish.vx += (cohX / neighbors - fish.x) * 0.28 * dt;
              fish.vy += (cohY / neighbors - fish.y) * 0.22 * dt;
            }
          }

          // Natural ocean hierarchy: small fish gently part to give way when pelagic giants glide nearby
          if (!isLargeBg && !isJelly) {
            for (let j = 0; j < fishes.length; j += 1) {
              if (i === j) continue;
              const other = fishes[j];
              if (other.fleeing || other.species.layer !== 'bg') continue;
              const gdx = fish.x - other.x;
              const gdy = fish.y - other.y;
              const gd = Math.hypot(gdx, gdy);
              if (gd > 8 && gd < 148) {
                const yieldPush = ((148 - gd) / 148) * 46 * dt;
                fish.vx += (gdx / gd) * yieldPush;
                fish.vy += (gdy / gd) * yieldPush * 0.85;
              }
            }
          }

          // Zero-UI plankton feeding attraction: nearby curious fish glide over to nibble scattered morsels
          let chasingFood = false;
          if (
            motes.length > 0 &&
            !isLargeBg &&
            !isJelly &&
            fish.scaredLevel < 0.25 &&
            hoveredFishUidRef.current !== fish.uid
          ) {
            let bestIdx = -1;
            let bestDist = 290;
            for (let m = 0; m < motes.length; m += 1) {
              const md = Math.hypot(motes[m].x - fish.x, motes[m].y - fish.y);
              if (md < bestDist) {
                bestDist = md;
                bestIdx = m;
              }
            }
            if (bestIdx >= 0) {
              chasingFood = true;
              const targetMote = motes[bestIdx];
              const fdx = targetMote.x - fish.x;
              const fdy = targetMote.y - fish.y;
              if (bestDist < 20) {
                // Nibbled! Remove plankton grain and emit a gentle bubble + tiny water shimmer
                motes.splice(bestIdx, 1);
                shockwavesRef.current.push({
                  x: targetMote.x,
                  y: targetMote.y,
                  r: 2,
                  maxR: 26,
                  alpha: 0.34,
                  hue: 'rgba(254, 240, 138,',
                });
                if (bubblesRef.current.length < 110) {
                  bubblesRef.current.push({
                    x: targetMote.x / Math.max(1, w),
                    y: targetMote.y / Math.max(1, h),
                    r: 1.4 + Math.random() * 1.4,
                    vy: 0.05 + Math.random() * 0.03,
                    wobble: Math.random() * Math.PI * 2,
                    isPanic: false,
                    life: 5,
                  });
                }
              } else {
                const pull = 78 * dt;
                fish.vx += (fdx / bestDist) * pull;
                fish.vy += (fdy / bestDist) * pull * 0.82;
              }
            }
          }

          // Clownfish subtly linger around the swaying reef sea anemones when calm
          if (
            !chasingFood &&
            fish.species.kind === 'clownfish' &&
            fish.scaredLevel < 0.2 &&
            hoveredFishUidRef.current !== fish.uid
          ) {
            const leftDist = Math.abs(fish.x - w * 0.225);
            const rightDist = Math.abs(fish.x - w * 0.765);
            const homeX = leftDist <= rightDist ? w * 0.225 : w * 0.765;
            const homeY = h * 0.74;
            const hdx = homeX - fish.x;
            const hdy = homeY - fish.y;
            const hd = Math.hypot(hdx, hdy);
            if (hd > 110 && hd < 340) {
              fish.vx += (hdx / hd) * 8 * dt;
              fish.vy += (hdy / hd) * 6 * dt;
            }
          }

          // Gently slow a fish when hovered so clicking/tapping to inspect its Wiki bio is effortless
          if (hoveredFishUidRef.current === fish.uid) {
            fish.vx *= Math.pow(0.45, dt);
            fish.vy *= Math.pow(0.45, dt);
          } else if (pointerRef.current.active && !isLargeBg && !chasingFood) {
            // Subtle organic water-displacement avoidance when cursor glides right next to a fish
            const pdx = fish.x - pointerRef.current.x;
            const pdy = fish.y - pointerRef.current.y;
            const pd = Math.hypot(pdx, pdy);
            if (pd > 12 && pd < 88) {
              const push = ((88 - pd) / 88) * 34 * dt;
              fish.vx += (pdx / pd) * push;
              fish.vy += (pdy / pd) * push * 0.65;
            }
          }

          // Alert reef-cave sheltering: when noise rises into alert/panic, reef fish tuck toward their coral caves
          if (!isFocusMode && !isLargeBg && !isJelly && fish.scaredLevel >= 0.24) {
            const shelterX = fish.hideCornerX * w;
            const shelterY = fish.hideCornerY * h;
            const sdx = shelterX - fish.x;
            const sdy = shelterY - fish.y;
            const sd = Math.hypot(sdx, sdy) || 1;
            const pull = Math.min(1, (fish.scaredLevel - 0.2) * 1.45) * 44 * dt;
            if (sd > 26) {
              fish.vx += (sdx / sd) * pull;
              fish.vy += (sdy / sd) * pull * 0.85;
            }
          }

          if (isJelly) {
            const pulseThrust = Math.max(0, Math.sin(fish.phase * 0.38));
            fish.vy += (9 - pulseThrust * 20) * dt;
            fish.vx += Math.sin(timeSec * 0.32 + seed) * 6 * dt;
            const drag = Math.pow(0.42, dt);
            fish.vx *= drag;
            fish.vy *= drag;
          } else if (!chasingFood) {
            const dir = fish.vx >= 0 ? 1 : -1;
            fish.vx += (dir * baseCruise - fish.vx) * Math.min(1, dt * 1.25);
            fish.vy += Math.sin(timeSec * 0.42 + seed) * 5.2 * dt;
            fish.vy *= Math.pow(0.28, dt);
          }

          // Blue Hole canyon-wall aware horizontal steering + species-specific natural depth band
          const canyon = sampleCanyonSafeBounds(fish.y / Math.max(1, h), w, h);
          const extraInset = isLargeBg ? w * 0.04 : 0;
          const minX = canyon.minX + extraInset;
          const maxX = canyon.maxX - extraInset;
          const minY = h * habitat.minYFrac;
          const maxY = h * habitat.maxYFrac;
          if (fish.x < minX && fish.x > -10) fish.vx += 84 * dt;
          if (fish.x > maxX && fish.x < w + 10) fish.vx -= 84 * dt;
          if (!chasingFood) {
            if (fish.y < minY) fish.vy += 42 * dt;
            if (fish.y > maxY) fish.vy -= 42 * dt;
          }

          if (!isJelly) {
            const maxVy = baseCruise * (chasingFood ? 0.85 : 0.38);
            fish.vy = Math.max(-maxVy, Math.min(maxVy, fish.vy));
          }

          const maxCalmSpd =
            baseCruise * (fish.scaredLevel >= 0.24 ? 1.85 : chasingFood ? 1.72 : 1.55);
          const spd = Math.hypot(fish.vx, fish.vy);
          if (spd > maxCalmSpd) {
            fish.vx = (fish.vx / spd) * maxCalmSpd;
            fish.vy = (fish.vy / spd) * maxCalmSpd;
          }

          fish.x += fish.vx * dt;
          fish.y += fish.vy * dt;
          fish.y = Math.max(46, Math.min(h * 0.89, fish.y));

          if (Math.abs(fish.vx) > 9) {
            fish.facing = fish.vx >= 0 ? 1 : -1;
          }
          fish.turnScale =
            (fish.turnScale ?? fish.facing) +
            (fish.facing - (fish.turnScale ?? fish.facing)) * Math.min(1, dt * 4.8);

          const targetPitch = isJelly
            ? 0
            : Math.max(-0.2, Math.min(0.2, Math.atan2(fish.vy, Math.max(38, Math.abs(fish.vx)))));
          fish.pitch = (fish.pitch ?? 0) + (targetPitch - (fish.pitch ?? 0)) * Math.min(1, dt * 4.2);

          const phaseRate = isLargeBg
            ? 1.85
            : isJelly
              ? 2.0
              : 2.5 + Math.min(1.4, spd * 0.015);
          fish.phase += dt * phaseRate;
        }
      }

      // Draw creatures in strict back-to-front depth order on the single 2D Canvas (or fill-in before 3D mesh lands)
      const activeBiome = LEVEL_BIOMES[currentLevel] ?? LEVEL_BIOMES[1];
      const hazeRgb = lightMode ? activeBiome.hazeLight : activeBiome.hazeDark;
      const rayRgb = lightMode ? activeBiome.rayRgbLight : activeBiome.rayRgbDark;

      for (let i = 0; i < fishes.length; i += 1) {
        const fish = fishes[i];
        if (use3D && stage3D?.hasActiveMesh(fish.uid)) {
          continue;
        }

        const sunbeamFactor = computeWaterSunbeamFactor(
          fish.x / Math.max(1, w),
          fish.y / Math.max(1, h),
          timeSec,
          currentLevel,
        );
        const renderedBaked =
          activeBudget.useBaked3D &&
          drawBakedFish3DSprite(ctx, fish, growthScale, viewScale, timeSec, {
            hazeRgb,
            rayRgb,
            sunbeamFactor,
            lightMode,
          });
        if (renderedBaked) {
          continue;
        }

        const vecRenderer = ensureVectorFishRenderer();
        if (!vecRenderer) {
          continue;
        }

        const depthScale = 0.72 + fish.depth * 0.38;
        const realSize =
          fish.species.baseSize * growthScale * viewScale * fish.sizeJitter * depthScale;
        const isElongated =
          fish.species.kind === 'ribbon-eel' || fish.species.kind === 'oarfish';
        const segSpacing = isElongated
          ? realSize * 0.28
          : fish.species.kind === 'whale' ||
              fish.species.kind === 'shark' ||
              fish.species.kind === 'billfish' ||
              fish.species.kind === 'prehistoric'
            ? realSize * 0.21
            : realSize * 0.22;
        const waveAmp = isElongated
          ? 2.1
          : fish.species.kind === 'koi' || fish.species.kind === 'betta'
            ? 1.05
            : 0.85;
        vecRenderer.updateFishSpine(
          fish,
          segSpacing,
          waveAmp,
          isElongated ? 0.52 : 0.62,
          dt,
        );
        vecRenderer.drawArticulatedCreature(ctx, fish, growthScale, timeSec, viewScale);
      }

      // Layer 2 (ONLY when Realtime-3D is enabled): Lazy Three.js WebGL Stage
      const glCanvas = glCanvasRef.current;
      if (glCanvas) {
        const nextGlVis = use3D ? 'visible' : 'hidden';
        if (glCanvas.style.visibility !== nextGlVis) {
          glCanvas.style.visibility = nextGlVis;
        }
      }
      if (use3D && stage3D) {
        stage3D.syncAndRender({
          fishes: entitiesRef.current,
          width: w,
          height: h,
          timeSec,
          dt,
          rawDt,
          growthScale,
          viewScale,
          lightMode,
          currentLevel,
        });
      }

      // Foreground Pass: drawn directly onto the SAME Canvas in single-canvas modes, or fgCanvas in realtime-3d
      const overlayCtx = fgCtx ?? ctx;
      if (fgCtx) {
        fgCtx.save();
        fgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        fgCtx.clearRect(0, 0, w, h);
      }

      // Foreground Reef Overhangs, Caustic Rim Light, Anemones & Depth Bokeh (fish swim naturally behind!)
      envRenderer.drawForeground(
        overlayCtx,
        w,
        h,
        timeSec,
        dt,
        currentLevel,
        lightMode,
        parallaxRef.current,
      );

      // Smooth Acoustic Ripple Rings
      shockwavesRef.current = shockwavesRef.current.filter((sw) => sw.alpha > 0.015);
      for (const sw of shockwavesRef.current) {
        sw.r += 420 * dt;
        sw.alpha *= Math.pow(0.24, dt);
        overlayCtx.save();
        overlayCtx.strokeStyle = `${sw.hue} ${sw.alpha.toFixed(3)})`;
        overlayCtx.lineWidth = 2.4;
        overlayCtx.beginPath();
        overlayCtx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
        overlayCtx.stroke();
        overlayCtx.restore();
      }

      // Minimal hover name pill over inspected swimming fish
      if (hoveredFishUidRef.current) {
        const hovered = entitiesRef.current.find(
          (f) => f.uid === hoveredFishUidRef.current && !f.fleeing,
        );
        if (hovered) {
          const tipText = hovered.species.name;
          overlayCtx.save();
          overlayCtx.font = '500 11.5px "PingFang SC", system-ui, sans-serif';
          const tw = overlayCtx.measureText(tipText).width;
          const bw = tw + 18;
          const bh = 23;
          const bx = Math.max(bw * 0.5 + 10, Math.min(w - bw * 0.5 - 10, hovered.x));
          const by = Math.max(36, hovered.y - Math.max(26, hovered.species.baseSize * 0.65) - 12);

          overlayCtx.fillStyle = lightMode
            ? 'rgba(248, 252, 255, 0.78)'
            : 'rgba(4, 16, 28, 0.64)';
          overlayCtx.strokeStyle = lightMode
            ? 'rgba(12, 74, 110, 0.16)'
            : 'rgba(186, 230, 253, 0.24)';
          overlayCtx.lineWidth = 1;
          overlayCtx.beginPath();
          overlayCtx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, 999);
          overlayCtx.fill();
          overlayCtx.stroke();

          overlayCtx.fillStyle = lightMode ? '#0c2a42' : '#e2f2fe';
          overlayCtx.textAlign = 'center';
          overlayCtx.textBaseline = 'middle';
          overlayCtx.fillText(tipText, bx, by + 0.5);
          overlayCtx.restore();
        }
      }

      if (fgCtx) {
        fgCtx.restore();
      }
      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const hitTestFish = (x: number, y: number): FishEntity | null => {
    const w = stageRef.current?.clientWidth || 1200;
    const h = stageRef.current?.clientHeight || 640;
    const viewScale = computeAquariumViewScale(w, h);
    const growthScale = computeFishGrowthScale(stateRef.current.snapshot.quietSeconds);
    const fishes = entitiesRef.current;
    const stage3D = stage3DRef.current;
    const is3DActive = Boolean(stage3D?.isSupported());
    const isBakedActive =
      !is3DActive && getRenderTierBudget(stateRef.current.renderTier).useBaked3D;

    // Check foreground fish first (reverse render order)
    for (let i = fishes.length - 1; i >= 0; i -= 1) {
      const f = fishes[i];
      if (f.fleeing) continue;
      const depthScale = 0.72 + f.depth * 0.42;
      const effectiveScale = growthScale * viewScale * depthScale * f.sizeJitter;
      const isFish3D = is3DActive && Boolean(stage3D?.hasActiveMesh(f.uid));
      const isFishBaked = isBakedActive && hasBakedFishSprite(f.species.id);
      const isFishCentered3D = isFish3D || isFishBaked;
      const radiusBoost = isFish3D
        ? Math.max(1.0, stage3D?.getHitRadiusScale(f.uid) ?? 1.0)
        : isFishBaked
          ? Math.max(1.0, getBakedFishHitRadiusScale(f.species.id))
          : 1.0;
      const hitRadius = Math.max(
        24,
        f.species.baseSize * effectiveScale * (isFishCentered3D ? 0.96 : 0.88) * radiusBoost,
      );
      const hitR2 = hitRadius * hitRadius;

      const dxHead = x - f.x;
      const dyHead = y - f.y;
      if (dxHead * dxHead + dyHead * dyHead <= hitR2) {
        return f;
      }

      if (isFishCentered3D) {
        // 3D models & baked 3D sprites are centered around (f.x, f.y) extending symmetrically along ±facing
        const facingSign = f.facing >= 0 ? 1 : -1;
        const halfSpan = f.species.baseSize * effectiveScale * 0.48;
        const endR = hitRadius * 0.76;
        const endR2 = endR * endR;
        const dxNose = x - (f.x + facingSign * halfSpan);
        const dyEnd = y - f.y;
        if (dxNose * dxNose + dyEnd * dyEnd <= endR2) {
          return f;
        }
        const dxTail = x - (f.x - facingSign * halfSpan);
        if (dxTail * dxTail + dyEnd * dyEnd <= endR2) {
          return f;
        }
        continue;
      }

      for (let s = 1; s < f.spine.length; s += 1) {
        const pt = f.spine[s];
        const dx = x - pt.x;
        const dy = y - pt.y;
        const segR = hitRadius * 0.78;
        if (dx * dx + dy * dy <= segR * segR) {
          return f;
        }
      }
    }
    return null;
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = hitTestFish(x, y);
    if (hit) {
      shockwavesRef.current.push({
        x: hit.x,
        y: hit.y,
        r: 6,
        maxR: 68,
        alpha: 0.55,
        hue: 'rgba(103, 232, 249,',
      });
      stateRef.current.onSelectFish?.(hit.species);
      return;
    }

    const nowMs = performance.now();
    const lastTap = lastWaterTapRef.current;
    const isDoubleWaterTap =
      nowMs - lastTap.at < 380 && Math.hypot(x - lastTap.x, y - lastTap.y) < 46;
    if (isDoubleWaterTap) {
      lastWaterTapRef.current = { x: 0, y: 0, at: 0 };
      // Double-tap / double-click on water scatters gentle glowing micro-plankton morsels for fish to nibble!
      const count = 7;
      for (let m = 0; m < count && foodMotesRef.current.length < 24; m += 1) {
        const angle = (m / count) * Math.PI * 2 + Math.random() * 0.6;
        const spread = 20 + Math.random() * 32;
        foodMotesRef.current.push({
          x: x + Math.cos(angle) * (6 + Math.random() * 14),
          y: y + Math.sin(angle) * (3 + Math.random() * 8),
          vx: Math.cos(angle) * spread,
          vy: 13 + Math.random() * 10,
          r: 1.5 + Math.random() * 0.85,
          alpha: 0.92,
          wobble: Math.random() * Math.PI * 2,
          life: 13 + Math.random() * 4,
        });
      }
      shockwavesRef.current.push(
        {
          x,
          y,
          r: 3,
          maxR: 72,
          alpha: 0.44,
          hue: 'rgba(254, 240, 138,',
        },
        {
          x,
          y,
          r: 1,
          maxR: 44,
          alpha: 0.34,
          hue: 'rgba(186, 230, 253,',
        },
      );
      return;
    }
    lastWaterTapRef.current = { x, y, at: nowMs };

    // Realistic concentric water ripple + micro-bubbles + subtle nearby fish reaction on single water tap
    shockwavesRef.current.push(
      {
        x,
        y,
        r: 4,
        maxR: 64,
        alpha: 0.42,
        hue: 'rgba(165, 243, 252,',
      },
      {
        x,
        y,
        r: 1,
        maxR: 40,
        alpha: 0.28,
        hue: 'rgba(224, 242, 254,',
      },
    );

    const w = Math.max(1, stageRef.current?.clientWidth || rect.width || 1200);
    const h = Math.max(1, stageRef.current?.clientHeight || rect.height || 640);
    for (let b = 0; b < 3 && bubblesRef.current.length < 105; b += 1) {
      bubblesRef.current.push({
        x: x / w + (Math.random() - 0.5) * 0.012,
        y: y / h + (Math.random() - 0.5) * 0.012,
        r: 1.2 + Math.random() * 2.2,
        vy: 0.05 + Math.random() * 0.035,
        wobble: Math.random() * Math.PI * 2,
        isPanic: false,
        life: 8,
      });
    }

    for (const f of entitiesRef.current) {
      if (f.fleeing || f.species.layer === 'bg') continue;
      const dx = f.x - x;
      const dy = f.y - y;
      const d = Math.hypot(dx, dy);
      if (d > 4 && d < 125) {
        // Close tap: fish flicks smoothly away from the water disturbance
        const imp = ((125 - d) / 125) * 34;
        f.vx += (dx / d) * imp;
        f.vy += (dy / d) * imp * 0.55;
      } else if (d >= 125 && d < 260) {
        // Distant ripple: fish turns gently toward the vibration out of curiosity
        const attract = ((260 - d) / 135) * 14;
        f.vx -= (dx / d) * attract;
        f.vy -= (dy / d) * attract * 0.4;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    pointerRef.current.x = x;
    pointerRef.current.y = y;
    pointerRef.current.active = true;

    const hit = e.pointerType === 'mouse' ? hitTestFish(x, y) : null;
    const nextHoverUid = hit?.uid ?? null;
    if (hoveredFishUidRef.current !== nextHoverUid) {
      hoveredFishUidRef.current = nextHoverUid;
      setHoveringFish(nextHoverUid !== null);
    }
  };

  const currentStageLevel = levelProgress.current.level;
  const stageLightMode = settings.displayMode === 'light';
  const stageBiome = LEVEL_BIOMES[currentStageLevel] ?? LEVEL_BIOMES[1];
  const oceanGradientCss = useMemo(() => {
    const stops = stageLightMode ? stageBiome.lightStops : stageBiome.darkStops;
    return `linear-gradient(180deg, ${stops[0]} 0%, ${stops[1]} 30%, ${stops[2]} 72%, ${stops[3]} 100%)`;
  }, [stageLightMode, stageBiome]);

  const isRealtime3D = renderTier === 'realtime-3d';

  const clearHoverState = () => {
    pointerRef.current.active = false;
    hoveredFishUidRef.current = null;
    setHoveringFish(false);
  };

  return (
    <div className="aquarium-theme">
      <div ref={stageRef} className="aquarium-stage" style={{ background: oceanGradientCss }}>
        {isRealtime3D ? (
          <>
            <canvas ref={bgCanvasRef} className="aquarium-canvas aquarium-bg-canvas" />
            <canvas key={renderTier} ref={glCanvasRef} className="aquarium-canvas aquarium-3d-canvas" />
            <canvas
              ref={fgCanvasRef}
              className={`aquarium-canvas aquarium-fg-canvas aquarium-canvas-interactive ${hoveringFish ? 'is-fish-hover' : ''}`}
              onClick={handleCanvasClick}
              onPointerMove={handlePointerMove}
              onPointerLeave={clearHoverState}
              aria-label="蓝洞水族馆深海画布"
            />
          </>
        ) : (
          <canvas
            ref={bgCanvasRef}
            className={`aquarium-canvas aquarium-single-canvas aquarium-canvas-interactive ${hoveringFish ? 'is-fish-hover' : ''}`}
            onClick={handleCanvasClick}
            onPointerMove={handlePointerMove}
            onPointerLeave={clearHoverState}
            aria-label="蓝洞水族馆深海画布"
          />
        )}

        <div className="aquarium-vignette" aria-hidden="true" />
      </div>
    </div>
  );
};
