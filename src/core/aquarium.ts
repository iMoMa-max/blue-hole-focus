export type FishRarity = '基础' | '精良' | '稀有' | '史诗' | '传说';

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

export const FISH_SPECIES: FishSpecies[] = [
  {
    id: 'neon-tetra',
    name: '蓝霓虹灯鱼',
    englishName: 'Neon Tetra',
    kind: 'neon-tetra',
    rarity: '基础',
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
    description: '温柔守护海葵与珊瑚礁，遇喧哗会迅猛钻入礁石洞穴。',
  },
  {
    id: 'golden-koi',
    name: '鸿运锦鲤',
    englishName: 'Kohaku Koi',
    kind: 'koi',
    rarity: '精良',
    unlockAtQuietSec: 60,
    baseCount: 3,
    primaryColor: '#fffbeb',
    secondaryColor: '#f97316',
    accentColor: '#ef4444',
    baseSize: 31,
    speed: 0.84,
    layer: 'mid',
    schooling: true,
    spineSegments: 11,
    description: '保持安静满 1 分钟解锁，丝绸般柔韧摆尾的红白祥瑞锦鲤。',
  },
  {
    id: 'moon-jelly',
    name: '幻彩荧光水母',
    englishName: 'Bioluminescent Jelly',
    kind: 'jellyfish',
    rarity: '稀有',
    unlockAtQuietSec: 180,
    baseCount: 3,
    primaryColor: '#c084fc',
    secondaryColor: '#38bdf8',
    accentColor: '#f5d0fe',
    baseSize: 29,
    speed: 0.44,
    layer: 'mid',
    schooling: false,
    spineSegments: 6,
    description: '保持安静满 3 分钟解锁，拖曳发光流苏触手随水流优雅脉动。',
  },
  {
    id: 'angel-fish',
    name: '皇冠神仙鱼',
    englishName: 'Emperor Angelfish',
    kind: 'angelfish',
    rarity: '稀有',
    unlockAtQuietSec: 360,
    baseCount: 2,
    primaryColor: '#facc15',
    secondaryColor: '#0f172a',
    accentColor: '#38bdf8',
    baseSize: 30,
    speed: 0.74,
    layer: 'mid',
    schooling: false,
    spineSegments: 8,
    description: '保持安静满 6 分钟解锁，飘逸长鳍划出金色流光的礁海贵族。',
  },
  {
    id: 'blue-tang',
    name: '宝蓝倒吊鱼',
    englishName: 'Regal Blue Tang',
    kind: 'blue-tang',
    rarity: '精良',
    unlockAtQuietSec: 420,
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
    unlockAtQuietSec: 480,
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
    id: 'sea-horse',
    name: '霓虹珊瑚海马',
    englishName: 'Luminous Seahorse',
    kind: 'seahorse',
    rarity: '稀有',
    unlockAtQuietSec: 540,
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
    id: 'pearl-turtle',
    name: '珍珠绿海龟',
    englishName: 'Emerald Sea Turtle',
    kind: 'turtle',
    rarity: '史诗',
    unlockAtQuietSec: 600,
    baseCount: 2,
    primaryColor: '#34d399',
    secondaryColor: '#065f46',
    accentColor: '#a7f3d0',
    baseSize: 36,
    speed: 0.56,
    layer: 'mid',
    schooling: false,
    spineSegments: 7,
    description: '保持安静满 10 分钟解锁，优雅划动双鳍漫游珊瑚峡谷。',
  },
  {
    id: 'halfmoon-betta',
    name: '幻羽半月斗鱼',
    englishName: 'Halfmoon Betta',
    kind: 'betta',
    rarity: '稀有',
    unlockAtQuietSec: 720,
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
    id: 'moorish-idol',
    name: '丝带角蝶镰鱼',
    englishName: 'Moorish Idol',
    kind: 'moorish-idol',
    rarity: '稀有',
    unlockAtQuietSec: 840,
    baseCount: 2,
    primaryColor: '#f8fafc',
    secondaryColor: '#0f172a',
    accentColor: '#facc15',
    baseSize: 27,
    speed: 0.86,
    layer: 'mid',
    schooling: true,
    spineSegments: 8,
    description: '飘逸的丝带状长背鳍随泳姿婉转摆动，堪称礁区视觉焦点。',
  },
  {
    id: 'lion-fish',
    name: '焰羽狮子鱼',
    englishName: 'Red Lionfish',
    kind: 'lionfish',
    rarity: '史诗',
    unlockAtQuietSec: 960,
    baseCount: 1,
    primaryColor: '#f43f5e',
    secondaryColor: '#fff1f2',
    accentColor: '#fbbf24',
    baseSize: 33,
    speed: 0.58,
    layer: 'mid',
    schooling: false,
    spineSegments: 9,
    description: '展开绚丽如皇冠的斑马纹棘鳍，从容巡视深海领地。',
  },
  {
    id: 'ribbon-eel',
    name: '幽蓝丝带鳗',
    englishName: 'Blue Ribbon Eel',
    kind: 'ribbon-eel',
    rarity: '史诗',
    unlockAtQuietSec: 1080,
    baseCount: 1,
    primaryColor: '#0ea5e9',
    secondaryColor: '#1d4ed8',
    accentColor: '#facc15',
    baseSize: 24,
    speed: 0.94,
    layer: 'mid',
    schooling: false,
    spineSegments: 18,
    description: '18 节柔韧脊柱如液态霓虹缎带般在深海中蜿蜒穿梭。',
  },
  {
    id: 'manta-ray',
    name: '深海守护蝠鲼',
    englishName: 'Giant Manta Ray',
    kind: 'manta',
    rarity: '传说',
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
    description: '保持安静满 20 分钟解锁，展翼滑翔于丁达尔光束间的深海之翼。',
  },
  {
    id: 'hammerhead',
    name: '银翼双髻鲨',
    englishName: 'Scalloped Hammerhead',
    kind: 'shark',
    rarity: '传说',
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
    description: '保持安静满 25 分钟解锁，伴随星尘浮游生物巡游整片深海的温柔巨兽。',
  },
];

export const DEFAULT_UNLOCKED_FISH_IDS = FISH_SPECIES.filter(
  (item) => item.unlockAtQuietSec === 0,
).map((item) => item.id);

export function getSpeciesById(id: string): FishSpecies | undefined {
  return FISH_SPECIES.find((item) => item.id === id);
}

export const AQUARIUM_SPAWN_INTERVAL_SEC = 30;
export const AQUARIUM_MAX_FISH = 60;

const GIANT_SPECIES_MAX = 2;

const INITIAL_TANK_IDS = [
  'neon-tetra',
  'neon-tetra',
  'clownfish',
  'golden-koi',
  'moon-jelly',
  'angel-fish',
  'blue-tang',
  'puffer-fish',
  'pearl-turtle',
  'halfmoon-betta',
  'ribbon-eel',
] as const;

/** Curated starter ecosystem (11 fish across 10 diverse species) so the tank looks vibrant on launch. */
export function createInitialAquariumSpecies(): FishSpecies[] {
  const list: FishSpecies[] = [];
  for (const id of INITIAL_TANK_IDS) {
    const sp = getSpeciesById(id);
    if (sp) list.push(sp);
  }
  return list;
}

/**
 * Picks the next fish species to swim into the tank every 30s.
 * Intentionally mixes same-species additions (forming natural schools) and
 * different-species arrivals from all 16 marine species.
 */
export function pickNextSpawnSpecies(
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
  const presentPool = pool.filter((sp) => (counts.get(sp.id) ?? 0) > 0);
  const absentPool = pool.filter((sp) => (counts.get(sp.id) ?? 0) === 0);

  // ~45% chance same species (grows schools), ~55% chance different/new species
  const wantSame = presentPool.length > 0 && (absentPool.length === 0 || randomFn() < 0.45);
  const targetPool = wantSame
    ? presentPool
    : absentPool.length > 0
      ? absentPool
      : pool;

  const idx = Math.min(targetPool.length - 1, Math.floor(randomFn() * targetPool.length));
  return targetPool[Math.max(0, idx)];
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
 * Computes a responsive multi-tier fish fleeing plan from live classroom audio.
 * Reacts to BOTH absolute thresholds (warningDb/breachDb) AND relative rise above
 * the room's own quiet ambient floor so loud noise reliably scatters multiple fish.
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
  } = params;

  const adjDb = liveDb - sensitivityOffsetDb;
  const adjAbove = dbAboveAmbient - sensitivityOffsetDb;
  const adjSpike = dbSpikeDelta - sensitivityOffsetDb * 0.5;

  // Tier 3: Loud noise / shouting / clapping -> immediate multi-fish scatter (3-5 fish!)
  if (
    status === 'breach' ||
    adjDb >= breachDb ||
    adjAbove >= 17 ||
    adjSpike >= 9.5
  ) {
    const excess = Math.max(0, adjDb - breachDb, adjAbove - 17);
    const fleeCount = Math.min(5, 3 + Math.floor(excess / 7));
    return { fleeCount, cooldownSec: 0.55, severity: 'burst' };
  }

  // Tier 2: Clear talking / elevated noise -> 2 fish bolt away rapidly
  if (
    status === 'grace-buffer' ||
    adjDb >= warningDb ||
    adjAbove >= 10.5 ||
    adjSpike >= 6.8
  ) {
    return { fleeCount: 2, cooldownSec: 0.75, severity: 'strong' };
  }

  // Tier 1: Noticeable talking / tapping above quiet room -> 1 fish startled away
  const mildThreshold = Math.min(warningDb - 3, baselineDb + 6);
  if (
    status === 'warning' ||
    adjDb >= mildThreshold ||
    adjAbove >= 5.5 ||
    adjSpike >= 4.5
  ) {
    return { fleeCount: 1, cooldownSec: 1.05, severity: 'mild' };
  }

  return null;
}

/**
 * Determines if live classroom sound should scare a fish away (decreasing fish count),
 * returning the cadence in seconds between successive fleeing fish, or null when quiet.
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

  // Sudden sharp noise impulse (e.g. clap or desk knock) immediately startles fish!
  if (dbSpikeDelta >= 9) {
    level = Math.max(level, Math.min(1, 0.78 + (dbSpikeDelta - 9) * 0.04));
  } else if (dbSpikeDelta >= 5) {
    level = Math.max(level, 0.35 + (dbSpikeDelta - 5) * 0.1);
  }

  return Math.max(0, Math.min(1, level));
}

/**
 * Returns species whose quiet-time milestone was crossed between two samples.
 */
export function findNewlyUnlocked(
  previousQuietSeconds: number,
  currentQuietSeconds: number,
  persistedUnlockedIds: string[],
): FishSpecies[] {
  const known = new Set([...DEFAULT_UNLOCKED_FISH_IDS, ...persistedUnlockedIds]);
  const previous = Math.max(0, Math.min(previousQuietSeconds, currentQuietSeconds));
  return FISH_SPECIES.filter(
    (species) =>
      !known.has(species.id) &&
      species.unlockAtQuietSec > previous &&
      species.unlockAtQuietSec <= currentQuietSeconds,
  );
}

export interface AquariumUnlockState {
  activeSpecies: FishSpecies[];
  newlyUnlocked: FishSpecies[];
  allUnlockedIds: string[];
  nextTarget: {
    species: FishSpecies;
    remainingSeconds: number;
    progress: number;
  } | null;
}

/**
 * Computes unlocked species for the current session plus persistent tank collection.
 */
export function evaluateAquariumUnlocks(
  sessionQuietSeconds: number,
  persistedUnlockedIds: string[],
): AquariumUnlockState {
  const collectionSet = new Set([
    ...DEFAULT_UNLOCKED_FISH_IDS,
    ...persistedUnlockedIds,
  ]);
  const persistedSet = new Set(collectionSet);
  const newlyUnlocked: FishSpecies[] = [];

  for (const species of FISH_SPECIES) {
    if (sessionQuietSeconds >= species.unlockAtQuietSec) {
      if (!persistedSet.has(species.id)) {
        newlyUnlocked.push(species);
      }
      persistedSet.add(species.id);
    }
  }

  const activeSpecies = FISH_SPECIES.filter((species) => collectionSet.has(species.id));
  const nextLocked = FISH_SPECIES.find((species) => !persistedSet.has(species.id)) ?? null;

  let nextTarget: AquariumUnlockState['nextTarget'] = null;
  if (nextLocked) {
    const prevThreshold = FISH_SPECIES.filter(
      (item) => item.unlockAtQuietSec < nextLocked.unlockAtQuietSec,
    ).reduce((max, item) => Math.max(max, item.unlockAtQuietSec), 0);
    const span = Math.max(1, nextLocked.unlockAtQuietSec - prevThreshold);
    const progress = Math.max(
      0,
      Math.min(1, (sessionQuietSeconds - prevThreshold) / span),
    );
    nextTarget = {
      species: nextLocked,
      remainingSeconds: Math.max(0, nextLocked.unlockAtQuietSec - sessionQuietSeconds),
      progress,
    };
  }

  return {
    activeSpecies,
    newlyUnlocked,
    allUnlockedIds: FISH_SPECIES.filter((s) => persistedSet.has(s.id)).map((s) => s.id),
    nextTarget,
  };
}

/**
 * Quiet growth multiplier: fish grow subtly larger as classroom quiet time increases.
 */
export function computeFishGrowthScale(quietSeconds: number): number {
  const normalized = Math.min(1, Math.max(0, quietSeconds / 1500));
  return 0.9 + normalized * 0.32;
}
