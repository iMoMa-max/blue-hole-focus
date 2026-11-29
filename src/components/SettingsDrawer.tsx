import React, { useEffect, useState } from 'react';
import { Bell, Fish, Keyboard, Mic, RotateCcw, Sliders, Volume2, X } from 'lucide-react';
import { AudioInputDevice, AudioSourceMode } from '../audio/AudioMonitor';
import {
  AQUARIUM_MAX_NOISE_FLEE_COUNT,
  AQUARIUM_MAX_SPAWN_INTERVAL_SEC,
  AQUARIUM_MIN_NOISE_FLEE_COUNT,
  AQUARIUM_MIN_SPAWN_INTERVAL_SEC,
  clampNoiseFleeCount,
  clampSpawnIntervalSec,
} from '../core/aquarium';
import { getNativeBridge, NativeAudioDebugInfo } from '../core/nativeBridge';
import { clampNumber } from '../core/QuietEngine';
import { AquariumSensitivity, QuietSettings, SoundAlertMode } from '../core/types';

interface SettingsDrawerProps {
  open: boolean;
  settings: QuietSettings;
  audioMode: AudioSourceMode;
  devices: AudioInputDevice[];
  selectedDeviceId: string;
  onChangeDevice: (deviceId: string) => void;
  onSwitchAudioMode: (mode: AudioSourceMode) => void;
  onUpdateSettings: (patch: Partial<QuietSettings>) => void;
  onPreviewSound: (mode: SoundAlertMode) => void;
  onResetSession: () => void;
  onResetAquarium: () => void;
  onClose: () => void;
}

const SOUND_MODES: { id: SoundAlertMode; label: string; desc: string }[] = [
  { id: 'mute', label: '纯视觉静音', desc: '仅用鱼群受惊游走与声波涟漪提醒（推荐）' },
  { id: 'chime', label: '清脆风铃', desc: '轻柔双音阶提示，温和不刺耳' },
  { id: 'woodfish', label: '木鱼轻叩', desc: '一记温润的木质轻响，安静而不惊扰' },
  { id: 'shush', label: '轻声“嘘”声', desc: '模拟自然“Shhh~”轻声示意' },
  { id: 'voice', label: '中文语音提示', desc: '调用本地 TTS 轻声播报“请保持安静”' },
];

const SPAWN_PRESETS = [10, 15, 30, 60, 120];
const FLEE_PRESETS = [1, 2, 3, 5, 10];
const SENSITIVITY_OPTIONS: { id: AquariumSensitivity; label: string }[] = [
  { id: 'high', label: '高灵敏' },
  { id: 'normal', label: '标准' },
  { id: 'gentle', label: '柔和' },
];

const SHORTCUTS = [
  ['Space', '开始 / 暂停'],
  ['B', '图鉴 & 概率'],
  ['M', '静音 / 恢复'],
  ['C', '环境校准'],
  ['R', '专注报告'],
  ['F', '全屏沉浸'],
];

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  settings,
  audioMode,
  devices,
  selectedDeviceId,
  onChangeDevice,
  onSwitchAudioMode,
  onUpdateSettings,
  onPreviewSound,
  onResetSession,
  onResetAquarium,
  onClose,
}) => {
  const [nativeDebug, setNativeDebug] = useState<NativeAudioDebugInfo | null>(null);

  useEffect(() => {
    if (!open) return;
    const bridge = getNativeBridge();
    if (!bridge?.getAudioDebugInfo) return;
    const poll = () => {
      bridge.getAudioDebugInfo?.().then(setNativeDebug).catch(() => {});
    };
    poll();
    const t = window.setInterval(poll, 500);
    return () => window.clearInterval(t);
  }, [open]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" style={{ justifyContent: 'flex-end', padding: 0 }} onClick={onClose}>
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sliders size={18} style={{ color: '#38bdf8' }} />
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>蓝洞水族馆设置</h2>
          </div>
          <button type="button" className="btn icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Core Aquarium Rules: Configurable Spawn Interval & Noise Flee Count */}
        <section className="glass-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <Fish size={15} style={{ color: '#38bdf8' }} />
            <span>水族馆养成与噪音规则</span>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
              <span>安静加入 1 条新鱼所需时长</span>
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

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
              <span>每次出现噪音吓走的鱼数量</span>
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

          <div>
            <div style={{ fontSize: '12px', marginBottom: '6px', color: 'var(--text-secondary)' }}>
              鱼群对噪音的敏感度
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
              {SENSITIVITY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`btn ${settings.aquariumSensitivity === opt.id ? 'btn-active' : ''}`}
                  style={{ padding: '6px 8px', fontSize: '12px' }}
                  onClick={() => onUpdateSettings({ aquariumSensitivity: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px', cursor: 'pointer' }}>
            <span>显示底部实时声浪条</span>
            <input
              type="checkbox"
              checked={settings.showLiveWave}
              onChange={(e) => onUpdateSettings({ showLiveWave: e.target.checked })}
            />
          </label>
        </section>

        {/* Focus Space / Class Name */}
        <section className="glass-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <label style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>
            专注空间 / 班级名称（显示在战报与海报中）
          </label>
          <input
            type="text"
            value={settings.className}
            maxLength={24}
            onChange={(e) => onUpdateSettings({ className: e.target.value })}
            placeholder="例如：蓝洞晚自习 · 戴夫潜行组"
          />
        </section>

        {/* Audio Source & Mic Settings */}
        <section className="glass-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <Mic size={15} style={{ color: '#34d399' }} />
            <span>音频采集源与灵敏度</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <button
              type="button"
              className={`btn ${audioMode === 'mic' ? 'btn-active' : ''}`}
              onClick={() => onSwitchAudioMode('mic')}
            >
              真实麦克风
            </button>
            <button
              type="button"
              className={`btn ${audioMode === 'demo' ? 'btn-active' : ''}`}
              onClick={() => onSwitchAudioMode('demo')}
            >
              无麦模拟演示
            </button>
          </div>

          {audioMode === 'mic' && devices.length > 0 && (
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
              <span className="tabular-nums" style={{ fontWeight: 700 }}>{settings.micGainOffset}</span>
            </div>
            <input
              type="range"
              min={65}
              max={135}
              value={settings.micGainOffset}
              onChange={(e) => onUpdateSettings({ micGainOffset: Number(e.target.value) })}
            />
          </div>

          {nativeDebug && audioMode === 'mic' && (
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
                设备：{nativeDebug.device} · 帧数 {nativeDebug.frames} · 原始 {nativeDebug.rawDbfs.toFixed(1)} dBFS（→ {clampNumber(nativeDebug.rawDbfs + settings.micGainOffset, 10, 108).toFixed(1)} dB）
              </div>
            </div>
          )}
        </section>

        {/* Sound Notification */}
        <section className="glass-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <Bell size={15} style={{ color: '#fbbf24' }} />
            <span>超标温和提醒音效</span>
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
                  onClick={() => onUpdateSettings({ soundAlertMode: m.id })}
                  style={{ flex: 1, justifyContent: 'flex-start', textAlign: 'left', flexDirection: 'column', alignItems: 'flex-start', gap: '2px' }}
                >
                  <span style={{ fontSize: '12px', fontWeight: 700 }}>{m.label}</span>
                  <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 400 }}>{m.desc}</span>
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
              <span className="tabular-nums" style={{ fontWeight: 700 }}>{Math.round(settings.alertVolume * 100)}%</span>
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
              <span className="tabular-nums" style={{ fontWeight: 700 }}>{settings.alertCooldownSeconds} 秒</span>
            </div>
            <input
              type="range"
              min={3}
              max={30}
              step={1}
              value={settings.alertCooldownSeconds}
              onChange={(e) => onUpdateSettings({ alertCooldownSeconds: Number(e.target.value) })}
            />
          </div>
        </section>

        {/* Shortcuts & Resets */}
        <section className="glass-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <Keyboard size={15} style={{ color: '#a78bfa' }} />
            <span>快捷键与重置</span>
          </div>
          <div className="shortcut-grid">
            {SHORTCUTS.map(([key, action]) => (
              <div key={key} className="shortcut-item">
                <kbd>{key}</kbd>
                <span>{action}</span>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="btn"
            onClick={onResetSession}
            style={{ justifyContent: 'center', marginTop: '4px' }}
          >
            <RotateCcw size={14} />
            重新开始本轮专注计时
          </button>
          <button
            type="button"
            className="btn"
            onClick={onResetAquarium}
            style={{ justifyContent: 'center', color: 'var(--accent-danger, #f87171)' }}
          >
            <RotateCcw size={14} />
            重置水族馆等级、积分与图鉴
          </button>
        </section>
      </aside>
    </div>
  );
};
