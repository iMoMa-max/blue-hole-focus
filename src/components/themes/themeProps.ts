import { AcousticClassification, AcousticTelemetry } from '../../core/acoustics';
import { EngineSnapshot, QuietSettings, QuietStatus } from '../../core/types';

export interface ThemeVisualProps {
  snapshot: EngineSnapshot;
  settings: QuietSettings;
  bands: number[];
  unlockedFishIds: string[];
  audioLive?: boolean;
  liveRawDb?: number;
  telemetry?: AcousticTelemetry;
  classification?: AcousticClassification;
  onOpenAquariumCatalog?: () => void;
  onOpenAcousticLab?: () => void;
}

export function getStatusLabel(status: QuietStatus, graceRemainingSeconds: number): string {
  switch (status) {
    case 'idle':
      return '准备就绪 · 点击开始监测';
    case 'quiet':
      return '安静守护中 · 保持专注';
    case 'warning':
      return '声音偏大 · 注意收声';
    case 'grace-buffer':
      return `缓冲警戒中 (${graceRemainingSeconds.toFixed(1)}s)`;
    case 'breach':
      return '音量超标 · 请立刻安静';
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
