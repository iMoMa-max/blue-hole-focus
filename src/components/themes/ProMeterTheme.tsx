import React from 'react';
import { CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { formatDuration } from '../../core/QuietEngine';
import { getStatusAccent, getStatusLabel, ThemeVisualProps } from './themeProps';

export const ProMeterTheme: React.FC<ThemeVisualProps> = ({
  snapshot,
  settings,
  audioLive = false,
}) => {
  const accent = getStatusAccent(snapshot.status);
  const minScale = 20;
  const maxScale = 95;
  const toPercent = (db: number) =>
    Math.min(100, Math.max(0, ((db - minScale) / (maxScale - minScale)) * 100));

  const currentPct = toPercent(snapshot.currentDb);
  const warnPct = toPercent(settings.warningDb);
  const breachPct = toPercent(settings.breachDb);
  const segments = 40;

  const isCountdown = snapshot.challengeRemainingSeconds !== null;
  const mainTimerText = isCountdown
    ? formatDuration(snapshot.challengeRemainingSeconds ?? 0)
    : formatDuration(snapshot.totalSeconds);
  const timerLabel = isCountdown
    ? snapshot.challengeCompleted
      ? '安静挑战 · 已完成'
      : '安静挑战倒计时'
    : '自由守护时长';

  const paused = !snapshot.running && snapshot.totalSeconds > 0;
  const StatusIcon =
    snapshot.status === 'quiet'
      ? CheckCircle2
      : snapshot.status === 'idle'
        ? ShieldCheck
        : ShieldAlert;
  const statusText = paused
    ? '已暂停 · 计时冻结'
    : getStatusLabel(snapshot.status, snapshot.graceRemainingSeconds);

  return (
    <div className="meter-theme">
      <div className={`status-pill ${snapshot.status}`}>
        <StatusIcon size={18} />
        <span>{statusText}</span>
      </div>

      <div className="meter-grid">
        <div className="meter-panel meter-panel--timer">
          <span className="meter-panel-label">{timerLabel}</span>
          <strong className="meter-big tabular-nums">{mainTimerText}</strong>
          <div className="meter-progress">
            <i style={{ width: `${Math.round(snapshot.challengeProgress * 100)}%` }} />
          </div>
          <span className="meter-panel-foot">
            连续安静{' '}
            <b className="tabular-nums">{formatDuration(snapshot.currentStreakSeconds)}</b>
          </span>
        </div>

        <div
          className="meter-panel meter-panel--db"
          style={{ '--meter-accent': accent } as React.CSSProperties}
        >
          <span className="meter-panel-label">实时教室声压</span>
          <strong className="meter-big tabular-nums">
            {snapshot.running || snapshot.totalSeconds > 0 || audioLive
              ? Math.round(snapshot.currentDb)
              : '--'}
            <small>dB</small>
          </strong>
          <span className="meter-db-note">
            环境底噪 {settings.baselineDb} dB
            <i />
            {snapshot.running || snapshot.totalSeconds > 0 || audioLive
              ? `超出底噪 +${Math.max(0, Math.round(snapshot.currentDb - settings.baselineDb))} dB`
              : '等待开始采集'}
          </span>
        </div>
      </div>

      <div className="meter-scale">
        <div className="meter-segments">
          {Array.from({ length: segments }).map((_, idx) => {
            const segPct = ((idx + 1) / segments) * 100;
            const active = currentPct >= segPct - 1.6;
            const segColor =
              segPct >= breachPct
                ? '#ef4444'
                : segPct >= warnPct
                  ? '#f59e0b'
                  : '#10b981';
            return (
              <i
                key={idx}
                className={active ? 'is-on' : ''}
                style={{
                  background: active ? segColor : undefined,
                  boxShadow: active ? `0 0 12px ${segColor}66` : undefined,
                }}
              />
            );
          })}
        </div>
        <div className="meter-threshold-labels">
          <span>安静</span>
          <span className="is-warn" style={{ left: `${warnPct}%` }}>
            警戒 {settings.warningDb} dB
          </span>
          <span className="is-danger" style={{ left: `${breachPct}%` }}>
            超标 {settings.breachDb} dB
          </span>
        </div>
      </div>

      <div className="meter-bottom">
        <div className="meter-stat">
          <span>课堂安静率</span>
          <strong className="tabular-nums">{snapshot.quietRate.toFixed(1)}%</strong>
        </div>
        <div className="meter-stat">
          <span>最长连续安静</span>
          <strong className="tabular-nums">
            {formatDuration(snapshot.longestStreakSeconds)}
          </strong>
        </div>
        <div className="meter-stat">
          <span>超标次数</span>
          <strong className="tabular-nums">{snapshot.breachCount}</strong>
        </div>
        <div className="meter-stat">
          <span>专注积分</span>
          <strong className="tabular-nums">+{snapshot.earnedEnergy}</strong>
        </div>
      </div>
    </div>
  );
};
