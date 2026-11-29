import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Image as ImageIcon,
  Save,
  Star,
  X,
} from 'lucide-react';
import { downloadReportPosterPng, downloadSessionCsv } from '../core/exporter';
import { formatDuration } from '../core/QuietEngine';
import { ClassHonorProfile, QuietSettings, SessionSummary } from '../core/types';

interface SessionReportModalProps {
  open: boolean;
  summary: SessionSummary | null;
  settings: QuietSettings;
  honor: ClassHonorProfile;
  alreadyArchived: boolean;
  onArchiveSession: (summary: SessionSummary) => void;
  onClose: () => void;
}

export const SessionReportModal: React.FC<SessionReportModalProps> = ({
  open,
  summary,
  settings,
  honor,
  alreadyArchived,
  onArchiveSession,
  onClose,
}) => {
  const [tab, setTab] = useState<'current' | 'history'>('current');
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open || tab !== 'current' || !summary) return;
    const canvas = chartCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 640;
    const h = canvas.clientHeight || 190;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const padL = 42;
    const padR = 14;
    const padT = 14;
    const padB = 24;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const minDb = 20;
    const maxDb = 95;
    const toY = (db: number) =>
      padT + plotH - ((Math.min(maxDb, Math.max(minDb, db)) - minDb) / (maxDb - minDb)) * plotH;

    // Grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    [30, 50, 70, 90].forEach((tick) => {
      const y = toY(tick);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText(`${tick}`, 8, y + 4);
    });

    // Threshold guides
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
    ctx.beginPath();
    ctx.moveTo(padL, toY(settings.warningDb));
    ctx.lineTo(padL + plotW, toY(settings.warningDb));
    ctx.stroke();

    ctx.strokeStyle = 'rgba(248, 113, 113, 0.75)';
    ctx.beginPath();
    ctx.moveTo(padL, toY(settings.breachDb));
    ctx.lineTo(padL + plotW, toY(settings.breachDb));
    ctx.stroke();
    ctx.restore();

    const pts = summary.waveHistory;
    if (pts.length > 1) {
      const maxOffset = Math.max(1, pts[pts.length - 1].offsetSec);
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const x = padL + (pt.offsetSec / maxOffset) * plotW;
        const y = toY(pt.db);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.lineTo(padL, padT + plotH);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.fill();

      // Breach markers
      summary.breaches.forEach((b) => {
        const offset = b.peakOffsetSec ?? b.startOffsetSec;
        const bx = padL + (Math.min(maxOffset, offset) / maxOffset) * plotW;
        const by = toY(b.peakDb);
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
        ctx.fill();
      });
    } else {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText('开始守护至少数秒后将在此显示完整声浪走势图', padL + 16, padT + plotH / 2);
    }

    ctx.restore();
  }, [open, tab, summary, settings.warningDb, settings.breachDb]);

  if (!open || !summary) return null;

  const gradeColors: Record<string, string> = {
    S: '#34d399',
    A: '#38bdf8',
    B: '#fbbf24',
    C: '#f87171',
  };
  const gradeColor = gradeColors[summary.grade] ?? '#38bdf8';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '760px' }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <BarChart3 size={22} style={{ color: '#38bdf8' }} />
            <div>
              <h2 className="modal-title">课堂安静统计与战报导出</h2>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                {summary.className} · 累计获得 {honor.totalStars} ★ · {honor.totalQuietMinutes.toFixed(1)} 分钟专注安静
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className={`btn ${tab === 'current' ? 'btn-active' : ''}`}
              onClick={() => setTab('current')}
            >
              本节报告
            </button>
            <button
              type="button"
              className={`btn ${tab === 'history' ? 'btn-active' : ''}`}
              onClick={() => setTab('history')}
            >
              <History size={14} />
              历史档案 ({honor.recentSessions.length})
            </button>
            <button type="button" className="btn icon-btn" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        {tab === 'current' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Top Summary Banner */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '14px', alignItems: 'stretch' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))',
                  gap: '10px',
                }}
              >
                <div className="glass-card" style={{ padding: '12px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>课堂安静率</div>
                  <div className="tabular-nums" style={{ fontSize: '24px', fontWeight: 800, color: '#34d399', marginTop: '4px' }}>
                    {summary.quietRate.toFixed(1)}%
                  </div>
                </div>
                <div className="glass-card" style={{ padding: '12px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>最长连胜</div>
                  <div className="tabular-nums" style={{ fontSize: '24px', fontWeight: 800, color: '#38bdf8', marginTop: '4px' }}>
                    {formatDuration(summary.longestStreakSeconds)}
                  </div>
                </div>
                <div className="glass-card" style={{ padding: '12px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>总监测时长</div>
                  <div className="tabular-nums" style={{ fontSize: '24px', fontWeight: 800, marginTop: '4px' }}>
                    {formatDuration(summary.totalSeconds)}
                  </div>
                </div>
                <div className="glass-card" style={{ padding: '12px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>超标次数 / 峰值</div>
                  <div className="tabular-nums" style={{ fontSize: '20px', fontWeight: 800, color: summary.breachCount === 0 ? '#34d399' : '#fbbf24', marginTop: '6px' }}>
                    {summary.breachCount} 次 · {summary.peakDb.toFixed(0)} dB
                  </div>
                </div>
              </div>

              <div
                className="glass-card"
                style={{
                  minWidth: '108px',
                  padding: '12px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderColor: gradeColor,
                }}
              >
                <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>评级</span>
                <span style={{ fontSize: '42px', fontWeight: 900, lineHeight: 1.05, color: gradeColor }}>
                  {summary.grade}
                </span>
                <span style={{ fontSize: '11px', color: '#fbbf24', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px', marginTop: '2px' }}>
                  <Star size={11} fill="#fbbf24" /> +{summary.earnedStars}
                </span>
              </div>
            </div>

            {/* Waveform History Chart */}
            <div className="glass-card" style={{ padding: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700, marginBottom: '8px' }}>
                <span>全时段声浪走势图（红点表示超标触发时刻）</span>
                <span style={{ color: 'var(--text-secondary)' }}>平均音量 {summary.avgDb.toFixed(1)} dB</span>
              </div>
              <canvas
                ref={chartCanvasRef}
                style={{ display: 'block', width: '100%', height: '185px' }}
              />
            </div>

            {/* Breach Event Timeline */}
            <div className="glass-card" style={{ padding: '14px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '10px' }}>
                超标事件时间轴（{summary.breaches.length} 条）
              </div>
              {summary.breaches.length === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#34d399', padding: '6px 0' }}>
                  <CheckCircle2 size={16} />
                  <span>本节全程未发生持续超标事件，班级专注度极佳！</span>
                </div>
              ) : (
                <div style={{ maxHeight: '150px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {summary.breaches.map((b, idx) => (
                    <div
                      key={b.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        background: 'rgba(239, 68, 68, 0.09)',
                        fontSize: '12px',
                      }}
                    >
                      <span style={{ fontWeight: 700 }}>#{idx + 1} · 课堂第 {formatDuration(b.startOffsetSec)}</span>
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {new Date(b.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}
                      </span>
                      <span className="tabular-nums" style={{ color: '#fbbf24', fontWeight: 600 }}>
                        持续 {b.durationSec.toFixed(1)} 秒
                      </span>
                      <span className="tabular-nums" style={{ color: '#f87171', fontWeight: 700 }}>
                        峰值 {b.peakDb.toFixed(1)} dB
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer Action Buttons */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <button
                type="button"
                className="btn"
                disabled={summary.totalSeconds < 3}
                onClick={() => onArchiveSession(summary)}
              >
                <Save size={15} />
                <span>{alreadyArchived ? '更新归档记录' : '保存至班级历史档案'}</span>
              </button>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => downloadSessionCsv(summary)}
                >
                  <FileSpreadsheet size={15} />
                  <span>导出 CSV 表格</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    downloadReportPosterPng(summary, settings.warningDb, settings.breachDb)
                  }
                >
                  <ImageIcon size={15} />
                  <span>导出 PNG 安静战报</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* History Tab */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {honor.recentSessions.length === 0 ? (
              <div className="glass-card" style={{ padding: '28px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px' }}>
                暂无历史归档记录。完成一次安静挑战或点击「保存至班级历史档案」即可在此查看对比。
              </div>
            ) : (
              honor.recentSessions.map((item) => (
                <div
                  key={item.id}
                  className="glass-card"
                  style={{
                    padding: '12px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Award size={15} style={{ color: gradeColors[item.grade] ?? '#38bdf8' }} />
                      <span style={{ fontWeight: 700, fontSize: '14px' }}>
                        {item.className} · 评级 {item.grade}
                      </span>
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                      {new Date(item.endedAt).toLocaleString('zh-CN', { hour12: false })}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '12px', fontWeight: 600 }}>
                    <span>时长 {formatDuration(item.totalSeconds)}</span>
                    <span style={{ color: '#34d399' }}>安静率 {item.quietRate.toFixed(1)}%</span>
                    <span>超标 {item.breachCount} 次</span>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => downloadSessionCsv(item)}
                      style={{ padding: '4px 8px', fontSize: '11px' }}
                    >
                      <Download size={12} /> CSV
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
