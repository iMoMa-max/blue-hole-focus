import {
  AQUARIUM_MAX_FISH,
  clampNoiseFleeCount,
  clampSpawnIntervalSec,
  DEFAULT_UNLOCKED_FISH_IDS,
  FishSpecies,
  getAquariumLevelProgress,
  getSpeciesById,
} from './aquarium';
import {
  AquariumSensitivity,
  ClassHonorProfile,
  DEFAULT_SETTINGS,
  QuietSettings,
  SETTINGS_VERSION,
  SessionSummary,
} from './types';

const SETTINGS_KEY = 'quiet-guard:settings:v1';
const HONOR_KEY = 'quiet-guard:honor:v1';
const MAX_RECENT_SESSIONS = 15;
const MAX_STORED_WAVE_SAMPLES = 600;

function slimSummary(summary: SessionSummary): SessionSummary {
  const points = summary.waveHistory;
  if (points.length <= MAX_STORED_WAVE_SAMPLES) return summary;
  const step = Math.ceil(points.length / MAX_STORED_WAVE_SAMPLES);
  return {
    ...summary,
    waveHistory: points.filter(
      (_, index) => index % step === 0 || index === points.length - 1,
    ),
  };
}

function sanitizeSensitivity(val: unknown): AquariumSensitivity {
  if (val === 'high' || val === 'normal' || val === 'gentle') return val;
  return DEFAULT_SETTINGS.aquariumSensitivity;
}

export function createDefaultHonorProfile(): ClassHonorProfile {
  return {
    totalQuietMinutes: 0,
    totalEnergy: 0,
    totalStars: 0,
    completedChallenges: 0,
    aquariumPoints: 0,
    fishCatchCounts: {},
    unlockedFishIds: [...DEFAULT_UNLOCKED_FISH_IDS],
    tankFishIds: null,
    recentSessions: [],
  };
}

export function loadSettings(): QuietSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<QuietSettings>;
    const merged: QuietSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      theme: 'zen-aquarium',
      aquariumSpawnIntervalSec: clampSpawnIntervalSec(
        parsed.aquariumSpawnIntervalSec ?? DEFAULT_SETTINGS.aquariumSpawnIntervalSec,
      ),
      aquariumNoiseFleeCount: clampNoiseFleeCount(
        parsed.aquariumNoiseFleeCount ?? DEFAULT_SETTINGS.aquariumNoiseFleeCount,
      ),
      aquariumSensitivity: sanitizeSensitivity(parsed.aquariumSensitivity),
    };

    // Upgrade legacy v1/v2 settings so old gain offsets or non-aquarium themes migrate cleanly.
    const savedVersion = parsed.settingsVersion ?? 1;
    if (savedVersion < SETTINGS_VERSION) {
      if (savedVersion < 2 && (typeof parsed.micGainOffset !== 'number' || parsed.micGainOffset < 92)) {
        merged.micGainOffset = DEFAULT_SETTINGS.micGainOffset;
      }
      merged.settingsVersion = SETTINGS_VERSION;
      saveSettings(merged);
    }

    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: QuietSettings): void {
  try {
    window.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ ...settings, theme: 'zen-aquarium' }),
    );
  } catch {
    // Ignore storage quota or private-mode errors gracefully.
  }
}

export function loadHonorProfile(): ClassHonorProfile {
  try {
    const raw = window.localStorage.getItem(HONOR_KEY);
    if (!raw) return createDefaultHonorProfile();
    const parsed = JSON.parse(raw) as Partial<ClassHonorProfile>;
    const fishIds = new Set([
      ...DEFAULT_UNLOCKED_FISH_IDS,
      ...(Array.isArray(parsed.unlockedFishIds) ? parsed.unlockedFishIds : []),
    ]);

    const rawCounts = parsed.fishCatchCounts;
    const fishCatchCounts: Record<string, number> = {};
    if (rawCounts && typeof rawCounts === 'object') {
      for (const [id, count] of Object.entries(rawCounts)) {
        const num = Math.max(0, Math.floor(Number(count) || 0));
        if (num > 0 && getSpeciesById(id)) {
          fishCatchCounts[id] = num;
          fishIds.add(id);
        }
      }
    }

    const tankFishIds = Array.isArray(parsed.tankFishIds)
      ? parsed.tankFishIds
          .filter((id): id is string => typeof id === 'string' && Boolean(getSpeciesById(id)))
          .slice(0, AQUARIUM_MAX_FISH)
      : null;

    return {
      totalQuietMinutes: Number(parsed.totalQuietMinutes) || 0,
      totalEnergy: Number(parsed.totalEnergy) || 0,
      totalStars: Number(parsed.totalStars) || 0,
      completedChallenges: Number(parsed.completedChallenges) || 0,
      aquariumPoints: Math.max(0, Math.floor(Number(parsed.aquariumPoints) || 0)),
      fishCatchCounts,
      unlockedFishIds: [...fishIds],
      tankFishIds,
      recentSessions: Array.isArray(parsed.recentSessions) ? parsed.recentSessions : [],
    };
  } catch {
    return createDefaultHonorProfile();
  }
}

export function saveHonorProfile(profile: ClassHonorProfile): void {
  try {
    window.localStorage.setItem(HONOR_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors gracefully.
  }
}

export interface FishArrivalOutcome {
  updated: ClassHonorProfile;
  previousLevel: number;
  newLevel: number;
  leveledUp: boolean;
  isNewSpecies: boolean;
}

/**
 * Records a fish swimming into the aquarium: adds its species points, updates Marinca
 * catch counts, unlocks its encyclopedia entry, persists tank residents, and reports
 * whether the aquarium automatically leveled up.
 */
export function recordFishArrivalToHonor(
  current: ClassHonorProfile,
  species: FishSpecies,
  nextTankFishIds: string[],
): FishArrivalOutcome {
  const prevLevel = getAquariumLevelProgress(current.aquariumPoints).current.level;
  const nextPoints = current.aquariumPoints + species.points;
  const nextLevel = getAquariumLevelProgress(nextPoints).current.level;
  const isNewSpecies =
    !current.unlockedFishIds.includes(species.id) &&
    (current.fishCatchCounts[species.id] ?? 0) === 0;

  const nextCounts: Record<string, number> = {
    ...current.fishCatchCounts,
    [species.id]: (current.fishCatchCounts[species.id] ?? 0) + 1,
  };

  const mergedFish = new Set([
    ...DEFAULT_UNLOCKED_FISH_IDS,
    ...current.unlockedFishIds,
    species.id,
  ]);

  const updated: ClassHonorProfile = {
    ...current,
    aquariumPoints: nextPoints,
    fishCatchCounts: nextCounts,
    unlockedFishIds: [...mergedFish],
    tankFishIds: nextTankFishIds.slice(0, AQUARIUM_MAX_FISH),
  };
  saveHonorProfile(updated);

  return {
    updated,
    previousLevel: prevLevel,
    newLevel: nextLevel,
    leveledUp: nextLevel > prevLevel,
    isNewSpecies,
  };
}

export function updateTankFishIdsInHonor(
  current: ClassHonorProfile,
  tankFishIds: string[],
): ClassHonorProfile {
  const updated: ClassHonorProfile = {
    ...current,
    tankFishIds: tankFishIds.slice(0, AQUARIUM_MAX_FISH),
  };
  saveHonorProfile(updated);
  return updated;
}

export function resetAquariumProgressInHonor(
  current: ClassHonorProfile,
): ClassHonorProfile {
  const updated: ClassHonorProfile = {
    ...current,
    aquariumPoints: 0,
    fishCatchCounts: {},
    unlockedFishIds: [...DEFAULT_UNLOCKED_FISH_IDS],
    tankFishIds: null,
  };
  saveHonorProfile(updated);
  return updated;
}

/**
 * Archives or updates a session record by its stable session id.
 * Re-saving the same session only applies the delta, so continuing a session
 * after an auto-archived challenge cannot double-count points or stars.
 */
export function appendSessionToHonor(
  current: ClassHonorProfile,
  summary: SessionSummary,
  unlockedFishIds: string[],
): ClassHonorProfile {
  const previous = current.recentSessions.find((item) => item.id === summary.id);
  const quietDelta = Math.max(0, summary.quietSeconds - (previous?.quietSeconds ?? 0));
  const energyDelta = Math.max(0, summary.earnedEnergy - (previous?.earnedEnergy ?? 0));
  const starDelta = Math.max(0, summary.earnedStars - (previous?.earnedStars ?? 0));
  const wasChallengeCounted = Boolean(previous?.challengeCompleted);
  const challengeDelta = (summary.challengeCompleted ? 1 : 0) - (wasChallengeCounted ? 1 : 0);

  const mergedFish = new Set([
    ...DEFAULT_UNLOCKED_FISH_IDS,
    ...current.unlockedFishIds,
    ...unlockedFishIds,
  ]);

  const updated: ClassHonorProfile = {
    ...current,
    totalQuietMinutes: Number(
      (current.totalQuietMinutes + quietDelta / 60).toFixed(3),
    ),
    totalEnergy: current.totalEnergy + energyDelta,
    totalStars: current.totalStars + starDelta,
    completedChallenges: Math.max(0, current.completedChallenges + challengeDelta),
    unlockedFishIds: [...mergedFish],
    recentSessions: [
      slimSummary(summary),
      ...current.recentSessions.filter((item) => item.id !== summary.id),
    ].slice(0, MAX_RECENT_SESSIONS),
  };
  saveHonorProfile(updated);
  return updated;
}
