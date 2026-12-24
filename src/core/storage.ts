import {
  AQUARIUM_MAX_FISH,
  clampNoiseFleeCount,
  clampSpawnIntervalSec,
  FishSpecies,
  getAquariumLevelProgress,
  getSpeciesById,
} from './aquarium';
import {
  AppWorkMode,
  AquariumSensitivity,
  ClassHonorProfile,
  DEFAULT_SETTINGS,
  GraphicsQualitySetting,
  QuietSettings,
  SETTINGS_VERSION,
  SessionSummary,
  SoundAlertMode,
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
  if (val === 'high' || val === 'normal' || val === 'gentle' || val === 'custom') return val;
  return DEFAULT_SETTINGS.aquariumSensitivity;
}

function sanitizeSoundAlertMode(val: unknown): SoundAlertMode {
  if (val === 'mute' || val === 'chime' || val === 'woodfish' || val === 'shush') return val;
  return DEFAULT_SETTINGS.soundAlertMode;
}

function sanitizeWorkMode(val: unknown): AppWorkMode {
  if (val === 'quiet' || val === 'focus') return val;
  return DEFAULT_SETTINGS.workMode;
}

function sanitizeGraphicsQuality(val: unknown): GraphicsQualitySetting {
  if (val === 'auto' || val === 'baked-3d' || val === 'realtime-3d' || val === 'lite-2d') {
    return val;
  }
  if (val === 'balanced-3d') return 'baked-3d';
  if (val === 'high-3d') return 'realtime-3d';
  return DEFAULT_SETTINGS.graphicsQuality;
}

export function createDefaultHonorProfile(): ClassHonorProfile {
  return {
    totalQuietMinutes: 0,
    totalEnergy: 0,
    totalStars: 0,
    completedChallenges: 0,
    aquariumPoints: 0,
    fishCatchCounts: {},
    unlockedFishIds: [],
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
      workMode: sanitizeWorkMode(parsed.workMode),
      soundAlertMode: sanitizeSoundAlertMode(parsed.soundAlertMode),
      aquariumSpawnIntervalSec: clampSpawnIntervalSec(
        parsed.aquariumSpawnIntervalSec ?? DEFAULT_SETTINGS.aquariumSpawnIntervalSec,
      ),
      aquariumNoiseFleeCount: clampNoiseFleeCount(
        parsed.aquariumNoiseFleeCount ?? DEFAULT_SETTINGS.aquariumNoiseFleeCount,
      ),
      aquariumSensitivity: sanitizeSensitivity(parsed.aquariumSensitivity),
      graphicsQuality: sanitizeGraphicsQuality(parsed.graphicsQuality),
      ambientSoundEnabled:
        typeof parsed.ambientSoundEnabled === 'boolean'
          ? parsed.ambientSoundEnabled
          : DEFAULT_SETTINGS.ambientSoundEnabled,
      ambientVolume:
        typeof parsed.ambientVolume === 'number' && Number.isFinite(parsed.ambientVolume)
          ? Math.max(0.1, Math.min(1, parsed.ambientVolume))
          : DEFAULT_SETTINGS.ambientVolume,
    };

    const savedVersion = parsed.settingsVersion ?? 1;
    if (savedVersion < SETTINGS_VERSION) {
      if (savedVersion < 2 && (typeof parsed.micGainOffset !== 'number' || parsed.micGainOffset < 92)) {
        merged.micGainOffset = DEFAULT_SETTINGS.micGainOffset;
      }
      if (savedVersion < 4) {
        merged.showLiveWave = false;
      }
      if (savedVersion < 5) {
        if (parsed.aquariumNoiseFleeCount === undefined || parsed.aquariumNoiseFleeCount === 1) {
          merged.aquariumNoiseFleeCount = DEFAULT_SETTINGS.aquariumNoiseFleeCount;
        }
        if (parsed.soundAlertMode === undefined || parsed.soundAlertMode === 'mute') {
          merged.soundAlertMode = DEFAULT_SETTINGS.soundAlertMode;
        }
        if (parsed.alertCooldownSeconds === undefined || parsed.alertCooldownSeconds === 10) {
          merged.alertCooldownSeconds = DEFAULT_SETTINGS.alertCooldownSeconds;
        }
      }
      if (savedVersion < 6) {
        const prevQuality = parsed.graphicsQuality as unknown;
        if (prevQuality === 'high-3d' || prevQuality === 'balanced-3d') {
          merged.graphicsQuality = 'auto';
        }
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

    const rawCounts = parsed.fishCatchCounts;
    const fishCatchCounts: Record<string, number> = {};
    const fishIds = new Set<string>();

    if (rawCounts && typeof rawCounts === 'object') {
      for (const [id, count] of Object.entries(rawCounts)) {
        const num = Math.max(0, Math.floor(Number(count) || 0));
        if (num > 0 && getSpeciesById(id)) {
          fishCatchCounts[id] = num;
          fishIds.add(id);
        }
      }
    }

    if (Array.isArray(parsed.unlockedFishIds)) {
      for (const id of parsed.unlockedFishIds) {
        if (typeof id === 'string' && getSpeciesById(id)) {
          // Only keep species explicitly caught if fishCatchCounts already exists,
          // or preserve legacy unlocked ids when fishCatchCounts was absent.
          if (!rawCounts || (fishCatchCounts[id] ?? 0) > 0) {
            fishIds.add(id);
          }
        }
      }
    }

    return {
      totalQuietMinutes: Number(parsed.totalQuietMinutes) || 0,
      totalEnergy: Number(parsed.totalEnergy) || 0,
      totalStars: Number(parsed.totalStars) || 0,
      completedChallenges: Number(parsed.completedChallenges) || 0,
      // Per-round aquarium points always start fresh at 0 per session.
      aquariumPoints: 0,
      fishCatchCounts,
      unlockedFishIds: [...fishIds],
      tankFishIds: null,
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

export interface FishCatalogOutcome {
  updated: ClassHonorProfile;
  isNewSpecies: boolean;
}

/**
 * Records a discovered species permanently in the Marinca catalog (`unlockedFishIds`
 * & `fishCatchCounts`). Per-round aquarium points are tracked separately per session.
 */
export function recordFishCatalogToHonor(
  current: ClassHonorProfile,
  species: FishSpecies,
): FishCatalogOutcome {
  const isNewSpecies =
    !current.unlockedFishIds.includes(species.id) &&
    (current.fishCatchCounts[species.id] ?? 0) === 0;

  const nextCounts: Record<string, number> = {
    ...current.fishCatchCounts,
    [species.id]: (current.fishCatchCounts[species.id] ?? 0) + 1,
  };

  const mergedFish = new Set([...current.unlockedFishIds, species.id]);

  const updated: ClassHonorProfile = {
    ...current,
    fishCatchCounts: nextCounts,
    unlockedFishIds: [...mergedFish],
  };
  saveHonorProfile(updated);

  return { updated, isNewSpecies };
}

/**
 * Resets ONLY the persistent Marinca fish encyclopedia collection (0/100).
 */
export function resetFishCatalogInHonor(
  current: ClassHonorProfile,
): ClassHonorProfile {
  const updated: ClassHonorProfile = {
    ...current,
    fishCatchCounts: {},
    unlockedFishIds: [],
  };
  saveHonorProfile(updated);
  return updated;
}

export interface FishArrivalOutcome {
  updated: ClassHonorProfile;
  previousLevel: number;
  newLevel: number;
  leveledUp: boolean;
  isNewSpecies: boolean;
}

/**
 * Computes round level progression + updates persistent Marinca catalog for an arriving fish.
 */
export function recordFishArrivalToHonor(
  current: ClassHonorProfile,
  species: FishSpecies,
  nextTankFishIds: string[],
  currentRoundPoints = current.aquariumPoints,
): FishArrivalOutcome {
  const prevLevel = getAquariumLevelProgress(currentRoundPoints).current.level;
  const nextPoints = currentRoundPoints + species.points;
  const nextLevel = getAquariumLevelProgress(nextPoints).current.level;
  const { updated: catalogUpdated, isNewSpecies } = recordFishCatalogToHonor(current, species);

  const updated: ClassHonorProfile = {
    ...catalogUpdated,
    aquariumPoints: nextPoints,
    tankFishIds: nextTankFishIds.slice(0, AQUARIUM_MAX_FISH),
  };

  return {
    updated,
    previousLevel: prevLevel,
    newLevel: nextLevel,
    leveledUp: nextLevel > prevLevel,
    isNewSpecies,
  };
}

export function resetAquariumProgressInHonor(
  current: ClassHonorProfile,
): ClassHonorProfile {
  return {
    ...resetFishCatalogInHonor(current),
    aquariumPoints: 0,
    tankFishIds: null,
  };
}

/**
 * Archives or updates a session record by its stable session id.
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

export interface BlueHoleArchiveBackup {
  format: 'blue-hole-focus-archive';
  version: 1;
  exportedAt: string;
  honor: ClassHonorProfile;
  settings: Partial<QuietSettings>;
}

/**
 * Serializes Marinca fish collection, focus/quiet session history, and key user preferences
 * into a portable JSON backup file for cross-device migration.
 */
export function exportArchivePayload(
  settings: QuietSettings,
  honor: ClassHonorProfile,
): string {
  const backup: BlueHoleArchiveBackup = {
    format: 'blue-hole-focus-archive',
    version: 1,
    exportedAt: new Date().toISOString(),
    honor: {
      ...honor,
      aquariumPoints: 0,
      tankFishIds: null,
      recentSessions: honor.recentSessions.slice(0, MAX_RECENT_SESSIONS).map(slimSummary),
    },
    settings: {
      workMode: settings.workMode,
      displayMode: settings.displayMode,
      graphicsQuality: settings.graphicsQuality,
      challengeDurationSeconds: settings.challengeDurationSeconds,
      aquariumSpawnIntervalSec: settings.aquariumSpawnIntervalSec,
      aquariumNoiseFleeCount: settings.aquariumNoiseFleeCount,
      aquariumSensitivity: settings.aquariumSensitivity,
      soundAlertMode: settings.soundAlertMode,
      alertVolume: settings.alertVolume,
      ambientSoundEnabled: settings.ambientSoundEnabled,
      ambientVolume: settings.ambientVolume,
    },
  };
  return JSON.stringify(backup, null, 2);
}

/**
 * Validates and sanitizes an imported JSON archive backup string.
 * Returns null if the JSON is malformed or missing valid Blue Hole archive data.
 */
export function parseArchivePayload(
  rawJson: string,
): { honor: ClassHonorProfile; settingsPatch: Partial<QuietSettings> | null } | null {
  try {
    const parsed = JSON.parse(rawJson) as Partial<BlueHoleArchiveBackup> &
      Partial<ClassHonorProfile>;
    if (!parsed || typeof parsed !== 'object') return null;

    const rawHonor =
      parsed.honor && typeof parsed.honor === 'object'
        ? parsed.honor
        : Array.isArray(parsed.unlockedFishIds) ||
            (parsed.fishCatchCounts && typeof parsed.fishCatchCounts === 'object')
          ? parsed
          : null;
    if (!rawHonor) return null;

    const fishCatchCounts: Record<string, number> = {};
    const fishIds = new Set<string>();
    const rawCounts = rawHonor.fishCatchCounts;
    if (rawCounts && typeof rawCounts === 'object') {
      for (const [id, count] of Object.entries(rawCounts)) {
        const num = Math.max(0, Math.floor(Number(count) || 0));
        if (num > 0 && getSpeciesById(id)) {
          fishCatchCounts[id] = num;
          fishIds.add(id);
        }
      }
    }
    if (Array.isArray(rawHonor.unlockedFishIds)) {
      for (const id of rawHonor.unlockedFishIds) {
        if (typeof id === 'string' && getSpeciesById(id)) {
          fishIds.add(id);
          if (!fishCatchCounts[id]) {
            fishCatchCounts[id] = 1;
          }
        }
      }
    }

    const recentSessions = Array.isArray(rawHonor.recentSessions)
      ? rawHonor.recentSessions
          .filter((item): item is SessionSummary => Boolean(item && typeof item.id === 'string'))
          .slice(0, MAX_RECENT_SESSIONS)
      : [];

    const honor: ClassHonorProfile = {
      totalQuietMinutes: Math.max(0, Number(rawHonor.totalQuietMinutes) || 0),
      totalEnergy: Math.max(0, Math.floor(Number(rawHonor.totalEnergy) || 0)),
      totalStars: Math.max(0, Math.floor(Number(rawHonor.totalStars) || 0)),
      completedChallenges: Math.max(0, Math.floor(Number(rawHonor.completedChallenges) || 0)),
      aquariumPoints: 0,
      fishCatchCounts,
      unlockedFishIds: [...fishIds],
      tankFishIds: null,
      recentSessions,
    };

    let settingsPatch: Partial<QuietSettings> | null = null;
    if (parsed.settings && typeof parsed.settings === 'object') {
      const s = parsed.settings;
      const patch: Partial<QuietSettings> = {};
      if (s.workMode === 'quiet' || s.workMode === 'focus') patch.workMode = s.workMode;
      if (s.displayMode === 'dark' || s.displayMode === 'light') patch.displayMode = s.displayMode;
      if (s.graphicsQuality !== undefined) {
        patch.graphicsQuality = sanitizeGraphicsQuality(s.graphicsQuality);
      }
      if (typeof s.challengeDurationSeconds === 'number' && Number.isFinite(s.challengeDurationSeconds)) {
        patch.challengeDurationSeconds = Math.max(0, Math.min(10800, Math.round(s.challengeDurationSeconds)));
      }
      if (typeof s.aquariumSpawnIntervalSec === 'number') {
        patch.aquariumSpawnIntervalSec = clampSpawnIntervalSec(s.aquariumSpawnIntervalSec);
      }
      if (typeof s.aquariumNoiseFleeCount === 'number') {
        patch.aquariumNoiseFleeCount = clampNoiseFleeCount(s.aquariumNoiseFleeCount);
      }
      if (s.aquariumSensitivity !== undefined) {
        patch.aquariumSensitivity = sanitizeSensitivity(s.aquariumSensitivity);
      }
      if (s.soundAlertMode !== undefined) {
        patch.soundAlertMode = sanitizeSoundAlertMode(s.soundAlertMode);
      }
      if (typeof s.alertVolume === 'number' && Number.isFinite(s.alertVolume)) {
        patch.alertVolume = Math.max(0.1, Math.min(1, s.alertVolume));
      }
      if (typeof s.ambientSoundEnabled === 'boolean') {
        patch.ambientSoundEnabled = s.ambientSoundEnabled;
      }
      if (typeof s.ambientVolume === 'number' && Number.isFinite(s.ambientVolume)) {
        patch.ambientVolume = Math.max(0.1, Math.min(1, s.ambientVolume));
      }
      if (Object.keys(patch).length > 0) {
        settingsPatch = patch;
      }
    }

    return { honor, settingsPatch };
  } catch {
    return null;
  }
}
