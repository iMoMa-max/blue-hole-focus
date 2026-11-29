import React from 'react';
import { ShieldAlert, ShieldCheck, Sparkles, Timer } from 'lucide-react';
import { formatDuration } from '../core/QuietEngine';
import { EngineSnapshot, QuietSettings } from '../core/types';
import { getStatusLabel } from './themes/themeProps';

interface StageHeroProps {
  snapshot: EngineSnapshot;
  settings: QuietSettings;
  audioLive?: boolean;
  /** Force a deep-glass card (used on top of the aquarium). */
  onDark?: boolean;
}

/**
 * Large-format projection HUD shared by the immersive visual themes.
 * The continuous quiet streak is deliberately the biggest number on screen:
 * students should be able to read it from the back of the classroom.
 */
export const StageHero: React.FC<StageHeroProps> = ({
  snapshot,
  settings,
  audioLive = false,
  onDark = false,
}) => {
  const paused = !snapshot.running && snapshot.totalSeconds > 0;
  const notStarted = !snapshot.running && snapshot.totalSeconds <= 0;
  const statusTone = snapshot.running ? snapshot.status : 'idle';
  const label = paused
    ? '已暂停 · 计时冻结'
    : notStarted
      ? '准备就绪 · 等待开始'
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
          label: snapshot.challengeCompleted ? '挑战' : '挑战剩余',
          value: snapshot.challengeCompleted
            ? '已完成'
            : formatDuration(snapshot.challengeRemainingSeconds),
        }
      : null;

  const hint = paused
    ? '点击「开始守护」继续本节计时'
    : notStarted
      ? '点击顶部「开始守护」，让安静被看见'
      : snapshot.status === 'breach'
        ? '全班一起深呼吸，轻声提醒彼此'
        : snapshot.status === 'grace-buffer'
          ? '嘘——护盾正在倒计时，请收小声音'
          : '保持平稳呼吸，让安静自然发生';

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
          <span>专注积分</span>
          <strong className="tabular-nums">+{snapshot.earnedEnergy}</strong>
        </div>
        <div className="hero-metric">
          <span>课堂安静率</span>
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
