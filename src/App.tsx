import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minimize2, Sparkles, X } from 'lucide-react';
import { AudioInputDevice, AudioMonitor } from './audio/AudioMonitor';
import { SoundNotifier } from './audio/SoundNotifier';
import { UnderwaterAmbience } from './audio/UnderwaterAmbience';
import { ConfirmModal } from './components/ConfirmModal';
import { ControlBar } from './components/ControlBar';
import { GraceShield } from './components/GraceShield';
import { ZenAquariumTheme } from './components/themes/ZenAquariumTheme';

// Code-split heavy modals, encyclopedia wiki, and audio telemetry strip so first paint stays fast
const AquariumCatalogModal = lazy(() =>
  import('./components/AquariumCatalogModal').then((m) => ({ default: m.AquariumCatalogModal })),
);
const CalibrationModal = lazy(() =>
  import('./components/CalibrationModal').then((m) => ({ default: m.CalibrationModal })),
);
const CelebrationModal = lazy(() =>
  import('./components/CelebrationModal').then((m) => ({ default: m.CelebrationModal })),
);
const FishBioModal = lazy(() =>
  import('./components/FishBioModal').then((m) => ({ default: m.FishBioModal })),
);
const LiveWaveStrip = lazy(() =>
  import('./components/LiveWaveStrip').then((m) => ({ default: m.LiveWaveStrip })),
);
const SessionReportModal = lazy(() =>
  import('./components/SessionReportModal').then((m) => ({ default: m.SessionReportModal })),
);
const SettingsDrawer = lazy(() =>
  import('./components/SettingsDrawer').then((m) => ({ default: m.SettingsDrawer })),
);
import {
  AcousticClassification,
  AcousticTelemetry,
  classifyAcousticSignature,
  createIdleTelemetry,
} from './core/acoustics';
import {
  computePointsAfterFlee,
  FishSpecies,
  getAquariumLevelProgress,
} from './core/aquarium';
import {
  resolveRenderTier,
  type ResolvedRenderTier,
  setActiveRenderTier,
} from './core/fish3d/perfProfile';
import { getNativeBridge } from './core/nativeBridge';
import { formatDuration, QuietEngine } from './core/QuietEngine';
import {
  appendSessionToHonor,
  exportArchivePayload,
  loadHonorProfile,
  loadSettings,
  parseArchivePayload,
  recordFishCatalogToHonor,
  resetFishCatalogInHonor,
  saveHonorProfile,
  saveSettings,
} from './core/storage';
import {
  AppWorkMode,
  ClassHonorProfile,
  EngineSnapshot,
  QuietSettings,
  SessionSummary,
  SoundAlertMode,
} from './core/types';

interface PendingConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

class LazyModalBoundary extends React.Component<
  { resetKey: string; onError?: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  override state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  override componentDidCatch(): void {
    this.props.onError?.();
  }

  override componentDidUpdate(prevProps: { resetKey: string }): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  override render(): React.ReactNode {
    return this.state.hasError ? null : this.props.children;
  }
}

export function App(): React.ReactElement {
  const [settings, setSettings] = useState<QuietSettings>(() => loadSettings());
  const [honor, setHonor] = useState<ClassHonorProfile>(() => loadHonorProfile());
  /** Per-round aquarium score: always starts at 0 each session and resets on new round. */
  const [sessionAquariumPoints, setSessionAquariumPoints] = useState(0);
  const [tankFishIds, setTankFishIds] = useState<string[] | null>(null);
  const [resetToken, setResetToken] = useState(0);
  const [scareToken, setScareToken] = useState(0);

  const [engine] = useState(() => new QuietEngine(settings));
  const [audioMonitor] = useState(() => new AudioMonitor());
  const [soundNotifier] = useState(() => new SoundNotifier());
  const [underwaterAmbience] = useState(() => new UnderwaterAmbience());
  const engineRef = useRef<QuietEngine>(engine);
  const audioMonitorRef = useRef<AudioMonitor>(audioMonitor);
  const soundNotifierRef = useRef<SoundNotifier>(soundNotifier);
  const underwaterAmbienceRef = useRef<UnderwaterAmbience>(underwaterAmbience);
  const lastFleeAlertAtMsRef = useRef<number>(-Infinity);
  const previousSoundModeRef = useRef<Exclude<SoundAlertMode, 'mute'>>('chime');
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const honorRef = useRef(honor);
  honorRef.current = honor;
  const sessionPointsRef = useRef(sessionAquariumPoints);
  sessionPointsRef.current = sessionAquariumPoints;

  const levelProgress = useMemo(
    () => getAquariumLevelProgress(sessionAquariumPoints),
    [sessionAquariumPoints],
  );

  const [snapshot, setSnapshot] = useState<EngineSnapshot>(() =>
    engineRef.current.getSnapshot(),
  );
  const [bands, setBands] = useState<number[]>(() => Array(20).fill(0.08));
  const [liveTrace, setLiveTrace] = useState<number[]>([]);
  const [liveRawDb, setLiveRawDb] = useState<number>(36);
  const [telemetry, setTelemetry] = useState<AcousticTelemetry>(() => createIdleTelemetry());
  const [classification, setClassification] = useState<AcousticClassification>(() =>
    classifyAcousticSignature({
      rawDb: 36,
      baselineDb: settings.baselineDb,
      warningDb: settings.warningDb,
      breachDb: settings.breachDb,
      dbAttackRate: 0,
      telemetry: createIdleTelemetry(),
    }),
  );
  const workMode: AppWorkMode = settings.workMode;
  const [micActive, setMicActive] = useState(false);
  const [devices, setDevices] = useState<AudioInputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);
  const [celebrationSummary, setCelebrationSummary] = useState<SessionSummary | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<PendingConfirm | null>(null);

  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportSummary, setReportSummary] = useState<SessionSummary | null>(null);
  const [archivedSessionId, setArchivedSessionId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogTab, setCatalogTab] = useState<'marinca' | 'levels'>('marinca');
  const [selectedFish, setSelectedFish] = useState<FishSpecies | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudMenuOpen, setHudMenuOpen] = useState(false);
  const [zenIdle, setZenIdle] = useState(false);
  const [autoDowngradedTier, setAutoDowngradedTier] = useState<ResolvedRenderTier | null>(null);

  const resolvedRenderTier = useMemo(
    () => resolveRenderTier(settings.graphicsQuality, autoDowngradedTier),
    [settings.graphicsQuality, autoDowngradedTier],
  );

  useEffect(() => {
    setActiveRenderTier(resolvedRenderTier);
  }, [resolvedRenderTier]);

  // Sync procedural underwater ambient soundscape (automatically muted while classroom mic is live)
  useEffect(() => {
    const canPlayAmbient =
      settings.ambientSoundEnabled && (workMode === 'focus' || !micActive);
    underwaterAmbienceRef.current.sync({
      enabled: canPlayAmbient,
      volume: settings.ambientVolume,
      level: levelProgress.current.level,
    });
  }, [
    settings.ambientSoundEnabled,
    settings.ambientVolume,
    workMode,
    micActive,
    levelProgress.current.level,
  ]);

  useEffect(() => {
    return () => {
      underwaterAmbienceRef.current.dispose();
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
  }, []);

  const handleAutoDowngrade = useCallback(
    (nextTier: ResolvedRenderTier) => {
      if (settingsRef.current.graphicsQuality !== 'auto') return;
      setAutoDowngradedTier((prev) => {
        if (prev === nextTier || prev === 'lite-2d') return prev;
        return nextTier;
      });
      const tierLabel = nextTier === 'lite-2d' ? '经典 2D' : '极速 3D';
      showToast(
        `检测到实时 3D 负载较高，已自动切换为「${tierLabel}」模式，可在右上角随时调整`,
      );
    },
    [showToast],
  );

  const commitHonor = useCallback((next: ClassHonorProfile) => {
    honorRef.current = next;
    setHonor(next);
    saveHonorProfile(next);
  }, []);

  const handleOpenCatalog = useCallback((tab: 'marinca' | 'levels' = 'marinca') => {
    setCatalogTab(tab);
    setCatalogOpen(true);
  }, []);

  const handleFishArrived = useCallback(
    (species: FishSpecies, nextTankFishIds: string[]) => {
      // 1. Silently advance per-round aquarium depth & biome progression
      const nextPoints = sessionPointsRef.current + species.points;
      sessionPointsRef.current = nextPoints;
      setSessionAquariumPoints(nextPoints);
      setTankFishIds(nextTankFishIds);

      // 2. Permanently record species discovery in Marinca encyclopedia (no intrusive banner)
      const { updated } = recordFishCatalogToHonor(honorRef.current, species);
      honorRef.current = updated;
      setHonor(updated);
    },
    [],
  );

  const handleTankResidentsChange = useCallback((nextTankFishIds: string[]) => {
    setTankFishIds(nextTankFishIds);
  }, []);

  const handleFishFled = useCallback(
    (fledSpecies: FishSpecies[], nextTankFishIds: string[]) => {
      const result = computePointsAfterFlee(sessionPointsRef.current, fledSpecies);
      sessionPointsRef.current = result.nextPoints;
      setSessionAquariumPoints(result.nextPoints);
      setTankFishIds(nextTankFishIds);

      // Immediately interrupt active continuous quiet streak when noise scares fish away
      engineRef.current.interruptStreak();

      // Play gentle reminder sound when fish are scared away (respecting cooldown)
      const cfg = settingsRef.current;
      if (cfg.workMode === 'quiet' && cfg.soundAlertMode !== 'mute') {
        const nowMs = performance.now();
        const cooldownMs = Math.max(1000, (cfg.alertCooldownSeconds || 3) * 1000);
        if (nowMs - lastFleeAlertAtMsRef.current >= cooldownMs) {
          lastFleeAlertAtMsRef.current = nowMs;
          soundNotifierRef.current.playAlert(cfg.soundAlertMode, cfg.alertVolume);
        }
      }
    },
    [],
  );

  const executeResetCatalog = useCallback(() => {
    const resetHonor = resetFishCatalogInHonor(honorRef.current);
    honorRef.current = resetHonor;
    setHonor(resetHonor);
    setConfirmDialog(null);
    showToast('已重置海洋图鉴收集（0/100）');
  }, [showToast]);

  const handleRequestResetCatalog = useCallback(() => {
    setConfirmDialog({
      title: '重置海洋图鉴收集',
      message:
        '确定要清空所有已收集的海洋生物图鉴与来访次数记录吗？重置后图鉴将恢复为 0/100 未收集状态（本局专注计时与积分不受影响）。',
      confirmLabel: '确认重置图鉴',
      danger: true,
      onConfirm: executeResetCatalog,
    });
  }, [executeResetCatalog]);

  useEffect(() => {
    if (!toastText) return;
    const t = window.setTimeout(() => setToastText(null), 4200);
    return () => window.clearTimeout(t);
  }, [toastText]);

  // Sync display mode, performance tier & settings persistence
  useEffect(() => {
    document.documentElement.setAttribute('data-mode', settings.displayMode);
    saveSettings(settings);
    engineRef.current.updateSettings(settings);
    audioMonitorRef.current.setGainOffset(settings.micGainOffset);
    if (settings.soundAlertMode !== 'mute') {
      previousSoundModeRef.current = settings.soundAlertMode;
    }
  }, [settings]);

  useEffect(() => {
    setActiveRenderTier(resolvedRenderTier);
    document.documentElement.setAttribute('data-perf', resolvedRenderTier);
  }, [resolvedRenderTier]);

  // Track browser fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Unlock Web Audio playback on the first user gesture (required by iOS Safari & Chrome)
  useEffect(() => {
    const unlockAudio = () => {
      soundNotifierRef.current.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('touchstart', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('touchstart', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  // Bind native macOS audio stream listener and clean up microphone on unmount
  useEffect(() => {
    const monitor = audioMonitorRef.current;
    const detachListener = monitor.attachNativeSampleListener();
    return () => {
      detachListener();
      monitor.stopMicrophone();
    };
  }, []);

  // Auto-connect microphone on startup ONLY when in Quiet Mode (classroom noise monitoring)
  useEffect(() => {
    if (settingsRef.current.workMode !== 'quiet') return;
    let cancelled = false;
    const tryAutoMic = async () => {
      const bridge = getNativeBridge();
      if (bridge) {
        try {
          const status = await bridge.getMicStatus();
          if (settingsRef.current.workMode !== 'quiet') return;
          if (!cancelled && status !== 'denied') {
            await audioMonitorRef.current.startMicrophone();
            if (!cancelled && settingsRef.current.workMode === 'quiet') {
              const list = await audioMonitorRef.current.listInputDevices();
              setDevices(list);
              setMicActive(true);
              setErrorBanner(null);
            } else if (settingsRef.current.workMode !== 'quiet') {
              audioMonitorRef.current.stopMicrophone();
            }
          } else if (!cancelled && status === 'denied') {
            setErrorBanner(
              bridge.platform === 'ios'
                ? '麦克风权限未开启：请在 iPad/iPhone「设置 → 隐私与安全性 → 麦克风」中允许「蓝洞水族馆」，或直接切换至「专注模式」。'
                : '系统麦克风权限未开启：请在「系统设置 → 隐私与安全性 → 麦克风」中勾选「蓝洞水族馆」，或切换至「专注模式」。',
            );
          }
        } catch (err) {
          if (!cancelled && settingsRef.current.workMode === 'quiet') {
            setErrorBanner(
              err instanceof Error
                ? err.message
                : '无法启动麦克风监测，请检查系统隐私设置或切换至「专注模式」。',
            );
          }
        }
        return;
      }

      if (!navigator.permissions?.query) return;
      try {
        const perm = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (!cancelled && perm.state === 'granted' && settingsRef.current.workMode === 'quiet') {
          await audioMonitorRef.current.startMicrophone();
          if (!cancelled && settingsRef.current.workMode === 'quiet') {
            const list = await audioMonitorRef.current.listInputDevices();
            setDevices(list);
            setMicActive(true);
          }
        }
      } catch {
        // Ignore browsers without microphone permission query support
      }
    };
    void tryAutoMic();
    return () => {
      cancelled = true;
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<QuietSettings>) => {
    if (patch.graphicsQuality !== undefined) {
      setAutoDowngradedTier(null);
    }
    setSettings((prev) => ({ ...prev, ...patch, theme: 'zen-aquarium' }));
  }, []);

  const ensureMicReady = useCallback(
    async (deviceId = selectedDeviceId): Promise<boolean> => {
      const monitor = audioMonitorRef.current;
      try {
        await monitor.startMicrophone(deviceId || undefined);
        const list = await monitor.listInputDevices();
        setDevices(list);
        setMicActive(true);
        setErrorBanner(null);
        return true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : '无法访问麦克风，请检查系统隐私权限或切换至「专注模式」。';
        setErrorBanner(msg);
        setMicActive(false);
        return false;
      }
    },
    [selectedDeviceId],
  );

  const handleToggleRun = useCallback(async () => {
    soundNotifierRef.current.unlock();
    const engine = engineRef.current;
    if (engine.getSnapshot().running) {
      engine.pause();
      setSnapshot(engine.getSnapshot());
      return;
    }

    if (settingsRef.current.workMode === 'quiet') {
      if (!audioMonitorRef.current.isMicActive()) {
        const ok = await ensureMicReady();
        if (!ok) return;
      }
      audioMonitorRef.current.resume();
    }

    engine.start();
    setCelebrationSummary(null);
    setSnapshot(engine.getSnapshot());
  }, [ensureMicReady]);

  const executeResetSession = useCallback(() => {
    engineRef.current.reset(settingsRef.current);
    sessionPointsRef.current = 0;
    setSessionAquariumPoints(0);
    setTankFishIds(null);
    setResetToken((t) => t + 1);
    setArchivedSessionId(null);
    setCelebrationSummary(null);
    setSettingsOpen(false);
    setConfirmDialog(null);
    setSnapshot(engineRef.current.getSnapshot());
    showToast('已重新开始本局（已收集图鉴已保留）');
  }, [showToast]);

  const handleRequestResetSession = useCallback(() => {
    const snap = engineRef.current.getSnapshot();
    const hasData =
      snap.totalSeconds >= 10 || snap.breachCount > 0 || sessionPointsRef.current > 0;
    if (!hasData) {
      executeResetSession();
      return;
    }
    setConfirmDialog({
      title: '重新开始本局专注',
      message:
        '将清空本局专注计时、声浪记录与本局水域进度（已收集的海洋图鉴会完整保留）。确定继续吗？',
      confirmLabel: '确认重开本局',
      danger: false,
      onConfirm: executeResetSession,
    });
  }, [executeResetSession]);

  const handleStartChallenge = useCallback(
    (seconds: number) => {
      const engine = engineRef.current;
      const before = engine.getSnapshot();
      const shouldStartFreshSession = before.challengeCompleted;
      const wasRunning = before.running;

      if (shouldStartFreshSession) {
        engine.reset(settings);
        sessionPointsRef.current = 0;
        setSessionAquariumPoints(0);
        setTankFishIds(null);
        setResetToken((t) => t + 1);
        setArchivedSessionId(null);
        setCelebrationSummary(null);
      }

      engine.updateSettings({ ...settingsRef.current, challengeDurationSeconds: seconds });
      engine.beginChallenge(seconds);
      updateSettings({ challengeDurationSeconds: seconds });

      if (shouldStartFreshSession && wasRunning) {
        engine.start();
      }
      setSnapshot(engine.getSnapshot());

      if (seconds > 0) {
        showToast(`已设为 ${Math.round(seconds / 60)} 分钟倒计时`);
      } else {
        showToast('已切换为自由正计时');
      }
    },
    [settings, showToast, updateSettings],
  );

  const handleCelebrationNewRound = useCallback(() => {
    const engine = engineRef.current;
    const duration = settings.challengeDurationSeconds;
    engine.reset(settings);
    engine.beginChallenge(duration);
    engine.start();
    sessionPointsRef.current = 0;
    setSessionAquariumPoints(0);
    setTankFishIds(null);
    setResetToken((t) => t + 1);
    setArchivedSessionId(null);
    setCelebrationSummary(null);
    setSnapshot(engine.getSnapshot());
    showToast('新一轮潜行开始');
  }, [settings, showToast]);

  const handleSwitchWorkMode = useCallback(
    async (mode: AppWorkMode) => {
      if (mode === settingsRef.current.workMode) return;
      const nextSettings: QuietSettings = {
        ...settingsRef.current,
        workMode: mode,
        theme: 'zen-aquarium',
      };
      settingsRef.current = nextSettings;
      setSettings(nextSettings);
      engineRef.current.updateSettings(nextSettings);

      if (mode === 'focus') {
        audioMonitorRef.current.stopMicrophone();
        setMicActive(false);
        setErrorBanner(null);
        setCalibrationOpen(false);
        setSnapshot(engineRef.current.getSnapshot());
        showToast('已切换至专注模式');
      } else {
        const ok = await ensureMicReady();
        if (ok) {
          showToast('已切换至安静模式（实时噪音监测中）');
        }
      }
    },
    [ensureMicReady, showToast],
  );

  const handleChangeDevice = useCallback(
    async (deviceId: string) => {
      setSelectedDeviceId(deviceId);
      if (settingsRef.current.workMode === 'quiet') {
        await ensureMicReady(deviceId);
      }
    },
    [ensureMicReady],
  );

  const handleToggleMute = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      soundAlertMode:
        prev.soundAlertMode === 'mute' ? previousSoundModeRef.current : 'mute',
    }));
  }, []);

  const handleOpenCalibration = useCallback(async () => {
    if (settingsRef.current.workMode !== 'quiet') return;
    if (!audioMonitorRef.current.isMicActive()) {
      const ok = await ensureMicReady();
      if (!ok) return;
    }
    audioMonitorRef.current.resume();
    setCalibrationOpen(true);
  }, [ensureMicReady]);

  const handleOpenReport = useCallback(() => {
    const summary = engineRef.current.buildSummary();
    setReportSummary(summary);
    setReportOpen(true);
  }, []);

  const handleArchiveSession = useCallback(
    (summary: SessionSummary) => {
      const latest =
        engineRef.current.getSessionId() === summary.id
          ? engineRef.current.buildSummary()
          : summary;
      const updated = appendSessionToHonor(
        honorRef.current,
        latest,
        honorRef.current.unlockedFishIds,
      );
      commitHonor(updated);
      setArchivedSessionId(latest.id);
      setReportSummary((prev) => (prev?.id === latest.id ? latest : prev));
      showToast('本轮专注记录已归档');
    },
    [commitHonor, showToast],
  );

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  }, []);

  // Main 100ms sampling & state machine loop
  useEffect(() => {
    let lastTick = performance.now();
    let lastAutoSaveSec = 0;
    let lastMenuBarSyncMs = 0;
    let prevInstantDb = 36;

    const interval = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.5, Math.max(0.02, (now - lastTick) / 1000));
      lastTick = now;

      const isFocus = settingsRef.current.workMode === 'focus';
      let outcome;

      if (isFocus) {
        outcome = engineRef.current.step(
          settingsRef.current.baselineDb,
          dt,
          Date.now(),
          { ignoreNoise: true },
        );
        setSnapshot(outcome.snapshot);
      } else {
        const reading = audioMonitorRef.current.sample(now);
        setBands(reading.bands);
        setTelemetry(reading.telemetry);

        const isAudioLive = audioMonitorRef.current.isMicActive();

        if (isAudioLive) {
          const instantDb = Number(reading.rawDb.toFixed(1));
          const dbAttackRate = (instantDb - prevInstantDb) / dt;
          prevInstantDb = instantDb;
          setLiveRawDb(instantDb);
          setLiveTrace((prev) => {
            const next = [...prev, instantDb];
            return next.length > 140 ? next.slice(next.length - 140) : next;
          });
          setClassification(
            classifyAcousticSignature({
              rawDb: instantDb,
              baselineDb: settingsRef.current.baselineDb,
              warningDb: settingsRef.current.warningDb,
              breachDb: settingsRef.current.breachDb,
              dbAttackRate,
              telemetry: reading.telemetry,
            }),
          );
        }

        // Use peak-captured real-time dB (instant attack, gentle release) so noisy speech is NEVER counted as quiet time
        const effectiveDb = isAudioLive
          ? Math.max(reading.rawDb, reading.smoothedDb)
          : settingsRef.current.baselineDb;
        outcome = engineRef.current.step(effectiveDb, dt, Date.now());
        setSnapshot(outcome.snapshot);

        const bridge = getNativeBridge();
        if (bridge?.updateMenuBar && now - lastMenuBarSyncMs >= 240) {
          lastMenuBarSyncMs = now;
          const barDb = isAudioLive ? reading.rawDb : outcome.snapshot.currentDb;
          const liveStatus =
            barDb >= settingsRef.current.breachDb
              ? 'breach'
              : barDb >= settingsRef.current.warningDb
                ? 'warning'
                : 'quiet';
          void bridge.updateMenuBar(barDb, liveStatus, isAudioLive).catch(() => {});
        }
      }

      if (outcome.justCompletedChallenge) {
        const summary = engineRef.current.buildSummary();
        setCelebrationSummary(summary);
        const updatedHonor = appendSessionToHonor(
          honorRef.current,
          summary,
          honorRef.current.unlockedFishIds,
        );
        commitHonor(updatedHonor);
        setArchivedSessionId(summary.id);

        // Serene underwater singing-bowl completion bell (and quiet background OS notification if granted)
        soundNotifierRef.current.playCompletionBell(settingsRef.current.alertVolume);
        if (
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted' &&
          document.hidden
        ) {
          try {
            const label = settingsRef.current.workMode === 'focus' ? '蓝洞专注已完成' : '安静监测目标已完成';
            new Notification(label, {
              body: `本轮持续 ${formatDuration(summary.totalSeconds)}，深海静待下一潜。`,
            });
          } catch {
            // Ignore restricted Notification constructors on mobile Safari
          }
        }
      }

      const totalSec = outcome.snapshot.totalSeconds;
      if (totalSec < lastAutoSaveSec) {
        lastAutoSaveSec = 0;
      }
      if (outcome.snapshot.running && totalSec >= 30 && totalSec - lastAutoSaveSec >= 30) {
        lastAutoSaveSec = totalSec;
        const checkpoint = engineRef.current.buildSummary();
        const checkpointHonor = appendSessionToHonor(
          honorRef.current,
          checkpoint,
          honorRef.current.unlockedFishIds,
        );
        commitHonor(checkpointHonor);
        setArchivedSessionId(checkpoint.id);
      }
    }, 100);

    return () => window.clearInterval(interval);
  }, [commitHonor]);

  // Keep browser tab title synced with live countdown/elapsed clock while running
  const tabClockSeconds =
    snapshot.challengeRemainingSeconds !== null
      ? Math.max(0, Math.ceil(snapshot.challengeRemainingSeconds))
      : Math.floor(snapshot.totalSeconds);
  useEffect(() => {
    const baseTitle = '蓝洞水族馆 · 禅意深海专注';
    if (snapshot.challengeCompleted) {
      document.title = `已完成 · 蓝洞水族馆`;
    } else if (snapshot.running) {
      document.title = `${formatDuration(tabClockSeconds)} · 蓝洞水族馆`;
    } else {
      document.title = baseTitle;
    }
    return () => {
      document.title = baseTitle;
    };
  }, [snapshot.running, snapshot.challengeCompleted, tabClockSeconds]);

  // Keep phone/tablet/projection display awake via Screen Wake Lock API while focusing or monitoring
  useEffect(() => {
    if (!snapshot.running) return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock?.request) return;

    let released = false;
    let sentinel: { release: () => Promise<void> } | null = null;

    const acquire = async () => {
      if (released || document.hidden) return;
      try {
        sentinel = await nav.wakeLock!.request('screen');
        if (released) {
          await sentinel.release().catch(() => {});
          sentinel = null;
        }
      } catch {
        // Ignore if battery saver or browser policy declines wake lock
      }
    };

    void acquire();
    const onVisChange = () => {
      if (!document.hidden && !released) {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);

    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVisChange);
      if (sentinel) {
        void sentinel.release().catch(() => {});
        sentinel = null;
      }
    };
  }, [snapshot.running]);

  const handleExportArchive = useCallback(() => {
    try {
      const payload = exportArchivePayload(settingsRef.current, honorRef.current);
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `blue-hole-archive-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('已导出海洋档案备份（含百鱼图鉴与历史记录）');
    } catch {
      showToast('导出海洋档案失败，请重试');
    }
  }, [showToast]);

  const handleImportArchive = useCallback(
    (rawJson: string) => {
      const parsed = parseArchivePayload(rawJson);
      if (!parsed) {
        showToast('档案格式无效，请选择蓝洞水族馆导出的 JSON 文件');
        return;
      }
      commitHonor(parsed.honor);
      if (parsed.settingsPatch) {
        updateSettings(parsed.settingsPatch);
      }
      setSettingsOpen(false);
      showToast(
        `已恢复海洋档案（已收集 ${parsed.honor.unlockedFishIds.length}/100 种生物）`,
      );
    },
    [commitHonor, showToast, updateSettings],
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.key === 'Escape') {
        if (confirmDialog) setConfirmDialog(null);
        else if (selectedFish) setSelectedFish(null);
        else if (calibrationOpen) setCalibrationOpen(false);
        else if (reportOpen) setReportOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (catalogOpen) setCatalogOpen(false);
        else if (celebrationSummary) setCelebrationSummary(null);
        else if (isFullscreen && !document.fullscreenElement) setIsFullscreen(false);
        return;
      }
      if (
        confirmDialog ||
        selectedFish ||
        calibrationOpen ||
        reportOpen ||
        settingsOpen ||
        catalogOpen ||
        Boolean(celebrationSummary)
      ) {
        return;
      }

      if (e.code === 'Space') {
        if (tag === 'BUTTON') return;
        e.preventDefault();
        void handleToggleRun();
      } else if (e.key === 'b' || e.key === 'B') {
        handleOpenCatalog('marinca');
      } else if ((e.key === 'w' || e.key === 'W') && settingsRef.current.workMode === 'quiet') {
        updateSettings({ showLiveWave: !settingsRef.current.showLiveWave });
      } else if ((e.key === 'm' || e.key === 'M') && settingsRef.current.workMode === 'quiet') {
        handleToggleMute();
      } else if ((e.key === 'c' || e.key === 'C') && settingsRef.current.workMode === 'quiet') {
        void handleOpenCalibration();
      } else if (e.key === 'r' || e.key === 'R') {
        handleOpenReport();
      } else if (e.key === 'f' || e.key === 'F') {
        void handleToggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleToggleRun,
    handleOpenCatalog,
    handleToggleMute,
    handleOpenCalibration,
    handleOpenReport,
    handleToggleFullscreen,
    updateSettings,
    isFullscreen,
    confirmDialog,
    selectedFish,
    calibrationOpen,
    reportOpen,
    settingsOpen,
    catalogOpen,
    celebrationSummary,
  ]);

  const isFocusMode = workMode === 'focus';
  const shellStatus = isFocusMode ? (snapshot.running ? 'quiet' : 'idle') : snapshot.status;
  const hasVisibleLiveWave = !isFocusMode && !isFullscreen && settings.showLiveWave;
  const tankPaused = catalogOpen || Boolean(selectedFish);

  const hasOpenOverlay =
    hudMenuOpen ||
    calibrationOpen ||
    reportOpen ||
    settingsOpen ||
    catalogOpen ||
    Boolean(selectedFish) ||
    Boolean(celebrationSummary) ||
    Boolean(confirmDialog) ||
    Boolean(errorBanner);
  const isQuietAlert =
    !isFocusMode &&
    (snapshot.status === 'breach' ||
      snapshot.status === 'grace-buffer' ||
      snapshot.status === 'warning');
  const canZenAutoFade = snapshot.running && !isFullscreen && !hasOpenOverlay && !isQuietAlert;

  // Automatically fade top Zen pill into a whisper-soft frameless clock after 3.5s of idle focus
  useEffect(() => {
    if (!canZenAutoFade) {
      setZenIdle(false);
      return;
    }

    let idleTimerId = window.setTimeout(() => {
      setZenIdle(true);
    }, 3500);

    const wakeAndRearm = () => {
      setZenIdle(false);
      window.clearTimeout(idleTimerId);
      idleTimerId = window.setTimeout(() => {
        setZenIdle(true);
      }, 3500);
    };

    window.addEventListener('pointermove', wakeAndRearm, { passive: true });
    window.addEventListener('pointerdown', wakeAndRearm, { passive: true });
    window.addEventListener('keydown', wakeAndRearm, { passive: true });
    window.addEventListener('touchstart', wakeAndRearm, { passive: true });

    return () => {
      window.clearTimeout(idleTimerId);
      window.removeEventListener('pointermove', wakeAndRearm);
      window.removeEventListener('pointerdown', wakeAndRearm);
      window.removeEventListener('keydown', wakeAndRearm);
      window.removeEventListener('touchstart', wakeAndRearm);
    };
  }, [canZenAutoFade]);

  return (
    <div
      className={`app-shell mode-${workMode} status-${shellStatus} ${
        hasVisibleLiveWave ? 'has-live-wave' : ''
      } ${zenIdle ? 'is-zen-idle' : ''}`}
      data-perf={resolvedRenderTier}
    >
      {!isFullscreen && (
        <ControlBar
          snapshot={snapshot}
          workMode={workMode}
          micActive={micActive}
          liveDb={micActive ? liveRawDb : snapshot.currentDb}
          settings={settings}
          resolvedRenderTier={resolvedRenderTier}
          levelProgress={levelProgress}
          catalogCount={honor.unlockedFishIds.length}
          zenIdle={zenIdle}
          onMenuOpenChange={setHudMenuOpen}
          onSwitchWorkMode={(mode) => void handleSwitchWorkMode(mode)}
          onToggleRun={() => void handleToggleRun()}
          onStartChallenge={handleStartChallenge}
          onResetSession={handleRequestResetSession}
          onToggleMute={handleToggleMute}
          onToggleLiveWave={() =>
            updateSettings({ showLiveWave: !settings.showLiveWave })
          }
          onOpenCalibration={() => void handleOpenCalibration()}
          onOpenCatalog={handleOpenCatalog}
          onOpenReport={handleOpenReport}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleDisplayMode={() =>
            updateSettings({
              displayMode: settings.displayMode === 'dark' ? 'light' : 'dark',
            })
          }
          onChangeGraphicsQuality={(graphicsQuality) => updateSettings({ graphicsQuality })}
          onToggleAmbientSound={() => {
            const next = !settings.ambientSoundEnabled;
            updateSettings({ ambientSoundEnabled: next });
            if (next) {
              showToast(
                !isFocusMode && micActive
                  ? '已开启深海白噪音（安静模式收音中暂防干扰，切至专注模式即可聆听）'
                  : '已开启深海白噪音声景（水流与礁石微气泡）',
              );
            } else {
              showToast('已关闭深海白噪音声景');
            }
          }}
          onToggleFullscreen={() => void handleToggleFullscreen()}
          onRequestMic={() => {
            void ensureMicReady().then((ok) => {
              if (ok) showToast('麦克风已连接，可以开始教室安静监测');
            });
          }}
        />
      )}

      {isFullscreen && (
        <button
          type="button"
          className="btn fullscreen-exit-btn"
          onClick={() => void handleToggleFullscreen()}
          title="退出全屏 (F)"
        >
          <Minimize2 size={15} />
          <span>退出全屏 (F)</span>
        </button>
      )}

      {/* Microphone Error Banner (Quiet Mode only) with 1-click Focus Mode Switch */}
      {!isFocusMode && errorBanner && (
        <div className="mic-error-banner glass-panel" role="alert">
          <span className="mic-error-text">{errorBanner}</span>
          <div className="mic-error-actions">
            <button
              type="button"
              className="btn btn-primary mic-error-switch-btn"
              onClick={() => {
                void handleSwitchWorkMode('focus').then(() => {
                  engineRef.current.start();
                  setSnapshot(engineRef.current.getSnapshot());
                });
              }}
            >
              切换至专注模式
            </button>
            <button
              type="button"
              className="btn icon-btn mic-error-close-btn"
              onClick={() => setErrorBanner(null)}
              aria-label="关闭提示"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Toast */}
      {toastText && (
        <div className="toast-banner">
          <Sparkles size={16} />
          <span>{toastText}</span>
        </div>
      )}

      {/* Center Aquarium Stage */}
      <main className="main-stage">
        <div className="stage-content">
          <ZenAquariumTheme
            workMode={workMode}
            snapshot={snapshot}
            settings={settings}
            honor={honor}
            levelProgress={levelProgress}
            sessionAquariumPoints={sessionAquariumPoints}
            resetToken={resetToken}
            scareToken={scareToken}
            bands={bands}
            audioLive={!isFocusMode && micActive}
            liveRawDb={liveRawDb}
            telemetry={telemetry}
            classification={classification}
            renderTier={resolvedRenderTier}
            paused={tankPaused}
            onAutoDowngrade={handleAutoDowngrade}
            onUpdateSettings={updateSettings}
            onFishArrived={handleFishArrived}
            onFishFled={handleFishFled}
            onSelectFish={setSelectedFish}
            onTankResidentsChange={handleTankResidentsChange}
            onOpenAquariumCatalog={handleOpenCatalog}
          />
        </div>

        {!isFocusMode && snapshot.running && snapshot.status === 'grace-buffer' && (
          <GraceShield
            remainingSeconds={snapshot.graceRemainingSeconds}
            graceSeconds={settings.graceSeconds}
          />
        )}
      </main>

      <LazyModalBoundary
        resetKey={`${calibrationOpen}-${reportOpen}-${catalogOpen}-${selectedFish?.id ?? ''}-${settingsOpen}-${Boolean(celebrationSummary)}-${settings.showLiveWave}`}
        onError={() => {
          setCalibrationOpen(false);
          setReportOpen(false);
          setCatalogOpen(false);
          setSelectedFish(null);
          setSettingsOpen(false);
          setCelebrationSummary(null);
          showToast('面板模块加载失败，请检查网络或刷新重试');
        }}
      >
        <Suspense fallback={null}>
          {!isFocusMode && !isFullscreen && settings.showLiveWave && (
            <LiveWaveStrip
              waveHistory={snapshot.waveHistory}
              liveTrace={liveTrace}
              bands={bands}
              telemetry={telemetry}
              classification={classification}
              audioActive={micActive}
              currentDb={micActive ? liveRawDb : snapshot.currentDb}
              settings={settings}
              visible={settings.showLiveWave}
              onToggleVisible={() =>
                updateSettings({ showLiveWave: !settings.showLiveWave })
              }
              onOpenCalibration={() => void handleOpenCalibration()}
            />
          )}

          {/* Lazy-loaded Modals & Drawers */}
          {!isFocusMode && calibrationOpen && (
            <CalibrationModal
              open
              audioMonitor={audioMonitorRef.current}
              settings={settings}
              onApply={(patch) => {
                updateSettings(patch);
                showToast('已更新环境底噪与监测阈值');
              }}
              onClose={() => setCalibrationOpen(false)}
            />
          )}

          {reportOpen && (
            <SessionReportModal
              open
              summary={reportSummary}
              settings={settings}
              honor={honor}
              alreadyArchived={
                Boolean(reportSummary && archivedSessionId === reportSummary.id)
              }
              onArchiveSession={handleArchiveSession}
              onClose={() => setReportOpen(false)}
            />
          )}

          {catalogOpen && (
            <AquariumCatalogModal
              open
              initialTab={catalogTab}
              unlockedFishIds={honor.unlockedFishIds}
              fishCatchCounts={honor.fishCatchCounts}
              tankFishIds={tankFishIds}
              levelProgress={levelProgress}
              renderTier={resolvedRenderTier}
              onSelectFish={setSelectedFish}
              onResetTank={handleRequestResetCatalog}
              onClose={() => setCatalogOpen(false)}
            />
          )}

          {selectedFish && (
            <FishBioModal
              species={selectedFish}
              catchCount={honor.fishCatchCounts[selectedFish.id] ?? 0}
              renderTier={resolvedRenderTier}
              onClose={() => setSelectedFish(null)}
            />
          )}

          {settingsOpen && (
            <SettingsDrawer
              open
              settings={settings}
              resolvedRenderTier={resolvedRenderTier}
              workMode={workMode}
              devices={devices}
              selectedDeviceId={selectedDeviceId}
              onChangeDevice={(id) => void handleChangeDevice(id)}
              onSwitchWorkMode={(m) => void handleSwitchWorkMode(m)}
              onUpdateSettings={updateSettings}
              onPreviewSound={(mode) => {
                soundNotifierRef.current.unlock();
                soundNotifierRef.current.playAlert(mode, settings.alertVolume);
              }}
              onTestScare={() => {
                soundNotifierRef.current.unlock();
                lastFleeAlertAtMsRef.current = -Infinity;
                setScareToken((t) => t + 1);
              }}
              onExportArchive={handleExportArchive}
              onImportArchive={handleImportArchive}
              onResetSession={handleRequestResetSession}
              onResetAquarium={handleRequestResetCatalog}
              onClose={() => setSettingsOpen(false)}
            />
          )}

          {celebrationSummary && (
            <CelebrationModal
              summary={celebrationSummary}
              onViewReport={() => {
                setCelebrationSummary(null);
                handleOpenReport();
              }}
              onNewRound={handleCelebrationNewRound}
              onClose={() => setCelebrationSummary(null)}
            />
          )}
        </Suspense>
      </LazyModalBoundary>

      <ConfirmModal
        open={Boolean(confirmDialog)}
        title={confirmDialog?.title ?? ''}
        message={confirmDialog?.message ?? ''}
        confirmLabel={confirmDialog?.confirmLabel}
        danger={confirmDialog?.danger}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />
    </div>
  );
}

export default App;
