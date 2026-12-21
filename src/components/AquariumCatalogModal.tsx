import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart2,
  BookOpen,
  Compass,
  Fish,
  Lock,
  RotateCcw,
  Search,
  Sparkles,
  Waves,
  X,
} from 'lucide-react';
import {
  AQUARIUM_LEVELS,
  AquariumLevelProgress,
  FISH_RARITY_META,
  FISH_RARITY_ORDER,
  FISH_SPECIES,
  FishRarity,
  FishSpecies,
  formatRarityPercent,
  getSpeciesMinLevel,
  getUnlockedSpeciesCountForLevel,
  RARITY_MIN_LEVEL,
} from '../core/aquarium';
import { getFishWikiProfile } from '../core/fishWiki';
import {
  drawBakedFish3DPortrait,
  preloadFishSprite,
} from '../core/fish3d/Fish3DSpritePlayer';
import {
  getActiveRenderTier,
  getRenderTierBudget,
  type ResolvedRenderTier,
} from '../core/fish3d/perfProfile';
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
  renderTier?: ResolvedRenderTier;
  onSelectFish?: (species: FishSpecies) => void;
  onResetTank: () => void;
  onClose: () => void;
}

/**
 * Computes optimal portrait framing & scale so all 32 marine body archetypes
 * (from tiny neon tetras to giant whales, tall sunfish & 20-segment oarfish)
 * sit crisply centered inside the wide 240x112 Marinca specimen showcase card.
 */
function getPortraitFraming(species: FishSpecies, w: number, h: number) {
  const isElongated = species.kind === 'ribbon-eel' || species.kind === 'oarfish';
  const isUpright =
    species.kind === 'jellyfish' ||
    species.kind === 'sea-angel' ||
    species.kind === 'seahorse' ||
    species.kind === 'sunfish' ||
    species.kind === 'nautilus';
  const isCentered =
    isUpright ||
    species.kind === 'manta' ||
    species.kind === 'turtle' ||
    species.kind === 'pufferfish' ||
    species.kind === 'boxfish' ||
    species.kind === 'octopus' ||
    species.kind === 'squid' ||
    species.kind === 'barreleye' ||
    species.kind === 'blobfish' ||
    species.kind === 'anglerfish' ||
    species.kind === 'crustacean';

  let baseScale = 0.96;
  if (species.kind === 'sunfish') baseScale = 0.42;
  else if (isElongated) baseScale = 0.48;
  else if (species.kind === 'billfish') baseScale = 0.46;
  else if (species.kind === 'whale' && species.traits?.headStyle === 'tusk') baseScale = 0.36;
  else if (species.baseSize > 58) baseScale = 0.36;
  else if (species.baseSize > 48) baseScale = 0.42;
  else if (species.baseSize > 38) baseScale = 0.52;
  else if (species.baseSize > 29) baseScale = 0.64;
  else if (species.baseSize > 22) baseScale = 0.82;

  // Scale smoothly up to fill the wide 240x112 specimen frame cleanly
  const scale = baseScale * 1.56;

  const startX = isElongated
    ? w * 0.78
    : species.kind === 'billfish' || species.traits?.headStyle === 'saw'
      ? w * 0.58
      : isCentered
        ? w * 0.5
        : w * 0.64;
  const startY =
    species.kind === 'jellyfish'
      ? h * 0.36
      : species.kind === 'sea-angel'
        ? h * 0.48
        : h * 0.53;

  return { scale, startX, startY, isElongated };
}

function paintPortraitBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  species: FishSpecies,
): void {
  // Luminous pelagic backdrop tailored to the species' natural bioluminescence
  const bg = ctx.createRadialGradient(w * 0.52, h * 0.44, 6, w * 0.5, h * 0.5, w * 0.68);
  bg.addColorStop(0, `${species.primaryColor}34`);
  bg.addColorStop(0.55, 'rgba(7, 23, 40, 0.78)');
  bg.addColorStop(1, 'rgba(4, 12, 23, 0.94)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Soft ambient light cone from surface
  const ray = ctx.createLinearGradient(w * 0.32, 0, w * 0.52, h);
  ray.addColorStop(0, 'rgba(186, 230, 253, 0.08)');
  ray.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = ray;
  ctx.beginPath();
  ctx.moveTo(w * 0.24, 0);
  ctx.lineTo(w * 0.72, 0);
  ctx.lineTo(w * 0.88, h);
  ctx.lineTo(w * 0.1, h);
  ctx.closePath();
  ctx.fill();
}

function paintPortrait2DFallback(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  species: FishSpecies,
  t: number,
): void {
  const { scale: previewScale, startX, startY, isElongated } = getPortraitFraming(species, w, h);
  const segSpacing = Math.max(
    3.2,
    species.baseSize * previewScale * (isElongated ? 0.24 : 0.21),
  );
  const entity: FishEntity = {
    uid: `preview-${species.id}`,
    species,
    x: startX,
    y: startY,
    vx: 28,
    vy: 0,
    facing: 1,
    turnScale: 1,
    pitch: 0,
    phase: t * 2.4 + (species.points % 7),
    hideCornerX: 0.1,
    hideCornerY: 0.8,
    scaredLevel: species.kind === 'pufferfish' ? 0.32 : 0,
    panicTimer: 0,
    sizeJitter: 1,
    depth: 1,
    spine: Array.from({ length: Math.max(4, species.spineSegments) }, (_, s) => ({
      x: startX - s * segSpacing,
      y: startY,
    })),
  };
  updateFishSpine(
    entity,
    segSpacing,
    isElongated ? 1.55 : 0.8,
    isElongated ? 0.52 : 0.62,
    1 / 60,
  );
  drawArticulatedCreature(ctx, entity, 1, t, previewScale);
}

/**
 * Zero-WebGL specimen portrait canvas:
 * - Zero persistent rAF loops while browsing/scrolling.
 * - Uses pre-baked 12-frame WebP 3D flipbook sprites in `baked-3d` & `realtime-3d`
 *   (draws static hero frame at rest; plays smooth ~15fps 3D animation ONLY on hover).
 * - In `lite-2d` (or while sprite image decodes / in offline single-file HTML fallback),
 *   paints crisp 2D articulated silhouettes immediately so cards never flash blank.
 */
const FishPortraitCanvas: React.FC<{
  species: FishSpecies;
  renderTier: ResolvedRenderTier;
  hovered: boolean;
}> = ({ species, renderTier, hovered }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const visibleRef = useRef(false);

  // 1) Paint static hero frame once when visible (zero WebGL, auto-repaints as WebP finishes decoding)
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;

    const w = 240;
    const h = 112;
    const budget = getRenderTierBudget(renderTier);
    const useBaked = budget.useBaked3D || budget.use3D;
    const dpr = Math.min(window.devicePixelRatio || 1, budget.canvas2DMaxDpr);
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));

    let cancelled = false;

    const paintStatic = () => {
      if (cancelled) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      paintPortraitBackdrop(ctx, w, h, species);

      const ok =
        useBaked &&
        drawBakedFish3DPortrait(ctx, w, h, species, 0, false, () => {
          if (!cancelled && visibleRef.current) paintStatic();
        });
      if (!ok) {
        paintPortrait2DFallback(ctx, w, h, species, ((species.points % 7) + 1) * 0.4);
      }
      ctx.restore();
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const isVis = entries[0]?.isIntersecting ?? false;
          visibleRef.current = isVis;
          if (isVis) {
            if (useBaked) preloadFishSprite(species.id);
            paintStatic();
          }
        },
        { rootMargin: '180px' },
      );
      observer.observe(canvas);
    } else {
      visibleRef.current = true;
      paintStatic();
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [species, renderTier]);

  // 2) Smooth ~15fps flipbook 3D swim loop ONLY on the single hovered card
  useEffect(() => {
    if (!hovered) return;
    const budget = getRenderTierBudget(renderTier);
    const useBaked = budget.useBaked3D || budget.use3D;
    if (!useBaked) return;
    const canvas = ref.current;
    if (!canvas) return;

    const w = 240;
    const h = 112;
    const dpr = Math.min(window.devicePixelRatio || 1, budget.canvas2DMaxDpr);
    let rafId = 0;
    let lastPaint = 0;

    const tick = (now: number) => {
      if (visibleRef.current && now - lastPaint >= 66) {
        lastPaint = now;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          paintPortraitBackdrop(ctx, w, h, species);
          const ok = drawBakedFish3DPortrait(ctx, w, h, species, now * 0.001, true);
          if (!ok) {
            paintPortrait2DFallback(ctx, w, h, species, now * 0.001);
          }
          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [hovered, species, renderTier]);

  return <canvas ref={ref} className="marinca-portrait-canvas" />;
};

export const AquariumCatalogModal: React.FC<AquariumCatalogModalProps> = ({
  open,
  initialTab = 'marinca',
  unlockedFishIds,
  fishCatchCounts,
  tankFishIds,
  levelProgress,
  renderTier = getActiveRenderTier(),
  onSelectFish,
  onResetTank,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'marinca' | 'levels'>(initialTab);
  const [zoneFilter, setZoneFilter] = useState<string>('ALL');
  const [rarityFilter, setRarityFilter] = useState<FishRarity | 'ALL'>('ALL');
  const [onlyUnlocked, setOnlyUnlocked] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredSpeciesId, setHoveredSpeciesId] = useState<string | null>(null);

  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  const unlockedSet = useMemo(() => new Set(unlockedFishIds), [unlockedFishIds]);

  const tankCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const id of tankFishIds ?? []) {
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [tankFishIds]);

  const zoneOptions = useMemo(() => {
    return AQUARIUM_LEVELS.map((lvl) => {
      const label = `${lvl.depthLabel} ${lvl.name}`;
      const count = FISH_SPECIES.filter((s) => s.depthZone === label).length;
      return {
        level: lvl.level,
        label,
        shortName: lvl.name,
        depthLabel: lvl.depthLabel,
        color: lvl.accentColor,
        count,
      };
    });
  }, []);

  const filteredSpecies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return FISH_SPECIES.filter((sp) => {
      if (zoneFilter !== 'ALL' && sp.depthZone !== zoneFilter) return false;
      const isCollected = unlockedSet.has(sp.id) || (fishCatchCounts[sp.id] ?? 0) > 0;
      if (onlyUnlocked && !isCollected) return false;
      // Do not leak hidden rarity of uncollected fish through rarity filter pills
      if (rarityFilter !== 'ALL') {
        if (!isCollected || sp.rarity !== rarityFilter) return false;
      }
      if (q) {
        if (!isCollected) {
          const lvlTag = `lv.${getSpeciesMinLevel(sp)} lv${getSpeciesMinLevel(sp)}`;
          if (!lvlTag.includes(q)) return false;
        } else {
          const wiki = getFishWikiProfile(sp.id);
          const hay =
            `${sp.name} ${sp.englishName} ${wiki?.scientificName ?? ''} ${sp.depthZone} ${sp.description}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
      }
      return true;
    });
  }, [zoneFilter, rarityFilter, onlyUnlocked, searchQuery, unlockedSet, fishCatchCounts]);

  if (!open) return null;

  const progressPct = Math.round(levelProgress.progress * 100);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card marinca-modal-shell"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="marinca-modal-title"
      >
        {/* 1. MODAL HEADER WITH INTEGRATED SEGMENTED TABS */}
        <div className="marinca-header">
          <div className="marinca-header-brand">
            <div
              className="marinca-header-icon"
              style={{
                color: levelProgress.current.accentColor,
                borderColor: `${levelProgress.current.accentColor}4d`,
                background: `${levelProgress.current.accentColor}1c`,
              }}
            >
              <Compass size={20} />
            </div>
            <div className="marinca-header-copy">
              <h2 id="marinca-modal-title" className="modal-title marinca-title">
                蓝洞百鱼海洋图鉴 · Marinca
              </h2>
              <p className="marinca-subtitle tabular-nums">
                本局{' '}
                <strong style={{ color: levelProgress.current.accentColor }}>
                  Lv.{levelProgress.current.level} {levelProgress.current.name}（
                  {levelProgress.current.depthLabel}）
                </strong>
                <span className="marinca-sub-dot">·</span>
                积分 <strong>{levelProgress.totalPoints.toLocaleString()}</strong>
                <span className="marinca-sub-dot">·</span>
                图鉴已收集{' '}
                <strong className="is-collected">
                  {unlockedSet.size} / {FISH_SPECIES.length}
                </strong>{' '}
                种
              </p>
            </div>
          </div>

          <div className="marinca-header-right">
            <div className="marinca-tabs" role="tablist" aria-label="图鉴视图切换">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'marinca'}
                className={`marinca-tab ${activeTab === 'marinca' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('marinca')}
              >
                <BookOpen size={13} />
                <span className="tabular-nums">
                  蓝洞鱼类图鉴 ({unlockedSet.size}/{FISH_SPECIES.length})
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'levels'}
                className={`marinca-tab ${activeTab === 'levels' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('levels')}
              >
                <Award size={13} />
                <span>Lv.1–Lv.6 海域概率表</span>
              </button>
            </div>

            <button
              type="button"
              className="btn icon-btn marinca-close-btn"
              onClick={onClose}
              aria-label="关闭图鉴"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 2. COMPACT SINGLE-ROW AQUARIUM LEVEL PROGRESS BANNER */}
        <div className="marinca-level-strip">
          <div className="marinca-level-banner">
            <div className="marinca-level-left">
              <span
                className="marinca-level-badge"
                style={{
                  borderColor: `${levelProgress.current.accentColor}55`,
                  color: levelProgress.current.accentColor,
                  background: `${levelProgress.current.accentColor}1a`,
                }}
              >
                <i
                  className="marinca-level-pulse"
                  style={{ background: levelProgress.current.accentColor }}
                />
                Lv.{levelProgress.current.level} {levelProgress.current.name} ·{' '}
                {levelProgress.current.depthLabel}
              </span>
              <span className="marinca-level-exp tabular-nums">
                {levelProgress.isMaxLevel ? (
                  <strong style={{ color: '#fbbf24' }}>已达最高等级 · 传说概率最大化</strong>
                ) : (
                  <>
                    <strong>{levelProgress.totalPoints.toLocaleString()}</strong> /{' '}
                    {levelProgress.next?.minPoints.toLocaleString()} 分（再获{' '}
                    <em className="marinca-level-rem">
                      {levelProgress.pointsRemaining.toLocaleString()}
                    </em>{' '}
                    分升至 Lv.{levelProgress.next?.level} {levelProgress.next?.name}）
                  </>
                )}
              </span>
            </div>

            <div className="marinca-level-meter">
              <div className="marinca-exp-track">
                <div
                  className="marinca-exp-fill"
                  style={{
                    width: `${progressPct}%`,
                    background: `linear-gradient(90deg, #2dd4bf, #38bdf8, ${levelProgress.current.accentColor})`,
                  }}
                />
              </div>
              <span className="marinca-level-pct tabular-nums">{progressPct}%</span>
            </div>
          </div>
        </div>

        {activeTab === 'marinca' ? (
          <>
            {/* 3. CLEAN 2-ROW FILTER & SEARCH TOOLBAR */}
            <div className="marinca-filter-bar">
              <div className="marinca-filter-top">
                <div className="marinca-search-wrap">
                  <Search size={14} className="marinca-search-icon" />
                  <input
                    type="text"
                    className="marinca-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索鱼名 / 学名 / 海域特征（如 蝠鲼、水母、金枪鱼...）"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="marinca-clear-btn"
                      onClick={() => setSearchQuery('')}
                      aria-label="清除搜索"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="marinca-filter-meta">
                  <label className="marinca-switch-label">
                    <input
                      type="checkbox"
                      className="marinca-switch-input"
                      checked={onlyUnlocked}
                      onChange={(e) => setOnlyUnlocked(e.target.checked)}
                    />
                    <span className="marinca-switch-track" aria-hidden="true" />
                    <span>仅看已收集</span>
                  </label>

                  <span className="marinca-result-count tabular-nums">
                    显示 <strong>{filteredSpecies.length}</strong> / {FISH_SPECIES.length} 种
                  </span>
                </div>
              </div>

              <div className="marinca-filter-bottom">
                {/* 5-Tier Rarity Filter Pills */}
                <div className="marinca-pill-row">
                  <button
                    type="button"
                    className={`marinca-pill ${rarityFilter === 'ALL' ? 'is-active' : ''}`}
                    onClick={() => setRarityFilter('ALL')}
                  >
                    全部稀有度
                  </button>
                  {FISH_RARITY_ORDER.map((r) => {
                    const meta = FISH_RARITY_META[r];
                    const tierSpecies = FISH_SPECIES.filter((s) => s.rarity === r);
                    const collectedCnt = tierSpecies.filter(
                      (s) => unlockedSet.has(s.id) || (fishCatchCounts[s.id] ?? 0) > 0,
                    ).length;
                    const active = rarityFilter === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        className={`marinca-pill ${active ? 'is-active' : ''}`}
                        style={
                          active
                            ? {
                                borderColor: meta.color,
                                color: meta.color,
                                background: meta.bg,
                              }
                            : undefined
                        }
                        onClick={() => setRarityFilter(r)}
                      >
                        <span className="marinca-legend-dot" style={{ background: meta.color }} />
                        <span>
                          {meta.label}{' '}
                          <small className="tabular-nums">
                            ({collectedCnt}/{tierSpecies.length})
                          </small>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Compact Depth Zone Selector */}
                <div className="marinca-zone-select-wrap">
                  <Waves size={13} className="marinca-zone-icon" />
                  <select
                    className="marinca-zone-select"
                    value={zoneFilter}
                    onChange={(e) => setZoneFilter(e.target.value)}
                    aria-label="按蓝洞海域深度筛选"
                  >
                    <option value="ALL">全部海域 (Lv.1–Lv.6)</option>
                    {zoneOptions.map((z) => (
                      <option key={z.label} value={z.label}>
                        Lv.{z.level} {z.shortName} ({z.count}种)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* 4. MAIN SPLIT INTERIOR: 70% Species Grid + 30% Live Lv.1-Lv.6 Probability Rail */}
            <div className="marinca-split-body">
              <div className="marinca-grid-pane">
                {filteredSpecies.length === 0 ? (
                  <div className="marinca-empty-state">
                    <Fish size={28} />
                    <p>没有找到符合条件的鱼类，试试切换海域、稀有度或清空搜索关键词。</p>
                    {(zoneFilter !== 'ALL' || rarityFilter !== 'ALL' || onlyUnlocked || searchQuery) && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setZoneFilter('ALL');
                          setRarityFilter('ALL');
                          setOnlyUnlocked(false);
                          setSearchQuery('');
                        }}
                      >
                        重置全部筛选条件
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="marinca-species-grid">
                    {filteredSpecies.map((species) => {
                      const catchCount = fishCatchCounts[species.id] ?? 0;
                      const inTank = tankCounts.get(species.id) ?? 0;
                      const isCollected = unlockedSet.has(species.id) || catchCount > 0;
                      const minLevel = getSpeciesMinLevel(species);
                      const lvlCfg = AQUARIUM_LEVELS[minLevel - 1];
                      const lvlAccent = lvlCfg?.accentColor ?? '#38bdf8';

                      if (!isCollected) {
                        return (
                          <div key={species.id} className="marinca-card marinca-card-locked">
                            <div className="marinca-card-thumb marinca-thumb-locked">
                              <Fish size={46} className="marinca-silhouette-icon" aria-hidden="true" />
                              <div className="marinca-lock-scrim">
                                <span className="marinca-lock-medallion">
                                  <Lock size={15} />
                                </span>
                              </div>
                              <span
                                className="marinca-thumb-badge marinca-thumb-badge--tl tabular-nums"
                                style={{
                                  borderColor: `${lvlAccent}44`,
                                  color: lvlAccent,
                                  background: `${lvlAccent}18`,
                                }}
                              >
                                Lv.{minLevel} 解锁
                              </span>
                            </div>

                            <div className="marinca-card-info">
                              <h3 className="marinca-card-name is-mystery">???</h3>
                              <p className="marinca-card-latin is-mystery">未收集物种</p>
                            </div>

                            <div className="marinca-card-foot">
                              <span className="is-mystery">未收集</span>
                              <span className="tabular-nums is-mystery">??? 分</span>
                            </div>
                          </div>
                        );
                      }

                      const meta = FISH_RARITY_META[species.rarity];
                      const wiki = getFishWikiProfile(species.id);
                      const shortZone = lvlCfg ? `Lv.${minLevel} · ${lvlCfg.name}` : species.depthZone;

                      return (
                        <div
                          key={species.id}
                          className={`marinca-card marinca-card-collected is-rarity-${species.rarity}`}
                          role="button"
                          tabIndex={0}
                          onMouseEnter={() => setHoveredSpeciesId(species.id)}
                          onMouseLeave={() =>
                            setHoveredSpeciesId((cur) => (cur === species.id ? null : cur))
                          }
                          onClick={() => onSelectFish?.(species)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectFish?.(species);
                            }
                          }}
                          title={`点击查看「${species.name}」维基百科科普简介`}
                          style={{
                            borderColor: `${meta.color}4d`,
                          }}
                        >
                          <div className="marinca-card-thumb">
                            <FishPortraitCanvas
                              species={species}
                              renderTier={renderTier}
                              hovered={hoveredSpeciesId === species.id}
                            />
                            <span
                              className="marinca-thumb-badge marinca-thumb-badge--tl"
                              style={{
                                background: meta.bg,
                                borderColor: `${meta.color}70`,
                                color: meta.color,
                              }}
                            >
                              {meta.label}
                            </span>
                            <span
                              className="marinca-thumb-badge marinca-thumb-badge--tr tabular-nums"
                              style={{
                                borderColor: `${meta.color}44`,
                                color: meta.color,
                              }}
                            >
                              +{species.points.toLocaleString()} 分
                            </span>
                          </div>

                          <div className="marinca-card-info">
                            <h3 className="marinca-card-name">{species.name}</h3>
                            <p className="marinca-card-latin">
                              {wiki?.scientificName ?? species.englishName}
                            </p>
                          </div>

                          <div className="marinca-card-foot">
                            <span className="marinca-card-zone" style={{ color: lvlAccent }}>
                              {shortZone}
                            </span>
                            <span className="marinca-card-visits tabular-nums">
                              来访 {catchCount} 次{inTank > 0 ? ` · 缸内 ${inTank}` : ''}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Quick-Reference Rail: Lv.1-Lv.6 Depth & Rarity Probabilities */}
              <aside className="marinca-prob-rail" aria-label="海域等级与稀有度概率速览">
                <div className="marinca-rail-head">
                  <div className="marinca-rail-title">
                    <BarChart2 size={15} />
                    <h3>海域等级与稀有度概率 (Lv.1–Lv.6)</h3>
                  </div>
                  <button
                    type="button"
                    className="marinca-rail-expand"
                    onClick={() => setActiveTab('levels')}
                    title="展开完整海域概率详情表"
                  >
                    详情
                  </button>
                </div>

                <div className="marinca-rail-list">
                  {AQUARIUM_LEVELS.map((lvl) => {
                    const isCurrent = lvl.level === levelProgress.current.level;
                    const zoneKey = `${lvl.depthLabel} ${lvl.name}`;
                    const isZoneSelected = zoneFilter === zoneKey;

                    const weightSummary = FISH_RARITY_ORDER.filter(
                      (r) => lvl.rarityWeights[r] > 0,
                    )
                      .map((r) => {
                        const pct = formatRarityPercent(lvl.rarityWeights[r]);
                        if (r === '传说' || r === '史诗' || (lvl.level <= 2 && r !== '基础')) {
                          return `${pct} ${FISH_RARITY_META[r].label}`;
                        }
                        return pct;
                      })
                      .join(' / ');

                    return (
                      <button
                        key={lvl.level}
                        type="button"
                        className={`marinca-rail-card ${isCurrent ? 'is-current' : ''} ${
                          isZoneSelected ? 'is-filtered' : ''
                        }`}
                        onClick={() =>
                          setZoneFilter((prev) => (prev === zoneKey ? 'ALL' : zoneKey))
                        }
                        title={`点击按「Lv.${lvl.level} ${lvl.name}」筛选图鉴物种`}
                      >
                        <div className="marinca-rail-card-top">
                          <span className="marinca-rail-lvl">
                            <strong style={{ color: isCurrent ? lvl.accentColor : undefined }}>
                              Lv.{lvl.level} {lvl.name}
                            </strong>
                            {isCurrent && <em className="marinca-rail-cur-pill">当前等级</em>}
                          </span>
                          <span className="marinca-rail-meta tabular-nums">
                            {lvl.depthLabel} · {lvl.minPoints.toLocaleString()}分
                          </span>
                        </div>

                        <div className="marinca-prob-bar marinca-prob-bar--compact">
                          {FISH_RARITY_ORDER.map((rarity) => {
                            const pct = lvl.rarityWeights[rarity];
                            if (pct <= 0) return null;
                            const meta = FISH_RARITY_META[rarity];
                            return (
                              <div
                                key={rarity}
                                className="marinca-prob-seg"
                                style={{
                                  width: `${pct}%`,
                                  minWidth: '3px',
                                  background: meta.color,
                                }}
                                title={`${meta.label}: ${formatRarityPercent(pct)}`}
                              />
                            );
                          })}
                        </div>

                        <div className="marinca-rail-odds tabular-nums">{weightSummary}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="marinca-rail-legend">
                  {FISH_RARITY_ORDER.map((rarity) => {
                    const meta = FISH_RARITY_META[rarity];
                    return (
                      <span key={rarity} className="marinca-rail-legend-item">
                        <i className="marinca-legend-dot" style={{ background: meta.color }} />
                        <span>{meta.label}</span>
                      </span>
                    );
                  })}
                </div>
              </aside>
            </div>
          </>
        ) : (
          /* FULL LEVELS & PROBABILITY TABLE TAB */
          <div className="marinca-levels-scroll">
            <div className="marinca-levels-list">
              <div className="marinca-rarity-legend">
                {FISH_RARITY_ORDER.map((rarity) => {
                  const meta = FISH_RARITY_META[rarity];
                  const speciesOfTier = FISH_SPECIES.filter((s) => s.rarity === rarity);
                  const minPts = Math.min(...speciesOfTier.map((s) => s.points));
                  const maxPts = Math.max(...speciesOfTier.map((s) => s.points));
                  const unlockLvl = RARITY_MIN_LEVEL[rarity];
                  return (
                    <div key={rarity} className="marinca-legend-chip">
                      <span className="marinca-legend-dot" style={{ background: meta.color }} />
                      <strong style={{ color: meta.color }}>{meta.label}</strong>
                      <span className="tabular-nums">
                        Lv.{unlockLvl}+ · {speciesOfTier.length}种 · +{minPts}–{maxPts} 分
                      </span>
                    </div>
                  );
                })}
              </div>

              {AQUARIUM_LEVELS.map((lvl) => {
                const isCurrent = lvl.level === levelProgress.current.level;
                const isReached = lvl.level <= levelProgress.current.level;
                const unlockedPoolCount = getUnlockedSpeciesCountForLevel(lvl.level);
                const epicPlus = Number(
                  (lvl.rarityWeights['史诗'] + lvl.rarityWeights['传说']).toFixed(1),
                );

                return (
                  <div
                    key={lvl.level}
                    className={`glass-card marinca-level-row ${isCurrent ? 'is-current' : ''} ${
                      isReached ? 'is-reached' : ''
                    }`}
                  >
                    <div className="marinca-level-row-head">
                      <div className="marinca-level-row-title">
                        <span
                          className="marinca-lvl-pill tabular-nums"
                          style={{
                            background: `${lvl.accentColor}22`,
                            color: lvl.accentColor,
                            borderColor: `${lvl.accentColor}55`,
                          }}
                        >
                          Lv.{lvl.level}
                        </span>
                        <strong>{lvl.name}</strong>
                        <span className="marinca-level-depth tabular-nums">{lvl.depthLabel}</span>
                        <span
                          className="marinca-tier-badge"
                          style={{ color: lvl.accentColor }}
                        >
                          {lvl.tierBadge}
                        </span>
                        {isCurrent && (
                          <span className="marinca-current-tag">
                            <Sparkles size={11} /> 当前等级
                          </span>
                        )}
                      </div>
                      <div className="marinca-level-row-stats tabular-nums">
                        门槛：{lvl.minPoints.toLocaleString()} 分 · 解锁{' '}
                        <span style={{ color: lvl.accentColor }}>
                          {unlockedPoolCount}/{FISH_SPECIES.length} 种
                        </span>
                        {' · '}史诗+{' '}
                        <span style={{ color: epicPlus > 0 ? '#c084fc' : 'var(--text-muted)' }}>
                          {epicPlus > 0 ? formatRarityPercent(epicPlus) : '未解锁'}
                        </span>
                      </div>
                    </div>

                    <p className="marinca-level-tagline">{lvl.tagline}</p>

                    <div className="marinca-prob-bar" aria-label={`Lv.${lvl.level} 稀有度概率分布`}>
                      {FISH_RARITY_ORDER.map((rarity) => {
                        const pct = lvl.rarityWeights[rarity];
                        if (pct <= 0) return null;
                        const meta = FISH_RARITY_META[rarity];
                        return (
                          <div
                            key={rarity}
                            className="marinca-prob-seg"
                            style={{
                              width: `${pct}%`,
                              minWidth: '4px',
                              background: meta.color,
                            }}
                            title={`${meta.label}: ${formatRarityPercent(pct)}`}
                          />
                        );
                      })}
                    </div>

                    <div className="marinca-prob-labels tabular-nums">
                      {FISH_RARITY_ORDER.map((rarity) => {
                        const pct = lvl.rarityWeights[rarity];
                        const meta = FISH_RARITY_META[rarity];
                        return (
                          <span
                            key={rarity}
                            style={{
                              color: pct > 0 ? meta.color : 'var(--text-muted)',
                              opacity: pct > 0 ? 1 : 0.65,
                            }}
                          >
                            {meta.label}{' '}
                            <b>{pct > 0 ? formatRarityPercent(pct) : '未解锁'}</b>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 5. MODAL FOOTER */}
        <div className="marinca-footer">
          <button
            type="button"
            className="btn marinca-reset-btn"
            onClick={onResetTank}
          >
            <RotateCcw size={13} />
            <span>重置海洋图鉴收集</span>
          </button>
          <button type="button" className="btn btn-primary marinca-back-btn" onClick={onClose}>
            <span>返回蓝洞水族馆</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
