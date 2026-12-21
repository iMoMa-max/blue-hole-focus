import {
  AcousticTelemetry,
  computeSpectralStatsFromBands,
  createIdleTelemetry,
  extractWebAudioTelemetry,
  synthesizeDemoTelemetry,
} from '../core/acoustics';
import { getNativeBridge, NativeAudioSample } from '../core/nativeBridge';
import { clampNumber } from '../core/QuietEngine';

export type AudioSourceMode = 'mic' | 'demo';

export interface AudioInputDevice {
  deviceId: string;
  label: string;
}

export interface AudioReading {
  rawDb: number;
  smoothedDb: number;
  peakInstantDb: number;
  bands: number[];
  telemetry: AcousticTelemetry;
}

export class AudioMonitor {
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private filterNodes: AudioNode[] = [];
  private timeData: Float32Array<ArrayBuffer> = new Float32Array(2048);
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(1024);

  private mode: AudioSourceMode = 'mic';
  private gainOffset = 110;
  private smoothedDb = 36;
  private demoTargetDb = 36;
  private burstDb: number | null = null;
  private burstUntilMs = 0;

  private micSessionSeq = 0;
  private nativeMicActive = false;
  private nativeListenerBound = false;
  private intervalPeakInstantDbfs: number | null = null;
  private webPeakTimer: number | null = null;
  private webIntervalPeakDb: number | null = null;
  private latestNativeSample: NativeAudioSample = {
    dbfs: -76,
    instantDbfs: -76,
    peakDbfs: -72,
    bands: Array(20).fill(0.04),
  };

  attachNativeSampleListener(): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (sample: NativeAudioSample) => {
      this.latestNativeSample = sample;
      const inst = sample.instantDbfs ?? sample.dbfs;
      if (this.intervalPeakInstantDbfs === null || inst > this.intervalPeakInstantDbfs) {
        this.intervalPeakInstantDbfs = inst;
      }
    };
    window.__onNativeAudioSample = handler;
    this.nativeListenerBound = true;
    return () => {
      if (window.__onNativeAudioSample === handler) {
        delete window.__onNativeAudioSample;
      }
      this.nativeListenerBound = false;
    };
  }

  setGainOffset(offset: number): void {
    this.gainOffset = clampNumber(offset, 50, 140);
  }

  setMode(mode: AudioSourceMode): void {
    this.mode = mode;
  }

  getMode(): AudioSourceMode {
    return this.mode;
  }

  setDemoDb(db: number): void {
    this.demoTargetDb = clampNumber(db, 20, 95);
  }

  triggerDemoBurst(peakDb = 68, durationMs = 1200): void {
    this.burstDb = clampNumber(peakDb, 30, 98);
    this.burstUntilMs = performance.now() + durationMs;
  }

  isMicActive(): boolean {
    return this.nativeMicActive || Boolean(this.mediaStream && this.analyser);
  }

  /** Resume a suspended AudioContext after a user gesture (auto-connected mic on load). */
  resume(): void {
    if (this.context && this.context.state === 'suspended') {
      this.context.resume().catch(() => {});
    }
  }

  async listInputDevices(): Promise<AudioInputDevice[]> {
    const bridge = getNativeBridge();
    if (bridge) {
      try {
        return await bridge.listDevices();
      } catch {
        return [];
      }
    }
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `麦克风设备 ${idx + 1}`,
        }));
    } catch {
      return [];
    }
  }

  async startMicrophone(deviceId?: string): Promise<void> {
    const seq = ++this.micSessionSeq;
    this.stopMicrophone();

    const bridge = getNativeBridge();
    if (bridge) {
      if (!this.nativeListenerBound) {
        this.attachNativeSampleListener();
      }
      this.intervalPeakInstantDbfs = null;
      this.latestNativeSample = {
        dbfs: -76,
        instantDbfs: -76,
        peakDbfs: -72,
        bands: Array(20).fill(0.04),
      };
      const res = await bridge.requestMicrophone(deviceId);
      if (seq !== this.micSessionSeq) {
        if (res.ok) {
          void bridge.stopMicrophone().catch(() => {});
        }
        return;
      }
      if (!res.ok) {
        const defaultPermMsg =
          bridge.platform === 'ios'
            ? '请在 iPad/iPhone「设置 → 隐私与安全性 → 麦克风」中允许「蓝洞水族馆」使用麦克风，或切换至「专注模式」。'
            : '麦克风权限未打开：请在「系统设置 → 隐私与安全性 → 麦克风」中允许「蓝洞水族馆」，或切换至「专注模式」。';
        throw new Error(res.error || defaultPermMsg);
      }
      this.nativeMicActive = true;
      this.mode = 'mic';
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        '当前环境不支持麦克风采集（安静模式需要麦克风，你也可以直接切换至「专注模式」）。',
      );
    }

    const baseAudioConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: baseAudioConstraints });
    } catch (firstErr) {
      const errName = firstErr instanceof DOMException ? firstErr.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        throw new Error(
          '未授予麦克风权限：请在系统设置中允许麦克风以使用「安静模式」，或直接切换至「专注模式」。',
        );
      }
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        throw new Error('未检测到可用麦克风设备，请接入麦克风或切换至「专注模式」。');
      }
      if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        throw new Error('麦克风正被其他软件占用或硬件不可用，请检查后重试。');
      }
      try {
        // Fallback for drivers or browsers that reject disabling AGC/AEC
        stream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId ? { deviceId: { exact: deviceId } } : true,
        });
      } catch (secondErr) {
        const secondName = secondErr instanceof DOMException ? secondErr.name : '';
        if (secondName === 'NotAllowedError' || secondName === 'PermissionDeniedError') {
          throw new Error(
            '浏览器或系统未授予麦克风权限：请在浏览器地址栏左侧允许麦克风，并确认系统隐私设置已放行。',
          );
        }
        throw secondErr;
      }
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.25;

    // A-weighting approximation chain: cut DC & sub-120Hz AC/fan rumble, tame ultra-high hiss
    const hpf1 = ctx.createBiquadFilter();
    hpf1.type = 'highpass';
    hpf1.frequency.value = 140;
    hpf1.Q.value = 0.707;

    const hpf2 = ctx.createBiquadFilter();
    hpf2.type = 'highpass';
    hpf2.frequency.value = 310;
    hpf2.Q.value = 0.65;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = Math.min(7500, ctx.sampleRate * 0.42);
    lpf.Q.value = 0.707;

    const silentSink = ctx.createGain();
    silentSink.gain.value = 0;

    const source = ctx.createMediaStreamSource(stream);
    source.connect(hpf1);
    hpf1.connect(hpf2);
    hpf2.connect(lpf);
    lpf.connect(analyser);
    // Keep pull-graph active in WebKit/Safari without emitting any audio output
    analyser.connect(silentSink);
    silentSink.connect(ctx.destination);

    this.context = ctx;
    this.analyser = analyser;
    this.mediaStream = stream;
    this.sourceNode = source;
    this.filterNodes = [hpf1, hpf2, lpf, silentSink];
    this.timeData = new Float32Array(analyser.fftSize);
    this.freqData = new Uint8Array(analyser.frequencyBinCount);
    this.webIntervalPeakDb = null;
    if (typeof window !== 'undefined') {
      this.webPeakTimer = window.setInterval(() => {
        if (!this.analyser) return;
        this.analyser.getFloatTimeDomainData(this.timeData);
        let sumSq = 0;
        for (let i = 0; i < this.timeData.length; i += 1) {
          const v = this.timeData[i];
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / this.timeData.length);
        const db = clampNumber(20 * Math.log10(Math.max(rms, 1e-5)) + this.gainOffset, 10, 108);
        if (this.webIntervalPeakDb === null || db > this.webIntervalPeakDb) {
          this.webIntervalPeakDb = db;
        }
      }, 25);
    }
    this.mode = 'mic';
  }

  stopMicrophone(): void {
    if (this.webPeakTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.webPeakTimer);
      this.webPeakTimer = null;
    }
    this.webIntervalPeakDb = null;
    const bridge = getNativeBridge();
    if (bridge && this.nativeMicActive) {
      this.nativeMicActive = false;
      void bridge.stopMicrophone().catch(() => {});
    }
    this.filterNodes.forEach((node) => {
      try {
        node.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    });
    this.filterNodes = [];
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.sourceNode = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }
    if (this.context) {
      this.context.close().catch(() => {});
      this.context = null;
    }
    this.analyser = null;
  }

  /** Non-destructive raw dBFS peek for calibration & live meter previews without perturbing EMA smoothing. */
  peekRawDbfs(nowMs = performance.now()): number {
    if (this.mode === 'mic') {
      if (this.nativeMicActive) {
        return this.latestNativeSample.instantDbfs ?? this.latestNativeSample.dbfs;
      }
      if (this.analyser) {
        this.analyser.getFloatTimeDomainData(this.timeData);
        let sumSquares = 0;
        for (let i = 0; i < this.timeData.length; i += 1) {
          const v = this.timeData[i];
          sumSquares += v * v;
        }
        const rms = Math.sqrt(sumSquares / this.timeData.length);
        return 20 * Math.log10(Math.max(rms, 1e-5));
      }
      // Mic is not connected yet: do not fall back to fake demo audio
      return -75;
    }
    const isBursting = this.burstDb !== null && nowMs < this.burstUntilMs;
    const base = isBursting && this.burstDb !== null ? this.burstDb : this.demoTargetDb;
    return base - this.gainOffset;
  }

  sample(nowMs = performance.now()): AudioReading {
    if (this.mode === 'mic') {
      if (this.nativeMicActive) {
        return this.sampleFromNative();
      }
      if (this.analyser) {
        return this.sampleFromAnalyser();
      }
      return {
        rawDb: 20,
        smoothedDb: 20,
        peakInstantDb: 20,
        bands: Array(20).fill(0.03),
        telemetry: createIdleTelemetry(),
      };
    }
    return this.sampleFromDemo(nowMs);
  }

  private sampleFromNative(): AudioReading {
    const sample = this.latestNativeSample;
    const baseInstantDbfs = sample.instantDbfs ?? sample.dbfs;
    const instantDbfs =
      this.intervalPeakInstantDbfs !== null
        ? Math.max(baseInstantDbfs, this.intervalPeakInstantDbfs)
        : baseInstantDbfs;
    this.intervalPeakInstantDbfs = null;
    const rawDb = clampNumber(instantDbfs + this.gainOffset, 10, 108);
    const stableDb = clampNumber(sample.dbfs + this.gainOffset, 10, 108);
    const peakInstantDb = clampNumber(sample.peakDbfs + this.gainOffset, 10, 110);
    const alpha = stableDb > this.smoothedDb ? 0.36 : 0.16;
    this.smoothedDb = this.smoothedDb + alpha * (stableDb - this.smoothedDb);

    const bands = sample.bands.length > 0 ? sample.bands : Array(20).fill(0.05);
    const fallbackStats = computeSpectralStatsFromBands(bands);
    const telemetry: AcousticTelemetry = {
      wave:
        sample.wave && sample.wave.length >= 16
          ? sample.wave
          : Array(64).fill(0),
      pitchHz: Number.isFinite(sample.pitchHz) ? (sample.pitchHz ?? 0) : 0,
      centroidHz:
        typeof sample.centroidHz === 'number' && Number.isFinite(sample.centroidHz)
          ? sample.centroidHz
          : fallbackStats.centroidHz,
      flatness:
        typeof sample.flatness === 'number' && Number.isFinite(sample.flatness)
          ? clampNumber(sample.flatness, 0, 1)
          : fallbackStats.flatness,
      zcr:
        typeof sample.zcr === 'number' && Number.isFinite(sample.zcr)
          ? clampNumber(sample.zcr, 0, 1)
          : 0.05,
      crestDb: clampNumber(peakInstantDb - rawDb, 0, 30),
    };

    return {
      rawDb,
      smoothedDb: clampNumber(this.smoothedDb, 10, 108),
      peakInstantDb,
      bands,
      telemetry,
    };
  }

  private sampleFromAnalyser(): AudioReading {
    const analyser = this.analyser!;
    analyser.getFloatTimeDomainData(this.timeData);
    analyser.getByteFrequencyData(this.freqData);

    let sumSquares = 0;
    let peakSample = 0;
    for (let i = 0; i < this.timeData.length; i += 1) {
      const v = this.timeData[i];
      sumSquares += v * v;
      const absV = Math.abs(v);
      if (absV > peakSample) peakSample = absV;
    }

    const rms = Math.sqrt(sumSquares / this.timeData.length);
    const dbfs = 20 * Math.log10(Math.max(rms, 1e-5));
    const peakDbfs = 20 * Math.log10(Math.max(peakSample, 1e-5));

    const instantRawDb = clampNumber(dbfs + this.gainOffset, 10, 108);
    const rawDb =
      this.webIntervalPeakDb !== null
        ? Math.max(instantRawDb, this.webIntervalPeakDb)
        : instantRawDb;
    this.webIntervalPeakDb = null;
    const peakInstantDb = clampNumber(peakDbfs + this.gainOffset, 10, 110);

    // Very fast attack (catches brief speech/claps immediately) with gentle release
    const alpha = rawDb > this.smoothedDb ? 0.72 : 0.22;
    this.smoothedDb = this.smoothedDb + alpha * (rawDb - this.smoothedDb);

    const bands = this.extractBands(20);
    const telemetry = extractWebAudioTelemetry(
      this.timeData,
      this.context?.sampleRate ?? 48000,
      bands,
      rawDb,
      peakInstantDb,
    );
    return {
      rawDb,
      smoothedDb: clampNumber(this.smoothedDb, 10, 108),
      peakInstantDb,
      bands,
      telemetry,
    };
  }

  private extractBands(bandCount: number): number[] {
    const bands: number[] = [];
    const usableBins = Math.min(this.freqData.length, 240);
    const step = Math.max(1, Math.floor(usableBins / bandCount));
    for (let b = 0; b < bandCount; b += 1) {
      let sum = 0;
      const start = b * step;
      for (let j = 0; j < step; j += 1) {
        sum += this.freqData[start + j] ?? 0;
      }
      bands.push(clampNumber(sum / (step * 255), 0, 1));
    }
    return bands;
  }

  private sampleFromDemo(nowMs: number): AudioReading {
    const isBursting = this.burstDb !== null && nowMs < this.burstUntilMs;
    if (!isBursting) {
      this.burstDb = null;
    }
    const base = isBursting && this.burstDb !== null ? this.burstDb : this.demoTargetDb;
    const jitter = Math.sin(nowMs * 0.007) * 0.7 + (Math.random() - 0.5) * 1.1;
    const rawDb = clampNumber(base + jitter, 10, 108);
    const alpha = rawDb > this.smoothedDb ? 0.38 : 0.2;
    this.smoothedDb = this.smoothedDb + alpha * (rawDb - this.smoothedDb);

    const energy = clampNumber((this.smoothedDb - 24) / 60, 0.04, 1);
    const bands = Array.from({ length: 20 }, (_, i) => {
      const wave = 0.55 + 0.45 * Math.sin(nowMs * 0.009 + i * 0.55);
      return clampNumber(energy * wave, 0.03, 1);
    });

    const telemetry = synthesizeDemoTelemetry(nowMs, rawDb, isBursting, bands);

    return {
      rawDb,
      smoothedDb: clampNumber(this.smoothedDb, 10, 108),
      peakInstantDb: rawDb + telemetry.crestDb * 0.5,
      bands,
      telemetry,
    };
  }
}

export interface AutoCalibrationResult {
  baselineDb: number;
  recommendedGainOffset: number;
}

/**
 * Computes robust ambient baseline from 3s calibration samples (trimmed 15%-70% band).
 */
export function computeCalibratedBaseline(samples: number[]): number {
  if (samples.length === 0) return 38;
  const sorted = [...samples].sort((a, b) => a - b);
  const start = Math.floor(sorted.length * 0.15);
  const end = Math.max(start + 1, Math.floor(sorted.length * 0.7));
  const slice = sorted.slice(start, end);
  const avg = slice.reduce((acc, v) => acc + v, 0) / slice.length;
  return Math.round(clampNumber(avg, 22, 72));
}

/**
 * Auto-aligns mic sensitivity gain so the quiet ambient floor lands near an intuitive ~36 dB scale.
 */
export function computeCalibratedGainAndBaseline(
  dbfsSamples: number[],
  fallbackGainOffset = 95,
): AutoCalibrationResult {
  if (dbfsSamples.length === 0) {
    return { baselineDb: 38, recommendedGainOffset: fallbackGainOffset };
  }
  const sorted = [...dbfsSamples].sort((a, b) => a - b);
  const start = Math.floor(sorted.length * 0.15);
  const end = Math.max(start + 1, Math.floor(sorted.length * 0.7));
  const slice = sorted.slice(start, end);
  const ambientDbfs = slice.reduce((acc, v) => acc + v, 0) / slice.length;

  const targetQuietDb = 36;
  const recommendedGainOffset = Math.round(
    clampNumber(targetQuietDb - ambientDbfs, 65, 135),
  );
  const baselineDb = Math.round(
    clampNumber(ambientDbfs + recommendedGainOffset, 22, 65),
  );

  return { baselineDb, recommendedGainOffset };
}
