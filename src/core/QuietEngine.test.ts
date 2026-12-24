import { describe, expect, it, vi } from 'vitest';
import {
  AudioMonitor,
  computeCalibratedBaseline,
  computeCalibratedGainAndBaseline,
} from '../audio/AudioMonitor';
import {
  computeEnvironmentScale,
  sampleCanyonSafeBounds,
} from '../components/themes/blueHoleEnvironment';
import {
  drawArticulatedCreature,
  FishEntity,
  updateFishSpine,
} from '../components/themes/aquariumRenderer';
import {
  classifyAcousticSignature,
  computeSpectralStatsFromBands,
  createIdleTelemetry,
  extractWebAudioTelemetry,
  frequencyToNote,
} from './acoustics';
import {
  AQUARIUM_LEVELS,
  AQUARIUM_SPAWN_INTERVAL_SEC,
  clampNoiseFleeCount,
  clampSpawnIntervalSec,
  computeAcousticScareTarget,
  computeFishGrowthScale,
  computeNoiseFleeIntervalSec,
  computeNoiseFleePlan,
  computePointsAfterFlee,
  createInitialAquariumSpecies,
  FISH_RARITY_ORDER,
  FISH_SPECIES,
  getAquariumLevelProgress,
  getRarityProbabilitiesForLevel,
  getSpeciesMinLevel,
  getUnlockedSpeciesCountForLevel,
  pickSpawnSpeciesForLevel,
} from './aquarium';
import { buildSessionCsv } from './exporter';
import { FISH_WIKI_PROFILES, getFishWikiProfile, getWikipediaUrls } from './fishWiki';
import {
  appendSessionToHonor,
  createDefaultHonorProfile,
  exportArchivePayload,
  loadHonorProfile,
  loadSettings,
  parseArchivePayload,
  recordFishArrivalToHonor,
  recordFishCatalogToHonor,
  resetFishCatalogInHonor,
} from './storage';
import { formatDuration, QuietEngine } from './QuietEngine';
import { DEFAULT_SETTINGS, QuietSettings, SETTINGS_VERSION } from './types';

function makeSettings(overrides: Partial<QuietSettings> = {}): QuietSettings {
  return {
    ...DEFAULT_SETTINGS,
    baselineDb: 38,
    warningDb: 48,
    breachDb: 55,
    graceSeconds: 2.0,
    alertCooldownSeconds: 10,
    challengeDurationSeconds: 300,
    soundAlertMode: 'chime',
    ...overrides,
  };
}

describe('QuietEngine', () => {
  it('stays idle until started and ignores steps while paused', () => {
    const engine = new QuietEngine(makeSettings());
    const idleOutcome = engine.step(70, 1.0, 1000);
    expect(idleOutcome.snapshot.status).toBe('idle');
    expect(idleOutcome.snapshot.totalSeconds).toBe(0);

    engine.start(1000);
    const active = engine.step(40, 1.0, 2000);
    expect(active.snapshot.status).toBe('quiet');
    expect(active.snapshot.quietSeconds).toBeCloseTo(1.0);
  });

  it('filters brief spikes shorter than graceSeconds without breaking streak', () => {
    const engine = new QuietEngine(makeSettings({ graceSeconds: 2.0 }));
    engine.start(1000);

    // 5 seconds quiet
    for (let i = 0; i < 5; i += 1) {
      engine.step(38, 1.0, 2000 + i * 1000);
    }

    // 1.2s cough/book drop (> breachDb, < graceSeconds)
    const spike1 = engine.step(65, 0.6, 7000);
    const spike2 = engine.step(64, 0.6, 7600);
    expect(spike1.snapshot.status).toBe('grace-buffer');
    expect(spike2.snapshot.status).toBe('grace-buffer');
    expect(spike2.shouldPlayAlert).toBe(false);
    expect(spike2.snapshot.breachCount).toBe(0);

    // Returns to quiet
    const back = engine.step(39, 1.0, 8600);
    expect(back.snapshot.status).toBe('quiet');
    expect(back.snapshot.breachCount).toBe(0);
    expect(back.snapshot.currentStreakSeconds).toBeCloseTo(6.0);
  });

  it('triggers breach after sustained noise >= graceSeconds and enforces alert cooldown', () => {
    const engine = new QuietEngine(
      makeSettings({ graceSeconds: 1.5, alertCooldownSeconds: 10 }),
    );
    engine.start(1000);

    // 4s quiet streak
    for (let i = 0; i < 4; i += 1) {
      engine.step(36, 1.0, 2000 + i * 1000);
    }

    // Sustained loud noise across 2 seconds (1.0 + 1.0 >= 1.5)
    const buf = engine.step(62, 1.0, 6000);
    expect(buf.snapshot.status).toBe('grace-buffer');
    expect(buf.newBreachStarted).toBe(false);

    const breach = engine.step(63, 1.0, 7000);
    expect(breach.snapshot.status).toBe('breach');
    expect(breach.newBreachStarted).toBe(true);
    expect(breach.shouldPlayAlert).toBe(true);
    expect(breach.snapshot.breachCount).toBe(1);
    expect(breach.snapshot.currentStreakSeconds).toBe(0);
    expect(breach.snapshot.longestStreakSeconds).toBeCloseTo(4.0);

    // Recover hysteresis (needs >= 0.45s below breachDb)
    engine.step(40, 0.3, 7300);
    const recovered = engine.step(40, 0.3, 7600);
    expect(recovered.snapshot.status).toBe('quiet');

    // Immediate second breach within 10s cooldown -> breaches counted, alert suppressed
    engine.step(65, 1.0, 8600);
    const secondBreach = engine.step(65, 1.0, 9600);
    expect(secondBreach.snapshot.breachCount).toBe(2);
    expect(secondBreach.shouldPlayAlert).toBe(false);
  });

  it('signals challenge completion exactly once when totalSeconds reaches duration', () => {
    const engine = new QuietEngine(makeSettings({ challengeDurationSeconds: 3 }));
    engine.start(1000);

    expect(engine.step(35, 1.0, 2000).justCompletedChallenge).toBe(false);
    expect(engine.step(35, 1.0, 3000).justCompletedChallenge).toBe(false);

    const done = engine.step(35, 1.0, 4000);
    expect(done.justCompletedChallenge).toBe(true);
    expect(done.snapshot.challengeCompleted).toBe(true);
    expect(done.snapshot.challengeRemainingSeconds).toBe(0);

    const after = engine.step(35, 1.0, 5000);
    expect(after.justCompletedChallenge).toBe(false);
  });

  it('starts and restarts countdown challenges from the current session clock', () => {
    const engine = new QuietEngine(makeSettings({ challengeDurationSeconds: 300 }));
    engine.start(1000);
    for (let i = 0; i < 10; i += 1) {
      engine.step(35, 1.0, 2000 + i * 1000);
    }

    engine.beginChallenge(5);
    let snapshot = engine.getSnapshot();
    expect(snapshot.challengeRemainingSeconds).toBe(5);
    expect(snapshot.challengeElapsedSeconds).toBe(0);
    expect(snapshot.challengeCompleted).toBe(false);

    for (let i = 0; i < 3; i += 1) {
      engine.step(35, 1.0, 11000 + i * 1000);
    }
    snapshot = engine.getSnapshot();
    expect(snapshot.challengeRemainingSeconds).toBeCloseTo(2);
    expect(snapshot.challengeCompleted).toBe(false);

    engine.step(35, 1.0, 14000);
    const done = engine.step(35, 1.0, 15000);
    expect(done.justCompletedChallenge).toBe(true);
    expect(done.snapshot.challengeCompleted).toBe(true);

    engine.beginChallenge(0);
    snapshot = engine.getSnapshot();
    expect(snapshot.challengeRemainingSeconds).toBeNull();
    expect(snapshot.challengeCompleted).toBe(false);

    engine.beginChallenge(30);
    expect(engine.getSnapshot().challengeRemainingSeconds).toBe(30);
  });

  it('keeps one stable session id across reports and rotates it on reset', () => {
    const engine = new QuietEngine(makeSettings());
    engine.start(1000);
    engine.step(35, 1.0, 2000);

    const first = engine.buildSummary(3000);
    const second = engine.buildSummary(5000);
    expect(first.id).toBe(second.id);
    expect(first.id).toMatch(/^session-/);

    engine.reset();
    engine.start(6000);
    engine.step(35, 1.0, 7000);
    const next = engine.buildSummary(8000);
    expect(next.id).not.toBe(first.id);
  });
});

describe('Aquarium level system, rarity odds & noise rules', () => {
  it('assigns distinct, rarity-ordered points to all 100 species and auto-levels the aquarium', () => {
    expect(FISH_SPECIES.length).toBe(100);
    expect(new Set(FISH_SPECIES.map((s) => s.id)).size).toBe(FISH_SPECIES.length);
    expect(new Set(FISH_SPECIES.map((s) => s.name)).size).toBe(FISH_SPECIES.length);
    expect(new Set(FISH_SPECIES.map((s) => s.points)).size).toBe(FISH_SPECIES.length);
    expect(new Set(FISH_SPECIES.map((s) => s.kind)).size).toBe(32);

    // Every depth zone defined in AQUARIUM_LEVELS has curated species
    for (const lvl of AQUARIUM_LEVELS) {
      const zoneLabel = `${lvl.depthLabel} ${lvl.name}`;
      const countInZone = FISH_SPECIES.filter((s) => s.depthZone === zoneLabel).length;
      expect(countInZone).toBeGreaterThanOrEqual(10);
    }

    // Verify strictly increasing points across rarity tiers
    const maxOf = (rarity: (typeof FISH_RARITY_ORDER)[number]) =>
      Math.max(...FISH_SPECIES.filter((s) => s.rarity === rarity).map((s) => s.points));
    const minOf = (rarity: (typeof FISH_RARITY_ORDER)[number]) =>
      Math.min(...FISH_SPECIES.filter((s) => s.rarity === rarity).map((s) => s.points));

    expect(maxOf('基础')).toBeLessThan(minOf('精良'));
    expect(maxOf('精良')).toBeLessThan(minOf('稀有'));
    expect(maxOf('稀有')).toBeLessThan(minOf('史诗'));
    expect(maxOf('史诗')).toBeLessThan(minOf('传说'));

    // Automatic leveling across single-session per-round thresholds (0 / 150 / 500 / 1300 / 2800 / 5500)
    const lv1 = getAquariumLevelProgress(0);
    expect(lv1.current.level).toBe(1);
    expect(lv1.next?.level).toBe(2);
    expect(lv1.pointsRemaining).toBe(150);
    expect(lv1.progress).toBe(0);

    const lv2 = getAquariumLevelProgress(150);
    expect(lv2.current.level).toBe(2);
    expect(lv2.next?.level).toBe(3);

    const lv5 = getAquariumLevelProgress(2800);
    expect(lv5.current.level).toBe(5);
    expect(lv5.next?.level).toBe(6);

    const lv6 = getAquariumLevelProgress(5500);
    expect(lv6.current.level).toBe(6);
    expect(lv6.isMaxLevel).toBe(true);
    expect(lv6.progress).toBe(1);

    // Explicit unlocked pool size grows cleanly from 20 -> 100 across Lv.1-Lv.6
    expect(getUnlockedSpeciesCountForLevel(1)).toBe(20);
    expect(getUnlockedSpeciesCountForLevel(2)).toBe(38);
    expect(getUnlockedSpeciesCountForLevel(3)).toBe(56);
    expect(getUnlockedSpeciesCountForLevel(4)).toBe(72);
    expect(getUnlockedSpeciesCountForLevel(5)).toBe(87);
    expect(getUnlockedSpeciesCountForLevel(6)).toBe(100);

    expect(computeFishGrowthScale(0)).toBeCloseTo(0.92);
    expect(computeFishGrowthScale(1500)).toBeCloseTo(1.2);
  });

  it('enforces depth-gated tiers and keeps epic/legendary genuinely scarce', () => {
    let prevRarePlus = -1;
    let prevEpicPlus = -1;
    let prevLegendary = -1;
    let prevBasic = 101;

    for (const lvl of AQUARIUM_LEVELS) {
      const probs = getRarityProbabilitiesForLevel(lvl.level);
      const sum = FISH_RARITY_ORDER.reduce((acc, r) => acc + probs[r], 0);
      expect(sum).toBeCloseTo(100, 5);

      const rarePlus = probs['稀有'] + probs['史诗'] + probs['传说'];
      const epicPlus = probs['史诗'] + probs['传说'];
      expect(rarePlus).toBeGreaterThan(prevRarePlus);
      expect(epicPlus).toBeGreaterThanOrEqual(prevEpicPlus);
      expect(probs['传说']).toBeGreaterThanOrEqual(prevLegendary);
      expect(probs['基础']).toBeLessThan(prevBasic);

      prevRarePlus = rarePlus;
      prevEpicPlus = epicPlus;
      prevLegendary = probs['传说'];
      prevBasic = probs['基础'];
    }

    // Explicit tier locks & genuine scarcity caps
    expect(getRarityProbabilitiesForLevel(1)['稀有']).toBe(0);
    expect(getRarityProbabilitiesForLevel(2)['史诗']).toBe(0);
    expect(getRarityProbabilitiesForLevel(3)['史诗']).toBeGreaterThan(0);
    expect(getRarityProbabilitiesForLevel(4)['传说']).toBe(0);
    expect(getRarityProbabilitiesForLevel(5)['传说']).toBe(1);
    expect(getRarityProbabilitiesForLevel(6)['史诗']).toBe(10);
    expect(getRarityProbabilitiesForLevel(6)['传说']).toBe(3);

    // Deterministic seeded LCG check across 2000 draws per level
    const makeRng = (seed: number) => {
      let s = seed;
      return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 0x100000000;
      };
    };

    const simulateLevel = (level: number) => {
      const rng = makeRng(100 + level);
      let totalPts = 0;
      let rarePlusCount = 0;
      let epicCount = 0;
      let legendaryCount = 0;
      const draws = 2000;
      for (let i = 0; i < draws; i += 1) {
        const sp = pickSpawnSpeciesForLevel(level, ['neon-tetra'], rng);
        // Never spawns species deeper than current level!
        expect(getSpeciesMinLevel(sp)).toBeLessThanOrEqual(level);
        totalPts += sp.points;
        if (sp.rarity === '稀有' || sp.rarity === '史诗' || sp.rarity === '传说') {
          rarePlusCount += 1;
        }
        if (sp.rarity === '史诗') epicCount += 1;
        if (sp.rarity === '传说') legendaryCount += 1;
      }
      return {
        avgPts: totalPts / draws,
        rareRate: rarePlusCount / draws,
        epicRate: epicCount / draws,
        legendaryRate: legendaryCount / draws,
      };
    };

    const s1 = simulateLevel(1);
    const s2 = simulateLevel(2);
    const s4 = simulateLevel(4);
    const s5 = simulateLevel(5);
    const s6 = simulateLevel(6);

    expect(s1.rareRate).toBe(0);
    expect(s2.epicRate).toBe(0);
    expect(s4.legendaryRate).toBe(0);
    expect(s5.legendaryRate).toBeGreaterThan(0);
    expect(s5.legendaryRate).toBeLessThan(0.025);
    expect(s6.epicRate).toBeGreaterThan(0.06);
    expect(s6.epicRate).toBeLessThan(0.15);
    expect(s6.legendaryRate).toBeGreaterThan(0.015);
    expect(s6.legendaryRate).toBeLessThan(0.055);
    expect(s6.avgPts).toBeGreaterThan(s1.avgPts * 5);
  });

  it('tracks per-round level-up separately from persistent Marinca catalog and resets catalog cleanly to 0', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    });
    try {
      let honor = createDefaultHonorProfile();
      expect(honor.unlockedFishIds).toEqual([]);
      expect(honor.aquariumPoints).toBe(0);

      const angel = FISH_SPECIES.find((s) => s.id === 'angel-fish')!; // rare fish (+140 pts)
      const outcome = recordFishArrivalToHonor(honor, angel, ['neon-tetra', 'angel-fish'], 100);
      expect(outcome.leveledUp).toBe(true);
      expect(outcome.previousLevel).toBe(1);
      expect(outcome.newLevel).toBe(2);
      expect(outcome.isNewSpecies).toBe(true);
      expect(outcome.updated.aquariumPoints).toBe(100 + angel.points);
      expect(outcome.updated.fishCatchCounts['angel-fish']).toBe(1);
      expect(outcome.updated.unlockedFishIds).toEqual(['angel-fish']);

      // Reloading a new round resets aquariumPoints to 0 while keeping Marinca catalog!
      const reloaded = loadHonorProfile();
      expect(reloaded.aquariumPoints).toBe(0);
      expect(reloaded.unlockedFishIds).toEqual(['angel-fish']);
      expect(reloaded.fishCatchCounts['angel-fish']).toBe(1);

      // Discovering another species persists in catalog
      const koi = FISH_SPECIES.find((s) => s.id === 'golden-koi')!;
      const cat2 = recordFishCatalogToHonor(reloaded, koi);
      expect(cat2.isNewSpecies).toBe(true);
      expect(cat2.updated.unlockedFishIds).toContain('golden-koi');

      // Explicit catalog reset clears all collected species back to 0/100
      honor = resetFishCatalogInHonor(cat2.updated);
      expect(honor.unlockedFishIds).toEqual([]);
      expect(honor.fishCatchCounts).toEqual({});
      expect(loadHonorProfile().unlockedFishIds).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('deducts points and downgrades level cleanly when fish are scared away', () => {
    const clown = FISH_SPECIES.find((s) => s.id === 'clownfish')!; // 15 pts
    const angel = FISH_SPECIES.find((s) => s.id === 'angel-fish')!; // 150 pts

    // 200 pts (Lv.2) - 15 pts -> 185 pts (still Lv.2)
    const mild = computePointsAfterFlee(200, [clown]);
    expect(mild.nextPoints).toBe(185);
    expect(mild.deductedPoints).toBe(15);
    expect(mild.actualLostPoints).toBe(15);
    expect(mild.previousLevel).toBe(2);
    expect(mild.newLevel).toBe(2);
    expect(mild.leveledDown).toBe(false);

    // 185 pts (Lv.2) - 150 pts -> 35 pts (drops back to Lv.1)
    const drop = computePointsAfterFlee(185, [angel]);
    expect(drop.nextPoints).toBe(35);
    expect(drop.actualLostPoints).toBe(150);
    expect(drop.previousLevel).toBe(2);
    expect(drop.newLevel).toBe(1);
    expect(drop.leveledDown).toBe(true);

    // Floor at 0 (never negative)
    const floor = computePointsAfterFlee(10, [clown, angel]);
    expect(floor.nextPoints).toBe(0);
    expect(floor.deductedPoints).toBe(165);
    expect(floor.actualLostPoints).toBe(10);
  });

  it('provides complete Wikipedia encyclopedia profiles & reality labels for all 100 species', () => {
    expect(Object.keys(FISH_WIKI_PROFILES)).toHaveLength(100);
    let realMarine = 0;
    let realFreshwater = 0;
    let extinctPrehistoric = 0;
    let fictional = 0;

    for (const sp of FISH_SPECIES) {
      const profile = getFishWikiProfile(sp.id);
      expect(profile, `Missing wiki profile for ${sp.id}`).not.toBeNull();
      if (!profile) continue;
      expect(profile.scientificName.length).toBeGreaterThan(2);
      expect(profile.taxonomy.length).toBeGreaterThan(2);
      expect(profile.realityNote.length).toBeGreaterThan(5);
      expect(profile.habitat.length).toBeGreaterThan(3);
      expect(profile.sizeRange.length).toBeGreaterThan(2);
      expect(profile.diet.length).toBeGreaterThan(2);
      expect(profile.conservation.length).toBeGreaterThan(2);
      expect(profile.wikiSummary.length).toBeGreaterThan(20);
      expect(profile.funFact.length).toBeGreaterThan(10);

      const urls = getWikipediaUrls(profile);
      expect(urls.zh).toMatch(/^https:\/\/zh\.wikipedia\.org\/wiki\//);
      expect(urls.en).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\//);

      if (profile.realityStatus === 'real-marine') realMarine += 1;
      else if (profile.realityStatus === 'real-freshwater') realFreshwater += 1;
      else if (profile.realityStatus === 'extinct-prehistoric') extinctPrehistoric += 1;
      else if (profile.realityStatus === 'fictional') fictional += 1;
    }

    expect(realMarine).toBe(93);
    expect(realFreshwater).toBe(5);
    expect(extinctPrehistoric).toBe(2);
    expect(fictional).toBe(0);
    expect(getFishWikiProfile('anomalocaris')?.realityStatus).toBe('extinct-prehistoric');
    expect(getFishWikiProfile('dunkleosteus')?.realityStatus).toBe('extinct-prehistoric');
  });

  it('strictly aligns acoustic scare target with unified warningDb and breachDb thresholds', () => {
    // Calm ambient (< warningDb) -> zero scare even with small spikes
    expect(
      computeAcousticScareTarget({
        liveDb: 35,
        warningDb: 45,
        breachDb: 54,
        dbSpikeDelta: 0.5,
        status: 'idle',
      }),
    ).toBe(0);

    // Raised thresholds (85 / 92 dB) -> 60 dB must produce ZERO scare!
    expect(
      computeAcousticScareTarget({
        liveDb: 60,
        warningDb: 85,
        breachDb: 92,
        dbSpikeDelta: 15,
        status: 'quiet',
      }),
    ).toBe(0);

    // Warning range (between warningDb and breachDb) -> moderate alert [0.25, 0.7]
    const warnScare = computeAcousticScareTarget({
      liveDb: 49,
      warningDb: 45,
      breachDb: 54,
      dbSpikeDelta: 4,
      status: 'warning',
    });
    expect(warnScare).toBeGreaterThanOrEqual(0.25);
    expect(warnScare).toBeLessThanOrEqual(0.7);

    // Above breachDb -> high panic scare (>= 0.85)
    expect(
      computeAcousticScareTarget({
        liveDb: 62,
        warningDb: 45,
        breachDb: 54,
        dbSpikeDelta: 0,
        status: 'breach',
      }),
    ).toBe(1);
  });

  it('clamps configurable spawn interval and noise flee count (1–20, default 10) and seeds level-matched starters', () => {
    expect(AQUARIUM_SPAWN_INTERVAL_SEC).toBe(30);
    expect(clampSpawnIntervalSec(2)).toBe(5);
    expect(clampSpawnIntervalSec(45)).toBe(45);
    expect(clampSpawnIntervalSec(999)).toBe(300);

    expect(clampNoiseFleeCount(0)).toBe(1);
    expect(clampNoiseFleeCount(10)).toBe(10);
    expect(clampNoiseFleeCount(18)).toBe(18);
    expect(clampNoiseFleeCount(99)).toBe(20);

    const startersLv1 = createInitialAquariumSpecies(1);
    expect(startersLv1.length).toBeGreaterThanOrEqual(3);
    expect(startersLv1.every((s) => s.rarity === '基础')).toBe(true);

    // Below breachDb -> null (no fish leaves)
    expect(
      computeNoiseFleeIntervalSec({
        liveDb: 48,
        warningDb: 44,
        breachDb: 52,
        dbSpikeDelta: 4,
        status: 'warning',
      }),
    ).toBeNull();

    // At breachDb -> fish flees every 1.6s
    expect(
      computeNoiseFleeIntervalSec({
        liveDb: 54,
        warningDb: 44,
        breachDb: 52,
        dbSpikeDelta: 1,
        status: 'grace-buffer',
      }),
    ).toBe(1.6);

    // Loud noise well above breachDb -> rapid departure (1.2s)
    expect(
      computeNoiseFleeIntervalSec({
        liveDb: 64,
        warningDb: 44,
        breachDb: 52,
        dbSpikeDelta: 12,
        status: 'breach',
      }),
    ).toBe(1.2);
  });

  it('strictly obeys breachDb threshold and configured flee count (1–20) without phantom 50–60 dB scares', () => {
    // High thresholds (88 / 96 dB): 60 dB noise MUST NOT scare fish away!
    expect(
      computeNoiseFleePlan({
        liveDb: 60,
        baselineDb: 36,
        warningDb: 88,
        breachDb: 96,
        dbAboveAmbient: 24,
        dbSpikeDelta: 18,
        status: 'quiet',
        configuredFleeCount: 10,
      }),
    ).toBeNull();

    // Warning range (50 dB with warning=48, breach=56) -> pauses quiet time, does NOT scare fish away
    expect(
      computeNoiseFleePlan({
        liveDb: 50,
        baselineDb: 36,
        warningDb: 48,
        breachDb: 56,
        dbAboveAmbient: 14,
        dbSpikeDelta: 6,
        status: 'warning',
        configuredFleeCount: 10,
      }),
    ).toBeNull();

    // Just over breachDb (57 dB >= 56 dB) -> mild flee honoring configured count = 10
    expect(
      computeNoiseFleePlan({
        liveDb: 57,
        baselineDb: 36,
        warningDb: 48,
        breachDb: 56,
        dbAboveAmbient: 21,
        dbSpikeDelta: 5,
        status: 'grace-buffer',
        configuredFleeCount: 10,
      }),
    ).toEqual({ fleeCount: 10, cooldownSec: 1.5, severity: 'mild' });

    // Clearly over breachDb (+7 dB over 56) -> strong flee honoring configured count = 15
    expect(
      computeNoiseFleePlan({
        liveDb: 63,
        baselineDb: 36,
        warningDb: 48,
        breachDb: 56,
        dbAboveAmbient: 27,
        dbSpikeDelta: 8,
        status: 'breach',
        configuredFleeCount: 15,
      }),
    ).toEqual({ fleeCount: 15, cooldownSec: 1.2, severity: 'strong' });

    // Very loud noise (+14 dB over 56) -> burst flee honoring max count = 20
    expect(
      computeNoiseFleePlan({
        liveDb: 70,
        baselineDb: 36,
        warningDb: 48,
        breachDb: 56,
        dbAboveAmbient: 34,
        dbSpikeDelta: 10,
        status: 'breach',
        configuredFleeCount: 20,
      }),
    ).toEqual({ fleeCount: 20, cooldownSec: 0.9, severity: 'burst' });
  });

  it('keeps side-view fish spines poised and bounded across high-refresh frames and direction turns', () => {
    const clown = FISH_SPECIES.find((s) => s.kind === 'clownfish')!;
    const eel = FISH_SPECIES.find((s) => s.kind === 'ribbon-eel')!;
    const segSpacing = 6;

    const makeEntity = (species: typeof clown): FishEntity => ({
      uid: `test-${species.id}`,
      species,
      x: 300,
      y: 220,
      vx: 32,
      vy: 2,
      facing: 1,
      turnScale: 1,
      pitch: 0.04,
      phase: 0,
      hideCornerX: 0.1,
      hideCornerY: 0.8,
      scaredLevel: 0,
      panicTimer: 0,
      sizeJitter: 1,
      depth: 0.8,
      spine: [],
    });

    const fish = makeEntity(clown);
    // Simulate 120 frames on a 120Hz display: vertical spine offset must stay subtle & never compound
    for (let frame = 0; frame < 120; frame += 1) {
      fish.phase += (1 / 120) * 3.0;
      updateFishSpine(fish, segSpacing, 0.85, 0.62, 1 / 120);
      const maxVert = Math.max(...fish.spine.map((pt) => Math.abs(pt.y - fish.y)));
      expect(maxVert).toBeLessThan(segSpacing * 0.45);
      // Tail strictly stays behind head when facing right
      expect(fish.spine[fish.spine.length - 1].x).toBeLessThan(fish.x);
    }

    // Smooth turn to facing left: tail immediately aligns behind head on the right with zero folding
    fish.facing = -1;
    fish.turnScale = -0.2;
    updateFishSpine(fish, segSpacing, 0.85, 0.62, 1 / 120);
    expect(fish.spine[fish.spine.length - 1].x).toBeGreaterThan(fish.x);
    for (let i = 1; i < fish.spine.length; i += 1) {
      expect(fish.spine[i].x).toBeGreaterThan(fish.spine[i - 1].x);
    }

    // Ribbon eel undulation stays graceful & strictly bounded
    const ribbon = makeEntity(eel);
    for (let frame = 0; frame < 120; frame += 1) {
      ribbon.phase += (1 / 120) * 3.0;
      updateFishSpine(ribbon, segSpacing, 2.1, 0.52, 1 / 120);
      const maxVert = Math.max(...ribbon.spine.map((pt) => Math.abs(pt.y - ribbon.y)));
      expect(maxVert).toBeLessThan(segSpacing * 1.25);
    }

    // Smoke-test spine generation AND strict Canvas2D rendering for all 100 marine species
    const assertFiniteArgs = (label: string, spId: string, args: number[]) => {
      for (const val of args) {
        if (!Number.isFinite(val)) {
          throw new Error(`Non-finite value (${val}) in ${label} for species ${spId}`);
        }
      }
    };

    for (const sp of FISH_SPECIES) {
      let saveDepth = 0;
      const mockGrad = {
        addColorStop: (stop: number) => {
          assertFiniteArgs('addColorStop', sp.id, [stop]);
        },
      };
      const mockCtx = {
        globalAlpha: 1,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        shadowColor: '',
        shadowBlur: 0,
        save: () => {
          saveDepth += 1;
        },
        restore: () => {
          saveDepth -= 1;
        },
        translate: (x: number, y: number) => assertFiniteArgs('translate', sp.id, [x, y]),
        scale: (x: number, y: number) => assertFiniteArgs('scale', sp.id, [x, y]),
        rotate: (a: number) => assertFiniteArgs('rotate', sp.id, [a]),
        beginPath: () => {},
        closePath: () => {},
        clip: () => {},
        fill: () => {},
        stroke: () => {},
        moveTo: (x: number, y: number) => assertFiniteArgs('moveTo', sp.id, [x, y]),
        lineTo: (x: number, y: number) => assertFiniteArgs('lineTo', sp.id, [x, y]),
        quadraticCurveTo: (a: number, b: number, c: number, d: number) =>
          assertFiniteArgs('quadraticCurveTo', sp.id, [a, b, c, d]),
        bezierCurveTo: (a: number, b: number, c: number, d: number, e: number, f: number) =>
          assertFiniteArgs('bezierCurveTo', sp.id, [a, b, c, d, e, f]),
        arc: (x: number, y: number, r: number, s: number, e: number) => {
          assertFiniteArgs('arc', sp.id, [x, y, r, s, e]);
          expect(r, `arc radius for ${sp.id}`).toBeGreaterThanOrEqual(0);
        },
        ellipse: (x: number, y: number, rx: number, ry: number, rot: number, s: number, e: number) => {
          assertFiniteArgs('ellipse', sp.id, [x, y, rx, ry, rot, s, e]);
          expect(rx, `ellipse rx for ${sp.id}`).toBeGreaterThanOrEqual(0);
          expect(ry, `ellipse ry for ${sp.id}`).toBeGreaterThanOrEqual(0);
        },
        roundRect: (x: number, y: number, w: number, h: number) =>
          assertFiniteArgs('roundRect', sp.id, [x, y, w, h]),
        createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
          assertFiniteArgs('createLinearGradient', sp.id, [x0, y0, x1, y1]);
          return mockGrad;
        },
        createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
          assertFiniteArgs('createRadialGradient', sp.id, [x0, y0, r0, x1, y1, r1]);
          expect(r0, `radial r0 for ${sp.id}`).toBeGreaterThanOrEqual(0);
          expect(r1, `radial r1 for ${sp.id}`).toBeGreaterThanOrEqual(0);
          return mockGrad;
        },
      } as unknown as CanvasRenderingContext2D;

      for (const [facing, scared] of [
        [1, 0],
        [-1, 0.85],
      ] as const) {
        const ent = makeEntity(sp);
        ent.facing = facing;
        ent.turnScale = facing * 0.85;
        ent.scaredLevel = scared;
        updateFishSpine(ent, segSpacing, 1.0, 0.6, 1 / 60);
        expect(ent.spine.length).toBe(Math.max(4, sp.spineSegments));
        drawArticulatedCreature(mockCtx, ent, 1, 1.5, 1);
        expect(saveDepth, `balanced save/restore for ${sp.id}`).toBe(0);
      }
    }
  });
});

describe('CSV exporter & formatting', () => {
  it('formats durations and escapes CSV fields with UTF-8 BOM', () => {
    expect(formatDuration(65)).toBe('01:05');
    expect(formatDuration(3661)).toBe('01:01:01');

    const engine = new QuietEngine(makeSettings({ className: '八(5)班, "重点"' }));
    engine.start(100000);
    engine.step(36, 1.0, 101000);
    const summary = engine.buildSummary(102000);
    const csv = buildSessionCsv(summary);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"八(5)班, ""重点"""');
    expect(csv).toContain('无超标记录');
  });

  it('exports a detailed breach row with timestamp and peak volume', () => {
    const engine = new QuietEngine(
      makeSettings({ className: '初三 2 班', graceSeconds: 0.5, breachDb: 50 }),
    );
    engine.start(1_700_000_000_000);
    for (let i = 0; i < 4; i += 1) {
      engine.step(38, 1.0, 1_700_000_001_000 + i * 1000);
    }
    engine.step(62, 1.0, 1_700_000_010_000);
    expect(engine.getSnapshot().breachCount).toBe(1);
    engine.step(38, 1.0, 1_700_000_011_000);
    engine.step(38, 1.0, 1_700_000_012_000);

    const summary = engine.buildSummary(1_700_000_013_000);
    const csv = buildSessionCsv(summary);
    expect(summary.breaches).toHaveLength(1);
    expect(csv).toContain('超标事件明细');
    expect(csv).toMatch(/\r\n1,.*,00:04,2\.0,62\.0/);
    expect(csv).toContain('初三 2 班');
  });

  it('computes trimmed ambient baseline ignoring sudden outlier spikes', () => {
    const samples = [34, 35, 36, 35, 36, 37, 35, 36, 78, 82];
    expect(computeCalibratedBaseline(samples)).toBe(36);
    expect(computeCalibratedBaseline([])).toBe(38);
  });

  it('auto-aligns gain offset and baseline for quiet and hot microphones', () => {
    const quietMic = computeCalibratedGainAndBaseline([-72, -71, -70, -71, -30], 95);
    expect(quietMic.recommendedGainOffset).toBe(107);
    expect(quietMic.baselineDb).toBe(36);

    const hotMic = computeCalibratedGainAndBaseline([-43, -42, -44, -42, -12], 95);
    expect(hotMic.recommendedGainOffset).toBe(79);
    expect(hotMic.baselineDb).toBe(36);
  });
});

describe('Honor archive upsert', () => {
  it('updates the same session without double-counting, then counts a completed challenge once', () => {
    const engine = new QuietEngine(makeSettings({ challengeDurationSeconds: 300 }));
    engine.start(1_000_000);
    for (let i = 0; i < 60; i += 1) {
      engine.step(38, 1.0, 1_001_000 + i * 1000);
    }
    const first = engine.buildSummary(1_100_000);

    let profile = createDefaultHonorProfile();
    profile = appendSessionToHonor(profile, first, ['golden-koi']);
    expect(profile.recentSessions).toHaveLength(1);
    expect(profile.totalEnergy).toBe(first.earnedEnergy);
    expect(profile.totalStars).toBe(2);
    expect(profile.unlockedFishIds).toContain('golden-koi');

    for (let i = 0; i < 30; i += 1) {
      engine.step(38, 1.0, 1_200_000 + i * 1000);
    }
    const second = engine.buildSummary(1_300_000);
    expect(second.id).toBe(first.id);
    profile = appendSessionToHonor(profile, second, []);
    expect(profile.recentSessions).toHaveLength(1);
    expect(profile.totalEnergy).toBe(second.earnedEnergy);
    expect(profile.totalStars).toBe(2);

    engine.beginChallenge(1);
    engine.step(38, 1.0, 1_400_000);
    const third = engine.buildSummary(1_500_000);
    expect(third.challengeCompleted).toBe(true);
    profile = appendSessionToHonor(profile, third, []);
    expect(profile.completedChallenges).toBe(1);
    expect(profile.totalEnergy).toBe(third.earnedEnergy);
    expect(profile.totalStars).toBe(3);

    profile = appendSessionToHonor(profile, third, []);
    expect(profile.completedChallenges).toBe(1);
    expect(profile.totalEnergy).toBe(third.earnedEnergy);
    expect(profile.totalStars).toBe(3);
    expect(profile.recentSessions).toHaveLength(1);
  });
});

describe('Settings migration & native sample sensitivity', () => {
  it('migrates legacy v1 low micGainOffset without overwriting user preferences or v2 hot mics', () => {
    const store = new Map<string, string>();
    store.set(
      'quiet-guard:settings:v1',
      JSON.stringify({
        theme: 'pro-meter',
        presetId: 'exam',
        baselineDb: 36,
        warningDb: 42,
        breachDb: 47,
        micGainOffset: 70,
      }),
    );

    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    });

    try {
      const migrated = loadSettings();
      expect(migrated.settingsVersion).toBe(SETTINGS_VERSION);
      expect(migrated.micGainOffset).toBe(DEFAULT_SETTINGS.micGainOffset);
      expect(migrated.theme).toBe('zen-aquarium');
      expect(migrated.presetId).toBe('exam');
      expect(migrated.aquariumSpawnIntervalSec).toBe(30);
      expect(migrated.aquariumNoiseFleeCount).toBe(10);
      expect(migrated.soundAlertMode).toBe('chime');

      // Legacy removed 'voice' alert mode must sanitize cleanly to default 'chime'
      store.set(
        'quiet-guard:settings:v1',
        JSON.stringify({
          settingsVersion: SETTINGS_VERSION,
          soundAlertMode: 'voice',
          micGainOffset: 78,
        }),
      );
      const preserved = loadSettings();
      expect(preserved.micGainOffset).toBe(78);
      expect(preserved.soundAlertMode).toBe('chime');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses un-damped instantDbfs for rawDb without flattening quiet native room noise at 18 dB', () => {
    const monitor = new AudioMonitor();
    monitor.setGainOffset(110);
    const reading1 = (() => {
      (monitor as unknown as { nativeMicActive: boolean; latestNativeSample: unknown }).nativeMicActive = true;
      (monitor as unknown as { latestNativeSample: unknown }).latestNativeSample = {
        dbfs: -76.0,
        instantDbfs: -75.4,
        peakDbfs: -66.0,
        bands: [0.05],
      };
      return monitor.sample(100);
    })();
    expect(reading1.rawDb).toBeCloseTo(34.6, 1);

    (monitor as unknown as { latestNativeSample: unknown }).latestNativeSample = {
      dbfs: -74.0,
      instantDbfs: -62.5,
      peakDbfs: -50.0,
      bands: [0.2],
    };
    const reading2 = monitor.sample(200);
    expect(reading2.rawDb).toBeCloseTo(47.5, 1);
  });

  it('does not let passively constructed AudioMonitor instances hijack window.__onNativeAudioSample', () => {
    const win: { __onNativeAudioSample?: (sample: unknown) => void } = {};
    vi.stubGlobal('window', win);
    try {
      const active = new AudioMonitor();
      active.setGainOffset(110);
      const detach = active.attachNativeSampleListener();
      (active as unknown as { nativeMicActive: boolean }).nativeMicActive = true;

      // Simulate accidental/passive construction during React renders
      const discarded = new AudioMonitor();
      expect(discarded.isMicActive()).toBe(false);

      win.__onNativeAudioSample?.({
        dbfs: -64,
        instantDbfs: -61.2,
        peakDbfs: -50,
        bands: [0.3],
      });

      expect(active.peekRawDbfs()).toBeCloseTo(-61.2, 1);
      expect(active.sample(100).rawDb).toBeCloseTo(48.8, 1);

      // Inter-tick transient peak preservation: brief clap followed by quiet sample before poll
      win.__onNativeAudioSample?.({
        dbfs: -52,
        instantDbfs: -34.0,
        peakDbfs: -22,
        bands: [0.8],
      });
      win.__onNativeAudioSample?.({
        dbfs: -75,
        instantDbfs: -75.0,
        peakDbfs: -68,
        bands: [0.05],
      });
      expect(active.sample(200).rawDb).toBeCloseTo(76.0, 1);
      // Next poll after quiet holds returns to quiet floor
      expect(active.sample(300).rawDb).toBeCloseTo(35.0, 1);

      detach();
      expect(win.__onNativeAudioSample).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Acoustic DSP telemetry & classifier', () => {
  it('maps musical frequencies to exact note names and detects sine pitch from PCM', () => {
    expect(frequencyToNote(440)).toBe('A4');
    expect(frequencyToNote(261.63)).toBe('C4');
    expect(frequencyToNote(0)).toBe('--');

    // Synthesize a pure 440 Hz sine wave at 48 kHz
    const sr = 48000;
    const pcm = new Float32Array(1024);
    for (let i = 0; i < pcm.length; i += 1) {
      pcm[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / sr);
    }
    const tonalBands = Array.from({ length: 20 }, (_, idx) => (idx === 7 ? 0.9 : 0.04));
    const telemetry = extractWebAudioTelemetry(pcm, sr, tonalBands, 52, 55);
    expect(telemetry.wave).toHaveLength(64);
    expect(telemetry.pitchHz).toBeGreaterThan(425);
    expect(telemetry.pitchHz).toBeLessThan(455);
    expect(telemetry.flatness).toBeLessThan(0.45);
  });

  it('classifies silence, transient impulses, pure tones, and high-frequency friction', () => {
    const idle = createIdleTelemetry();
    expect(
      classifyAcousticSignature({
        rawDb: 36,
        baselineDb: 36,
        warningDb: 46,
        breachDb: 54,
        dbAttackRate: 0,
        telemetry: idle,
      }).kind,
    ).toBe('silence');

    expect(
      classifyAcousticSignature({
        rawDb: 50,
        baselineDb: 36,
        warningDb: 46,
        breachDb: 54,
        dbAttackRate: 22,
        telemetry: { ...idle, crestDb: 14 },
      }).kind,
    ).toBe('impulse');

    expect(
      classifyAcousticSignature({
        rawDb: 48,
        baselineDb: 36,
        warningDb: 46,
        breachDb: 54,
        dbAttackRate: 2,
        telemetry: { ...idle, pitchHz: 440, flatness: 0.22, crestDb: 4 },
      }).kind,
    ).toBe('tone');

    const flatBands = Array(20).fill(0.5);
    const { flatness } = computeSpectralStatsFromBands(flatBands);
    expect(flatness).toBeCloseTo(1, 2);
    expect(
      classifyAcousticSignature({
        rawDb: 46,
        baselineDb: 36,
        warningDb: 46,
        breachDb: 54,
        dbAttackRate: 1,
        telemetry: { ...idle, centroidHz: 2400, flatness: 0.85, zcr: 0.22, crestDb: 4 },
      }).kind,
    ).toBe('friction');
  });
});

describe('Quiet Mode vs Focus Mode separation', () => {
  it('completely ignores noise spikes, breaches, and sound alerts in focus mode', () => {
    const engine = new QuietEngine(
      makeSettings({
        workMode: 'focus',
        graceSeconds: 0.5,
        warningDb: 45,
        breachDb: 52,
        soundAlertMode: 'chime',
        challengeDurationSeconds: 5,
      }),
    );
    engine.start(1000);

    let alertCount = 0;
    let completed = false;
    for (let i = 0; i < 6; i += 1) {
      const outcome = engine.step(92, 1.0, 2000 + i * 1000);
      expect(outcome.snapshot.status).toBe('quiet');
      expect(outcome.newBreachStarted).toBe(false);
      if (outcome.shouldPlayAlert) alertCount += 1;
      if (outcome.justCompletedChallenge) completed = true;
    }

    const summary = engine.buildSummary(8000);
    expect(alertCount).toBe(0);
    expect(completed).toBe(true);
    expect(summary.mode).toBe('focus');
    expect(summary.breachCount).toBe(0);
    expect(summary.warningSeconds).toBe(0);
    expect(summary.breachSeconds).toBe(0);
    expect(summary.totalSeconds).toBeCloseTo(6, 1);

    const csv = buildSessionCsv(summary);
    expect(csv).toContain('专注模式');
    expect(csv).not.toContain('超标次数');
    expect(csv).not.toContain('dB');
  });

  it('clears active breach state when switching from quiet mode to focus mode', () => {
    const quietCfg = makeSettings({ workMode: 'quiet', graceSeconds: 0.5, breachDb: 50 });
    const engine = new QuietEngine(quietCfg);
    engine.start(1000);
    engine.step(68, 1.0, 2000);
    expect(engine.getSnapshot().status).toBe('breach');

    engine.updateSettings({ ...quietCfg, workMode: 'focus' });
    expect(engine.getSnapshot().status).toBe('quiet');
    const next = engine.step(85, 1.0, 3000);
    expect(next.snapshot.status).toBe('quiet');
    expect(next.shouldPlayAlert).toBe(false);
  });

  it('persists and sanitizes workMode in settings storage', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    });
    try {
      store.set(
        'quiet-guard:settings:v1',
        JSON.stringify({ settingsVersion: SETTINGS_VERSION, workMode: 'focus' }),
      );
      expect(loadSettings().workMode).toBe('focus');

      store.set(
        'quiet-guard:settings:v1',
        JSON.stringify({ settingsVersion: SETTINGS_VERSION, workMode: 'invalid-legacy' }),
      );
      expect(loadSettings().workMode).toBe('quiet');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('never counts warning or loud noise as quiet time and resets streak on flee interruption', () => {
    const engine = new QuietEngine(
      makeSettings({
        workMode: 'quiet',
        baselineDb: 36,
        warningDb: 48,
        breachDb: 56,
        graceSeconds: 1.0,
      }),
    );
    engine.start(1000);

    // 3s quiet (< 48 dB) -> quietSeconds = 3
    for (let i = 0; i < 3; i += 1) {
      engine.step(40, 1.0, 2000 + i * 1000);
    }
    expect(engine.getSnapshot().quietSeconds).toBeCloseTo(3, 1);

    // 4s talking at warning level (52 dB) -> quietSeconds MUST stay at 3, quietRate drops to 3/7 (~42.9%)
    for (let i = 0; i < 4; i += 1) {
      engine.step(52, 1.0, 5000 + i * 1000);
    }
    expect(engine.getSnapshot().quietSeconds).toBeCloseTo(3, 1);
    expect(engine.getSnapshot().warningSeconds).toBeCloseTo(4, 1);
    expect(engine.getSnapshot().quietRate).toBeCloseTo((3 / 7) * 100, 0);

    // Noise scares fish -> interruptStreak resets continuous streak immediately
    engine.interruptStreak();
    expect(engine.getSnapshot().currentStreakSeconds).toBe(0);
  });

  it('exports and safely restores JSON marine archive backups while filtering invalid species', () => {
    const honor = {
      ...createDefaultHonorProfile(),
      totalQuietMinutes: 42.5,
      completedChallenges: 3,
      unlockedFishIds: ['clownfish', 'blue-tang'],
      fishCatchCounts: { clownfish: 5, 'blue-tang': 2 },
    };
    const settings = makeSettings({
      workMode: 'focus',
      displayMode: 'light',
      ambientSoundEnabled: true,
      ambientVolume: 0.65,
    });

    const json = exportArchivePayload(settings, honor);
    const restored = parseArchivePayload(json);
    expect(restored).not.toBeNull();
    expect(restored?.honor.unlockedFishIds).toEqual(['clownfish', 'blue-tang']);
    expect(restored?.honor.fishCatchCounts).toEqual({ clownfish: 5, 'blue-tang': 2 });
    expect(restored?.honor.totalQuietMinutes).toBeCloseTo(42.5, 2);
    expect(restored?.settingsPatch?.displayMode).toBe('light');
    expect(restored?.settingsPatch?.ambientSoundEnabled).toBe(true);

    // Reject malformed JSON and strip unknown species IDs safely
    expect(parseArchivePayload('{bad json')).toBeNull();
    expect(parseArchivePayload('{"hello":"world"}')).toBeNull();
    const filtered = parseArchivePayload(
      JSON.stringify({
        honor: {
          unlockedFishIds: ['clownfish', 'non-existent-monster'],
          fishCatchCounts: { clownfish: 3, 'non-existent-monster': 9 },
        },
      }),
    );
    expect(filtered?.honor.unlockedFishIds).toEqual(['clownfish']);
    expect(filtered?.honor.fishCatchCounts).toEqual({ clownfish: 3 });
  });

  it('adapts Blue Hole reef scale and canyon corridor gracefully for portrait mobile screens', () => {
    // Desktop landscape keeps standard 1.0 scale
    expect(computeEnvironmentScale(1280, 800)).toBeCloseTo(1.0, 2);
    // iPhone portrait (390x844) scales reef flora down cleanly instead of crowding at 0.78
    expect(computeEnvironmentScale(390, 844)).toBeLessThan(0.55);

    const desktopBounds = sampleCanyonSafeBounds(0.5, 1280, 800);
    const portraitBounds = sampleCanyonSafeBounds(0.5, 390, 844);
    const desktopOpenRatio = (desktopBounds.maxX - desktopBounds.minX) / 1280;
    const portraitOpenRatio = (portraitBounds.maxX - portraitBounds.minX) / 390;
    expect(portraitOpenRatio).toBeGreaterThan(desktopOpenRatio);
  });
});
