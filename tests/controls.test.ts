import { describe, expect, it } from 'vitest';
import { type Scene, cuesBetween, sceneOf } from '../src/audio/cues';
import { parse, serialize } from '../src/core/SaveSystem';
import { Simulation } from '../src/core/Simulation';
import { airDensity } from '../src/sim/Atmosphere';
import { Gamepad, type PadLike, type PadSettings, type Press, STANDARD, padSettings } from '../src/ui/Gamepad';

const pad = (axes: number[], pressed: Record<number, number> = {}, mapping = 'standard'): PadLike => ({
  id: 'Test pad', mapping, connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!pressed[i], value: pressed[i] ?? 0 })),
});
function controller(settings: PadSettings = padSettings(null)) {
  let now: PadLike | null = null;
  const pressed: Press[] = [], g = new Gamepad(settings, () => [now]);
  g.onPress = (p) => pressed.push(p);
  return { g, pressed, show: (p: PadLike | null) => { now = p; g.poll(); } };
}

describe('controller', () => {
  it('flies with the sticks and triggers, and ignores small movements', () => {
    const { g, show } = controller();
    show(pad([0, 0, 0, 0]));
    show(pad([0.05, 1, 0, 0], { 7: 1 }));
    expect(g.motion).toMatchObject({ yaw: 0, pitch: 1, thrust: 1, roll: 0 });
    show(pad([-1, 0, 0, 0], { 4: 1 }));
    expect(g.motion).toMatchObject({ yaw: -1, thrust: 0, roll: -1 });
    show(null);
    expect(g.motion.yaw).toBe(0);
  });
  it('reports each press once', () => {
    const { pressed, show } = controller();
    show(pad([0, 0]));
    show(pad([0, 0], { 0: 1 }));
    show(pad([0, 0], { 0: 1 }));
    show(pad([0, 0], { 0: 1, 9: 1 }));
    expect(pressed).toEqual(['dock', 'pause']);
  });
  it('leaves an axis alone that rests away from the middle until it moves', () => {
    const settings = padSettings({ deadZone: 0.1, maps: { 'Test pad': { ...STANDARD, motions: { ...STANDARD.motions, thrust: { axis: 2 } } } } });
    const { g, show } = controller(settings);
    show(pad([0, 0, -1, 0]));
    expect(g.motion.thrust).toBe(0);
    show(pad([0, 0, -0.4, 0]));
    show(pad([0, 0, -1, 0]));
    expect(g.motion.thrust).toBe(-1);
  });
  it('learns a new axis or button without acting on it', () => {
    const { g, pressed, show } = controller();
    show(pad([0, 0, 0, 0]));
    const learned: unknown[] = [];
    g.learn((a) => learned.push(a));
    show(pad([0, 0, 0, -1]));
    show(pad([0, 0, 0, 0]));
    g.learn((a) => learned.push(a));
    show(pad([0, 0, 0, 0], { 3: 1 }));
    expect(learned).toEqual([{ axis: 3, sign: -1 }, { button: 3 }]);
    expect(pressed).toEqual([]);
  });
  it('survives nonsense in saved settings', () => {
    expect(padSettings({ deadZone: 'x', maps: { a: null, b: { motions: {}, presses: {} } } }).maps).toHaveProperty('b');
    expect(padSettings(undefined).deadZone).toBe(0.12);
  });
});

describe('what can be heard', () => {
  const quiet: Scene = { engine: 0, retro: 0, turn: [0, 0, 0], wind: 0, scan: null, cutting: false, mined: 0, approach: false, berth: null, autopilot: false, target: null, surveys: 0, fuel: 100, hull: 100, impact: Infinity, heat: 0, scooping: false, jump: 0 };
  const change = (a: Partial<Scene>, b: Partial<Scene>, station = false) => cuesBetween({ ...quiet, ...a }, { ...quiet, ...b }, station);
  it('gives each event its sound', () => {
    expect(change({}, {})).toEqual([]);
    expect(change({}, { autopilot: true, target: 'mars' })).toEqual(['engage', 'lock']);
    expect(change({ scan: 0.99 }, { scan: null, surveys: 1 })).toEqual(['scanned']);
    expect(change({ scan: 0.4 }, { scan: null })).toEqual([]);
    expect(change({}, { berth: 'meridian' }, true)).toEqual(['clamp']);
    expect(change({}, { berth: 'ground' })).toEqual(['touchdown']);
    expect(change({ fuel: 15.1 }, { fuel: 14.9 })).toEqual(['lowFuel']);
    expect(change({ hull: 100 }, { hull: 40 })).toEqual([{ hit: 1 }]);
  });
  it('has air where there is air', () => {
    const sim = new Simulation(), density = (id: string, up: number) => airDensity(sim.system.get(id), sim.system.get(id).radius + up);
    expect(density('earth', 0)).toBeGreaterThan(density('mars', 0));
    expect(density('mars', 0)).toBeGreaterThan(0);
    expect(density('moon', 0)).toBe(0);
    expect(density('earth', 2)).toBeLessThan(density('earth', 0));
    expect(density('earth', 200)).toBe(0);
    expect(sceneOf(sim).wind).toBe(0);
  });
});

describe('flights put aside', () => {
  it('can be written out, and taken up again in a game that is already running', () => {
    const a = new Simulation(), b = new Simulation();
    a.setTarget('mars');
    a.state.credits = 4321;
    for (let i = 0; i < 60; i++) a.tick();
    expect(b.load(parse(serialize(a.state))!)).toBe(true);
    expect(b.state).toMatchObject({ credits: 4321, targetId: 'mars', time: a.state.time });
    b.tick();
  });
  it('refuses a ship or a place that does not exist', () => {
    const a = new Simulation(), saved = parse(serialize(a.state))!;
    expect(a.load({ ...saved, ship: { ...saved.ship, refId: 'nowhere' } })).toBe(false);
    expect(a.load({ ...saved, ship: { ...saved.ship, specId: 'nothing' } })).toBe(false);
  });
});
