import React, { useEffect, useState } from 'react';
import { Bell, Keyboard, Mic, Palette, RotateCcw, Sliders, Volume2, X } from 'lucide-react';
import { AudioInputDevice, AudioSourceMode } from '../audio/AudioMonitor';
import { getNativeBridge, NativeAudioDebugInfo } from '../core/nativeBridge';
import { clampNumber } from '../core/QuietEngine';
import {
  QuietSettings,
  SoundAlertMode,
  THEME_LIST,
  ThemeId,
} from '../core/types';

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
  onClose: () => void;
}

const SOUND_MODES: { id: SoundAlertMode; label: string; desc: string }[] = [
  { id: 'mute', label: '纯视觉静音', desc: '仅用屏幕变色与鱼群/能量动画提醒（推荐）' },
  { id: 'chime', label: '清脆风铃', desc: '轻柔双音阶提示，温和不刺耳' },
  { id: 'woodfish', label: '木鱼轻叩', desc: '一记温润的木质轻响，安静而不惊扰' },
  { id: 'shush', label: '轻声“嘘”声', desc: '模拟自然“Shhh~”轻声示意' },
  { id: 'voice', label: '中文语音提示', desc: '调用本地 TTS 轻声播报“请保持安静”' },
];

const SHORTCUTS = [
  ['Space', '开始 / 暂停'],
  ['L', '声学实验室'],
  ['M', '静音 / 恢复'],
  ['C', '环境校准'],
  ['R', '课堂报告'],
  ['F', '全屏沉浸'],
  ['1–6', '切换主题'],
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
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>课堂参数设置</h2>
          </div>
          <button type="button" className="btn icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Class Info */}
        <section className="glass-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <label style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>
            班级 / 课堂名称（会显示在战报与海报中）
          </label>
          <input
            type="text"
            value={settings.className}
            maxLength={24}
            onChange={(e) => onUpdateSettings({ className: e.target.value })}
            placeholder="例如：八(5)班 晚自习"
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

        {/* Theme & Display */}
        <section className="glass-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <Palette size={15} style={{ color: '#38bdf8' }} />
            <span>视觉主题与投影显示</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {THEME_LIST.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`btn ${settings.theme === t.id ? 'btn-active' : ''}`}
                onClick={() => onUpdateSettings({ theme: t.id as ThemeId })}
                style={{ justifyContent: 'space-between', padding: '9px 12px' }}
              >
                <span>{t.shortcut}. {t.name}</span>
                <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 500 }}>
                  {t.subtitle}
                </span>
              </button>
            ))}
          </div>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px', marginTop: '4px', cursor: 'pointer' }}>
            <span>显示底部实时声浪曲线</span>
            <input
              type="checkbox"
              checked={settings.showLiveWave}
              onChange={(e) => onUpdateSettings({ showLiveWave: e.target.checked })}
            />
          </label>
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

        {/* Shortcuts & Session Reset */}
        <section className="glass-card" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <Keyboard size={15} style={{ color: '#a78bfa' }} />
            <span>投影快捷键</span>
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
            style={{ justifyContent: 'center', marginTop: '4px', color: 'var(--accent-danger, #f87171)' }}
          >
            <RotateCcw size={14} />
            重新开始本节课堂
          </button>
        </section>
      </aside>
    </div>
  );
};
