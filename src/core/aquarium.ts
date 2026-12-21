import {
  FISH_RARITY_META,
  FISH_RARITY_ORDER,
  FISH_SPECIES,
  FishFinStyle,
  FishHeadStyle,
  FishPatternKind,
  FishRarity,
  FishSpecies,
  FishVisualKind,
  FishVisualTraits,
} from './fishCatalog';

export {
  FISH_RARITY_META,
  FISH_RARITY_ORDER,
  FISH_SPECIES,
};
export type {
  FishFinStyle,
  FishHeadStyle,
  FishPatternKind,
  FishRarity,
  FishSpecies,
  FishVisualKind,
  FishVisualTraits,
};

export interface AquariumLevelConfig {
  level: number;
  name: string;
  englishName: string;
  depthLabel: string;
  minPoints: number;
  accentColor: string;
  /** Short explicit milestone tag summarizing what this level unlocks. */
  tierBadge: string;
  tagline: string;
  /** Percentage probabilities (0-100, summing to 100) for each FishRarity tier. */
  rarityWeights: Record<FishRarity, number>;
}

/** Explicit minimum aquarium level where each rarity tier first becomes obtainable. */
export const RARITY_MIN_LEVEL: Record<FishRarity, number> = {
  基础: 1,
  精良: 1,
  稀有: 2,
  史诗: 3,
  传说: 5,
};

export function formatRarityPercent(pct: number): string {
  if (pct <= 0) return '0%';
  return Number.isInteger(pct) ? `${pct}%` : `${Number(pct.toFixed(1))}%`;
}

export const AQUARIUM_LEVELS: AquariumLevelConfig[] = [
  {
    level: 1,
    name: '浅海珊瑚带',
    englishName: 'Blue Hole Shallows',
    depthLabel: '0–30m',
    minPoints: 0,
    accentColor: '#38bdf8',
    tierBadge: '浅海起步 · 仅普通 / 精良',
    tagline: '阳光穿透的蓝洞浅海（0–30m），以普通与精良浅海鱼为主，积攒积分解锁更深水域。',
    rarityWeights: { 基础: 82, 精良: 18, 稀有: 0, 史诗: 0, 传说: 0 },
  },
  {
    level: 2,
    name: '阳光礁石区',
    englishName: 'Sunlit Coral Reef',
    depthLabel: '30–60m',
    minPoints: 150,
    accentColor: '#2dd4bf',
    tierBadge: '解锁「稀有」6% · 开放至 60m',
    tagline: '缤纷珊瑚礁与海葵盛放，首次解锁稀有级鱼类（6%），史诗与传说仍深藏更深海域。',
    rarityWeights: { 基础: 64, 精良: 30, 稀有: 6, 史诗: 0, 传说: 0 },
  },
  {
    level: 3,
    name: '蓝洞中层域',
    englishName: 'Blue Hole Medium Depths',
    depthLabel: '60–130m',
    minPoints: 500,
    accentColor: '#60a5fa',
    tierBadge: '解锁「史诗」1.5% · 开放至 130m',
    tagline: '光柱渐入湛蓝中层，稀有鱼显著增多（14%），并首次极小概率邂逅史诗深海霸主！',
    rarityWeights: { 基础: 48.5, 精良: 36, 稀有: 14, 史诗: 1.5, 传说: 0 },
  },
  {
    level: 4,
    name: '幽蓝深海沟',
    englishName: 'Blue Hole Depths',
    depthLabel: '130–200m',
    minPoints: 1300,
    accentColor: '#a78bfa',
    tierBadge: '深海进阶 · 稀有 23% / 史诗 4%',
    tagline: '荧光微粒点亮幽蓝深海沟，鮟鱇鱼、皇带鱼、海龟等高分史诗生物进入视野。',
    rarityWeights: { 基础: 35, 精良: 38, 稀有: 23, 史诗: 4, 传说: 0 },
  },
  {
    level: 5,
    name: '冰河秘境',
    englishName: 'Glacial Passage',
    depthLabel: '200–350m',
    minPoints: 2800,
    accentColor: '#67e8f9',
    tierBadge: '解锁「传说」1% · 开放至 350m',
    tagline: '极光冰蓝水幕流动其间，百里挑一的传说级巨兽（1%）首次在蓝洞现身！',
    rarityWeights: { 基础: 25, 精良: 36, 稀有: 30.5, 史诗: 7.5, 传说: 1 },
  },
  {
    level: 6,
    name: '鲛人星海圣殿',
    englishName: 'Sea People Sanctuary',
    depthLabel: '350m+',
    minPoints: 5500,
    accentColor: '#fbbf24',
    tierBadge: '满级百鱼全开 · 史诗 10% / 传说 3%',
    tagline: '远古鲛人遗迹全海域开放，100 种海洋生物齐聚，每一次传说巨兽（3%）现身仍是震撼奇遇！',
    rarityWeights: { 基础: 18, 精良: 33, 稀有: 36, 史诗: 10, 传说: 3 },
  },
];

const ZONE_MIN_LEVEL = new Map<string, number>(
  AQUARIUM_LEVELS.map((lvl) => [`${lvl.depthLabel} ${lvl.name}`, lvl.level]),
);

/**
 * Returns the minimum aquarium level required to encounter this species in the Blue Hole.
 */
export function getSpeciesMinLevel(species: FishSpecies): number {
  const zoneLvl = ZONE_MIN_LEVEL.get(species.depthZone) ?? 1;
  const rarityLvl = RARITY_MIN_LEVEL[species.rarity] ?? 1;
  return Math.max(zoneLvl, rarityLvl);
}

/**
 * Returns total count of species from the 100-fish catalog unlocked at or below `level`.
 */
export function getUnlockedSpeciesCountForLevel(level: number): number {
  const clamped = Math.max(1, Math.min(AQUARIUM_LEVELS.length, Math.round(level)));
  return FISH_SPECIES.filter((sp) => getSpeciesMinLevel(sp) <= clamped).length;
}

const SPECIES_BY_ID = new Map<string, FishSpecies>(FISH_SPECIES.map((item) => [item.id, item]));

/** No species are pre-collected in the Marinca encyclopedia until encountered during focus. */
export const DEFAULT_UNLOCKED_FISH_IDS: string[] = [];

export function getSpeciesById(id: string): FishSpecies | undefined {
  return SPECIES_BY_ID.get(id);
}

export const AQUARIUM_SPAWN_INTERVAL_SEC = 30;
export const AQUARIUM_MIN_SPAWN_INTERVAL_SEC = 5;
export const AQUARIUM_MAX_SPAWN_INTERVAL_SEC = 300;
export const AQUARIUM_DEFAULT_NOISE_FLEE_COUNT = 10;
export const AQUARIUM_MIN_NOISE_FLEE_COUNT = 1;
export const AQUARIUM_MAX_NOISE_FLEE_COUNT = 20;
export const AQUARIUM_MAX_FISH = 60;

export interface NoiseSensitivityPreset {
  id: 'high' | 'normal' | 'gentle';
  label: string;
  desc: string;
  warningOffset: number;
  breachOffset: number;
  graceSeconds: number;
}

/**
 * Unified fish noise sensitivity presets (merges warning/scare dB thresholds with sensitivity).
 */
export const NOISE_SENSITIVITY_PRESETS: Record<'high' | 'normal' | 'gentle', NoiseSensitivityPreset> = {
  high: {
    id: 'high',
    label: '高灵敏',
    desc: '考场 / 极静自习：轻声说话即警戒或惊吓',
    warningOffset: 6,
    breachOffset: 12,
    graceSeconds: 0.6,
  },
  normal: {
    id: 'normal',
    label: '标准',
    desc: '常规教室自习：均衡过滤翻书与偶发轻响',
    warningOffset: 10,
    breachOffset: 18,
    graceSeconds: 1.0,
  },
  gentle: {
    id: 'gentle',
    label: '柔和',
    desc: '轻声讨论：允许低声交流，明显喧哗才吓鱼',
    warningOffset: 16,
    breachOffset: 26,
    graceSeconds: 1.5,
  },
};

export function computeThresholdsForSensitivity(
  baselineDb: number,
  sensitivity: 'high' | 'normal' | 'gentle',
): { warningDb: number; breachDb: number; graceSeconds: number } {
  const preset = NOISE_SENSITIVITY_PRESETS[sensitivity];
  const safeBase = Math.max(20, Math.min(70, Math.round(baselineDb || 38)));
  const warningDb = Math.min(90, Math.max(26, safeBase + preset.warningOffset));
  const breachDb = Math.min(96, Math.max(warningDb + 4, safeBase + preset.breachOffset));
  return {
    warningDb,
    breachDb,
    graceSeconds: preset.graceSeconds,
  };
}

const GIANT_SPECIES_MAX = 3;

export function clampSpawnIntervalSec(seconds: number): number {
  if (!Number.isFinite(seconds)) return AQUARIUM_SPAWN_INTERVAL_SEC;
  return Math.min(
    AQUARIUM_MAX_SPAWN_INTERVAL_SEC,
    Math.max(AQUARIUM_MIN_SPAWN_INTERVAL_SEC, Math.round(seconds)),
  );
}

export function clampNoiseFleeCount(count: number): number {
  if (!Number.isFinite(count)) return AQUARIUM_DEFAULT_NOISE_FLEE_COUNT;
  return Math.min(
    AQUARIUM_MAX_NOISE_FLEE_COUNT,
    Math.max(AQUARIUM_MIN_NOISE_FLEE_COUNT, Math.round(count)),
  );
}

export interface AquariumLevelProgress {
  current: AquariumLevelConfig;
  next: AquariumLevelConfig | null;
  totalPoints: number;
  pointsInLevel: number;
  pointsNeededForNext: number;
  pointsRemaining: number;
  progress: number;
  isMaxLevel: boolean;
}

/**
 * Resolves current Aquarium Level & EXP bar progress from accumulated aquarium points.
 */
export function getAquariumLevelProgress(rawTotalPoints: number): AquariumLevelProgress {
  const totalPoints = Math.max(0, Math.floor(Number.isFinite(rawTotalPoints) ? rawTotalPoints : 0));
  let currentIndex = 0;
  for (let i = 0; i < AQUARIUM_LEVELS.length; i += 1) {
    if (totalPoints >= AQUARIUM_LEVELS[i].minPoints) {
      currentIndex = i;
    } else {
      break;
    }
  }
  const current = AQUARIUM_LEVELS[currentIndex];
  const next = AQUARIUM_LEVELS[currentIndex + 1] ?? null;

  if (!next) {
    return {
      current,
      next: null,
      totalPoints,
      pointsInLevel: totalPoints - current.minPoints,
      pointsNeededForNext: 0,
      pointsRemaining: 0,
      progress: 1,
      isMaxLevel: true,
    };
  }

  const span = Math.max(1, next.minPoints - current.minPoints);
  const pointsInLevel = Math.max(0, totalPoints - current.minPoints);
  return {
    current,
    next,
    totalPoints,
    pointsInLevel,
    pointsNeededForNext: span,
    pointsRemaining: Math.max(0, next.minPoints - totalPoints),
    progress: Math.min(1, pointsInLevel / span),
    isMaxLevel: false,
  };
}

export function getLevelConfig(level: number): AquariumLevelConfig {
  const idx = Math.max(0, Math.min(AQUARIUM_LEVELS.length - 1, Math.round(level) - 1));
  return AQUARIUM_LEVELS[idx];
}

export function getRarityProbabilitiesForLevel(level: number): Record<FishRarity, number> {
  return { ...getLevelConfig(level).rarityWeights };
}

export interface FishFleeScoreResult {
  nextPoints: number;
  deductedPoints: number;
  actualLostPoints: number;
  previousLevel: number;
  newLevel: number;
  leveledDown: boolean;
}

/**
 * Deducts points of scared-away fish from the current round's aquarium score
 * (clamped at >= 0) and computes whether the aquarium dropped to a lower depth level.
 */
export function computePointsAfterFlee(
  currentPoints: number,
  fledSpecies: FishSpecies[],
): FishFleeScoreResult {
  const safeCurrent = Math.max(0, Math.floor(currentPoints || 0));
  const deductedPoints = fledSpecies.reduce((sum, sp) => sum + Math.max(0, sp.points), 0);
  const nextPoints = Math.max(0, safeCurrent - deductedPoints);
  const actualLostPoints = safeCurrent - nextPoints;
  const previousLevel = getAquariumLevelProgress(safeCurrent).current.level;
  const newLevel = getAquariumLevelProgress(nextPoints).current.level;
  return {
    nextPoints,
    deductedPoints,
    actualLostPoints,
    previousLevel,
    newLevel,
    leveledDown: newLevel < previousLevel,
  };
}

/**
 * Curated shallow starter school matched to the current aquarium level so a fresh tank
 * feels inviting without spoiling high-level legendary species at Lv.1.
 */
export function createInitialAquariumSpecies(level = 1): FishSpecies[] {
  const clamped = Math.max(1, Math.min(AQUARIUM_LEVELS.length, Math.round(level)));
  const idsByLevel: Record<number, string[]> = {
    1: ['neon-tetra', 'neon-tetra', 'clownfish'],
    2: ['neon-tetra', 'clownfish', 'blue-tang'],
    3: ['neon-tetra', 'clownfish', 'blue-tang', 'golden-koi'],
    4: ['neon-tetra', 'clownfish', 'blue-tang', 'angel-fish'],
    5: ['neon-tetra', 'blue-tang', 'angel-fish', 'moon-jelly'],
    6: ['neon-tetra', 'blue-tang', 'angel-fish', 'moon-jelly', 'pearl-turtle'],
  };
  const ids = idsByLevel[clamped] ?? idsByLevel[1];
  const list: FishSpecies[] = [];
  for (const id of ids) {
    const sp = getSpeciesById(id);
    if (sp) list.push(sp);
  }
  return list;
}

/**
 * Weighted draw of the next incoming fish based on the current Aquarium Level.
 * Higher aquarium levels substantially increase Rare / Epic / Legendary probabilities,
 * while giving undiscovered species inside the rolled rarity tier a gentle discovery boost.
 */
export function pickSpawnSpeciesForLevel(
  level: number,
  presentSpeciesIds: string[],
  randomFn: () => number = Math.random,
): FishSpecies {
  const clampedLevel = Math.max(1, Math.min(AQUARIUM_LEVELS.length, Math.round(level)));
  const counts = new Map<string, number>();
  for (const id of presentSpeciesIds) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  // Strictly gate species by unlocked Blue Hole depth level (Dave the Diver progression)
  const depthUnlocked = FISH_SPECIES.filter((sp) => getSpeciesMinLevel(sp) <= clampedLevel);
  const eligible = depthUnlocked.filter((sp) => {
    const count = counts.get(sp.id) ?? 0;
    if (sp.layer === 'bg' && count >= GIANT_SPECIES_MAX) return false;
    return true;
  });
  const pool = eligible.length > 0 ? eligible : depthUnlocked.length > 0 ? depthUnlocked : FISH_SPECIES;

  const weights = getRarityProbabilitiesForLevel(clampedLevel);

  // Filter rarity buckets to those with positive weight & at least one eligible species at this level
  const activeBuckets = FISH_RARITY_ORDER.map((rarity) => ({
    rarity,
    weight: weights[rarity] ?? 0,
    species: pool.filter((sp) => sp.rarity === rarity),
  })).filter((b) => b.weight > 0 && b.species.length > 0);

  const totalBucketWeight = activeBuckets.reduce((sum, b) => sum + b.weight, 0);
  let chosenSpeciesList: FishSpecies[] = pool;

  if (totalBucketWeight > 0) {
    const r = Math.min(0.999999, Math.max(0, randomFn())) * totalBucketWeight;
    let acc = 0;
    for (const bucket of activeBuckets) {
      acc += bucket.weight;
      if (r < acc) {
        chosenSpeciesList = bucket.species;
        break;
      }
    }
  }

  // Within the rolled rarity tier, favor absent species (1.55x) & newly unlocked depth zone (1.25x)
  const weightedSpecies = chosenSpeciesList.map((sp) => {
    let w = (counts.get(sp.id) ?? 0) === 0 ? 1.55 : 1.0;
    if (getSpeciesMinLevel(sp) === clampedLevel) {
      w *= 1.25;
    }
    return { sp, w };
  });
  const speciesTotal = weightedSpecies.reduce((sum, item) => sum + item.w, 0);
  const r2 = Math.min(0.999999, Math.max(0, randomFn())) * speciesTotal;
  let acc2 = 0;
  for (const item of weightedSpecies) {
    acc2 += item.w;
    if (r2 < acc2) return item.sp;
  }
  return chosenSpeciesList[chosenSpeciesList.length - 1];
}

/**
 * Convenience alias for level-aware spawning (defaults to level 1).
 */
export function pickNextSpawnSpecies(
  presentSpeciesIds: string[],
  randomFn: () => number = Math.random,
  level = 1,
): FishSpecies {
  return pickSpawnSpeciesForLevel(level, presentSpeciesIds, randomFn);
}

export interface NoiseFleePlan {
  /** Number of fish scared out of the tank in this wave. */
  fleeCount: number;
  /** Cooldown in seconds before another wave triggers if noise persists. */
  cooldownSec: number;
  /** Severity tier for visual/HUD cues. */
  severity: 'mild' | 'strong' | 'burst';
}

/**
 * Computes a fish fleeing plan strictly honoring the unified `breachDb` (scare/breach threshold)
 * and the user's configured `configuredFleeCount` (1–20 fish).
 *
 * Below `breachDb` (and when not in `breach` status), fish will NEVER be scared away —
 * eliminating any discrepancy between the user's threshold sliders and actual fleeing behavior.
 */
export function computeNoiseFleePlan(params: {
  liveDb: number;
  baselineDb: number;
  warningDb: number;
  breachDb: number;
  dbAboveAmbient: number;
  dbSpikeDelta: number;
  status: string;
  sensitivityOffsetDb?: number;
  configuredFleeCount?: number;
}): NoiseFleePlan | null {
  const {
    liveDb,
    breachDb,
    status,
    configuredFleeCount = AQUARIUM_DEFAULT_NOISE_FLEE_COUNT,
  } = params;

  const fleeCount = clampNoiseFleeCount(configuredFleeCount);
  const safeBreach = Math.max(30, breachDb);

  if (status !== 'breach' && liveDb < safeBreach) {
    return null;
  }

  const overDb = Math.max(0, liveDb - safeBreach);
  if (overDb >= 12) {
    return { fleeCount, cooldownSec: 0.9, severity: 'burst' };
  }
  if (overDb >= 5) {
    return { fleeCount, cooldownSec: 1.2, severity: 'strong' };
  }
  return { fleeCount, cooldownSec: 1.5, severity: 'mild' };
}

/**
 * Determines if live classroom sound should scare a fish away,
 * returning the cadence in seconds between successive fleeing waves, or null when quiet.
 */
export function computeNoiseFleeIntervalSec(params: {
  liveDb: number;
  warningDb: number;
  breachDb: number;
  dbSpikeDelta: number;
  status: string;
}): number | null {
  const { liveDb, breachDb, status } = params;
  if (status === 'breach' || liveDb >= breachDb + 8) {
    return 1.2;
  }
  if (liveDb >= breachDb) {
    return 1.6;
  }
  return null;
}

/**
 * Computes real-time acoustic scare intensity in [0, 1] strictly aligned with
 * the unified `warningDb` and `breachDb` thresholds.
 */
export function computeAcousticScareTarget(params: {
  liveDb: number;
  warningDb: number;
  breachDb: number;
  dbSpikeDelta: number;
  status: string;
}): number {
  const { liveDb, warningDb, breachDb, status } = params;
  if (status === 'breach' || liveDb >= breachDb) {
    return Math.max(0.85, Math.min(1, 0.85 + Math.max(0, liveDb - breachDb) / 14));
  }
  if (status === 'grace-buffer') return 0.72;
  if (liveDb >= warningDb || status === 'warning') {
    const span = Math.max(4, breachDb - warningDb);
    const ratio = Math.max(0, Math.min(1, (liveDb - warningDb) / span));
    return 0.25 + ratio * 0.45;
  }
  return 0;
}

/**
 * Quiet growth multiplier: fish grow subtly larger as focus session quiet time increases.
 */
export function computeFishGrowthScale(quietSeconds: number): number {
  const normalized = Math.min(1, Math.max(0, quietSeconds / 1500));
  return 0.92 + normalized * 0.28;
}
