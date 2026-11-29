import { clampNumber } from '../core/QuietEngine';
import { SoundAlertMode } from '../core/types';

export class SoundNotifier {
  private ctx: AudioContext | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  playAlert(mode: SoundAlertMode, volume = 0.55): void {
    if (mode === 'mute') return;
    const safeVol = clampNumber(volume, 0.05, 1.0);

    if (mode === 'voice') {
      this.playVoicePrompt(safeVol);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (mode === 'chime') {
      this.playGentleChime(ctx, safeVol);
    } else if (mode === 'woodfish') {
      this.playWoodfish(ctx, safeVol);
    } else if (mode === 'shush') {
      this.playSoftShush(ctx, safeVol);
    }
  }

  private playGentleChime(ctx: AudioContext, volume: number): void {
    const now = ctx.currentTime;
    const notes = [528, 660];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume * 0.28, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.85);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.9);
    });
  }

  private playWoodfish(ctx: AudioContext, volume: number): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(430, now);
    osc.frequency.exponentialRampToValueAtTime(245, now + 0.16);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume * 0.32, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.42);

    // A tiny transient gives the soft wooden "tok" attack.
    const clickBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.035), ctx.sampleRate);
    const data = clickBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
    }
    const click = ctx.createBufferSource();
    click.buffer = clickBuffer;
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(volume * 0.06, now);
    click.connect(clickGain);
    clickGain.connect(ctx.destination);
    click.start(now);
  }

  private playSoftShush(ctx: AudioContext, volume: number): void {
    const duration = 0.65;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2100, ctx.currentTime);
    filter.Q.setValueAtTime(1.8, ctx.currentTime);

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume * 0.34, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.start(now);
    noise.stop(now + duration + 0.05);
  }

  private playVoicePrompt(volume: number): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      const ctx = this.ensureContext();
      if (ctx) this.playGentleChime(ctx, volume);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance('请保持安静');
      utterance.lang = 'zh-CN';
      utterance.rate = 0.92;
      utterance.pitch = 1.0;
      utterance.volume = volume;
      window.speechSynthesis.speak(utterance);
    } catch {
      const ctx = this.ensureContext();
      if (ctx) this.playGentleChime(ctx, volume);
    }
  }
}
