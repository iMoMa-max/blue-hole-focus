import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Cpu,
  Fish,
  Flame,
  Maximize2,
  Mic,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Target,
  Timer,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { AquariumLevelProgress, FISH_SPECIES } from '../core/aquarium';
import { formatDuration } from '../core/QuietEngine';
import {
  AppWorkMode,
  EngineSnapshot,
  GraphicsQualitySetting,
  QuietSettings,
  ResolvedRenderTier,
} from '../core/types';

const GRAPHICS_QUALITY_OPTIONS: { id: GraphicsQualitySetting; label: string; title: string }[] = [
  { id: 'auto', label: '自动', title: '默认极速 3D 烘焙渲染，全设备满帧流畅（推荐）' },
  { id: 'baked-3d', label: '极速 3D', title: '0 WebGL 占用的 3D 动态图集，学生机 / 平板稳定 60 帧' },
  { id: 'realtime-3d', label: '实时 3D', title: '实时 Three.js 三维转向与焦散（建议独立显卡 / Apple Silicon）' },
  { id: 'lite-2d', label: '经典 2D', title: '传统极简矢量 2D 鱼群与最轻量画质' },
];

const RENDER_TIER_LABELS: Record<ResolvedRenderTier, string> = {
  'baked-3d': '极速 3D',
  'realtime-3d': '实时 3D',
  'lite-2d': '经典 2D',
};

const TIMER_PRESETS = [
  { label: '5 分', seconds: 300 },
  { label: '10 分', seconds: 600 },
  { label: '15 分', seconds: 900 },
  { label: '25 分', seconds: 1500 },
  { label: '45 分', seconds: 2700 },
  { label: '自由', seconds: 0 },
];

interface ControlBarProps {
  snapshot: EngineSnapshot;
  workMode: AppWorkMode;
  micActive: boolean;
  liveDb: number;
  settings: QuietSettings;
  resolvedRenderTier?: ResolvedRenderTier;
  levelProgress: AquariumLevelProgress;
  catalogCount: number;
  onSwitchWorkMode: (mode: AppWorkMode) => void;
  onToggleRun: () => void;
  onStartChallenge: (seconds: number) => void;
  onResetSession: () => void;
  onToggleMute: () => void;
  onToggleLiveWave: () => void;
  onOpenCalibration: () => void;
  onOpenCatalog: (tab?: 'marinca' | 'levels') => void;
  onOpenReport: () => void;
  onOpenSettings: () => void;
  onToggleDisplayMode: () => void;
  onChangeGraphicsQuality?: (quality: GraphicsQualitySetting) => void;
  onToggleAmbientSound?: () => void;
  onToggleFullscreen: () => void;
  onRequestMic: () => void;
}

export const ControlBar: React.FC<ControlBarProps> = ({
  snapshot,
  workMode,
  micActive,
  liveDb,
  settings,
  resolvedRenderTier = 'baked-3d',
  levelProgress,
  catalogCount,
  onSwitchWorkMode,
  onToggleRun,
  onStartChallenge,
  onResetSession,
  onToggleMute,
  onToggleLiveWave,
  onOpenCalibration,
  onOpenCatalog,
  onOpenReport,
  onOpenSettings,
  onToggleDisplayMode,
  onChangeGraphicsQuality,
  onToggleAmbientSound,
  onToggleFullscreen,
  onRequestMic,
}) => {
  const [timerMenuOpen, setTimerMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [customMinutes, setCustomMinutes] = useState(
    Math.max(1, Math.round(settings.challengeDurationSeconds / 60) || 15),
  );
  const timerWrapRef = useRef<HTMLDivElement | null>(null);
  const toolsWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setCustomMinutes(Math.max(1, Math.round(settings.challengeDurationSeconds / 60) || 15));
  }, [settings.challengeDurationSeconds]);

  useEffect(() => {
    if (!timerMenuOpen && !toolsMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (timerMenuOpen && timerWrapRef.current && !timerWrapRef.current.contains(target)) {
        setTimerMenuOpen(false);
      }
      if (toolsMenuOpen && toolsWrapRef.current && !toolsWrapRef.current.contains(target)) {
        setToolsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTimerMenuOpen(false);
        setToolsMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [timerMenuOpen, toolsMenuOpen]);

  const running = snapshot.running;
  const isFocus = workMode === 'focus';
  const isMuted = settings.soundAlertMode === 'mute';
  const isLight = settings.displayMode === 'light';
  const { current, next, totalPoints, progress, isMaxLevel } = levelProgress;

  const isChallenge = snapshot.challengeRemainingSeconds !== null;
  const timerDisplay = isChallenge
    ? snapshot.challengeCompleted
      ? '已完成'
      : formatDuration(snapshot.challengeRemainingSeconds ?? 0)
    : formatDuration(snapshot.totalSeconds);

  const statusTone = !running ? 'idle' : isFocus ? 'quiet' : snapshot.status;
  const dbTone = !micActive
    ? 'is-waiting'
    : liveDb >= settings.breachDb
      ? 'is-danger'
      : liveDb >= settings.warningDb
        ? 'is-warn'
        : 'is-live';

  const sourceLabel = micActive ? `${liveDb.toFixed(1)} dB` : '待授权';

  const applyCustomMinutes = () => {
    const minutes = Math.min(180, Math.max(1, Math.round(Number(customMinutes) || 1)));
    onStartChallenge(minutes * 60);
    setTimerMenuOpen(false);
  };

  return (
    <header className="top-hud marine-lab-hud">
      <div className="marine-lab-ribbon glass-panel">
        {/* Left Cluster: Minimalist Brand + Compact Quiet/Focus Toggle + Live Acoustic Readout */}
        <div className="brand-group">
          <div className="brand-logo" title="蓝洞水族馆 · Blue Hole Focus">
            <Fish size={15} />
          </div>
          <span className="brand-name">蓝洞水族馆</span>

          <span className="hud-lab-sep" aria-hidden="true" />

          <div className="mode-switch-pill" role="tablist" aria-label="运行模式切换">
            <button
              type="button"
              role="tab"
              aria-selected={!isFocus}
              className={`mode-switch-btn ${!isFocus ? 'is-active is-quiet-mode' : ''}`}
              onClick={() => onSwitchWorkMode('quiet')}
              title="安静模式：教室噪音控制，麦克风实时监测，安静聚鱼、噪音吓走鱼群"
            >
              <Mic size={11} />
              <span>安静</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isFocus}
              className={`mode-switch-btn ${isFocus ? 'is-active is-focus-mode' : ''}`}
              onClick={() => onSwitchWorkMode('focus')}
              title="专注模式：纯沉浸专注计时软件，与环境噪音无关"
            >
              <Target size={11} />
              <span>专注</span>
            </button>
          </div>

          {!isFocus && (
            <button
              type="button"
              className={`source-chip ${dbTone} tabular-nums`}
              onClick={!micActive ? onRequestMic : onOpenCalibration}
              title={
                !micActive
                  ? '点击立即请求麦克风授权'
                  : `实时声压 ${liveDb.toFixed(1)} dB（警戒 ${settings.warningDb} / 超标 ${settings.breachDb}）· 点击快速校准`
              }
            >
              <span className="source-dot" />
              <span className="source-label">{sourceLabel}</span>
            </button>
          )}
        </div>

        {/* Center Cluster: Laboratory Depth Telemetry + Frameless Monospace Focus Clock */}
        <div className="hud-center-cluster">
          <button
            type="button"
            className="hud-level-bar"
            onClick={() => onOpenCatalog('levels')}
            title="查看蓝洞水族馆等级与稀有鱼出现概率表 (B)"
          >
            <div className="hud-level-top">
              <span className="hud-level-name">
                <i
                  className="hud-level-dot"
                  style={{ background: current.accentColor, boxShadow: `0 0 8px ${current.accentColor}` }}
                />
                Lv.{current.level} {current.name}
              </span>
              <span className="hud-level-pts tabular-nums">
                {isMaxLevel
                  ? `${totalPoints.toLocaleString()} · MAX`
                  : `${totalPoints.toLocaleString()}/${next?.minPoints.toLocaleString()}`}
              </span>
            </div>
            <div className="hud-level-track">
              <div
                className="hud-level-fill"
                style={{
                  width: `${Math.round(progress * 100)}%`,
                  background: `linear-gradient(90deg, #38bdf8, ${current.accentColor})`,
                  boxShadow: `0 0 10px ${current.accentColor}99`,
                }}
              />
            </div>
          </button>

          <span className="hud-lab-sep hud-center-sep" aria-hidden="true" />

          {/* Compact Monospace Timer Pill + Dropdown Popover */}
          <div className="hud-timer-wrap" ref={timerWrapRef}>
            <button
              type="button"
              className={`hud-timer-pill status-${statusTone} ${timerMenuOpen ? 'is-open' : ''}`}
              onClick={() => {
                setToolsMenuOpen(false);
                setTimerMenuOpen((open) => !open);
              }}
              title={
                isFocus
                  ? '点击设置专注倒计时目标与查看专注统计'
                  : '点击设置教室安静倒计时目标与查看监测统计'
              }
              aria-expanded={timerMenuOpen}
            >
              <span className={`hud-timer-dot status-${statusTone}`} />
              <strong className="hud-timer-val tabular-nums">{timerDisplay}</strong>
              {running && !isFocus && (
                <span className="hud-timer-streak tabular-nums">
                  安静 {formatDuration(snapshot.quietSeconds)}
                </span>
              )}
              {running && isFocus && isChallenge && snapshot.totalSeconds > 0 && (
                <span className="hud-timer-streak tabular-nums">
                  已专注 {formatDuration(snapshot.totalSeconds)}
                </span>
              )}
              <ChevronDown size={12} className="hud-timer-caret" />
              {isChallenge && (
                <span className="hud-timer-bar" aria-hidden="true">
                  <i style={{ width: `${Math.round(snapshot.challengeProgress * 100)}%` }} />
                </span>
              )}
            </button>

            {timerMenuOpen && (
              <div className="hud-timer-popover glass-panel">
                <div className="hud-timer-pop-head">
                  <span>{isFocus ? '专注时长目标' : '教室安静时长目标'}</span>
                  <small className="tabular-nums">
                    {isChallenge ? '倒计时模式' : '自由正计时'}
                  </small>
                </div>

                <div className="hud-timer-presets">
                  {TIMER_PRESETS.map((preset) => (
                    <button
                      key={preset.seconds}
                      type="button"
                      className={`hud-timer-preset ${
                        settings.challengeDurationSeconds === preset.seconds ? 'is-active' : ''
                      }`}
                      onClick={() => {
                        onStartChallenge(preset.seconds);
                        setTimerMenuOpen(false);
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="hud-timer-custom">
                  <label htmlFor="hud-custom-minutes">自定义</label>
                  <input
                    id="hud-custom-minutes"
                    type="number"
                    min={1}
                    max={180}
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(Number(e.target.value))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applyCustomMinutes();
                      if (e.key === 'Escape') setTimerMenuOpen(false);
                    }}
                  />
                  <span>分钟</span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={applyCustomMinutes}
                    style={{ padding: '4px 10px', fontSize: '11px' }}
                  >
                    应用
                  </button>
                </div>

                {isFocus ? (
                  <div className="hud-timer-stats">
                    <div className="hud-timer-stat">
                      <span>
                        <Timer size={12} /> 累计专注
                      </span>
                      <strong className="tabular-nums">
                        {formatDuration(snapshot.totalSeconds)}
                      </strong>
                    </div>
                    <div className="hud-timer-stat">
                      <span>
                        <Target size={12} className="is-quiet" /> 目标进度
                      </span>
                      <strong className="tabular-nums">
                        {isChallenge
                          ? `${Math.round(snapshot.challengeProgress * 100)}%`
                          : '自由潜行'}
                      </strong>
                    </div>
                    <div className="hud-timer-stat">
                      <span>
                        <Sparkles size={12} className="is-warn" /> 专注能量
                      </span>
                      <strong className="tabular-nums">+{snapshot.earnedEnergy}</strong>
                    </div>
                    <div className="hud-timer-stat">
                      <span>
                        <Fish size={12} className="is-quiet" /> 当前模式
                      </span>
                      <strong>专注 · 无噪</strong>
                    </div>
                  </div>
                ) : (
                  <div className="hud-timer-stats">
                    <div className="hud-timer-stat">
                      <span>
                        <Timer size={12} /> 有效安静
                      </span>
                      <strong className="tabular-nums">
                        {formatDuration(snapshot.quietSeconds)}
                      </strong>
                    </div>
                    <div className="hud-timer-stat">
                      <span>
                        <Award size={12} className="is-quiet" /> 安静率
                      </span>
                      <strong className="tabular-nums">{snapshot.quietRate.toFixed(1)}%</strong>
                    </div>
                    <div className="hud-timer-stat">
                      <span>
                        <Flame size={12} className="is-warn" /> 连续安静
                      </span>
                      <strong className="tabular-nums">
                        {formatDuration(snapshot.currentStreakSeconds)}
                      </strong>
                    </div>
                    <div className="hud-timer-stat">
                      <span>
                        <ShieldAlert
                          size={12}
                          className={snapshot.breachCount > 0 ? 'is-danger' : ''}
                        />{' '}
                        超标
                      </span>
                      <strong className="tabular-nums">{snapshot.breachCount} 次</strong>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className="btn hud-timer-reset-btn"
                  onClick={() => {
                    setTimerMenuOpen(false);
                    onResetSession();
                  }}
                >
                  <RotateCcw size={12} />
                  重新开始本局（积分归零，保留图鉴）
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Cluster: Primary Action + Marinca Atlas Pill + 4 Clean Utility Icons */}
        <div className="hud-actions">
          <button
            type="button"
            className={`btn start-btn ${running ? 'is-running' : 'btn-primary'}`}
            onClick={onToggleRun}
            title={isFocus ? '开始或暂停专注计时（Space）' : '开始或暂停教室安静监测（Space）'}
          >
            {running ? <Pause size={13} /> : <Play size={13} />}
            <span>{running ? '暂停' : isFocus ? '开始专注' : '开始监测'}</span>
          </button>

          <button
            type="button"
            className="btn hud-catalog-btn"
            onClick={() => onOpenCatalog('marinca')}
            title="蓝洞海洋图鉴 & 等级概率表（B）"
          >
            <BookOpen size={13} />
            <span>图鉴</span>
            <em className="hud-catalog-count tabular-nums">
              {catalogCount}/{FISH_SPECIES.length}
            </em>
          </button>

          <span className="hud-lab-sep hud-actions-sep" aria-hidden="true" />

          <div className="hud-tools-dock">
            {!isFocus ? (
              <button
                type="button"
                className={`btn icon-btn hud-icon-btn ${settings.showLiveWave ? 'is-active' : ''}`}
                onClick={onToggleLiveWave}
                title={settings.showLiveWave ? '隐藏底部实时声浪（W）' : '展开底部实时声浪（W）'}
                aria-pressed={settings.showLiveWave}
              >
                <Waves size={15} />
              </button>
            ) : (
              onToggleAmbientSound && (
                <button
                  type="button"
                  className={`btn icon-btn hud-icon-btn ${settings.ambientSoundEnabled ? 'is-active' : ''}`}
                  onClick={onToggleAmbientSound}
                  title={
                    settings.ambientSoundEnabled
                      ? '关闭深海白噪音（水下水流与气泡声景）'
                      : '开启深海白噪音（水下水流与气泡声景）'
                  }
                  aria-pressed={settings.ambientSoundEnabled}
                >
                  {settings.ambientSoundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                </button>
              )
            )}

            <button
              type="button"
              className="btn icon-btn hud-icon-btn"
              onClick={onOpenReport}
              title={isFocus ? '专注统计报告与导出（R）' : '教室安静报告与导出（R）'}
            >
              <BarChart3 size={15} />
            </button>

            {/* Quick Tools & Settings Popover Trigger (houses Calibration, Mute, Theme & Full Settings) */}
            <div className="hud-tools-wrap" ref={toolsWrapRef}>
              <button
                type="button"
                className={`btn icon-btn hud-icon-btn ${toolsMenuOpen ? 'is-active' : ''}`}
                onClick={() => {
                  setTimerMenuOpen(false);
                  setToolsMenuOpen((open) => !open);
                }}
                title="更多工具与水族馆设置（底噪校准 / 提醒音 / 主题 / 高级设置）"
                aria-expanded={toolsMenuOpen}
                aria-haspopup="menu"
              >
                <SlidersHorizontal size={15} />
                {!isFocus && isMuted && (
                  <span className="hud-icon-badge-dot" aria-label="提醒音已静音" />
                )}
              </button>

              {toolsMenuOpen && (
                <div className="hud-tools-popover glass-panel" role="menu">
                  <div className="hud-tools-pop-head">
                    <span>快捷实验室工具</span>
                    <small>{isFocus ? '专注模式' : '安静模式'}</small>
                  </div>

                  {!isFocus && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className="hud-tool-row"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          onOpenCalibration();
                        }}
                      >
                        <span className="hud-tool-row-left">
                          <Mic size={14} className="hud-tool-icon is-cyan" />
                          <span>
                            <strong>3 秒环境底噪校准</strong>
                            <small>当前底噪 {settings.baselineDb} dB · 警戒 {settings.warningDb} dB</small>
                          </span>
                        </span>
                        <kbd className="hud-tool-kbd">C</kbd>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        className="hud-tool-row"
                        onClick={onToggleMute}
                      >
                        <span className="hud-tool-row-left">
                          {isMuted ? (
                            <VolumeX size={14} className="hud-tool-icon is-muted" />
                          ) : (
                            <Volume2 size={14} className="hud-tool-icon is-emerald" />
                          )}
                          <span>
                            <strong>声学提醒音</strong>
                            <small>{isMuted ? '当前已静音' : '噪音惊吓时柔和提示'}</small>
                          </span>
                        </span>
                        <span className={`hud-tool-state-pill ${isMuted ? 'is-off' : 'is-on'}`}>
                          {isMuted ? '静音' : '开启'}
                        </span>
                      </button>
                    </>
                  )}

                  {onToggleAmbientSound && (
                    <button
                      type="button"
                      role="menuitem"
                      className="hud-tool-row"
                      onClick={onToggleAmbientSound}
                    >
                      <span className="hud-tool-row-left">
                        <Waves
                          size={14}
                          className={`hud-tool-icon ${settings.ambientSoundEnabled ? 'is-cyan' : 'is-muted'}`}
                        />
                        <span>
                          <strong>深海白噪音声景</strong>
                          <small>
                            {!isFocus && micActive
                              ? '安静模式收音中自动暂停防干扰'
                              : settings.ambientSoundEnabled
                                ? '深海低频水流与气泡声播放中'
                                : '纯合成水下白噪音（专注推荐）'}
                          </small>
                        </span>
                      </span>
                      <span
                        className={`hud-tool-state-pill ${settings.ambientSoundEnabled && (isFocus || !micActive) ? 'is-on' : 'is-off'}`}
                      >
                        {!isFocus && micActive
                          ? '防干扰'
                          : settings.ambientSoundEnabled
                            ? '开启'
                            : '关闭'}
                      </span>
                    </button>
                  )}

                  <div className="hud-tool-theme-row">
                    <span className="hud-tool-row-left">
                      {isLight ? (
                        <Sun size={14} className="hud-tool-icon is-amber" />
                      ) : (
                        <Moon size={14} className="hud-tool-icon is-cyan" />
                      )}
                      <span>
                        <strong>界面主题</strong>
                        <small>{isLight ? '明亮水色（日间投影）' : '深海护眼（暗色）'}</small>
                      </span>
                    </span>
                    <button
                      type="button"
                      className="hud-theme-switch"
                      onClick={onToggleDisplayMode}
                      title="切换深海护眼 / 明亮水色主题"
                    >
                      <span className={!isLight ? 'is-selected' : ''}>深海</span>
                      <span className={isLight ? 'is-selected' : ''}>水色</span>
                    </button>
                  </div>

                  {onChangeGraphicsQuality && (
                    <div className="hud-perf-section">
                      <div className="hud-perf-head">
                        <span className="hud-tool-row-left">
                          <Cpu size={14} className="hud-tool-icon is-emerald" />
                          <span>
                            <strong>画面性能</strong>
                            <small>
                              {settings.graphicsQuality === 'auto'
                                ? `自动 · ${RENDER_TIER_LABELS[resolvedRenderTier]}`
                                : `手动 · ${RENDER_TIER_LABELS[resolvedRenderTier]}`}
                            </small>
                          </span>
                        </span>
                      </div>
                      <div className="hud-perf-grid" role="group" aria-label="画面性能模式">
                        {GRAPHICS_QUALITY_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={`hud-perf-btn ${
                              settings.graphicsQuality === opt.id ? 'is-active' : ''
                            }`}
                            onClick={() => onChangeGraphicsQuality(opt.id)}
                            title={opt.title}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="hud-tools-divider" />

                  <button
                    type="button"
                    role="menuitem"
                    className="hud-tool-row hud-tool-row--settings"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      onOpenSettings();
                    }}
                  >
                    <span className="hud-tool-row-left">
                      <Settings size={14} className="hud-tool-icon is-cyan" />
                      <span>
                        <strong>完整水族馆设置</strong>
                        <small>聚鱼间隔 · 灵敏度 · 麦克风 · 快捷键</small>
                      </span>
                    </span>
                    <ChevronRight size={14} className="hud-tool-arrow" />
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn icon-btn hud-icon-btn hud-fullscreen-btn"
              onClick={onToggleFullscreen}
              title="全屏沉浸投影（F）"
            >
              <Maximize2 size={15} />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
