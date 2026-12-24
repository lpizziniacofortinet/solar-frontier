import { clamp } from '../sim/math';

/** The things a stick can do, each from -1 to 1. */
export type Motion = 'thrust' | 'pitch' | 'yaw' | 'roll' | 'lookX' | 'lookY';
export type Press = 'boost' | 'dock' | 'stop' | 'autopilot' | 'target' | 'pages' | 'pause' | 'faster' | 'slower' | 'scan' | 'view' | 'ahead';

/** An axis, or two buttons that pull opposite ways. `flip` turns it round. */
export type Source = { axis: number; flip?: boolean } | { plus: number; minus: number; flip?: boolean };
export interface PadMap { motions: Record<Motion, Source | null>; presses: Record<Press, number | null> }

/** Each with its name, and which way to move it when it is being set. */
export const MOTIONS: [Motion, string, string, string][] = [
  ['thrust', 'Thrust', 'Open the throttle', 'Now reverse'], ['pitch', 'Pitch', 'Pull back', 'Now push forward'], ['yaw', 'Turn', 'Push right', 'Now left'],
  ['roll', 'Roll', 'Lean right', 'Now left'], ['lookX', 'Look sideways', 'Push right', 'Now left'], ['lookY', 'Look up, down', 'Pull down', 'Now up'],
];
export const PRESSES: [Press, string][] = [
  ['dock', 'Dock, land; choose on a page'], ['stop', 'Stop; close a page'], ['autopilot', 'Autopilot'], ['target', 'Target ahead'], ['boost', 'Boost'], ['scan', 'Scan'],
  ['view', 'Cockpit, outside'], ['ahead', 'Look straight ahead'], ['faster', 'Time faster; up on a page'], ['slower', 'Time slower; down on a page'], ['pages', 'Navigation page'], ['pause', 'Pause'],
];

/** The usual controller with two sticks and triggers. */
export const STANDARD: PadMap = {
  motions: { thrust: { plus: 7, minus: 6 }, pitch: { axis: 1 }, yaw: { axis: 0 }, roll: { plus: 5, minus: 4 }, lookX: { axis: 2 }, lookY: { axis: 3 } },
  presses: { dock: 0, stop: 1, autopilot: 2, target: 3, boost: 10, ahead: 11, pages: 8, pause: 9, faster: 12, slower: 13, scan: 14, view: 15 },
};
/** Anything else, such as a joystick: sticks lean sideways to roll, and the rest is for the pilot to set. */
export const JOYSTICK: PadMap = {
  motions: { thrust: null, pitch: { axis: 1 }, yaw: { axis: 5 }, roll: { axis: 0 }, lookX: null, lookY: null },
  presses: { dock: 1, stop: 2, autopilot: 3, target: 0, boost: 4, ahead: null, pages: 5, pause: null, faster: 6, slower: 7, scan: null, view: null },
};

export interface PadSettings { deadZone: number; maps: Record<string, PadMap> }

/** What the browser reports, cut down to what is used, so that tests can make one up. */
export interface PadLike { id: string; mapping: string; connected: boolean; axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] }

const read = (): (PadLike | null)[] => {
  // A page inside another page may not be allowed to ask.
  try { return [...(navigator.getGamepads?.() ?? [])]; } catch { return []; }
};

/** Controllers and joysticks. Read once a frame; the browser sends no events for them. */
export class Gamepad {
  readonly motion: Record<Motion, number> = { thrust: 0, pitch: 0, yaw: 0, roll: 0, lookX: 0, lookY: 0 };
  boost = false;
  /** With enemies about, the button that docks fires the lasers instead. */
  armed = false;
  fire = false;
  onPress: (press: Press) => void = () => {};
  /** The controller in use came, went or changed. */
  onChange: () => void = () => {};
  pad: PadLike | null = null;
  private held = new Set<number>();
  /** An axis counts once it has been seen to move, so that a throttle left half open does not send the ship off. */
  private readonly rest = new Map<number, number>();
  private readonly live = new Set<number>();
  private learning: { from: number[]; done: (s: { axis: number; sign: number } | { button: number }) => void } | null = null;

  constructor(private readonly settings: PadSettings, private readonly source: () => (PadLike | null)[] = read) {}

  get map(): PadMap {
    const { pad } = this;
    if (!pad) return STANDARD;
    return this.settings.maps[pad.id] ?? (pad.mapping === 'standard' ? STANDARD : JOYSTICK);
  }
  /** Change the controls of the controller in use; null puts its own back. */
  setMap(map: PadMap | null): void {
    if (!this.pad) return;
    if (map) this.settings.maps[this.pad.id] = map; else delete this.settings.maps[this.pad.id];
    this.onChange();
  }

  /** Report the next axis moved or button pressed, and do nothing else with it. */
  learn(done: NonNullable<Gamepad['learning']>['done']): void { this.learning = this.pad ? { from: [...this.pad.axes], done } : null; }
  forget(): void { this.learning = null; }

  poll(): void {
    const pads = this.source().filter((p): p is PadLike => !!p?.connected);
    // Whichever is touched takes over from one that lies idle.
    const pad = pads.find((p) => p.id !== this.pad?.id && p.buttons.some((b) => b.pressed)) ?? pads.find((p) => p.id === this.pad?.id) ?? pads[0] ?? null;
    const changed = pad?.id !== this.pad?.id;
    this.pad = pad;
    if (changed) {
      this.rest.clear(); this.live.clear(); this.learning = null;
      this.held = new Set(pad?.buttons.flatMap((b, i) => (b.pressed ? [i] : [])));
      this.onChange();
    }
    const { motion } = this;
    if (!pad) { for (const m of Object.keys(motion) as Motion[]) motion[m] = 0; this.boost = this.fire = false; return; }
    pad.axes.forEach((v, i) => {
      if (!this.rest.has(i)) { this.rest.set(i, v); if (Math.abs(v) < 0.25) this.live.add(i); }
      if (Math.abs(v - this.rest.get(i)!) > 0.2) this.live.add(i);
    });
    const fresh = pad.buttons.flatMap((b, i) => ((b.pressed || b.value > 0.5) && !this.held.has(i) ? [i] : []));
    this.held = new Set(pad.buttons.flatMap((b, i) => (b.pressed || b.value > 0.5 ? [i] : [])));

    if (this.learning) {
      for (const m of Object.keys(motion) as Motion[]) motion[m] = 0;
      this.boost = false;
      const { from, done } = this.learning, moved = pad.axes.findIndex((v, i) => Math.abs(v - (from[i] ?? 0)) > 0.6);
      if (moved < 0 && !fresh.length) return;
      this.learning = null;
      done(fresh.length ? { button: fresh[0] } : { axis: moved, sign: Math.sign(pad.axes[moved] - from[moved]) });
      return;
    }
    const map = this.map;
    for (const m of Object.keys(motion) as Motion[]) motion[m] = this.value(pad, map.motions[m]);
    const { boost, dock } = map.presses;
    this.boost = boost !== null && this.held.has(boost);
    this.fire = this.armed && dock !== null && this.held.has(dock);
    for (const i of fresh) for (const [press] of PRESSES) if (map.presses[press] === i && press !== 'boost') this.onPress(press);
  }

  private value(pad: PadLike, s: Source | null): number {
    if (!s) return 0;
    const raw = 'axis' in s ? (this.live.has(s.axis) ? pad.axes[s.axis] ?? 0 : 0) : (pad.buttons[s.plus]?.value ?? 0) - (pad.buttons[s.minus]?.value ?? 0);
    const dead = this.settings.deadZone, a = clamp((Math.abs(raw) - dead) / (1 - dead), 0, 1);
    // Fine near the middle, full at the edge. A trigger is even all the way.
    return Math.sign(raw) * ('axis' in s ? a * (0.35 + 0.65 * a) : a) * (s.flip ? -1 : 1);
  }
}

/** Keep only what makes sense of controller settings that were saved by hand or by another version. */
export function padSettings(value: unknown): PadSettings {
  const v = (value ?? {}) as Partial<PadSettings>;
  const maps = Object.entries(v.maps ?? {}).filter(([, m]) => m && typeof m === 'object' && m.motions && m.presses)
    .map(([id, m]) => [id, { motions: { ...JOYSTICK.motions, ...m.motions }, presses: { ...JOYSTICK.presses, ...m.presses } }]);
  return { deadZone: Number.isFinite(v.deadZone) ? clamp(v.deadZone!, 0, 0.5) : 0.12, maps: Object.fromEntries(maps) };
}
