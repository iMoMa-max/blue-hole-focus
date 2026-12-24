import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Compass,
  Cpu,
  Download,
  Fish,
  Keyboard,
  Mic,
  RotateCcw,
  Sliders,
  Target,
  Upload,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { AudioInputDevice } from '../audio/AudioMonitor';
import {
  AQUARIUM_MAX_NOISE_FLEE_COUNT,
  AQUARIUM_MAX_SPAWN_INTERVAL_SEC,
  AQUARIUM_MIN_NOISE_FLEE_COUNT,
  AQUARIUM_MIN_SPAWN_INTERVAL_SEC,
  clampNoiseFleeCount,
  clampSpawnIntervalSec,
  computeThresholdsForSensitivity,
  NOISE_SENSITIVITY_PRESETS,
} from '../core/aquarium';
import { getNativeBridge, NativeAudioDebugInfo } from '../core/nativeBridge';
import { clampNumber } from '../core/QuietEngine';
import {
  AppWorkMode,
  GraphicsQualitySetting,
  QuietSettings,
  ResolvedRenderTier,
  SoundAlertMode,
} from '../core/types';

interface SettingsDrawerProps {
  open: boolean;
  settings: QuietSettings;
  resolvedRenderTier?: ResolvedRenderTier;
  workMode: AppWorkMode;
  devices: AudioInputDevice[];
  selectedDeviceId: string;
  onChangeDevice: (deviceId: string) => void;
  onSwitchWorkMode: (mode: AppWorkMode) => void;
  onUpdateSettings: (patch: Partial<QuietSettings>) => void;
  onPreviewSound: (mode: SoundAlertMode) => void;
  onTestScare: () => void;
  onExportArchive?: () => void;
  onImportArchive?: (rawJson: string) => void;
  onResetSession: () => void;
  onResetAquarium: () => void;
  onClose: () => void;
}

const GRAPHICS_MODES: { id: GraphicsQualitySetting; label: string; desc: string }[] = [
  { id: 'auto', label: '自动（推荐）', desc: '全设备默认极速 3D，零卡顿 60 帧' },
  { id: 'baked-3d', label: '极速 3D', desc: '高清 3D 烘焙动态图集 · 零 WebGL 负担' },
  { id: 'realtime-3d', label: '实时 3D', desc: '实时 Three.js 网格 · 适合独显 / Apple Silicon' },
  { id: 'lite-2d', label: '经典 2D', desc: '纯净矢量 2D · 超低功耗兼容模式' },
];

const RESOLVED_TIER_LABEL: Record<ResolvedRenderTier, string> = {
  'baked-3d': '极速 3D',
  'realtime-3d': '实时 3D',
  'lite-2d': '经典 2D',
};

const SOUND_MODES: { id: SoundAlertMode; label: string; desc: string }[] = [
  { id: 'mute', label: '纯视觉静音', desc: '仅用鱼群受惊游走与声波涟漪提醒，不发声' },
  { id: 'chime', label: '清脆风铃', desc: '明亮金属风铃轻拂连音，清脆悦耳不刺耳' },
  { id: 'woodfish', label: '木鱼轻叩', desc: '空心檀木木鱼一记“笃”声，沉稳温润' },
  { id: 'shush', label: '轻声“嘘”声', desc: '柔和自然的人声气音“Shhh~”示意安静' },
];

const SPAWN_PRESETS = [10, 15, 30, 60, 120];
const FLEE_PRESETS = [1, 5, 10, 15, 20];
const SENSITIVITY_IDS: ('high' | 'normal' | 'gentle')[] = ['high', 'normal', 'gentle'];

const QUIET_SHORTCUTS = [
  ['Space', '开始 / 暂停'],
  ['B', '图鉴 & 概率'],
  ['W', '声浪开关'],
  ['M', '静音 / 恢复'],
  ['C', '环境校准'],
  ['R', '安静战报'],
  ['F', '全屏沉浸'],
];

const FOCUS_SHORTCUTS = [
  ['Space', '开始 / 暂停'],
  ['B', '图鉴 & 概率'],
  ['R', '专注报告'],
  ['F', '全屏沉浸'],
];

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  settings,
  resolvedRenderTier = 'baked-3d',
  workMode,
  devices,
  selectedDeviceId,
  onChangeDevice,
  onSwitchWorkMode,
  onUpdateSettings,
  onPreviewSound,
  onTestScare,
  onExportArchive,
  onImportArchive,
  onResetSession,
  onResetAquarium,
  onClose,
}) => {
  const archiveInputRef = useRef<HTMLInputElement | null>(null);
  const [nativeDebug, setNativeDebug] = useState<NativeAudioDebugInfo | null>(null);
  const isFocus = workMode === 'focus';

  useEffect(() => {
    if (!open || isFocus) return;
    const bridge = getNativeBridge();
    if (!bridge?.getAudioDebugInfo) return;
    const poll = () => {
      bridge.getAudioDebugInfo?.().then(setNativeDebug).catch(() => {});
    };
    poll();
    const t = window.setInterval(poll, 500);
    return () => window.clearInterval(t);
  }, [open, isFocus]);

  if (!open) return null;

  const activeShortcuts = isFocus ? FOCUS_SHORTCUTS : QUIET_SHORTCUTS;

  const applySensitivityPreset = (id: 'high' | 'normal' | 'gentle') => {
    const next = computeThresholdsForSensitivity(settings.baselineDb, id);
    onUpdateSettings({
      aquariumSensitivity: id,
      warningDb: next.warningDb,
      breachDb: next.breachDb,
      graceSeconds: next.graceSeconds,
    });
  };

  return (
    <div
      className="modal-backdrop"
      style={{ justifyContent: 'flex-end', padding: 0 }}
      onClick={onClose}
    >
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sliders size={18} style={{ color: '#38bdf8' }} />
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
              {isFocus ? '专注模式与水族馆设置' : '安静模式与水族馆设置'}
            </h2>
          </div>
          <button type="button" className="btn icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Work Mode Switcher: Quiet Mode (classroom noise) vs Focus Mode (pure focus app) */}
        <section
          className="glass-card"
          style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <Compass size={15} style={{ color: '#38bdf8' }} />
            <span>运行模式</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <button
              type="button"
              className={`btn mode-card-btn ${!isFocus ? 'btn-active' : ''}`}
              onClick={() => onSwitchWorkMode('quiet')}
            >
              <span className="mode-card-title">
                <Mic size={13} />
                安静模式
              </span>
              <span className="mode-card-desc">教室噪音控制 · 实时分贝监测，噪音惊吓扣分</span>
            </button>
            <button
              type="button"
              className={`btn mode-card-btn ${isFocus ? 'btn-active' : ''}`}
              onClick={() => onSwitchWorkMode('focus')}
            >
              <span className="mode-card-title">
                <Target size={13} />
                专注模式
              </span>
              <span className="mode-card-desc">纯沉浸专注软件 · 无需麦克风，与噪音无关</span>
            </button>
          </div>
        </section>

        {/* Adaptive 3D / 2D Graphics Performance Switcher */}
        <section
          className="glass-card"
          style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
              <Cpu size={15} style={{ color: '#34d399' }} />
              <span>画面性能</span>
            </div>
            <span className="settings-perf-badge">
              {settings.graphicsQuality === 'auto'
                ? `自动 · ${RESOLVED_TIER_LABEL[resolvedRenderTier]}`
                : RESOLVED_TIER_LABEL[resolvedRenderTier]}
            </span>
          </div>

          <div className="settings-perf-grid">
            {GRAPHICS_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`btn mode-card-btn settings-perf-btn ${
                  settings.graphicsQuality === m.id ? 'btn-active' : ''
                }`}
                onClick={() => onUpdateSettings({ graphicsQuality: m.id })}
              >
                <span className="mode-card-title">{m.label}</span>
                <span className="mode-card-desc">{m.desc}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Core Aquarium Rules */}
        <section
          className="glass-card"
          style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <Fish size={15} style={{ color: '#38bdf8' }} />
            <span>{isFocus ? '专注养成规则' : '水族馆养成与噪音规则'}</span>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
              <span>{isFocus ? '专注加入 1 条新鱼所需时长' : '安静加入 1 条新鱼所需时长'}</span>
              <span className="tabular-nums" style={{ fontWeight: 700, color: '#67e8f9' }}>
                {settings.aquariumSpawnIntervalSec} 秒
              </span>
            </div>
            <input
              type="range"
              min={AQUARIUM_MIN_SPAWN_INTERVAL_SEC}
              max={AQUARIUM_MAX_SPAWN_INTERVAL_SEC}
              step={5}
              value={settings.aquariumSpawnIntervalSec}
              onChange={(e) =>
                onUpdateSettings({
                  aquariumSpawnIntervalSec: clampSpawnIntervalSec(Number(e.target.value)),
                })
              }
            />
            <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
              {SPAWN_PRESETS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={`btn ${settings.aquariumSpawnIntervalSec === sec ? 'btn-active' : ''}`}
                  style={{ padding: '4px 8px', fontSize: '11px' }}
                  onClick={() => onUpdateSettings({ aquariumSpawnIntervalSec: sec })}
                >
                  {sec}秒
                </button>
              ))}
            </div>
          </div>

          {!isFocus && (
            <>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
                  <span>每次超标吓走的鱼数量（1–20 尾）</span>
                  <span className="tabular-nums" style={{ fontWeight: 700, color: '#fda4af' }}>
                    {settings.aquariumNoiseFleeCount} 尾 / 次
                  </span>
                </div>
                <input
                  type="range"
                  min={AQUARIUM_MIN_NOISE_FLEE_COUNT}
                  max={AQUARIUM_MAX_NOISE_FLEE_COUNT}
                  step={1}
                  value={settings.aquariumNoiseFleeCount}
                  onChange={(e) =>
                    onUpdateSettings({
                      aquariumNoiseFleeCount: clampNoiseFleeCount(Number(e.target.value)),
                    })
                  }
                />
                <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                  {FLEE_PRESETS.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      className={`btn ${settings.aquariumNoiseFleeCount === cnt ? 'btn-active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: '11px' }}
                      onClick={() => onUpdateSettings({ aquariumNoiseFleeCount: cnt })}
                    >
                      {cnt}尾
                    </button>
                  ))}
                </div>
              </div>

              {/* Unified Noise Sensitivity + Thresholds (Warning & Scare/Breach dB) */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '9px',
                  padding: '10px',
                  borderRadius: '10px',
                  background: 'var(--bg-inset)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
                  <span style={{ fontWeight: 700 }}>鱼群对噪音的敏感度与阈值</span>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    {settings.aquariumSensitivity === 'custom'
                      ? '自定义阈值'
                      : NOISE_SENSITIVITY_PRESETS[settings.aquariumSensitivity].label}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                  {SENSITIVITY_IDS.map((id) => {
                    const preset = NOISE_SENSITIVITY_PRESETS[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`btn ${settings.aquariumSensitivity === id ? 'btn-active' : ''}`}
                        style={{ padding: '6px 8px', fontSize: '12px' }}
                        onClick={() => applySensitivityPreset(id)}
                        title={preset.desc}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>警戒阈值（高于此暂停安静计时）</span>
                    <span className="tabular-nums" style={{ fontWeight: 700, color: '#fbbf24' }}>
                      {settings.warningDb} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={26}
                    max={90}
                    value={settings.warningDb}
                    onChange={(e) => {
                      const nextWarn = Number(e.target.value);
                      onUpdateSettings({
                        aquariumSensitivity: 'custom',
                        presetId: 'custom',
                        warningDb: nextWarn,
                        breachDb: Math.max(nextWarn + 4, settings.breachDb),
                      });
                    }}
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>吓跑阈值（达到即吓走鱼群并提醒）</span>
                    <span className="tabular-nums" style={{ fontWeight: 700, color: '#f87171' }}>
                      {settings.breachDb} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={32}
                    max={96}
                    value={settings.breachDb}
                    onChange={(e) => {
                      const nextBreach = Number(e.target.value);
                      onUpdateSettings({
                        aquariumSensitivity: 'custom',
                        presetId: 'custom',
                        warningDb: Math.min(settings.warningDb, nextBreach - 4),
                        breachDb: nextBreach,
                      });
                    }}
                  />
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                <span>显示底部实时声浪条</span>
                <input
                  type="checkbox"
                  checked={settings.showLiveWave}
                  onChange={(e) => onUpdateSettings({ showLiveWave: e.target.checked })}
                />
              </label>

              <button
                type="button"
                className="btn btn-danger"
                onClick={onTestScare}
                style={{ justifyContent: 'center', fontSize: '12px', padding: '8px 10px' }}
                title={`模拟噪音超标，立即吓走 ${settings.aquariumNoiseFleeCount} 尾鱼并触发提示音`}
              >
                <Zap size={13} />
                吓走测试（吓走 {settings.aquariumNoiseFleeCount} 尾鱼 + 提示音）
              </button>
            </>
          )}
        </section>

        {/* Focus Space / Class Name */}
        <section
          className="glass-card"
          style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}
        >
          <label style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>
            {isFocus
              ? '专注主题 / 空间名称（显示在专注报告与海报中）'
              : '教室 / 班级名称（显示在安静战报与海报中）'}
          </label>
          <input
            type="text"
            value={settings.className}
            maxLength={24}
            onChange={(e) => onUpdateSettings({ className: e.target.value })}
            placeholder={isFocus ? '例如：深海阅读 · 晚间沉浸专注' : '例如：蓝洞晚自习 · 三年二班'}
          />
        </section>

        {/* Microphone Settings (Quiet Mode only) */}
        {!isFocus && (
          <section
            className="glass-card"
            style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
              <Mic size={15} style={{ color: '#34d399' }} />
              <span>安静模式 · 麦克风采集与增益</span>
            </div>

            {devices.length > 0 && (
              <select
                value={selectedDeviceId}
                onChange={(e) => onChangeDevice(e.target.value)}
              >
                <option value="">系统默认麦克风</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            )}

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span>麦克风增益基准偏移</span>
                <span className="tabular-nums" style={{ fontWeight: 700 }}>
                  {settings.micGainOffset}
                </span>
              </div>
              <input
                type="range"
                min={65}
                max={135}
                value={settings.micGainOffset}
                onChange={(e) => onUpdateSettings({ micGainOffset: Number(e.target.value) })}
              />
            </div>

            {nativeDebug && (
              <div
                style={{
                  fontSize: '11px',
                  color: 'var(--text-secondary)',
                  background: 'rgba(148, 163, 184, 0.08)',
                  borderRadius: '8px',
                  padding: '7px 10px',
                  lineHeight: 1.5,
                }}
              >
                <div>
                  系统收音：{nativeDebug.running ? '运行中' : '未运行'}（权限 {nativeDebug.permission}）
                </div>
                <div>
                  设备：{nativeDebug.device} · 帧数 {nativeDebug.frames} · 原始{' '}
                  {nativeDebug.rawDbfs.toFixed(1)} dBFS（→{' '}
                  {clampNumber(nativeDebug.rawDbfs + settings.micGainOffset, 10, 108).toFixed(1)} dB）
                </div>
              </div>
            )}
          </section>
        )}

        {/* Sound Notification (Quiet Mode only — fires when fish are scared away) */}
        {!isFocus && (
          <section
            className="glass-card"
            style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
              <Bell size={15} style={{ color: '#fbbf24' }} />
              <span>鱼被吓走时温和提醒音效</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {SOUND_MODES.map((m) => (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <button
                    type="button"
                    className={`btn ${settings.soundAlertMode === m.id ? 'btn-active' : ''}`}
                    onClick={() => {
                      onUpdateSettings({ soundAlertMode: m.id });
                      if (m.id !== 'mute') onPreviewSound(m.id);
                    }}
                    style={{
                      flex: 1,
                      justifyContent: 'flex-start',
                      textAlign: 'left',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: '2px',
                    }}
                  >
                    <span style={{ fontSize: '12px', fontWeight: 700 }}>{m.label}</span>
                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 400 }}>
                      {m.desc}
                    </span>
                  </button>
                  {m.id !== 'mute' && (
                    <button
                      type="button"
                      className="btn icon-btn"
                      onClick={() => onPreviewSound(m.id)}
                      title="试听提示音"
                    >
                      <Volume2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span>提示音音量</span>
                <span className="tabular-nums" style={{ fontWeight: 700 }}>
                  {Math.round(settings.alertVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.0}
                step={0.05}
                value={settings.alertVolume}
                onChange={(e) => onUpdateSettings({ alertVolume: Number(e.target.value) })}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span>防刷屏提醒冷却时长</span>
                <span className="tabular-nums" style={{ fontWeight: 700 }}>
                  {settings.alertCooldownSeconds} 秒
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={30}
                step={1}
                value={settings.alertCooldownSeconds}
                onChange={(e) => onUpdateSettings({ alertCooldownSeconds: Number(e.target.value) })}
              />
            </div>
          </section>
        )}

        {/* Procedural Underwater Ambient Soundscape */}
        <section
          className="glass-card"
          style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
              <Volume2 size={15} style={{ color: '#38bdf8' }} />
              <span>蓝洞水下白噪音（沉浸声景）</span>
            </div>
            <input
              type="checkbox"
              checked={settings.ambientSoundEnabled}
              onChange={(e) => onUpdateSettings({ ambientSoundEnabled: e.target.checked })}
              aria-label="开启蓝洞水下白噪音"
            />
          </div>

          <p style={{ margin: 0, fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            实时合成深海低频水流、礁石微气泡与偶发远处座头鲸回响，音色会随水域深度（Lv.1–Lv.6）渐变沉静。
            {!isFocus && '（安静模式开启麦克风收音时将自动静音，避免回声干扰分贝计）'}
          </p>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
              <span>白噪音音量</span>
              <span className="tabular-nums" style={{ fontWeight: 700 }}>
                {Math.round(settings.ambientVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1.0}
              step={0.05}
              value={settings.ambientVolume}
              onChange={(e) => onUpdateSettings({ ambientVolume: Number(e.target.value) })}
            />
          </div>
        </section>

        {/* Shortcuts, Backup & Resets */}
        <section
          className="glass-card"
          style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <Keyboard size={15} style={{ color: '#a78bfa' }} />
            <span>快捷键、档案备份与重置</span>
          </div>
          <div className="shortcut-grid">
            {activeShortcuts.map(([key, action]) => (
              <div key={key} className="shortcut-item">
                <kbd>{key}</kbd>
                <span>{action}</span>
              </div>
            ))}
          </div>

          {(onExportArchive || onImportArchive) && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '2px' }}>
              {onExportArchive && (
                <button
                  type="button"
                  className="btn"
                  onClick={onExportArchive}
                  style={{ justifyContent: 'center', fontSize: '12px' }}
                  title="导出已解锁百鱼图鉴与历史记录为 JSON 文件"
                >
                  <Download size={13} />
                  导出海洋档案
                </button>
              )}
              {onImportArchive && (
                <>
                  <input
                    ref={archiveInputRef}
                    type="file"
                    accept=".json,application/json"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      void file
                        .text()
                        .then((text) => onImportArchive(text))
                        .catch(() => {});
                    }}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => archiveInputRef.current?.click()}
                    style={{ justifyContent: 'center', fontSize: '12px' }}
                    title="从 JSON 备份文件恢复海洋图鉴与专注记录"
                  >
                    <Upload size={13} />
                    导入海洋档案
                  </button>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            className="btn"
            onClick={onResetSession}
            style={{ justifyContent: 'center', marginTop: '2px' }}
          >
            <RotateCcw size={14} />
            重新开始本局（保留图鉴）
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={onResetAquarium}
            style={{ justifyContent: 'center' }}
          >
            <RotateCcw size={14} />
            重置海洋图鉴收集（清空 0/100）
          </button>
        </section>
      </aside>
    </div>
  );
};
