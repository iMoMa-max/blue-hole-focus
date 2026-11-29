import React from 'react';
import { ShieldAlert, ShieldCheck, Sparkles, Timer } from 'lucide-react';
import { formatDuration } from '../../core/QuietEngine';
import { getStatusAccent, getStatusLabel, ThemeVisualProps } from './themeProps';

const RING_RADIUS = 150;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const FocusReactorTheme: React.FC<ThemeVisualProps> = ({
  snapshot,
  settings,
  bands,
  audioLive = false,
}) => {
  const accent = getStatusAccent(snapshot.status);
  const dbRatio = Math.min(
    1,
    Math.max(0.04, (snapshot.currentDb - settings.baselineDb + 4) / Math.max(16, settings.breachDb - settings.baselineDb + 10)),
  );
  const progressRatio =
    snapshot.challengeRemainingSeconds !== null
      ? snapshot.challengeProgress
      : Math.min(1, snapshot.currentStreakSeconds / 600);
  const dashOffset = RING_CIRCUMFERENCE * (1 - progressRatio);
  const barCount = Math.max(36, Math.min(56, bands.length * 2 || 40));
  const paused = !snapshot.running && snapshot.totalSeconds > 0;

  const StatusIcon =
    snapshot.running && snapshot.status === 'quiet'
      ? ShieldCheck
      : snapshot.running &&
          (snapshot.status === 'breach' || snapshot.status === 'grace-buffer')
        ? ShieldAlert
        : Sparkles;

  const statusLabel = paused
    ? '已暂停 · 计时冻结'
    : getStatusLabel(snapshot.status, snapshot.graceRemainingSeconds);

  return (
    <div
      className={`reactor-theme ${snapshot.status === 'breach' ? 'is-breach' : ''} ${
        !snapshot.running ? 'is-idle' : ''
      }`}
      style={{ '--reactor-accent': accent, '--reactor-energy': dbRatio } as React.CSSProperties}
    >
      <div className="reactor-aura" aria-hidden="true" />
      <div className="reactor-grid" aria-hidden="true" />

      <div className="reactor-content">
        <div className={`status-pill ${snapshot.running ? snapshot.status : 'idle'}`}>
          <StatusIcon size={16} />
          <span>{statusLabel}</span>
        </div>

        <div className="reactor-orbit">
          <div className="reactor-orbit-ticks" aria-hidden="true" />
          <div className="reactor-orbit-halo" aria-hidden="true" />

          <svg
            className="reactor-svg"
            viewBox="0 0 400 400"
            role="img"
            aria-label={`实时声压 ${Math.round(snapshot.currentDb)} 分贝`}
          >
            {Array.from({ length: barCount }).map((_, idx) => {
              const angle = (idx / barCount) * Math.PI * 2 - Math.PI / 2;
              const bandVal = bands[idx % Math.max(1, bands.length)] ?? dbRatio * 0.45;
              const barLen = 5 + bandVal * 30 + dbRatio * 4;
              const rInner = 181;
              const x1 = 200 + Math.cos(angle) * rInner;
              const y1 = 200 + Math.sin(angle) * rInner;
              const x2 = 200 + Math.cos(angle) * (rInner + barLen);
              const y2 = 200 + Math.sin(angle) * (rInner + barLen);
              return (
                <line
                  key={idx}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={accent}
                  strokeWidth={idx % 3 === 0 ? 3 : 2}
                  strokeLinecap="round"
                  opacity={0.18 + bandVal * 0.66}
                />
              );
            })}

            <circle
              cx="200"
              cy="200"
              r={RING_RADIUS + 12}
              fill="none"
              stroke="rgba(148, 163, 184, 0.1)"
              strokeWidth="1"
            />
            <circle
              cx="200"
              cy="200"
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(148, 163, 184, 0.17)"
              strokeWidth="9"
            />
            <circle
              cx="200"
              cy="200"
              r={RING_RADIUS}
              fill="none"
              stroke={accent}
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 200 200)"
              className="reactor-progress-ring"
            />
            <circle
              cx="200"
              cy="200"
              r={RING_RADIUS - 22}
              fill="none"
              stroke={`${accent}44`}
              strokeWidth="1"
              strokeDasharray="2 10"
            />
          </svg>

          <div className="reactor-core">
            <span className="reactor-core-label">连续安静</span>
            <strong className="reactor-clock tabular-nums">
              {formatDuration(snapshot.currentStreakSeconds)}
            </strong>
            <div className="reactor-core-live">
              <span className="reactor-live-dot" />
              <span className="tabular-nums">
                {snapshot.running || snapshot.totalSeconds > 0 || audioLive
                  ? `${Math.round(snapshot.currentDb)} dB`
                  : '待采集'}
              </span>
              <span className="reactor-core-sep" />
              <span className="tabular-nums">+{snapshot.earnedEnergy} 能量</span>
            </div>
            {snapshot.challengeRemainingSeconds !== null ? (
              <div className="reactor-challenge tabular-nums">
                <Timer size={13} />
                {snapshot.challengeCompleted
                  ? '挑战已完成'
                  : `挑战剩余 ${formatDuration(snapshot.challengeRemainingSeconds)}`}
              </div>
            ) : (
              <div className="reactor-challenge reactor-challenge--free">
                <Sparkles size={13} />
                自由守护中
              </div>
            )}
          </div>

          {snapshot.status === 'breach' && (
            <svg className="reactor-cracks" viewBox="0 0 400 400" aria-hidden="true">
              <path d="M200 44 L188 92 L206 121 L180 160" />
              <path d="M342 252 L300 238 L278 259 L250 246" />
              <path d="M87 122 L118 153 L100 180 L130 203" />
              <path d="M266 342 L252 312 L276 292" />
            </svg>
          )}
        </div>

        <div className="reactor-scale" aria-hidden="true">
          <div className="reactor-scale-labels">
            <span>环境底噪 · {settings.baselineDb} dB</span>
            <span className="is-warn">警戒 · {settings.warningDb} dB</span>
            <span className="is-danger">超标 · {settings.breachDb} dB</span>
          </div>
          <div className="reactor-scale-track">
            <div
              className="reactor-scale-fill"
              style={{
                width: `${Math.min(100, Math.max(4, ((snapshot.currentDb - 20) / 76) * 100))}%`,
              }}
            />
            <i
              className="reactor-scale-mark is-warn"
              style={{ left: `${Math.min(100, Math.max(0, ((settings.warningDb - 20) / 76) * 100))}%` }}
            />
            <i
              className="reactor-scale-mark is-danger"
              style={{ left: `${Math.min(100, Math.max(0, ((settings.breachDb - 20) / 76) * 100))}%` }}
            />
          </div>
          <div className="reactor-foot">
            <span>
              安静率 <b className="tabular-nums">{snapshot.quietRate.toFixed(1)}%</b>
            </span>
            <span>
              最长连胜{' '}
              <b className="tabular-nums">{formatDuration(snapshot.longestStreakSeconds)}</b>
            </span>
            <span>
              超标 <b className="tabular-nums">{snapshot.breachCount} 次</b>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
