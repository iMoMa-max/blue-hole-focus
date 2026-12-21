import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { FISH_SPECIES, getSpeciesById } from '../aquarium';
import { loadSettings, saveSettings } from '../storage';
import { DEFAULT_SETTINGS, SETTINGS_VERSION } from '../types';
import {
  ALL_3D_KINDS,
  createFish3DInstance,
  hasFish3DModel,
  PHASE1_3D_KINDS,
  PHASE1_HERO_SPECIES_IDS,
  PHASE2_3D_KINDS,
} from './fish3DFactory';
import {
  detectDeviceRenderTier,
  getActiveRenderTier,
  getEffectiveGeometryLodScale,
  getRenderTierBudget,
  resolveRenderTier,
  setActiveRenderTier,
  setGeometryLodScaleOverride,
} from './perfProfile';
import {
  FISH_SPRITE_MANIFEST,
  getFishSpriteEntry,
  hasBakedFishSprite,
} from './spriteManifest';
import { getOrCreateSpeciesTextures } from './underwaterMaterial';
import type { Fish3DUpdateParams } from './types';

function countGeometryTriangles(geometry: THREE.BufferGeometry): number {
  if (geometry.index) {
    return Math.floor(geometry.index.count / 3);
  }
  const position = geometry.getAttribute('position');
  return position ? Math.floor(position.count / 3) : 0;
}

function assertFiniteAttribute(
  geometry: THREE.BufferGeometry,
  attrName: 'position' | 'normal' | 'uv',
  label: string,
): void {
  const attr = geometry.getAttribute(attrName);
  if (!attr) return;
  const array = attr.array as ArrayLike<number>;
  for (let i = 0; i < array.length; i += 1) {
    const val = array[i];
    if (!Number.isFinite(val)) {
      throw new Error(`${label}: non-finite ${attrName} value at index ${i} (${String(val)})`);
    }
  }
}

describe('Full 100/100 Sculpted 3D Marine Creatures (fish3d)', () => {
  it('registers all 32/32 archetypes (15 Phase-1 + 17 Phase-2) covering 100/100 FISH_SPECIES', () => {
    expect(FISH_SPECIES).toHaveLength(100);
    expect(PHASE1_3D_KINDS).toHaveLength(15);
    expect(PHASE2_3D_KINDS).toHaveLength(17);
    expect(ALL_3D_KINDS).toHaveLength(32);

    const uniqueKinds = new Set(FISH_SPECIES.map((sp) => sp.kind));
    expect(uniqueKinds.size).toBe(32);
    for (const kind of uniqueKinds) {
      expect(ALL_3D_KINDS).toContain(kind);
    }

    const supported = FISH_SPECIES.filter((sp) => hasFish3DModel(sp));
    expect(supported).toHaveLength(100);
  });

  it('includes all 15 Golden Showcase hero species in FISH_SPECIES with 3D models enabled', () => {
    expect(PHASE1_HERO_SPECIES_IDS).toHaveLength(15);
    expect(new Set(PHASE1_HERO_SPECIES_IDS).size).toBe(15);

    for (const heroId of PHASE1_HERO_SPECIES_IDS) {
      const species = getSpeciesById(heroId);
      expect(species, `Missing hero species '${heroId}' in FISH_SPECIES`).toBeDefined();
      expect(hasFish3DModel(species!)).toBe(true);
    }
  });

  it('returns null CanvasTexture maps safely in headless Node environment', () => {
    const clownfish = getSpeciesById('clownfish')!;
    const textures = getOrCreateSpeciesTextures(clownfish);
    expect(textures.albedoMap).toBeNull();
    expect(textures.bumpMap).toBeNull();
    expect(textures.emissiveMap).toBeNull();
    expect(textures.finAlbedoMap).toBeNull();
    expect(textures.finAlphaMap).toBeNull();
  });

  it('instantiates, validates geometry/bounds, updates across swim regimes, and disposes all 100/100 3D species cleanly', () => {
    setActiveRenderTier('baked-3d');
    setGeometryLodScaleOverride(1.0);
    try {

    const updateFrames: Fish3DUpdateParams[] = [
      {
        timeSec: 0.0,
        dt: 1 / 60,
        phase: 0.0,
        speed: 0.7,
        turnBend: 0.0,
        scaredLevel: 0.0,
        lightMode: false,
      },
      {
        timeSec: 0.5,
        dt: 1 / 60,
        phase: 1.5,
        speed: 1.2,
        turnBend: 0.8,
        scaredLevel: 0.0,
        lightMode: false,
      },
      {
        timeSec: 1.0,
        dt: 1 / 60,
        phase: 3.0,
        speed: 1.2,
        turnBend: -0.8,
        scaredLevel: 0.0,
        lightMode: true,
      },
      {
        timeSec: 1.5,
        dt: 1 / 60,
        phase: 5.5,
        speed: 2.6,
        turnBend: 0.45,
        scaredLevel: 0.9,
        lightMode: true,
        causticsIntensity: 0.85,
      },
    ];

    for (const species of FISH_SPECIES) {
      expect(hasFish3DModel(species), `${species.id}: expected hasFish3DModel === true`).toBe(true);

      const textures = getOrCreateSpeciesTextures(species);
      expect(textures.albedoMap).toBeNull();

      const instance = createFish3DInstance(species);
      expect(instance, `createFish3DInstance returned null for '${species.id}'`).not.toBeNull();
      if (!instance) continue;

      expect(instance.species.id).toBe(species.id);
      expect(instance.group).toBeInstanceOf(THREE.Group);
      expect(Number.isFinite(instance.hitRadiusScale)).toBe(true);
      expect(instance.hitRadiusScale).toBeGreaterThan(0.3);
      expect(instance.hitRadiusScale).toBeLessThan(3.5);

      let meshCount = 0;
      let totalTriangles = 0;

      instance.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshCount += 1;
          const geom = obj.geometry;
          expect(geom, `${species.id}: mesh missing BufferGeometry`).toBeInstanceOf(
            THREE.BufferGeometry,
          );
          const pos = geom.getAttribute('position');
          expect(pos, `${species.id}: mesh missing position attribute`).toBeDefined();
          expect(pos.count, `${species.id}: mesh has 0 vertices`).toBeGreaterThan(0);

          assertFiniteAttribute(geom, 'position', species.id);
          assertFiniteAttribute(geom, 'normal', species.id);
          assertFiniteAttribute(geom, 'uv', species.id);

          const tris = countGeometryTriangles(geom);
          const instanceMult = obj instanceof THREE.InstancedMesh ? Math.max(1, obj.count) : 1;
          totalTriangles += tris * instanceMult;
        }
      });

      expect(meshCount, `${species.id}: expected at least 1 THREE.Mesh`).toBeGreaterThan(0);
      expect(
        totalTriangles,
        `${species.id}: expected substantial triangle count (>= 200), got ${totalTriangles}`,
      ).toBeGreaterThanOrEqual(200);

      // Run calm, turning (±0.8), scared (0.9), and light/dark updates
      for (const frame of updateFrames) {
        expect(() => instance.update(frame)).not.toThrow();
      }

      // Compute world-space Box3 bounds after calm rest tick
      instance.update(updateFrames[0]);
      instance.group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(instance.group);
      expect(box.isEmpty(), `${species.id}: empty Box3`).toBe(false);

      const size = new THREE.Vector3();
      box.getSize(size);
      expect(Number.isFinite(size.x) && Number.isFinite(size.y) && Number.isFinite(size.z)).toBe(
        true,
      );

      const maxDim = Math.max(size.x, size.y, size.z);
      expect(
        maxDim,
        `${species.id}: maxDim=${maxDim.toFixed(3)} out of [0.5, 4.5]`,
      ).toBeGreaterThanOrEqual(0.5);
      expect(
        maxDim,
        `${species.id}: maxDim=${maxDim.toFixed(3)} out of [0.5, 4.5]`,
      ).toBeLessThanOrEqual(4.5);

      // Dispose cleanly without throwing
      expect(() => instance.dispose()).not.toThrow();
    }
    } finally {
      setGeometryLodScaleOverride(null);
    }
  });
});

describe('Baked 3D WebP Sprite Manifest & Asset Completeness', () => {
  it('provides 12-frame baked WebP sprite sheets & inflated puffer variants for all 100/100 FISH_SPECIES', () => {
    const proc = (globalThis as unknown as {
      process: {
        cwd(): string;
        getBuiltinModule(id: string): unknown;
      };
    }).process;
    const fs = proc.getBuiltinModule('node:fs') as {
      existsSync: (p: string) => boolean;
      statSync: (p: string) => { size: number };
    };
    const path = proc.getBuiltinModule('node:path') as {
      resolve: (...parts: string[]) => string;
      join: (...parts: string[]) => string;
    };
    const spritesDir = path.resolve(proc.cwd(), 'public', 'sprites');
    expect(Object.keys(FISH_SPRITE_MANIFEST)).toHaveLength(100);

    for (const species of FISH_SPECIES) {
      expect(hasBakedFishSprite(species.id), `Missing baked flag for ${species.id}`).toBe(true);
      const entry = getFishSpriteEntry(species.id);
      expect(entry, `Missing spriteManifest entry for ${species.id}`).toBeDefined();
      if (!entry) continue;

      expect(entry.frames).toBe(12);
      expect(entry.frameW).toBeGreaterThan(0);
      expect(entry.frameH).toBeGreaterThan(0);
      expect(entry.worldW).toBeGreaterThan(0);
      expect(entry.worldH).toBeGreaterThan(0);
      expect(Number.isFinite(entry.anchorX)).toBe(true);
      expect(Number.isFinite(entry.anchorY)).toBe(true);
      expect(entry.hitRadiusScale).toBeGreaterThan(0.3);
      expect(entry.tankScaleMult).toBeGreaterThan(0.5);

      const filePath = path.join(spritesDir, entry.file);
      expect(fs.existsSync(filePath), `Missing WebP asset ${filePath}`).toBe(true);
      expect(fs.statSync(filePath).size).toBeGreaterThan(500);

      if (species.kind === 'pufferfish') {
        expect(entry.inflatedFile, `Missing inflatedFile for ${species.id}`).toBeTruthy();
        const infPath = path.join(spritesDir, entry.inflatedFile!);
        expect(fs.existsSync(infPath), `Missing inflated WebP ${infPath}`).toBe(true);
        expect(fs.statSync(infPath).size).toBeGreaterThan(500);
      }
    }
  });
});

describe('Adaptive Performance Profile, LOD Triangle Budget & Settings Persistence', () => {
  it('enforces render tier resolution, tier budget invariants, and LOD override controls', () => {
    const prevTier = getActiveRenderTier();
    try {
      const probe = detectDeviceRenderTier();
      expect(probe.recommendedTier).toBe('baked-3d');
      expect(probe.isSoftwareWebGL).toBe(false);

      // Explicit manual settings always override auto-detection & watchdog override
      expect(resolveRenderTier('baked-3d', 'lite-2d')).toBe('baked-3d');
      expect(resolveRenderTier('realtime-3d', 'lite-2d')).toBe('realtime-3d');
      expect(resolveRenderTier('lite-2d', 'realtime-3d')).toBe('lite-2d');

      // Auto mode honors watchdog autoOverride, or defaults immediately to baked-3d
      expect(resolveRenderTier('auto', null)).toBe('baked-3d');
      expect(resolveRenderTier('auto', 'realtime-3d')).toBe('realtime-3d');
      expect(resolveRenderTier('auto', 'lite-2d')).toBe('lite-2d');

      // Budget invariants
      const baked = getRenderTierBudget('baked-3d');
      const realtime = getRenderTierBudget('realtime-3d');
      const lite = getRenderTierBudget('lite-2d');

      expect(baked.use3D).toBe(false);
      expect(baked.useBaked3D).toBe(true);
      expect(baked.useBio3DTurntable).toBe(true);
      expect(baked.lodScale).toBe(1.0);
      expect(baked.useClearcoat).toBe(true);
      expect(baked.useBumpMap).toBe(true);
      expect(baked.useCaustics).toBe(true);
      expect(baked.lightCount).toBe(4);
      expect(baked.useBackdropBlur).toBe(false);

      expect(realtime.use3D).toBe(true);
      expect(realtime.useBaked3D).toBe(false);
      expect(realtime.useBio3DTurntable).toBe(true);
      expect(realtime.lodScale).toBeLessThan(0.8);
      expect(realtime.useClearcoat).toBe(true);
      expect(realtime.useCaustics).toBe(true);
      expect(realtime.lightCount).toBe(4);
      expect(realtime.useBackdropBlur).toBe(true);

      expect(lite.use3D).toBe(false);
      expect(lite.useBaked3D).toBe(false);
      expect(lite.useBio3DTurntable).toBe(false);
      expect(lite.useClearcoat).toBe(false);
      expect(lite.useBumpMap).toBe(false);
      expect(lite.useCaustics).toBe(false);
      expect(lite.useBackdropBlur).toBe(false);

      // Active tier & geometry LOD override behavior
      setActiveRenderTier('realtime-3d');
      expect(getActiveRenderTier()).toBe('realtime-3d');
      expect(getEffectiveGeometryLodScale()).toBeCloseTo(realtime.lodScale, 4);

      setGeometryLodScaleOverride(1.0);
      expect(getEffectiveGeometryLodScale()).toBe(1.0);

      setGeometryLodScaleOverride(0.1); // clamps to 0.25 minimum
      expect(getEffectiveGeometryLodScale()).toBe(0.25);

      setGeometryLodScaleOverride(null);
      expect(getEffectiveGeometryLodScale()).toBeCloseTo(realtime.lodScale, 4);
    } finally {
      setGeometryLodScaleOverride(null);
      setActiveRenderTier(prevTier);
    }
  });

  it('reduces total triangles across all 100/100 species by >= 45% under low LOD (0.56) while preserving finite geometry and Box3 bounds', () => {
    const prevTier = getActiveRenderTier();
    try {
      const restFrame: Fish3DUpdateParams = {
        timeSec: 0.25,
        dt: 1 / 60,
        phase: 0.5,
        speed: 1.0,
        turnBend: 0.15,
        scaredLevel: 0.0,
        lightMode: false,
      };

      let highTrisTotal = 0;
      let lowLodTrisTotal = 0;

      // 1. Measure full LOD 1.0 triangles across all 100 species
      setActiveRenderTier('baked-3d');
      setGeometryLodScaleOverride(1.0);
      for (const species of FISH_SPECIES) {
        const instance = createFish3DInstance(species);
        expect(instance).not.toBeNull();
        if (!instance) continue;
        instance.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const tris = countGeometryTriangles(obj.geometry);
            const mult = obj instanceof THREE.InstancedMesh ? Math.max(1, obj.count) : 1;
            highTrisTotal += tris * mult;
          }
        });
        instance.dispose();
      }

      // 2. Measure 0.56 LOD triangles & verify geometry integrity across all 100 species
      setActiveRenderTier('lite-2d');
      setGeometryLodScaleOverride(getRenderTierBudget('lite-2d').lodScale);
      for (const species of FISH_SPECIES) {
        const instance = createFish3DInstance(species);
        expect(instance, `low-LOD null for ${species.id}`).not.toBeNull();
        if (!instance) continue;

        let spTris = 0;
        instance.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            assertFiniteAttribute(obj.geometry, 'position', `lowlod:${species.id}`);
            assertFiniteAttribute(obj.geometry, 'normal', `lowlod:${species.id}`);
            assertFiniteAttribute(obj.geometry, 'uv', `lowlod:${species.id}`);
            const tris = countGeometryTriangles(obj.geometry);
            const mult = obj instanceof THREE.InstancedMesh ? Math.max(1, obj.count) : 1;
            spTris += tris * mult;
          }
        });
        expect(spTris, `low-LOD ${species.id} too few tris: ${spTris}`).toBeGreaterThanOrEqual(
          100,
        );
        lowLodTrisTotal += spTris;

        expect(() => instance.update(restFrame)).not.toThrow();
        instance.group.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(instance.group);
        expect(box.isEmpty(), `low-LOD ${species.id} empty Box3`).toBe(false);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z);
        expect(maxDim, `low-LOD ${species.id} maxDim=${maxDim.toFixed(3)}`).toBeGreaterThanOrEqual(
          0.5,
        );
        expect(maxDim, `low-LOD ${species.id} maxDim=${maxDim.toFixed(3)}`).toBeLessThanOrEqual(
          4.5,
        );

        expect(() => instance.dispose()).not.toThrow();
      }

      const reductionRatio = (highTrisTotal - lowLodTrisTotal) / Math.max(1, highTrisTotal);
      expect(
        reductionRatio,
        `Expected >= 45% LOD triangle reduction, got ${(reductionRatio * 100).toFixed(1)}% (${highTrisTotal} -> ${lowLodTrisTotal})`,
      ).toBeGreaterThanOrEqual(0.45);
    } finally {
      setGeometryLodScaleOverride(null);
      setActiveRenderTier(prevTier);
    }
  });

  it('defaults graphicsQuality to auto, migrates legacy tiers, and sanitizes invalid values in storage.ts', () => {
    expect(DEFAULT_SETTINGS.graphicsQuality).toBe('auto');

    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    });

    try {
      // Fresh storage -> 'auto'
      expect(loadSettings().graphicsQuality).toBe('auto');

      // Valid settings round-trip via saveSettings -> loadSettings
      for (const quality of ['auto', 'baked-3d', 'realtime-3d', 'lite-2d'] as const) {
        saveSettings({ ...DEFAULT_SETTINGS, graphicsQuality: quality });
        expect(loadSettings().graphicsQuality).toBe(quality);
      }

      // Same-version legacy names map deterministically
      store.set(
        'quiet-guard:settings:v1',
        JSON.stringify({ settingsVersion: SETTINGS_VERSION, graphicsQuality: 'balanced-3d' }),
      );
      expect(loadSettings().graphicsQuality).toBe('baked-3d');

      store.set(
        'quiet-guard:settings:v1',
        JSON.stringify({ settingsVersion: SETTINGS_VERSION, graphicsQuality: 'high-3d' }),
      );
      expect(loadSettings().graphicsQuality).toBe('realtime-3d');

      // Older v5 slow 3D settings auto-migrate to 'auto' (baked-3d)
      for (const oldQuality of ['balanced-3d', 'high-3d'] as const) {
        store.set(
          'quiet-guard:settings:v1',
          JSON.stringify({ settingsVersion: 5, graphicsQuality: oldQuality }),
        );
        expect(loadSettings().graphicsQuality).toBe('auto');
      }

      // Invalid values safely fall back to 'auto'
      for (const badVal of ['ultra-8k', '', 42, null, undefined]) {
        store.set(
          'quiet-guard:settings:v1',
          JSON.stringify({
            settingsVersion: SETTINGS_VERSION,
            graphicsQuality: badVal,
          }),
        );
        expect(loadSettings().graphicsQuality).toBe('auto');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
