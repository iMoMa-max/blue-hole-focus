import React, { useMemo } from 'react';
import { BarChart3, RotateCcw, Sparkles, Trophy, X } from 'lucide-react';
import { formatDuration } from '../core/QuietEngine';
import { SessionSummary } from '../core/types';

interface CelebrationModalProps {
  summary: SessionSummary;
  onViewReport: () => void;
  onNewRound: () => void;
  onClose: () => void;
}

const CONFETTI_COLORS = ['#34d399', '#38bdf8', '#fbbf24', '#f472b6', '#a78bfa', '#f8fafc'];

export const CelebrationModal: React.FC<CelebrationModalProps> = ({
  summary,
  onViewReport,
  onNewRound,
  onClose,
}) => {
  const confetti = useMemo(
    () =>
      Array.from({ length: 42 }, (_, i) => ({
        id: i,
        left: 4 + Math.random() * 92,
        delay: Math.random() * 1.6,
        duration: 2.8 + Math.random() * 2.2,
        size: 5 + Math.random() * 7,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        rounded: Math.random() > 0.55,
      })),
    [],
  );

  const isFocus = summary.mode === 'focus';

  return (
    <div className="modal-backdrop celebration-backdrop" onClick={onClose}>
      <div
        className="celebration-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="celebration-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="celebration-confetti" aria-hidden="true">
          {confetti.map((piece) => (
            <i
              key={piece.id}
              style={{
                left: `${piece.left}%`,
                width: `${piece.size}px`,
                height: `${piece.size * (piece.rounded ? 1 : 0.45)}px`,
                background: piece.color,
                borderRadius: piece.rounded ? '999px' : '2px',
                animationDelay: `${piece.delay}s`,
                animationDuration: `${piece.duration}s`,
              }}
            />
          ))}
        </div>

        <button
          type="button"
          className="btn icon-btn celebration-close"
          onClick={onClose}
          aria-label="关闭"
        >
          <X size={16} />
        </button>

        <div className="celebration-emblem">
          <Trophy size={30} />
          <span className="celebration-spark celebration-spark--one">✦</span>
          <span className="celebration-spark celebration-spark--two">✧</span>
        </div>

        <p className="celebration-eyebrow">
          {isFocus ? 'FOCUS SESSION COMPLETE' : 'QUIET CHALLENGE COMPLETE'}
        </p>
        <h2 id="celebration-title" className="celebration-title">
          {isFocus ? '专注目标达成' : '安静挑战达成'}
        </h2>
        <p className="celebration-copy">
          {isFocus
            ? '这一段沉浸的蓝洞潜行时光圆满完成。每一次专注，都在悄悄点亮你的深海世界。'
            : '这一段时间，全班一起把喧闹留在了门外。安静，是你们共同完成的作品。'}
        </p>

        {isFocus ? (
          <>
            <div className="celebration-grade-row">
              <div className="celebration-grade">
                <span>本次模式</span>
                <strong style={{ fontSize: '20px' }}>专注</strong>
              </div>
              <div className="celebration-primary-stat">
                <span>沉浸专注时长</span>
                <strong className="tabular-nums">{formatDuration(summary.totalSeconds)}</strong>
              </div>
            </div>

            <div className="celebration-stats">
              <div>
                <span>目标状态</span>
                <strong>已达成</strong>
              </div>
              <div>
                <span>获得星级</span>
                <strong className="tabular-nums">+{summary.earnedStars} ★</strong>
              </div>
              <div>
                <span>专注能量</span>
                <strong className="tabular-nums">+{summary.earnedEnergy}</strong>
              </div>
              <div>
                <span>环境干扰</span>
                <strong>纯专注</strong>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="celebration-grade-row">
              <div className="celebration-grade">
                <span>本次评级</span>
                <strong>{summary.grade}</strong>
              </div>
              <div className="celebration-primary-stat">
                <span>课堂安静率</span>
                <strong className="tabular-nums">{summary.quietRate.toFixed(1)}%</strong>
              </div>
            </div>

            <div className="celebration-stats">
              <div>
                <span>连续安静</span>
                <strong className="tabular-nums">
                  {formatDuration(summary.longestStreakSeconds)}
                </strong>
              </div>
              <div>
                <span>获得星级</span>
                <strong className="tabular-nums">+{summary.earnedStars} ★</strong>
              </div>
              <div>
                <span>专注能量</span>
                <strong className="tabular-nums">+{summary.earnedEnergy}</strong>
              </div>
              <div>
                <span>超标次数</span>
                <strong className="tabular-nums">{summary.breachCount}</strong>
              </div>
            </div>
          </>
        )}

        <div className="celebration-archive-note">
          <Sparkles size={12} />
          {isFocus ? '本节专注记录已自动归档至历史档案' : '本节已自动归档至班级荣誉档案'}
        </div>

        <div className="celebration-actions">
          <button
            type="button"
            className="btn btn-primary celebration-main-action"
            onClick={onViewReport}
          >
            <BarChart3 size={16} />
            查看完整战报
          </button>
          <button type="button" className="btn" onClick={onNewRound}>
            <RotateCcw size={15} />
            开启新一轮
          </button>
        </div>

        <button type="button" className="celebration-continue" onClick={onClose}>
          <Sparkles size={14} />
          {isFocus ? '继续本节专注时光' : '继续本节安静时光'}
        </button>
      </div>
    </div>
  );
};
