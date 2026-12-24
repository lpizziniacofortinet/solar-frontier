import { describe, expect, it } from 'vitest';
import type { GameState } from '../src/core/GameState';
import { LONGEST } from '../src/core/SaveCheck';
import { parse, serialize } from '../src/core/SaveSystem';
import { Simulation } from '../src/core/Simulation';
import { AU } from '../src/sim/constants';
import { load } from '../src/sim/Inventory';
import { vec } from '../src/sim/math';
import { chartOf } from '../src/sim/Sector';

/** Flights with something in nearly every field of the state. */
const flights: Record<string, () => Simulation> = {
  'a pilot in dock with jobs': () => {
    const sim = new Simulation(), { state } = sim;
    Object.assign(state, { docked: 'meridian', reputation: 100, credits: 500_000, rigsAboard: 1 });
    state.ship.refId = 'meridian';
    sim.trade.buyUpgrade('hold');
    sim.trade.buy('food', 3);
    sim.trade.sell('food', 1);
    for (const o of sim.jobs.offers()) if (!sim.jobs.refusal(o)) sim.jobs.accept(o.id);
    state.surveys = { mars: { time: state.time, value: 900, sold: false } };
    state.rigs = [{ id: 1, bodyId: 'moon', site: vec(0, 1, 0), good: 'metals', rate: 0.5, stored: 2, left: 300, since: state.time }];
    return sim;
  },
  'a fight': () => {
    const sim = new Simulation(), { state } = sim;
    Object.assign(state.ship, { refId: 'sun', position: vec(0.8 * AU, 0.02 * AU, 0.5 * AU), velocity: vec(1, 0, 0) });
    load(state.cargo, 'rare', 16, 900);
    sim.fleet.ambush();
    for (let i = 0; i < 60; i++) sim.tick();
    return sim;
  },
  'a trip by autopilot': () => {
    const sim = new Simulation();
    sim.setTarget('mars');
    sim.toggleAutopilot();
    for (let i = 0; i < 300; i++) sim.tick();
    return sim;
  },
  'a jump from another star': () => {
    const sim = new Simulation(), { state } = sim, star = 'alpha-centauri';
    sim.travel(star);
    state.ship.refId = chartOf(star).stations[0].body.parent!;
    state.jump = { to: 'sol', phase: 'charge', left: 6 };
    state.cloud = { at: vec(AU, 0, 0), time: state.time };
    state.visited.push(chartOf(star).stations[0].body.id);
    return sim;
  },
};

const NASTY: unknown[] = [null, undefined, true, 0, -1, 1e308, '', 'constructor', '__proto__', 'nowhere', '<img src=x onerror=alert(1)>', 'x'.repeat(5000), [], [null], {}, { a: 1 }];
/** Every place in the data where something else could stand. */
function* spots(node: unknown, path: string[] = []): Generator<string[]> {
  if (path.length) yield path;
  if (node && typeof node === 'object') for (const [key, value] of Object.entries(node)) yield* spots(value, [...path, key]);
}
const spoil = (text: string, path: string[], value: unknown): string => {
  const data = JSON.parse(text);
  let at = data.state;
  for (const key of path.slice(0, -1)) at = at[key];
  at[path[path.length - 1]] = value;
  return JSON.stringify(data);
};

describe('saves from other people', () => {
  it.each(Object.keys(flights))('come back as they were: %s', (name) => {
    const { state } = flights[name]();
    expect(parse(serialize(state))).toEqual(JSON.parse(JSON.stringify(state)));
  });

  it.each(Object.keys(flights))('cannot stop the game, whatever is in them: %s', (name) => {
    const text = serialize(flights[name]().state), sim = new Simulation(), wrong: string[] = [];
    for (const path of spots(JSON.parse(text).state)) for (const value of NASTY) {
      const state = parse(spoil(text, path, value));
      if (!state) continue;
      const what = `${path.join('.')} = ${JSON.stringify(value)?.slice(0, 40)}`;
      try {
        if (!sim.load(state)) continue;
        for (let i = 0; i < 2; i++) sim.tick();
        const { ship, credits, time } = sim.state;
        if (![ship.position.x, ship.velocity.x, ship.attitude.w, ship.fuel, ship.hull, credits, time].every(Number.isFinite)) wrong.push(`${what}: numbers lost`);
        if (!parse(serialize(sim.state))) wrong.push(`${what}: cannot be saved again`);
      } catch (e) { wrong.push(`${what}: ${(e as Error).message}`); }
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('leave the page itself alone, and are not read when far too long', () => {
    const text = serialize(new Simulation().state);
    const sly = text.replace('"cargo":{}', '"cargo":{"__proto__":{"tonnes":1,"cost":1}},"__proto__":{"polluted":1},"extra":1');
    const state = parse(sly) as GameState & { extra?: number; polluted?: number };
    expect(state.extra ?? state.polluted ?? ({} as { polluted?: number }).polluted).toBeUndefined();
    expect(state.cargo).toEqual({});
    expect(parse(text + ' '.repeat(LONGEST))).toBeNull();
  });
});
