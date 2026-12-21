import React, { Suspense, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
  ExternalLink,
  Globe,
  History,
  Info,
  Ruler,
  ShieldCheck,
  Sparkles,
  Utensils,
  X,
} from 'lucide-react';
import {
  AQUARIUM_LEVELS,
  FISH_RARITY_META,
  FishSpecies,
  getSpeciesMinLevel,
} from '../core/aquarium';
import {
  drawBakedFish3DPortrait,
  preloadFishSprite,
} from '../core/fish3d/Fish3DSpritePlayer';
import {
  detectDeviceRenderTier,
  getActiveRenderTier,
  getRenderTierBudget,
  type ResolvedRenderTier,
} from '../core/fish3d/perfProfile';
import {
  getFishWikiProfile,
  getWikipediaUrls,
  REALITY_STATUS_META,
} from '../core/fishWiki';
import { getNativeBridge } from '../core/nativeBridge';
import {
  drawArticulatedCreature,
  FishEntity,
  updateFishSpine,
} from './themes/aquariumRenderer';
import { drawBioShowcaseBackdrop, getBioFraming } from './fishBioBackdrop';

const LazyFishBio3DTurntable = React.lazy(() => import('./FishBio3DTurntable'));

interface FishBioModalProps {
  species: FishSpecies | null;
  catchCount?: number;
  renderTier?: ResolvedRenderTier;
  onClose: () => void;
}

const IUCN_STEPS = [
  { code: 'LC', label: 'LC', color: '#34d399' },
  { code: 'NT', label: 'NT', color: '#38bdf8' },
  { code: 'VU', label: 'VU', color: '#fbbf24' },
  { code: 'EN', label: 'EN', color: '#f59e0b' },
  { code: 'CR', label: 'CR', color: '#fb7185' },
] as const;

type IucnCode = (typeof IUCN_STEPS)[number]['code'];

function parseIucnInfo(conservation: string): {
  activeCode: IucnCode | null;
  badgeColor: string;
  badgeBg: string;
  badgeBorder: string;
} {
  if (/\bCR\b/.test(conservation)) {
    return {
      activeCode: 'CR',
      badgeColor: '#fb7185',
      badgeBg: 'rgba(251, 113, 133, 0.16)',
      badgeBorder: 'rgba(251, 113, 133, 0.42)',
    };
  }
  if (/\bEN\b/.test(conservation)) {
    return {
      activeCode: 'EN',
      badgeColor: '#fbbf24',
      badgeBg: 'rgba(251, 191, 36, 0.18)',
      badgeBorder: 'rgba(251, 191, 36, 0.45)',
    };
  }
  if (/\bVU\b/.test(conservation)) {
    return {
      activeCode: 'VU',
      badgeColor: '#fbbf24',
      badgeBg: 'rgba(251, 191, 36, 0.16)',
      badgeBorder: 'rgba(251, 191, 36, 0.4)',
    };
  }
  if (/\bNT\b/.test(conservation)) {
    return {
      activeCode: 'NT',
      badgeColor: '#38bdf8',
      badgeBg: 'rgba(56, 189, 248, 0.16)',
      badgeBorder: 'rgba(56, 189, 248, 0.4)',
    };
  }
  if (/\bLC\b/.test(conservation)) {
    return {
      activeCode: 'LC',
      badgeColor: '#34d399',
      badgeBg: 'rgba(52, 211, 153, 0.15)',
      badgeBorder: 'rgba(52, 211, 153, 0.38)',
    };
  }
  if (/\bEX\b/.test(conservation)) {
    return {
      activeCode: null,
      badgeColor: '#c084fc',
      badgeBg: 'rgba(192, 132, 252, 0.16)',
      badgeBorder: 'rgba(192, 132, 252, 0.42)',
    };
  }
  return {
    activeCode: null,
    badgeColor: '#94afc4',
    badgeBg: 'rgba(148, 163, 184, 0.16)',
    badgeBorder: 'rgba(148, 163, 184, 0.35)',
  };
}

const FishBioFallbackCanvas: React.FC<{
  species: FishSpecies;
  renderTier: ResolvedRenderTier;
  useBaked: boolean;
}> = ({ species, renderTier, useBaked }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let rafId = 0;
    const w = 440;
    const h = 212;
    const dpr = Math.min(
      window.devicePixelRatio || 1,
      getRenderTierBudget(renderTier).canvas2DMaxDpr,
    );
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));

    if (useBaked) {
      preloadFishSprite(species.id);
    }

    const { scale, startX, startY, isElongated } = getBioFraming(species, w, h);
    const segSpacing = Math.max(4.4, species.baseSize * scale * (isElongated ? 0.24 : 0.21));
    const entity: FishEntity = {
      uid: `bio-${species.id}`,
      species,
      x: startX,
      y: startY,
      vx: 30,
      vy: 0,
      facing: 1,
      turnScale: 1,
      pitch: 0,
      phase: 0,
      hideCornerX: 0.1,
      hideCornerY: 0.8,
      scaredLevel: 0,
      panicTimer: 0,
      sizeJitter: 1,
      depth: 0.9,
      spine: Array.from({ length: Math.max(4, species.spineSegments) }, (_, s) => ({
        x: startX - s * segSpacing,
        y: startY,
      })),
    };

    let last = performance.now();
    const render = (now: number) => {
      if (document.hidden) {
        last = now;
        rafId = requestAnimationFrame(render);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.01, (now - last) / 1000));
      last = now;
      const t = now / 1000;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        drawBioShowcaseBackdrop(ctx, w, h, species, t);

        const paintedBaked =
          useBaked && drawBakedFish3DPortrait(ctx, w, h, species, t, true);
        if (!paintedBaked) {
          entity.phase += dt * 3.1;
          entity.y = startY + Math.sin(t * 2.0) * 4.2;
          updateFishSpine(entity, segSpacing, isElongated ? 1.5 : 0.75, 0.55, dt);
          drawArticulatedCreature(ctx, entity, scale, t, 1);
        }
        ctx.restore();
      }
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [species, renderTier, useBaked]);

  return <canvas ref={canvasRef} className="fish-bio-canvas" />;
};

const FishBioShowcaseCanvas: React.FC<{
  species: FishSpecies;
  renderTier: ResolvedRenderTier;
  onInteractive3DChange?: (active: boolean) => void;
  onBakedFallbackChange?: (active: boolean) => void;
}> = ({ species, renderTier, onInteractive3DChange, onBakedFallbackChange }) => {
  const [fallbackToBaked, setFallbackToBaked] = useState(false);

  const tierBudget = getRenderTierBudget(renderTier);
  const probe = tierBudget.useBio3DTurntable ? detectDeviceRenderTier() : null;
  const canUseInteractive3D = Boolean(
    tierBudget.useBio3DTurntable && probe && !probe.isSoftwareWebGL && !fallbackToBaked,
  );
  const useBakedStage = !canUseInteractive3D && tierBudget.useBaked3D;

  useEffect(() => {
    setFallbackToBaked(false);
  }, [species.id, renderTier]);

  useEffect(() => {
    if (!canUseInteractive3D) {
      onInteractive3DChange?.(false);
    }
    onBakedFallbackChange?.(useBakedStage);
  }, [canUseInteractive3D, useBakedStage, onInteractive3DChange, onBakedFallbackChange]);

  if (!canUseInteractive3D) {
    return (
      <FishBioFallbackCanvas
        species={species}
        renderTier={renderTier}
        useBaked={useBakedStage}
      />
    );
  }

  return (
    <Suspense
      fallback={
        <FishBioFallbackCanvas
          species={species}
          renderTier={renderTier}
          useBaked={true}
        />
      }
    >
      <LazyFishBio3DTurntable
        species={species}
        renderTier={renderTier}
        onInteractive3DChange={onInteractive3DChange}
        onFallback={() => setFallbackToBaked(true)}
      />
    </Suspense>
  );
};

export const FishBioModal: React.FC<FishBioModalProps> = ({
  species,
  catchCount = 0,
  renderTier = getActiveRenderTier(),
  onClose,
}) => {
  const [is3DInteractive, setIs3DInteractive] = useState(false);
  const [isBakedShowcase, setIsBakedShowcase] = useState(false);

  useEffect(() => {
    if (!species) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [species, onClose]);

  if (!species) return null;

  const wiki = getFishWikiProfile(species.id);
  const rarityMeta = FISH_RARITY_META[species.rarity];
  const minLevel = getSpeciesMinLevel(species);
  const lvlCfg = AQUARIUM_LEVELS[minLevel - 1];
  const lvlAccent = lvlCfg?.accentColor ?? '#38bdf8';
  const depthOnly = lvlCfg?.depthLabel ?? species.depthZone;
  const realityMeta = wiki
    ? REALITY_STATUS_META[wiki.realityStatus]
    : REALITY_STATUS_META['real-marine'];
  const wikiUrls = wiki ? getWikipediaUrls(wiki) : null;
  const iucnInfo = wiki ? parseIucnInfo(wiki.conservation) : null;

  const openWikiUrl = (url: string) => {
    const bridge = getNativeBridge();
    if (bridge?.openExternalUrl) {
      void bridge.openExternalUrl(url).catch(() => {
        window.open(url, '_blank', 'noopener,noreferrer');
      });
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      className="modal-backdrop fish-bio-backdrop"
      style={{ zIndex: 72 }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="fish-bio-title"
    >
      <div className="modal-card fish-bio-card" onClick={(e) => e.stopPropagation()}>
        {/* 1. HEADER */}
        <div className="fish-bio-header">
          <div className="fish-bio-title-block">
            <div className="fish-bio-badges">
              <span
                className="fish-bio-badge tabular-nums"
                style={{
                  color: rarityMeta.color,
                  borderColor: `${rarityMeta.color}60`,
                  background: rarityMeta.bg,
                }}
              >
                {species.rarity === '传说' || species.rarity === '史诗' ? '★ ' : ''}
                {rarityMeta.label} · +{species.points.toLocaleString()} 分
              </span>
              <span
                className="fish-bio-badge tabular-nums"
                style={{
                  color: lvlAccent,
                  borderColor: `${lvlAccent}55`,
                  background: `${lvlAccent}1a`,
                }}
              >
                Lv.{minLevel} {lvlCfg ? `${lvlCfg.name} · ${lvlCfg.depthLabel}` : species.depthZone}
              </span>
              {catchCount > 0 && (
                <span className="fish-bio-badge fish-bio-badge--muted tabular-nums">
                  图鉴累计来访 ×{catchCount}
                </span>
              )}
            </div>

            <div className="fish-bio-headline-row">
              <h2 id="fish-bio-title" className="fish-bio-name">
                {species.name}
              </h2>
              <div className="fish-bio-sub">
                <span>{species.englishName}</span>
                {wiki && (
                  <>
                    <span className="fish-bio-sep">·</span>
                    <em className="fish-bio-latin">{wiki.scientificName}</em>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn icon-btn fish-bio-close-btn"
            onClick={onClose}
            aria-label="关闭物种简介"
          >
            <X size={16} />
          </button>
        </div>

        {/* 2. COMPACT EQUAL-HEIGHT HERO ROW: Live Panoramic Showcase + Authenticity & IUCN Scale */}
        <div className="fish-bio-hero">
          <div className="fish-bio-canvas-wrap">
            <FishBioShowcaseCanvas
              species={species}
              renderTier={renderTier}
              onInteractive3DChange={setIs3DInteractive}
              onBakedFallbackChange={setIsBakedShowcase}
            />
            <div className="fish-bio-showcase-vignette" aria-hidden="true" />
            {(is3DInteractive || isBakedShowcase) && (
              <div className="fish-bio-drag-hint" aria-hidden="true">
                {is3DInteractive ? '拖动 360° 旋转观察' : '3D 标本动态展示'}
              </div>
            )}
            <div className="fish-bio-showcase-pill tabular-nums">
              <span className="fish-bio-showcase-dot" />
              <span>活体展示橱窗 · {depthOnly}</span>
            </div>
          </div>

          <div className="fish-bio-reality-panel">
            <div className="fish-bio-reality-top">
              <div
                className="fish-bio-reality-pill"
                style={{
                  color: realityMeta.color,
                  background: realityMeta.bg,
                  borderColor: realityMeta.border,
                }}
              >
                {wiki?.realityStatus === 'extinct-prehistoric' ? (
                  <History size={13} />
                ) : (
                  <ShieldCheck size={13} />
                )}
                <span>{realityMeta.label}</span>
              </div>
              <p className="fish-bio-reality-note">
                {wiki?.realityNote ?? '真实存在于自然界中的海洋生物。'}
              </p>
            </div>

            {wiki && iucnInfo && (
              <div className="fish-bio-iucn-box">
                <div className="fish-bio-iucn-head">
                  <span>IUCN 红色名录状态</span>
                  <strong
                    className="fish-bio-iucn-pill"
                    style={{
                      color: iucnInfo.badgeColor,
                      background: iucnInfo.badgeBg,
                      borderColor: iucnInfo.badgeBorder,
                    }}
                  >
                    {wiki.conservation}
                  </strong>
                </div>

                <div className="fish-bio-iucn-scale" aria-hidden="true">
                  {IUCN_STEPS.map((step) => {
                    const isActive = iucnInfo.activeCode === step.code;
                    return (
                      <div
                        key={step.code}
                        className={`fish-bio-iucn-step ${isActive ? 'is-active' : ''}`}
                      >
                        <div
                          className="fish-bio-iucn-bar"
                          style={
                            isActive
                              ? {
                                  background: step.color,
                                  boxShadow: `0 0 10px ${step.color}88`,
                                }
                              : undefined
                          }
                        />
                        <span
                          className="tabular-nums"
                          style={isActive ? { color: step.color, fontWeight: 700 } : undefined}
                        >
                          {step.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 3. STRUCTURED 2x2 ECOLOGICAL METRIC CARDS */}
        {wiki && (
          <div className="fish-bio-facts">
            <div className="fish-bio-fact">
              <span className="fish-bio-fact-icon">
                <Compass size={15} />
              </span>
              <div className="fish-bio-fact-copy">
                <span className="fish-bio-fact-label">生物分类</span>
                <strong>{wiki.taxonomy}</strong>
              </div>
            </div>
            <div className="fish-bio-fact">
              <span className="fish-bio-fact-icon">
                <Globe size={15} />
              </span>
              <div className="fish-bio-fact-copy">
                <span className="fish-bio-fact-label">真实栖息地</span>
                <strong>{wiki.habitat}</strong>
              </div>
            </div>
            <div className="fish-bio-fact">
              <span className="fish-bio-fact-icon">
                <Ruler size={15} />
              </span>
              <div className="fish-bio-fact-copy">
                <span className="fish-bio-fact-label">成年体长</span>
                <strong className="tabular-nums">{wiki.sizeRange}</strong>
              </div>
            </div>
            <div className="fish-bio-fact">
              <span className="fish-bio-fact-icon">
                <Utensils size={15} />
              </span>
              <div className="fish-bio-fact-copy">
                <span className="fish-bio-fact-label">食性特征</span>
                <strong>{wiki.diet}</strong>
              </div>
            </div>
          </div>
        )}

        {/* 4. WIKIPEDIA SUMMARY & BIOLUMINESCENT FUN FACT CALLOUT */}
        <section className="fish-bio-section">
          <div className="fish-bio-section-title">
            <BookOpen size={14} />
            <span>维基百科参考简介</span>
          </div>
          <p className="fish-bio-summary">
            {wiki?.wikiSummary ?? species.description}
          </p>
        </section>

        {wiki && (
          <div className="fish-bio-funfact">
            <span className="fish-bio-funfact-bar" aria-hidden="true" />
            <Sparkles size={15} className="fish-bio-funfact-icon" />
            <p className="fish-bio-funfact-text">
              <strong>百科冷知识：</strong>
              <span>{wiki.funFact}</span>
            </p>
          </div>
        )}

        {/* 5. FOOTER WITH WIKIPEDIA REFERENCE LINKS */}
        <div className="fish-bio-footer">
          <div className="fish-bio-ref-note">
            <Info size={13} />
            <span>内容参考维基百科 (Wikipedia) 科普词条整理</span>
          </div>
          <div className="fish-bio-links">
            {wikiUrls && (
              <>
                <button
                  type="button"
                  className="btn fish-bio-wiki-btn"
                  onClick={() => openWikiUrl(wikiUrls.zh)}
                >
                  <span>中文维基</span>
                  <ExternalLink size={12} />
                </button>
                <button
                  type="button"
                  className="btn fish-bio-wiki-btn"
                  onClick={() => openWikiUrl(wikiUrls.en)}
                >
                  <span>Wikipedia (EN)</span>
                  <ExternalLink size={12} />
                </button>
              </>
            )}
            <button type="button" className="btn btn-primary fish-bio-done-btn" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
