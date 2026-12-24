import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../src/core/SaveSystem';
import { Simulation } from '../src/core/Simulation';
import { SHIPS } from '../src/data/ships';
import { STATIONS } from '../src/data/stations';
import { UPGRADES } from '../src/data/upgrades';
import { airDensity, scoopingRadius } from '../src/sim/Atmosphere';
import { load } from '../src/sim/Inventory';
import { addScaled, cross, length, lookAlong, normalize, scale, vec } from '../src/sim/math';
import { SPACECRAFT, specOf, tradeIn } from '../src/sim/Spacecraft';

const run = (sim: Simulation, seconds: number, until: () => boolean = () => false) => {
  for (let i = 0; i < seconds * 60; i++) { if (until()) return true; sim.tick(); }
  return false;
};
const dockAt = (sim: Simulation, id: string) => {
  Object.assign(sim.state.ship, { refId: id, position: vec(2.5, 0, 0), velocity: vec() });
  sim.dockOrLaunch();
  expect(run(sim, 90, () => sim.state.docked === id)).toBe(true);
};
/** Level flight at a height and speed over a body. */
const flyOver = (id: string, height: number, speed: number, specId = 'wayfarer') => {
  const sim = new Simulation(), body = sim.system.get(id);
  const up = normalize(vec(1, 0.2, 0.3)), along = normalize(cross(vec(0, 1, 0), up));
  Object.assign(sim.state.ship, { refId: id, position: scale(up, body.radius + height), velocity: scale(along, speed), attitude: lookAlong(along), specId });
  return sim;
};

describe('the fleet', () => {
  it('is on sale somewhere, and every ship has its own strengths', () => {
    const stations = new Set(STATIONS.map((s) => s.body.id));
    for (const s of SHIPS) {
      expect(s.yards.length).toBeGreaterThan(0);
      for (const y of s.yards) expect(stations.has(y)).toBe(true);
      for (const o of SHIPS) if (o !== s && o.price > s.price) {
        // Nothing dear is worse in every way than something cheap.
        expect([o.acceleration > s.acceleration, o.cargo > s.cargo, o.deltaV > s.deltaV, o.armour > s.armour].some(Boolean)).toBe(true);
      }
    }
  });

  it('trades a ship in with its parts, carries the cargo over and never loses money for the yard', () => {
    const sim = new Simulation(), { state } = sim;
    dockAt(sim, 'meridian');
    state.credits = 200_000;
    sim.trade.buyUpgrade('hold');
    load(state.cargo, 'food', 24, 100);
    expect(sim.trade.shipRefusal('swallow')).toMatch(/24 t of cargo/);
    expect(sim.trade.shipRefusal('atlas')).toBe('Not sold here');
    const wealth = state.credits + tradeIn(state.ship);
    sim.trade.buyShip('packhorse');
    expect(state.ship.specId).toBe('packhorse');
    expect(state.ship.upgrades).toEqual({});
    expect(state.credits).toBe(wealth - SPACECRAFT.packhorse.price);
    expect(state.cargo.food.tonnes).toBe(24);
    expect(state.credits + tradeIn(state.ship)).toBeLessThan(wealth);
    const worn = tradeIn(state.ship);
    state.ship.hull = 40;
    expect(tradeIn(state.ship)).toBeLessThan(worn);
    const back = new Simulation(parse(serialize(state))!);
    expect(specOf(back.state.ship).cargo).toBe(80);
  });

  it('does not sell on credit', () => {
    const sim = new Simulation();
    dockAt(sim, 'meridian');
    sim.trade.buyShip('packhorse');
    expect(sim.state.ship.specId).toBe('wayfarer');
    expect(sim.trade.shipRefusal('packhorse')).toMatch(/more$/);
  });

  it.each(SHIPS.map((s) => s.id))('flies, docks, lands and takes off as %s', (id) => {
    const sim = new Simulation(), { state } = sim;
    state.ship.specId = id;
    for (const u of UPGRADES) state.ship.upgrades[u.kind] = 2;
    sim.setTarget('meridian');
    sim.toggleAutopilot();
    sim.setWarp(10_000);
    expect(run(sim, 300, () => state.docked === 'meridian')).toBe(true);
    sim.setTarget('woomera');
    sim.toggleAutopilot();
    expect(run(sim, 400, () => state.docked === 'woomera')).toBe(true);
    expect(state.ship.hull).toBe(100);
  });
});

describe('air', () => {
  it('slows a ship, heats a fast one and leaves airless worlds alone', () => {
    const earth = flyOver('earth', 4, 6), moon = flyOver('moon', 4, 6);
    for (const s of [earth, moon]) { s.state.assist = false; run(s, 5); }
    expect(length(earth.state.ship.velocity)).toBeLessThan(5.5);
    expect(earth.state.ship.heat).toBeGreaterThan(30);
    expect(length(moon.state.ship.velocity)).toBeGreaterThan(5.9);
    expect(moon.state.ship.heat).toBe(0);
  });

  it('warns, then burns a ship that dives in much too fast, and cools it later', () => {
    const sim = flyOver('earth', 25, 12), { ship } = sim.state;
    ship.attitude = lookAlong(normalize(addScaled(ship.velocity, ship.position, -0.004)));
    sim.input = { ...sim.input, thrust: 1, boost: true };
    run(sim, 6);
    expect(sim.events.some((e) => /getting hot/.test(e.text))).toBe(true);
    expect(sim.state.ship.hull).toBeLessThan(100);
    const hot = sim.state.ship.heat;
    sim.input = { ...sim.input, thrust: 0, boost: false };
    sim.stop();
    run(sim, 200);
    expect(sim.state.ship.heat).toBeLessThan(hot * 0.1);
  });

  it('is no danger to a pilot who cruises low over the ground', () => {
    for (const id of ['earth', 'venus', 'titan', 'mars']) for (const height of [4, 15, 40]) {
      const sim = flyOver(id, height, 1);
      sim.toggleCruise();
      let peak = 0;
      run(sim, 60, () => { peak = Math.max(peak, sim.state.ship.heat); return false; });
      expect(peak).toBeLessThan(75);
      expect(sim.state.ship.hull).toBe(100);
    }
  });
});

describe('fuel scooping', () => {
  it.each(['jupiter', 'saturn', 'uranus', 'neptune', 'sun'])('fills the tank at %s with a scoop, and not without', (id) => {
    for (const fitted of [1, 0]) {
      const sim = flyOver(id, 0, 4), { ship } = sim.state, body = sim.system.get(id);
      ship.position = scale(normalize(ship.position), scoopingRadius(body) * 1.002);
      ship.upgrades = fitted ? { scoop: 1 } : {};
      ship.fuel = 20;
      sim.toggleCruise();
      const filled = run(sim, 600, () => ship.fuel >= 99.9);
      expect(filled).toBe(!!fitted);
      expect(ship.hull).toBe(100);
    }
  });

  it('lets cruise take the ship down from orbit height by itself', () => {
    const sim = flyOver('jupiter', 6000, 0), { ship } = sim.state;
    ship.upgrades = { scoop: 1 };
    ship.fuel = 50;
    const up = normalize(ship.position), along = normalize(cross(vec(0, 1, 0), up));
    ship.attitude = lookAlong(normalize(addScaled(scale(along, 0.55), up, -1)));
    sim.toggleCruise();
    sim.setWarp(100);
    expect(run(sim, 400, () => ship.fuel >= 99.9)).toBe(true);
    expect(ship.hull).toBe(100);
    expect(airDensity(sim.system.get('jupiter'), length(ship.position))).toBeGreaterThan(0.01);
  });
});
