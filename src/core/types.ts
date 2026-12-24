import type { GraphicsQualitySetting, ResolvedRenderTier } from './fish3d/perfProfile';

export type { GraphicsQualitySetting, ResolvedRenderTier };

export type ThemeId = 'zen-aquarium';

export type AppWorkMode = 'quiet' | 'focus';

export type DisplayMode = 'dark' | 'light';

export type ScenePresetId = 'exam' | 'self-study' | 'discussion' | 'custom';

export type SoundAlertMode = 'mute' | 'chime' | 'woodfish' | 'shush';

export type QuietStatus = 'idle' | 'quiet' | 'warning' | 'grace-buffer' | 'breach';

export type AquariumSensitivity = 'high' | 'normal' | 'gentle' | 'custom';

export interface ScenePreset {
  id: ScenePresetId;
  label: string;
  description: string;
  warningOffset: number;
  breachOffset: number;
  graceSeconds: number;
}

export const SCENE_PRESETS: Record<Exclude<ScenePresetId, 'custom'>, ScenePreset> = {
  exam: {
    id: 'exam',
    label: '考场 / 极静自习',
    description: '高灵敏度，严控交头接耳，适合考试与深度专注',
    warningOffset: 6,
    breachOffset: 11,
    graceSeconds: 1.0,
  },
  'self-study': {
    id: 'self-study',
    label: '常规自习 / 专注',
    description: '均衡阈值，过滤单次咳嗽与轻微翻书声',
    warningOffset: 9,
    breachOffset: 16,
    graceSeconds: 1.8,
  },
  discussion: {
    id: 'discussion',
    label: '轻声讨论 / 合作',
    description: '允许低声交流，仅在明显喧哗时惊吓鱼群',
    warningOffset: 15,
    breachOffset: 24,
    graceSeconds: 2.5,
  },
};

export interface QuietSettings {
  settingsVersion?: number;
  /** 'quiet' = classroom noise control with mic; 'focus' = pure focus timer unrelated to noise. */
  workMode: AppWorkMode;
  className: string;
  theme: ThemeId;
  displayMode: DisplayMode;
  presetId: ScenePresetId;
  baselineDb: number;
  warningDb: number;
  breachDb: number;
  graceSeconds: number;
  soundAlertMode: SoundAlertMode;
  alertVolume: number;
  alertCooldownSeconds: number;
  challengeDurationSeconds: number;
  showLiveWave: boolean;
  micGainOffset: number;
  /** Quiet seconds required for 1 new fish to swim in (default 30s, range 5–300s). */
  aquariumSpawnIntervalSec: number;
  /** Number of fish scared away per noise trigger (default 10, range 1–20). */
  aquariumNoiseFleeCount: number;
  /** Acoustic sensitivity preset controlling warning & scare/breach dB thresholds. */
  aquariumSensitivity: AquariumSensitivity;
  /** Adaptive graphics & rendering performance tier ('auto' | 'baked-3d' | 'realtime-3d' | 'lite-2d'). */
  graphicsQuality: GraphicsQualitySetting;
  /** Optional procedural underwater ocean current & micro-bubble ambient soundscape (Focus Mode / non-mic). */
  ambientSoundEnabled: boolean;
  /** Volume (0.1–1.0) for the procedural underwater ambient soundscape. */
  ambientVolume: number;
}

export const SETTINGS_VERSION = 6;

export const DEFAULT_SETTINGS: QuietSettings = {
  settingsVersion: SETTINGS_VERSION,
  workMode: 'quiet',
  className: '蓝洞专注班',
  theme: 'zen-aquarium',
  displayMode: 'dark',
  presetId: 'self-study',
  baselineDb: 38,
  warningDb: 48,
  breachDb: 56,
  graceSeconds: 1.0,
  soundAlertMode: 'chime',
  alertVolume: 0.65,
  alertCooldownSeconds: 3,
  challengeDurationSeconds: 1200,
  showLiveWave: false,
  micGainOffset: 110,
  aquariumSpawnIntervalSec: 30,
  aquariumNoiseFleeCount: 10,
  aquariumSensitivity: 'normal',
  graphicsQuality: 'auto',
  ambientSoundEnabled: false,
  ambientVolume: 0.45,
};

export interface BreachEvent {
  id: string;
  startOffsetSec: number;
  peakOffsetSec?: number;
  timestamp: number;
  durationSec: number;
  peakDb: number;
}

export interface WaveSample {
  offsetSec: number;
  db: number;
  status: QuietStatus;
}

export type SessionGrade = 'S' | 'A' | 'B' | 'C';

export interface SessionSummary {
  id: string;
  mode?: AppWorkMode;
  className: string;
  startedAt: number;
  endedAt: number;
  totalSeconds: number;
  quietSeconds: number;
  warningSeconds: number;
  breachSeconds: number;
  quietRate: number;
  longestStreakSeconds: number;
  breachCount: number;
  avgDb: number;
  peakDb: number;
  earnedEnergy: number;
  earnedStars: number;
  grade: SessionGrade;
  challengeCompleted: boolean;
  breaches: BreachEvent[];
  waveHistory: WaveSample[];
}

export interface ClassHonorProfile {
  totalQuietMinutes: number;
  totalEnergy: number;
  totalStars: number;
  completedChallenges: number;
  /** Total aquarium score accumulated from arriving fish (automatically levels up aquarium). */
  aquariumPoints: number;
  /** Marinca collection count per species id. */
  fishCatchCounts: Record<string, number>;
  /** Discovered species ids shown lit up in the Marinca fish catalog. */
  unlockedFishIds: string[];
  /** Persisted live fish species ids swimming in the tank (`null` = fresh tank). */
  tankFishIds: string[] | null;
  recentSessions: SessionSummary[];
}

export interface EngineSnapshot {
  running: boolean;
  status: QuietStatus;
  currentDb: number;
  totalSeconds: number;
  quietSeconds: number;
  warningSeconds: number;
  breachSeconds: number;
  currentStreakSeconds: number;
  longestStreakSeconds: number;
  graceProgress: number;
  graceRemainingSeconds: number;
  earnedEnergy: number;
  quietRate: number;
  breachCount: number;
  avgDb: number;
  peakDb: number;
  challengeRemainingSeconds: number | null;
  challengeProgress: number;
  challengeCompleted: boolean;
  challengeElapsedSeconds: number;
  breaches: BreachEvent[];
  waveHistory: WaveSample[];
}

export interface StepOutcome {
  snapshot: EngineSnapshot;
  shouldPlayAlert: boolean;
  justCompletedChallenge: boolean;
  newBreachStarted: boolean;
}
