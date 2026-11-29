import React from 'react';
import {
  BarChart3,
  BookOpen,
  Compass,
  Fish,
  FlaskConical,
  Maximize2,
  Mic,
  Moon,
  Pause,
  Play,
  Settings,
  SlidersHorizontal,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AudioSourceMode } from '../audio/AudioMonitor';
import { AquariumLevelProgress } from '../core/aquarium';
import { QuietSettings } from '../core/types';

interface ControlBarProps {
  running: boolean;
  audioMode: AudioSourceMode;
  micActive: boolean;
  settings: QuietSettings;
  levelProgress: AquariumLevelProgress;
  onToggleRun: () => void;
  onToggleMute: () => void;
  onOpenCalibration: () => void;
  onOpenCatalog: (tab?: 'marinca' | 'levels') => void;
  onOpenReport: () => void;
  onOpenSettings: () => void;
  onToggleDisplayMode: () => void;
  onToggleFullscreen: () => void;
  onRequestMic: () => void;
}

export const ControlBar: React.FC<ControlBarProps> = ({
  running,
  audioMode,
  micActive,
  settings,
  levelProgress,
  onToggleRun,
  onToggleMute,
  onOpenCalibration,
  onOpenCatalog,
  onOpenReport,
  onOpenSettings,
  onToggleDisplayMode,
  onToggleFullscreen,
  onRequestMic,
}) => {
  const isMuted = settings.soundAlertMode === 'mute';
  const isDemo = audioMode === 'demo';
  const sourceLabel = isDemo ? '无麦演示' : micActive ? '麦克风实时' : '麦克风待授权';
  const { current, next, totalPoints, progress, isMaxLevel } = levelProgress;

  return (
    <header className="top-hud glass-panel">
      <div className="brand-group">
        <div className="brand-logo" title="蓝洞水族馆 · Blue Hole Focus">
          <Fish size={20} />
        </div>
        <div className="brand-copy">
          <div className="brand-line">
            <span className="brand-name">蓝洞水族馆</span>
            <span className="brand-en">BLUE HOLE FOCUS</span>
          </div>
          <div className="brand-subline">
            <button
              type="button"
              className="class-chip"
              onClick={onOpenSettings}
              title="修改专注名称与水族馆参数"
            >
              {settings.className || '蓝洞专注班'}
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

      {/* Center: Dave-the-Diver Blue Hole Level & EXP Dive Bar */}
      <button
        type="button"
        className="hud-level-bar"
        onClick={() => onOpenCatalog('levels')}
        title="查看蓝洞水族馆等级与稀有鱼出现概率表 (B)"
      >
        <div className="hud-level-top">
          <span
            className="hud-level-badge"
            style={{
              color: current.accentColor,
              borderColor: `${current.accentColor}55`,
              background: `${current.accentColor}1a`,
            }}
          >
            <Compass size={12} />
            Lv.{current.level} {current.name}
          </span>
          <span className="hud-level-depth">{current.depthLabel}</span>
          <span className="hud-level-pts tabular-nums">
            {isMaxLevel ? `${totalPoints} 分 · MAX` : `${totalPoints} / ${next?.minPoints} 分`}
          </span>
        </div>
        <div className="hud-level-track">
          <div
            className="hud-level-fill"
            style={{
              width: `${Math.round(progress * 100)}%`,
              background: `linear-gradient(90deg, #38bdf8, ${current.accentColor})`,
            }}
          />
        </div>
      </button>

      <div className="hud-actions">
        <button
          type="button"
          className={`btn btn-primary start-btn ${running ? 'is-running' : ''}`}
          onClick={onToggleRun}
          title="开始或暂停专注监测（Space）"
        >
          {running ? <Pause size={15} /> : <Play size={15} />}
          <span>{running ? '暂停' : '开始下潜'}</span>
        </button>

        <span className="hud-divider" aria-hidden="true" />

        <button
          type="button"
          className="btn icon-btn hud-icon-btn"
          onClick={() => onOpenCatalog('marinca')}
          title="蓝洞海洋图鉴 & 等级概率表（B）"
        >
          <BookOpen size={16} />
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
          title="专注报告与导出（R）"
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
          title={settings.displayMode === 'dark' ? '切换明亮水色模式' : '切换深海护眼模式'}
        >
          {settings.displayMode === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <button
          type="button"
          className="btn icon-btn hud-icon-btn"
          onClick={onOpenSettings}
          title="水族馆规则、音频源与快捷键设置"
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
