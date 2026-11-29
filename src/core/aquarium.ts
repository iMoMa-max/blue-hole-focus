export type FishRarity = '基础' | '精良' | '稀有' | '史诗' | '传说';

export const FISH_RARITY_ORDER: readonly FishRarity[] = [
  '基础',
  '精良',
  '稀有',
  '史诗',
  '传说',
] as const;

export const FISH_RARITY_META: Record<
  FishRarity,
  { label: string; color: string; glow: string; bg: string }
> = {
  基础: {
    label: '普通',
    color: '#cbd5e1',
    glow: 'rgba(203, 213, 225, 0.55)',
    bg: 'rgba(148, 163, 184, 0.18)',
  },
  精良: {
    label: '精良',
    color: '#34d399',
    glow: 'rgba(52, 211, 153, 0.65)',
    bg: 'rgba(52, 211, 153, 0.18)',
  },
  稀有: {
    label: '稀有',
    color: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.72)',
    bg: 'rgba(56, 189, 248, 0.18)',
  },
  史诗: {
    label: '史诗',
    color: '#c084fc',
    glow: 'rgba(192, 132, 252, 0.78)',
    bg: 'rgba(192, 132, 252, 0.2)',
  },
  传说: {
    label: '传说',
    color: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.88)',
    bg: 'rgba(251, 191, 36, 0.22)',
  },
};

export type FishVisualKind =
  | 'clownfish'
  | 'neon-tetra'
  | 'koi'
  | 'jellyfish'
  | 'angelfish'
  | 'blue-tang'
  | 'pufferfish'
  | 'seahorse'
  | 'turtle'
  | 'betta'
  | 'moorish-idol'
  | 'lionfish'
  | 'ribbon-eel'
  | 'manta'
  | 'shark'
  | 'whale';

export interface FishSpecies {
  id: string;
  name: string;
  englishName: string;
  kind: FishVisualKind;
  rarity: FishRarity;
  /** Points earned when this fish joins the aquarium (strictly higher for rarer species). */
  points: number;
  /** Dave-the-Diver style Blue Hole habitat depth zone. */
  depthZone: string;
  unlockAtQuietSec: number;
  baseCount: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  baseSize: number;
  speed: number;
  layer: 'fg' | 'mid' | 'bg';
  schooling: boolean;
  spineSegments: number;
  description: string;
}

export interface AquariumLevelConfig {
  level: number;
  name: string;
  englishName: string;
  depthLabel: string;
  minPoints: number;
  accentColor: string;
  tagline: string;
  /** Percentage probabilities (0-100, summing to 100) for each FishRarity tier. */
  rarityWeights: Record<FishRarity, number>;
}

export const AQUARIUM_LEVELS: AquariumLevelConfig[] = [
  {
    level: 1,
    name: '浅海珊瑚带',
    englishName: 'Blue Hole Shallows',
    depthLabel: '0–30m',
    minPoints: 0,
    accentColor: '#38bdf8',
    tagline: '阳光穿透的蓝洞浅海，小丑鱼与霓虹灯鱼成群游弋。',
    rarityWeights: { 基础: 68, 精良: 24, 稀有: 7, 史诗: 1, 传说: 0 },
  },
  {
    level: 2,
    name: '阳光礁石区',
    englishName: 'Sunlit Coral Reef',
    depthLabel: '30–60m',
    minPoints: 80,
    accentColor: '#2dd4bf',
    tagline: '缤纷珊瑚礁与海葵盛放，开始吸引珍稀礁鱼与深海访客。',
    rarityWeights: { 基础: 48, 精良: 30, 稀有: 16, 史诗: 5, 传说: 1 },
  },
  {
    level: 3,
    name: '蓝洞中层域',
    englishName: 'Blue Hole Medium Depths',
    depthLabel: '60–130m',
    minPoints: 260,
    accentColor: '#60a5fa',
    tagline: '光柱渐入湛蓝深处，水母、神仙鱼与海龟频繁现身。',
    rarityWeights: { 基础: 30, 精良: 28, 稀有: 26, 史诗: 12, 传说: 4 },
  },
  {
    level: 4,
    name: '幽蓝深海沟',
    englishName: 'Blue Hole Depths',
    depthLabel: '130–200m',
    minPoints: 650,
    accentColor: '#a78bfa',
    tagline: '荧光浮游微粒点亮幽蓝海域，史诗与传说巨兽概率激增。',
    rarityWeights: { 基础: 16, 精良: 22, 稀有: 30, 史诗: 22, 传说: 10 },
  },
  {
    level: 5,
    name: '冰河秘境',
    englishName: 'Glacial Passage',
    depthLabel: '200–350m',
    minPoints: 1350,
    accentColor: '#67e8f9',
    tagline: '极光般的冰蓝水幕流动其间，史诗与传说海洋生物成为常客。',
    rarityWeights: { 基础: 8, 精良: 14, 稀有: 28, 史诗: 30, 传说: 20 },
  },
  {
    level: 6,
    name: '鲛人星海圣殿',
    englishName: 'Sea People Sanctuary',
    depthLabel: '350m+',
    minPoints: 2500,
    accentColor: '#fbbf24',
    tagline: '远古鲛人遗迹微光苏醒，星海蓝鲸与深海霸主常驻巡游！',
    rarityWeights: { 基础: 4, 精良: 10, 稀有: 22, 史诗: 32, 传说: 32 },
  },
];

export const FISH_SPECIES: FishSpecies[] = [
  {
    id: 'neon-tetra',
    name: '蓝霓虹灯鱼',
    englishName: 'Neon Tetra',
    kind: 'neon-tetra',
    rarity: '基础',
    points: 10,
    depthZone: '0–30m 浅海珊瑚带',
    unlockAtQuietSec: 0,
    baseCount: 7,
    primaryColor: '#38bdf8',
    secondaryColor: '#0284c7',
    accentColor: '#fb7185',
    baseSize: 15,
    speed: 1.18,
    layer: 'fg',
    schooling: true,
    spineSegments: 7,
    description: '灵动群游的电光灯鱼，自带荧光幽蓝侧线与红宝石尾鳍。',
  },
  {
    id: 'clownfish',
    name: '珊瑚小丑鱼',
    englishName: 'Ocellaris Clownfish',
    kind: 'clownfish',
    rarity: '基础',
    points: 15,
    depthZone: '0–30m 浅海珊瑚带',
    unlockAtQuietSec: 0,
    baseCount: 3,
    primaryColor: '#fb923c',
    secondaryColor: '#fff7ed',
    accentColor: '#0f172a',
    baseSize: 21,
    speed: 0.92,
    layer: 'fg',
    schooling: true,
    spineSegments: 8,
    description: '温柔守护海葵与珊瑚礁，一听见喧哗就会慌忙逃离。',
  },
  {
    id: 'blue-tang',
    name: '宝蓝倒吊鱼',
    englishName: 'Regal Blue Tang',
    kind: 'blue-tang',
    rarity: '精良',
    points: 25,
    depthZone: '0–50m 阳光礁石区',
    unlockAtQuietSec: 60,
    baseCount: 4,
    primaryColor: '#2563eb',
    secondaryColor: '#0f172a',
    accentColor: '#facc15',
    baseSize: 22,
    speed: 1.08,
    layer: 'fg',
    schooling: true,
    spineSegments: 8,
    description: '宝蓝身躯配亮金尾鳍的热带精灵，成群穿梭在阳光水柱间。',
  },
  {
    id: 'puffer-fish',
    name: '呆萌黄金刺豚',
    englishName: 'Porcupine Puffer',
    kind: 'pufferfish',
    rarity: '精良',
    points: 30,
    depthZone: '20–60m 阳光礁石区',
    unlockAtQuietSec: 120,
    baseCount: 2,
    primaryColor: '#fcd34d',
    secondaryColor: '#fef9c3',
    accentColor: '#92400e',
    baseSize: 24,
    speed: 0.68,
    layer: 'fg',
    schooling: false,
    spineSegments: 7,
    description: '平时圆润憨态可掬，一旦被噪音吓到会瞬间鼓成带刺圆球！',
  },
  {
    id: 'golden-koi',
    name: '鸿运锦鲤',
    englishName: 'Kohaku Koi',
    kind: 'koi',
    rarity: '精良',
    points: 35,
    depthZone: '10–50m 阳光礁石区',
    unlockAtQuietSec: 180,
    baseCount: 3,
    primaryColor: '#fffbeb',
    secondaryColor: '#f97316',
    accentColor: '#ef4444',
    baseSize: 31,
    speed: 0.84,
    layer: 'mid',
    schooling: true,
    spineSegments: 11,
    description: '丝绸般柔韧摆尾的红白祥瑞锦鲤，能为蓝洞带来丰厚专注积分。',
  },
  {
    id: 'sea-horse',
    name: '霓虹珊瑚海马',
    englishName: 'Luminous Seahorse',
    kind: 'seahorse',
    rarity: '稀有',
    points: 50,
    depthZone: '30–90m 蓝洞中层域',
    unlockAtQuietSec: 240,
    baseCount: 2,
    primaryColor: '#fb7185',
    secondaryColor: '#fda4af',
    accentColor: '#fef08a',
    baseSize: 22,
    speed: 0.36,
    layer: 'fg',
    schooling: false,
    spineSegments: 6,
    description: '在海草丛中直立轻盈悬浮的梦幻小精灵，背鳍高频微颤。',
  },
  {
    id: 'moorish-idol',
    name: '丝带角蝶镰鱼',
    englishName: 'Moorish Idol',
    kind: 'moorish-idol',
    rarity: '稀有',
    points: 60,
    depthZone: '30–100m 蓝洞中层域',
    unlockAtQuietSec: 300,
    baseCount: 2,
    primaryColor: '#f8fafc',
    secondaryColor: '#0f172a',
    accentColor: '#facc15',
    baseSize: 27,
    speed: 0.86,
    layer: 'mid',
    schooling: true,
    spineSegments: 8,
    description: '飘逸的丝带状长背鳍随泳姿婉转摆动，堪称蓝洞礁区视觉焦点。',
  },
  {
    id: 'halfmoon-betta',
    name: '幻羽半月斗鱼',
    englishName: 'Halfmoon Betta',
    kind: 'betta',
    rarity: '稀有',
    points: 70,
    depthZone: '40–110m 蓝洞中层域',
    unlockAtQuietSec: 360,
    baseCount: 2,
    primaryColor: '#6366f1',
    secondaryColor: '#ec4899',
    accentColor: '#38bdf8',
    baseSize: 29,
    speed: 0.72,
    layer: 'fg',
    schooling: false,
    spineSegments: 10,
    description: '如水中流动的蓝紫丝绸礼服，半月霓裳尾鳍自带折射微光。',
  },
  {
    id: 'angel-fish',
    name: '皇冠神仙鱼',
    englishName: 'Emperor Angelfish',
    kind: 'angelfish',
    rarity: '稀有',
    points: 80,
    depthZone: '50–120m 蓝洞中层域',
    unlockAtQuietSec: 420,
    baseCount: 2,
    primaryColor: '#facc15',
    secondaryColor: '#0f172a',
    accentColor: '#38bdf8',
    baseSize: 30,
    speed: 0.74,
    layer: 'mid',
    schooling: false,
    spineSegments: 8,
    description: '飘逸长鳍划出金色流光的礁海贵族，只青睐安静沉稳的水域。',
  },
  {
    id: 'moon-jelly',
    name: '幻彩荧光水母',
    englishName: 'Bioluminescent Jelly',
    kind: 'jellyfish',
    rarity: '稀有',
    points: 90,
    depthZone: '60–150m 蓝洞中层域',
    unlockAtQuietSec: 480,
    baseCount: 3,
    primaryColor: '#c084fc',
    secondaryColor: '#38bdf8',
    accentColor: '#f5d0fe',
    baseSize: 29,
    speed: 0.44,
    layer: 'mid',
    schooling: false,
    spineSegments: 6,
    description: '拖曳发光流苏触手随水流优雅脉动，蓝洞中层的梦幻发光体。',
  },
  {
    id: 'lion-fish',
    name: '焰羽狮子鱼',
    englishName: 'Red Lionfish',
    kind: 'lionfish',
    rarity: '史诗',
    points: 130,
    depthZone: '80–180m 幽蓝深海沟',
    unlockAtQuietSec: 600,
    baseCount: 1,
    primaryColor: '#f43f5e',
    secondaryColor: '#fff1f2',
    accentColor: '#fbbf24',
    baseSize: 33,
    speed: 0.58,
    layer: 'mid',
    schooling: false,
    spineSegments: 9,
    description: '展开绚丽如皇冠的斑马纹棘鳍，从容巡视蓝洞深海领地。',
  },
  {
    id: 'ribbon-eel',
    name: '幽蓝丝带鳗',
    englishName: 'Blue Ribbon Eel',
    kind: 'ribbon-eel',
    rarity: '史诗',
    points: 150,
    depthZone: '110–200m 幽蓝深海沟',
    unlockAtQuietSec: 720,
    baseCount: 1,
    primaryColor: '#0ea5e9',
    secondaryColor: '#1d4ed8',
    accentColor: '#facc15',
    baseSize: 24,
    speed: 0.94,
    layer: 'mid',
    schooling: false,
    spineSegments: 18,
    description: '18 节柔韧脊柱如液态霓虹缎带般在幽蓝深海中蜿蜒穿梭。',
  },
  {
    id: 'pearl-turtle',
    name: '珍珠绿海龟',
    englishName: 'Emerald Sea Turtle',
    kind: 'turtle',
    rarity: '史诗',
    points: 180,
    depthZone: '80–220m 幽蓝深海沟',
    unlockAtQuietSec: 900,
    baseCount: 2,
    primaryColor: '#34d399',
    secondaryColor: '#065f46',
    accentColor: '#a7f3d0',
    baseSize: 36,
    speed: 0.56,
    layer: 'mid',
    schooling: false,
    spineSegments: 7,
    description: '优雅划动双鳍漫游珊瑚峡谷，是蓝洞中备受欢迎的祥瑞老友。',
  },
  {
    id: 'manta-ray',
    name: '深海守护蝠鲼',
    englishName: 'Giant Manta Ray',
    kind: 'manta',
    rarity: '传说',
    points: 280,
    depthZone: '150–300m 冰河秘境',
    unlockAtQuietSec: 1200,
    baseCount: 1,
    primaryColor: '#60a5fa',
    secondaryColor: '#1e3a8a',
    accentColor: '#bae6fd',
    baseSize: 52,
    speed: 0.64,
    layer: 'bg',
    schooling: false,
    spineSegments: 10,
    description: '展翼滑翔于丁达尔光束间的深海之翼，现身即可大幅提升水族馆积分。',
  },
  {
    id: 'hammerhead',
    name: '银翼双髻鲨',
    englishName: 'Scalloped Hammerhead',
    kind: 'shark',
    rarity: '传说',
    points: 360,
    depthZone: '180–350m 冰河秘境',
    unlockAtQuietSec: 1350,
    baseCount: 1,
    primaryColor: '#94a3b8',
    secondaryColor: '#334155',
    accentColor: '#e2e8f0',
    baseSize: 54,
    speed: 0.9,
    layer: 'bg',
    schooling: false,
    spineSegments: 12,
    description: '银灰流线体态与标志性双髻头型，以强劲尾浪巡航深蓝远景。',
  },
  {
    id: 'blue-whale',
    name: '星海蓝鲸',
    englishName: 'Abyssal Blue Whale',
    kind: 'whale',
    rarity: '传说',
    points: 500,
    depthZone: '350m+ 鲛人星海圣殿',
    unlockAtQuietSec: 1500,
    baseCount: 1,
    primaryColor: '#38bdf8',
    secondaryColor: '#0c4a6e',
    accentColor: '#bae6fd',
    baseSize: 70,
    speed: 0.44,
    layer: 'bg',
    schooling: false,
    spineSegments: 14,
    description: '伴随星尘浮游生物巡游整片蓝洞的传说巨兽，象征极致专注的最高嘉奖。',
  },
];

export const DEFAULT_UNLOCKED_FISH_IDS = FISH_SPECIES.filter(
  (item) => item.unlockAtQuietSec === 0,
).map((item) => item.id);

export function getSpeciesById(id: string): FishSpecies | undefined {
  return FISH_SPECIES.find((item) => item.id === id);
}

export const AQUARIUM_SPAWN_INTERVAL_SEC = 30;
export const AQUARIUM_MIN_SPAWN_INTERVAL_SEC = 5;
export const AQUARIUM_MAX_SPAWN_INTERVAL_SEC = 300;
export const AQUARIUM_DEFAULT_NOISE_FLEE_COUNT = 1;
export const AQUARIUM_MIN_NOISE_FLEE_COUNT = 1;
export const AQUARIUM_MAX_NOISE_FLEE_COUNT = 10;
export const AQUARIUM_MAX_FISH = 60;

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

/**
 * Curated shallow starter school matched to the current aquarium level so a fresh tank
 * feels inviting without spoiling high-level legendary species at Lv.1.
 */
export function createInitialAquariumSpecies(level = 1): FishSpecies[] {
  const clamped = Math.max(1, Math.min(AQUARIUM_LEVELS.length, Math.round(level)));
  const idsByLevel: Record<number, string[]> = {
    1: ['neon-tetra', 'neon-tetra', 'clownfish'],
    2: ['neon-tetra', 'clownfish', 'blue-tang', 'golden-koi'],
    3: ['neon-tetra', 'clownfish', 'blue-tang', 'angel-fish', 'moon-jelly'],
    4: ['neon-tetra', 'blue-tang', 'angel-fish', 'moon-jelly', 'pearl-turtle'],
    5: ['neon-tetra', 'angel-fish', 'moon-jelly', 'lion-fish', 'pearl-turtle', 'manta-ray'],
    6: ['neon-tetra', 'angel-fish', 'moon-jelly', 'ribbon-eel', 'pearl-turtle', 'blue-whale'],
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
  const counts = new Map<string, number>();
  for (const id of presentSpeciesIds) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const eligible = FISH_SPECIES.filter((sp) => {
    const count = counts.get(sp.id) ?? 0;
    if (sp.layer === 'bg' && count >= GIANT_SPECIES_MAX) return false;
    return true;
  });
  const pool = eligible.length > 0 ? eligible : FISH_SPECIES;

  const weights = getRarityProbabilitiesForLevel(level);

  // Filter rarity buckets to those that have at least one eligible species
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

  // Within the rolled rarity tier, gently favor species not currently in the tank
  // so players discover all 16 species while still forming natural schools.
  const weightedSpecies = chosenSpeciesList.map((sp) => ({
    sp,
    w: (counts.get(sp.id) ?? 0) === 0 ? 1.35 : 1.0,
  }));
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
 * Computes a responsive fish fleeing plan from live classroom audio.
 * Strictly honors the user's configured `configuredFleeCount` per noise trigger,
 * while adjusting repeat cooldown smoothly based on noise severity.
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
    baselineDb,
    warningDb,
    breachDb,
    dbAboveAmbient,
    dbSpikeDelta,
    status,
    sensitivityOffsetDb = 0,
    configuredFleeCount = AQUARIUM_DEFAULT_NOISE_FLEE_COUNT,
  } = params;

  const fleeCount = clampNoiseFleeCount(configuredFleeCount);
  const adjDb = liveDb - sensitivityOffsetDb;
  const adjAbove = dbAboveAmbient - sensitivityOffsetDb;
  const adjSpike = dbSpikeDelta - sensitivityOffsetDb * 0.5;

  // Tier 3: Loud noise / shouting / clapping -> immediate burst trigger with shortest cooldown
  if (
    status === 'breach' ||
    adjDb >= breachDb ||
    adjAbove >= 17 ||
    adjSpike >= 9.5
  ) {
    return { fleeCount, cooldownSec: 0.8, severity: 'burst' };
  }

  // Tier 2: Clear talking / elevated noise -> strong trigger
  if (
    status === 'grace-buffer' ||
    adjDb >= warningDb ||
    adjAbove >= 10.5 ||
    adjSpike >= 6.8
  ) {
    return { fleeCount, cooldownSec: 1.15, severity: 'strong' };
  }

  // Tier 1: Noticeable talking / tapping above quiet room -> mild trigger
  const mildThreshold = Math.min(warningDb - 3, baselineDb + 6);
  if (
    status === 'warning' ||
    adjDb >= mildThreshold ||
    adjAbove >= 5.5 ||
    adjSpike >= 4.5
  ) {
    return { fleeCount, cooldownSec: 1.5, severity: 'mild' };
  }

  return null;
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
  const { liveDb, warningDb, breachDb, dbSpikeDelta, status } = params;
  if (status === 'breach' || liveDb >= breachDb || dbSpikeDelta >= 10) {
    return 1.35;
  }
  if (
    status === 'grace-buffer' ||
    status === 'warning' ||
    liveDb >= warningDb ||
    dbSpikeDelta >= 6.5
  ) {
    return 2.4;
  }
  return null;
}

/**
 * Computes real-time acoustic scare intensity in [0, 1] from live decibels,
 * sudden attack spikes (claps/knocks), and QuietEngine breach status.
 */
export function computeAcousticScareTarget(params: {
  liveDb: number;
  warningDb: number;
  breachDb: number;
  dbSpikeDelta: number;
  status: string;
}): number {
  const { liveDb, warningDb, breachDb, dbSpikeDelta, status } = params;
  if (status === 'breach') return 1;
  let level = 0;
  if (status === 'grace-buffer') level = Math.max(level, 0.72);
  if (status === 'warning') level = Math.max(level, 0.34);

  const span = Math.max(4, breachDb - warningDb);
  if (liveDb >= breachDb) {
    level = Math.max(level, Math.min(1, 0.85 + (liveDb - breachDb) / 14));
  } else if (liveDb >= warningDb - 2) {
    const ratio = (liveDb - (warningDb - 2)) / (span + 2);
    level = Math.max(level, ratio * 0.76);
  }

  if (dbSpikeDelta >= 9) {
    level = Math.max(level, Math.min(1, 0.78 + (dbSpikeDelta - 9) * 0.04));
  } else if (dbSpikeDelta >= 5) {
    level = Math.max(level, 0.35 + (dbSpikeDelta - 5) * 0.1);
  }

  return Math.max(0, Math.min(1, level));
}

/**
 * Quiet growth multiplier: fish grow subtly larger as focus session quiet time increases.
 */
export function computeFishGrowthScale(quietSeconds: number): number {
  const normalized = Math.min(1, Math.max(0, quietSeconds / 1500));
  return 0.92 + normalized * 0.28;
}
