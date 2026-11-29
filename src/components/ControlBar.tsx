import React from 'react';
import {
  Activity,
  AudioWaveform,
  BarChart3,
  Cpu,
  Fish,
  FlaskConical,
  Gauge,
  Maximize2,
  Mic,
  Moon,
  Pause,
  Play,
  Radar,
  Settings,
  SlidersHorizontal,
  Sun,
  Trees,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { AudioSourceMode } from '../audio/AudioMonitor';
import { QuietSettings, THEME_LIST, ThemeId } from '../core/types';

interface ControlBarProps {
  running: boolean;
  audioMode: AudioSourceMode;
  micActive: boolean;
  settings: QuietSettings;
  onToggleRun: () => void;
  onSelectTheme: (theme: ThemeId) => void;
  onToggleMute: () => void;
  onOpenCalibration: () => void;
  onOpenAcousticLab: () => void;
  onOpenReport: () => void;
  onOpenSettings: () => void;
  onToggleDisplayMode: () => void;
  onToggleFullscreen: () => void;
  onRequestMic: () => void;
}

function renderThemeIcon(id: ThemeId): React.ReactNode {
  switch (id) {
    case 'focus-reactor':
      return <Cpu size={14} />;
    case 'zen-aquarium':
      return <Fish size={14} />;
    case 'zen-forest':
      return <Trees size={14} />;
    case 'acoustic-particles':
      return <Activity size={14} />;
    case 'pro-meter':
      return <Gauge size={14} />;
    case 'holo-lab':
      return <Radar size={14} />;
  }
}

export const ControlBar: React.FC<ControlBarProps> = ({
  running,
  audioMode,
  micActive,
  settings,
  onToggleRun,
  onSelectTheme,
  onToggleMute,
  onOpenCalibration,
  onOpenAcousticLab,
  onOpenReport,
  onOpenSettings,
  onToggleDisplayMode,
  onToggleFullscreen,
  onRequestMic,
}) => {
  const isMuted = settings.soundAlertMode === 'mute';
  const isDemo = audioMode === 'demo';
  const sourceLabel = isDemo ? '无麦演示' : micActive ? '麦克风实时' : '麦克风待授权';

  return (
    <header className="top-hud glass-panel">
      <div className="brand-group">
        <div className="brand-logo" title="静守 · QuietGuard">
          <Waves size={20} />
        </div>
        <div className="brand-copy">
          <div className="brand-line">
            <span className="brand-name">静守</span>
            <span className="brand-en">QuietGuard</span>
          </div>
          <div className="brand-subline">
            <button
              type="button"
              className="class-chip"
              onClick={onOpenSettings}
              title="修改班级名称与课堂参数"
            >
              {settings.className || '静守班级'}
            </button>
            <button
              type="button"
              className={`source-chip ${isDemo ? 'is-demo' : micActive ? 'is-live' : 'is-waiting'}`}
              onClick={!isDemo && !micActive ? onRequestMic : onOpenSettings}
              title={!isDemo && !micActive ? '点击立即请求麦克风授权' : '点击打开音频采集设置'}
            >
              {isDemo ? <FlaskConical size={11} /> : <Mic size={11} />}
              <span className="source-dot" />
              <span className="source-label">{sourceLabel}</span>
            </button>
          </div>
        </div>
      </div>

      <nav className="theme-tabs" aria-label="视觉主题切换">
        {THEME_LIST.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`theme-tab ${settings.theme === t.id ? 'active' : ''}`}
            onClick={() => onSelectTheme(t.id)}
            title={`${t.name} — ${t.subtitle}（快捷键 ${t.shortcut}）`}
          >
            {renderThemeIcon(t.id)}
            <span>{t.name}</span>
          </button>
        ))}
      </nav>

      <div className="hud-actions">
        <button
          type="button"
          className={`btn btn-primary start-btn ${running ? 'is-running' : ''}`}
          onClick={onToggleRun}
          title="开始或暂停监测（Space）"
        >
          {running ? <Pause size={15} /> : <Play size={15} />}
          <span>{running ? '暂停' : '开始守护'}</span>
        </button>

        <span className="hud-divider" aria-hidden="true" />

        <button
          type="button"
          className="btn icon-btn hud-icon-btn hud-lab-btn"
          onClick={onOpenAcousticLab}
          title="声学工程实验室：示波器 · 频谱瀑布 · 测试发生器（L）"
        >
          <AudioWaveform size={16} />
        </button>

        <button
          type="button"
          className="btn icon-btn hud-icon-btn"
          onClick={onOpenCalibration}
          title="3 秒环境底噪校准（C）"
        >
          <SlidersHorizontal size={16} />
        </button>

        <button
          type="button"
          className="btn icon-btn hud-icon-btn"
          onClick={onOpenReport}
          title="课堂安静报告与导出（R）"
        >
          <BarChart3 size={16} />
        </button>

        <button
          type="button"
          className={`btn icon-btn hud-icon-btn ${isMuted ? 'is-muted' : ''}`}
          onClick={onToggleMute}
          title={isMuted ? '提醒音已静音 · 点击恢复（M）' : '提醒音已开启 · 点击静音（M）'}
        >
          {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>

        <button
          type="button"
          className="btn icon-btn hud-icon-btn"
          onClick={onToggleDisplayMode}
          title={settings.displayMode === 'dark' ? '切换明亮教室模式' : '切换护眼投影模式'}
        >
          {settings.displayMode === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <button
          type="button"
          className="btn icon-btn hud-icon-btn"
          onClick={onOpenSettings}
          title="课堂设置、音频源与快捷键"
        >
          <Settings size={16} />
        </button>

        <button
          type="button"
          className="btn icon-btn hud-icon-btn"
          onClick={onToggleFullscreen}
          title="全屏沉浸投影（F）"
        >
          <Maximize2 size={16} />
        </button>
      </div>
    </header>
  );
};
