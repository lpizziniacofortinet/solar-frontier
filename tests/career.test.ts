import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../src/core/SaveSystem';
import { START_TIME, Simulation } from '../src/core/Simulation';
import { STATIONS } from '../src/data/stations';
import { SURVEYS } from '../src/data/surveys';
import { UPGRADES } from '../src/data/upgrades';
import { DAY } from '../src/sim/constants';
import { orbitOf } from '../src/sim/FlightPhysics';
import { load } from '../src/sim/Inventory';
import { length, vec } from '../src/sim/math';
import { type Mission, type MissionKind, berth, nextStop, offersAt } from '../src/sim/Missions';
import { courseTo } from '../src/sim/Navigation';
import { SolarSystem } from '../src/sim/SolarSystem';
import { specOf } from '../src/sim/Spacecraft';

const system = new SolarSystem();
const stations = STATIONS.map((s) => s.body.id);

const run = (sim: Simulation, seconds: number, until: () => boolean) => {
  for (let i = 0; i < seconds * 60; i++) { if (until()) return; sim.tick(); }
  throw new Error('timed out');
};
const berthAt = (sim: Simulation, id: string) => {
  Object.assign(sim.state.ship, { refId: id, position: vec(2.5, 0, 0), velocity: vec() });
  sim.useComputer();
  run(sim, 90, () => sim.state.docked === id);
};
const fly = (sim: Simulation, id: string) => {
  sim.setTarget(id);
  sim.toggleAutopilot();
  sim.setWarp(10_000);
  run(sim, 300, () => !sim.state.autopilot && !sim.state.docking);
};
const goTo = (sim: Simulation, id: string) => {
  fly(sim, id);
  if (!sim.state.docked) sim.useComputer();
  run(sim, 90, () => sim.state.docked === id);
};
/** Dock somewhere on a day when the board has a job of this kind, and take it. */
const take = (kind: MissionKind, from = 'meridian', wanted: (m: Mission) => boolean = () => true): [Simulation, Mission] => {
  for (let day = 0; day < 400; day += 2) {
    const m = offersAt(system, from, START_TIME + day * DAY + 600).find((o) => o.kind === kind && o.standing === 0 && wanted(o));
    if (!m) continue;
    const sim = new Simulation();
    sim.state.time = START_TIME + day * DAY;
    sim.eph = sim.system.ephemeris(sim.state.time);
    berthAt(sim, from);
    if (!sim.jobs.offers().some((o) => o.id === m.id)) continue;
    sim.jobs.accept(m.id);
    expect(sim.state.missions.active).toHaveLength(1);
    return [sim, m];
  }
  throw new Error(`no ${kind} job found`);
};

describe('job boards', () => {
  it('are the same whenever they are read, always varied and always sensible', () => {
    for (const s of stations) for (let d = 0; d < 300; d += 11) {
      const time = START_TIME + d * DAY;
      const offers = offersAt(system, s, time);
      expect(offersAt(system, s, time)).toEqual(offers);
      expect(new Set(offers.map((o) => o.kind)).size).toBeGreaterThanOrEqual(8);
      for (const m of offers) {
        expect(m.reward).toBeGreaterThan(200);
        expect(m.reward).toBeLessThan(25_000);
        expect(m.to === s).toBe(['survey', 'collection', 'rescue', 'bounty'].includes(m.kind));
        if (!m.standing) expect(berth(m)).toBeLessThanOrEqual(20);
        for (const id of m.stops) expect(system.has(id)).toBe(true);
        expect(new Set(m.stops).size).toBe(m.stops.length);
      }
    }
  });
  it('replace jobs over the days, a few at a time', () => {
    const at = (h: number) => offersAt(system, 'meridian', START_TIME + h * 3600).map((o) => o.id);
    const kept = at(24).filter((id) => at(0).includes(id)).length;
    expect(kept).toBeGreaterThan(2);
    expect(at(24 * 12).filter((id) => at(0).includes(id))).toHaveLength(0);
  });
});

describe('missions', () => {
  it.each(['delivery', 'passengers', 'emergency'] as const)('%s: loads, arrives in time and pays', (kind) => {
    for (const from of ['meridian', 'galileo']) {
      const [sim, m] = take(kind, from);
      expect(sim.trade.cargoFree).toBe(20 - berth(m));
      expect(sim.state.targetId).toBe(m.to);
      const before = sim.state.credits;
      goTo(sim, m.to);
      expect(sim.state.missions.active).toHaveLength(0);
      expect(sim.state.credits).toBe(before + m.reward);
      expect(sim.state.reputation).toBe(m.honour);
      expect(sim.trade.cargoFree).toBe(20);
    }
  });

  it('survey: scan, then bring the results back', () => {
    const [sim, m] = take('survey');
    const body = m.stops[0];
    fly(sim, body);
    expect(sim.surveyor.inRange).toBe(body);
    sim.surveyor.toggle();
    sim.setWarp(10_000);
    run(sim, 20, () => !sim.state.scan);
    expect(sim.state.surveys[body].value).toBe(SURVEYS[body].value);
    expect(nextStop(sim.state.missions.active[0])).toBe('meridian');
    const before = sim.state.credits;
    goTo(sim, 'meridian');
    expect(sim.state.credits).toBe(before + m.reward);
    sim.surveyor.sell();
    sim.surveyor.sell();
    expect(sim.state.credits).toBe(before + m.reward + SURVEYS[body].value);
  });

  it('time trial: can be won on autopilot', () => {
    for (const from of ['meridian', 'huygens']) {
      const [sim, m] = take('race', from);
      const before = sim.state.credits;
      for (const stop of m.stops) fly(sim, stop);
      expect(sim.state.credits).toBe(before + m.reward);
    }
  });

  it('goods wanted: handed over by choice', () => {
    const [sim, m] = take('collection');
    const before = sim.state.credits;
    sim.jobs.handOver(m.id);
    expect(sim.state.missions.active).toHaveLength(1);
    load(sim.state.cargo, m.good!, m.tonnes, 100);
    sim.jobs.handOver(m.id);
    expect(sim.state.credits).toBe(before + m.reward);
    expect(sim.state.cargo[m.good!]).toBeUndefined();
  });

  it('fails when time runs out, without skipping past the deadline unseen', () => {
    const [sim, m] = take('passengers');
    sim.state.reputation = 10;
    sim.mapOpen = true;
    sim.setWarp(1_000_000);
    run(sim, 60, () => sim.state.missions.active.length === 0);
    expect(sim.state.time - START_TIME).toBeGreaterThan(m.allowance);
    expect(sim.state.reputation).toBe(6);
    expect(sim.trade.cargoFree).toBe(20);
    expect(sim.state.missions.record[0].success).toBe(false);
  });

  it('refuses jobs beyond the hold or the pilot\'s standing', () => {
    const sim = new Simulation();
    berthAt(sim, 'meridian');
    const m = sim.jobs.offers().find((o) => o.standing > 0)!;
    sim.jobs.accept(m.id);
    expect(sim.state.missions.active).toHaveLength(0);
    load(sim.state.cargo, 'food', 20, 1);
    const d = sim.jobs.offers().find((o) => o.kind === 'delivery' && !o.standing)!;
    expect(sim.jobs.refusal(d)).toMatch(/t free/);
  });
});

describe('shipyard', () => {
  const best = (sim: Simulation) => { for (const u of UPGRADES) for (const _ of u.levels) sim.trade.buyUpgrade(u.kind); };
  it('sells upgrades that change the ship, and never on credit', () => {
    const sim = new Simulation();
    sim.trade.buyUpgrade('hold');
    expect(sim.state.ship.upgrades).toEqual({});
    berthAt(sim, 'meridian');
    sim.trade.buyUpgrade('hold');
    expect(sim.state.ship.upgrades).toEqual({});
    sim.state.credits = 100_000;
    sim.state.ship.fuel = 60;
    best(sim);
    const total = UPGRADES.flatMap((u) => u.levels).reduce((n, l) => n + l.price, 0);
    expect(sim.state.credits).toBe(100_000 - total);
    expect(specOf(sim.state.ship)).toMatchObject({ cargo: 48, acceleration: 0.34, deltaV: 42000, autoDock: true });
    expect(sim.state.ship.fuel).toBeCloseTo((60 * 24000) / 42000, 5);
    expect(specOf(new Simulation().state.ship).cargo).toBe(20);
    const back = parse(serialize(sim.state))!;
    expect(specOf(back.ship).cargo).toBe(48);
  });

  it('flies the best ship as safely, faster, and docks by itself', () => {
    for (const to of ['tharsis', 'huygens', 'tranquility']) {
      const plain = new Simulation(), sim = new Simulation();
      for (const u of UPGRADES) sim.state.ship.upgrades[u.kind] = 2;
      expect(courseTo(to, sim.state, sim.system, sim.eph).eta).toBeLessThan(courseTo(to, plain.state, plain.system, plain.eph).eta * 0.9);
      sim.setTarget(to);
      const planned = courseTo(to, sim.state, sim.system, sim.eph).eta;
      sim.toggleAutopilot();
      sim.setWarp(10_000);
      const t0 = sim.state.time;
      run(sim, 300, () => sim.state.docked === to);
      expect(sim.state.ship.hull).toBe(100);
      expect((sim.state.time - t0) / planned).toBeLessThan(1.25);
    }
  });
});

describe('orbits', () => {
  it.each(['earth', 'moon', 'mars', 'jupiter', 'saturn'])('puts the ship into a steady orbit round %s', (id) => {
    const sim = new Simulation();
    if (id !== 'earth') fly(sim, id);
    sim.toggleOrbit();
    run(sim, 120, () => !sim.state.circling);
    const mu = sim.system.get(id).mu;
    const start = orbitOf(sim.state.ship.position, sim.state.ship.velocity, mu)!;
    expect(start.high / start.low).toBeLessThan(1.02);
    sim.setWarp(1000);
    const t0 = sim.state.time;
    run(sim, 200, () => sim.state.time - t0 > Math.min(start.period * 3, 150_000));
    const later = orbitOf(sim.state.ship.position, sim.state.ship.velocity, mu)!;
    expect(later.high / start.low).toBeLessThan(1.03);
    expect(later.low / start.low).toBeGreaterThan(0.97);
    sim.setWarp(1);
    sim.toggleOrbit();
    run(sim, 60, () => length(sim.state.ship.velocity) < 1e-6);
  });
  it('refuses where there is nothing to orbit', () => {
    const sim = new Simulation();
    fly(sim, 'phobos');
    sim.toggleOrbit();
    expect(sim.state.circling).toBe(false);
  });
});

it('loads a game saved before there were missions', () => {
  const old = JSON.parse(serialize(new Simulation().state));
  for (const key of ['missions', 'reputation', 'scan', 'surveys', 'circling']) delete old.state[key];
  delete old.state.ship.upgrades;
  for (const key of ['job', 'jobDone', 'scanned', 'upgraded']) delete old.state.guide[key];
  old.state.credits = 4321;
  const sim = new Simulation(parse(JSON.stringify(old))!);
  expect(sim.state.credits).toBe(4321);
  berthAt(sim, 'meridian');
  sim.jobs.accept(sim.jobs.offers()[0].id);
  expect(sim.state.missions.active).toHaveLength(1);
});
