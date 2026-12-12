/**
 * Звук без файлов: SFX и музыка синтезируются WebAudio (бандл не растёт).
 * Контекст создаётся только после первого жеста (политика автоплея).
 * Всё косметическое, поэтому обычный Math.random.
 */
export type Sfx = 'tap' | 'crit' | 'build' | 'upgrade' | 'epoch' | 'event' | 'ui' | 'season' | 'coin';

/** Причины тишины: реклама, свёрнуто, площадка выключила звук. */
export type MuteReason = 'ad' | 'hidden' | 'platform';

const BPM = 84;
const STEP = 60 / BPM / 2; // восьмая
const LOOKAHEAD = 0.25;
// Ре-дорийский: ступени от D4 в полутонах.
const SCALE = [0, 2, 3, 5, 7, 9, 10, 12, 14, 15];
// Аккорды по тактам (корень относительно D): Dm – C – Dm – Am.
const ROOTS = [0, -2, 0, -5];
const D3 = 146.83;
const hz = (semi: number, base = D3 * 2) => base * Math.pow(2, semi / 12);

export class GameAudio {
  private ctx: AudioContext | null = null;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private moodGain!: GainNode;
  private noise!: AudioBuffer;
  private vol = { sound: 0.8, music: 0.5 };
  private muted = new Set<MuteReason>();
  private nextAt = 0;
  private step = 0;
  private deg = 4;
  private lastTap = 0;

  /** Вешается на первый жест; повторные вызовы безвредны. */
  unlock = (): void => {
    if (this.ctx) return void this.apply();
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.moodGain = ctx.createGain();
    this.musicBus.connect(this.moodGain).connect(ctx.destination);
    this.sfxBus.connect(ctx.destination);
    const n = ctx.sampleRate * 0.4;
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.nextAt = ctx.currentTime + 0.3;
    this.apply();
  };

  setVolumes(sound: number, music: number): void {
    this.vol = { sound, music };
    this.apply();
  }

  mute(reason: MuteReason, on: boolean): void {
    if (on) this.muted.add(reason);
    else this.muted.delete(reason);
    this.apply();
  }

  private apply(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    // Громкость в квадрате — ползунок ощущается линейнее.
    this.sfxBus.gain.value = this.vol.sound * this.vol.sound * 0.9;
    this.musicBus.gain.value = this.vol.music * this.vol.music * 0.35;
    const silent = this.muted.size > 0;
    if (silent && ctx.state === 'running') void ctx.suspend();
    if (!silent && ctx.state !== 'running') {
      void ctx.resume();
      this.nextAt = Math.max(this.nextAt, ctx.currentTime + 0.1);
    }
  }

  play(name: Sfx): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.vol.sound <= 0) return;
    const t = ctx.currentTime;
    const jitter = 1 + (Math.random() - 0.5) * 0.06;
    switch (name) {
      case 'tap':
        // Удержание даёт ~6 тапов/с: не чаще 20 звуков в секунду.
        if (t - this.lastTap < 0.05) return;
        this.lastTap = t;
        this.tone('triangle', 660 * jitter, t, 0.07, 0.25, 990 * jitter);
        this.hit(t, 0.03, 0.08, 3000);
        break;
      case 'crit':
        this.tone('square', 880, t, 0.08, 0.12);
        this.tone('triangle', 1320, t + 0.06, 0.18, 0.2);
        this.tone('triangle', 1760, t + 0.12, 0.25, 0.15);
        break;
      case 'coin':
        this.tone('square', 1046 * jitter, t, 0.06, 0.08);
        this.tone('square', 1568 * jitter, t + 0.07, 0.2, 0.08);
        break;
      case 'build':
        this.hit(t, 0.18, 0.5, 400);
        this.tone('sine', 110, t, 0.2, 0.5, 60);
        this.tone('triangle', 784, t + 0.12, 0.2, 0.15);
        break;
      case 'upgrade':
        [0, 4, 7, 12].forEach((s, i) => this.tone('triangle', hz(s, 523), t + i * 0.06, 0.18, 0.18));
        break;
      case 'epoch':
        // Фанфара: квинта + терция, затем октава.
        [0, 7, 12].forEach((s) => this.tone('sawtooth', hz(s, 392), t, 0.25, 0.07, undefined, 2000));
        [0, 4, 7, 12].forEach((s) => this.tone('sawtooth', hz(s, 523), t + 0.25, 0.7, 0.07, undefined, 2400));
        this.hit(t, 0.3, 0.25, 800);
        break;
      case 'event':
        // Колокольчик: негармонические обертоны.
        [1, 2.76, 5.4].forEach((m, i) => this.tone('sine', 880 * m, t, 0.9 / (i + 1), 0.15 / (i + 1)));
        break;
      case 'season':
        [0, 3, 7, 10, 14].forEach((s, i) => this.tone('sine', hz(s, 440), t + i * 0.09, 0.6, 0.12));
        break;
      case 'ui':
        this.tone('triangle', 520, t, 0.04, 0.12, 700);
        break;
    }
  }

  /**
   * Музыка планируется кадрами игры: свёрнутая игра не рисует кадры — и не играет.
   * Ночью и зимой тише и реже.
   */
  update(night: boolean, winter: boolean): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const mood = (night ? 0.55 : 1) * (winter ? 0.8 : 1);
    this.moodGain.gain.setTargetAtTime(mood, ctx.currentTime, 1.5);
    if (this.vol.music <= 0) {
      this.nextAt = ctx.currentTime + 0.1;
      return;
    }
    // Долгий простой (вкладка без rAF) — не догоняем пачкой нот.
    if (this.nextAt < ctx.currentTime - 0.5) this.nextAt = ctx.currentTime + 0.05;
    while (this.nextAt < ctx.currentTime + LOOKAHEAD) {
      this.note(this.nextAt, night);
      this.nextAt += STEP;
      this.step = (this.step + 1) % 64;
    }
  }

  private note(t: number, night: boolean): void {
    const bar = Math.floor(this.step / 8) % ROOTS.length;
    const beat = this.step % 8;
    const root = ROOTS[bar];
    if (beat === 0) {
      // Бурдон: корень + квинта, на весь такт.
      this.tone('triangle', hz(root, D3), t, STEP * 8, 0.16, undefined, 600, true);
      this.tone('triangle', hz(root + 7, D3), t, STEP * 8, 0.09, undefined, 600, true);
    }
    if (beat === 4) this.tone('triangle', hz(root, D3 / 2), t, STEP * 3, 0.14, undefined, 400, true);
    // Лютня: случайное блуждание по ладу, на сильные доли тяготеет к аккорду.
    const density = night ? 0.35 : 0.6;
    if (Math.random() > (beat % 2 === 0 ? density + 0.2 : density * 0.5)) return;
    this.deg = Math.max(0, Math.min(SCALE.length - 1, this.deg + Math.round((Math.random() - 0.5) * 3)));
    let semi = SCALE[this.deg];
    if (beat === 0) semi = root + 12 * (root < 0 ? 1 : 0);
    this.pluck(hz(semi), t, STEP * (beat % 4 === 0 ? 2.5 : 1.4));
  }

  private pluck(f: number, t: number, dur: number): void {
    this.tone('sawtooth', f, t, dur, 0.09, undefined, 1800, true);
    this.tone('triangle', f * 2, t, dur * 0.5, 0.03, undefined, 3000, true);
  }

  private tone(
    type: OscillatorType,
    f: number,
    t: number,
    dur: number,
    gain: number,
    fEnd?: number,
    lowpass?: number,
    music = false,
  ): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out: AudioNode = o.connect(g);
    if (lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = lowpass;
      out = g.connect(lp);
    }
    out.connect(music ? this.musicBus : this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private hit(t: number, dur: number, gain: number, cutoff: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(lp).connect(g).connect(this.sfxBus);
    src.start(t);
    src.stop(t + dur + 0.02);
  }
}
