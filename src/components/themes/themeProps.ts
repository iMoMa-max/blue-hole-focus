import { AcousticClassification, AcousticTelemetry } from '../../core/acoustics';
import { AquariumLevelProgress, FishSpecies } from '../../core/aquarium';
import {
  AppWorkMode,
  ClassHonorProfile,
  EngineSnapshot,
  QuietSettings,
  QuietStatus,
} from '../../core/types';

export interface ThemeVisualProps {
  workMode: AppWorkMode;
  snapshot: EngineSnapshot;
  settings: QuietSettings;
  honor: ClassHonorProfile;
  levelProgress: AquariumLevelProgress;
  sessionAquariumPoints: number;
  resetToken: number;
  scareToken?: number;
  bands: number[];
  audioLive?: boolean;
  liveRawDb?: number;
  telemetry?: AcousticTelemetry;
  classification?: AcousticClassification;
  onUpdateSettings: (patch: Partial<QuietSettings>) => void;
  onFishArrived: (species: FishSpecies, nextTankFishIds: string[]) => void;
  onFishFled?: (fledSpecies: FishSpecies[], remainingTankFishIds: string[]) => void;
  onSelectFish?: (species: FishSpecies) => void;
  onTankResidentsChange: (nextTankFishIds: string[]) => void;
  onOpenAquariumCatalog: (initialTab?: 'marinca' | 'levels') => void;
}

export function getStatusLabel(status: QuietStatus, graceRemainingSeconds: number): string {
  switch (status) {
    case 'idle':
      return '蓝洞待潜 · 点击开始专注';
    case 'quiet':
      return '静谧下潜中 · 鱼群聚集';
    case 'warning':
      return '水流波动 · 请轻声专注';
    case 'grace-buffer':
      return `声波逼近 (${graceRemainingSeconds.toFixed(1)}s)`;
    case 'breach':
      return '噪音惊扰 · 鱼群正在逃离';
  }
}

export function getStatusAccent(status: QuietStatus): string {
  switch (status) {
    case 'idle':
      return '#64748b';
    case 'quiet':
      return '#10b981';
    case 'warning':
      return '#f59e0b';
    case 'grace-buffer':
      return '#f97316';
    case 'breach':
      return '#ef4444';
  }
}
