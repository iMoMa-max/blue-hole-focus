import React, { useEffect, useRef, useState } from 'react';
import { AudioWaveform, ChevronDown, ChevronUp, Waves, ZoomIn } from 'lucide-react';
import {
  AcousticClassification,
  AcousticTelemetry,
  frequencyToNote,
} from '../core/acoustics';
import { QuietSettings, WaveSample } from '../core/types';

interface LiveWaveStripProps {
  waveHistory: WaveSample[];
  liveTrace: number[];
  bands?: number[];
  telemetry?: AcousticTelemetry;
  classification?: AcousticClassification;
  audioActive: boolean;
  currentDb: number;
  settings: QuietSettings;
  visible: boolean;
  onToggleVisible: () => void;
  onOpenCalibration?: () => void;
}

const LIVE_MAX_POINTS = 140;

export const LiveWaveStrip: React.FC<LiveWaveStripProps> = ({
  waveHistory,
  liveTrace,
  bands,
  telemetry,
  classification,
  audioActive,
  currentDb,
  settings,
  visible,
  onToggleVisible,
  onOpenCalibration,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoomMode, setZoomMode] = useState<'detail' | 'overview' | 'spectrum'>('detail');

  const values =
    liveTrace.length >= 2
      ? liveTrace.slice(-LIVE_MAX_POINTS)
      : waveHistory.slice(-LIVE_MAX_POINTS).map((pt) => pt.db);

  const minSample = values.length > 0 ? Math.min(...values) : currentDb;
  const maxSample = values.length > 0 ? Math.max(...values) : currentDb;
  const isLight = settings.displayMode === 'light';

  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w <= 0 || h <= 0) return;

      const nextW = Math.floor(w * dpr);
      const nextH = Math.floor(h * dpr);
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const padL = 38;
      const padR = 12;
      const padT = 6;
      const padB = 7;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;
      const baseline = settings.baselineDb;

      if (zoomMode === 'spectrum') {
        // Mirrored studio RTA bars + glowing triggered PCM oscilloscope overlay
        const activeBands = bands && bands.length > 0 ? bands : Array(20).fill(0.05);
        const mirrored = [...activeBands].reverse().concat(activeBands);
        const barCount = mirrored.length;
        const slotW = (w - 24) / barCount;
        const barW = Math.max(2, slotW * 0.62);
        const midY = h * 0.52;

        ctx.strokeStyle = isLight ? 'rgba(15, 34, 51, 0.14)' : 'rgba(186, 230, 253, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(12, midY);
        ctx.lineTo(w - 12, midY);
        ctx.stroke();

        for (let i = 0; i < barCount; i += 1) {
          const val = Math.min(1, Math.max(0.03, mirrored[i] ?? 0.04));
          const halfH = Math.max(2, val * (h * 0.42));
          const x = 12 + i * slotW + (slotW - barW) * 0.5;
          const grad = ctx.createLinearGradient(0, midY - halfH, 0, midY + halfH);
          const peakHue = val > 0.65 ? '#fb7185' : val > 0.35 ? '#fbbf24' : '#38bdf8';
          grad.addColorStop(0, peakHue);
          grad.addColorStop(0.5, 'rgba(52, 211, 153, 0.72)');
          grad.addColorStop(1, peakHue);
          ctx.fillStyle = grad;
          ctx.fillRect(x, midY - halfH, barW, halfH * 2);
        }

        const wave = telemetry?.wave ?? [];
        if (wave.length >= 2) {
          ctx.beginPath();
          for (let i = 0; i < wave.length; i += 1) {
            const px = 12 + (i / (wave.length - 1)) * (w - 24);
            const py = midY - wave[i] * (h * 0.38);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          const scopeColor = classification?.color ?? '#38bdf8';
          ctx.strokeStyle = scopeColor;
          ctx.lineWidth = 1.75;
          ctx.shadowColor = scopeColor;
          ctx.shadowBlur = 7;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }
        ctx.restore();
        return;
      }

      let minDb: number;
      let maxDb: number;
      if (zoomMode === 'detail' && values.length >= 2) {
        minDb = Math.max(10, Math.floor(minSample) - 1);
        maxDb = Math.max(minDb + 8, Math.ceil(maxSample) + 1);
      } else {
        minDb = Math.max(10, Math.min(baseline - 6, Math.floor(minSample) - 2, 22));
        maxDb = Math.max(settings.breachDb + 6, minDb + 24, Math.ceil(maxSample) + 4);
      }

      const span = Math.max(1, maxDb - minDb);
      const toY = (db: number) =>
        padT +
        plotH -
        ((Math.min(maxDb, Math.max(minDb, db)) - minDb) / span) * plotH;

      // Laboratory coordinate ticks
      const stepDb = zoomMode === 'detail' && span <= 24 ? 1 : 5;
      const labelEvery =
        zoomMode === 'detail'
          ? span <= 16
            ? 2
            : span <= 28
              ? 5
              : 10
          : 10;
      const startTick = Math.ceil(minDb / stepDb) * stepDb;

      for (let dbTick = startTick; dbTick <= maxDb; dbTick += stepDb) {
        const y = toY(dbTick);
        const isMajor = dbTick % labelEvery === 0;
        ctx.strokeStyle = isMajor
          ? isLight
            ? 'rgba(15, 34, 51, 0.14)'
            : 'rgba(186, 230, 253, 0.15)'
          : isLight
            ? 'rgba(15, 34, 51, 0.05)'
            : 'rgba(186, 230, 253, 0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        if (isMajor && values.length >= 2) {
          ctx.fillStyle = isLight ? 'rgba(51, 78, 104, 0.72)' : 'rgba(165, 243, 252, 0.58)';
          ctx.font = '9px "JetBrains Mono", ui-monospace, monospace';
          ctx.textAlign = 'right';
          ctx.fillText(`${dbTick}`, padL - 6, y + 3);
        }
      }

      // Dashed threshold reference lines
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.1;
      if (settings.warningDb >= minDb && settings.warningDb <= maxDb) {
        const warnY = toY(settings.warningDb);
        ctx.strokeStyle = isLight ? 'rgba(180, 83, 9, 0.55)' : 'rgba(251, 191, 36, 0.55)';
        ctx.beginPath();
        ctx.moveTo(padL, warnY);
        ctx.lineTo(w - padR, warnY);
        ctx.stroke();
      }
      if (settings.breachDb >= minDb && settings.breachDb <= maxDb) {
        const breachY = toY(settings.breachDb);
        ctx.strokeStyle = isLight ? 'rgba(225, 29, 72, 0.6)' : 'rgba(251, 113, 133, 0.6)';
        ctx.beginPath();
        ctx.moveTo(padL, breachY);
        ctx.lineTo(w - padR, breachY);
        ctx.stroke();
      }
      ctx.restore();

      if (values.length >= 2) {
        const count = values.length;
        const stepX = plotW / Math.max(1, LIVE_MAX_POINTS - 1);
        const startX = padL + plotW - (count - 1) * stepX;

        // Subtle vertical energy micro-ticks
        ctx.lineWidth = Math.max(1.2, stepX * 0.42);
        values.forEach((dbVal, idx) => {
          const px = startX + idx * stepX;
          const py = toY(dbVal);
          ctx.strokeStyle =
            dbVal >= settings.breachDb
              ? 'rgba(251, 113, 133, 0.25)'
              : dbVal >= settings.warningDb
                ? 'rgba(251, 191, 36, 0.22)'
                : isLight
                  ? 'rgba(2, 132, 199, 0.14)'
                  : 'rgba(56, 189, 248, 0.14)';
          ctx.beginPath();
          ctx.moveTo(px, padT + plotH);
          ctx.lineTo(px, py);
          ctx.stroke();
        });

        // Main continuous waveform line (Direction A crisp glacial-cyan vector)
        ctx.beginPath();
        values.forEach((dbVal, idx) => {
          const px = startX + idx * stepX;
          const py = toY(dbVal);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });

        const strokeColor =
          currentDb >= settings.breachDb
            ? isLight
              ? '#e11d48'
              : '#fb7185'
            : currentDb >= settings.warningDb
              ? isLight
                ? '#d97706'
                : '#fbbf24'
              : isLight
                ? '#0284c7'
                : '#38bdf8';

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.85;
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Translucent luminous area gradient beneath curve
        ctx.lineTo(padL + plotW, padT + plotH);
        ctx.lineTo(startX, padT + plotH);
        ctx.closePath();
        const fill = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        fill.addColorStop(
          0,
          currentDb >= settings.breachDb
            ? 'rgba(251, 113, 133, 0.24)'
            : currentDb >= settings.warningDb
              ? 'rgba(251, 191, 36, 0.2)'
              : isLight
                ? 'rgba(2, 132, 199, 0.2)'
                : 'rgba(56, 189, 248, 0.24)',
        );
        fill.addColorStop(1, 'rgba(56, 189, 248, 0.01)');
        ctx.fillStyle = fill;
        ctx.fill();

        // Live glowing head dot
        const lastY = toY(values[values.length - 1]);
        ctx.fillStyle = strokeColor;
        ctx.shadowColor = strokeColor;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(padL + plotW, lastY, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      } else {
        ctx.fillStyle = isLight ? 'rgba(71, 99, 120, 0.72)' : 'rgba(165, 243, 252, 0.6)';
        ctx.font = '10.5px "PingFang SC", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(
          audioActive
            ? '正在采集实时声浪...'
            : '授权麦克风或开始下潜后，这里会实时描绘每一分贝的声浪变化',
          padL + plotW / 2,
          padT + plotH * 0.56,
        );
      }

      ctx.restore();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [
    waveHistory,
    liveTrace,
    bands,
    telemetry,
    classification,
    values,
    minSample,
    maxSample,
    zoomMode,
    audioActive,
    currentDb,
    settings.warningDb,
    settings.breachDb,
    settings.baselineDb,
    settings.displayMode,
    isLight,
    visible,
  ]);

  const hasData = audioActive || waveHistory.length > 0 || liveTrace.length >= 2;
  const statusClass = !hasData
    ? 'is-idle'
    : currentDb >= settings.breachDb
      ? 'is-danger'
      : currentDb >= settings.warningDb
        ? 'is-warn'
        : 'is-quiet';

  return (
    <section className={`live-wave marine-lab-wave glass-panel ${visible ? '' : 'is-collapsed'}`}>
      <div className="live-wave-head">
        <div className="live-wave-left">
          <div className="live-wave-title">
            <span className="live-wave-icon">
              <Waves size={13} />
            </span>
            <span>实时声浪</span>
          </div>

          <span className="live-wave-window tabular-nums">
            {values.length >= 2
              ? `${minSample.toFixed(1)}–${maxSample.toFixed(1)} dB`
              : '最近 14 秒'}
          </span>

          <div className="live-wave-legend tabular-nums">
            <span className="is-warn">
              <i className="live-wave-dash is-warn" aria-hidden="true" />
              警戒 {settings.warningDb} dB
            </span>
            <span className="is-danger">
              <i className="live-wave-dash is-danger" aria-hidden="true" />
              超标 {settings.breachDb} dB
            </span>
          </div>
        </div>

        <div className="live-wave-right">
          {audioActive && values.length >= 12 && maxSample <= 16 && onOpenCalibration && (
            <button
              type="button"
              className="live-wave-mode-btn is-cal-warn"
              onClick={onOpenCalibration}
              title="当前麦克风灵敏度偏移偏低，点击自动对齐"
            >
              灵敏度偏低 · 点此校准
            </button>
          )}

          <button
            type="button"
            className={`live-wave-mode-btn ${zoomMode !== 'overview' ? 'is-detail' : ''}`}
            onClick={() =>
              setZoomMode((m) =>
                m === 'detail' ? 'spectrum' : m === 'spectrum' ? 'overview' : 'detail',
              )
            }
            title="循环切换：1 dB 精细视图 / 镜像频谱示波器 / 全景阈值视图"
          >
            <ZoomIn size={11} />
            <span>
              {zoomMode === 'detail'
                ? '1dB 精细视图'
                : zoomMode === 'spectrum'
                  ? '频谱示波视图'
                  : '全景阈值视图'}
            </span>
          </button>

          {audioActive && classification && (
            <span
              className="live-wave-ai-pill"
              style={{
                color: classification.color,
                borderColor: `${classification.color}44`,
                background: `${classification.color}14`,
              }}
              title="实时水下声学状态监测"
            >
              <AudioWaveform size={11} />
              <span>{classification.label}</span>
              {telemetry && telemetry.pitchHz > 0 && (
                <b className="tabular-nums">{frequencyToNote(telemetry.pitchHz)}</b>
              )}
            </span>
          )}

          <span className={`live-wave-now ${statusClass} tabular-nums`}>
            {hasData ? `${currentDb.toFixed(1)} dB` : '待监测'}
          </span>

          <button
            type="button"
            className="live-wave-toggle"
            onClick={onToggleVisible}
            aria-label={visible ? '收起声浪曲线' : '展开声浪曲线'}
            title={visible ? '隐藏底部实时声浪（W）' : '展开底部实时声浪（W）'}
          >
            {visible ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>

      {visible && (
        <div className="live-wave-canvas-wrap">
          <canvas ref={canvasRef} className="live-wave-canvas" />
        </div>
      )}
    </section>
  );
};
