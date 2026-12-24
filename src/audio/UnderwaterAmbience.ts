import { clampNumber } from '../core/QuietEngine';

/**
 * Pure Web Audio procedural underwater Blue Hole ambient soundscape (0 external audio files).
 *
 * Synthesizes:
 * - Seamless stereo brown-noise deep ocean current with slow 11-second swell LFO modulation
 * - Subtle depth-responsive filter warmth (brighter sunlit shallows at Lv.1 -> calm abyss at Lv.6)
 * - Occasional delicate rising reef micro-bubble acoustic pops with gentle stereo spread
 *
 * Designed for Focus Mode immersion and automatically muted whenever classroom microphone
 * monitoring is active so it can never cause acoustic feedback.
 */
export class UnderwaterAmbience {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private currentFilter: BiquadFilterNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private lfoOsc: OscillatorNode | null = null;
  private lfoGain: GainNode | null = null;
  private bubbleTimer: number | null = null;
  private whaleTimer: number | null = null;

  private active = false;
  private volume = 0.4;
  private depthLevel = 1;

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

  private ensureGraph(ctx: AudioContext): boolean {
    if (this.masterGain && this.noiseSource) return true;

    try {
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.connect(ctx.destination);

      // Seamless 4-second stereo brown-noise ocean current loop
      const durationSec = 4.0;
      const frameCount = Math.floor(ctx.sampleRate * durationSec);
      const buffer = ctx.createBuffer(2, frameCount, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch += 1) {
        const data = buffer.getChannelData(ch);
        let last = 0;
        for (let i = 0; i < frameCount; i += 1) {
          const white = Math.random() * 2 - 1;
          last = (last + 0.028 * white) / 1.028;
          data[i] = last * 2.4;
        }
        // Crossfade last 0.15s into start for a click-free infinite loop
        const fadeSamples = Math.floor(ctx.sampleRate * 0.15);
        for (let i = 0; i < fadeSamples; i += 1) {
          const t = i / fadeSamples;
          const tailIdx = frameCount - fadeSamples + i;
          data[tailIdx] = data[tailIdx] * (1 - t) + data[i] * t;
        }
      }

      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = buffer;
      noiseSrc.loop = true;

      // Highpass removes sub-28Hz speaker rumble; resonant lowpass sculpts submerged water acoustics
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(32, ctx.currentTime);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(this.computeCutoffForLevel(this.depthLevel), ctx.currentTime);
      lp.Q.setValueAtTime(1.15, ctx.currentTime);

      // Slow ocean swell LFO (~11 second cycle) gently breathing filter frequency
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.09, ctx.currentTime);

      const lfoAmp = ctx.createGain();
      lfoAmp.gain.setValueAtTime(62, ctx.currentTime);

      lfo.connect(lfoAmp);
      lfoAmp.connect(lp.frequency);

      const bedGain = ctx.createGain();
      bedGain.gain.setValueAtTime(0.42, ctx.currentTime);

      noiseSrc.connect(hp);
      hp.connect(lp);
      lp.connect(bedGain);
      bedGain.connect(master);

      noiseSrc.start();
      lfo.start();

      this.masterGain = master;
      this.currentFilter = lp;
      this.noiseSource = noiseSrc;
      this.lfoOsc = lfo;
      this.lfoGain = lfoAmp;
      return true;
    } catch {
      return false;
    }
  }

  private computeCutoffForLevel(level: number): number {
    // Shallows (Lv.1) slightly livelier ~290Hz -> Deep Sanctuary (Lv.6) calmer ~175Hz
    const clamped = clampNumber(level, 1, 6);
    return 310 - (clamped - 1) * 26;
  }

  private scheduleNextBubble(): void {
    this.clearBubbleTimer();
    if (!this.active || typeof window === 'undefined') return;
    const delayMs = 2000 + Math.random() * 3400;
    this.bubbleTimer = window.setTimeout(() => {
      if (!this.active) return;
      this.triggerSoftBubbleCluster();
      this.scheduleNextBubble();
    }, delayMs);
  }

  private clearBubbleTimer(): void {
    if (this.bubbleTimer !== null) {
      window.clearTimeout(this.bubbleTimer);
      this.bubbleTimer = null;
    }
  }

  private scheduleNextWhaleCall(initial = false): void {
    this.clearWhaleTimer();
    if (!this.active || typeof window === 'undefined') return;
    const delayMs = initial
      ? 14000 + Math.random() * 9000
      : 26000 + Math.random() * 20000;
    this.whaleTimer = window.setTimeout(() => {
      if (!this.active) return;
      this.triggerDistantWhaleCall();
      this.scheduleNextWhaleCall(false);
    }, delayMs);
  }

  private clearWhaleTimer(): void {
    if (this.whaleTimer !== null) {
      window.clearTimeout(this.whaleTimer);
      this.whaleTimer = null;
    }
  }

  private triggerSoftBubbleCluster(): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || ctx.state !== 'running') return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const count = Math.random() < 0.45 ? 2 : 1;
    const now = ctx.currentTime + 0.02;

    for (let i = 0; i < count; i += 1) {
      const start = now + i * (0.09 + Math.random() * 0.14);
      const dur = 0.045 + Math.random() * 0.032;
      const baseFreq = 260 + Math.random() * 240;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, start);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.95, start + dur);

      const peak = 0.045 + Math.random() * 0.035;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(gain);
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime((Math.random() - 0.5) * 1.2, start);
        gain.connect(panner);
        panner.connect(master);
      } else {
        gain.connect(master);
      }

      osc.start(start);
      osc.stop(start + dur + 0.02);
    }
  }

  /**
   * Synthesizes a distant, ocean-filtered humpback whale song echo with subtle vocal vibrato
   * and cavern canyon delay so long deep-sea focus feels serene and expansive.
   */
  private triggerDistantWhaleCall(): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || ctx.state !== 'running') return;
    if (typeof document !== 'undefined' && document.hidden) return;

    try {
      const now = ctx.currentTime + 0.05;
      const dur = 3.0 + Math.random() * 1.5;
      const depthShift = 1 - (clampNumber(this.depthLevel, 1, 6) - 1) * 0.045;
      const startFreq = (148 + Math.random() * 52) * depthShift;
      const peakFreq = startFreq * (1.18 + Math.random() * 0.16);
      const endFreq = startFreq * (0.76 + Math.random() * 0.09);

      const fundamental = ctx.createOscillator();
      fundamental.type = 'sine';
      fundamental.frequency.setValueAtTime(startFreq, now);
      fundamental.frequency.exponentialRampToValueAtTime(peakFreq, now + dur * 0.34);
      fundamental.frequency.exponentialRampToValueAtTime(endFreq, now + dur);

      const overtone = ctx.createOscillator();
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(startFreq * 2.004, now);
      overtone.frequency.exponentialRampToValueAtTime(peakFreq * 2.004, now + dur * 0.34);
      overtone.frequency.exponentialRampToValueAtTime(endFreq * 2.004, now + dur);

      const vibrato = ctx.createOscillator();
      vibrato.type = 'sine';
      vibrato.frequency.setValueAtTime(3.1 + Math.random() * 0.8, now);
      const vibGain = ctx.createGain();
      vibGain.gain.setValueAtTime(3.2, now);
      vibrato.connect(vibGain);
      vibGain.connect(fundamental.frequency);
      vibGain.connect(overtone.frequency);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.24, now);

      const voiceEnv = ctx.createGain();
      const peakAmp = 0.058 + Math.random() * 0.018;
      voiceEnv.gain.setValueAtTime(0.0001, now);
      voiceEnv.gain.linearRampToValueAtTime(peakAmp, now + dur * 0.28);
      voiceEnv.gain.setValueAtTime(peakAmp * 0.86, now + dur * 0.58);
      voiceEnv.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      const waterFilter = ctx.createBiquadFilter();
      waterFilter.type = 'lowpass';
      waterFilter.frequency.setValueAtTime(480 * depthShift, now);
      waterFilter.Q.setValueAtTime(1.6, now);

      // Single gentle underwater canyon reflection echo
      const echoDelay = ctx.createDelay(1.2);
      echoDelay.delayTime.setValueAtTime(0.46 + Math.random() * 0.14, now);
      const echoGain = ctx.createGain();
      echoGain.gain.setValueAtTime(0.36, now);

      fundamental.connect(voiceEnv);
      overtone.connect(overtoneGain);
      overtoneGain.connect(voiceEnv);
      voiceEnv.connect(waterFilter);

      let outNode: AudioNode = waterFilter;
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime((Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.4), now);
        waterFilter.connect(panner);
        outNode = panner;
      }

      outNode.connect(master);
      outNode.connect(echoDelay);
      echoDelay.connect(echoGain);
      echoGain.connect(master);

      fundamental.start(now);
      overtone.start(now);
      vibrato.start(now);

      const stopAt = now + dur + 0.08;
      fundamental.stop(stopAt);
      overtone.stop(stopAt);
      vibrato.stop(stopAt);
    } catch {
      // Ignore transient Web Audio synthesis errors
    }
  }

  public sync(options: { enabled: boolean; volume: number; level: number }): void {
    this.volume = clampNumber(options.volume, 0.05, 1.0);
    this.depthLevel = clampNumber(options.level, 1, 6);

    if (!options.enabled) {
      this.active = false;
      this.clearBubbleTimer();
      this.clearWhaleTimer();
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.14);
      }
      return;
    }

    const ctx = this.getOrCreateContext();
    if (!ctx) return;
    if (!this.ensureGraph(ctx)) return;

    this.active = true;
    const now = ctx.currentTime;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (this.currentFilter) {
      this.currentFilter.frequency.setTargetAtTime(
        this.computeCutoffForLevel(this.depthLevel),
        now,
        0.5,
      );
    }
    if (this.masterGain) {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.volume * 0.52, now, 0.25);
    }
    if (this.bubbleTimer === null) {
      this.scheduleNextBubble();
    }
    if (this.whaleTimer === null) {
      this.scheduleNextWhaleCall(true);
    }
  }

  public dispose(): void {
    this.active = false;
    this.clearBubbleTimer();
    this.clearWhaleTimer();
    try {
      this.noiseSource?.stop();
      this.lfoOsc?.stop();
      this.noiseSource?.disconnect();
      this.lfoOsc?.disconnect();
      this.lfoGain?.disconnect();
      this.currentFilter?.disconnect();
      this.masterGain?.disconnect();
      if (this.ctx && this.ctx.state !== 'closed') {
        void this.ctx.close().catch(() => {});
      }
    } catch {
      // Ignore Web Audio cleanup errors
    }
    this.noiseSource = null;
    this.lfoOsc = null;
    this.lfoGain = null;
    this.currentFilter = null;
    this.masterGain = null;
    this.ctx = null;
  }
}
