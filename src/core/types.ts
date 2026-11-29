export type ThemeId =
  | 'focus-reactor'
  | 'zen-aquarium'
  | 'zen-forest'
  | 'acoustic-particles'
  | 'pro-meter'
  | 'holo-lab';

export type DisplayMode = 'dark' | 'light';

export type ScenePresetId = 'exam' | 'self-study' | 'discussion' | 'custom';

export type SoundAlertMode = 'mute' | 'chime' | 'woodfish' | 'shush' | 'voice';

export type QuietStatus = 'idle' | 'quiet' | 'warning' | 'grace-buffer' | 'breach';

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
    description: '高灵敏度，严控交头接耳，适合考试与默写',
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
    description: '允许低声小组交流，仅提醒大声喧哗',
    warningOffset: 15,
    breachOffset: 24,
    graceSeconds: 2.5,
  },
};

export interface ThemeMeta {
  id: ThemeId;
  shortcut: string;
  name: string;
  subtitle: string;
}

export const THEME_LIST: ThemeMeta[] = [
  {
    id: 'focus-reactor',
    shortcut: '1',
    name: '专注能量核',
    subtitle: '科技护盾 · 能量充能',
  },
  {
    id: 'zen-aquarium',
    shortcut: '2',
    name: '电子养鱼',
    subtitle: '静谧水族箱 · 物种解锁',
  },
  {
    id: 'zen-forest',
    shortcut: '3',
    name: '静谧生态树',
    subtitle: '荧光森林 · 安静生长',
  },
  {
    id: 'acoustic-particles',
    shortcut: '4',
    name: '声波粒子场',
    subtitle: '能量弹跳 · 声浪共振',
  },
  {
    id: 'pro-meter',
    shortcut: '5',
    name: '极简分贝仪',
    subtitle: '高对比大字 · 考场推荐',
  },
  {
    id: 'holo-lab',
    shortcut: '6',
    name: '全息声学',
    subtitle: '3D 频谱地形 · 声纹雷达',
  },
];

export interface QuietSettings {
  settingsVersion?: number;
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
}

export const SETTINGS_VERSION = 2;

export const DEFAULT_SETTINGS: QuietSettings = {
  settingsVersion: SETTINGS_VERSION,
  className: '静守班级',
  theme: 'focus-reactor',
  displayMode: 'dark',
  presetId: 'self-study',
  baselineDb: 38,
  warningDb: 47,
  breachDb: 54,
  graceSeconds: 1.8,
  soundAlertMode: 'mute',
  alertVolume: 0.55,
  alertCooldownSeconds: 10,
  challengeDurationSeconds: 600,
  showLiveWave: true,
  micGainOffset: 110,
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
  unlockedFishIds: string[];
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
