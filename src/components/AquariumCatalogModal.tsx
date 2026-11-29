import React, { useEffect, useRef } from 'react';
import { Fish, Lock, RotateCcw, X } from 'lucide-react';
import { FISH_SPECIES, FishSpecies } from '../core/aquarium';
import { formatDuration } from '../core/QuietEngine';
import {
  drawArticulatedCreature,
  FishEntity,
  updateFishSpine,
} from './themes/aquariumRenderer';

interface AquariumCatalogModalProps {
  open: boolean;
  unlockedFishIds: string[];
  onResetTank: () => void;
  onClose: () => void;
}

const RARITY_COLORS: Record<string, string> = {
  基础: '#94a3b8',
  精良: '#34d399',
  稀有: '#38bdf8',
  史诗: '#c084fc',
  传说: '#fbbf24',
};

const LAYER_LABELS: Record<FishSpecies['layer'], string> = {
  fg: '浅海珊瑚区',
  mid: '中层阳光带',
  bg: '深海远景层',
};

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
      bg.addColorStop(1, 'rgba(3, 12, 24, 0.75)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      if (!unlocked) {
        ctx.filter = 'grayscale(0.75) brightness(0.72)';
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
  unlockedFishIds,
  onResetTank,
  onClose,
}) => {
  if (!open) return null;
  const unlockedSet = new Set(unlockedFishIds);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '860px', width: 'min(860px, 94vw)', maxHeight: '88vh', overflowY: 'auto' }}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Fish size={22} style={{ color: '#38bdf8' }} />
            <div>
              <h2 className="modal-title">深海生态馆 · 16 种海洋生物图鉴</h2>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                每种生物均由独立多节骨骼与物理摆尾引擎实时驱动（养成图鉴已点亮 {unlockedSet.size}/{FISH_SPECIES.length} 种）
              </div>
            </div>
          </div>
          <button type="button" className="btn icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
            gap: '10px',
          }}
        >
          {FISH_SPECIES.map((species) => {
            const isUnlocked = unlockedSet.has(species.id);
            const rarityColor = RARITY_COLORS[species.rarity] ?? '#38bdf8';

            return (
              <div
                key={species.id}
                className="glass-card"
                style={{
                  padding: '11px 13px',
                  display: 'flex',
                  gap: '12px',
                  alignItems: 'center',
                  opacity: isUnlocked ? 1 : 0.76,
                  borderColor: isUnlocked ? `${species.primaryColor}55` : undefined,
                }}
              >
                <FishPortraitCanvas species={species} unlocked={isUnlocked} />

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {species.name}
                      </span>
                      <span style={{ fontSize: '10px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {species.englishName}
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 700,
                        padding: '1.5px 7px',
                        borderRadius: '999px',
                        flexShrink: 0,
                        background: `${rarityColor}22`,
                        color: rarityColor,
                      }}
                    >
                      {species.rarity}
                    </span>
                  </div>
                  <p style={{ margin: '4px 0 5px', fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    {species.description}
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10.5px', fontWeight: 600 }}>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {LAYER_LABELS[species.layer]} · {species.baseCount} 尾
                    </span>
                    <span style={{ color: isUnlocked ? '#34d399' : '#fbbf24' }}>
                      {isUnlocked
                        ? '已永久解锁'
                        : `养成需安静 ${formatDuration(species.unlockAtQuietSec)}`}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px' }}>
          <button
            type="button"
            className="btn"
            onClick={onResetTank}
            style={{ fontSize: '12px', color: 'var(--text-secondary)' }}
          >
            <RotateCcw size={13} />
            <span>重置永久图鉴（仅保留基础鱼群）</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            返回水族箱
          </button>
        </div>
      </div>
    </div>
  );
};
