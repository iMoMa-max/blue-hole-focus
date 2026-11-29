import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  FlaskConical,
  Radio,
  Sparkles,
  Volume2,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import {
  AcousticClassification,
  AcousticTelemetry,
  BAND_FREQUENCIES_HZ,
  frequencyToNote,
} from '../core/acoustics';
import { QuietSettings } from '../core/types';

interface AcousticLabModalProps {
  open: boolean;
  liveRawDb: number;
  smoothedDb: number;
  bands: number[];
  telemetry: AcousticTelemetry;
  classification: AcousticClassification;
  settings: QuietSettings;
  onClose: () => void;
}

interface EventLogEntry {
  id: number;
  timeText: string;
  label: string;
  color: string;
  db: number;
  pitchText: string;
}

function plasmaColor(v: number): string {
  const t = Math.min(1, Math.max(0, v));
  if (t < 0.25) {
    const k = t / 0.25;
    return `rgb(${Math.round(8 + k * 24)}, ${Math.round(14 + k * 54)}, ${Math.round(42 + k * 96)})`;
  }
  if (t < 0.55) {
    const k = (t - 0.25) / 0.3;
    return `rgb(${Math.round(32 + k * 140)}, ${Math.round(68 + k * 124)}, ${Math.round(138 + k * 84)})`;
  }
  if (t < 0.82) {
    const k = (t - 0.55) / 0.27;
    return `rgb(${Math.round(172 + k * 80)}, ${Math.round(192 - k * 24)}, ${Math.round(222 - k * 172)})`;
  }
  const k = (t - 0.82) / 0.18;
  return `rgb(255, ${Math.round(168 + k * 76)}, ${Math.round(50 + k * 165)})`;
}

export const AcousticLabModal: React.FC<AcousticLabModalProps> = ({
  open,
  liveRawDb,
  smoothedDb,
  bands,
  telemetry,
  classification,
  settings,
  onClose,
}) => {
  const scopeRef = useRef<HTMLCanvasElement | null>(null);
  const rtaRef = useRef<HTMLCanvasElement | null>(null);
  const waterfallRef = useRef<HTMLCanvasElement | null>(null);

  const peaksRef = useRef<number[]>(Array(20).fill(0.05));
  const waterfallDataRef = useRef<number[][]>(
    Array.from({ length: 180 }, () => Array(20).fill(0.04)),
  );
  const synthCtxRef = useRef<AudioContext | null>(null);
  const [activeSynth, setActiveSynth] = useState<string | null>(null);
  const [eventLog, setEventLog] = useState<EventLogEntry[]>([]);
  const lastLogKindRef = useRef<string>('silence');
  const lastLogAtRef = useRef<number>(0);
  const logSeqRef = useRef<number>(1);

  const liveRef = useRef({ liveRawDb, smoothedDb, bands, telemetry, classification, settings });
  liveRef.current = { liveRawDb, smoothedDb, bands, telemetry, classification, settings };

  // Record notable acoustic signature transitions in the live feed
  useEffect(() => {
    if (!open) return;
    const now = Date.now();
    if (
      classification.kind !== 'silence' &&
      (classification.kind !== lastLogKindRef.current || now - lastLogAtRef.current > 2400)
    ) {
      lastLogKindRef.current = classification.kind;
      lastLogAtRef.current = now;
      const d = new Date(now);
      const timeText = [d.getHours(), d.getMinutes(), d.getSeconds()]
        .map((n) => String(n).padStart(2, '0'))
        .join(':');
      const pitchText =
        telemetry.pitchHz > 0
          ? `${Math.round(telemetry.pitchHz)}Hz (${frequencyToNote(telemetry.pitchHz)})`
          : `质心 ${Math.round(telemetry.centroidHz)}Hz`;
      const entry: EventLogEntry = {
        id: logSeqRef.current++,
        timeText,
        label: classification.label,
        color: classification.color,
        db: liveRawDb,
        pitchText,
      };
      setEventLog((prev) => [entry, ...prev].slice(0, 6));
    } else if (classification.kind === 'silence') {
      lastLogKindRef.current = 'silence';
    }
  }, [open, classification, liveRawDb, telemetry.pitchHz, telemetry.centroidHz]);

  // Cleanup test synth context on unmount or close
  useEffect(() => {
    if (!open && synthCtxRef.current) {
      synthCtxRef.current.close().catch(() => {});
      synthCtxRef.current = null;
      setActiveSynth(null);
    }
  }, [open]);

  // 60fps Laboratory Visuals: Oscilloscope + Peak-Hold RTA + Spectrogram Waterfall
  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    let lastWaterfallPush = 0;

    const drawFrame = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const { bands: curBands, telemetry: curTel, classification: curClass } = liveRef.current;

      // Update gravitational peak-hold caps
      for (let i = 0; i < 20; i += 1) {
        const val = curBands[i] ?? 0.03;
        if (val >= peaksRef.current[i]) {
          peaksRef.current[i] = val;
        } else {
          peaksRef.current[i] = Math.max(0.03, peaksRef.current[i] - 0.0085);
        }
      }

      if (now - lastWaterfallPush >= 48) {
        lastWaterfallPush = now;
        waterfallDataRef.current.shift();
        waterfallDataRef.current.push(Array.from({ length: 20 }, (_, i) => curBands[i] ?? 0.03));
      }

      // 1) Triggered Phosphor Oscilloscope
      const scopeCanvas = scopeRef.current;
      if (scopeCanvas) {
        const ctx = scopeCanvas.getContext('2d');
        const w = scopeCanvas.clientWidth;
        const h = scopeCanvas.clientHeight;
        if (ctx && w > 0 && h > 0) {
          const nextW = Math.floor(w * dpr);
          const nextH = Math.floor(h * dpr);
          if (scopeCanvas.width !== nextW || scopeCanvas.height !== nextH) {
            scopeCanvas.width = nextW;
            scopeCanvas.height = nextH;
          }
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          // Graticule grid
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
          ctx.lineWidth = 1;
          for (let gx = 1; gx < 8; gx += 1) {
            const x = (gx / 8) * w;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
          for (let gy = 1; gy < 4; gy += 1) {
            const y = (gy / 4) * h;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }
          // Center zero axis
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
          ctx.beginPath();
          ctx.moveTo(0, h * 0.5);
          ctx.lineTo(w, h * 0.5);
          ctx.stroke();

          // Glowing trace
          const wave = curTel.wave;
          ctx.beginPath();
          for (let i = 0; i < wave.length; i += 1) {
            const px = (i / Math.max(1, wave.length - 1)) * w;
            const py = h * 0.5 - wave[i] * (h * 0.42);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = curClass.color;
          ctx.lineWidth = 2.4;
          ctx.shadowColor = curClass.color;
          ctx.shadowBlur = 12;
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2) 20-Band RTA Analyzer with Peak-Hold Caps
      const rtaCanvas = rtaRef.current;
      if (rtaCanvas) {
        const ctx = rtaCanvas.getContext('2d');
        const w = rtaCanvas.clientWidth;
        const h = rtaCanvas.clientHeight;
        if (ctx && w > 0 && h > 0) {
          const nextW = Math.floor(w * dpr);
          const nextH = Math.floor(h * dpr);
          if (rtaCanvas.width !== nextW || rtaCanvas.height !== nextH) {
            rtaCanvas.width = nextW;
            rtaCanvas.height = nextH;
          }
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const padB = 18;
          const plotH = h - padB - 6;
          const slotW = w / 20;
          const barW = Math.max(4, slotW * 0.68);

          for (let i = 0; i < 20; i += 1) {
            const val = curBands[i] ?? 0.03;
            const peak = peaksRef.current[i];
            const x = i * slotW + (slotW - barW) * 0.5;
            const bh = Math.max(2, val * plotH);
            const y = 6 + plotH - bh;

            const grad = ctx.createLinearGradient(0, 6, 0, 6 + plotH);
            grad.addColorStop(0, '#f472b6');
            grad.addColorStop(0.42, '#fbbf24');
            grad.addColorStop(0.75, '#34d399');
            grad.addColorStop(1, '#0ea5e9');
            ctx.fillStyle = grad;
            ctx.fillRect(x, y, barW, bh);

            // Peak-hold cap
            const py = 6 + plotH - peak * plotH;
            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(x, Math.max(4, py - 2.5), barW, 2.5);

            // Frequency axis label on selected columns
            if (i === 0 || i === 4 || i === 9 || i === 14 || i === 19) {
              const hz = BAND_FREQUENCIES_HZ[i];
              const label = hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${hz}`;
              ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
              ctx.font = '9.5px "JetBrains Mono", system-ui, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(label, x + barW * 0.5, h - 4);
            }
          }
          ctx.restore();
        }
      }

      // 3) 2D Scrolling Spectrogram Waterfall
      const wfCanvas = waterfallRef.current;
      if (wfCanvas) {
        const ctx = wfCanvas.getContext('2d');
        const w = wfCanvas.clientWidth;
        const h = wfCanvas.clientHeight;
        if (ctx && w > 0 && h > 0) {
          const nextW = Math.floor(w * dpr);
          const nextH = Math.floor(h * dpr);
          if (wfCanvas.width !== nextW || wfCanvas.height !== nextH) {
            wfCanvas.width = nextW;
            wfCanvas.height = nextH;
          }
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const padL = 40;
          const plotW = w - padL;
          const cols = waterfallDataRef.current;
          const colW = plotW / cols.length;
          const rowH = h / 20;

          for (let x = 0; x < cols.length; x += 1) {
            const frame = cols[x];
            for (let b = 0; b < 20; b += 1) {
              const v = frame[b] ?? 0.03;
              ctx.fillStyle = plasmaColor(v);
              ctx.fillRect(
                padL + x * colW,
                h - (b + 1) * rowH,
                Math.ceil(colW + 0.6),
                Math.ceil(rowH + 0.5),
              );
            }
          }

          // Frequency scale ticks on the left
          ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
          ctx.font = '9.5px "JetBrains Mono", system-ui, sans-serif';
          ctx.textAlign = 'right';
          [
            { label: '3.6k', y: 12 },
            { label: '1.2k', y: h * 0.36 },
            { label: '480', y: h * 0.68 },
            { label: '120', y: h - 4 },
          ].forEach((tick) => {
            ctx.fillText(tick.label, padL - 6, tick.y);
          });

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [open]);

  if (!open) return null;

  const ensureSynthCtx = (): AudioContext | null => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!synthCtxRef.current || synthCtxRef.current.state === 'closed') {
        synthCtxRef.current = new AudioCtx();
      }
      if (synthCtxRef.current.state === 'suspended') {
        void synthCtxRef.current.resume();
      }
      return synthCtxRef.current;
    } catch {
      return null;
    }
  };

  const triggerTestSignal = (mode: 'sweep' | 'chord' | 'clap' | 'noise') => {
    const ctx = ensureSynthCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.value = 0.22;
    master.connect(ctx.destination);

    setActiveSynth(mode);
    const clearAfter = (ms: number) => {
      window.setTimeout(() => {
        setActiveSynth((cur) => (cur === mode ? null : cur));
      }, ms);
    };

    if (mode === 'sweep') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(3200, now + 2.1);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.85, now + 0.08);
      gain.gain.setValueAtTime(0.85, now + 1.9);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.2);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + 2.25);
      clearAfter(2250);
    } else if (mode === 'chord') {
      // Lush Cmaj9 resonance
      const freqs = [261.63, 329.63, 392.0, 493.88, 587.33];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.24, now + 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
        osc.connect(gain);
        gain.connect(master);
        osc.start(now);
        osc.stop(now + 2.15);
      });
      clearAfter(2150);
    } else if (mode === 'clap') {
      const bufSize = Math.floor(ctx.sampleRate * 0.14);
      const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufSize; i += 1) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.022));
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1400;
      filter.Q.value = 1.2;
      src.connect(filter);
      filter.connect(master);
      src.start(now);
      clearAfter(350);
    } else {
      const bufSize = Math.floor(ctx.sampleRate * 1.1);
      const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufSize; i += 1) {
        data[i] = (Math.random() * 2 - 1) * 0.7;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 1600;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.55, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.08);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(now);
      clearAfter(1100);
    }
  };

  const noteName = frequencyToNote(telemetry.pitchHz);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card lab-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span className="lab-title-icon">
              <FlaskConical size={18} />
            </span>
            <div>
              <h2 className="modal-title" style={{ margin: 0 }}>
                声学工程实验室 · Acoustic Telemetry Lab
              </h2>
              <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                实时触发示波器 · 20 段峰值保持 RTA · 热力频谱瀑布图 · DSP 声纹识别引擎
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              className="lab-live-pill tabular-nums"
              style={{
                color: classification.color,
                borderColor: `${classification.color}55`,
                background: `${classification.color}16`,
              }}
            >
              <Radio size={12} />
              {liveRawDb.toFixed(1)} dB · {classification.label}
            </span>
            <button type="button" className="btn icon-btn" onClick={onClose} aria-label="关闭实验室">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Telemetry KPI Strip */}
        <div className="lab-kpi-strip tabular-nums">
          <div className="lab-kpi">
            <span>瞬时声压 (50ms)</span>
            <strong>{liveRawDb.toFixed(1)} dB</strong>
          </div>
          <div className="lab-kpi">
            <span>Fast 计权 (125ms)</span>
            <strong>{smoothedDb.toFixed(1)} dB</strong>
          </div>
          <div className="lab-kpi">
            <span>主频 / 音名</span>
            <strong style={{ color: '#a78bfa' }}>
              {telemetry.pitchHz > 0 ? `${Math.round(telemetry.pitchHz)} Hz · ${noteName}` : '--'}
            </strong>
          </div>
          <div className="lab-kpi">
            <span>频谱质心</span>
            <strong style={{ color: '#38bdf8' }}>
              {telemetry.centroidHz > 0 ? `${Math.round(telemetry.centroidHz)} Hz` : '--'}
            </strong>
          </div>
          <div className="lab-kpi">
            <span>波峰因数 Crest</span>
            <strong style={{ color: '#f472b6' }}>+{telemetry.crestDb.toFixed(1)} dB</strong>
          </div>
          <div className="lab-kpi">
            <span>平坦度 / 过零率</span>
            <strong>
              {(telemetry.flatness * 100).toFixed(0)}% · {(telemetry.zcr * 100).toFixed(1)}%
            </strong>
          </div>
        </div>

        {/* Top Dual Scopes */}
        <div className="lab-grid-2">
          <section className="lab-panel">
            <div className="lab-panel-head">
              <span>
                <AudioWaveform size={13} /> 实时触发示波器 (PCM Triggered Scope)
              </span>
              <small>上升沿锁相 · 64 采样窗口</small>
            </div>
            <div className="lab-canvas-box">
              <canvas ref={scopeRef} className="lab-canvas" />
            </div>
          </section>

          <section className="lab-panel">
            <div className="lab-panel-head">
              <span>
                <Activity size={13} /> 20 段峰值保持 RTA (Peak-Hold Spectrum)
              </span>
              <small>120 Hz – 3.6 kHz 对数刻度</small>
            </div>
            <div className="lab-canvas-box">
              <canvas ref={rtaRef} className="lab-canvas" />
            </div>
          </section>
        </div>

        {/* Full-Width Spectrogram Waterfall */}
        <section className="lab-panel" style={{ marginTop: '12px' }}>
          <div className="lab-panel-head">
            <span>
              <Waves size={13} /> 2D 实时热力频谱瀑布图 (Spectrogram Waterfall)
            </span>
            <small>
              底噪 {settings.baselineDb} dB · 警戒 {settings.warningDb} dB · 超标 {settings.breachDb} dB
            </small>
          </div>
          <div className="lab-waterfall-box">
            <canvas ref={waterfallRef} className="lab-canvas" />
          </div>
        </section>

        {/* Bottom Row: Test Signal Synth + Live AI Event Feed */}
        <div className="lab-grid-2" style={{ marginTop: '12px' }}>
          <section className="lab-panel">
            <div className="lab-panel-head">
              <span>
                <Volume2 size={13} /> 声学测试信号发生器 (Acoustic Synth)
              </span>
              <small>扬声器发声 → 麦克风闭环观察瀑布与声纹</small>
            </div>
            <div className="lab-synth-grid">
              <button
                type="button"
                className={`btn lab-synth-btn ${activeSynth === 'sweep' ? 'btn-active' : ''}`}
                onClick={() => triggerTestSignal('sweep')}
              >
                <Zap size={13} />
                <div>
                  <b>扫频激光</b>
                  <small>220Hz → 3.2kHz</small>
                </div>
              </button>
              <button
                type="button"
                className={`btn lab-synth-btn ${activeSynth === 'chord' ? 'btn-active' : ''}`}
                onClick={() => triggerTestSignal('chord')}
              >
                <Sparkles size={13} />
                <div>
                  <b>和弦共振</b>
                  <small>Cmaj9 泛音列</small>
                </div>
              </button>
              <button
                type="button"
                className={`btn lab-synth-btn ${activeSynth === 'clap' ? 'btn-active' : ''}`}
                onClick={() => triggerTestSignal('clap')}
              >
                <Activity size={13} />
                <div>
                  <b>瞬态脉冲</b>
                  <small>模拟拍手波峰</small>
                </div>
              </button>
              <button
                type="button"
                className={`btn lab-synth-btn ${activeSynth === 'noise' ? 'btn-active' : ''}`}
                onClick={() => triggerTestSignal('noise')}
              >
                <Waves size={13} />
                <div>
                  <b>高频宽带噪</b>
                  <small>模拟翻书摩擦</small>
                </div>
              </button>
            </div>
          </section>

          <section className="lab-panel">
            <div className="lab-panel-head">
              <span>
                <Radio size={13} /> 实时声纹事件日志 (Live Classifier Feed)
              </span>
              <small>置信度 {Math.round(classification.confidence * 100)}%</small>
            </div>
            <div className="lab-feed">
              {eventLog.length === 0 ? (
                <div className="lab-feed-empty">
                  当前环境安静平稳，说话、轻敲桌面或点击左侧测试信号即可观察实时识别结果
                </div>
              ) : (
                eventLog.map((item) => (
                  <div key={item.id} className="lab-feed-row tabular-nums">
                    <span className="lab-feed-time">{item.timeText}</span>
                    <span className="lab-feed-tag" style={{ color: item.color }}>
                      ● {item.label}
                    </span>
                    <span className="lab-feed-meta">
                      {item.db.toFixed(1)} dB · {item.pitchText}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
