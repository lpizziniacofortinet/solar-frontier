import type { Settings } from '../core/SaveSystem';
import type { FleetCue } from '../core/FleetDesk';
import type { Cue, Hit, Scene } from './cues';

/** Loops of noise are this long, so that no ear finds the seam. */
const LOOP = 4;
/** The melody of the docking computer: a slow waltz. Semitones from A3, one entry a beat; null holds the note. */
const MELODY = [0, 4, 7, 12, null, 11, 9, null, 7, 4, null, null, 2, 5, 9, 14, null, 12, 11, null, 9, 7, null, null, 9, 12, 16, 17, null, 16, 12, null, 9, 11, null, 7, 5, 9, 12, 11, null, 7, 12, null, null, null, null, null];
/** Chords under it, one for every three beats. */
const CHORDS = [[0, 4, 7], [0, 4, 9], [-3, 4, 9], [0, 4, 7], [2, 5, 9], [2, 7, 11], [2, 5, 11], [0, 4, 7], [-3, 0, 5], [0, 4, 9], [-3, 2, 5], [-5, 2, 7], [-3, 2, 5], [-5, 2, 7], [0, 4, 7], [0, 4, 7]];
const BEAT = 0.62;

interface Loop { level: GainNode; filter: BiquadFilterNode }

/**
 * All the sound of the game, made from noise and plain tones as it plays; there are no recordings.
 * Browsers allow sound only after a press, so nothing exists until `wake` is called from one.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Continuous sounds, which fall silent while the game is paused. */
  private world!: GainNode;
  /** What comes from outside the cabin, and is dull inside it. */
  private hull!: BiquadFilterNode;
  private engine!: Loop;
  private retro!: Loop;
  private jets!: Loop;
  private wind!: Loop;
  private gust!: Loop;
  private rumble!: { level: GainNode; tones: OscillatorNode[] };
  private hum!: GainNode;
  private drive!: { level: GainNode; tones: OscillatorNode[] };
  private scan!: { level: GainNode; tone: OscillatorNode };
  private cutter!: Loop;
  private noise!: AudioBuffer;
  private beat = 0;
  private nextBeat = 0;
  private melody: GainNode | null = null;
  private warnAt = 0;
  private creakAt = 0;
  private lastTurn: [number, number, number] = [0, 0, 0];
  private burst = 0;
  private nextSyllable = 0;

  constructor(private readonly settings: Settings) {}

  get awake(): boolean { return this.ctx?.state === 'running'; }

  /** Call from a press of a key or button. */
  wake(): void {
    if (!this.settings.sound) return;
    try {
      if (!this.ctx) this.build(new AudioContext({ latencyHint: 'interactive' }));
      if (this.ctx!.state === 'suspended') void this.ctx!.resume().catch(() => {});
    } catch { /* no sound here; the game plays on */ }
  }

  /** The page went out of sight, or came back. */
  sleep(hidden: boolean): void {
    if (!this.ctx) return;
    void (hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }

  /** Take over changes to the settings. */
  apply(): void {
    if (this.settings.sound) this.wake();
    if (this.ctx) this.ease(this.master.gain, this.settings.sound ? this.settings.volume ** 2 : 0, 0.05);
  }

  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10; limiter.ratio.value = 8; limiter.connect(ctx.destination);
    this.master = this.gain(this.settings.volume ** 2, limiter);
    this.world = this.gain(0, this.master);
    this.hull = ctx.createBiquadFilter();
    this.hull.type = 'lowpass'; this.hull.frequency.value = 900; this.hull.connect(this.world);

    // Three colours of noise from one walk: the slower it wanders, the deeper it sounds.
    this.noise = ctx.createBuffer(2, ctx.sampleRate * LOOP, ctx.sampleRate);
    const white = this.noise.getChannelData(0), brown = this.noise.getChannelData(1);
    let deep = 0;
    for (let i = 0; i < white.length; i++) { white[i] = Math.random() * 2 - 1; deep = (deep + white[i] * 0.03) / 1.015; brown[i] = deep * 4; }
    // Bend the end of the deep noise to meet its beginning.
    const join = Math.floor(ctx.sampleRate * 0.1), jump = brown[brown.length - 1] - brown[0];
    for (let i = 0; i < join; i++) brown[brown.length - join + i] -= (jump * i) / join;

    this.engine = this.loop(1, 'lowpass', 160, 0.7, this.hull);
    this.retro = this.loop(1, 'bandpass', 420, 0.8, this.hull);
    this.jets = this.loop(0, 'bandpass', 1500, 0.9, this.hull);
    this.wind = this.loop(0, 'bandpass', 380, 0.6, this.hull);
    this.gust = this.loop(1, 'lowpass', 240, 0.5, this.hull);
    this.cutter = this.loop(0, 'bandpass', 640, 5, this.hull);
    const level = this.gain(0, this.hull);
    this.rumble = { level, tones: [31, 31.7, 62.4].map((f, i) => this.tone(i === 2 ? 'sine' : 'triangle', f, this.gain(i === 2 ? 0.35 : 0.8, level))) };
    const whine = this.gain(0, this.world);
    this.drive = { level: whine, tones: [55, 82.6, 110.7].map((f, i) => this.tone(i ? 'sine' : 'triangle', f, this.gain(i ? 0.6 : 0.9, whine))) };
    this.hum = this.gain(0, this.world);
    for (const [f, v] of [[50, 0.5], [100, 0.3], [150, 0.09], [317, 0.025]]) this.tone('sine', f, this.gain(v, this.hum));
    const fan = this.loop(0, 'bandpass', 520, 0.5, this.hum);
    fan.level.gain.value = 0.16;
    const pulse = this.gain(0, this.world);
    this.scan = { level: pulse, tone: this.tone('sine', 520, pulse) };
  }

  private gain(value: number, to: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }
  private tone(type: OscillatorType, frequency: number, to: AudioNode): OscillatorNode {
    const o = this.ctx!.createOscillator();
    o.type = type; o.frequency.value = frequency;
    o.connect(to);
    o.start();
    return o;
  }
  private loop(channel: 0 | 1, type: BiquadFilterType, frequency: number, q: number, to: AudioNode): Loop {
    const ctx = this.ctx!, source = ctx.createBufferSource(), split = ctx.createChannelSplitter(2), filter = ctx.createBiquadFilter();
    source.buffer = this.noise; source.loop = true;
    filter.type = type; filter.frequency.value = frequency; filter.Q.value = q;
    const level = this.gain(0, to);
    source.connect(split); split.connect(filter, channel); filter.connect(level);
    source.start(0, Math.random() * LOOP);
    return { level, filter };
  }
  private ease(p: AudioParam, value: number, seconds: number): void { p.setTargetAtTime(value, this.ctx!.currentTime, seconds); }

  /** Once a drawn frame. */
  update(s: Scene, inside: boolean, paused: boolean, dt: number): void {
    if (!this.ctx || !this.awake) return;
    const now = this.ctx.currentTime;
    this.ease(this.world.gain, paused ? 0 : 1, 0.15);
    this.ease(this.hull.frequency, inside ? 900 : 9000, 0.1);
    const power = Math.min(1, s.engine), extra = Math.max(0, s.engine - 1) / 2;
    this.ease(this.engine.level.gain, 0.42 * Math.sqrt(power) + 0.3 * extra, 0.12);
    this.ease(this.engine.filter.frequency, 190 + 430 * power + 700 * extra, 0.2);
    this.ease(this.rumble.level.gain, 0.22 * power + 0.16 * extra, 0.15);
    this.rumble.tones.forEach((t, i) => this.ease(t.frequency, [31, 31.7, 62.4][i] * (1 + 0.25 * power + 0.35 * extra), 0.3));
    const back = Math.min(1, s.retro);
    this.ease(this.retro.level.gain, 0.6 * Math.sqrt(back), 0.08);
    this.ease(this.retro.filter.frequency, 380 + 260 * back, 0.1);
    // The small thrusters are heard when the turn changes, not while it lasts.
    const change = Math.hypot(...s.turn.map((v, i) => v - this.lastTurn[i])) / Math.max(dt, 1e-3);
    this.lastTurn = s.turn;
    this.burst = Math.max(Math.min(1, change / 5), this.burst * Math.exp(-dt * 9));
    this.ease(this.jets.level.gain, this.burst > 0.04 ? 0.5 * this.burst : 0, 0.03);
    // Air: a hiss that climbs with speed, over a slow buffeting.
    this.ease(this.wind.level.gain, 0.42 * s.wind ** 1.5, 0.25);
    this.ease(this.wind.filter.frequency, 260 + 900 * s.wind, 0.3);
    this.ease(this.gust.level.gain, 0.8 * s.wind * (0.6 + 0.4 * Math.sin(now * 1.7) * Math.sin(now * 0.63)), 0.2);
    this.ease(this.hum.gain, inside ? 0.05 : 0.012, 0.3);
    if (paused) { this.stopMusic(); return; }
    if (s.wind > 0.45 && now > this.creakAt) {
      this.creakAt = now + 1.2 + Math.random() * 5;
      this.creak(0.05 + 0.12 * s.wind);
    }
    this.ease(this.scan.level.gain, s.scan === null ? 0 : 0.045 * (0.55 + 0.45 * Math.sin(now * 14)), 0.03);
    if (s.scan !== null) this.ease(this.scan.tone.frequency, 420 + 380 * s.scan, 0.1);
    const j = s.jump;
    this.ease(this.drive.level.gain, j === 0 ? 0 : j === 2 ? 0.16 : 0.03 + 0.12 * j, j ? 0.1 : 0.4);
    this.drive.tones.forEach((t, i) => this.ease(t.frequency, [55, 82.6, 110.7][i] * (j === 2 ? 1.5 + 0.06 * Math.sin(now * (1.1 + i * 0.4)) : 1 + 2.6 * j * j), 0.12));
    this.ease(this.cutter.level.gain, s.cutting ? 0.7 + 0.2 * Math.sin(now * 37) : 0, 0.05);
    if (s.cutting) this.ease(this.cutter.filter.frequency, 640 + 160 * Math.sin(now * 2.3), 0.1);
    if (s.impact < 5 && now > this.warnAt) {
      this.warnAt = now + (s.impact < 2.5 ? 0.42 : 0.8);
      this.note(740, 0, 0.13, 0.09, 'square'); this.note(554, 0.15, 0.15, 0.09, 'square');
    }
    if (s.heat > 0.8 && now > this.warnAt) {
      this.warnAt = now + (s.heat > 1 ? 0.5 : 1.1);
      this.note(s.heat > 1 ? 988 : 830, 0, 0.09, 0.07, 'square'); this.note(s.heat > 1 ? 988 : 830, 0.13, 0.09, 0.07, 'square');
    }
    if (s.approach && this.settings.music) this.music(now); else this.stopMusic();
  }

  play(cue: Cue | FleetCue | Hit): void {
    if (!this.ctx || !this.awake) return;
    if (typeof cue !== 'string') { this.thud(70, 0.5 * cue.hit + 0.2, 0.5); this.rush(900, 0.4 * cue.hit, 0.35); return this.creak(0.2 * cue.hit); }
    switch (cue) {
      case 'engage': this.note(440, 0, 0.12, 0.07); this.note(587, 0.1, 0.12, 0.07); this.note(880, 0.2, 0.3, 0.07); return;
      case 'disengage': this.note(587, 0, 0.12, 0.06); this.note(392, 0.11, 0.24, 0.06); return;
      case 'lock': this.note(1175, 0, 0.05, 0.05, 'triangle'); this.note(1568, 0.07, 0.09, 0.05, 'triangle'); return;
      case 'scanned': [523, 659, 784, 1047].forEach((f, i) => this.note(f, i * 0.09, 0.35, 0.05)); return;
      case 'scoop': this.rush(700, 0.3, 1.1); this.note(330, 0.1, 0.25, 0.05); this.note(440, 0.3, 0.4, 0.05); return;
      case 'leap': this.thud(38, 0.9, 1.6); this.rush(420, 0.55, 2.2); this.zap(180, 1400, 0.05, 0.7); return;
      case 'arrive': this.thud(52, 0.8, 1.1); this.rush(900, 0.4, 1.4); this.note(294, 0.5, 0.8, 0.04); this.note(440, 0.7, 1.1, 0.04); return;
      case 'load': this.thud(130, 0.22, 0.14); this.rush(1300, 0.1, 0.12); return;
      case 'full': this.note(659, 0, 0.15, 0.06); this.note(880, 0.14, 0.4, 0.06); return;
      case 'clamp': this.thud(58, 0.7, 0.5); this.thud(92, 0.35, 0.18, 0.22); this.rush(2400, 0.10, 0.7, 0.35); return;
      case 'touchdown': this.thud(48, 0.6, 0.55); this.rush(500, 0.22, 0.8, 0.05); this.creak(0.10); return;
      case 'release': this.thud(80, 0.4, 0.25); this.rush(1900, 0.12, 0.5, 0.08); return;
      case 'lowFuel': for (let i = 0; i < 3; i++) this.note(660, i * 0.28, 0.16, 0.07, 'triangle'); return;
      case 'pulse': this.zap(1900, 240, 0.11, 0.13); this.rush(2600, 0.10, 0.05); return;
      case 'shield': this.zap(420, 1300, 0.09, 0.22); this.rush(3400, 0.12, 0.2); return;
      case 'missile': this.rush(620, 0.5, 1.4); this.thud(90, 0.3, 0.2); return;
      case 'boom': this.thud(42, 0.9, 1.3); this.rush(300, 0.6, 1.5); this.rush(1400, 0.25, 0.5); return;
      case 'raiders': for (let i = 0; i < 3; i++) { this.note(392, i * 0.3, 0.13, 0.08, 'square'); this.note(311, i * 0.3 + 0.14, 0.13, 0.08, 'square'); } return;
      case 'empty': for (let i = 0; i < 4; i++) this.note(i % 2 ? 330 : 440, i * 0.24, 0.2, 0.08, 'triangle'); return;
    }
  }

  /** A switch under a finger. */
  click(): void {
    this.rush(3200, 0.13, 0.018);
    this.thud(240, 0.07, 0.03);
  }
  /** Something the ship wants noticed. */
  alert(): void { this.note(494, 0, 0.09, 0.05, 'triangle'); this.note(494, 0.14, 0.12, 0.05, 'triangle'); }

  // --- The pieces -----------------------------------------------------------

  private fade(level: number, at: number, seconds: number, to: AudioNode = this.master): GainNode {
    const g = this.gain(0, to);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + Math.min(0.012, seconds / 4));
    g.gain.exponentialRampToValueAtTime(1e-4, at + seconds);
    return g;
  }
  private note(frequency: number, wait: number, seconds: number, level: number, type: OscillatorType = 'sine', to?: AudioNode): void {
    if (!this.ctx || !this.awake) return;
    const at = this.ctx.currentTime + wait, o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = frequency;
    o.connect(this.fade(level * 2.3, at, seconds, to));
    o.start(at); o.stop(at + seconds + 0.02);
  }
  /** A laser, or a shield that takes one: a tone that slides. */
  private zap(from: number, to: number, level: number, seconds: number): void {
    if (!this.ctx || !this.awake) return;
    const at = this.ctx.currentTime, o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + seconds);
    o.connect(this.fade(level, at, seconds));
    o.start(at); o.stop(at + seconds + 0.02);
  }
  /** Something heavy: a low tone that falls. */
  private thud(frequency: number, level: number, seconds: number, wait = 0): void {
    if (!this.ctx || !this.awake) return;
    const at = this.ctx.currentTime + wait, o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(frequency * 1.9, at);
    o.frequency.exponentialRampToValueAtTime(frequency * 0.7, at + seconds);
    o.connect(this.fade(level, at, seconds));
    o.start(at); o.stop(at + seconds + 0.02);
  }
  /** A burst of air or a scrape. */
  private rush(frequency: number, level: number, seconds: number, wait = 0): void {
    if (!this.ctx || !this.awake) return;
    const at = this.ctx.currentTime + wait, source = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter();
    source.buffer = this.noise; source.loop = true;
    filter.type = 'bandpass'; filter.frequency.value = frequency; filter.Q.value = 0.8;
    source.connect(filter); filter.connect(this.fade(level, at, seconds));
    source.start(at, Math.random() * (LOOP - 1)); source.stop(at + seconds + 0.02);
  }
  /** A radio channel opens, or closes. */
  squelch(open: boolean): void {
    this.rush(1900, open ? 0.16 : 0.12, open ? 0.12 : 0.07);
    if (open) { this.note(1320, 0.1, 0.05, 0.035, 'triangle'); this.note(1760, 0.17, 0.07, 0.035, 'triangle'); } else this.note(990, 0.04, 0.06, 0.03, 'triangle');
  }

  /** A voice too faint to make out, one syllable at a time. Call while somebody talks. */
  speak(face: string): void {
    if (!this.ctx || !this.awake) return;
    const now = this.ctx.currentTime;
    if (now < this.nextSyllable) return;
    const high = face.endsWith('a'), seconds = 0.07 + Math.random() * 0.09, at = now + 0.01;
    // A short breath now and then.
    this.nextSyllable = now + seconds + (Math.random() < 0.14 ? 0.22 : 0.02);
    const voice = this.ctx.createOscillator(), pitch = (high ? 205 : 112) * (0.88 + Math.random() * 0.3), out = this.fade(0.075, at, seconds);
    voice.type = 'sawtooth';
    voice.frequency.setValueAtTime(pitch, at);
    voice.frequency.linearRampToValueAtTime(pitch * (0.9 + Math.random() * 0.14), at + seconds);
    // Two resonances make a vowel; a radio lets little else through.
    for (const [low, span] of [[420, 420], [1100, 1100]]) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = (low + Math.random() * span) * (high ? 1.15 : 1); f.Q.value = 5;
      voice.connect(f); f.connect(out);
    }
    voice.start(at); voice.stop(at + seconds + 0.03);
  }

  /** Metal that gives a little. */
  private creak(level: number): void {
    if (!this.ctx || !this.awake) return;
    const at = this.ctx.currentTime, seconds = 0.25 + Math.random() * 0.5, o = this.ctx.createOscillator(), body = this.ctx.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(38 + Math.random() * 30, at);
    o.frequency.linearRampToValueAtTime(24 + Math.random() * 50, at + seconds);
    body.type = 'bandpass'; body.frequency.value = 280 + Math.random() * 420; body.Q.value = 9;
    o.connect(body); body.connect(this.fade(level, at, seconds));
    o.start(at); o.stop(at + seconds + 0.02);
  }

  private music(now: number): void {
    if (!this.melody) {
      this.melody = this.gain(0, this.world);
      this.ease(this.melody.gain, 1, 0.8);
      this.beat = 0;
      this.nextBeat = now + 0.6;
    }
    // Written a little ahead, so that a slow frame does not break the rhythm.
    while (this.nextBeat < now + 0.25) {
      const pitch = (semitones: number) => 220 * 2 ** (semitones / 12), wait = this.nextBeat - now;
      const step = this.beat % MELODY.length, chord = CHORDS[Math.floor(step / 3)], tune = MELODY[step];
      if (tune !== null) { this.note(pitch(tune + 12), wait, 1.5, 0.045, 'triangle', this.melody); this.note(pitch(tune + 24), wait, 0.7, 0.012, 'sine', this.melody); }
      if (step % 3 === 0) this.note(pitch(chord[0] - 12), wait, 1.8, 0.075, 'sine', this.melody);
      else for (const c of chord.slice(1)) this.note(pitch(c), wait, 0.8, 0.02, 'triangle', this.melody);
      this.beat++;
      this.nextBeat += BEAT;
    }
  }
  private stopMusic(): void {
    const { melody } = this;
    if (!melody) return;
    this.melody = null;
    this.ease(melody.gain, 0, 0.35);
    setTimeout(() => melody.disconnect(), 2500);
  }
}
