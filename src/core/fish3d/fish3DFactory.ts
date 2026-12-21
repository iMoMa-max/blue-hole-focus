import type { FishSpecies, FishVisualKind } from '../fishCatalog';
import {
  buildBarreleye3D,
  buildBlobfish3D,
  buildPrehistoric3D,
} from './builders/abyssalAncientBuilders';
import {
  buildAngelfish3D,
  buildAnglerfish3D,
  buildBlueTang3D,
  buildClownfish3D,
  buildKoi3D,
  buildLionfish3D,
  buildNeonTetra3D,
  buildPufferfish3D,
} from './builders/bonyFishBuilders';
import {
  buildNautilus3D,
  buildSeaAngel3D,
  buildSquid3D,
} from './builders/cephalopodBuilders';
import { buildCrustacean3D } from './builders/crustaceanBuilders';
import {
  buildJellyfish3D,
  buildOctopus3D,
  buildSeahorse3D,
  buildSeaTurtle3D,
} from './builders/exoticMarineBuilders';
import {
  buildMantaRay3D,
  buildShark3D,
  buildWhale3D,
} from './builders/pelagicGiantsBuilders';
import {
  buildBillfish3D,
  buildParrotfish3D,
  buildTuna3D,
} from './builders/pelagicSpeedBuilders';
import {
  buildBetta3D,
  buildBoxfish3D,
  buildButterflyfish3D,
  buildMoorishIdol3D,
} from './builders/reefShowcaseBuilders';
import {
  buildOarfish3D,
  buildRibbonEel3D,
  buildSunfish3D,
} from './builders/serpentAndSunfishBuilders';
import type { Fish3DBuilderFn, Fish3DInstance } from './types';
import { getOrCreateSpeciesTextures } from './underwaterMaterial';

/**
 * The 15 Phase-1 "Golden Showcase" hero species IDs spanning Lv.1–Lv.6 starter fish
 * and iconic flagship marine creatures.
 */
export const PHASE1_HERO_SPECIES_IDS = [
  'clownfish',
  'neon-tetra',
  'blue-tang',
  'manta-ray',
  'great-white-shark',
  'blue-whale',
  'moon-jelly',
  'pearl-turtle',
  'sea-horse',
  'blue-ringed-octopus',
  'angel-fish',
  'golden-koi',
  'puffer-fish',
  'lion-fish',
  'anglerfish',
] as const;

export type Phase1HeroSpeciesId = (typeof PHASE1_HERO_SPECIES_IDS)[number];

/**
 * The 15 original Phase-1 archetypes (kept exported for compatibility).
 */
export const PHASE1_3D_KINDS: readonly FishVisualKind[] = [
  'clownfish',
  'neon-tetra',
  'blue-tang',
  'angelfish',
  'koi',
  'pufferfish',
  'lionfish',
  'anglerfish',
  'manta',
  'shark',
  'whale',
  'jellyfish',
  'turtle',
  'seahorse',
  'octopus',
] as const;

/**
 * The 17 Phase-2 archetypes completing 100/100 full 3D species coverage.
 */
export const PHASE2_3D_KINDS: readonly FishVisualKind[] = [
  'butterflyfish',
  'moorish-idol',
  'betta',
  'boxfish',
  'tuna',
  'billfish',
  'parrotfish',
  'squid',
  'nautilus',
  'sea-angel',
  'crustacean',
  'ribbon-eel',
  'oarfish',
  'sunfish',
  'barreleye',
  'blobfish',
  'prehistoric',
] as const;

/**
 * Exhaustive FishVisualKind -> sculpted 3D builder registry covering all 32 archetypes (100/100 species!).
 */
const FISH_3D_BUILDERS: Record<FishVisualKind, Fish3DBuilderFn> = {
  // Phase 1 — Bony & Reef Fishes (8 builders)
  clownfish: buildClownfish3D,
  'neon-tetra': buildNeonTetra3D,
  'blue-tang': buildBlueTang3D,
  angelfish: buildAngelfish3D,
  koi: buildKoi3D,
  pufferfish: buildPufferfish3D,
  lionfish: buildLionfish3D,
  anglerfish: buildAnglerfish3D,

  // Phase 1 — Pelagic Giants (3 builders)
  manta: buildMantaRay3D,
  shark: buildShark3D,
  whale: buildWhale3D,

  // Phase 1 — Exotic Marine Creatures (4 builders)
  jellyfish: buildJellyfish3D,
  turtle: buildSeaTurtle3D,
  seahorse: buildSeahorse3D,
  octopus: buildOctopus3D,

  // Phase 2 — Reef Showcase Fishes (4 builders)
  butterflyfish: buildButterflyfish3D,
  'moorish-idol': buildMoorishIdol3D,
  betta: buildBetta3D,
  boxfish: buildBoxfish3D,

  // Phase 2 — Pelagic Speedsters & Reef Predators (3 builders)
  tuna: buildTuna3D,
  billfish: buildBillfish3D,
  parrotfish: buildParrotfish3D,

  // Phase 2 — Cephalopods & Pelagic Jewels (3 builders)
  squid: buildSquid3D,
  nautilus: buildNautilus3D,
  'sea-angel': buildSeaAngel3D,

  // Phase 2 — Articulated Crustaceans (1 builder, 4 bespoke rigs)
  crustacean: buildCrustacean3D,

  // Phase 2 — Sea Serpents & Ocean Sunfish (3 builders)
  'ribbon-eel': buildRibbonEel3D,
  oarfish: buildOarfish3D,
  sunfish: buildSunfish3D,

  // Phase 2 — Abyssal Oddities & Prehistoric Legends (3 builders)
  barreleye: buildBarreleye3D,
  blobfish: buildBlobfish3D,
  prehistoric: buildPrehistoric3D,
};

/**
 * All 32 FishVisualKind archetypes supported in full 100/100 Three.js 3D mode.
 */
export const ALL_3D_KINDS: readonly FishVisualKind[] = Object.keys(
  FISH_3D_BUILDERS,
) as FishVisualKind[];

/**
 * Returns true if the given species has a sculpted Three.js 3D model (all 100/100 species!).
 */
export function hasFish3DModel(species: FishSpecies): boolean {
  return Boolean(FISH_3D_BUILDERS[species.kind]);
}

/**
 * Instantiates a live 3D marine creature for the given species using cached procedural
 * PBR CanvasTextures.
 */
export function createFish3DInstance(species: FishSpecies): Fish3DInstance | null {
  const builder = FISH_3D_BUILDERS[species.kind];
  if (!builder) {
    return null;
  }
  const textures = getOrCreateSpeciesTextures(species);
  return builder(species, textures);
}
