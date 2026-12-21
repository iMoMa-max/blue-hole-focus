import React, { useEffect, useState } from 'react';
import { Award, Compass, Flame, ShieldAlert, Sparkles, Timer, Volume2 } from 'lucide-react';
import { AudioSourceMode } from '../audio/AudioMonitor';
import { AquariumLevelProgress } from '../core/aquarium';
import { formatDuration } from '../core/QuietEngine';
import { EngineSnapshot, QuietSettings } from '../core/types';

interface ChallengePanelProps {
  snapshot: EngineSnapshot;
  settings: QuietSettings;
  levelProgress: AquariumLevelProgress;
  audioMode: AudioSourceMode;
  demoDb: number;
  onStartChallenge: (seconds: number) => void;
  onDemoDbChange: (db: number) => void;
  onDemoBurst: (peakDb: number, durationMs: number) => void;
}

const CHALLENGE_PRESETS = [
  { label: '5 分', seconds: 300 },
  { label: '10 分', seconds: 600 },
  { label: '20 分', seconds: 1200 },
  { label: '45 分', seconds: 2700 },
  { label: '自由', seconds: 0 },
];

export const ChallengePanel: React.FC<ChallengePanelProps> = ({
  snapshot,
  settings,
  levelProgress,
  audioMode,
  demoDb,
  onStartChallenge,
  onDemoDbChange,
  onDemoBurst,
}) => {
  const [customOpen, setCustomOpen] = useState(false);
  const [customMinutes, setCustomMinutes] = useState(
    Math.max(1, Math.round(settings.challengeDurationSeconds / 60) || 20),
  );

  useEffect(() => {
    setCustomMinutes(Math.max(1, Math.round(settings.challengeDurationSeconds / 60) || 20));
  }, [settings.challengeDurationSeconds]);

  const isPresetActive = (seconds: number) =>
    settings.challengeDurationSeconds === seconds;
  const isCustomValue =
    !CHALLENGE_PRESETS.some((preset) => preset.seconds === settings.challengeDurationSeconds) &&
    settings.challengeDurationSeconds > 0;

  const timerLabel = snapshot.challengeRemainingSeconds !== null
    ? snapshot.challengeCompleted
      ? '下潜完成'
      : '下潜倒计时'
    : '自由潜行时长';
  const timerValue = snapshot.challengeRemainingSeconds !== null
    ? snapshot.challengeRemainingSeconds
    : snapshot.totalSeconds;

  const startCustom = () => {
    const minutes = Math.min(180, Math.max(1, Math.round(Number(customMinutes) || 1)));
    onStartChallenge(minutes * 60);
    setCustomOpen(false);
  };

  return (
    <footer className="challenge-bar glass-panel">
      <div className="challenge-group challenge-group--timer">
        <div className="challenge-clock">
          <span className="challenge-clock-icon">
            <Timer size={17} />
          </span>
          <div>
            <span className="challenge-clock-label">{timerLabel}</span>
            <strong className="challenge-clock-value tabular-nums">
              {formatDuration(timerValue)}
            </strong>
          </div>
        </div>

        <div className="challenge-presets">
          {CHALLENGE_PRESETS.map((preset) => (
            <button
              key={preset.seconds}
              type="button"
              className={`challenge-preset ${
                isPresetActive(preset.seconds) ? 'is-active' : ''
              }`}
              onClick={() => onStartChallenge(preset.seconds)}
              title={
                preset.seconds === 0
                  ? '切换为自由正计时'
                  : `开始一轮 ${preset.label}蓝洞专注`
              }
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            className={`challenge-preset ${isCustomValue ? 'is-active' : ''}`}
            onClick={() => setCustomOpen((open) => !open)}
          >
            自定义
          </button>

          {customOpen && (
            <div className="challenge-custom">
              <label htmlFor="custom-minutes">分钟</label>
              <input
                id="custom-minutes"
                type="number"
                min={1}
                max={180}
                value={customMinutes}
                onChange={(event) => setCustomMinutes(Number(event.target.value))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') startCustom();
                  if (event.key === 'Escape') setCustomOpen(false);
                }}
                autoFocus
              />
              <button type="button" className="btn btn-primary" onClick={startCustom}>
                开始
              </button>
            </div>
          )}
        </div>
      </div>

      {audioMode === 'demo' && (
        <div className="challenge-demo">
          <Volume2 size={14} />
          <span className="challenge-demo-label">模拟声压</span>
          <input
            type="range"
            min={24}
            max={85}
            value={demoDb}
            onChange={(event) => onDemoDbChange(Number(event.target.value))}
            aria-label="模拟环境声压"
          />
          <span className="challenge-demo-value tabular-nums">{demoDb} dB</span>
          <button
            type="button"
            className="btn challenge-demo-btn"
            onClick={() => onDemoBurst(settings.breachDb + 12, 900)}
            title="模拟短暂响动（测试瞬间噪音吓跑鱼群）"
          >
            轻响测试
          </button>
          <button
            type="button"
            className="btn challenge-demo-btn is-danger"
            onClick={() =>
              onDemoBurst(settings.breachDb + 15, (settings.graceSeconds + 1.4) * 1000)
            }
            title="模拟持续喧哗，触发鱼群逃离与超标状态"
          >
            喧哗测试
          </button>
        </div>
      )}

      <div className="challenge-stats">
        <div className="challenge-stat">
          <Award size={15} className="is-quiet" />
          <span>
            安静率 <b className="tabular-nums">{snapshot.quietRate.toFixed(1)}%</b>
          </span>
        </div>
        <div className="challenge-stat">
          <Flame size={15} className="is-warn" />
          <span>
            最长连胜 <b className="tabular-nums">{formatDuration(snapshot.longestStreakSeconds)}</b>
          </span>
        </div>
        <div className="challenge-stat">
          <ShieldAlert
            size={15}
            className={snapshot.breachCount > 0 ? 'is-danger' : 'is-muted'}
          />
          <span>
            超标 <b className="tabular-nums">{snapshot.breachCount} 次</b>
          </span>
        </div>
        <div className="challenge-stat">
          <Compass size={15} style={{ color: levelProgress.current.accentColor }} />
          <span>
            蓝洞 <b className="tabular-nums">Lv.{levelProgress.current.level}</b>
          </span>
        </div>
        <div className="challenge-stat" title="本局水族馆鱼群积分（每局重新累计，图鉴跨局保留）">
          <Sparkles size={15} className="is-star" />
          <span>
            本局积分 <b className="tabular-nums">{levelProgress.totalPoints}</b>
          </span>
        </div>
      </div>
    </footer>
  );
};
