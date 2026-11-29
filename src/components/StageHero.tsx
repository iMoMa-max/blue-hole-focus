import React from 'react';
import { ShieldAlert, ShieldCheck, Sparkles, Timer } from 'lucide-react';
import { AquariumLevelProgress } from '../core/aquarium';
import { formatDuration } from '../core/QuietEngine';
import { EngineSnapshot, QuietSettings } from '../core/types';
import { getStatusLabel } from './themes/themeProps';

interface StageHeroProps {
  snapshot: EngineSnapshot;
  settings: QuietSettings;
  levelProgress: AquariumLevelProgress;
  sessionAquariumPoints: number;
  audioLive?: boolean;
  /** Force a deep-glass card on top of the ocean canvas. */
  onDark?: boolean;
}

export const StageHero: React.FC<StageHeroProps> = ({
  snapshot,
  settings,
  levelProgress,
  sessionAquariumPoints,
  audioLive = false,
  onDark = false,
}) => {
  const paused = !snapshot.running && snapshot.totalSeconds > 0;
  const notStarted = !snapshot.running && snapshot.totalSeconds <= 0;
  const statusTone = snapshot.running ? snapshot.status : 'idle';
  const label = paused
    ? '已暂停 · 水流静止'
    : notStarted
      ? `Lv.${levelProgress.current.level} ${levelProgress.current.name} · 准备下潜`
      : getStatusLabel(snapshot.status, snapshot.graceRemainingSeconds);

  const StatusIcon =
    snapshot.running && snapshot.status === 'quiet'
      ? ShieldCheck
      : snapshot.running &&
          (snapshot.status === 'breach' || snapshot.status === 'grace-buffer')
        ? ShieldAlert
        : Sparkles;

  const challenge =
    snapshot.challengeRemainingSeconds !== null
      ? {
          label: snapshot.challengeCompleted ? '专注目标' : '剩余时间',
          value: snapshot.challengeCompleted
            ? '已完成'
            : formatDuration(snapshot.challengeRemainingSeconds),
        }
      : null;

  const hint = paused
    ? '点击「开始下潜」继续本轮蓝洞专注'
    : notStarted
      ? `每安静 ${settings.aquariumSpawnIntervalSec} 秒游来 1 条新鱼并加分，噪音会吓走 ${settings.aquariumNoiseFleeCount} 尾鱼`
      : snapshot.status === 'breach'
        ? '嘘——水下声波惊动鱼群了，请立刻保持安静'
        : snapshot.status === 'grace-buffer'
          ? '声音偏大，收声留住蓝洞里的鱼群'
          : `蓝洞静谧潜行中 · 等级越高越易邂逅稀有高分鱼`;

  return (
    <section
      className={`stage-hero ${onDark ? 'stage-hero--dark' : ''} ${
        notStarted ? 'is-idle' : ''
      }`}
      aria-live="polite"
    >
      <div className={`status-pill ${statusTone}`}>
        <StatusIcon size={16} />
        <span>{label}</span>
      </div>

      <div className="hero-main">
        <div className="hero-main-label">连续安静</div>
        <div className="hero-clock tabular-nums">
          {formatDuration(snapshot.currentStreakSeconds)}
        </div>
        <div className="hero-hint">{hint}</div>
      </div>

      <div className="hero-metrics">
        <div className="hero-metric">
          <span>实时声压</span>
          <strong className="tabular-nums">
            {snapshot.running || snapshot.totalSeconds > 0 || audioLive
              ? `${Math.round(snapshot.currentDb)} dB`
              : '—'}
          </strong>
        </div>
        <div className="hero-metric">
          <span>水族馆积分</span>
          <strong className="tabular-nums" style={{ color: levelProgress.current.accentColor }}>
            {levelProgress.totalPoints}
            {sessionAquariumPoints > 0 && (
              <small style={{ fontSize: '0.62em', opacity: 0.85, marginLeft: '4px' }}>
                (+{sessionAquariumPoints})
              </small>
            )}
          </strong>
        </div>
        <div className="hero-metric">
          <span>专注安静率</span>
          <strong className="tabular-nums">{snapshot.quietRate.toFixed(1)}%</strong>
        </div>
        {challenge && (
          <div className="hero-metric hero-metric--challenge">
            <span>{challenge.label}</span>
            <strong className="tabular-nums">
              {snapshot.challengeCompleted ? (
                <>
                  <Timer size={15} /> {challenge.value}
                </>
              ) : (
                challenge.value
              )}
            </strong>
          </div>
        )}
      </div>

      {snapshot.challengeRemainingSeconds !== null && (
        <div className="hero-progress" aria-hidden="true">
          <div
            className="hero-progress-fill"
            style={{ width: `${Math.round(snapshot.challengeProgress * 100)}%` }}
          />
        </div>
      )}

      <span className="sr-only">
        当前环境底噪 {settings.baselineDb} dB，警戒阈值 {settings.warningDb} dB，超标阈值{' '}
        {settings.breachDb} dB。
      </span>
    </section>
  );
};
