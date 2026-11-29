import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Eye,
  EyeOff,
  Fish,
  Gauge,
  PlusCircle,
  Sparkles,
  Utensils,
  Zap,
} from 'lucide-react';
import {
  AQUARIUM_MAX_FISH,
  AQUARIUM_SPAWN_INTERVAL_SEC,
  computeAcousticScareTarget,
  computeFishGrowthScale,
  computeNoiseFleePlan,
  createInitialAquariumSpecies,
  FISH_SPECIES,
  FishSpecies,
  pickNextSpawnSpecies,
} from '../../core/aquarium';
import { formatDuration } from '../../core/QuietEngine';
import { StageHero } from '../StageHero';
import {
  Bubble,
  drawArticulatedCreature,
  drawCoralShelter,
  drawGlowingAnemone,
  drawUnderwaterCaustics,
  FishEntity,
  FoodPellet,
  Shockwave,
  SiltPuff,
  SparkParticle,
  updateFishSpine,
} from './aquariumRenderer';
import { ThemeVisualProps } from './themeProps';

type FleeSensitivity = 'high' | 'normal' | 'gentle';

const SENSITIVITY_STORAGE_KEY = 'quiet-guard:aquarium-sensitivity:v1';
const SENSITIVITY_CONFIG: Record<
  FleeSensitivity,
  { label: string; offsetDb: number; next: FleeSensitivity; hint: string }
> = {
  high: {
    label: '灵敏:高',
    offsetDb: 0,
    next: 'normal',
    hint: '高灵敏：说话或响动立刻吓跑鱼群，点击切换为标准',
  },
  normal: {
    label: '灵敏:中',
    offsetDb: 4,
    next: 'gentle',
    hint: '标准灵敏：明显噪音吓跑鱼群，点击切换为柔和',
  },
  gentle: {
    label: '灵敏:低',
    offsetDb: 8,
    next: 'high',
    hint: '柔和灵敏：仅较大噪音吓跑鱼群，点击切换为高灵敏',
  },
};

function loadInitialSensitivity(): FleeSensitivity {
  try {
    const saved = window.localStorage.getItem(SENSITIVITY_STORAGE_KEY);
    if (saved === 'high' || saved === 'normal' || saved === 'gentle') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'high';
}

interface TankStats {
  activeCount: number;
  speciesCount: number;
  addedCount: number;
  scaredAwayCount: number;
  nextSpawnSec: number;
  spawnProgress: number;
  mood: 'calm' | 'alert' | 'panic' | 'empty';
  lastEventText: string;
}

export const ZenAquariumTheme: React.FC<ThemeVisualProps> = ({
  snapshot,
  settings,
  audioLive = false,
  liveRawDb,
  onOpenAquariumCatalog,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [immersiveView, setImmersiveView] = useState(false);
  const [sensitivity, setSensitivity] = useState<FleeSensitivity>(loadInitialSensitivity);

  const cycleSensitivity = () => {
    setSensitivity((prev) => {
      const next = SENSITIVITY_CONFIG[prev].next;
      try {
        window.localStorage.setItem(SENSITIVITY_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  };

  const currentLiveDb =
    audioLive && typeof liveRawDb === 'number' ? liveRawDb : snapshot.currentDb;

  const stateRef = useRef({
    snapshot,
    settings,
    audioLive,
    currentLiveDb,
    sensitivity,
  });
  stateRef.current = {
    snapshot,
    settings,
    audioLive,
    currentLiveDb,
    sensitivity,
  };

  const entitiesRef = useRef<FishEntity[]>([]);
  const fishUidSeqRef = useRef(1);
  const bubblesRef = useRef<Bubble[]>([]);
  const shockwavesRef = useRef<Shockwave[]>([]);
  const foodsRef = useRef<FoodPellet[]>([]);
  const sparksRef = useRef<SparkParticle[]>([]);
  const siltsRef = useRef<SiltPuff[]>([]);
  const foodIdRef = useRef(1);
  const pointerRef = useRef<{ x: number; y: number; active: boolean; lastTrail: number }>({
    x: -999,
    y: -999,
    active: false,
    lastTrail: 0,
  });

  // 30s spawn & responsive multi-tier noise flee counters
  const spawnElapsedRef = useRef(0);
  const fleeCooldownRef = useRef(0);
  const lastSeverityRankRef = useRef(0);
  const addedCountRef = useRef(0);
  const scaredAwayCountRef = useRef(0);
  const lastEventTextRef = useRef('每安静 30 秒游来一条新鱼 · 点击水面可投喂发光鱼食');
  const prevDbRef = useRef(currentLiveDb);
  const ambientFloorRef = useRef(settings.baselineDb);
  const peakScareRef = useRef(0);
  const initializedRef = useRef(false);

  const [tankStats, setTankStats] = useState<TankStats>({
    activeCount: 11,
    speciesCount: 10,
    addedCount: 0,
    scaredAwayCount: 0,
    nextSpawnSec: AQUARIUM_SPAWN_INTERVAL_SEC,
    spawnProgress: 0,
    mood: 'calm',
    lastEventText: '每安静 30 秒游来一条新鱼 · 点击水面可投喂发光鱼食',
  });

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
    const startX = fromEdge
      ? enterFromLeft
        ? -26
        : w + 26
      : w * (0.14 + Math.random() * 0.72);
    const startY =
      species.layer === 'bg'
        ? h * (0.18 + Math.random() * 0.3)
        : h * (0.2 + Math.random() * 0.54);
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

  const spawnOneFish = (explicitSpecies?: FishSpecies, fromEdge = true) => {
    const w = canvasRef.current?.clientWidth || 1200;
    const h = canvasRef.current?.clientHeight || 640;
    const resident = entitiesRef.current.filter((f) => !f.fleeing);
    if (resident.length >= AQUARIUM_MAX_FISH) {
      lastEventTextRef.current = `鱼缸已满 ${AQUARIUM_MAX_FISH} 尾，生态繁盛！`;
      return;
    }

    const presentIds = resident.map((f) => f.species.id);
    const species = explicitSpecies ?? pickNextSpawnSpecies(presentIds);
    const isDuplicate = presentIds.includes(species.id);
    const fish = makeFishEntity(species, w, h, fromEdge);
    entitiesRef.current.push(fish);
    entitiesRef.current.sort((a, b) => a.depth - b.depth);

    addedCountRef.current += 1;
    lastEventTextRef.current = isDuplicate
      ? `新同伴「${species.name}」加入鱼群 (+1)`
      : `新品种「${species.name}」游入鱼缸 (+1)`;

    // Soft arrival cyan ripple at entry side
    if (fromEdge) {
      shockwavesRef.current.push({
        x: fish.x < w * 0.5 ? 28 : w - 28,
        y: fish.y,
        r: 8,
        maxR: 130,
        alpha: 0.55,
        hue: 'rgba(56, 189, 248,',
      });
    }
  };

  const scareFishAway = (count = 1, originX?: number, originY?: number) => {
    const w = canvasRef.current?.clientWidth || 1200;
    const h = canvasRef.current?.clientHeight || 640;
    const bx = originX ?? w * 0.5;
    const by = originY ?? h * 0.18;

    // Gentle expanding acoustic ripple (never flashes the whole screen!)
    shockwavesRef.current.push(
      {
        x: bx,
        y: by,
        r: 18,
        maxR: Math.max(w, h) * 0.82,
        alpha: 0.62,
        hue: 'rgba(251, 113, 133,',
      },
      {
        x: bx,
        y: by,
        r: 5,
        maxR: Math.max(w, h) * 0.58,
        alpha: 0.46,
        hue: 'rgba(56, 189, 248,',
      },
    );

    // Subtle seabed silt swirl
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
      lastEventTextRef.current = '鱼群都被声音吓跑啦！保持安静 30 秒等待新鱼游回';
      return;
    }

    // Rank reef/midground swimmers closest to epicenter first, then giants if wave exceeds them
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
    const targetCount = Math.min(ordered.length, Math.max(1, Math.round(count)));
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

      // Subtle startled bubbles behind each fleeing fish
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

    // Remaining fish react gently (pufferfish puffs up, others veer softly without chaotic speed-up)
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

    scaredAwayCountRef.current += victims.length;
    lastEventTextRef.current =
      victims.length === 1
        ? `「${victims[0].species.name}」被声音吓跑游出了鱼缸 (-1)`
        : `噪音惊吓！${victims.length} 条鱼（含「${victims[0].species.name}」）吓跑游出鱼缸 (-${victims.length})`;
  };

  const populateAllSpecies = () => {
    const w = canvasRef.current?.clientWidth || 1200;
    const h = canvasRef.current?.clientHeight || 640;
    const presentIds = new Set(
      entitiesRef.current.filter((f) => !f.fleeing).map((f) => f.species.id),
    );
    let added = 0;
    for (const sp of FISH_SPECIES) {
      if (!presentIds.has(sp.id) && entitiesRef.current.length < AQUARIUM_MAX_FISH) {
        entitiesRef.current.push(makeFishEntity(sp, w, h, true));
        added += 1;
      }
    }
    if (added === 0) {
      spawnOneFish(undefined, true);
    } else {
      entitiesRef.current.sort((a, b) => a.depth - b.depth);
      addedCountRef.current += added;
      lastEventTextRef.current = `已迎入其余 ${added} 种深海伙伴，16 种海洋生物齐聚！`;
    }
  };

  const dropFoodShower = (cx?: number, cy?: number, count = 8) => {
    const w = canvasRef.current?.clientWidth || 1200;
    const h = canvasRef.current?.clientHeight || 640;
    const baseX = cx ?? w * 0.5;
    const baseY = cy ?? h * 0.16;
    for (let i = 0; i < count; i += 1) {
      foodsRef.current.push({
        id: foodIdRef.current++,
        x: Math.max(40, Math.min(w - 40, baseX + (Math.random() - 0.5) * (cx ? 70 : w * 0.45))),
        y: Math.max(40, baseY + (Math.random() - 0.5) * 28),
        vx: (Math.random() - 0.5) * 14,
        vy: 18 + Math.random() * 16,
        eaten: false,
        glow: 0.8 + Math.random() * 0.4,
      });
    }
    if (foodsRef.current.length > 36) {
      foodsRef.current = foodsRef.current.slice(-36);
    }
  };

  // Seed initial starter fish population once on mount
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const w = canvasRef.current?.clientWidth || 1200;
    const h = canvasRef.current?.clientHeight || 640;
    const starters = createInitialAquariumSpecies();
    entitiesRef.current = starters.map((sp) => makeFishEntity(sp, w, h, false));
    entitiesRef.current.sort((a, b) => a.depth - b.depth);
  }, []);

  // Seed hydrothermal & ambient bubbles
  useEffect(() => {
    if (bubblesRef.current.length === 0) {
      bubblesRef.current = Array.from({ length: 44 }, () => ({
        x: 0.03 + Math.random() * 0.94,
        y: Math.random(),
        r: 1.8 + Math.random() * 5.0,
        vy: 0.032 + Math.random() * 0.058,
        wobble: Math.random() * Math.PI * 2,
      }));
    }
  }, []);

  // Main 60fps Flicker-Free Cinema Aquarium Engine
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let rafId = 0;
    let lastTime = performance.now();
    let lastUiSync = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      const nextW = Math.max(1, Math.floor(w * dpr));
      const nextH = Math.max(1, Math.floor(h * dpr));
      // Guard against redundant WebKit Metal backing-store reallocation (eliminates flicker!)
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const drawKelpForest = (
      ctx: CanvasRenderingContext2D,
      baseX: number,
      baseY: number,
      height: number,
      phase: number,
      sway: number,
      colorA: string,
      colorB: string,
    ) => {
      for (let i = 0; i < 4; i += 1) {
        const offset = (i - 1.5) * 12;
        const bladeH = height * (0.7 + (i % 3) * 0.16);
        const segs = 6;
        const ptsL: { x: number; y: number }[] = [];
        const ptsR: { x: number; y: number }[] = [];
        for (let s = 0; s <= segs; s += 1) {
          const t = s / segs;
          const x =
            baseX +
            offset +
            Math.sin(phase + i * 0.85 - t * 2.1) * sway * t * t * (0.7 + i * 0.12);
          const y = baseY - bladeH * t;
          const halfW = (1 - t * 0.85) * (5.2 + (i % 2) * 1.4);
          ptsL.push({ x: x - halfW, y });
          ptsR.push({ x: x + halfW, y });
        }
        const grad = ctx.createLinearGradient(baseX, baseY, baseX, baseY - bladeH);
        grad.addColorStop(0, colorB);
        grad.addColorStop(1, colorA);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(ptsL[0].x, ptsL[0].y);
        for (let s = 1; s <= segs; s += 1) ctx.lineTo(ptsL[s].x, ptsL[s].y);
        for (let s = segs; s >= 0; s -= 1) ctx.lineTo(ptsR[s].x, ptsR[s].y);
        ctx.closePath();
        ctx.fill();
      }
    };

    const drawCoralBranch = (
      ctx: CanvasRenderingContext2D,
      baseX: number,
      baseY: number,
      scale: number,
      color: string,
      tipGlow: string,
      timeSec: number,
    ) => {
      const branch = (x: number, y: number, angle: number, length: number, depth: number) => {
        if (depth <= 0) return;
        const sway = Math.sin(timeSec * 0.82 + depth + baseX * 0.02) * 0.022;
        const ex = x + Math.cos(angle + sway) * length;
        const ey = y + Math.sin(angle + sway) * length;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, depth * 2.6 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        if (depth === 1) {
          ctx.fillStyle = tipGlow;
          ctx.beginPath();
          ctx.arc(ex, ey, 3.8 * scale, 0, Math.PI * 2);
          ctx.fill();
        }
        branch(ex, ey, angle - 0.52, length * 0.68, depth - 1);
        branch(ex, ey, angle + 0.48, length * 0.63, depth - 1);
      };
      branch(baseX, baseY, -Math.PI / 2, 34 * scale, 4);
      branch(baseX + 9 * scale, baseY, -Math.PI / 2 - 0.36, 24 * scale, 3);
    };

    const draw = (now: number) => {
      const dt = Math.min(0.045, Math.max(0.006, (now - lastTime) / 1000));
      lastTime = now;
      const timeSec = now / 1000;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;

      const {
        snapshot: snap,
        settings: cfg,
        currentLiveDb: liveDb,
        audioLive: isLive,
        sensitivity: fleeSensitivity,
      } = stateRef.current;
      const lightMode = cfg.displayMode === 'light';
      const growthScale = computeFishGrowthScale(snap.quietSeconds);
      const viewScale = Math.min(1.65, Math.max(0.95, w / 1120));
      const explicitlyPaused = !snap.running && snap.totalSeconds > 0;

      // Live decibel, rolling quiet-room ambient floor & sudden spike tracking
      const effectiveDb = isLive ? liveDb : snap.currentDb;
      const dbSpikeDelta = isLive ? Math.max(0, liveDb - prevDbRef.current) : 0;
      // ~0.45s decay so 100ms-sampled claps/knocks stay visible across frames
      prevDbRef.current = prevDbRef.current + (effectiveDb - prevDbRef.current) * Math.min(1, dt * 2.2);

      // Slow-tracking room quiet floor (never rises into warning/speech range)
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
      const scare = peakScareRef.current;

      // --- RESPONSIVE MULTI-TIER NOISE FLEEING (ACTIVE WHENEVER MIC OR SESSION IS LIVE) ---
      const fleePlan =
        isLive || snap.running
          ? computeNoiseFleePlan({
              liveDb: effectiveDb,
              baselineDb: cfg.baselineDb,
              warningDb: cfg.warningDb,
              breachDb: cfg.breachDb,
              dbAboveAmbient,
              dbSpikeDelta,
              status: snap.status,
              sensitivityOffsetDb: SENSITIVITY_CONFIG[fleeSensitivity].offsetDb,
            })
          : null;

      // Cooldown resets faster once room quiets down so the next burst reacts instantaneously
      fleeCooldownRef.current = Math.max(
        0,
        fleeCooldownRef.current - dt * (fleePlan === null ? 2.5 : 1.0),
      );

      if (fleePlan !== null) {
        const sevRank =
          fleePlan.severity === 'burst' ? 3 : fleePlan.severity === 'strong' ? 2 : 1;
        // Escalation override: if noise suddenly jumps up a tier (e.g., quiet/mild -> loud burst), flee NOW!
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
        if (!explicitlyPaused) {
          // --- EVERY 30 SECONDS OF CALM SPAWNS +1 NEW FISH (SAME OR DIFFERENT SPECIES) ---
          spawnElapsedRef.current += dt;
          if (spawnElapsedRef.current >= AQUARIUM_SPAWN_INTERVAL_SEC) {
            spawnElapsedRef.current -= AQUARIUM_SPAWN_INTERVAL_SEC;
            spawnOneFish(undefined, true);
          }
        }
      }

      // Sync HUD counters cleanly at ~5 Hz
      if (now - lastUiSync > 200) {
        lastUiSync = now;
        const residents = entitiesRef.current.filter((f) => !f.fleeing);
        const speciesSet = new Set(residents.map((f) => f.species.id));
        const mood: TankStats['mood'] =
          residents.length === 0
            ? 'empty'
            : fleePlan !== null || scare >= 0.58
              ? 'panic'
              : scare >= 0.24
                ? 'alert'
                : 'calm';

        setTankStats({
          activeCount: residents.length,
          speciesCount: speciesSet.size,
          addedCount: addedCountRef.current,
          scaredAwayCount: scaredAwayCountRef.current,
          nextSpawnSec: Math.max(0, Math.ceil(AQUARIUM_SPAWN_INTERVAL_SEC - spawnElapsedRef.current)),
          spawnProgress: Math.min(1, spawnElapsedRef.current / AQUARIUM_SPAWN_INTERVAL_SEC),
          mood,
          lastEventText: lastEventTextRef.current,
        });
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1) Steady, lush multi-stop deep ocean gradient (NO sudden flashing color swaps!)
      const oceanGrad = ctx.createLinearGradient(0, 0, 0, h);
      if (lightMode) {
        oceanGrad.addColorStop(0, '#c7effc');
        oceanGrad.addColorStop(0.28, '#38bdf8');
        oceanGrad.addColorStop(0.7, '#0369a1');
        oceanGrad.addColorStop(1, '#082f49');
      } else {
        oceanGrad.addColorStop(0, '#0a3d5c');
        oceanGrad.addColorStop(0.32, '#062640');
        oceanGrad.addColorStop(0.72, '#031528');
        oceanGrad.addColorStop(1, '#010812');
      }
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(0, 0, w, h);

      // 2) Smooth Volumetric Tyndall God Rays (steady serene cyan, zero strobe!)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 6; i += 1) {
        const beamX = w * (0.08 + i * 0.17) + Math.sin(timeSec * 0.35 + i * 1.1) * 42;
        const beamW = 55 + (i % 3) * 28;
        const beamGrad = ctx.createLinearGradient(beamX, 0, beamX + 140, h * 0.86);
        beamGrad.addColorStop(0, lightMode ? 'rgba(255, 255, 255, 0.25)' : 'rgba(125, 211, 252, 0.15)');
        beamGrad.addColorStop(0.6, 'rgba(56, 189, 248, 0.04)');
        beamGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(beamX - beamW * 0.45, 0);
        ctx.lineTo(beamX + beamW * 0.55, 0);
        ctx.lineTo(beamX + beamW * 2.2 + 90, h * 0.88);
        ctx.lineTo(beamX - beamW * 0.3, h * 0.88);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 3) Steady Natural Multi-Harmonic Water Surface (constant physical wave rhythm)
      ctx.save();
      const waveAmp = 3.2;
      const waveFreq = 0.012;
      for (let line = 0; line < 3; line += 1) {
        ctx.strokeStyle = `rgba(186, 230, 253, ${(0.42 - line * 0.12).toFixed(2)})`;
        ctx.lineWidth = 2.1 - line * 0.45;
        ctx.beginPath();
        for (let px = 0; px <= w; px += 12) {
          const py =
            14 +
            line * 8 +
            Math.sin(px * waveFreq + timeSec * 1.75 + line * 1.4) * waveAmp +
            Math.cos(px * waveFreq * 1.9 - timeSec * 2.15) * (waveAmp * 0.35);
          if (px === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.restore();

      // 4) Far abyssal ridge silhouette
      ctx.fillStyle = lightMode ? 'rgba(6, 54, 82, 0.25)' : 'rgba(2, 14, 27, 0.72)';
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, h * 0.8);
      ctx.quadraticCurveTo(w * 0.16, h * 0.68, w * 0.34, h * 0.82);
      ctx.quadraticCurveTo(w * 0.52, h * 0.71, w * 0.7, h * 0.83);
      ctx.quadraticCurveTo(w * 0.86, h * 0.69, w, h * 0.79);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // 5) Coral Sandbed + Procedural Underwater Caustics
      const sandGrad = ctx.createLinearGradient(0, h * 0.8, 0, h);
      sandGrad.addColorStop(0, lightMode ? '#d4b483' : '#1b3b52');
      sandGrad.addColorStop(0.5, lightMode ? '#b08e5d' : '#10283b');
      sandGrad.addColorStop(1, lightMode ? '#8a693e' : '#081624');
      ctx.fillStyle = sandGrad;
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, h * 0.87);
      ctx.quadraticCurveTo(w * 0.24, h * 0.81, w * 0.5, h * 0.875);
      ctx.quadraticCurveTo(w * 0.78, h * 0.92, w, h * 0.845);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      drawUnderwaterCaustics(ctx, w, h, timeSec, lightMode);

      // 6) Kelp Forest, Corals & Bioluminescent Anemones (constant calm ocean current)
      const swayStrength = 7.5;
      [
        [0.04, 0.22, 0.2],
        [0.105, 0.27, 2.0],
        [0.165, 0.17, 4.1],
        [0.845, 0.18, 1.5],
        [0.9, 0.26, 3.2],
        [0.955, 0.2, 5.1],
      ].forEach(([xr, hr, ph], idx) => {
        drawKelpForest(
          ctx,
          w * xr,
          h * 0.91,
          h * hr,
          timeSec * 1.05 + ph,
          swayStrength * (0.7 + (idx % 3) * 0.15),
          idx % 2 === 0 ? 'rgba(52, 211, 153, 0.74)' : 'rgba(45, 212, 191, 0.68)',
          'rgba(6, 78, 59, 0.85)',
        );
      });

      drawCoralBranch(ctx, w * 0.08, h * 0.9, 1.22, 'rgba(244, 114, 182, 0.76)', '#fbcfe8', timeSec);
      drawCoralBranch(ctx, w * 0.15, h * 0.91, 0.92, 'rgba(192, 132, 252, 0.66)', '#e9d5ff', timeSec);
      drawCoralBranch(ctx, w * 0.89, h * 0.9, 1.18, 'rgba(251, 113, 133, 0.74)', '#fecdd3', timeSec);
      drawCoralBranch(ctx, w * 0.825, h * 0.92, 0.86, 'rgba(251, 146, 60, 0.65)', '#fed7aa', timeSec);

      drawGlowingAnemone(ctx, w * 0.23, h * 0.875, 0.78, timeSec, 'rgba(56, 189, 248, 0.65)', '#bae6fd');
      drawGlowingAnemone(ctx, w * 0.76, h * 0.885, 0.82, timeSec, 'rgba(192, 132, 252, 0.68)', '#f5d0fe');

      // 7) Bioluminescent Plankton (steady oceanic drift)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 60; i += 1) {
        const px =
          ((i * 97.13 + timeSec * 7.5 * (0.7 + (i % 4) * 0.22)) % (w + 40)) - 20;
        const py =
          ((i * 53.7 + Math.sin(timeSec * 0.65 + i) * 10) % (h * 0.84)) + h * 0.04;
        const pr = 0.75 + (i % 3) * 0.6;
        ctx.fillStyle = i % 5 === 0 ? '#67e8f9' : i % 7 === 0 ? '#c084fc' : '#bae6fd';
        ctx.globalAlpha = 0.22 + (i % 5) * 0.11;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 8) Seabed Silt Clouds
      siltsRef.current = siltsRef.current.filter((s) => s.alpha > 0.015);
      for (const s of siltsRef.current) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 0.95;
        s.vy *= 0.95;
        s.r += 14 * dt;
        s.alpha *= 0.975;
        const sg = ctx.createRadialGradient(s.x, s.y, 1, s.x, s.y, s.r);
        sg.addColorStop(0, `rgba(148, 197, 224, ${s.alpha})`);
        sg.addColorStop(1, 'rgba(148, 197, 224, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 9) Falling Glowing Fish Food Pellets
      foodsRef.current = foodsRef.current.filter((f) => !f.eaten && f.y < h * 0.89);
      for (const food of foodsRef.current) {
        food.y += food.vy * dt;
        food.x += (food.vx + Math.sin(timeSec * 2.5 + food.id) * 8) * dt;
        food.vx *= 0.98;

        ctx.save();
        ctx.fillStyle = '#fde047';
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(food.x, food.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 10) Underwater Rising & Panic Bubbles
      bubblesRef.current = bubblesRef.current.filter((b) => {
        if (b.isPanic) {
          b.life = (b.life ?? 1) - dt;
          return b.life > 0 && b.y > 0.03;
        }
        return true;
      });
      for (const b of bubblesRef.current) {
        b.y -= b.vy * dt;
        b.wobble += dt * 2.0;
        if (!b.isPanic && b.y < 0.04) {
          b.y = 0.91;
          b.x =
            Math.random() < 0.45
              ? (Math.random() < 0.5 ? 0.1 : 0.89) + (Math.random() - 0.5) * 0.06
              : 0.03 + Math.random() * 0.94;
        }
        const bx = b.x * w + Math.sin(b.wobble) * (b.isPanic ? 4 : 7);
        const by = b.y * h;
        ctx.strokeStyle = b.isPanic ? 'rgba(254, 205, 211, 0.68)' : 'rgba(186, 230, 253, 0.48)';
        ctx.fillStyle = 'rgba(224, 242, 254, 0.12)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(bx, by, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // 11) BOIDS FLOCKING + FLEE-OUT DEPARTURE + ARTICULATED SPINE SIMULATION
      const fishes = entitiesRef.current;
      for (let i = fishes.length - 1; i >= 0; i -= 1) {
        const fish = fishes[i];
        if (fish.entryGlow && fish.entryGlow > 0) {
          fish.entryGlow = Math.max(0, fish.entryGlow - dt * 0.42);
        }

        if (fish.fleeing) {
          // FLEEING FISH: Streamlined dart cleanly off the tank edge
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

          // Once completely outside the viewport, permanently remove the scared-away fish!
          if (fish.x < -140 || fish.x > w + 140) {
            fishes.splice(i, 1);
            continue;
          }
        } else {
          // RESIDENT FISH: Unhurried, realistic underwater cruising & smooth 3D turning
          fish.panicTimer = Math.max(0, fish.panicTimer - dt);
          const effectiveTargetScare = fish.panicTimer > 0 ? Math.max(scare, 0.7) : scare;
          const reactRate = effectiveTargetScare > fish.scaredLevel ? 4.5 : 1.0;
          fish.scaredLevel +=
            (effectiveTargetScare - fish.scaredLevel) * Math.min(1, dt * reactRate);

          const isLargeBg = fish.species.layer === 'bg';
          const isJelly = fish.species.kind === 'jellyfish';
          const baseCruise = fish.species.speed * (isLargeBg ? 26 : 36);
          const seed = fish.driftSeed ?? 0;

          // Gentle Boids Flocking for schooling species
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

          // Smooth food-seeking behavior
          if (!isLargeBg && !isJelly && fish.scaredLevel < 0.45 && foodsRef.current.length > 0) {
            let nearestFood: FoodPellet | null = null;
            let nearestDist = 240;
            for (const f of foodsRef.current) {
              if (f.eaten) continue;
              const d = Math.hypot(f.x - fish.x, f.y - fish.y);
              if (d < nearestDist) {
                nearestDist = d;
                nearestFood = f;
              }
            }
            if (nearestFood) {
              const dx = nearestFood.x - fish.x;
              const dy = nearestFood.y - fish.y;
              const d = Math.hypot(dx, dy) || 1;
              fish.vx += (dx / d) * 115 * dt;
              fish.vy += (dy / d) * 85 * dt;
              if (d < 18) {
                nearestFood.eaten = true;
                for (let sp = 0; sp < 7; sp += 1) {
                  const a = (sp / 7) * Math.PI * 2;
                  sparksRef.current.push({
                    x: nearestFood.x,
                    y: nearestFood.y,
                    vx: Math.cos(a) * (25 + Math.random() * 35),
                    vy: Math.sin(a) * (25 + Math.random() * 35),
                    r: 1.8 + Math.random() * 1.8,
                    alpha: 1,
                    color: '#fde047',
                  });
                }
              }
            }
          }

          // Gentle cursor wake interaction
          if (pointerRef.current.active && !isLargeBg) {
            const pdx = fish.x - pointerRef.current.x;
            const pdy = fish.y - pointerRef.current.y;
            const pd = Math.hypot(pdx, pdy);
            if (pd > 4 && pd < 105) {
              const repel = (105 - pd) / 105;
              fish.vx += (pdx / pd) * repel * 105 * dt;
              fish.vy += (pdy / pd) * repel * 70 * dt;
            }
          }

          if (isJelly) {
            const pulseThrust = Math.max(0, Math.sin(fish.phase * 0.38));
            fish.vy += (9 - pulseThrust * 20) * dt;
            fish.vx += Math.sin(timeSec * 0.32 + seed) * 6 * dt;
            const drag = Math.pow(0.42, dt);
            fish.vx *= drag;
            fish.vy *= drag;
          } else {
            const dir = fish.vx >= 0 ? 1 : -1;
            fish.vx += (dir * baseCruise - fish.vx) * Math.min(1, dt * 1.25);
            fish.vy += Math.sin(timeSec * 0.42 + seed) * 5.2 * dt;
            fish.vy *= Math.pow(0.28, dt);
          }

          // Smooth, deliberate boundary steering (no abrupt wall bounce)
          const marginX = isLargeBg ? w * 0.14 : w * 0.085;
          const minY = isLargeBg ? h * 0.14 : h * 0.15;
          const maxY = isLargeBg ? h * 0.56 : h * 0.78;
          if (fish.x < marginX && fish.x > -10) fish.vx += 78 * dt;
          if (fish.x > w - marginX && fish.x < w + 10) fish.vx -= 78 * dt;
          if (fish.y < minY) fish.vy += 48 * dt;
          if (fish.y > maxY) fish.vy -= 48 * dt;

          // Keep vertical climb/dive naturally shallow for real side-view aquarium poise
          if (!isJelly) {
            const maxVy = baseCruise * 0.36;
            fish.vy = Math.max(-maxVy, Math.min(maxVy, fish.vy));
          }

          const maxCalmSpd = baseCruise * 1.55;
          const spd = Math.hypot(fish.vx, fish.vy);
          if (spd > maxCalmSpd) {
            fish.vx = (fish.vx / spd) * maxCalmSpd;
            fish.vy = (fish.vy / spd) * maxCalmSpd;
          }

          fish.x += fish.vx * dt;
          fish.y += fish.vy * dt;
          fish.y = Math.max(46, Math.min(h * 0.89, fish.y));

          // Hysteresis prevents rapid left/right facing flicker during gentle turns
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

        const depthScale = 0.72 + fish.depth * 0.38;
        const realSize =
          fish.species.baseSize * growthScale * viewScale * fish.sizeJitter * depthScale;
        const segSpacing =
          fish.species.kind === 'ribbon-eel'
            ? realSize * 0.28
            : fish.species.kind === 'whale' || fish.species.kind === 'shark'
              ? realSize * 0.21
              : realSize * 0.22;
        const waveAmp =
          fish.species.kind === 'ribbon-eel'
            ? 2.1
            : fish.species.kind === 'koi' || fish.species.kind === 'betta'
              ? 1.05
              : 0.85;
        updateFishSpine(
          fish,
          segSpacing,
          waveAmp,
          fish.species.kind === 'ribbon-eel' ? 0.52 : 0.62,
          dt,
        );

        drawArticulatedCreature(ctx, fish, growthScale, timeSec, viewScale);
      }

      // 12) Foreground Reef Caves (constant calm anemone sway)
      drawCoralShelter(ctx, w * 0.072, h * 0.9, 126, 1, lightMode, timeSec);
      drawCoralShelter(ctx, w * 0.928, h * 0.9, 132, -1, lightMode, timeSec);

      // 13) Smooth Acoustic Ripple Rings (non-flashing radial rings)
      shockwavesRef.current = shockwavesRef.current.filter((sw) => sw.alpha > 0.015);
      for (const sw of shockwavesRef.current) {
        sw.r += 420 * dt;
        sw.alpha *= Math.pow(0.24, dt);
        ctx.save();
        ctx.strokeStyle = `${sw.hue} ${sw.alpha.toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 14) Golden Food Eat Sparkles & Cursor Wake
      sparksRef.current = sparksRef.current.filter((sp) => sp.alpha > 0.03);
      for (const sp of sparksRef.current) {
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vx *= 0.94;
        sp.vy *= 0.94;
        sp.alpha *= Math.pow(0.18, dt);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = sp.alpha;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 15) Gentle Cinematic Edge Vignette (NO red/yellow screen flash!)
      const vignette = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        h * 0.24,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.76,
      );
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(1, lightMode ? 'rgba(2, 26, 43, 0.24)' : 'rgba(0, 5, 12, 0.48)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, w, h);

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    dropFoodShower(e.clientX - rect.left, e.clientY - rect.top, 4);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    pointerRef.current.x = x;
    pointerRef.current.y = y;
    pointerRef.current.active = true;
    const now = performance.now();
    if (now - pointerRef.current.lastTrail > 48) {
      pointerRef.current.lastTrail = now;
      sparksRef.current.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 18,
        vy: -8 - Math.random() * 14,
        r: 1.5 + Math.random() * 1.5,
        alpha: 0.65,
        color: '#7dd3fc',
      });
    }
  };

  return (
    <div className="aquarium-theme">
      <canvas
        ref={canvasRef}
        className="theme-canvas aquarium-canvas-interactive"
        onClick={handleCanvasClick}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => {
          pointerRef.current.active = false;
        }}
        title="点击水面投喂发光鱼食 · 每安静 30 秒增加一条鱼 · 出现噪音会把鱼吓跑减少"
      />

      {!immersiveView ? (
        <div className="aquarium-hero">
          <StageHero snapshot={snapshot} settings={settings} audioLive={audioLive} onDark />
        </div>
      ) : (
        <div className="aquarium-mini-hud glass-panel">
          <span className={`aquarium-mood-dot is-${tankStats.mood === 'empty' ? 'panic' : tankStats.mood}`} />
          <strong className="tabular-nums">{currentLiveDb.toFixed(1)} dB</strong>
          <span className="aquarium-mini-sep" />
          <span className="tabular-nums">鱼群 {tankStats.activeCount} 尾</span>
          <span className="aquarium-mini-sep" />
          <span className="tabular-nums">连续安静 {formatDuration(snapshot.currentStreakSeconds)}</span>
          <button
            type="button"
            className="btn aquarium-mini-btn"
            onClick={() => setImmersiveView(false)}
          >
            <Eye size={12} /> 恢复面板
          </button>
        </div>
      )}

      {/* Bottom-left: Dynamic Fish Population Counter & 30s Spawn Progress */}
      <div className="aquarium-dex">
        <div className="aquarium-dex-head">
          <div className="aquarium-dex-title">
            <span className="aquarium-dex-icon">
              <Fish size={16} />
            </span>
            <div>
              <strong>深海生态馆 · {tankStats.activeCount} 尾鱼群</strong>
              <span className="tabular-nums">
                当前 {tankStats.speciesCount}/{FISH_SPECIES.length} 种 · 游入 +{tankStats.addedCount} · 吓跑 -{tankStats.scaredAwayCount}
              </span>
            </div>
          </div>
          {onOpenAquariumCatalog && (
            <button type="button" className="btn aquarium-dex-btn" onClick={onOpenAquariumCatalog}>
              <BookOpen size={13} />
              图鉴
            </button>
          )}
        </div>

        <div className={`aquarium-mood-bar is-${tankStats.mood === 'empty' ? 'panic' : tankStats.mood}`}>
          <span className="aquarium-mood-dot" />
          <span>{tankStats.lastEventText}</span>
        </div>

        <div className="aquarium-next">
          <div className="aquarium-next-row">
            <span>
              <Sparkles size={12} /> 下条新鱼入缸（每 30 秒随机增员）
            </span>
            <b className="tabular-nums">
              {tankStats.activeCount >= AQUARIUM_MAX_FISH
                ? '已满缸'
                : `${tankStats.nextSpawnSec}s`}
            </b>
          </div>
          <div className="aquarium-next-track">
            <i style={{ width: `${Math.round(tankStats.spawnProgress * 100)}%` }} />
          </div>
        </div>
      </div>

      {/* Bottom-right: Interactive Controls */}
      <div className="aquarium-controls glass-panel">
        <button
          type="button"
          className="btn aquarium-ctrl-btn"
          onClick={populateAllSpecies}
          title="召唤全部 16 种海洋生物入缸"
        >
          <PlusCircle size={13} />
          <span>集齐 16 种</span>
        </button>

        <button
          type="button"
          className="btn aquarium-ctrl-btn"
          onClick={() => dropFoodShower(undefined, undefined, 10)}
          title="向鱼缸播撒发光鱼食"
        >
          <Utensils size={13} />
          <span>投喂鱼食</span>
        </button>

        <button
          type="button"
          className={`btn aquarium-ctrl-btn ${sensitivity === 'high' ? 'is-active' : ''}`}
          onClick={cycleSensitivity}
          title={SENSITIVITY_CONFIG[sensitivity].hint}
        >
          <Gauge size={13} />
          <span>{SENSITIVITY_CONFIG[sensitivity].label}</span>
        </button>

        <button
          type="button"
          className="btn aquarium-ctrl-btn is-scare"
          onClick={() => scareFishAway(2)}
          title="模拟声波惊吓，立即吓跑两条鱼游出鱼缸"
        >
          <Zap size={13} />
          <span>声波惊吓</span>
        </button>

        <button
          type="button"
          className={`btn aquarium-ctrl-btn ${immersiveView ? 'is-active' : ''}`}
          onClick={() => setImmersiveView((v) => !v)}
          title="隐藏中央计时面板，纯享动态水族箱"
        >
          {immersiveView ? <Eye size={13} /> : <EyeOff size={13} />}
          <span>{immersiveView ? '显示面板' : '纯享观赏'}</span>
        </button>
      </div>
    </div>
  );
};
