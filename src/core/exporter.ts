import { getNativeBridge } from './nativeBridge';
import { formatDuration } from './QuietEngine';
import { SessionSummary } from './types';

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function safeFileBase(name: string): string {
  return (name || '静守班级')
    .replace(/[\\/:*?"<>|\r\n]/g, '_')
    .slice(0, 40)
    .trim() || '静守班级';
}

function formatDateTime(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function buildSessionCsv(summary: SessionSummary): string {
  const lines: string[] = [];
  if (summary.mode === 'focus') {
    lines.push('蓝洞水族馆 · 专注模式统计报告');
    lines.push(
      ['专注名称', '运行模式', '开始时间', '结束时间', '专注时长', '目标达成', '获得能量', '获得星级']
        .map(escapeCsvCell)
        .join(','),
    );
    lines.push(
      [
        summary.className,
        '专注模式',
        formatDateTime(summary.startedAt),
        formatDateTime(summary.endedAt),
        formatDuration(summary.totalSeconds),
        summary.challengeCompleted ? '已达成' : '进行中',
        summary.earnedEnergy,
        summary.earnedStars,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    return `\uFEFF${lines.join('\r\n')}`;
  }

  lines.push('蓝洞水族馆 · 教室安静监测统计报告');
  lines.push(['班级名称', '开始时间', '结束时间', '总时长', '安静时长', '安静率(%)', '最长连胜', '超标次数', '平均音量(dB)', '峰值音量(dB)', '综合评级', '获得能量', '获得星级'].map(escapeCsvCell).join(','));
  lines.push(
    [
      summary.className,
      formatDateTime(summary.startedAt),
      formatDateTime(summary.endedAt),
      formatDuration(summary.totalSeconds),
      formatDuration(summary.quietSeconds),
      summary.quietRate.toFixed(1),
      formatDuration(summary.longestStreakSeconds),
      summary.breachCount,
      summary.avgDb.toFixed(1),
      summary.peakDb.toFixed(1),
      summary.grade,
      summary.earnedEnergy,
      summary.earnedStars,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  lines.push('');
  lines.push('超标事件明细');
  lines.push(['序号', '发生时间', '课堂进度偏移', '持续时长(秒)', '峰值音量(dB)'].map(escapeCsvCell).join(','));

  if (summary.breaches.length === 0) {
    lines.push('无超标记录,全程保持极佳安静状态');
  } else {
    summary.breaches.forEach((breach, idx) => {
      lines.push(
        [
          idx + 1,
          formatDateTime(breach.timestamp),
          formatDuration(breach.startOffsetSec),
          breach.durationSec.toFixed(1),
          breach.peakDb.toFixed(1),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadSessionCsv(summary: SessionSummary): void {
  const csv = buildSessionCsv(summary);
  const dateTag = formatDateTime(summary.endedAt).replace(/[: ]/g, '-');
  const prefix = summary.mode === 'focus' ? '专注报告' : '安静课堂报告';
  const filename = `${prefix}_${safeFileBase(summary.className)}_${dateTag}.csv`;
  const bridge = getNativeBridge();
  if (bridge) {
    void bridge.exportFile(filename, utf8ToBase64(csv));
    return;
  }

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadReportPosterPng(
  summary: SessionSummary,
  warningDb: number,
  breachDb: number,
): void {
  const width = 1200;
  const height = 780;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0b1120');
  bg.addColorStop(0.55, '#0f172a');
  bg.addColorStop(1, '#111c33');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Decorative glow
  const glow = ctx.createRadialGradient(1040, 120, 20, 1040, 120, 320);
  glow.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
  glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const isFocus = summary.mode === 'focus';

  // Header
  ctx.fillStyle = isFocus ? '#38bdf8' : '#34d399';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    isFocus ? 'BLUE HOLE FOCUS · 蓝洞沉浸专注战报' : 'BLUE HOLE QUIET · 蓝洞教室安静战报',
    56,
    68,
  );

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 40px system-ui, -apple-system, sans-serif';
  ctx.fillText(summary.className, 56, 120);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '400 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${formatDateTime(summary.startedAt)}  —  ${formatDateTime(summary.endedAt)}`,
    56,
    154,
  );

  if (isFocus) {
    // Focus Mode Badge
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(932, 48, 212, 120, 22);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.09)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#38bdf8';
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 16px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('运行模式', 1038, 84);

    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 38px system-ui, -apple-system, sans-serif';
    ctx.fillText('专注模式', 1038, 138);
    ctx.restore();

    const focusMetrics = [
      { label: '沉浸专注时长', value: formatDuration(summary.totalSeconds), accent: '#38bdf8' },
      {
        label: '专注目标状态',
        value: summary.challengeCompleted ? '已达成' : '自由专注',
        accent: '#34d399',
      },
      { label: '获得专注能量', value: `+${summary.earnedEnergy}`, accent: '#a78bfa' },
      { label: '获得专注星级', value: `+${summary.earnedStars} ★`, accent: '#fbbf24' },
    ];

    focusMetrics.forEach((m, i) => {
      const x = 56 + i * 276;
      const y = 216;
      ctx.beginPath();
      ctx.roundRect(x, y, 256, 130, 18);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 16px system-ui, -apple-system, sans-serif';
      ctx.fillText(m.label, x + 22, y + 44);

      ctx.fillStyle = m.accent;
      ctx.font = '700 34px system-ui, -apple-system, sans-serif';
      ctx.fillText(m.value, x + 22, y + 96);
    });

    // Serene deep-ocean focus summary banner (no dB chart)
    ctx.beginPath();
    ctx.roundRect(56, 386, 1088, 286, 20);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = '700 28px system-ui, -apple-system, sans-serif';
    ctx.fillText('每一次专注，都在悄悄点亮你的深海蓝洞。', 96, 488);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '400 19px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      '纯净专注计时模式 · 无需麦克风、不受环境噪音干扰 · 所有鱼群成长来自你的沉浸时光',
      96,
      542,
    );

    ctx.fillStyle = '#64748b';
    ctx.font = '400 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      `蓝洞水族馆 · 专注模式  |  专注时长 ${formatDuration(summary.totalSeconds)}  |  获得能量 +${summary.earnedEnergy}`,
      56,
      736,
    );

    const url = canvas.toDataURL('image/png');
    const dateTag = formatDateTime(summary.endedAt).replace(/[: ]/g, '-');
    const filename = `专注战报_${safeFileBase(summary.className)}_${dateTag}.png`;
    const bridge = getNativeBridge();
    if (bridge) {
      const base64 = url.replace(/^data:image\/png;base64,/, '');
      void bridge.exportFile(filename, base64);
      return;
    }
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }

  // Grade badge
  const gradeColor =
    summary.grade === 'S'
      ? '#34d399'
      : summary.grade === 'A'
        ? '#38bdf8'
        : summary.grade === 'B'
          ? '#fbbf24'
          : '#f87171';

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(960, 48, 184, 120, 22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = gradeColor;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 16px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('课堂安静评级', 1052, 82);

  ctx.fillStyle = gradeColor;
  ctx.font = '800 62px system-ui, -apple-system, sans-serif';
  ctx.fillText(summary.grade, 1052, 148);
  ctx.restore();

  // 4 Metric cards
  const metrics = [
    { label: '课堂安静率', value: `${summary.quietRate.toFixed(1)}%`, accent: '#34d399' },
    { label: '最长连胜安静', value: formatDuration(summary.longestStreakSeconds), accent: '#38bdf8' },
    { label: '总监测时长', value: formatDuration(summary.totalSeconds), accent: '#a78bfa' },
    { label: '超标次数 / 峰值', value: `${summary.breachCount} 次 · ${summary.peakDb.toFixed(0)} dB`, accent: summary.breachCount === 0 ? '#34d399' : '#fbbf24' },
  ];

  metrics.forEach((m, i) => {
    const x = 56 + i * 276;
    const y = 196;
    ctx.beginPath();
    ctx.roundRect(x, y, 256, 114, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 16px system-ui, -apple-system, sans-serif';
    ctx.fillText(m.label, x + 22, y + 38);

    ctx.fillStyle = m.accent;
    ctx.font = '700 32px system-ui, -apple-system, sans-serif';
    ctx.fillText(m.value, x + 22, y + 84);
  });

  // Chart Box
  const chartX = 56;
  const chartY = 344;
  const chartW = 1088;
  const chartH = 336;

  ctx.beginPath();
  ctx.roundRect(chartX, chartY, chartW, chartH, 18);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.stroke();

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('课堂声浪变化曲线 (dB)', chartX + 24, chartY + 34);

  const plotX = chartX + 54;
  const plotY = chartY + 56;
  const plotW = chartW - 84;
  const plotH = chartH - 94;

  const minDb = 20;
  const maxDb = 95;
  const dbToY = (db: number) =>
    plotY + plotH - ((Math.min(maxDb, Math.max(minDb, db)) - minDb) / (maxDb - minDb)) * plotH;

  // Threshold dashed lines
  ctx.save();
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 1.5;

  const warnY = dbToY(warningDb);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
  ctx.beginPath();
  ctx.moveTo(plotX, warnY);
  ctx.lineTo(plotX + plotW, warnY);
  ctx.stroke();

  const breachY = dbToY(breachDb);
  ctx.strokeStyle = 'rgba(248, 113, 113, 0.65)';
  ctx.beginPath();
  ctx.moveTo(plotX, breachY);
  ctx.lineTo(plotX + plotW, breachY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#fbbf24';
  ctx.font = '500 12px system-ui, sans-serif';
  ctx.fillText(`警戒 ${warningDb} dB`, plotX + 6, warnY - 6);
  ctx.fillStyle = '#f87171';
  ctx.fillText(`超标 ${breachDb} dB`, plotX + 6, breachY - 6);

  if (summary.waveHistory.length > 1) {
    const maxOffset = Math.max(1, summary.waveHistory[summary.waveHistory.length - 1].offsetSec);
    ctx.beginPath();
    summary.waveHistory.forEach((pt, idx) => {
      const px = plotX + (pt.offsetSec / maxOffset) * plotW;
      const py = dbToY(pt.db);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Fill area
    ctx.lineTo(plotX + plotW, plotY + plotH);
    ctx.lineTo(plotX, plotY + plotH);
    ctx.closePath();
    const areaGrad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
    areaGrad.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
    areaGrad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = areaGrad;
    ctx.fill();
  } else {
    ctx.fillStyle = '#64748b';
    ctx.font = '500 16px system-ui, sans-serif';
    ctx.fillText('采样时长较短，暂无足够曲线点', plotX + 20, plotY + plotH / 2);
  }

  // Footer
  ctx.fillStyle = '#64748b';
  ctx.font = '400 15px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `获得能量 +${summary.earnedEnergy}  |  专注星级 +${summary.earnedStars} ★  |  平均音量 ${summary.avgDb.toFixed(1)} dB`,
    56,
    736,
  );

  const url = canvas.toDataURL('image/png');
  const dateTag = formatDateTime(summary.endedAt).replace(/[: ]/g, '-');
  const filename = `安静战报_${safeFileBase(summary.className)}_${dateTag}.png`;
  const bridge = getNativeBridge();
  if (bridge) {
    const base64 = url.replace(/^data:image\/png;base64,/, '');
    void bridge.exportFile(filename, base64);
    return;
  }

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
