import {
  BreachEvent,
  EngineSnapshot,
  QuietSettings,
  QuietStatus,
  SessionGrade,
  SessionSummary,
  StepOutcome,
  WaveSample,
} from './types';

const RECOVERY_HYSTERESIS_SEC = 0.45;
const MAX_WAVE_SAMPLES = 6000;
const WAVE_SAMPLE_INTERVAL_SEC = 0.5;

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function computeSessionGrade(quietRate: number, breachCount: number): SessionGrade {
  if (quietRate >= 92 && breachCount <= 1) return 'S';
  if (quietRate >= 82 && breachCount <= 3) return 'A';
  if (quietRate >= 65) return 'B';
  return 'C';
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export class QuietEngine {
  private settings: QuietSettings;
  private running = false;
  private status: QuietStatus = 'idle';
  private currentDb = 0;

  private sessionId: string;
  private sessionSequence = 0;
  private challengeDurationSec: number;
  private challengeStartOffsetSec = 0;

  private startedAtMs: number | null = null;
  private totalSeconds = 0;
  private quietSeconds = 0;
  private warningSeconds = 0;
  private breachSeconds = 0;
  private currentStreakSeconds = 0;
  private longestStreakSeconds = 0;
  private earnedEnergy = 0;

  private dbWeightedSum = 0;
  private peakDb = 0;

  private graceElapsed = 0;
  private recoveryElapsed = 0;
  private activeBreach: BreachEvent | null = null;
  private breaches: BreachEvent[] = [];
  private lastAlertAtSec = -Infinity;

  private challengeCompleted = false;

  private sampleIntervalSec = WAVE_SAMPLE_INTERVAL_SEC;
  private nextSampleAtSec = 0;
  private waveHistory: WaveSample[] = [];

  constructor(settings: QuietSettings) {
    this.settings = { ...settings };
    this.currentDb = settings.baselineDb;
    this.challengeDurationSec = Math.max(0, Math.floor(settings.challengeDurationSeconds));
    this.sessionId = this.createSessionId();
  }

  private createSessionId(): string {
    this.sessionSequence += 1;
    return `session-${Date.now()}-${this.sessionSequence}`;
  }

  updateSettings(nextSettings: QuietSettings): void {
    this.settings = { ...nextSettings };
    if (this.settings.workMode === 'focus') {
      this.graceElapsed = 0;
      this.recoveryElapsed = 0;
      this.activeBreach = null;
      if (this.running) {
        this.status = 'quiet';
      }
    }
  }

  start(nowMs = Date.now()): void {
    if (this.running) return;
    this.running = true;
    if (this.startedAtMs === null) {
      this.startedAtMs = nowMs;
    }
    if (this.status === 'idle') {
      this.status = 'quiet';
    }
  }

  pause(): void {
    if (!this.running) return;
    this.running = false;
    this.status = 'idle';
    this.graceElapsed = 0;
    this.recoveryElapsed = 0;
    this.activeBreach = null;
  }

  /**
   * Starts (or restarts) the countdown challenge from the current session clock.
   * Passing 0 switches to free-running positive timing.
   */
  beginChallenge(durationSeconds: number): void {
    this.challengeDurationSec = Math.max(0, Math.floor(durationSeconds));
    this.challengeStartOffsetSec = this.totalSeconds;
    this.challengeCompleted = false;
  }

  /** Resets the active continuous quiet streak when a loud noise scares fish away. */
  interruptStreak(): void {
    this.currentStreakSeconds = 0;
  }

  getSessionId(): string {
    return this.sessionId;
  }

  reset(nextSettings?: QuietSettings): void {
    if (nextSettings) {
      this.settings = { ...nextSettings };
    }
    this.running = false;
    this.status = 'idle';
    this.currentDb = this.settings.baselineDb;
    this.startedAtMs = null;
    this.sessionId = this.createSessionId();
    this.challengeDurationSec = Math.max(
      0,
      Math.floor(this.settings.challengeDurationSeconds),
    );
    this.challengeStartOffsetSec = 0;
    this.totalSeconds = 0;
    this.quietSeconds = 0;
    this.warningSeconds = 0;
    this.breachSeconds = 0;
    this.currentStreakSeconds = 0;
    this.longestStreakSeconds = 0;
    this.earnedEnergy = 0;
    this.dbWeightedSum = 0;
    this.peakDb = 0;
    this.graceElapsed = 0;
    this.recoveryElapsed = 0;
    this.activeBreach = null;
    this.breaches = [];
    this.lastAlertAtSec = -Infinity;
    this.challengeCompleted = false;
    this.sampleIntervalSec = WAVE_SAMPLE_INTERVAL_SEC;
    this.nextSampleAtSec = 0;
    this.waveHistory = [];
  }

  step(
    rawDb: number,
    dtSeconds: number,
    nowMs = Date.now(),
    options?: { ignoreNoise?: boolean },
  ): StepOutcome {
    const ignoreNoise = Boolean(options?.ignoreNoise || this.settings.workMode === 'focus');
    const db = ignoreNoise
      ? clampNumber(this.settings.baselineDb, 15, 110)
      : clampNumber(rawDb, 15, 110);
    this.currentDb = db;

    if (!this.running || !Number.isFinite(dtSeconds) || dtSeconds <= 0) {
      return {
        snapshot: this.getSnapshot(),
        shouldPlayAlert: false,
        justCompletedChallenge: false,
        newBreachStarted: false,
      };
    }

    const dt = Math.min(dtSeconds, 1.0);
    if (this.startedAtMs === null) {
      this.startedAtMs = nowMs;
    }

    this.totalSeconds += dt;
    this.dbWeightedSum += db * dt;
    if (db > this.peakDb) {
      this.peakDb = db;
    }

    let shouldPlayAlert = false;
    let newBreachStarted = false;

    const isHigh = !ignoreNoise && db >= this.settings.breachDb;
    const isMid = !ignoreNoise && !isHigh && db >= this.settings.warningDb;

    if (ignoreNoise) {
      this.graceElapsed = 0;
      this.recoveryElapsed = 0;
      this.activeBreach = null;
      this.status = 'quiet';
    } else if (this.status === 'breach' && this.activeBreach) {
      this.activeBreach.durationSec += dt;
      if (db > this.activeBreach.peakDb) {
        this.activeBreach.peakDb = db;
        this.activeBreach.peakOffsetSec = this.totalSeconds;
      }

      if (isHigh) {
        this.recoveryElapsed = 0;
      } else {
        this.recoveryElapsed += dt;
        if (this.recoveryElapsed >= RECOVERY_HYSTERESIS_SEC) {
          this.activeBreach = null;
          this.recoveryElapsed = 0;
          this.graceElapsed = 0;
          this.status = isMid ? 'warning' : 'quiet';
        }
      }
    } else if (isHigh) {
      this.graceElapsed += dt;
      if (this.graceElapsed >= Math.max(0, this.settings.graceSeconds)) {
        this.status = 'breach';
        this.currentStreakSeconds = 0;
        this.recoveryElapsed = 0;
        newBreachStarted = true;

        const breachEvent: BreachEvent = {
          id: `breach-${this.breaches.length + 1}-${Math.round(this.totalSeconds * 10)}`,
          startOffsetSec: Math.max(0, this.totalSeconds - this.graceElapsed),
          peakOffsetSec: this.totalSeconds,
          timestamp: nowMs,
          durationSec: this.graceElapsed,
          peakDb: db,
        };
        this.breaches.push(breachEvent);
        this.activeBreach = breachEvent;
        this.graceElapsed = this.settings.graceSeconds;

        if (
          this.settings.soundAlertMode !== 'mute' &&
          this.totalSeconds - this.lastAlertAtSec >= this.settings.alertCooldownSeconds
        ) {
          shouldPlayAlert = true;
          this.lastAlertAtSec = this.totalSeconds;
        }
      } else {
        this.status = 'grace-buffer';
      }
    } else if (isMid) {
      this.graceElapsed = Math.max(0, this.graceElapsed - dt * 1.5);
      this.status = 'warning';
    } else {
      this.graceElapsed = 0;
      this.status = 'quiet';
    }

    if (this.status === 'quiet') {
      this.quietSeconds += dt;
      this.currentStreakSeconds += dt;
      if (this.currentStreakSeconds > this.longestStreakSeconds) {
        this.longestStreakSeconds = this.currentStreakSeconds;
      }
      const streakMultiplier = 1 + Math.min(1, this.currentStreakSeconds / 300) * 0.5;
      this.earnedEnergy += dt * streakMultiplier;
    } else if (this.status === 'warning' || this.status === 'grace-buffer') {
      this.warningSeconds += dt;
    } else if (this.status === 'breach') {
      this.breachSeconds += dt;
    }

    let justCompletedChallenge = false;
    const challengeElapsed = this.totalSeconds - this.challengeStartOffsetSec;
    if (
      this.challengeDurationSec > 0 &&
      !this.challengeCompleted &&
      challengeElapsed >= this.challengeDurationSec
    ) {
      this.challengeCompleted = true;
      justCompletedChallenge = true;
    }

    this.recordWaveSample(db);

    return {
      snapshot: this.getSnapshot(),
      shouldPlayAlert,
      justCompletedChallenge,
      newBreachStarted,
    };
  }

  private recordWaveSample(db: number): void {
    if (this.totalSeconds < this.nextSampleAtSec) return;

    this.waveHistory.push({
      offsetSec: Number(this.totalSeconds.toFixed(1)),
      db: Number(db.toFixed(1)),
      status: this.status,
    });
    this.nextSampleAtSec = this.totalSeconds + this.sampleIntervalSec;

    if (this.waveHistory.length > MAX_WAVE_SAMPLES) {
      this.waveHistory = this.waveHistory.filter((_, idx) => idx % 2 === 0);
      this.sampleIntervalSec *= 2;
    }
  }

  getSnapshot(): EngineSnapshot {
    const quietRate =
      this.totalSeconds > 0
        ? clampNumber((this.quietSeconds / this.totalSeconds) * 100, 0, 100)
        : 100;

    const graceDuration = Math.max(0.1, this.settings.graceSeconds);
    const graceProgress =
      this.status === 'grace-buffer'
        ? clampNumber(this.graceElapsed / graceDuration, 0, 1)
        : this.status === 'breach'
          ? 1
          : 0;
    const graceRemainingSeconds =
      this.status === 'grace-buffer'
        ? Math.max(0, this.settings.graceSeconds - this.graceElapsed)
        : 0;

    const challengeTotal = this.challengeDurationSec;
    const challengeElapsed = Math.max(0, this.totalSeconds - this.challengeStartOffsetSec);
    const challengeRemainingSeconds =
      challengeTotal > 0
        ? Math.max(0, challengeTotal - challengeElapsed)
        : null;
    const challengeProgress =
      challengeTotal > 0 ? clampNumber(challengeElapsed / challengeTotal, 0, 1) : 0;

    const avgDb =
      this.totalSeconds > 0
        ? this.dbWeightedSum / this.totalSeconds
        : this.currentDb;

    return {
      running: this.running,
      status: this.status,
      currentDb: this.currentDb,
      totalSeconds: this.totalSeconds,
      quietSeconds: this.quietSeconds,
      warningSeconds: this.warningSeconds,
      breachSeconds: this.breachSeconds,
      currentStreakSeconds: this.currentStreakSeconds,
      longestStreakSeconds: this.longestStreakSeconds,
      graceProgress,
      graceRemainingSeconds,
      earnedEnergy: Math.round(this.earnedEnergy),
      quietRate,
      breachCount: this.breaches.length,
      avgDb,
      peakDb: this.peakDb || this.currentDb,
      challengeRemainingSeconds,
      challengeProgress,
      challengeCompleted: this.challengeCompleted,
      challengeElapsedSeconds: Number(challengeElapsed.toFixed(1)),
      breaches: this.breaches.map((b) => ({ ...b })),
      waveHistory: [...this.waveHistory],
    };
  }

  buildSummary(nowMs = Date.now()): SessionSummary {
    const snap = this.getSnapshot();
    const quietRateRounded = Number(snap.quietRate.toFixed(1));
    const grade = computeSessionGrade(quietRateRounded, snap.breachCount);

    let earnedStars = Math.floor(snap.quietSeconds / 180);
    if (snap.totalSeconds >= 60 && grade === 'S') earnedStars += 2;
    else if (snap.totalSeconds >= 60 && grade === 'A') earnedStars += 1;
    if (snap.challengeCompleted) earnedStars += 1;

    return {
      id: this.sessionId,
      mode: this.settings.workMode,
      className: this.settings.className.trim() || '蓝洞专注班',
      startedAt: this.startedAtMs ?? nowMs,
      endedAt: nowMs,
      totalSeconds: Number(snap.totalSeconds.toFixed(1)),
      quietSeconds: Number(snap.quietSeconds.toFixed(1)),
      warningSeconds: Number(snap.warningSeconds.toFixed(1)),
      breachSeconds: Number(snap.breachSeconds.toFixed(1)),
      quietRate: quietRateRounded,
      longestStreakSeconds: Number(snap.longestStreakSeconds.toFixed(1)),
      breachCount: snap.breachCount,
      avgDb: Number(snap.avgDb.toFixed(1)),
      peakDb: Number(snap.peakDb.toFixed(1)),
      earnedEnergy: snap.earnedEnergy,
      earnedStars,
      grade,
      challengeCompleted: snap.challengeCompleted,
      breaches: snap.breaches,
      waveHistory: [...snap.waveHistory],
    };
  }
}
