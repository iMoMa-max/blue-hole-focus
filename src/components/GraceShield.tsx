import React from 'react';

interface GraceShieldProps {
  remainingSeconds: number;
  graceSeconds: number;
}

/**
 * Full-stage translucent countdown shield. It appears the instant the class
 * crosses the breach threshold and gives students a visible last chance to
 * self-correct before the streak is actually broken.
 */
export const GraceShield: React.FC<GraceShieldProps> = ({
  remainingSeconds,
  graceSeconds,
}) => {
  const safeTotal = Math.max(0.1, graceSeconds);
  const remainingRatio = Math.max(0, Math.min(1, remainingSeconds / safeTotal));
  const radius = 74;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - remainingRatio);

  return (
    <div className="grace-shield" role="status" aria-live="assertive">
      <div className="grace-shield-card">
        <svg viewBox="0 0 180 180" className="grace-shield-ring">
          <circle cx="90" cy="90" r={radius} className="grace-shield-track" />
          <circle
            cx="90"
            cy="90"
            r={radius}
            className="grace-shield-progress"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 90 90)"
          />
        </svg>
        <div className="grace-shield-content">
          <span className="grace-shield-title">护盾缓冲</span>
          <strong className="grace-shield-time tabular-nums">
            {remainingSeconds.toFixed(1)}
            <small>s</small>
          </strong>
          <span className="grace-shield-hint">嘘——还有机会</span>
        </div>
      </div>
    </div>
  );
};
