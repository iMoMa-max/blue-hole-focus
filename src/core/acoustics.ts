import { clampNumber } from './QuietEngine';

export interface AcousticTelemetry {
  /** 64-point zero-crossing-triggered normalized waveform in [-1, 1]. */
  wave: number[];
  /** Estimated dominant fundamental frequency in Hz (0 if unvoiced/quiet). */
  pitchHz: number;
  /** Spectral centroid in Hz (brightness of sound). */
  centroidHz: number;
  /** Spectral flatness in [0, 1] (0 = pure tone, 1 = white noise). */
  flatness: number;
  /** Zero-crossing rate in [0, 1]. */
  zcr: number;
  /** Crest factor (peakDb - rawDb) in dB; high values indicate percussive transients. */
  crestDb: number;
}

export type AcousticEventKind =
  | 'silence'
  | 'impulse'
  | 'tone'
  | 'friction'
  | 'voice'
  | 'chatter';

export interface AcousticClassification {
  kind: AcousticEventKind;
  label: string;
  english: string;
  color: string;
  confidence: number;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const BAND_FREQUENCIES_HZ: readonly number[] = Array.from({ length: 20 }, (_, idx) =>
  Math.round(120 * Math.pow(3600 / 120, idx / 19)),
);

export function createIdleTelemetry(): AcousticTelemetry {
  return {
    wave: Array(64).fill(0),
    pitchHz: 0,
    centroidHz: 0,
    flatness: 0.4,
    zcr: 0.05,
    crestDb: 3,
  };
}

/** Converts a frequency in Hz to nearest musical note name (e.g. 440 -> "A4"). */
export function frequencyToNote(hz: number): string {
  if (!Number.isFinite(hz) || hz < 55 || hz > 4200) return '--';
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${note}${octave}`;
}

/**
 * Classifies live classroom audio using pure DSP features:
 * energy margin above baseline, attack rate, crest factor, spectral centroid,
 * spectral flatness, pitch presence, and zero-crossing rate.
 */
export function classifyAcousticSignature(params: {
  rawDb: number;
  baselineDb: number;
  warningDb: number;
  breachDb: number;
  dbAttackRate: number;
  telemetry: AcousticTelemetry;
}): AcousticClassification {
  const { rawDb, baselineDb, warningDb, breachDb, dbAttackRate, telemetry } = params;
  const aboveFloor = rawDb - baselineDb;

  if (aboveFloor < 3.2 && rawDb < warningDb - 3) {
    return {
      kind: 'silence',
      label: '极静底噪',
      english: 'AMBIENT SILENCE',
      color: '#34d399',
      confidence: clampNumber(0.96 - Math.max(0, aboveFloor) * 0.06, 0.72, 0.98),
    };
  }

  // Sharp transient impulse: clap, knock, dropped pen, desk bang
  if (
    (telemetry.crestDb >= 11.5 && aboveFloor >= 5) ||
    (dbAttackRate >= 16 && aboveFloor >= 6)
  ) {
    return {
      kind: 'impulse',
      label: '瞬态脉冲 · 敲击/拍手',
      english: 'TRANSIENT IMPULSE',
      color: '#f472b6',
      confidence: clampNumber(0.68 + Math.min(0.28, telemetry.crestDb / 45), 0.7, 0.97),
    };
  }

  // Pure tone / whistle / humming / musical resonance
  if (
    telemetry.pitchHz >= 95 &&
    telemetry.pitchHz <= 2400 &&
    telemetry.flatness <= 0.44 &&
    aboveFloor >= 4
  ) {
    return {
      kind: 'tone',
      label: `谐波纯音 · ${Math.round(telemetry.pitchHz)} Hz`,
      english: 'HARMONIC RESONANCE',
      color: '#a78bfa',
      confidence: clampNumber(0.88 - telemetry.flatness * 0.5, 0.68, 0.96),
    };
  }

  // High-frequency broadband rustle / page flipping / chair scraping
  if (
    (telemetry.centroidHz >= 1950 && telemetry.flatness >= 0.52) ||
    (telemetry.zcr >= 0.16 && telemetry.flatness >= 0.48)
  ) {
    return {
      kind: 'friction',
      label: '高频摩擦 · 翻书/沙沙',
      english: 'HF FRICTION',
      color: '#38bdf8',
      confidence: clampNumber(0.65 + telemetry.flatness * 0.3, 0.65, 0.94),
    };
  }

  // Elevated sustained chatter / noisy classroom
  if (rawDb >= breachDb || aboveFloor >= 15) {
    return {
      kind: 'chatter',
      label: '持续嘈杂 · 喧哗波峰',
      english: 'SUSTAINED CHATTER',
      color: '#f87171',
      confidence: clampNumber(0.75 + Math.min(0.22, (rawDb - warningDb) / 40), 0.75, 0.97),
    };
  }

  // Speech / whispering in vocal formant band
  return {
    kind: 'voice',
    label: telemetry.pitchHz >= 85 ? `人声交谈 · ${Math.round(telemetry.pitchHz)} Hz` : '人声频段 · 轻声交谈',
    english: 'VOCAL FORMANT',
    color: '#fbbf24',
    confidence: clampNumber(0.7 + Math.min(0.24, aboveFloor / 35), 0.68, 0.94),
  };
}

/** Computes spectral centroid (Hz) and spectral flatness [0, 1] from 20 log-spaced bands. */
export function computeSpectralStatsFromBands(bands: number[]): {
  centroidHz: number;
  flatness: number;
} {
  const count = Math.min(bands.length, BAND_FREQUENCIES_HZ.length);
  if (count === 0) return { centroidHz: 0, flatness: 0.5 };

  let weightedFreq = 0;
  let totalMag = 0;
  let totalPower = 0;
  let logPowerSum = 0;

  for (let i = 0; i < count; i += 1) {
    const mag = Math.max(1e-4, bands[i] ?? 0.03);
    const power = mag * mag;
    weightedFreq += BAND_FREQUENCIES_HZ[i] * mag;
    totalMag += mag;
    totalPower += power;
    logPowerSum += Math.log(power);
  }

  const centroidHz = totalMag > 0 ? weightedFreq / totalMag : 0;
  const geomMeanPower = Math.exp(logPowerSum / count);
  const arithMeanPower = totalPower / count;
  const flatness = arithMeanPower > 0 ? clampNumber(geomMeanPower / arithMeanPower, 0, 1) : 0.5;
  return { centroidHz, flatness };
}

/**
 * Extracts real oscilloscope waveform, ZCR, and autocorrelation pitch from a WebAudio time-domain buffer.
 */
export function extractWebAudioTelemetry(
  timeData: Float32Array,
  sampleRate: number,
  bands: number[],
  rawDb: number,
  peakDb: number,
): AcousticTelemetry {
  const len = timeData.length;
  if (len < 128) return createIdleTelemetry();

  // RMS + zero-crossing rate + rising-edge trigger search
  let sumSq = 0;
  let zeroCrossings = 0;
  let triggerIndex = 0;
  let maxAbs = 1e-4;
  const searchLimit = Math.min(len - 256, Math.floor(len * 0.5));

  for (let i = 0; i < len; i += 1) {
    const v = timeData[i];
    sumSq += v * v;
    const absV = Math.abs(v);
    if (absV > maxAbs) maxAbs = absV;
    if (i > 0) {
      const prev = timeData[i - 1];
      if ((prev < 0 && v >= 0) || (prev >= 0 && v < 0)) {
        zeroCrossings += 1;
        if (triggerIndex === 0 && i < searchLimit && prev < 0 && v >= 0) {
          triggerIndex = i;
        }
      }
    }
  }

  const rms = Math.sqrt(sumSq / len);
  const zcr = clampNumber(zeroCrossings / len, 0, 1);

  // Triggered 64-point oscilloscope trace (auto-normalized gently for visual clarity)
  const normScale = 1 / Math.max(0.015, maxAbs * 1.12);
  const stride = Math.max(1, Math.floor(Math.min(256, len - triggerIndex) / 64));
  const wave: number[] = new Array(64);
  for (let i = 0; i < 64; i += 1) {
    const sample = timeData[Math.min(len - 1, triggerIndex + i * stride)] ?? 0;
    wave[i] = clampNumber(sample * normScale, -1, 1);
  }

  // Autocorrelation pitch estimation (85 Hz – 1800 Hz) when signal is audible
  let pitchHz = 0;
  if (rms > 0.0025 && sampleRate >= 8000) {
    const decimate = 2;
    const effSr = sampleRate / decimate;
    const minLag = Math.max(8, Math.floor(effSr / 1800));
    const maxLag = Math.min(240, Math.floor(effSr / 85));
    const windowN = Math.min(320, Math.floor(len / decimate) - maxLag - 2);
    if (windowN > 64) {
      let energy0 = 0;
      for (let i = 0; i < windowN; i += 1) {
        const s = timeData[i * decimate];
        energy0 += s * s;
      }
      if (energy0 > 1e-6) {
        const corrs = new Float64Array(maxLag + 2);
        let bestCorr = 0;
        let seenNegative = false;
        for (let lag = 1; lag <= maxLag; lag += 1) {
          let corr = 0;
          for (let i = 0; i < windowN; i += 1) {
            corr += timeData[i * decimate] * timeData[(i + lag) * decimate];
          }
          const normalized = corr / energy0;
          corrs[lag] = normalized;
          if (normalized < 0) seenNegative = true;
          if (seenNegative && lag >= minLag && normalized > bestCorr) {
            bestCorr = normalized;
          }
        }
        // Pick the FIRST strong local peak (>= 84% of global max) to avoid octave-down subharmonics
        const threshold = Math.max(0.38, bestCorr * 0.84);
        let chosenLag = 0;
        let dipped = false;
        for (let lag = 2; lag < maxLag; lag += 1) {
          if (corrs[lag] < 0) {
            dipped = true;
            continue;
          }
          if (
            dipped &&
            lag >= minLag &&
            corrs[lag] >= threshold &&
            corrs[lag] >= corrs[lag - 1] &&
            corrs[lag] >= corrs[lag + 1]
          ) {
            chosenLag = lag;
            break;
          }
        }
        if (chosenLag > 0) {
          const y1 = corrs[chosenLag - 1];
          const y2 = corrs[chosenLag];
          const y3 = corrs[chosenLag + 1];
          const denom = y1 - 2 * y2 + y3;
          const delta = Math.abs(denom) > 1e-6 ? (0.5 * (y1 - y3)) / denom : 0;
          const refinedLag = chosenLag + clampNumber(delta, -0.5, 0.5);
          if (refinedLag > 1) {
            pitchHz = effSr / refinedLag;
          }
        }
      }
    }
  }

  const { centroidHz, flatness } = computeSpectralStatsFromBands(bands);
  return {
    wave,
    pitchHz,
    centroidHz,
    flatness,
    zcr,
    crestDb: clampNumber(peakDb - rawDb, 0, 30),
  };
}

/** Synthesizes lifelike oscilloscope & DSP telemetry for Demo Mode so every lab visual stays active. */
export function synthesizeDemoTelemetry(
  nowMs: number,
  rawDb: number,
  isBursting: boolean,
  bands: number[],
): AcousticTelemetry {
  const t = nowMs * 0.001;
  const intensity = clampNumber((rawDb - 26) / 52, 0.08, 1);
  const baseFreq = isBursting ? 420 + Math.sin(t * 7.5) * 140 : 210 + Math.sin(t * 1.4) * 55;
  const wave: number[] = new Array(64);
  for (let i = 0; i < 64; i += 1) {
    const phase = (i / 64) * Math.PI * 2;
    const h1 = Math.sin(phase * 2 + t * 8) * 0.55;
    const h2 = Math.sin(phase * 5 - t * 11) * 0.25 * intensity;
    const h3 = Math.sin(phase * 9 + t * 17) * (isBursting ? 0.22 : 0.08);
    wave[i] = clampNumber((h1 + h2 + h3) * (0.25 + intensity * 0.72), -1, 1);
  }
  const { centroidHz, flatness } = computeSpectralStatsFromBands(bands);
  return {
    wave,
    pitchHz: rawDb > 39 ? baseFreq : 0,
    centroidHz: isBursting ? Math.max(centroidHz, 1250) : centroidHz,
    flatness: isBursting ? 0.58 : flatness,
    zcr: isBursting ? 0.14 : 0.06,
    crestDb: isBursting ? 12.8 : 4.2 + Math.sin(t * 2.3) * 1.1,
  };
}
