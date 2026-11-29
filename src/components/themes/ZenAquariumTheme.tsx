import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
  Eye,
  EyeOff,
  Fish,
  Gauge,
  Minus,
  Plus,
  Sparkles,
  Utensils,
  Zap,
} from 'lucide-react';
import {
  AQUARIUM_LEVELS,
  AQUARIUM_MAX_FISH,
  AQUARIUM_MAX_NOISE_FLEE_COUNT,
  AQUARIUM_MIN_NOISE_FLEE_COUNT,
  clampNoiseFleeCount,
  clampSpawnIntervalSec,
  computeAcousticScareTarget,
  computeFishGrowthScale,
  computeNoiseFleePlan,
  createInitialAquariumSpecies,
  FISH_RARITY_META,
  FishSpecies,
  getSpeciesById,
  pickSpawnSpeciesForLevel,
} from '../../core/aquarium';
import { formatDuration } from '../../core/QuietEngine';
import { AquariumSensitivity } from '../../core/types';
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

const SENSITIVITY_CONFIG: Record<
  AquariumSensitivity,
  { label: string; offsetDb: number; next: AquariumSensitivity; hint: string }
> = {
  high: {
    label: '灵敏:高',
    offsetDb: 0,
    next: 'normal',
    hint: '高灵敏：说话或响动立刻吓走鱼群，点击切换为标准',
  },
  normal: {
    label: '灵敏:中',
    offsetDb: 4,
    next: 'gentle',
    hint: '标准灵敏：明显噪音吓走鱼群，点击切换为柔和',
  },
  gentle: {
    label: '灵敏:低',
    offsetDb: 8,
    next: 'high',
    hint: '柔和灵敏：仅较大噪音吓走鱼群，点击切换为高灵敏',
  },
};

const SPAWN_STEP_PRESETS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300];

function stepSpawnInterval(current: number, direction: -1 | 1): number {
  if (direction > 0) {
    const next = SPAWN_STEP_PRESETS.find((v) => v > current);
    return clampSpawnIntervalSec(next ?? current + 30);
  }
  const prev = [...SPAWN_STEP_PRESETS].reverse().find((v) => v < current);
  return clampSpawnIntervalSec(prev ?? current - 5);
}

interface FloatingPopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  subtext?: string;
  color: string;
  life: number;
  maxLife: number;
}

interface TankStats {
  activeCount: number;
  speciesCount: number;
  tankPointsValue: number;
  addedCount: number;
  scaredAwayCount: number;
  nextSpawnSec: number;
  spawnProgress: number;
  mood: 'calm' | 'alert' | 'panic' | 'empty';
  lastEventText: string;
}

interface BiomePalette {
  darkStops: [string, string, string, string];
  lightStops: [string, string, string, string];
  rayColorDark: string;
  rayColorLight: string;
  planktonTint: string;
}

const LEVEL_BIOMES: Record<number, BiomePalette> = {
  1: {
    darkStops: ['#0d526e', '#083350', '#041c32', '#020b16'],
    lightStops: ['#cff6fe', '#38bdf8', '#0284c7', '#0c4a6e'],
    rayColorDark: 'rgba(165, 243, 252, 0.19)',
    rayColorLight: 'rgba(255, 255, 255, 0.28)',
    planktonTint: '#bae6fd',
  },
  2: {
    darkStops: ['#0b4a69', '#072e4c', '#03182e', '#010914'],
    lightStops: ['#baeefb', '#22d3ee', '#0369a1', '#082f49'],
    rayColorDark: 'rgba(103, 232, 249, 0.17)',
    rayColorLight: 'rgba(255, 255, 255, 0.25)',
    planktonTint: '#67e8f9',
  },
  3: {
    darkStops: ['#0a3d66', '#062448', '#03132b', '#010713'],
    lightStops: ['#a5e3fb', '#0ea5e9', '#075985', '#082f49'],
    rayColorDark: 'rgba(125, 211, 252, 0.15)',
    rayColorLight: 'rgba(224, 242, 254, 0.22)',
    planktonTint: '#93c5fd',
  },
  4: {
    darkStops: ['#0d2e5c', '#071b40', '#050e29', '#020512'],
    lightStops: ['#93c5fd', '#0284c7', '#1e3a8a', '#0f172a'],
    rayColorDark: 'rgba(167, 139, 250, 0.14)',
    rayColorLight: 'rgba(221, 214, 254, 0.2)',
    planktonTint: '#c4b5fd',
  },
  5: {
    darkStops: ['#0b3c59', '#06253f', '#04142b', '#010712'],
    lightStops: ['#a5f3fc', '#0891b2', '#155e75', '#082f49'],
    rayColorDark: 'rgba(103, 232, 249, 0.18)',
    rayColorLight: 'rgba(207, 250, 254, 0.24)',
    planktonTint: '#5eead4',
  },
  6: {
    darkStops: ['#0c2f59', '#081d45', '#06112d', '#020614'],
    lightStops: ['#bae6fd', '#0369a1', '#1e3a8a', '#0c1631'],
    rayColorDark: 'rgba(253, 224, 71, 0.13)',
    rayColorLight: 'rgba(254, 249, 195, 0.22)',
    planktonTint: '#fde68a',
  },
};

export const ZenAquariumTheme: React.FC<ThemeVisualProps> = ({
  snapshot,
  settings,
  honor,
  levelProgress,
  sessionAquariumPoints,
  resetToken,
  audioLive = false,
  liveRawDb,
  onUpdateSettings,
  onFishArrived,
  onTankResidentsChange,
  onOpenAquariumCatalog,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [immersiveView, setImmersiveView] = useState(false);

  const currentLiveDb =
    audioLive && typeof liveRawDb === 'number' ? liveRawDb : snapshot.currentDb;
  const spawnIntervalSec = clampSpawnIntervalSec(settings.aquariumSpawnIntervalSec);
  const noiseFleeCount = clampNoiseFleeCount(settings.aquariumNoiseFleeCount);
  const sensitivity = settings.aquariumSensitivity;

  const stateRef = useRef({
    snapshot,
    settings,
    audioLive,
    currentLiveDb,
    sensitivity,
    spawnIntervalSec,
    noiseFleeCount,
    levelProgress,
    onFishArrived,
    onTankResidentsChange,
  });
  stateRef.current = {
    snapshot,
    settings,
    audioLive,
    currentLiveDb,
    sensitivity,
    spawnIntervalSec,
    noiseFleeCount,
    levelProgress,
    onFishArrived,
    onTankResidentsChange,
  };

  const entitiesRef = useRef<FishEntity[]>([]);
  const fishUidSeqRef = useRef(1);
  const bubblesRef = useRef<Bubble[]>([]);
  const shockwavesRef = useRef<Shockwave[]>([]);
  const foodsRef = useRef<FoodPellet[]>([]);
  const sparksRef = useRef<SparkParticle[]>([]);
  const siltsRef = useRef<SiltPuff[]>([]);
  const popupsRef = useRef<FloatingPopup[]>([]);
  const foodIdRef = useRef(1);
  const pointerRef = useRef<{ x: number; y: number; active: boolean; lastTrail: number }>({
    x: -999,
    y: -999,
    active: false,
    lastTrail: 0,
  });

  const spawnElapsedRef = useRef(0);
  const fleeCooldownRef = useRef(0);
  const lastSeverityRankRef = useRef(0);
  const addedCountRef = useRef(0);
  const scaredAwayCountRef = useRef(0);
  const lastEventTextRef = useRef(
    `保持安静 ${spawnIntervalSec} 秒游来 1 条新鱼 · 噪音将吓走 ${noiseFleeCount} 尾鱼`,
  );
  const prevDbRef = useRef(currentLiveDb);
  const ambientFloorRef = useRef(settings.baselineDb);
  const peakScareRef = useRef(0);
  const prevLevelRef = useRef(levelProgress.current.level);

  const [tankStats, setTankStats] = useState<TankStats>({
    activeCount: honor.tankFishIds ? honor.tankFishIds.length : 3,
    speciesCount: 2,
    tankPointsValue: 35,
    addedCount: 0,
    scaredAwayCount: 0,
    nextSpawnSec: spawnIntervalSec,
    spawnProgress: 0,
    mood: 'calm',
    lastEventText: lastEventTextRef.current,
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
      : w * (0.16 + Math.random() * 0.68);
    const startY =
      species.layer === 'bg'
        ? h * (0.2 + Math.random() * 0.28)
        : h * (0.22 + Math.random() * 0.52);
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

  // Seed or re-seed tank residents on initial mount or after explicit aquarium reset
  useEffect(() => {
    const w = canvasRef.current?.clientWidth || 1200;
    const h = canvasRef.current?.clientHeight || 640;

    let initialSpecies: FishSpecies[];
    if (honor.tankFishIds !== null) {
      initialSpecies = honor.tankFishIds
        .map((id) => getSpeciesById(id))
        .filter((sp): sp is FishSpecies => Boolean(sp));
    } else {
      initialSpecies = createInitialAquariumSpecies(levelProgress.current.level);
    }

    entitiesRef.current = initialSpecies.map((sp) => makeFishEntity(sp, w, h, false));
    entitiesRef.current.sort((a, b) => a.depth - b.depth);
    spawnElapsedRef.current = 0;
    if (resetToken > 0) {
      addedCountRef.current = 0;
      scaredAwayCountRef.current = 0;
      lastEventTextRef.current = `蓝洞水族馆已重置至 Lv.1 · 保持安静 ${stateRef.current.spawnIntervalSec}s 迎接新鱼`;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken]);

  // Spawn celebration golden sparks when aquarium automatically levels up
  useEffect(() => {
    const currLevel = levelProgress.current.level;
    if (currLevel > prevLevelRef.current) {
      const w = canvasRef.current?.clientWidth || 1200;
      const h = canvasRef.current?.clientHeight || 640;
      for (let i = 0; i < 36; i += 1) {
        const angle = (i / 36) * Math.PI * 2;
        sparksRef.current.push({
          x: w * 0.5 + (Math.random() - 0.5) * 140,
          y: h * 0.42 + (Math.random() - 0.5) * 60,
          vx: Math.cos(angle) * (40 + Math.random() * 85),
          vy: Math.sin(angle) * (35 + Math.random() * 65) - 25,
          r: 2.2 + Math.random() * 2.4,
          alpha: 1,
          color: i % 2 === 0 ? '#fbbf24' : '#67e8f9',
        });
      }
      popupsRef.current.push({
        x: w * 0.5,
        y: h * 0.34,
        vy: -20,
        text: `⬆ 水族馆升级！Lv.${currLevel} ${levelProgress.current.name}`,
        subtext: `深度 ${levelProgress.current.depthLabel} · 稀有鱼出现概率提升！`,
        color: '#fbbf24',
        life: 3.4,
        maxLife: 3.4,
      });
    }
    prevLevelRef.current = currLevel;
  }, [levelProgress.current.level, levelProgress.current.name, levelProgress.current.depthLabel]);

  const spawnOneFish = (explicitSpecies?: FishSpecies, fromEdge = true) => {
    const w = canvasRef.current?.clientWidth || 1200;
    const h = canvasRef.current?.clientHeight || 640;
    const resident = entitiesRef.current.filter((f) => !f.fleeing);
    const currentLvl = stateRef.current.levelProgress.current.level;

    const presentIds = resident.map((f) => f.species.id);
    const species = explicitSpecies ?? pickSpawnSpeciesForLevel(currentLvl, presentIds);
    const rarityMeta = FISH_RARITY_META[species.rarity];

    let nextResidentIds = presentIds;
    if (resident.length < AQUARIUM_MAX_FISH) {
      const fish = makeFishEntity(species, w, h, fromEdge);
      entitiesRef.current.push(fish);
      entitiesRef.current.sort((a, b) => a.depth - b.depth);
      nextResidentIds = [...presentIds, species.id];

      if (fromEdge) {
        const entryX = fish.x < w * 0.5 ? Math.min(w * 0.24, 150) : Math.max(w * 0.76, w - 150);
        shockwavesRef.current.push({
          x: fish.x < w * 0.5 ? 28 : w - 28,
          y: fish.y,
          r: 8,
          maxR: 145,
          alpha: 0.6,
          hue: species.rarity === '传说' ? 'rgba(251, 191, 36,' : 'rgba(56, 189, 248,',
        });
        popupsRef.current.push({
          x: entryX,
          y: Math.max(115, Math.min(h - 140, fish.y - 12)),
          vy: -24,
          text: `+${species.points} 积分 · ${species.name}`,
          subtext: `[${rarityMeta.label}] 游入蓝洞水族馆`,
          color: rarityMeta.color,
          life: 2.8,
          maxLife: 2.8,
        });
      }
    } else {
      // Tank is at visual capacity, still award species points & show floating score!
      popupsRef.current.push({
        x: w * 0.5,
        y: h * 0.36,
        vy: -22,
        text: `+${species.points} 积分 · ${species.name}`,
        subtext: `[${rarityMeta.label}] 鱼缸满员 · 积分已入账`,
        color: rarityMeta.color,
        life: 2.6,
        maxLife: 2.6,
      });
    }

    addedCountRef.current += 1;
    lastEventTextRef.current = `[${rarityMeta.label}]「${species.name}」加入蓝洞 (+${species.points} 积分)`;
    stateRef.current.onFishArrived(species, nextResidentIds);
  };

  const scareFishAway = (count?: number, originX?: number, originY?: number) => {
    const w = canvasRef.current?.clientWidth || 1200;
    const h = canvasRef.current?.clientHeight || 640;
    const bx = originX ?? w * 0.5;
    const by = originY ?? h * 0.18;
    const fleeAmount = clampNoiseFleeCount(count ?? stateRef.current.noiseFleeCount);

    shockwavesRef.current.push(
      {
        x: bx,
        y: by,
        r: 18,
        maxR: Math.max(w, h) * 0.82,
        alpha: 0.6,
        hue: 'rgba(251, 113, 133,',
      },
      {
        x: bx,
        y: by,
        r: 5,
        maxR: Math.max(w, h) * 0.58,
        alpha: 0.44,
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
      lastEventTextRef.current = `鱼群都被吓走啦！保持安静 ${stateRef.current.spawnIntervalSec} 秒迎接新鱼`;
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
    spawnElapsedRef.current = 0;
    scaredAwayCountRef.current += victims.length;
    lastEventTextRef.current =
      victims.length === 1
        ? `噪音惊吓！「${victims[0].species.name}」受惊游出了蓝洞 (-1)`
        : `噪音惊吓！${victims.length} 尾鱼（含「${victims[0].species.name}」）受惊游走 (-${victims.length})`;

    popupsRef.current.push({
      x: Math.max(150, Math.min(w - 150, victims[0].x)),
      y: Math.max(115, Math.min(h - 140, victims[0].y - 16)),
      vy: -22,
      text: `-${victims.length} 尾鱼受惊逃离`,
      subtext: '请降低噪音，重新蓄满安静进度',
      color: '#fb7185',
      life: 2.1,
      maxLife: 2.1,
    });

    const remainingIds = entitiesRef.current
      .filter((f) => !f.fleeing)
      .map((f) => f.species.id);
    stateRef.current.onTankResidentsChange(remainingIds);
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

  // Main 60fps Flicker-Free Blue Hole Aquarium Engine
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

    /** Subtle Cobra-style dive boat silhouette gently bobbing on the sunlit surface (Dave the Diver tribute). */
    const drawSurfaceBoat = (
      ctx: CanvasRenderingContext2D,
      w: number,
      timeSec: number,
      lightMode: boolean,
    ) => {
      const bx = w * 0.16;
      const bobY = 16 + Math.sin(timeSec * 1.4) * 2.4;
      const tilt = Math.sin(timeSec * 1.15 + 0.6) * 0.032;

      ctx.save();
      ctx.translate(bx, bobY);
      ctx.rotate(tilt);

      // Submerged hull underside
      ctx.fillStyle = lightMode ? 'rgba(15, 23, 42, 0.28)' : 'rgba(251, 191, 36, 0.26)';
      ctx.beginPath();
      ctx.moveTo(-46, 0);
      ctx.quadraticCurveTo(-24, 11, 0, 12);
      ctx.quadraticCurveTo(30, 11, 50, -1);
      ctx.lineTo(44, -7);
      ctx.lineTo(-42, -7);
      ctx.closePath();
      ctx.fill();

      // Yellow trim stripe (iconic Cobra dive boat accent)
      ctx.strokeStyle = lightMode ? 'rgba(217, 119, 6, 0.55)' : 'rgba(251, 191, 36, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-36, 1);
      ctx.quadraticCurveTo(0, 6, 40, 1);
      ctx.stroke();

      // Anchor line trailing gently into the water
      ctx.strokeStyle = lightMode ? 'rgba(15, 23, 42, 0.16)' : 'rgba(186, 230, 253, 0.16)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(28, 8);
      ctx.quadraticCurveTo(32 + Math.sin(timeSec * 0.9) * 4, 38, 25, 72);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    };

    /** Subtle Sea People glowing monolith silhouettes appearing at Lv.5-6 deep zones. */
    const drawAbyssalRuins = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      level: number,
      timeSec: number,
      lightMode: boolean,
    ) => {
      if (level < 5) return;
      const intensity = level >= 6 ? 1 : 0.55;
      const pillars = [
        { x: w * 0.29, ph: h * 0.26, pw: 22 },
        { x: w * 0.69, ph: h * 0.3, pw: 26 },
      ];
      ctx.save();
      for (let i = 0; i < pillars.length; i += 1) {
        const p = pillars[i];
        const topY = h * 0.87 - p.ph;
        ctx.fillStyle = lightMode
          ? `rgba(12, 74, 110, ${(0.22 * intensity).toFixed(2)})`
          : `rgba(8, 28, 52, ${(0.72 * intensity).toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(p.x - p.pw * 0.65, h * 0.89);
        ctx.lineTo(p.x - p.pw * 0.48, topY);
        ctx.lineTo(p.x + p.pw * 0.48, topY + 6);
        ctx.lineTo(p.x + p.pw * 0.65, h * 0.89);
        ctx.closePath();
        ctx.fill();

        // Bioluminescent ancient rune glow
        const pulse = 0.55 + Math.sin(timeSec * 1.3 + i * 2.1) * 0.25;
        ctx.strokeStyle =
          level >= 6
            ? `rgba(251, 191, 36, ${(0.42 * pulse * intensity).toFixed(2)})`
            : `rgba(103, 232, 249, ${(0.4 * pulse * intensity).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        for (let r = 0; r < 3; r += 1) {
          const ry = topY + 24 + r * 26;
          ctx.beginPath();
          ctx.moveTo(p.x - 5, ry);
          ctx.lineTo(p.x, ry - 5);
          ctx.lineTo(p.x + 5, ry);
          ctx.lineTo(p.x, ry + 5);
          ctx.closePath();
          ctx.stroke();
        }
      }
      ctx.restore();
    };

    /** Right-edge Dave-the-Diver Blue Hole depth gauge highlighting current aquarium level. */
    const drawDepthRuler = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      currentLevel: number,
      lightMode: boolean,
    ) => {
      if (w < 680) return;
      const x = w - 24;
      const topY = 82;
      const bottomY = Math.max(topY + 130, h - 175);
      const span = bottomY - topY;

      ctx.save();
      // Vertical track line
      ctx.strokeStyle = lightMode ? 'rgba(15, 23, 42, 0.22)' : 'rgba(186, 230, 253, 0.2)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, topY);
      ctx.lineTo(x, bottomY);
      ctx.stroke();

      const total = AQUARIUM_LEVELS.length;
      for (let i = 0; i < total; i += 1) {
        const lvl = AQUARIUM_LEVELS[i];
        const ratio = i / Math.max(1, total - 1);
        const y = topY + ratio * span;
        const reached = lvl.level <= currentLevel;
        const isCurrent = lvl.level === currentLevel;

        ctx.strokeStyle = reached
          ? lvl.accentColor
          : lightMode
            ? 'rgba(15, 23, 42, 0.25)'
            : 'rgba(148, 163, 184, 0.28)';
        ctx.lineWidth = isCurrent ? 2.4 : 1.2;
        ctx.beginPath();
        ctx.moveTo(x - (isCurrent ? 10 : 6), y);
        ctx.lineTo(x + 2, y);
        ctx.stroke();

        if (isCurrent) {
          ctx.fillStyle = lvl.accentColor;
          ctx.beginPath();
          ctx.arc(x, y, 4.2, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.font = isCurrent
          ? '700 10.5px -apple-system, BlinkMacSystemFont, sans-serif'
          : '600 9.5px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isCurrent
          ? lvl.accentColor
          : reached
            ? lightMode
              ? 'rgba(15, 23, 42, 0.65)'
              : 'rgba(224, 242, 254, 0.62)'
            : lightMode
              ? 'rgba(15, 23, 42, 0.35)'
              : 'rgba(148, 163, 184, 0.38)';
        ctx.fillText(`Lv.${lvl.level} ${lvl.depthLabel}`, x - 14, y);
      }
      ctx.restore();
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
        spawnIntervalSec: currentSpawnInterval,
        noiseFleeCount: currentFleeCount,
        levelProgress: lvlProg,
      } = stateRef.current;

      const currentLevel = lvlProg.current.level;
      const biome = LEVEL_BIOMES[currentLevel] ?? LEVEL_BIOMES[1];
      const lightMode = cfg.displayMode === 'light';
      const growthScale = computeFishGrowthScale(snap.quietSeconds);
      const viewScale = Math.min(1.65, Math.max(0.95, w / 1120));
      const explicitlyPaused = !snap.running && snap.totalSeconds > 0;

      // Live decibel, rolling quiet-room ambient floor & sudden spike tracking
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
      const scare = peakScareRef.current;

      // --- RESPONSIVE CONFIGURABLE NOISE FLEEING ---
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
              configuredFleeCount: currentFleeCount,
            })
          : null;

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
        if (!explicitlyPaused) {
          // --- EVERY `currentSpawnInterval` SECONDS OF QUIET SPAWNS +1 NEW FISH ---
          spawnElapsedRef.current += dt;
          if (spawnElapsedRef.current >= currentSpawnInterval) {
            spawnElapsedRef.current -= currentSpawnInterval;
            spawnOneFish(undefined, true);
          }
        }
      }

      // Sync HUD counters cleanly at ~5 Hz
      if (now - lastUiSync > 200) {
        lastUiSync = now;
        const residents = entitiesRef.current.filter((f) => !f.fleeing);
        const speciesSet = new Set(residents.map((f) => f.species.id));
        const tankPointsValue = residents.reduce((sum, f) => sum + f.species.points, 0);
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
          tankPointsValue,
          addedCount: addedCountRef.current,
          scaredAwayCount: scaredAwayCountRef.current,
          nextSpawnSec: Math.max(0, Math.ceil(currentSpawnInterval - spawnElapsedRef.current)),
          spawnProgress: Math.min(1, spawnElapsedRef.current / Math.max(1, currentSpawnInterval)),
          mood,
          lastEventText: lastEventTextRef.current,
        });
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1) Level-reactive Blue Hole ocean gradient (zero flashing!)
      const oceanGrad = ctx.createLinearGradient(0, 0, 0, h);
      const stops = lightMode ? biome.lightStops : biome.darkStops;
      oceanGrad.addColorStop(0, stops[0]);
      oceanGrad.addColorStop(0.3, stops[1]);
      oceanGrad.addColorStop(0.72, stops[2]);
      oceanGrad.addColorStop(1, stops[3]);
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(0, 0, w, h);

      // 2) Smooth Volumetric Tyndall God Rays (steady serene ocean light)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 6; i += 1) {
        const beamX = w * (0.08 + i * 0.17) + Math.sin(timeSec * 0.35 + i * 1.1) * 42;
        const beamW = 55 + (i % 3) * 28;
        const beamGrad = ctx.createLinearGradient(beamX, 0, beamX + 140, h * 0.86);
        beamGrad.addColorStop(0, lightMode ? biome.rayColorLight : biome.rayColorDark);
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

      // 3) Steady Natural Water Surface + Cobra Dive Boat Silhouette
      drawSurfaceBoat(ctx, w, timeSec, lightMode);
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

      // 4) Far abyssal ridge silhouette & Lv.5-6 Sea People glowing ruins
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

      drawAbyssalRuins(ctx, w, h, currentLevel, timeSec, lightMode);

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

      // 7) Bioluminescent Plankton (steady oceanic drift, richer at deeper levels)
      const planktonCount = 46 + currentLevel * 8;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < planktonCount; i += 1) {
        const px =
          ((i * 97.13 + timeSec * 7.5 * (0.7 + (i % 4) * 0.22)) % (w + 40)) - 20;
        const py =
          ((i * 53.7 + Math.sin(timeSec * 0.65 + i) * 10) % (h * 0.84)) + h * 0.04;
        const pr = 0.75 + (i % 3) * 0.6;
        ctx.fillStyle = i % 5 === 0 ? '#67e8f9' : i % 7 === 0 ? '#c084fc' : biome.planktonTint;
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

          const isLargeBg = fish.species.layer === 'bg';
          const isJelly = fish.species.kind === 'jellyfish';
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

          const marginX = isLargeBg ? w * 0.14 : w * 0.085;
          const minY = isLargeBg ? h * 0.14 : h * 0.15;
          const maxY = isLargeBg ? h * 0.56 : h * 0.78;
          if (fish.x < marginX && fish.x > -10) fish.vx += 78 * dt;
          if (fish.x > w - marginX && fish.x < w + 10) fish.vx -= 78 * dt;
          if (fish.y < minY) fish.vy += 48 * dt;
          if (fish.y > maxY) fish.vy -= 48 * dt;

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

      // 12) Foreground Reef Caves
      drawCoralShelter(ctx, w * 0.072, h * 0.9, 126, 1, lightMode, timeSec);
      drawCoralShelter(ctx, w * 0.928, h * 0.9, 132, -1, lightMode, timeSec);

      // 13) Smooth Acoustic Ripple Rings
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

      // 15) Floating Dave-the-Diver Score & Event Popups
      popupsRef.current = popupsRef.current.filter((p) => p.life > 0);
      for (const p of popupsRef.current) {
        p.life -= dt;
        p.y += p.vy * dt;
        p.vy *= Math.pow(0.65, dt);
        const fade = Math.min(1, p.life * 1.4, (p.maxLife - p.life) * 6 + 0.2);

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, fade));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        ctx.font = '800 15px "Avenir Next", "PingFang SC", sans-serif';
        const mainW = ctx.measureText(p.text).width;
        ctx.font = '600 11px "PingFang SC", sans-serif';
        const subW = p.subtext ? ctx.measureText(p.subtext).width : 0;
        const boxW = Math.max(mainW, subW) + 28;
        const boxH = p.subtext ? 44 : 28;

        ctx.fillStyle = 'rgba(3, 15, 28, 0.82)';
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(p.x - boxW / 2, p.y - boxH / 2, boxW, boxH, 12);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = p.color;
        ctx.font = '800 14.5px "Avenir Next", "PingFang SC", sans-serif';
        ctx.fillText(p.text, p.x, p.subtext ? p.y - 7 : p.y);

        if (p.subtext) {
          ctx.fillStyle = '#e2f2fc';
          ctx.font = '600 10.5px "PingFang SC", sans-serif';
          ctx.fillText(p.subtext, p.x, p.y + 10);
        }
        ctx.restore();
      }

      // 16) Blue Hole Depth Ruler Gauge
      drawDepthRuler(ctx, w, h, currentLevel, lightMode);

      // 17) Gentle Cinematic Edge Vignette
      const vignette = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        h * 0.24,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.76,
      );
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(1, lightMode ? 'rgba(2, 26, 43, 0.24)' : 'rgba(0, 5, 12, 0.46)');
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

  const currentWeights = levelProgress.current.rarityWeights;
  const rarePlusPct = currentWeights['稀有'] + currentWeights['史诗'] + currentWeights['传说'];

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
        title={`点击水面投喂发光鱼食 · 每安静 ${spawnIntervalSec} 秒游入 1 条鱼并加分 · 噪音将吓走 ${noiseFleeCount} 尾鱼`}
      />

      {!immersiveView ? (
        <div className="aquarium-hero">
          <StageHero
            snapshot={snapshot}
            settings={settings}
            levelProgress={levelProgress}
            sessionAquariumPoints={sessionAquariumPoints}
            audioLive={audioLive}
            onDark
          />
        </div>
      ) : (
        <div className="aquarium-mini-hud glass-panel">
          <span
            className={`aquarium-mood-dot is-${tankStats.mood === 'empty' ? 'panic' : tankStats.mood}`}
          />
          <strong className="tabular-nums" style={{ color: levelProgress.current.accentColor }}>
            Lv.{levelProgress.current.level}
          </strong>
          <span className="aquarium-mini-sep" />
          <strong className="tabular-nums">{currentLiveDb.toFixed(1)} dB</strong>
          <span className="aquarium-mini-sep" />
          <span className="tabular-nums">鱼群 {tankStats.activeCount} 尾</span>
          <span className="aquarium-mini-sep" />
          <span className="tabular-nums">积分 {levelProgress.totalPoints}</span>
          <span className="aquarium-mini-sep" />
          <span className="tabular-nums">专注 {formatDuration(snapshot.currentStreakSeconds)}</span>
          <button
            type="button"
            className="btn aquarium-mini-btn"
            onClick={() => setImmersiveView(false)}
          >
            <Eye size={12} /> 恢复面板
          </button>
        </div>
      )}

      {/* Bottom-left: Blue Hole Level, Rare Odds & Next Fish Radar */}
      <div className="aquarium-dex">
        <div className="aquarium-dex-head">
          <div className="aquarium-dex-title">
            <span
              className="aquarium-dex-icon"
              style={{
                color: levelProgress.current.accentColor,
                borderColor: `${levelProgress.current.accentColor}44`,
              }}
            >
              <Fish size={16} />
            </span>
            <div>
              <strong>
                Lv.{levelProgress.current.level} {levelProgress.current.name} · {tankStats.activeCount} 尾鱼群
              </strong>
              <span className="tabular-nums">
                总积分 {levelProgress.totalPoints} · 缸内 {tankStats.tankPointsValue} 分 · +{tankStats.addedCount} / -{tankStats.scaredAwayCount}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="btn aquarium-dex-btn"
            onClick={() => onOpenAquariumCatalog('marinca')}
            title="打开蓝洞海洋图鉴与等级概率表 (B)"
          >
            <BookOpen size={13} />
            图鉴
          </button>
        </div>

        <button
          type="button"
          className="aquarium-odds-strip"
          onClick={() => onOpenAquariumCatalog('levels')}
          title="点击查看各等级升级积分与完整稀有度概率表"
        >
          <span className="aquarium-odds-label">
            <Compass size={11} />
            {levelProgress.current.depthLabel} · 稀有+ {rarePlusPct}% · 传说 {currentWeights['传说']}%
          </span>
          <span className="aquarium-odds-next tabular-nums">
            {levelProgress.isMaxLevel
              ? '已满级'
              : `距 Lv.${levelProgress.next?.level} 差 ${levelProgress.pointsRemaining} 分`}
          </span>
        </button>

        <div className={`aquarium-mood-bar is-${tankStats.mood === 'empty' ? 'panic' : tankStats.mood}`}>
          <span className="aquarium-mood-dot" />
          <span>{tankStats.lastEventText}</span>
        </div>

        <div className="aquarium-next">
          <div className="aquarium-next-row">
            <span>
              <Sparkles size={12} /> 下条新鱼入缸（安静 {spawnIntervalSec} 秒）
            </span>
            <b className="tabular-nums">
              {tankStats.activeCount >= AQUARIUM_MAX_FISH
                ? `满缸 · 获分 ${tankStats.nextSpawnSec}s`
                : `${tankStats.nextSpawnSec}s`}
            </b>
          </div>
          <div className="aquarium-next-track">
            <i style={{ width: `${Math.round(tankStats.spawnProgress * 100)}%` }} />
          </div>
        </div>
      </div>

      {/* Bottom-right: Dave-the-Diver Quick Rule Steppers & Interactive Controls */}
      <div className="aquarium-controls glass-panel">
        <div
          className="aquarium-stepper"
          title="调整安静多久游来 1 条新鱼（5s–300s，可在设置中精细调节）"
        >
          <span className="aquarium-stepper-label">入鱼</span>
          <button
            type="button"
            className="aquarium-step-btn"
            onClick={() =>
              onUpdateSettings({
                aquariumSpawnIntervalSec: stepSpawnInterval(spawnIntervalSec, -1),
              })
            }
            aria-label="缩短入鱼间隔"
          >
            <Minus size={11} />
          </button>
          <b className="tabular-nums">{spawnIntervalSec}s</b>
          <button
            type="button"
            className="aquarium-step-btn"
            onClick={() =>
              onUpdateSettings({
                aquariumSpawnIntervalSec: stepSpawnInterval(spawnIntervalSec, 1),
              })
            }
            aria-label="延长入鱼间隔"
          >
            <Plus size={11} />
          </button>
        </div>

        <div
          className="aquarium-stepper"
          title="调整每次出现噪音时吓走的鱼数量（1–10 尾）"
        >
          <span className="aquarium-stepper-label">吓走</span>
          <button
            type="button"
            className="aquarium-step-btn"
            disabled={noiseFleeCount <= AQUARIUM_MIN_NOISE_FLEE_COUNT}
            onClick={() =>
              onUpdateSettings({
                aquariumNoiseFleeCount: clampNoiseFleeCount(noiseFleeCount - 1),
              })
            }
            aria-label="减少噪音吓走鱼数"
          >
            <Minus size={11} />
          </button>
          <b className="tabular-nums">{noiseFleeCount}尾</b>
          <button
            type="button"
            className="aquarium-step-btn"
            disabled={noiseFleeCount >= AQUARIUM_MAX_NOISE_FLEE_COUNT}
            onClick={() =>
              onUpdateSettings({
                aquariumNoiseFleeCount: clampNoiseFleeCount(noiseFleeCount + 1),
              })
            }
            aria-label="增加噪音吓走鱼数"
          >
            <Plus size={11} />
          </button>
        </div>

        <button
          type="button"
          className="btn aquarium-ctrl-btn"
          onClick={() => dropFoodShower(undefined, undefined, 10)}
          title="向鱼缸播撒发光鱼食"
        >
          <Utensils size={13} />
          <span>投喂</span>
        </button>

        <button
          type="button"
          className={`btn aquarium-ctrl-btn ${sensitivity === 'high' ? 'is-active' : ''}`}
          onClick={() =>
            onUpdateSettings({
              aquariumSensitivity: SENSITIVITY_CONFIG[sensitivity].next,
            })
          }
          title={SENSITIVITY_CONFIG[sensitivity].hint}
        >
          <Gauge size={13} />
          <span>{SENSITIVITY_CONFIG[sensitivity].label}</span>
        </button>

        <button
          type="button"
          className="btn aquarium-ctrl-btn is-scare"
          onClick={() => scareFishAway(noiseFleeCount)}
          title={`模拟噪音惊吓，立即吓走 ${noiseFleeCount} 尾鱼`}
        >
          <Zap size={13} />
          <span>吓走测试</span>
        </button>

        <button
          type="button"
          className={`btn aquarium-ctrl-btn ${immersiveView ? 'is-active' : ''}`}
          onClick={() => setImmersiveView((v) => !v)}
          title="隐藏中央计时面板，纯享蓝洞动态水族箱"
        >
          {immersiveView ? <Eye size={13} /> : <EyeOff size={13} />}
          <span>{immersiveView ? '面板' : '纯享'}</span>
        </button>
      </div>
    </div>
  );
};
