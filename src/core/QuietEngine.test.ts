import { describe, expect, it, vi } from 'vitest';
import {
  AudioMonitor,
  computeCalibratedBaseline,
  computeCalibratedGainAndBaseline,
} from '../audio/AudioMonitor';
import { FishEntity, updateFishSpine } from '../components/themes/aquariumRenderer';
import {
  classifyAcousticSignature,
  computeSpectralStatsFromBands,
  createIdleTelemetry,
  extractWebAudioTelemetry,
  frequencyToNote,
} from './acoustics';
import {
  AQUARIUM_SPAWN_INTERVAL_SEC,
  computeAcousticScareTarget,
  computeFishGrowthScale,
  computeNoiseFleeIntervalSec,
  computeNoiseFleePlan,
  createInitialAquariumSpecies,
  evaluateAquariumUnlocks,
  FISH_SPECIES,
  pickNextSpawnSpecies,
} from './aquarium';
import { buildSessionCsv } from './exporter';
import { appendSessionToHonor, createDefaultHonorProfile, loadSettings } from './storage';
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

describe('Aquarium unlocks & growth', () => {
  it('unlocks new species as quiet seconds cross thresholds', () => {
    const start = evaluateAquariumUnlocks(0, []);
    expect(start.activeSpecies.map((s) => s.id)).toEqual(['neon-tetra', 'clownfish']);
    expect(start.newlyUnlocked).toEqual([]);
    expect(start.nextTarget?.species.id).toBe('golden-koi');
    expect(start.nextTarget?.remainingSeconds).toBe(60);

    const atThreeMin = evaluateAquariumUnlocks(185, start.allUnlockedIds);
    expect(atThreeMin.newlyUnlocked.map((s) => s.id)).toEqual(['golden-koi', 'moon-jelly']);
    expect(atThreeMin.allUnlockedIds).toContain('moon-jelly');
    expect(atThreeMin.nextTarget?.species.id).toBe('angel-fish');

    expect(computeFishGrowthScale(0)).toBeCloseTo(0.9);
    expect(computeFishGrowthScale(1500)).toBeCloseTo(1.22);
  });

  it('shows collected species without re-announcing them and unlocks the blue whale last', () => {
    const withKoi = evaluateAquariumUnlocks(10, ['golden-koi']);
    expect(withKoi.activeSpecies.map((s) => s.id)).toContain('golden-koi');
    expect(withKoi.newlyUnlocked).toEqual([]);
    expect(withKoi.nextTarget?.species.id).toBe('moon-jelly');

    const fullTank = evaluateAquariumUnlocks(1600, []);
    expect(fullTank.allUnlockedIds).toContain('blue-whale');
    expect(fullTank.allUnlockedIds).toHaveLength(new Set(fullTank.allUnlockedIds).size);
    expect(fullTank.nextTarget).toBeNull();
    expect(fullTank.newlyUnlocked.map((s) => s.id)).toContain('blue-whale');

    // Resetting the tank removes rare fish even if the current session has quiet
    // seconds; only the persistent collection is rendered.
    const afterReset = evaluateAquariumUnlocks(
      1600,
      ['neon-tetra', 'clownfish'],
    );
    expect(afterReset.activeSpecies.map((s) => s.id)).toEqual(['neon-tetra', 'clownfish']);
    expect(afterReset.newlyUnlocked.length).toBeGreaterThan(0);
  });

  it('includes 16 unique marine species and reacts immediately to live noise spikes & breaches', () => {
    expect(FISH_SPECIES.length).toBeGreaterThanOrEqual(16);
    expect(new Set(FISH_SPECIES.map((s) => s.id)).size).toBe(FISH_SPECIES.length);

    // Calm ambient -> zero scare
    expect(
      computeAcousticScareTarget({
        liveDb: 35,
        warningDb: 45,
        breachDb: 54,
        dbSpikeDelta: 0.5,
        status: 'idle',
      }),
    ).toBe(0);

    // Sudden +10 dB clap/knock while idle -> immediate high panic reflex!
    expect(
      computeAcousticScareTarget({
        liveDb: 46,
        warningDb: 45,
        breachDb: 54,
        dbSpikeDelta: 11,
        status: 'idle',
      }),
    ).toBeGreaterThan(0.8);

    // Sustained breach -> maximum scare (1.0)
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

  it('spawns same or different species every 30s and computes noise-driven fish departure intervals', () => {
    expect(AQUARIUM_SPAWN_INTERVAL_SEC).toBe(30);
    const starters = createInitialAquariumSpecies();
    expect(starters.length).toBeGreaterThanOrEqual(10);

    const existing = ['neon-tetra', 'clownfish'];
    // Low roll (< 0.45) picks a same-species schoolmate
    const samePick = pickNextSpawnSpecies(existing, () => 0.1);
    expect(existing).toContain(samePick.id);

    // High roll (>= 0.45) picks a different species not yet in tank
    const diffPick = pickNextSpawnSpecies(existing, () => 0.7);
    expect(existing).not.toContain(diffPick.id);

    // Quiet -> null (no fish leaves)
    expect(
      computeNoiseFleeIntervalSec({
        liveDb: 34,
        warningDb: 44,
        breachDb: 52,
        dbSpikeDelta: 0.4,
        status: 'idle',
      }),
    ).toBeNull();

    // Moderate noise above warning -> fish flees every 2.4s
    expect(
      computeNoiseFleeIntervalSec({
        liveDb: 46,
        warningDb: 44,
        breachDb: 52,
        dbSpikeDelta: 1,
        status: 'idle',
      }),
    ).toBe(2.4);

    // Loud noise or sharp clap -> rapid departure (1.35s)
    expect(
      computeNoiseFleeIntervalSec({
        liveDb: 55,
        warningDb: 44,
        breachDb: 52,
        dbSpikeDelta: 12,
        status: 'breach',
      }),
    ).toBe(1.35);
  });

  it('computes responsive multi-tier flee plans with adaptive ambient rise and sensitivity offsets', () => {
    // Quiet room (~37 dB vs 36 dB floor) -> no fish flee
    expect(
      computeNoiseFleePlan({
        liveDb: 37,
        baselineDb: 36,
        warningDb: 45,
        breachDb: 52,
        dbAboveAmbient: 1,
        dbSpikeDelta: 0.4,
        status: 'idle',
      }),
    ).toBeNull();

    // Soft talking (+6 dB above quiet room) -> Tier 1 mild flee (1 fish)
    expect(
      computeNoiseFleePlan({
        liveDb: 42.5,
        baselineDb: 36,
        warningDb: 45,
        breachDb: 52,
        dbAboveAmbient: 6,
        dbSpikeDelta: 1.5,
        status: 'idle',
      }),
    ).toEqual({ fleeCount: 1, cooldownSec: 1.05, severity: 'mild' });

    // Clear talking (>= warningDb) -> Tier 2 strong flee (2 fish)
    expect(
      computeNoiseFleePlan({
        liveDb: 47,
        baselineDb: 36,
        warningDb: 45,
        breachDb: 52,
        dbAboveAmbient: 11,
        dbSpikeDelta: 2,
        status: 'warning',
      }),
    ).toEqual({ fleeCount: 2, cooldownSec: 0.75, severity: 'strong' });

    // Loud classroom noise (70 dB) -> Tier 3 burst scatter (5 fish at once!)
    expect(
      computeNoiseFleePlan({
        liveDb: 70,
        baselineDb: 36,
        warningDb: 45,
        breachDb: 52,
        dbAboveAmbient: 33,
        dbSpikeDelta: 3,
        status: 'breach',
      }),
    ).toEqual({ fleeCount: 5, cooldownSec: 0.55, severity: 'burst' });

    // Sudden sharp clap (+10 dB spike while idle) -> immediate Tier 3 burst
    const clapPlan = computeNoiseFleePlan({
      liveDb: 46,
      baselineDb: 36,
      warningDb: 45,
      breachDb: 52,
      dbAboveAmbient: 9,
      dbSpikeDelta: 10,
      status: 'idle',
    });
    expect(clapPlan?.severity).toBe('burst');
    expect(clapPlan?.fleeCount).toBeGreaterThanOrEqual(3);

    // Gentle sensitivity (+8 dB offset) ignores mild 43 dB chatter but still bursts on 70 dB
    expect(
      computeNoiseFleePlan({
        liveDb: 43,
        baselineDb: 36,
        warningDb: 45,
        breachDb: 52,
        dbAboveAmbient: 6.5,
        dbSpikeDelta: 1,
        status: 'idle',
        sensitivityOffsetDb: 8,
      }),
    ).toBeNull();
    expect(
      computeNoiseFleePlan({
        liveDb: 70,
        baselineDb: 36,
        warningDb: 45,
        breachDb: 52,
        dbAboveAmbient: 33,
        dbSpikeDelta: 2,
        status: 'idle',
        sensitivityOffsetDb: 8,
      })?.severity,
    ).toBe('burst');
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
      expect(migrated.theme).toBe('pro-meter');
      expect(migrated.presetId).toBe('exam');

      // Explicit v2 hot-mic calibration below 92 must be preserved
      store.set(
        'quiet-guard:settings:v1',
        JSON.stringify({
          settingsVersion: SETTINGS_VERSION,
          micGainOffset: 78,
        }),
      );
      const preserved = loadSettings();
      expect(preserved.micGainOffset).toBe(78);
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
