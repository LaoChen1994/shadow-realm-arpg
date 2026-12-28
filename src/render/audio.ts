import type { SoundEvent } from '../shared/types.ts';

type AudioContextCtor = typeof AudioContext;

interface WindowWithWebkitAudio {
  AudioContext?: AudioContextCtor;
  webkitAudioContext?: AudioContextCtor;
}

const THROTTLE_MS: Partial<Record<SoundEvent, number>> = {
  slash: 55,
  arrow: 55,
  fireball: 70,
  lightning: 80,
  hit: 40,
  crit: 60,
  loot_coin: 45,
};

export class SoundManager {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastPlayedAt: Partial<Record<SoundEvent, number>> = {};

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Ignore browser autoplay rejection until next user gesture
      });
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public play(event: SoundEvent): void {
    if (this.muted) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const minGap = THROTTLE_MS[event] ?? 0;
    const prev = this.lastPlayedAt[event] ?? -Infinity;
    if (minGap > 0 && nowMs - prev < minGap) return;
    this.lastPlayedAt[event] = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const t = ctx.currentTime;
    try {
      switch (event) {
        case 'slash':
          this.playSlash(ctx, t);
          break;
        case 'fireball':
          this.playFireball(ctx, t);
          break;
        case 'lightning':
          this.playLightning(ctx, t);
          break;
        case 'arrow':
          this.playArrow(ctx, t);
          break;
        case 'hit':
          this.playHit(ctx, t);
          break;
        case 'crit':
          this.playCrit(ctx, t);
          break;
        case 'loot_coin':
          this.playLootCoin(ctx, t);
          break;
        case 'loot_rare':
          this.playLootRare(ctx, t);
          break;
        case 'loot_legendary':
          this.playLootLegendary(ctx, t);
          break;
        case 'level_up':
          this.playLevelUp(ctx, t);
          break;
        case 'potion':
          this.playPotion(ctx, t);
          break;
        case 'enhance_ok':
          this.playEnhanceOk(ctx, t);
          break;
        case 'enhance_fail':
          this.playEnhanceFail(ctx, t);
          break;
        case 'teleport':
          this.playTeleport(ctx, t);
          break;
        case 'quest_complete':
          this.playQuestComplete(ctx, t);
          break;
        case 'boss_roar':
          this.playBossRoar(ctx, t);
          break;
      }
    } catch {
      // Never allow audio synthesis edge-cases to break the frame loop
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;

    const win = window as unknown as WindowWithWebkitAudio;
    const Ctor = win.AudioContext ?? win.webkitAudioContext;
    if (!Ctor) return null;

    try {
      const created = new Ctor();
      this.ctx = created;
      this.noiseBuffer = this.createNoiseBuffer(created);
      return created;
    } catch {
      return null;
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 1.2));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private tone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    startTime: number,
    duration: number,
    peakGain: number,
    attack = 0.008,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noise(
    ctx: AudioContext,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    startTime: number,
    duration: number,
    peakGain: number,
    attack = 0.008,
  ): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, startTime);
    filter.frequency.setValueAtTime(Math.max(40, startFreq), startTime);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }

  private playSlash(ctx: AudioContext, t: number): void {
    // Crisp air sweep + steel edge ring
    this.noise(ctx, 'bandpass', 2400, 520, 1.4, t, 0.14, 0.16, 0.006);
    this.tone(ctx, 'triangle', 1120, 420, t, 0.11, 0.075, 0.004);
    this.tone(ctx, 'sine', 2480, 1680, t + 0.01, 0.09, 0.035, 0.005);
  }

  private playFireball(ctx: AudioContext, t: number): void {
    // Blazing whoosh + warm low ignition thump
    this.noise(ctx, 'lowpass', 1400, 260, 0.9, t, 0.28, 0.2, 0.015);
    this.tone(ctx, 'sine', 190, 55, t, 0.22, 0.16, 0.01);
    this.tone(ctx, 'sawtooth', 320, 110, t + 0.01, 0.16, 0.045, 0.012);
  }

  private playLightning(ctx: AudioContext, t: number): void {
    // Electric crackle snap + jagged high-voltage zap
    this.noise(ctx, 'highpass', 3200, 900, 1.2, t, 0.24, 0.18, 0.003);
    this.tone(ctx, 'sawtooth', 1650, 180, t, 0.12, 0.09, 0.002);
    this.tone(ctx, 'square', 980, 120, t + 0.04, 0.16, 0.06, 0.003);
    this.tone(ctx, 'sine', 135, 42, t + 0.02, 0.22, 0.14, 0.005);
  }

  private playArrow(ctx: AudioContext, t: number): void {
    // Taut bowstring twang + rapid arrow zip
    this.tone(ctx, 'triangle', 360, 165, t, 0.09, 0.11, 0.003);
    this.noise(ctx, 'bandpass', 3600, 1400, 2.2, t + 0.01, 0.09, 0.12, 0.004);
  }

  private playHit(ctx: AudioContext, t: number): void {
    // Meaty low thump + brief impact crunch
    this.tone(ctx, 'sine', 145, 48, t, 0.11, 0.17, 0.004);
    this.noise(ctx, 'lowpass', 950, 220, 0.8, t, 0.075, 0.12, 0.003);
  }

  private playCrit(ctx: AudioContext, t: number): void {
    // Heavy punchy strike + crystalline metallic crit sting
    this.tone(ctx, 'sine', 190, 44, t, 0.18, 0.22, 0.004);
    this.noise(ctx, 'bandpass', 1800, 420, 1.0, t, 0.14, 0.17, 0.003);
    this.tone(ctx, 'triangle', 1480, 980, t, 0.16, 0.095, 0.003);
    this.tone(ctx, 'sine', 2220, 1980, t + 0.015, 0.18, 0.06, 0.005);
  }

  private playLootCoin(ctx: AudioContext, t: number): void {
    // Crisp twin coin clink
    this.tone(ctx, 'sine', 1920, 1960, t, 0.085, 0.085, 0.003);
    this.tone(ctx, 'sine', 2640, 2610, t + 0.045, 0.12, 0.075, 0.003);
  }

  private playLootRare(ctx: AudioContext, t: number): void {
    // Ascending shimmering arcane chord (E5, G#5, B5, E6)
    const notes = [659.25, 830.61, 987.77, 1318.51];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.055;
      this.tone(ctx, 'triangle', freq, freq * 1.005, start, 0.34, 0.08, 0.008);
      this.tone(ctx, 'sine', freq * 2, freq * 2, start, 0.22, 0.025, 0.01);
    });
  }

  private playLootLegendary(ctx: AudioContext, t: number): void {
    // Iconic Diablo-style deep resonant metallic gong + soaring angelic chime
    // 1. Deep metallic gong strike (inharmonic partials for bronze bell timbre)
    const gongPartials: Array<[number, number, number]> = [
      [110, 1.45, 0.2],
      [164.8, 1.3, 0.13],
      [277.2, 1.15, 0.09],
      [349.2, 0.95, 0.065],
      [587.3, 0.85, 0.045],
    ];
    for (const [freq, dur, gain] of gongPartials) {
      this.tone(ctx, 'sine', freq * 1.015, freq, t, dur, gain, 0.006);
    }
    // Metallic strike transient
    this.noise(ctx, 'bandpass', 2200, 900, 2.5, t, 0.14, 0.14, 0.003);

    // 2. Soaring golden angelic chime shimmer
    const chimeNotes = [880, 1108.73, 1318.51, 1760, 2217.46];
    chimeNotes.forEach((freq, idx) => {
      const start = t + 0.09 + idx * 0.075;
      this.tone(ctx, 'sine', freq, freq * 1.003, start, 0.72, 0.065, 0.012);
      this.tone(ctx, 'triangle', freq * 0.5, freq * 0.5, start, 0.55, 0.04, 0.015);
    });
  }

  private playLevelUp(ctx: AudioContext, t: number): void {
    // Heroic ascending brassy fanfare + radiant chord
    const fanfare = [261.63, 329.63, 392.0, 523.25, 659.25];
    fanfare.forEach((freq, idx) => {
      const start = t + idx * 0.08;
      const dur = idx === fanfare.length - 1 ? 0.75 : 0.28;
      this.tone(ctx, 'sawtooth', freq, freq, start, dur, 0.065, 0.014);
      this.tone(ctx, 'triangle', freq * 2, freq * 2, start, dur * 0.9, 0.05, 0.012);
    });
    // Heaven beam shimmer
    this.tone(ctx, 'sine', 1046.5, 1046.5, t + 0.34, 0.8, 0.07, 0.03);
  }

  private playPotion(ctx: AudioContext, t: number): void {
    // Liquid bubbly gulp
    this.tone(ctx, 'sine', 340, 620, t, 0.09, 0.11, 0.008);
    this.tone(ctx, 'sine', 440, 820, t + 0.085, 0.11, 0.1, 0.008);
  }

  private playEnhanceOk(ctx: AudioContext, t: number): void {
    // Crisp anvil strike + triumphant chime
    this.tone(ctx, 'triangle', 1240, 1210, t, 0.28, 0.12, 0.003);
    this.tone(ctx, 'sine', 2490, 2450, t, 0.35, 0.08, 0.003);
    this.noise(ctx, 'highpass', 3000, 1800, 2.0, t, 0.08, 0.12, 0.002);
    this.tone(ctx, 'sine', 880, 880, t + 0.12, 0.32, 0.075, 0.01);
    this.tone(ctx, 'sine', 1318.5, 1318.5, t + 0.2, 0.42, 0.08, 0.01);
  }

  private playEnhanceFail(ctx: AudioContext, t: number): void {
    // Dull iron clank + dark descending tone
    this.noise(ctx, 'bandpass', 720, 240, 1.5, t, 0.16, 0.16, 0.004);
    this.tone(ctx, 'sawtooth', 260, 145, t, 0.28, 0.085, 0.008);
    this.tone(ctx, 'triangle', 195, 118, t + 0.09, 0.28, 0.08, 0.01);
  }

  private playTeleport(ctx: AudioContext, t: number): void {
    // Ethereal swirling arcane whoosh + resonant fifth shimmer
    this.noise(ctx, 'bandpass', 420, 2600, 2.4, t, 0.42, 0.16, 0.04);
    this.tone(ctx, 'sine', 330, 660, t, 0.42, 0.09, 0.03);
    this.tone(ctx, 'triangle', 495, 990, t + 0.04, 0.38, 0.06, 0.03);
  }

  private playQuestComplete(ctx: AudioContext, t: number): void {
    // Noble 4-note medieval horn & bell cadence
    const melody: Array<[number, number, number]> = [
      [392.0, 0, 0.2],
      [493.88, 0.12, 0.2],
      [587.33, 0.24, 0.22],
      [783.99, 0.36, 0.6],
    ];
    for (const [freq, offset, dur] of melody) {
      this.tone(ctx, 'triangle', freq, freq, t + offset, dur, 0.095, 0.012);
      this.tone(ctx, 'sine', freq * 2, freq * 2, t + offset, dur * 0.85, 0.04, 0.014);
    }
  }

  private playBossRoar(ctx: AudioContext, t: number): void {
    // Menacing abyssal rumble + growling cavern roar
    this.tone(ctx, 'sawtooth', 96, 42, t, 0.78, 0.16, 0.03);
    this.tone(ctx, 'sine', 68, 34, t, 0.85, 0.22, 0.025);
    this.noise(ctx, 'lowpass', 620, 140, 1.8, t + 0.02, 0.72, 0.2, 0.04);
    this.tone(ctx, 'square', 142, 58, t + 0.06, 0.55, 0.055, 0.04);
  }
}
