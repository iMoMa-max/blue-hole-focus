import { DEFAULT_UNLOCKED_FISH_IDS } from './aquarium';
import {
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

export function createDefaultHonorProfile(): ClassHonorProfile {
  return {
    totalQuietMinutes: 0,
    totalEnergy: 0,
    totalStars: 0,
    completedChallenges: 0,
    unlockedFishIds: [...DEFAULT_UNLOCKED_FISH_IDS],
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
    };

    // Upgrade legacy v1 settings (saved before native A-weighted capture) so
    // an old uncalibrated gain offset (e.g. 70) doesn't clamp quiet mics to floor.
    if ((parsed.settingsVersion ?? 1) < SETTINGS_VERSION) {
      if (typeof parsed.micGainOffset !== 'number' || parsed.micGainOffset < 92) {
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
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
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
    return {
      totalQuietMinutes: Number(parsed.totalQuietMinutes) || 0,
      totalEnergy: Number(parsed.totalEnergy) || 0,
      totalStars: Number(parsed.totalStars) || 0,
      completedChallenges: Number(parsed.completedChallenges) || 0,
      unlockedFishIds: [...fishIds],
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

/**
 * Archives or updates a session record by its stable session id.
 * Re-saving the same session only applies the delta, so continuing a class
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
