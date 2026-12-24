import { clampNumber } from '../core/QuietEngine';
import { SoundAlertMode } from '../core/types';

export class SoundNotifier {
  private ctx: AudioContext | null = null;
  private unlocked = false;

  private getOrCreateContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx || this.ctx.state === 'closed') {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  /**
   * Unlocks Web Audio inside a user click/tap gesture so alerts play reliably
   * on iOS Safari, iPadOS, macOS Safari, and Chrome.
   */
  unlock(): void {
    const ctx = this.getOrCreateContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (!this.unlocked) {
        const silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(ctx.destination);
        src.start(0);
        this.unlocked = true;
      }
    } catch {
      // Ignore audio unlock errors in restricted environments
    }
  }

  playAlert(mode: SoundAlertMode, volume = 0.65): void {
    if (mode === 'mute') return;
    const safeVol = clampNumber(volume, 0.05, 1.0);

    const ctx = this.getOrCreateContext();
    if (!ctx) return;

    const trigger = () => {
      if (mode === 'chime') {
        this.playWindChime(ctx, safeVol);
      } else if (mode === 'woodfish') {
        this.playWoodfish(ctx, safeVol);
      } else if (mode === 'shush') {
        this.playSoftShush(ctx, safeVol);
      }
    };

    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(trigger)
        .catch(() => {
          // Fallback attempt if resume promise rejects unexpectedly
        });
    } else {
      trigger();
    }
  }

  /**
   * Serene ascending pentatonic singing-bowl chime for focus/quiet countdown completion.
   */
  playCompletionBell(volume = 0.55): void {
    const safeVol = clampNumber(volume, 0.05, 1.0);
    const ctx = this.getOrCreateContext();
    if (!ctx) return;

    const trigger = () => {
      const now = ctx.currentTime + 0.02;
      const master = ctx.createGain();
      master.gain.setValueAtTime(safeVol * 0.72, now);
      master.connect(ctx.destination);

      // Warm C5 -> E5 -> G5 -> C6 meditative crystal/bowl resonance
      const chord = [
        { freq: 523.25, delay: 0.0, dur: 2.4, amp: 0.22 },
        { freq: 659.25, delay: 0.16, dur: 2.2, amp: 0.19 },
        { freq: 783.99, delay: 0.34, dur: 2.3, amp: 0.17 },
        { freq: 1046.5, delay: 0.54, dur: 2.6, amp: 0.14 },
      ];

      chord.forEach(({ freq, delay, dur, amp }) => {
        const start = now + delay;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const g = ctx.createGain();
        const og = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(freq * 2.002, start);

        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(amp, start + 0.025);
        g.gain.exponentialRampToValueAtTime(amp * 0.28, start + dur * 0.45);
        g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        og.gain.setValueAtTime(0.0001, start);
        og.gain.linearRampToValueAtTime(amp * 0.22, start + 0.02);
        og.gain.exponentialRampToValueAtTime(0.0001, start + dur * 0.55);

        osc.connect(g);
        overtone.connect(og);
        g.connect(master);
        og.connect(master);

        osc.start(start);
        overtone.start(start);
        osc.stop(start + dur + 0.05);
        overtone.stop(start + dur + 0.05);
      });
    };

    if (ctx.state === 'suspended') {
      ctx.resume().then(trigger).catch(() => {});
    } else {
      trigger();
    }
  }

  /**
   * Crisp metallic wind chime: cascading high-register pentatonic chimes
   * with authentic tubular bell overtones (1x, 2.756x, 5.4x) and shimmering decay.
   */
  private playWindChime(ctx: AudioContext, volume: number): void {
    const now = ctx.currentTime + 0.01;
    // C6, E6, G6, C7 cascading gently like breeze through glass/metal chimes
    const notes = [
      { freq: 1046.5, delay: 0.0, decay: 1.25, gain: 0.24 },
      { freq: 1318.5, delay: 0.075, decay: 1.15, gain: 0.21 },
      { freq: 1568.0, delay: 0.155, decay: 1.05, gain: 0.19 },
      { freq: 2093.0, delay: 0.24, decay: 1.35, gain: 0.16 },
    ];

    const master = ctx.createGain();
    master.gain.setValueAtTime(volume, now);
    master.connect(ctx.destination);

    notes.forEach(({ freq, delay, decay, gain: noteAmp }) => {
      const start = now + delay;
      const partials = [
        { ratio: 1.0, amp: 1.0, dur: decay },
        { ratio: 2.756, amp: 0.24, dur: decay * 0.45 },
        { ratio: 5.404, amp: 0.07, dur: decay * 0.2 },
      ];

      partials.forEach((p) => {
        const partialFreq = freq * p.ratio;
        if (partialFreq > ctx.sampleRate * 0.44) return;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(partialFreq, start);

        const peak = Math.max(0.0002, noteAmp * p.amp);
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(peak, start + 0.004);
        g.gain.exponentialRampToValueAtTime(peak * 0.35, start + p.dur * 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, start + p.dur);

        osc.connect(g);
        g.connect(master);
        osc.start(start);
        osc.stop(start + p.dur + 0.04);
      });
    });
  }

  /**
   * Authentic hollow temple wooden fish ("木鱼" / Mokugyo):
   * short wooden mallet strike + dual fixed hollow camphor-wood cavity resonances.
   */
  private playWoodfish(ctx: AudioContext, volume: number): void {
    const now = ctx.currentTime + 0.01;

    const master = ctx.createGain();
    master.gain.setValueAtTime(volume * 0.95, now);

    const woodToneFilter = ctx.createBiquadFilter();
    woodToneFilter.type = 'lowpass';
    woodToneFilter.frequency.setValueAtTime(2600, now);
    woodToneFilter.Q.setValueAtTime(0.8, now);

    woodToneFilter.connect(master);
    master.connect(ctx.destination);

    // 1. Hollow wood cavity fundamental (~515 Hz) with tiny 8ms mallet pitch settle
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(548, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(512, now + 0.014);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(0.46, now + 0.003);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.165);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(woodToneFilter);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.19);

    // 2. Characteristic hollow wood second mode (~1085 Hz, decays crisply faster)
    const rimOsc = ctx.createOscillator();
    const rimGain = ctx.createGain();
    rimOsc.type = 'sine';
    rimOsc.frequency.setValueAtTime(1120, now);
    rimOsc.frequency.exponentialRampToValueAtTime(1065, now + 0.012);
    rimGain.gain.setValueAtTime(0.0001, now);
    rimGain.gain.linearRampToValueAtTime(0.26, now + 0.0025);
    rimGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.078);
    rimOsc.connect(rimGain);
    rimGain.connect(woodToneFilter);
    rimOsc.start(now);
    rimOsc.stop(now + 0.1);

    // 3. Subtle low hollow shell resonance (~262 Hz) for round wooden warmth
    const shellOsc = ctx.createOscillator();
    const shellGain = ctx.createGain();
    shellOsc.type = 'sine';
    shellOsc.frequency.setValueAtTime(262, now);
    shellGain.gain.setValueAtTime(0.0001, now);
    shellGain.gain.linearRampToValueAtTime(0.18, now + 0.004);
    shellGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    shellOsc.connect(shellGain);
    shellGain.connect(woodToneFilter);
    shellOsc.start(now);
    shellOsc.stop(now + 0.12);

    // 4. Short crisp wooden mallet knock transient (bandpass-filtered noise)
    const clickLen = Math.floor(ctx.sampleRate * 0.018);
    const clickBuf = ctx.createBuffer(1, clickLen, ctx.sampleRate);
    const ch = clickBuf.getChannelData(0);
    for (let i = 0; i < clickLen; i += 1) {
      const env = Math.pow(1 - i / clickLen, 3.2);
      ch[i] = (Math.random() * 2 - 1) * env;
    }
    const clickSrc = ctx.createBufferSource();
    clickSrc.buffer = clickBuf;
    const clickBand = ctx.createBiquadFilter();
    clickBand.type = 'bandpass';
    clickBand.frequency.setValueAtTime(2150, now);
    clickBand.Q.setValueAtTime(3.0, now);
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.32, now);
    clickSrc.connect(clickBand);
    clickBand.connect(clickGain);
    clickGain.connect(woodToneFilter);
    clickSrc.start(now);
  }

  /**
   * Gentle human "Shhh~" ("嘘"): dual palatal-alveolar vocal-tract formants
   * with smooth breath swell, soft whisper hold, and gentle lip-rounding exhale.
   */
  private playSoftShush(ctx: AudioContext, volume: number): void {
    const now = ctx.currentTime + 0.01;
    const duration = 0.86;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Softly pre-smoothed white noise for velvety breath texture (avoids harsh static)
    let prev = 0;
    for (let i = 0; i < bufferSize; i += 1) {
      const white = Math.random() * 2 - 1;
      prev = prev * 0.35 + white * 0.65;
      data[i] = prev;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    // Remove low rumble & ultra-high hiss so it stays strictly in human /ʃ/ speech band
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1550, now);
    hp.Q.setValueAtTime(0.7, now);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(6400, now);
    lp.Q.setValueAtTime(0.7, now);

    // Primary human /ʃ/ formant: glides softly from 3050 Hz -> 2480 Hz as lips round
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(3050, now);
    f1.frequency.exponentialRampToValueAtTime(2480, now + duration * 0.85);
    f1.Q.setValueAtTime(3.2, now);
    const f1Gain = ctx.createGain();
    f1Gain.gain.setValueAtTime(0.85, now);

    // Secondary airy breath formant around 4650 Hz
    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(4700, now);
    f2.frequency.exponentialRampToValueAtTime(4200, now + duration * 0.85);
    f2.Q.setValueAtTime(2.6, now);
    const f2Gain = ctx.createGain();
    f2Gain.gain.setValueAtTime(0.32, now);

    // Natural human breath envelope: smooth rounded attack -> soft whisper -> fading exhale
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(volume * 0.52, now + 0.14);
    env.gain.setValueAtTime(volume * 0.48, now + 0.36);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(hp);
    hp.connect(lp);

    lp.connect(f1);
    f1.connect(f1Gain);
    f1Gain.connect(env);

    lp.connect(f2);
    f2.connect(f2Gain);
    f2Gain.connect(env);

    env.connect(ctx.destination);

    noise.start(now);
    noise.stop(now + duration + 0.04);
  }
}
