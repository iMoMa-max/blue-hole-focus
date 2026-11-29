import React, { useEffect, useRef, useState } from 'react';
import { Check, Mic, SlidersHorizontal, Volume2, X } from 'lucide-react';
import {
  AudioMonitor,
  computeCalibratedGainAndBaseline,
} from '../audio/AudioMonitor';
import { clampNumber } from '../core/QuietEngine';
import { SCENE_PRESETS, ScenePresetId, QuietSettings } from '../core/types';

interface CalibrationModalProps {
  open: boolean;
  audioMonitor: AudioMonitor;
  settings: QuietSettings;
  onApply: (next: Partial<QuietSettings>) => void;
  onClose: () => void;
}

export const CalibrationModal: React.FC<CalibrationModalProps> = ({
  open,
  audioMonitor,
  settings,
  onApply,
  onClose,
}) => {
  const [calibrating, setCalibrating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [liveDb, setLiveDb] = useState(settings.baselineDb);
  const [measuredBaseline, setMeasuredBaseline] = useState<number | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<ScenePresetId>(settings.presetId);
  const [micGainOffset, setMicGainOffset] = useState(settings.micGainOffset);
  const [warningDb, setWarningDb] = useState(settings.warningDb);
  const [breachDb, setBreachDb] = useState(settings.breachDb);
  const [graceSeconds, setGraceSeconds] = useState(settings.graceSeconds);
  const dbfsSamplesRef = useRef<number[]>([]);

  useEffect(() => {
    if (!open) return;
    setCalibrating(false);
    setProgress(0);
    setMeasuredBaseline(null);
    setSelectedPreset(settings.presetId);
    setMicGainOffset(settings.micGainOffset);
    setWarningDb(settings.warningDb);
    setBreachDb(settings.breachDb);
    setGraceSeconds(settings.graceSeconds);
  }, [open, settings]);

  // Continuous live sound preview inside calibration modal so user can test speaking immediately
  useEffect(() => {
    if (!open || calibrating) return;
    const previewTimer = window.setInterval(() => {
      const dbfs = audioMonitor.peekRawDbfs();
      setLiveDb(Math.round(clampNumber(dbfs + micGainOffset, 10, 108)));
    }, 80);
    return () => window.clearInterval(previewTimer);
  }, [open, calibrating, audioMonitor, micGainOffset]);

  useEffect(() => {
    if (!open || !calibrating) return;

    dbfsSamplesRef.current = [];
    const durationMs = 3000;
    const startMs = performance.now();

    const timer = window.setInterval(() => {
      const dbfs = audioMonitor.peekRawDbfs();
      dbfsSamplesRef.current.push(dbfs);
      setLiveDb(Math.round(clampNumber(dbfs + micGainOffset, 10, 108)));

      const elapsed = performance.now() - startMs;
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      setProgress(pct);

      if (elapsed >= durationMs) {
        window.clearInterval(timer);
        setCalibrating(false);
        const { baselineDb, recommendedGainOffset } = computeCalibratedGainAndBaseline(
          dbfsSamplesRef.current,
          micGainOffset,
        );
        setMicGainOffset(recommendedGainOffset);
        setMeasuredBaseline(baselineDb);

        const activePreset =
          selectedPreset !== 'custom'
            ? SCENE_PRESETS[selectedPreset]
            : SCENE_PRESETS['self-study'];
        const nextWarn = Math.min(90, baselineDb + activePreset.warningOffset);
        const nextBreach = Math.min(96, baselineDb + activePreset.breachOffset);
        setWarningDb(nextWarn);
        setBreachDb(nextBreach);
      }
    }, 60);

    return () => window.clearInterval(timer);
  }, [open, calibrating, audioMonitor, selectedPreset, micGainOffset]);

  if (!open) return null;

  const handleSelectPreset = (id: Exclude<ScenePresetId, 'custom'>) => {
    setSelectedPreset(id);
    const preset = SCENE_PRESETS[id];
    const base = measuredBaseline ?? settings.baselineDb;
    setWarningDb(Math.min(90, base + preset.warningOffset));
    setBreachDb(Math.min(96, base + preset.breachOffset));
    setGraceSeconds(preset.graceSeconds);
  };

  const handleSave = () => {
    onApply({
      presetId: selectedPreset,
      micGainOffset,
      baselineDb: measuredBaseline ?? settings.baselineDb,
      warningDb,
      breachDb: Math.max(warningDb + 3, breachDb),
      graceSeconds,
    });
    onClose();
  };

  const liveTone =
    liveDb >= breachDb ? '#f87171' : liveDb >= warningDb ? '#fbbf24' : '#34d399';
  const liveBadgeText =
    liveDb >= breachDb ? '超标' : liveDb >= warningDb ? '警戒' : '安静';
  const toMeterPct = (db: number) => Math.min(100, Math.max(0, ((db - 20) / 70) * 100));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '610px' }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <SlidersHorizontal size={20} style={{ color: '#38bdf8' }} />
            <h2 className="modal-title">3 秒环境校准与试音调节</h2>
          </div>
          <button type="button" className="btn icon-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: '0 0 14px', fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          不同麦克风硬件增益与教室空调底噪差异较大。先让环境保持正常安静 3 秒点击校准，系统将自动对齐灵敏度并屏蔽低频风扇嗡鸣，随后你可以直接说话试音观察下方实时电平。
        </p>

        {/* Calibration Action + Live Sound Test Bar */}
        <div
          className="glass-card"
          style={{
            padding: '16px 18px',
            marginBottom: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {calibrating
                  ? '正在采样环境底噪并过滤低频杂音，请保持安静...'
                  : measuredBaseline !== null
                    ? `校准完成！已将环境底噪对齐至 ${measuredBaseline} dB（灵敏度 ${micGainOffset}）`
                    : `当前实时试音读数（记录底噪 ${settings.baselineDb} dB）`}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px' }}>
                <span className="tabular-nums" style={{ fontSize: '28px', fontWeight: 800, color: liveTone }}>
                  {liveDb} dB
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: `${liveTone}22`,
                    color: liveTone,
                  }}
                >
                  {audioMonitor.getMode() === 'mic' && !audioMonitor.isMicActive()
                    ? '麦克风未连接'
                    : liveBadgeText}
                </span>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              disabled={calibrating}
              onClick={() => {
                audioMonitor.resume();
                setCalibrating(true);
              }}
            >
              <Mic size={16} />
              <span>{calibrating ? '采样中...' : measuredBaseline !== null ? '重新校准' : '开始 3 秒校准'}</span>
            </button>
          </div>

          {/* Live test meter with Warning/Breach ticks */}
          <div>
            <div
              style={{
                position: 'relative',
                height: '12px',
                borderRadius: '999px',
                background: 'rgba(148, 163, 184, 0.16)',
                overflow: 'visible',
              }}
            >
              <div
                style={{
                  width: `${calibrating ? progress : toMeterPct(liveDb)}%`,
                  height: '100%',
                  borderRadius: '999px',
                  background: calibrating
                    ? 'linear-gradient(90deg, #38bdf8, #10b981)'
                    : liveTone,
                  transition: 'width 0.08s linear, background-color 0.15s ease',
                }}
              />
              {!calibrating && (
                <>
                  <div
                    style={{
                      position: 'absolute',
                      left: `${toMeterPct(warningDb)}%`,
                      top: '-3px',
                      bottom: '-3px',
                      width: '2px',
                      background: '#fbbf24',
                    }}
                    title={`警戒 ${warningDb} dB`}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      left: `${toMeterPct(breachDb)}%`,
                      top: '-3px',
                      bottom: '-3px',
                      width: '2px',
                      background: '#ef4444',
                    }}
                    title={`超标 ${breachDb} dB`}
                  />
                </>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-secondary)', marginTop: '5px' }}>
              <span>{calibrating ? '校准进度' : '试音提示：尝试轻声/正常说话，观察电平是否准确越过黄线和红线'}</span>
            </div>
          </div>
        </div>

        {/* Preset Selector */}
        <div style={{ marginBottom: '14px' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '8px' }}>课堂模式预设</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
            {(['exam', 'self-study', 'discussion'] as const).map((id) => {
              const p = SCENE_PRESETS[id];
              const active = selectedPreset === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`glass-card ${active ? 'btn-active' : ''}`}
                  onClick={() => handleSelectPreset(id)}
                  style={{
                    padding: '10px 12px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: active ? 'rgba(56, 189, 248, 0.65)' : undefined,
                  }}
                >
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>{p.label}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: 1.4 }}>
                    {p.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Manual Fine-tuning including Mic Sensitivity */}
        <div className="glass-card" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '11px' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 600 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Volume2 size={13} style={{ color: '#34d399' }} />
                麦克风收音灵敏度（读数偏低向右拉，偏高向左拉）
              </span>
              <span className="tabular-nums" style={{ color: '#34d399' }}>{micGainOffset}</span>
            </div>
            <input
              type="range"
              min={65}
              max={135}
              value={micGainOffset}
              onChange={(e) => setMicGainOffset(Number(e.target.value))}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 600 }}>
              <span>黄色警戒阈值</span>
              <span className="tabular-nums" style={{ color: '#fbbf24' }}>{warningDb} dB</span>
            </div>
            <input
              type="range"
              min={26}
              max={88}
              value={warningDb}
              onChange={(e) => {
                const v = Number(e.target.value);
                setWarningDb(v);
                if (v >= breachDb - 3) setBreachDb(Math.min(96, v + 4));
                setSelectedPreset('custom');
              }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 600 }}>
              <span>红色超标阈值</span>
              <span className="tabular-nums" style={{ color: '#f87171' }}>{breachDb} dB</span>
            </div>
            <input
              type="range"
              min={32}
              max={96}
              value={breachDb}
              onChange={(e) => {
                const v = Number(e.target.value);
                setBreachDb(Math.max(warningDb + 3, v));
                setSelectedPreset('custom');
              }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 600 }}>
              <span>防误触容忍缓冲（过滤咳嗽/翻书）</span>
              <span className="tabular-nums" style={{ color: '#38bdf8' }}>{graceSeconds.toFixed(1)} 秒</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={4.0}
              step={0.1}
              value={graceSeconds}
              onChange={(e) => {
                setGraceSeconds(Number(e.target.value));
                setSelectedPreset('custom');
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            <Check size={15} />
            <span>应用校准参数</span>
          </button>
        </div>
      </div>
    </div>
  );
};
