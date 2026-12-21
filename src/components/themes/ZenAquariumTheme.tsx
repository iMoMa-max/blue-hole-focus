import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Fish, Sparkles } from 'lucide-react';
import {
  AQUARIUM_LEVELS,
  AQUARIUM_MAX_FISH,
  clampNoiseFleeCount,
  clampSpawnIntervalSec,
  computeAcousticScareTarget,
  computeFishGrowthScale,
  computeNoiseFleePlan,
  createInitialAquariumSpecies,
  FISH_RARITY_META,
  FishSpecies,
  formatRarityPercent,
  getUnlockedSpeciesCountForLevel,
  pickSpawnSpeciesForLevel,
} from '../../core/aquarium';
import {
  Bubble,
  drawArticulatedCreature,
  drawCoralShelter,
  drawGlowingAnemone,
  drawUnderwaterCaustics,
  FishEntity,
  Shockwave,
  SiltPuff,
  SparkParticle,
  updateFishSpine,
} from './aquariumRenderer';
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

export interface ZenAquariumThemeProps extends ThemeVisualProps {
  renderTier?: ResolvedRenderTier;
  paused?: boolean;
  onAutoDowngrade?: (nextTier: ResolvedRenderTier) => void;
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
  onOpenAquariumCatalog,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stage3DRef = useRef<Aquarium3DStageType | null>(null);
  const spawnFillRef = useRef<HTMLDivElement | null>(null);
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
  const sparksRef = useRef<SparkParticle[]>([]);
  const siltsRef = useRef<SiltPuff[]>([]);
  const popupsRef = useRef<FloatingPopup[]>([]);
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
    workMode === 'focus'
      ? '专注模式 · 点击「开始专注」开始沉浸潜行'
      : '安静模式 · 点击「开始监测」后开始计时与聚鱼',
  );
  const prevDbRef = useRef(currentLiveDb);
  const ambientFloorRef = useRef(settings.baselineDb);
  const peakScareRef = useRef(0);
  const prevLevelRef = useRef(levelProgress.current.level);

  const [tankStats, setTankStats] = useState<TankStats>({
    activeCount: 3,
    speciesCount: 2,
    tankPointsValue: 35,
    addedCount: 0,
    scaredAwayCount: 0,
    nextSpawnSec: spawnIntervalSec,
    spawnProgress: 0,
    mood: 'calm',
    lastEventText: lastEventTextRef.current,
  });
  const lastUiStatsRef = useRef<TankStats>(tankStats);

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
    popupsRef.current = [];
    spawnElapsedRef.current = 0;
    addedCountRef.current = 0;
    scaredAwayCountRef.current = 0;
    lastEventTextRef.current =
      stateRef.current.workMode === 'focus'
        ? resetToken > 0
          ? '新一局专注已就绪（Lv.1）· 点击「开始专注」开始计时'
          : '专注模式 · 点击「开始专注」开始沉浸潜行'
        : resetToken > 0
          ? '新一局已就绪（Lv.1）· 点击「开始监测」开始计时与聚鱼'
          : '安静模式 · 点击「开始监测」后开始计时与聚鱼';
    stateRef.current.onTankResidentsChange(initialSpecies.map((sp) => sp.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken]);

  // Immediately clear acoustic panic state & update status copy when switching work mode
  const prevWorkModeRef = useRef(workMode);
  useEffect(() => {
    if (prevWorkModeRef.current === workMode) return;
    prevWorkModeRef.current = workMode;
    if (workMode === 'focus') {
      peakScareRef.current = 0;
      fleeCooldownRef.current = 0;
      lastSeverityRankRef.current = 0;
      popupsRef.current = [];
      for (const f of entitiesRef.current) {
        if (!f.fleeing) {
          f.scaredLevel = 0;
          f.panicTimer = 0;
        }
      }
      lastEventTextRef.current = stateRef.current.snapshot.running
        ? '专注模式进行中 · 沉浸专注，不受环境噪音影响'
        : stateRef.current.snapshot.totalSeconds > 0
          ? '专注已暂停 · 点击「开始专注」继续计时'
          : '专注模式 · 点击「开始专注」开始沉浸潜行';
    } else {
      lastEventTextRef.current = stateRef.current.snapshot.running
        ? `安静模式进行中 · 保持安静 ${stateRef.current.spawnIntervalSec} 秒游来 1 条新鱼 · 噪音将吓走 ${stateRef.current.noiseFleeCount} 尾鱼`
        : stateRef.current.snapshot.totalSeconds > 0
          ? '监测已暂停 · 点击「开始监测」继续安静计时'
          : '安静模式 · 点击「开始监测」后开始计时与聚鱼';
    }
  }, [workMode]);

  // Keep bottom status text crisp as soon as the user starts or pauses
  useEffect(() => {
    if (addedCountRef.current > 0) return;
    if (workMode === 'focus') {
      if (snapshot.running) {
        lastEventTextRef.current = '专注模式进行中 · 沉浸专注，不受环境噪音影响';
      } else if (snapshot.totalSeconds > 0) {
        lastEventTextRef.current = '专注已暂停 · 点击「开始专注」继续计时';
      }
    } else {
      if (snapshot.running) {
        lastEventTextRef.current = `安静模式进行中 · 保持安静 ${stateRef.current.spawnIntervalSec} 秒游来 1 条新鱼 · 噪音将吓走 ${stateRef.current.noiseFleeCount} 尾鱼`;
      } else if (snapshot.totalSeconds > 0) {
        lastEventTextRef.current = '监测已暂停 · 点击「开始监测」继续安静计时';
      }
    }
  }, [workMode, snapshot.running, snapshot.totalSeconds]);

  // Spawn celebration golden sparks when aquarium automatically levels up
  useEffect(() => {
    const currLevel = levelProgress.current.level;
    if (currLevel > prevLevelRef.current) {
      const w = stageRef.current?.clientWidth || 1200;
      const h = stageRef.current?.clientHeight || 640;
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
        subtext: levelProgress.current.tierBadge,
        color: '#fbbf24',
        life: 3.6,
        maxLife: 3.6,
      });
    }
    prevLevelRef.current = currLevel;
  }, [
    levelProgress.current.level,
    levelProgress.current.name,
    levelProgress.current.tierBadge,
  ]);

  const spawnOneFish = (explicitSpecies?: FishSpecies, fromEdge = true) => {
    const w = stageRef.current?.clientWidth || 1200;
    const h = stageRef.current?.clientHeight || 640;
    const resident = entitiesRef.current.filter((f) => !f.fleeing);
    const currentLvl = stateRef.current.levelProgress.current.level;

    const presentIds = resident.map((f) => f.species.id);
    const species = explicitSpecies ?? pickSpawnSpeciesForLevel(currentLvl, presentIds);
    preloadFishSprite(species.id);
    const rarityMeta = FISH_RARITY_META[species.rarity];

    let nextResidentIds = presentIds;
    if (resident.length < AQUARIUM_MAX_FISH) {
      const fish = makeFishEntity(species, w, h, fromEdge);
      entitiesRef.current.push(fish);
      entitiesRef.current.sort((a, b) => a.depth - b.depth);
      nextResidentIds = [...presentIds, species.id];

      if (fromEdge) {
        const entryX = fish.x < w * 0.5 ? Math.min(w * 0.24, 150) : Math.max(w * 0.76, w - 150);
        const isEpicOrLeg = species.rarity === '史诗' || species.rarity === '传说';
        shockwavesRef.current.push({
          x: fish.x < w * 0.5 ? 28 : w - 28,
          y: fish.y,
          r: 8,
          maxR: isEpicOrLeg ? 240 : 145,
          alpha: isEpicOrLeg ? 0.8 : 0.6,
          hue:
            species.rarity === '传说'
              ? 'rgba(251, 191, 36,'
              : species.rarity === '史诗'
                ? 'rgba(192, 132, 252,'
                : 'rgba(56, 189, 248,',
        });
        if (isEpicOrLeg) {
          const sparkCount = species.rarity === '传说' ? 28 : 16;
          for (let s = 0; s < sparkCount; s += 1) {
            const a = (s / sparkCount) * Math.PI * 2;
            sparksRef.current.push({
              x: entryX,
              y: fish.y,
              vx: Math.cos(a) * (35 + Math.random() * 75),
              vy: Math.sin(a) * (35 + Math.random() * 75),
              r: 2 + Math.random() * 2.2,
              alpha: 1,
              color: rarityMeta.color,
            });
          }
        }
        popupsRef.current.push({
          x: entryX,
          y: Math.max(115, Math.min(h - 140, fish.y - 12)),
          vy: -24,
          text:
            species.rarity === '传说'
              ? `★ 传说降临！+${species.points} 分 · ${species.name}`
              : species.rarity === '史诗'
                ? `✦ 史诗现身！+${species.points} 分 · ${species.name}`
                : `+${species.points} 积分 · ${species.name}`,
          subtext: `[${rarityMeta.label}] 游入蓝洞水族馆`,
          color: rarityMeta.color,
          life: isEpicOrLeg ? 3.8 : 2.8,
          maxLife: isEpicOrLeg ? 3.8 : 2.8,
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
    const fledSpecies = victims.map((v) => v.species);
    const lostPoints = fledSpecies.reduce((sum, sp) => sum + sp.points, 0);
    spawnElapsedRef.current = 0;
    scaredAwayCountRef.current += victims.length;
    lastEventTextRef.current =
      victims.length === 1
        ? `噪音惊吓！「${victims[0].species.name}」受惊逃离 (-${lostPoints} 分)`
        : `噪音惊吓！${victims.length} 尾鱼（含「${victims[0].species.name}」）受惊逃离 (-${lostPoints} 分)`;

    popupsRef.current.push({
      x: Math.max(150, Math.min(w - 150, victims[0].x)),
      y: Math.max(88, Math.min(h - 96, victims[0].y - 16)),
      vy: -22,
      text: `-${lostPoints} 积分 · ${victims.length} 尾鱼受惊逃离`,
      subtext: '请降低噪音，保持安静重新积累积分',
      color: '#fb7185',
      life: 2.3,
      maxLife: 2.3,
    });

    const remainingIds = entitiesRef.current
      .filter((f) => !f.fleeing)
      .map((f) => f.species.id);
    if (stateRef.current.onFishFled) {
      stateRef.current.onFishFled(fledSpecies, remainingIds);
    } else {
      stateRef.current.onTankResidentsChange(remainingIds);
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
    let lastUiSync = 0;
    let currentDpr2D = 1;
    let currentCssW = 1;
    let currentCssH = 1;
    let seabedTopY = 0;
    let seabedCssH = 1;

    // Compact bottom-strip offscreen cache (abyssal ridge, sandbed, 4 fractal corals, Lv.5-6 pillars)
    const seabedCache = document.createElement('canvas');
    let staticCacheKey = '';

    const drawCoralBranch = (
      ctx: CanvasRenderingContext2D,
      baseX: number,
      baseY: number,
      scale: number,
      color: string,
      tipGlow: string,
    ) => {
      const branch = (x: number, y: number, angle: number, length: number, depth: number) => {
        if (depth <= 0) return;
        const sway = Math.sin(depth + baseX * 0.02) * 0.022;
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

    const ensureStaticCaches = (
      w: number,
      h: number,
      dpr2D: number,
      currentLevel: number,
      lightMode: boolean,
    ) => {
      const nextKey = `${w}x${h}@${dpr2D.toFixed(2)}|${currentLevel >= 5 ? currentLevel : 1}|${lightMode ? 1 : 0}`;
      if (staticCacheKey === nextKey) return;
      staticCacheKey = nextKey;

      seabedCssH = Math.max(1, Math.ceil(h * 0.42));
      seabedTopY = h - seabedCssH;
      const pxW = Math.max(1, Math.floor(w * dpr2D));
      const pxH = Math.max(1, Math.floor(seabedCssH * dpr2D));

      seabedCache.width = pxW;
      seabedCache.height = pxH;
      const sCtx = seabedCache.getContext('2d');
      if (!sCtx) return;

      sCtx.setTransform(dpr2D, 0, 0, dpr2D, 0, 0);
      sCtx.clearRect(0, 0, w, seabedCssH);
      sCtx.save();
      sCtx.translate(0, -seabedTopY);

      // 1) Far Abyssal Ridge Silhouette
      sCtx.fillStyle = lightMode ? 'rgba(6, 54, 82, 0.25)' : 'rgba(2, 14, 27, 0.72)';
      sCtx.beginPath();
      sCtx.moveTo(0, h);
      sCtx.lineTo(0, h * 0.8);
      sCtx.quadraticCurveTo(w * 0.16, h * 0.68, w * 0.34, h * 0.82);
      sCtx.quadraticCurveTo(w * 0.52, h * 0.71, w * 0.7, h * 0.83);
      sCtx.quadraticCurveTo(w * 0.86, h * 0.69, w, h * 0.79);
      sCtx.lineTo(w, h);
      sCtx.closePath();
      sCtx.fill();

      // 2) Coral Sandbed
      const sandGrad = sCtx.createLinearGradient(0, h * 0.8, 0, h);
      sandGrad.addColorStop(0, lightMode ? '#d4b483' : '#1b3b52');
      sandGrad.addColorStop(0.5, lightMode ? '#b08e5d' : '#10283b');
      sandGrad.addColorStop(1, lightMode ? '#8a693e' : '#081624');
      sCtx.fillStyle = sandGrad;
      sCtx.beginPath();
      sCtx.moveTo(0, h);
      sCtx.lineTo(0, h * 0.87);
      sCtx.quadraticCurveTo(w * 0.24, h * 0.81, w * 0.5, h * 0.875);
      sCtx.quadraticCurveTo(w * 0.78, h * 0.92, w, h * 0.845);
      sCtx.lineTo(w, h);
      sCtx.closePath();
      sCtx.fill();

      // 3) Lv.5-6 Sea People Monolith Stone Bodies (runes pulse separately per frame)
      if (currentLevel >= 5) {
        const intensity = currentLevel >= 6 ? 1 : 0.55;
        const pillars = [
          { x: w * 0.29, ph: h * 0.26, pw: 22 },
          { x: w * 0.69, ph: h * 0.3, pw: 26 },
        ];
        sCtx.fillStyle = lightMode
          ? `rgba(12, 74, 110, ${(0.22 * intensity).toFixed(2)})`
          : `rgba(8, 28, 52, ${(0.72 * intensity).toFixed(2)})`;
        for (const p of pillars) {
          const topY = h * 0.87 - p.ph;
          sCtx.beginPath();
          sCtx.moveTo(p.x - p.pw * 0.65, h * 0.89);
          sCtx.lineTo(p.x - p.pw * 0.48, topY);
          sCtx.lineTo(p.x + p.pw * 0.48, topY + 6);
          sCtx.lineTo(p.x + p.pw * 0.65, h * 0.89);
          sCtx.closePath();
          sCtx.fill();
        }
      }

      // 4) Pre-baked Static Fractal Coral Colonies (eliminates 160 fractal strokes/frame!)
      drawCoralBranch(sCtx, w * 0.08, h * 0.9, 1.22, 'rgba(244, 114, 182, 0.76)', '#fbcfe8');
      drawCoralBranch(sCtx, w * 0.15, h * 0.91, 0.92, 'rgba(192, 132, 252, 0.66)', '#e9d5ff');
      drawCoralBranch(sCtx, w * 0.89, h * 0.9, 1.18, 'rgba(251, 113, 133, 0.74)', '#fecdd3');
      drawCoralBranch(sCtx, w * 0.825, h * 0.92, 0.86, 'rgba(251, 146, 60, 0.65)', '#fed7aa');

      sCtx.restore();
    };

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
      staticCacheKey = '';
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(stageEl);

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
      const grad = ctx.createLinearGradient(baseX, baseY, baseX, baseY - height);
      grad.addColorStop(0, colorB);
      grad.addColorStop(1, colorA);
      ctx.fillStyle = grad;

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
        ctx.beginPath();
        ctx.moveTo(ptsL[0].x, ptsL[0].y);
        for (let s = 1; s <= segs; s += 1) ctx.lineTo(ptsL[s].x, ptsL[s].y);
        for (let s = segs; s >= 0; s -= 1) ctx.lineTo(ptsR[s].x, ptsR[s].y);
        ctx.closePath();
        ctx.fill();
      }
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

      ctx.fillStyle = lightMode ? 'rgba(15, 23, 42, 0.28)' : 'rgba(251, 191, 36, 0.26)';
      ctx.beginPath();
      ctx.moveTo(-46, 0);
      ctx.quadraticCurveTo(-24, 11, 0, 12);
      ctx.quadraticCurveTo(30, 11, 50, -1);
      ctx.lineTo(44, -7);
      ctx.lineTo(-42, -7);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = lightMode ? 'rgba(217, 119, 6, 0.55)' : 'rgba(251, 191, 36, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-36, 1);
      ctx.quadraticCurveTo(0, 6, 40, 1);
      ctx.stroke();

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

    /** Pulsing bioluminescent ancient runes etched on Lv.5-6 monoliths. */
    const drawAbyssalRunes = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      level: number,
      timeSec: number,
    ) => {
      if (level < 5) return;
      const intensity = level >= 6 ? 1 : 0.55;
      const pillars = [
        { x: w * 0.29, ph: h * 0.26 },
        { x: w * 0.69, ph: h * 0.3 },
      ];
      ctx.save();
      ctx.lineWidth = 1.6;
      for (let i = 0; i < pillars.length; i += 1) {
        const p = pillars[i];
        const topY = h * 0.87 - p.ph;
        const pulse = 0.55 + Math.sin(timeSec * 1.3 + i * 2.1) * 0.25;
        ctx.strokeStyle =
          level >= 6
            ? `rgba(251, 191, 36, ${(0.42 * pulse * intensity).toFixed(2)})`
            : `rgba(103, 232, 249, ${(0.4 * pulse * intensity).toFixed(2)})`;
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
      const biome = LEVEL_BIOMES[currentLevel] ?? LEVEL_BIOMES[1];
      const lightMode = cfg.displayMode === 'light';
      const growthScale = computeFishGrowthScale(snap.quietSeconds);
      const viewScale = Math.min(1.65, Math.max(0.95, w / 1120));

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

      // Smooth 60fps direct DOM update for the full-width bottom spawn countdown bar
      const liveProgress = Math.max(
        0,
        Math.min(1, spawnElapsedRef.current / Math.max(1, currentSpawnInterval)),
      );
      if (spawnFillRef.current) {
        spawnFillRef.current.style.width = `${(liveProgress * 100).toFixed(3)}%`;
      }

      // Sync HUD counters ONLY when a displayed metric actually changes (0 idle React re-renders!)
      if (now - lastUiSync > 100) {
        lastUiSync = now;
        const residents = entitiesRef.current.filter((f) => !f.fleeing);
        const speciesSet = new Set(residents.map((f) => f.species.id));
        const tankPointsValue = residents.reduce((sum, f) => sum + f.species.points, 0);
        const mood: TankStats['mood'] = isFocusMode
          ? 'calm'
          : residents.length === 0
            ? 'empty'
            : fleePlan !== null || scare >= 0.58
              ? 'panic'
              : scare >= 0.24
                ? 'alert'
                : 'calm';

        const nextStats: TankStats = {
          activeCount: residents.length,
          speciesCount: speciesSet.size,
          tankPointsValue,
          addedCount: addedCountRef.current,
          scaredAwayCount: scaredAwayCountRef.current,
          nextSpawnSec: Math.max(0, Math.ceil(currentSpawnInterval - spawnElapsedRef.current)),
          spawnProgress: liveProgress,
          mood,
          lastEventText: lastEventTextRef.current,
        };
        const prevStats = lastUiStatsRef.current;
        if (
          prevStats.activeCount !== nextStats.activeCount ||
          prevStats.speciesCount !== nextStats.speciesCount ||
          prevStats.tankPointsValue !== nextStats.tankPointsValue ||
          prevStats.addedCount !== nextStats.addedCount ||
          prevStats.scaredAwayCount !== nextStats.scaredAwayCount ||
          prevStats.nextSpawnSec !== nextStats.nextSpawnSec ||
          prevStats.mood !== nextStats.mood ||
          prevStats.lastEventText !== nextStats.lastEventText
        ) {
          lastUiStatsRef.current = nextStats;
          setTankStats(nextStats);
        }
      }

      ensureStaticCaches(w, h, dpr, currentLevel, lightMode);

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // 1) Smooth Volumetric Tyndall God Rays (over CSS ocean gradient — 0 full-screen blit!)
      ctx.save();
      if (isRealtimeTier) {
        ctx.globalCompositeOperation = 'screen';
      }
      const rayCount = isRealtimeTier ? 5 : 4;
      const rayStep = isRealtimeTier ? 0.2 : 0.25;
      for (let i = 0; i < rayCount; i += 1) {
        const beamX = w * (0.08 + i * rayStep) + Math.sin(timeSec * 0.35 + i * 1.1) * 42;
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

      // 2) Steady Natural Water Surface + Cobra Dive Boat Silhouette
      drawSurfaceBoat(ctx, w, timeSec, lightMode);
      ctx.save();
      const waveAmp = 3.2;
      const waveFreq = 0.012;
      for (let line = 0; line < 3; line += 1) {
        ctx.strokeStyle = `rgba(186, 230, 253, ${(0.42 - line * 0.12).toFixed(2)})`;
        ctx.lineWidth = 2.1 - line * 0.45;
        ctx.beginPath();
        for (let px = 0; px <= w; px += 14) {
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

      // 3 & 4) Compact Bottom Seabed + Corals + Monoliths Strip, Pulsing Runes & Caustics
      ctx.drawImage(seabedCache, 0, seabedTopY, w, seabedCssH);
      drawAbyssalRunes(ctx, w, h, currentLevel, timeSec);
      drawUnderwaterCaustics(ctx, w, h, timeSec, lightMode);

      // 5) Kelp Forest & Bioluminescent Anemones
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

      drawGlowingAnemone(ctx, w * 0.23, h * 0.875, 0.78, timeSec, 'rgba(56, 189, 248, 0.65)', '#bae6fd');
      drawGlowingAnemone(ctx, w * 0.76, h * 0.885, 0.82, timeSec, 'rgba(192, 132, 252, 0.68)', '#f5d0fe');

      // 6) Bioluminescent Plankton
      const planktonCount = isRealtimeTier ? 42 + currentLevel * 6 : 28 + currentLevel * 4;
      ctx.save();
      if (isRealtimeTier) {
        ctx.globalCompositeOperation = 'screen';
      }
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

      // 9) Underwater Rising & Panic Bubbles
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

          const isLargeBg = fish.species.layer === 'bg';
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

          // Gently slow a fish when hovered so clicking/tapping to inspect its Wiki bio is effortless
          if (hoveredFishUidRef.current === fish.uid) {
            fish.vx *= Math.pow(0.45, dt);
            fish.vy *= Math.pow(0.45, dt);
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
          const minY = isLargeBg ? h * 0.12 : h * 0.11;
          const maxY = isLargeBg ? h * 0.58 : h * 0.8;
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
      }

      // Draw creatures in strict back-to-front depth order on the single 2D Canvas (or fill-in before 3D mesh lands)
      for (let i = 0; i < fishes.length; i += 1) {
        const fish = fishes[i];
        if (use3D && stage3D?.hasActiveMesh(fish.uid)) {
          continue;
        }

        const renderedBaked =
          activeBudget.useBaked3D &&
          drawBakedFish3DSprite(ctx, fish, growthScale, viewScale, timeSec);
        if (renderedBaked) {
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
        updateFishSpine(
          fish,
          segSpacing,
          waveAmp,
          isElongated ? 0.52 : 0.62,
          dt,
        );
        drawArticulatedCreature(ctx, fish, growthScale, timeSec, viewScale);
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

      // Foreground Reef Caves (baked 3D & live 3D fish swim naturally behind foreground reef caves)
      drawCoralShelter(overlayCtx, w * 0.072, h * 0.9, 126, 1, lightMode, timeSec);
      drawCoralShelter(overlayCtx, w * 0.928, h * 0.9, 132, -1, lightMode, timeSec);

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

      // Golden Sparkles & Cursor Wake
      sparksRef.current = sparksRef.current.filter((sp) => sp.alpha > 0.03);
      for (const sp of sparksRef.current) {
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vx *= 0.94;
        sp.vy *= 0.94;
        sp.alpha *= Math.pow(0.18, dt);
        overlayCtx.save();
        overlayCtx.globalCompositeOperation = 'screen';
        overlayCtx.fillStyle = sp.color;
        overlayCtx.globalAlpha = sp.alpha;
        overlayCtx.beginPath();
        overlayCtx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
        overlayCtx.fill();
        overlayCtx.restore();
      }

      // Floating Score & Event Popups
      popupsRef.current = popupsRef.current.filter((p) => p.life > 0);
      for (const p of popupsRef.current) {
        p.life -= dt;
        p.y += p.vy * dt;
        p.vy *= Math.pow(0.65, dt);
        const fade = Math.min(1, p.life * 1.4, (p.maxLife - p.life) * 6 + 0.2);

        overlayCtx.save();
        overlayCtx.globalAlpha = Math.max(0, Math.min(1, fade));
        overlayCtx.textAlign = 'center';
        overlayCtx.textBaseline = 'middle';

        overlayCtx.font = '800 15px "Avenir Next", "PingFang SC", sans-serif';
        const mainW = overlayCtx.measureText(p.text).width;
        overlayCtx.font = '600 11px "PingFang SC", sans-serif';
        const subW = p.subtext ? overlayCtx.measureText(p.subtext).width : 0;
        const boxW = Math.max(mainW, subW) + 28;
        const boxH = p.subtext ? 44 : 28;

        overlayCtx.fillStyle = 'rgba(3, 15, 28, 0.82)';
        overlayCtx.strokeStyle = p.color;
        overlayCtx.lineWidth = 1.4;
        overlayCtx.beginPath();
        overlayCtx.roundRect(p.x - boxW / 2, p.y - boxH / 2, boxW, boxH, 12);
        overlayCtx.fill();
        overlayCtx.stroke();

        overlayCtx.fillStyle = p.color;
        overlayCtx.font = '800 14.5px "Avenir Next", "PingFang SC", sans-serif';
        overlayCtx.fillText(p.text, p.x, p.subtext ? p.y - 7 : p.y);

        if (p.subtext) {
          overlayCtx.fillStyle = '#e2f2fc';
          overlayCtx.font = '600 10.5px "PingFang SC", sans-serif';
          overlayCtx.fillText(p.subtext, p.x, p.y + 10);
        }
        overlayCtx.restore();
      }

      // Hover badge over inspected swimming fish
      if (hoveredFishUidRef.current) {
        const hovered = entitiesRef.current.find(
          (f) => f.uid === hoveredFishUidRef.current && !f.fleeing,
        );
        if (hovered) {
          const tipText = `${hovered.species.name} · 点击查看百科`;
          overlayCtx.save();
          overlayCtx.font = '600 11.5px "PingFang SC", system-ui, sans-serif';
          const tw = overlayCtx.measureText(tipText).width;
          const bw = tw + 20;
          const bh = 25;
          const bx = Math.max(bw * 0.5 + 10, Math.min(w - bw * 0.5 - 10, hovered.x));
          const by = Math.max(36, hovered.y - Math.max(26, hovered.species.baseSize * 0.65) - 12);

          overlayCtx.fillStyle = 'rgba(3, 15, 28, 0.84)';
          overlayCtx.strokeStyle = 'rgba(103, 232, 249, 0.55)';
          overlayCtx.lineWidth = 1.1;
          overlayCtx.beginPath();
          overlayCtx.roundRect(bx - bw * 0.5, by - bh * 0.5, bw, bh, 999);
          overlayCtx.fill();
          overlayCtx.stroke();

          overlayCtx.fillStyle = '#e0f2fe';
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
    const viewScale = Math.min(1.65, Math.max(0.95, w / 1120));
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
    // Gentle tranquil water ripple on empty water tap (no fish food)
    shockwavesRef.current.push({
      x,
      y,
      r: 4,
      maxR: 46,
      alpha: 0.36,
      hue: 'rgba(125, 211, 252,',
    });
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

  const currentStageLevel = levelProgress.current.level;
  const stageLightMode = settings.displayMode === 'light';
  const stageBiome = LEVEL_BIOMES[currentStageLevel] ?? LEVEL_BIOMES[1];
  const oceanGradientCss = useMemo(() => {
    const stops = stageLightMode ? stageBiome.lightStops : stageBiome.darkStops;
    return `linear-gradient(180deg, ${stops[0]} 0%, ${stops[1]} 30%, ${stops[2]} 72%, ${stops[3]} 100%)`;
  }, [stageLightMode, stageBiome]);

  const isRealtime3D = renderTier === 'realtime-3d';

  const currentWeights = levelProgress.current.rarityWeights;
  const unlockedPoolCount = getUnlockedSpeciesCountForLevel(currentStageLevel);
  const oddsSummaryText =
    currentWeights['传说'] > 0
      ? `史诗 ${formatRarityPercent(currentWeights['史诗'])} · 传说 ${formatRarityPercent(currentWeights['传说'])}`
      : currentWeights['史诗'] > 0
        ? `稀有 ${formatRarityPercent(currentWeights['稀有'])} · 史诗 ${formatRarityPercent(currentWeights['史诗'])}`
        : currentWeights['稀有'] > 0
          ? `稀有 ${formatRarityPercent(currentWeights['稀有'])} · 史诗未解锁`
          : '浅海起步 · 稀有未解锁';

  const isFocusMode = workMode === 'focus';
  const moodTone = isFocusMode ? 'calm' : tankStats.mood === 'empty' ? 'panic' : tankStats.mood;
  const spawnStatusText = !snapshot.running
    ? snapshot.totalSeconds > 0
      ? '已暂停 · 下条新鱼'
      : '待开始 · 开始后倒计时'
    : moodTone === 'panic'
      ? '受惊暂停 · 保持安静'
      : moodTone === 'alert'
        ? '警戒暂停 · 请轻声'
        : tankStats.activeCount >= AQUARIUM_MAX_FISH
          ? '满缸获分倒计时'
          : '下条新鱼入缸';

  const canvasTitle = isFocusMode
    ? '点击任意鱼类查看维基百科简介 · 专注时鱼群将悄悄游来'
    : `点击任意鱼类查看维基百科简介 · 开始监测后每安静 ${spawnIntervalSec} 秒游入 1 条鱼`;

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
              title={canvasTitle}
            />
          </>
        ) : (
          <canvas
            ref={bgCanvasRef}
            className={`aquarium-canvas aquarium-single-canvas aquarium-canvas-interactive ${hoveringFish ? 'is-fish-hover' : ''}`}
            onClick={handleCanvasClick}
            onPointerMove={handlePointerMove}
            onPointerLeave={clearHoverState}
            title={canvasTitle}
          />
        )}

        <div className="aquarium-depth-ruler" aria-hidden="true">
          <div className="aquarium-depth-track" />
          {AQUARIUM_LEVELS.map((lvl, idx) => {
            const topPct = (idx / Math.max(1, AQUARIUM_LEVELS.length - 1)) * 100;
            const reached = lvl.level <= currentStageLevel;
            const isCurrent = lvl.level === currentStageLevel;
            return (
              <div
                key={lvl.level}
                className={`aquarium-depth-tick ${reached ? 'is-reached' : ''} ${isCurrent ? 'is-current' : ''}`}
                style={{ top: `${topPct}%` }}
              >
                <span
                  className="aquarium-depth-label"
                  style={isCurrent ? { color: lvl.accentColor } : undefined}
                >
                  Lv.{lvl.level} {lvl.depthLabel}
                </span>
                <span
                  className="aquarium-depth-line"
                  style={{
                    background: reached ? lvl.accentColor : undefined,
                  }}
                />
                {isCurrent && (
                  <span
                    className="aquarium-depth-dot"
                    style={{ background: lvl.accentColor }}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="aquarium-vignette" aria-hidden="true" />
      </div>

      {/* Bottom dock: Quiet Mode shows spawn countdown + bar; Focus Mode omits the bottom second-by-second countdown */}
      <div className={`aquarium-spawn-dock is-${moodTone} ${isFocusMode ? 'is-focus-minimal' : ''}`}>
        <div className="aquarium-spawn-meta">
          <div className="aquarium-spawn-left">
            <span className={`aquarium-mood-dot is-${moodTone}`} />
            <span className="aquarium-spawn-event">{tankStats.lastEventText}</span>
            <button
              type="button"
              className="aquarium-spawn-chip"
              onClick={() => onOpenAquariumCatalog('levels')}
              title="查看各等级升级积分与稀有度出现概率表"
            >
              <Fish size={11} />
              <span className="tabular-nums">{tankStats.activeCount} 尾</span>
              <span className="aquarium-spawn-chip-sep" aria-hidden="true">
                ·
              </span>
              <Compass size={11} />
              <span>
                {unlockedPoolCount}种可遇 · {oddsSummaryText}
              </span>
            </button>
          </div>

          {isFocusMode ? (
            <div className="aquarium-focus-hint">
              <span>点击任意鱼类查看维基百科</span>
            </div>
          ) : (
            <div className="aquarium-spawn-right">
              <Sparkles size={12} className="aquarium-spawn-spark" />
              <span className="aquarium-spawn-label">{spawnStatusText}</span>
              <strong className="aquarium-spawn-sec tabular-nums">
                {tankStats.nextSpawnSec}s
              </strong>
              <span className="aquarium-spawn-total tabular-nums">
                / {spawnIntervalSec}s
              </span>
            </div>
          )}
        </div>

        {!isFocusMode && (
          <div
            className="aquarium-spawn-track"
            role="progressbar"
            aria-label="下条新鱼入缸安静进度"
            aria-valuemin={0}
            aria-valuemax={spawnIntervalSec}
            aria-valuenow={Math.max(0, spawnIntervalSec - tankStats.nextSpawnSec)}
          >
            <div className="aquarium-spawn-ticks" aria-hidden="true" />
            <div
              ref={spawnFillRef}
              className="aquarium-spawn-fill"
              style={{ width: `${Math.round(tankStats.spawnProgress * 100)}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
