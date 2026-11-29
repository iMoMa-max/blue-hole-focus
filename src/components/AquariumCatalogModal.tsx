import React, { useEffect, useRef, useState } from 'react';
import { Award, Compass, Fish, Lock, RotateCcw, Sparkles, X } from 'lucide-react';
import {
  AQUARIUM_LEVELS,
  AquariumLevelProgress,
  FISH_RARITY_META,
  FISH_RARITY_ORDER,
  FISH_SPECIES,
  FishSpecies,
} from '../core/aquarium';
import {
  drawArticulatedCreature,
  FishEntity,
  updateFishSpine,
} from './themes/aquariumRenderer';

interface AquariumCatalogModalProps {
  open: boolean;
  initialTab?: 'marinca' | 'levels';
  unlockedFishIds: string[];
  fishCatchCounts: Record<string, number>;
  tankFishIds: string[] | null;
  levelProgress: AquariumLevelProgress;
  onResetTank: () => void;
  onClose: () => void;
}

/** Live miniature animated preview canvas rendering each species with its real articulated spine renderer. */
const FishPortraitCanvas: React.FC<{ species: FishSpecies; unlocked: boolean }> = ({
  species,
  unlocked,
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let rafId = 0;
    const w = 78;
    const h = 54;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    const previewScale =
      species.baseSize > 52
        ? 0.36
        : species.baseSize > 34
          ? 0.56
          : species.baseSize > 24
            ? 0.72
            : 0.96;

    const segSpacing = Math.max(3, species.baseSize * previewScale * 0.22);
    const startX = species.kind === 'jellyfish' || species.kind === 'seahorse' ? w * 0.5 : w * 0.62;
    const startY = species.kind === 'jellyfish' ? h * 0.36 : h * 0.52;

    const entity: FishEntity = {
      uid: `preview-${species.id}`,
      species,
      x: startX,
      y: startY,
      vx: 30,
      vy: 0,
      facing: 1,
      turnScale: 1,
      pitch: 0,
      phase: Math.random() * Math.PI * 2,
      hideCornerX: 0.1,
      hideCornerY: 0.8,
      scaredLevel: species.kind === 'pufferfish' ? 0.35 : 0,
      panicTimer: 0,
      sizeJitter: 1,
      depth: 1,
      spine: Array.from({ length: Math.max(4, species.spineSegments) }, (_, s) => ({
        x: startX - s * segSpacing,
        y: startY,
      })),
    };

    let lastNow = performance.now();
    const draw = (now: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dt = Math.min(0.05, Math.max(0.006, (now - lastNow) / 1000));
      lastNow = now;
      const t = now * 0.001;
      entity.phase = t * 2.6;
      entity.y = startY + Math.sin(t * 1.4) * 1.2;
      updateFishSpine(entity, segSpacing, species.kind === 'ribbon-eel' ? 1.8 : 0.85, 0.62, dt);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.6);
      bg.addColorStop(0, `${species.primaryColor}24`);
      bg.addColorStop(1, 'rgba(3, 12, 24, 0.78)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      if (!unlocked) {
        ctx.filter = 'grayscale(0.78) brightness(0.68)';
      }
      drawArticulatedCreature(ctx, entity, 1, t, previewScale);
      ctx.restore();

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [species, unlocked]);

  return (
    <div
      style={{
        width: '78px',
        height: '54px',
        borderRadius: '11px',
        flexShrink: 0,
        position: 'relative',
        overflow: 'hidden',
        border: `1px solid ${unlocked ? `${species.primaryColor}66` : 'var(--border-subtle)'}`,
      }}
    >
      <canvas ref={ref} style={{ display: 'block', width: '78px', height: '54px' }} />
      {!unlocked && (
        <span
          style={{
            position: 'absolute',
            right: '4px',
            bottom: '4px',
            width: '18px',
            height: '18px',
            borderRadius: '999px',
            display: 'grid',
            placeItems: 'center',
            background: 'rgba(15, 23, 42, 0.85)',
            color: '#94a3b8',
          }}
        >
          <Lock size={10} />
        </span>
      )}
    </div>
  );
};

export const AquariumCatalogModal: React.FC<AquariumCatalogModalProps> = ({
  open,
  initialTab = 'marinca',
  unlockedFishIds,
  fishCatchCounts,
  tankFishIds,
  levelProgress,
  onResetTank,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'marinca' | 'levels'>(initialTab);

  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const unlockedSet = new Set(unlockedFishIds);
  const tankCounts = new Map<string, number>();
  for (const id of tankFishIds ?? []) {
    tankCounts.set(id, (tankCounts.get(id) ?? 0) + 1);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '900px', width: 'min(900px, 95vw)', maxHeight: '89vh', overflowY: 'auto' }}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Fish size={22} style={{ color: levelProgress.current.accentColor }} />
            <div>
              <h2 className="modal-title">蓝洞海洋图鉴 · Marinca & 等级概率</h2>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                Lv.{levelProgress.current.level} {levelProgress.current.name}（{levelProgress.current.depthLabel}） · 累计积分{' '}
                <strong className="tabular-nums" style={{ color: levelProgress.current.accentColor }}>
                  {levelProgress.totalPoints}
                </strong>{' '}
                · 已收集 {unlockedSet.size}/{FISH_SPECIES.length} 种
              </div>
            </div>
          </div>
          <button type="button" className="btn icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Aquarium Level Summary Banner */}
        <div className="marinca-level-banner glass-card">
          <div className="marinca-level-top">
            <div className="marinca-level-badge" style={{ borderColor: `${levelProgress.current.accentColor}66`, color: levelProgress.current.accentColor }}>
              <Compass size={14} />
              <span>Lv.{levelProgress.current.level} {levelProgress.current.name}</span>
              <small>{levelProgress.current.depthLabel}</small>
            </div>
            <div className="marinca-level-exp tabular-nums">
              {levelProgress.isMaxLevel ? (
                <span style={{ color: '#fbbf24', fontWeight: 700 }}>已达最高等级 · 传说概率最大化</span>
              ) : (
                <span>
                  当前 <b>{levelProgress.totalPoints}</b> / {levelProgress.next?.minPoints} 分（再获{' '}
                  <b>{levelProgress.pointsRemaining}</b> 分自动升至 Lv.{levelProgress.next?.level}）
                </span>
              )}
            </div>
          </div>
          <div className="marinca-exp-track">
            <div
              className="marinca-exp-fill"
              style={{
                width: `${Math.round(levelProgress.progress * 100)}%`,
                background: `linear-gradient(90deg, #38bdf8, ${levelProgress.current.accentColor})`,
              }}
            />
          </div>
        </div>

        {/* Tabs */}
        <div className="marinca-tabs">
          <button
            type="button"
            className={`btn marinca-tab ${activeTab === 'marinca' ? 'btn-active' : ''}`}
            onClick={() => setActiveTab('marinca')}
          >
            <Fish size={14} />
            <span>蓝洞鱼类图鉴 ({unlockedSet.size}/{FISH_SPECIES.length})</span>
          </button>
          <button
            type="button"
            className={`btn marinca-tab ${activeTab === 'levels' ? 'btn-active' : ''}`}
            onClick={() => setActiveTab('levels')}
          >
            <Award size={14} />
            <span>水族馆等级与稀有概率表 (Lv.1–Lv.6)</span>
          </button>
        </div>

        {activeTab === 'marinca' ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
              gap: '10px',
            }}
          >
            {FISH_SPECIES.map((species) => {
              const catchCount = fishCatchCounts[species.id] ?? 0;
              const inTank = tankCounts.get(species.id) ?? 0;
              const isUnlocked = unlockedSet.has(species.id) || catchCount > 0;
              const meta = FISH_RARITY_META[species.rarity];

              return (
                <div
                  key={species.id}
                  className="glass-card"
                  style={{
                    padding: '11px 13px',
                    display: 'flex',
                    gap: '12px',
                    alignItems: 'center',
                    opacity: isUnlocked ? 1 : 0.78,
                    borderColor: isUnlocked ? `${meta.color}55` : undefined,
                  }}
                >
                  <FishPortraitCanvas species={species} unlocked={isUnlocked} />

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 }}>
                        <span style={{ fontSize: '13.5px', fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {species.name}
                        </span>
                        <span
                          style={{
                            fontSize: '10px',
                            color: 'var(--text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {species.englishName}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                        <span
                          className="tabular-nums"
                          style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '1.5px 7px',
                            borderRadius: '999px',
                            background: 'rgba(251, 191, 36, 0.14)',
                            color: '#fde68a',
                            border: '1px solid rgba(251, 191, 36, 0.3)',
                          }}
                        >
                          +{species.points} 分
                        </span>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '1.5px 7px',
                            borderRadius: '999px',
                            background: meta.bg,
                            color: meta.color,
                          }}
                        >
                          {meta.label}
                        </span>
                      </div>
                    </div>
                    <p
                      style={{
                        margin: '4px 0 6px',
                        fontSize: '11.5px',
                        color: 'var(--text-secondary)',
                        lineHeight: 1.4,
                      }}
                    >
                      {species.description}
                    </p>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '10.5px',
                        fontWeight: 600,
                      }}
                    >
                      <span style={{ color: 'var(--text-muted)' }}>{species.depthZone}</span>
                      <span className="tabular-nums" style={{ color: isUnlocked ? '#34d399' : '#94a3b8' }}>
                        {isUnlocked
                          ? `累计来访 ${catchCount} 次${inTank > 0 ? ` · 缸内 ${inTank} 尾` : ''}`
                          : '尚未在蓝洞遇见'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="marinca-levels-list">
            <div className="marinca-rarity-legend">
              {FISH_RARITY_ORDER.map((rarity) => {
                const meta = FISH_RARITY_META[rarity];
                const speciesOfTier = FISH_SPECIES.filter((s) => s.rarity === rarity);
                const minPts = Math.min(...speciesOfTier.map((s) => s.points));
                const maxPts = Math.max(...speciesOfTier.map((s) => s.points));
                return (
                  <div key={rarity} className="marinca-legend-chip">
                    <span className="marinca-legend-dot" style={{ background: meta.color }} />
                    <strong style={{ color: meta.color }}>{meta.label}</strong>
                    <span className="tabular-nums">
                      +{minPts}–{maxPts} 分
                    </span>
                  </div>
                );
              })}
            </div>

            {AQUARIUM_LEVELS.map((lvl) => {
              const isCurrent = lvl.level === levelProgress.current.level;
              const isReached = lvl.level <= levelProgress.current.level;
              const rarePlus =
                lvl.rarityWeights['稀有'] + lvl.rarityWeights['史诗'] + lvl.rarityWeights['传说'];

              return (
                <div
                  key={lvl.level}
                  className={`glass-card marinca-level-row ${isCurrent ? 'is-current' : ''} ${
                    isReached ? 'is-reached' : ''
                  }`}
                >
                  <div className="marinca-level-row-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span
                        className="marinca-lvl-pill"
                        style={{
                          background: `${lvl.accentColor}22`,
                          color: lvl.accentColor,
                          borderColor: `${lvl.accentColor}55`,
                        }}
                      >
                        Lv.{lvl.level}
                      </span>
                      <strong style={{ fontSize: '14px' }}>{lvl.name}</strong>
                      <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                        {lvl.depthLabel}
                      </span>
                      {isCurrent && (
                        <span className="marinca-current-tag">
                          <Sparkles size={11} /> 当前等级
                        </span>
                      )}
                    </div>
                    <div className="tabular-nums" style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>
                      所需总积分：{lvl.minPoints} 分 · 稀有及以上{' '}
                      <span style={{ color: lvl.accentColor }}>{rarePlus}%</span>
                    </div>
                  </div>

                  <p style={{ margin: '4px 0 8px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                    {lvl.tagline}
                  </p>

                  {/* Stacked probability bar */}
                  <div className="marinca-prob-bar" aria-label={`Lv.${lvl.level} 稀有度概率分布`}>
                    {FISH_RARITY_ORDER.map((rarity) => {
                      const pct = lvl.rarityWeights[rarity];
                      if (pct <= 0) return null;
                      const meta = FISH_RARITY_META[rarity];
                      return (
                        <div
                          key={rarity}
                          className="marinca-prob-seg"
                          style={{ width: `${pct}%`, background: meta.color }}
                          title={`${meta.label}: ${pct}%`}
                        />
                      );
                    })}
                  </div>

                  <div className="marinca-prob-labels tabular-nums">
                    {FISH_RARITY_ORDER.map((rarity) => {
                      const pct = lvl.rarityWeights[rarity];
                      const meta = FISH_RARITY_META[rarity];
                      return (
                        <span key={rarity} style={{ color: pct > 0 ? meta.color : 'var(--text-muted)' }}>
                          {meta.label} <b>{pct}%</b>
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px' }}>
          <button
            type="button"
            className="btn"
            onClick={onResetTank}
            style={{ fontSize: '12px', color: 'var(--text-secondary)' }}
          >
            <RotateCcw size={13} />
            <span>重置水族馆等级、积分与图鉴</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            返回蓝洞水族馆
          </button>
        </div>
      </div>
    </div>
  );
};
