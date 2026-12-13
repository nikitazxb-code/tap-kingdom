import { MUSIC, VOICES } from '../data/music';

/**
 * SFX синтезируются WebAudio (без файлов); музыка — зацикленный трек из data/music.ts.
 * Контекст создаётся и музыка грузится только после первого жеста (политика автоплея),
 * поэтому в начальную загрузку не входят. Всё косметическое, поэтому обычный Math.random.
 */
export type Sfx = 'tap' | 'crit' | 'build' | 'upgrade' | 'epoch' | 'event' | 'ui' | 'season' | 'coin';

/** Причины тишины: реклама, свёрнуто, площадка выключила звук. */
export type MuteReason = 'ad' | 'hidden' | 'platform';

const hz = (semi: number, base: number) => base * Math.pow(2, semi / 12);

/** Части трека склеиваются байтами: кадры ADTS самодостаточны. */
async function loadMusic(): Promise<AudioBuffer> {
  const parts = await Promise.all(
    Array.from({ length: MUSIC.parts }, (_, i) =>
      fetch(MUSIC.url(i)).then((r) => {
        if (!r.ok) throw new Error(`music part ${i}: ${r.status}`);
        return r.arrayBuffer();
      }),
    ),
  );
  const all = new Uint8Array(parts.reduce((a, p) => a + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    all.set(new Uint8Array(p), at);
    at += p.byteLength;
  }
  // Отдельный контекст с низкой частотой: буфер в памяти меньше, играет он в любом.
  return new OfflineAudioContext(2, 1, MUSIC.decodeRate).decodeAudioData(all.buffer);
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private moodGain!: GainNode;
  private noise!: AudioBuffer;
  private vol = { sound: 0.8, music: 0.5 };
  private muted = new Set<MuteReason>();
  private lastTap = 0;
  private voices: AudioBuffer | null = null;
  private lastVoice = -1;
  private voiceSrc: AudioBufferSourceNode | null = null;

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
    this.apply();
    loadMusic()
      .then((buf) => this.startMusic(buf))
      .catch((e) => console.warn('music', e));
    fetch(VOICES.url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => (this.voices = buf))
      .catch((e) => console.warn('voices', e));
  };

  /** Случайная фраза жителя (не та же, что прошлая); новая обрывает старую. */
  voice(): void {
    const ctx = this.ctx;
    const buf = this.voices;
    if (!ctx || !buf || ctx.state !== 'running' || this.vol.sound <= 0) return;
    const n = VOICES.clips.length;
    let i = Math.floor(Math.random() * n);
    if (i === this.lastVoice) i = (i + 1) % n;
    this.lastVoice = i;
    const [a, b] = VOICES.clips[i];
    this.voiceSrc?.stop();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Чуть разный тембр — чтобы девять фраз не приедались.
    src.playbackRate.value = 0.94 + Math.random() * 0.14;
    const g = ctx.createGain();
    g.gain.value = VOICES.gain;
    src.connect(g).connect(this.sfxBus);
    src.start(ctx.currentTime, a, b - a);
    this.voiceSrc = src;
  }

  private startMusic(buf: AudioBuffer): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = MUSIC.loopStart;
    src.loopEnd = MUSIC.loopEnd;
    src.connect(this.musicBus);
    // Мягкое появление: трек мог догрузиться посреди игры.
    this.musicBus.gain.cancelScheduledValues(ctx.currentTime);
    this.musicBus.gain.setValueAtTime(0, ctx.currentTime);
    this.musicBus.gain.linearRampToValueAtTime(this.musicLevel(), ctx.currentTime + 1.5);
    src.start();
  }

  private musicLevel(): number {
    // Громкость в квадрате — ползунок ощущается линейнее.
    return this.vol.music * this.vol.music * MUSIC.gain;
  }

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
    this.sfxBus.gain.value = this.vol.sound * this.vol.sound * 0.9;
    this.musicBus.gain.setTargetAtTime(this.musicLevel(), ctx.currentTime, 0.05);
    // Пауза контекста останавливает и трек на месте: после рекламы музыка продолжится.
    const silent = this.muted.size > 0;
    if (silent && ctx.state === 'running') void ctx.suspend();
    if (!silent && ctx.state !== 'running') void ctx.resume();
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

  /** Ночью и зимой музыка тише (TZ §9). */
  update(night: boolean, winter: boolean): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const mood = (night ? 0.7 : 1) * (winter ? 0.85 : 1);
    this.moodGain.gain.setTargetAtTime(mood, ctx.currentTime, 1.5);
  }

  private tone(
    type: OscillatorType,
    f: number,
    t: number,
    dur: number,
    gain: number,
    fEnd?: number,
    lowpass?: number,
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
    out.connect(this.sfxBus);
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
