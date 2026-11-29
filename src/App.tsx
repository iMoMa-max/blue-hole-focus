import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minimize2, Sparkles, X } from 'lucide-react';
import {
  AudioInputDevice,
  AudioMonitor,
  AudioSourceMode,
} from './audio/AudioMonitor';
import { SoundNotifier } from './audio/SoundNotifier';
import { AquariumCatalogModal } from './components/AquariumCatalogModal';
import { CalibrationModal } from './components/CalibrationModal';
import { CelebrationModal } from './components/CelebrationModal';
import { ChallengePanel } from './components/ChallengePanel';
import { ControlBar } from './components/ControlBar';
import { GraceShield } from './components/GraceShield';
import { LiveWaveStrip } from './components/LiveWaveStrip';
import { SessionReportModal } from './components/SessionReportModal';
import { SettingsDrawer } from './components/SettingsDrawer';
import { ZenAquariumTheme } from './components/themes/ZenAquariumTheme';
import {
  AcousticClassification,
  AcousticTelemetry,
  classifyAcousticSignature,
  createIdleTelemetry,
} from './core/acoustics';
import {
  FISH_RARITY_META,
  FishSpecies,
  getAquariumLevelProgress,
  getLevelConfig,
} from './core/aquarium';
import { getNativeBridge } from './core/nativeBridge';
import { QuietEngine } from './core/QuietEngine';
import {
  appendSessionToHonor,
  loadHonorProfile,
  loadSettings,
  recordFishArrivalToHonor,
  resetAquariumProgressInHonor,
  saveHonorProfile,
  saveSettings,
  updateTankFishIdsInHonor,
} from './core/storage';
import {
  ClassHonorProfile,
  EngineSnapshot,
  QuietSettings,
  SessionSummary,
  SoundAlertMode,
} from './core/types';

export function App(): React.ReactElement {
  const [settings, setSettings] = useState<QuietSettings>(() => loadSettings());
  const [honor, setHonor] = useState<ClassHonorProfile>(() => loadHonorProfile());
  const [sessionAquariumPoints, setSessionAquariumPoints] = useState(0);
  const [resetToken, setResetToken] = useState(0);

  const [engine] = useState(() => new QuietEngine(settings));
  const [audioMonitor] = useState(() => new AudioMonitor());
  const [soundNotifier] = useState(() => new SoundNotifier());
  const engineRef = useRef<QuietEngine>(engine);
  const audioMonitorRef = useRef<AudioMonitor>(audioMonitor);
  const soundNotifierRef = useRef<SoundNotifier>(soundNotifier);
  const previousSoundModeRef = useRef<Exclude<SoundAlertMode, 'mute'>>('chime');
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const honorRef = useRef(honor);
  honorRef.current = honor;

  const levelProgress = useMemo(
    () => getAquariumLevelProgress(honor.aquariumPoints),
    [honor.aquariumPoints],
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
  const [audioMode, setAudioMode] = useState<AudioSourceMode>('mic');
  const [micActive, setMicActive] = useState(false);
  const [devices, setDevices] = useState<AudioInputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [demoDb, setDemoDb] = useState(36);

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);
  const [celebrationSummary, setCelebrationSummary] = useState<SessionSummary | null>(null);

  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportSummary, setReportSummary] = useState<SessionSummary | null>(null);
  const [archivedSessionId, setArchivedSessionId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogTab, setCatalogTab] = useState<'marinca' | 'levels'>('marinca');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
  }, []);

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
      const outcome = recordFishArrivalToHonor(
        honorRef.current,
        species,
        nextTankFishIds,
      );
      honorRef.current = outcome.updated;
      setHonor(outcome.updated);
      setSessionAquariumPoints((prev) => prev + species.points);

      const rarityLabel = FISH_RARITY_META[species.rarity].label;
      if (outcome.leveledUp) {
        const lvlCfg = getLevelConfig(outcome.newLevel);
        showToast(
          `蓝洞水族馆自动升级！Lv.${lvlCfg.level} ${lvlCfg.name}（${lvlCfg.depthLabel}）— 稀有鱼概率大幅提升！`,
        );
      } else if (outcome.isNewSpecies) {
        showToast(
          `蓝洞图鉴新发现 [${rarityLabel}]「${species.name}」(+${species.points} 积分)！`,
        );
      } else if (species.rarity === '史诗' || species.rarity === '传说') {
        showToast(
          `${rarityLabel}来访！「${species.name}」加入蓝洞 (+${species.points} 积分)！`,
        );
      }
    },
    [showToast],
  );

  const handleTankResidentsChange = useCallback((nextTankFishIds: string[]) => {
    const updated = updateTankFishIdsInHonor(honorRef.current, nextTankFishIds);
    honorRef.current = updated;
    setHonor(updated);
  }, []);

  const handleResetAquarium = useCallback(() => {
    if (
      !window.confirm(
        '确定要重置蓝洞水族馆吗？当前等级、累计鱼群积分与海洋图鉴将恢复至 Lv.1 初始状态。',
      )
    ) {
      return;
    }
    const resetHonor = resetAquariumProgressInHonor(honorRef.current);
    honorRef.current = resetHonor;
    setHonor(resetHonor);
    setSessionAquariumPoints(0);
    setResetToken((t) => t + 1);
    setCatalogOpen(false);
    setSettingsOpen(false);
    showToast('已重置蓝洞水族馆至 Lv.1 浅海珊瑚带');
  }, [showToast]);

  useEffect(() => {
    if (!toastText) return;
    const t = window.setTimeout(() => setToastText(null), 4200);
    return () => window.clearTimeout(t);
  }, [toastText]);

  // Sync display mode & settings persistence
  useEffect(() => {
    document.documentElement.setAttribute('data-mode', settings.displayMode);
    saveSettings(settings);
    engineRef.current.updateSettings(settings);
    audioMonitorRef.current.setGainOffset(settings.micGainOffset);
    if (settings.soundAlertMode !== 'mute') {
      previousSoundModeRef.current = settings.soundAlertMode;
    }
  }, [settings]);

  // Track browser fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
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

  // Auto-connect microphone if browser or native Mac permission was already granted
  useEffect(() => {
    let cancelled = false;
    const tryAutoMic = async () => {
      const bridge = getNativeBridge();
      if (bridge) {
        try {
          const status = await bridge.getMicStatus();
          if (!cancelled && status !== 'denied') {
            await audioMonitorRef.current.startMicrophone();
            if (!cancelled) {
              const list = await audioMonitorRef.current.listInputDevices();
              setDevices(list);
              setAudioMode('mic');
              setMicActive(true);
              setErrorBanner(null);
            }
          } else if (!cancelled && status === 'denied') {
            setErrorBanner(
              '系统麦克风权限未开启：请在 macOS「系统设置 → 隐私与安全性 → 麦克风」中勾选「蓝洞水族馆」后重试。',
            );
          }
        } catch (err) {
          if (!cancelled) {
            setErrorBanner(
              err instanceof Error
                ? err.message
                : '无法启动 Mac 原生麦克风，请检查系统隐私设置。',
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
        if (!cancelled && perm.state === 'granted') {
          await audioMonitorRef.current.startMicrophone();
          if (!cancelled) {
            const list = await audioMonitorRef.current.listInputDevices();
            setDevices(list);
            setAudioMode('mic');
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
    setSettings((prev) => ({ ...prev, ...patch, theme: 'zen-aquarium' }));
  }, []);

  const ensureAudioReady = useCallback(
    async (targetMode: AudioSourceMode, deviceId = selectedDeviceId): Promise<boolean> => {
      const monitor = audioMonitorRef.current;
      if (targetMode === 'demo') {
        monitor.stopMicrophone();
        monitor.setMode('demo');
        setAudioMode('demo');
        setMicActive(false);
        setErrorBanner(null);
        return true;
      }

      try {
        await monitor.startMicrophone(deviceId || undefined);
        const list = await monitor.listInputDevices();
        setDevices(list);
        setAudioMode('mic');
        setMicActive(true);
        setErrorBanner(null);
        return true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : '无法访问麦克风，请检查浏览器权限或切换为模拟演示模式。';
        setErrorBanner(msg);
        setMicActive(false);
        return false;
      }
    },
    [selectedDeviceId],
  );

  const handleToggleRun = useCallback(async () => {
    const engine = engineRef.current;
    if (engine.getSnapshot().running) {
      engine.pause();
      setSnapshot(engine.getSnapshot());
      return;
    }

    if (audioMode === 'mic' && !audioMonitorRef.current.isMicActive()) {
      const ok = await ensureAudioReady('mic');
      if (!ok) return;
    }
    audioMonitorRef.current.resume();

    engine.start();
    setCelebrationSummary(null);
    setSnapshot(engine.getSnapshot());
  }, [audioMode, ensureAudioReady]);

  const handleResetSession = useCallback(() => {
    const snap = engineRef.current.getSnapshot();
    const hasData = snap.totalSeconds >= 30 || snap.breachCount > 0;
    if (
      hasData &&
      !window.confirm('将清空本轮专注计时与声浪记录。水族馆等级、积分与鱼群会完整保留，确定继续吗？')
    ) {
      return;
    }
    engineRef.current.reset(settings);
    setSessionAquariumPoints(0);
    setArchivedSessionId(null);
    setCelebrationSummary(null);
    setSettingsOpen(false);
    setSnapshot(engineRef.current.getSnapshot());
    showToast('已开启新一轮蓝洞专注，点击「开始下潜」继续');
  }, [settings, showToast]);

  const handleStartChallenge = useCallback(
    (seconds: number) => {
      const engine = engineRef.current;
      const before = engine.getSnapshot();
      const shouldStartFreshSession = before.challengeCompleted;
      const wasRunning = before.running;

      if (shouldStartFreshSession) {
        engine.reset(settings);
        setSessionAquariumPoints(0);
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
        showToast(`新一轮 ${Math.round(seconds / 60)} 分钟蓝洞专注目标已就绪`);
      } else {
        showToast('已切换为自由正计时潜行模式');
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
    setSessionAquariumPoints(0);
    setArchivedSessionId(null);
    setCelebrationSummary(null);
    setSnapshot(engine.getSnapshot());
    showToast('新一轮蓝洞下潜开始，计时已归零');
  }, [settings, showToast]);

  const handleSwitchAudioMode = useCallback(
    async (mode: AudioSourceMode) => {
      if (mode === 'demo') {
        await ensureAudioReady('demo');
        showToast('已切换至无麦克风演示模式，可拖动底部滑块测试声压与吓鱼效果');
      } else {
        const ok = await ensureAudioReady('mic');
        if (ok) showToast('已连接实时麦克风监测');
      }
    },
    [ensureAudioReady, showToast],
  );

  const handleChangeDevice = useCallback(
    async (deviceId: string) => {
      setSelectedDeviceId(deviceId);
      if (audioMode === 'mic') {
        await ensureAudioReady('mic', deviceId);
      }
    },
    [audioMode, ensureAudioReady],
  );

  const handleToggleMute = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      soundAlertMode:
        prev.soundAlertMode === 'mute' ? previousSoundModeRef.current : 'mute',
    }));
  }, []);

  const handleOpenCalibration = useCallback(async () => {
    if (audioMode === 'mic' && !audioMonitorRef.current.isMicActive()) {
      const ok = await ensureAudioReady('mic');
      if (!ok) return;
    }
    audioMonitorRef.current.resume();
    setCalibrationOpen(true);
  }, [audioMode, ensureAudioReady]);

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

      const reading = audioMonitorRef.current.sample(now);
      setBands(reading.bands);
      setTelemetry(reading.telemetry);

      const isAudioLive =
        audioMonitorRef.current.isMicActive() || audioMonitorRef.current.getMode() === 'demo';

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

      const outcome = engineRef.current.step(reading.smoothedDb, dt, Date.now());
      setSnapshot(outcome.snapshot);

      // Sync macOS top Menu Bar live decibel HUD at ~4 Hz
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

      if (outcome.shouldPlayAlert) {
        soundNotifierRef.current.playAlert(
          settingsRef.current.soundAlertMode,
          settingsRef.current.alertVolume,
        );
      }

      // Challenge completed: celebrate silently and archive this session once.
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
      }

      // Periodically checkpoint the live session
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
        if (calibrationOpen) setCalibrationOpen(false);
        else if (reportOpen) setReportOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (catalogOpen) setCatalogOpen(false);
        else if (celebrationSummary) setCelebrationSummary(null);
        else if (isFullscreen && !document.fullscreenElement) setIsFullscreen(false);
        return;
      }
      if (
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
      } else if (e.key === 'm' || e.key === 'M') {
        handleToggleMute();
      } else if (e.key === 'c' || e.key === 'C') {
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
    isFullscreen,
    calibrationOpen,
    reportOpen,
    settingsOpen,
    catalogOpen,
    celebrationSummary,
  ]);

  return (
    <div className={`app-shell status-${snapshot.status}`}>
      {!isFullscreen && (
        <ControlBar
          running={snapshot.running}
          audioMode={audioMode}
          micActive={micActive}
          settings={settings}
          levelProgress={levelProgress}
          onToggleRun={() => void handleToggleRun()}
          onToggleMute={handleToggleMute}
          onOpenCalibration={() => void handleOpenCalibration()}
          onOpenCatalog={handleOpenCatalog}
          onOpenReport={handleOpenReport}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleDisplayMode={() =>
            updateSettings({
              displayMode: settings.displayMode === 'dark' ? 'light' : 'dark',
            })
          }
          onToggleFullscreen={() => void handleToggleFullscreen()}
          onRequestMic={() => {
            void ensureAudioReady('mic').then((ok) => {
              if (ok) showToast('麦克风已连接，可以开始蓝洞专注');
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

      {/* Microphone Error Banner with 1-click Demo Fallback */}
      {errorBanner && (
        <div
          style={{
            zIndex: 25,
            background: 'rgba(239, 68, 68, 0.16)',
            borderBottom: '1px solid rgba(239, 68, 68, 0.42)',
            padding: '10px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            fontSize: '13px',
          }}
        >
          <span>{errorBanner}</span>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                void handleSwitchAudioMode('demo').then(() => {
                  engineRef.current.start();
                  setSnapshot(engineRef.current.getSnapshot());
                });
              }}
              style={{ padding: '5px 11px', fontSize: '12px' }}
            >
              改用无麦克风演示模式
            </button>
            <button
              type="button"
              className="btn icon-btn"
              onClick={() => setErrorBanner(null)}
              style={{ width: '28px', height: '28px' }}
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
            snapshot={snapshot}
            settings={settings}
            honor={honor}
            levelProgress={levelProgress}
            sessionAquariumPoints={sessionAquariumPoints}
            resetToken={resetToken}
            bands={bands}
            audioLive={micActive || audioMode === 'demo'}
            liveRawDb={liveRawDb}
            telemetry={telemetry}
            classification={classification}
            onUpdateSettings={updateSettings}
            onFishArrived={handleFishArrived}
            onTankResidentsChange={handleTankResidentsChange}
            onOpenAquariumCatalog={handleOpenCatalog}
          />
        </div>

        {snapshot.running && snapshot.status === 'grace-buffer' && (
          <GraceShield
            remainingSeconds={snapshot.graceRemainingSeconds}
            graceSeconds={settings.graceSeconds}
          />
        )}
      </main>

      {!isFullscreen && (
        <LiveWaveStrip
          waveHistory={snapshot.waveHistory}
          liveTrace={liveTrace}
          bands={bands}
          telemetry={telemetry}
          classification={classification}
          audioActive={micActive || audioMode === 'demo'}
          currentDb={micActive || audioMode === 'demo' ? liveRawDb : snapshot.currentDb}
          settings={settings}
          visible={settings.showLiveWave}
          onToggleVisible={() =>
            updateSettings({ showLiveWave: !settings.showLiveWave })
          }
          onOpenCalibration={() => void handleOpenCalibration()}
        />
      )}

      {!isFullscreen && (
        <ChallengePanel
          snapshot={snapshot}
          settings={settings}
          levelProgress={levelProgress}
          audioMode={audioMode}
          demoDb={demoDb}
          onStartChallenge={handleStartChallenge}
          onDemoDbChange={(db) => {
            setDemoDb(db);
            audioMonitorRef.current.setDemoDb(db);
          }}
          onDemoBurst={(peakDb, durationMs) =>
            audioMonitorRef.current.triggerDemoBurst(peakDb, durationMs)
          }
        />
      )}

      {/* Modals & Drawers */}
      <CalibrationModal
        open={calibrationOpen}
        audioMonitor={audioMonitorRef.current}
        settings={settings}
        onApply={(patch) => {
          updateSettings(patch);
          showToast('已更新环境底噪与监测阈值');
        }}
        onClose={() => setCalibrationOpen(false)}
      />

      <SessionReportModal
        open={reportOpen}
        summary={reportSummary}
        settings={settings}
        honor={honor}
        alreadyArchived={
          Boolean(reportSummary && archivedSessionId === reportSummary.id)
        }
        onArchiveSession={handleArchiveSession}
        onClose={() => setReportOpen(false)}
      />

      <AquariumCatalogModal
        open={catalogOpen}
        initialTab={catalogTab}
        unlockedFishIds={honor.unlockedFishIds}
        fishCatchCounts={honor.fishCatchCounts}
        tankFishIds={honor.tankFishIds}
        levelProgress={levelProgress}
        onResetTank={handleResetAquarium}
        onClose={() => setCatalogOpen(false)}
      />

      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        audioMode={audioMode}
        devices={devices}
        selectedDeviceId={selectedDeviceId}
        onChangeDevice={(id) => void handleChangeDevice(id)}
        onSwitchAudioMode={(m) => void handleSwitchAudioMode(m)}
        onUpdateSettings={updateSettings}
        onPreviewSound={(mode) =>
          soundNotifierRef.current.playAlert(mode, settings.alertVolume)
        }
        onResetSession={handleResetSession}
        onResetAquarium={handleResetAquarium}
        onClose={() => setSettingsOpen(false)}
      />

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
    </div>
  );
}

export default App;
