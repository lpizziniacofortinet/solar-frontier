import { describe, expect, it } from 'vitest';
import { neutralControls } from '../src/core/GameState';
import { parse, serialize } from '../src/core/SaveSystem';
import { Simulation } from '../src/core/Simulation';
import { DEPOSITS } from '../src/data/deposits';
import { STATIONS } from '../src/data/stations';
import { TERRAIN } from '../src/data/terrain';
import { ROCK_KINDS, type RockKind, density, nextTonne, rockAt, rockRadius, rocksRound } from '../src/sim/Asteroids';
import { LADDERS, type Ladder, standingOf } from '../src/sim/Career';
import { AU, DAY } from '../src/sim/constants';
import { cargoTonnes } from '../src/sim/Inventory';
import { add, addScaled, cross, dot, length, lookAlong, normalize, perpendicular, rotate, scale, sub, vec } from '../src/sim/math';
import { bunkerOf, storedIn } from '../src/sim/Rigs';
import { specOf } from '../src/sim/Spacecraft';
import { dockingAxis } from '../src/sim/Stations';
import { spinOf } from '../src/sim/Surface';

const run = (sim: Simulation, seconds: number, until: () => boolean = () => false) => {
  for (let i = 0; i < seconds * 60; i++) { if (until()) return true; sim.tick(); }
  return false;
};
const clampTo = (v: number) => Math.max(-1, Math.min(1, v));

/** A steady pair of hands: slides on to the line, and goes in at a pace that suits the distance. */
function bringIn(sim: Simulation, seconds = 120, pace = 1): boolean {
  return run(sim, seconds, () => {
    if (sim.state.docked) return true;
    const a = sim.closeIn;
    sim.input = neutralControls();
    if (!a) return false;
    const slide = clampTo(a.right * 60), on = a.aside < Math.max(0.008, a.left * 0.2);
    if (a.port) {
      const nose = rotate(sim.state.ship.attitude, vec(0, 0, -1));
      Object.assign(sim.input, { slide, thrust: clampTo(dot(sub(a.goal, sim.state.ship.position), nose) * 60), lift: on ? -1 : 0 });
    } else {
      const wanted = on ? Math.min(0.2, a.left * 0.3 + 0.01) * pace : 0;
      Object.assign(sim.input, { slide, lift: clampTo(a.up * 60), thrust: clampTo((wanted - a.closing) * 200) });
    }
    return false;
  });
}
/** In front of a station's port, a little to one side and not quite straight. */
const before = (id: string, out = 1.4, aside = 0.2): Simulation => {
  const sim = new Simulation(), axis = dockingAxis(sim.system.get(id)), side = perpendicular(axis);
  Object.assign(sim.state.ship, { refId: id, position: add(scale(axis, out), scale(side, aside)), velocity: vec(), attitude: lookAlong(addScaled(scale(axis, -1), side, 0.12)) });
  return sim;
};
const over = (id: string, high: number, aside: number): Simulation => {
  const sim = new Simulation(), world = sim.system.get(sim.system.get(id).parent!.id), at = sub(sim.eph.position[id], sim.eph.position[world.id]);
  const up = normalize(at), side = perpendicular(up);
  const position = add(scale(up, length(at) + high), scale(side, aside));
  Object.assign(sim.state.ship, { refId: world.id, position, velocity: cross(spinOf(world), position), attitude: lookAlong(side) });
  return sim;
};

describe('coming in by hand', () => {
  it.each(STATIONS.filter((s) => s.body.kind === 'station').map((s) => s.body.id))('docks at %s', (id) => {
    const sim = before(id);
    sim.dockOrLaunch();
    expect(sim.state.clearance).toBe(id);
    expect(sim.state.docking).toBeNull();
    expect(bringIn(sim)).toBe(true);
    expect(sim.state.docked).toBe(id);
    expect(sim.state.ship.hull).toBe(100);
    expect(sim.state.career).toMatchObject({ dockings: 1, byHand: 1 });
    expect(sim.state.clearance).toBeNull();
  });

  it.each(STATIONS.filter((s) => s.body.kind === 'port').map((s) => s.body.id))('lands at %s', (id) => {
    const sim = over(id, 0.6, 0.35);
    sim.dockOrLaunch();
    expect(sim.state.clearance).toBe(id);
    expect(bringIn(sim)).toBe(true);
    expect(sim.state.docked).toBe(id);
    expect(sim.state.ship.hull).toBe(100);
    expect(sim.state.career).toMatchObject({ landings: 1, byHand: 1 });
    sim.input = neutralControls();
    sim.dockOrLaunch();
    expect(run(sim, 30, () => !sim.state.docking)).toBe(true);
  });

  it('scrapes the hull of a pilot who comes in too fast, and never lets the ship through', () => {
    const sim = before('meridian', 0.7, 0);
    sim.dockOrLaunch();
    sim.state.assist = false;
    sim.state.ship.attitude = lookAlong(scale(dockingAxis(sim.system.get('meridian')), -1));
    sim.state.ship.velocity = scale(dockingAxis(sim.system.get('meridian')), -0.2);
    let nearest = 1;
    run(sim, 8, () => { nearest = Math.min(nearest, length(sim.state.ship.position)); return false; });
    expect(sim.state.docked).toBeNull();
    expect(sim.state.ship.hull).toBeLessThan(95);
    expect(sim.state.ship.hull).toBeGreaterThan(50);
    expect(nearest).toBeGreaterThan(0.19);
  });

  it('lets the computer take over and give back, and withdraws clearance from a ship that leaves', () => {
    const sim = before('tharsis');
    sim.dockOrLaunch();
    sim.dockOrLaunch();
    expect(sim.state.docking?.phase).toBe('gate');
    sim.input = { ...neutralControls(), slide: 1 };
    sim.tick();
    expect(sim.state.docking).toBeNull();
    expect(sim.state.clearance).toBe('tharsis');
    const copy = new Simulation(parse(serialize(sim.state))!);
    expect(copy.closeIn).not.toBeNull();
    copy.state.ship.position = vec(14, 0, 0);
    copy.tick();
    expect(copy.state.clearance).toBeNull();
  });
});

/** Somewhere in the belt with rocks about. */
const inBelt = (): Simulation => {
  const sim = new Simulation();
  sim.eph = sim.system.ephemeris(sim.state.time);
  Object.assign(sim.state.ship, { refId: 'sun', position: vec(2.66 * AU, 900, 4000), velocity: vec(), upgrades: { laser: 1 } });
  return sim;
};

describe('asteroids', () => {
  it('are always the same, and only in the belt', () => {
    const here = rocksRound(vec(2.66 * AU, 900, 4000));
    expect(here.length).toBeGreaterThan(40);
    expect(rocksRound(vec(1.5 * AU, 0, 0))).toHaveLength(0);
    for (const r of rocksRound(vec(2.66 * AU, 900, 4000))) expect(rockAt(r.id)).toEqual(here.find((h) => h.id === r.id));
    expect(rockAt('rock1,2')).toBeNull();
    expect(rockAt('rock0,0,0')).toBeNull();
    expect(density(2.5)).toBe(0);
    const share = Object.values(ROCK_KINDS).reduce((s, k) => s + k.share, 0);
    expect(share).toBeCloseTo(1, 6);
    for (const k of Object.keys(ROCK_KINDS) as RockKind[]) expect(ROCK_KINDS[k].goods.reduce((s, g) => s + g[1], 0)).toBeCloseTo(1, 6);
  });

  it('can be reached with cruise, read, cut until the hold is full, and found again', () => {
    const sim = inBelt(), at = sim.state.ship.position;
    const rock = rocksRound(at).filter((r) => r.tonnes > 21).sort((a, b) => length(sub(a.at, at)) - length(sub(b.at, at)))[0];
    sim.state.ship.attitude = lookAlong(normalize(sub(rock.at, at)));
    sim.miner.select(rock.id);
    sim.toggleCruise();
    expect(run(sim, 200, () => sim.miner.fix!.gap < 1.4)).toBe(true);
    run(sim, 20);
    expect(sim.miner.fix!.gap).toBeGreaterThan(0.05);
    expect(sim.state.ship.hull).toBe(100);
    sim.surveyor.toggle();
    expect(run(sim, 10, () => sim.miner.fix!.known)).toBe(true);
    sim.miner.use();
    expect(run(sim, 140, () => sim.state.drill === null)).toBe(true);
    expect(cargoTonnes(sim.state.cargo)).toBe(20);
    expect(sim.state.career.mined).toBe(20);
    const copy = new Simulation(parse(serialize(sim.state))!);
    expect(copy.miner.fix!.left).toBe(rock.tonnes - 20);
    copy.miner.use();
    expect(copy.state.drill).toBeNull();
  });

  it('stop a slow ship at the surface, and hurt one that flies into them', () => {
    for (const assist of [true, false]) {
      const sim = inBelt(), rock = rocksRound(sim.state.ship.position).find((r) => r.size > 1.5)!, way = normalize(vec(1, 0.3, 0.2));
      Object.assign(sim.state.ship, { position: addScaled(rock.at, way, rock.size * 2), velocity: scale(way, -0.4), attitude: lookAlong(scale(way, -1)) });
      sim.state.assist = assist;
      let inside = 0;
      run(sim, 30, () => {
        const from = sub(sim.state.ship.position, rock.at), d = length(from);
        inside = Math.max(inside, rockRadius(rock, scale(from, 1 / d), sim.state.time) - d);
        return false;
      });
      expect(inside).toBeLessThan(0.01);
      if (assist) expect(sim.state.ship.hull).toBe(100); else expect(sim.state.ship.hull).toBeLessThan(100);
    }
  });

  it('give what their kind promises', () => {
    for (const r of rocksRound(vec(2.66 * AU, 900, 4000))) for (let i = 0; i < 5; i++) expect(ROCK_KINDS[r.kind].goods.map(([g]) => g)).toContain(nextTonne(r, i));
  });
});

describe('mining rigs', () => {
  const landed = (id: string) => {
    const sim = new Simulation(), body = sim.system.get(id), up = normalize(vec(0.5, 0.35, 0.6));
    Object.assign(sim.state.ship, { refId: id, position: scale(up, body.radius + 6), velocity: vec() });
    sim.tick();
    sim.dockOrLaunch();
    expect(run(sim, 120, () => !!sim.state.landed)).toBe(true);
    return sim;
  };

  it('have something to dig on every world with ground, except Earth', () => {
    expect(Object.keys(DEPOSITS).sort()).toEqual(Object.keys(TERRAIN).filter((w) => w !== 'earth').sort());
  });

  it('dig while the pilot is away, fill up, and wait to be emptied', () => {
    const sim = landed('moon');
    sim.miner.use();
    expect(sim.state.rigs).toHaveLength(0);
    sim.state.rigsAboard = 2;
    expect(sim.trade.cargoFree).toBe(10);
    sim.miner.use();
    expect(sim.state.rigs).toHaveLength(1);
    expect(sim.miner.nearRig).toBe(sim.state.rigs[0]);
    const [rig] = sim.state.rigs, t = sim.state.time;
    expect(storedIn(rig, t)).toBeCloseTo(0, 5);
    expect(storedIn(rig, t + DAY)).toBeCloseTo(rig.rate * 24, 5);
    expect(storedIn(rig, t + 400 * DAY)).toBe(bunkerOf(rig.good));
    sim.state.time += 30 * DAY;
    sim.state.rigsAboard = 0;
    sim.miner.use();
    expect(cargoTonnes(sim.state.cargo)).toBe(20);
    expect(storedIn(rig, sim.state.time)).toBeCloseTo(10, 5);
    sim.trade.cargoFree;
    sim.state.cargo = {};
    sim.miner.pack();
    expect(sim.state.rigs).toHaveLength(0);
    expect(sim.state.rigsAboard).toBe(1);
  });

  it('can be landed beside again, even from the far side of the world', () => {
    const sim = landed('ceres');
    sim.state.rigsAboard = 1;
    sim.miner.use();
    const [rig] = sim.state.rigs, body = sim.system.get('ceres');
    sim.dockOrLaunch();
    run(sim, 20, () => !sim.state.docking);
    sim.state.ship.position = scale(normalize(sim.state.ship.position), -body.standoff);
    sim.state.ship.velocity = vec();
    sim.landAt(rig);
    let lowest = Infinity;
    sim.setWarp(10);
    expect(run(sim, 200, () => { lowest = Math.min(lowest, length(sim.state.ship.position)); return !!sim.state.landed; })).toBe(true);
    expect(lowest).toBeGreaterThan(body.radius);
    expect(sim.miner.nearRig).toBe(rig);
    expect(sim.state.ship.hull).toBe(100);
  });
});

describe('the pilot\'s record', () => {
  it('climbs every ladder in order', () => {
    for (const l of Object.keys(LADDERS) as Ladder[]) {
      const { rungs } = LADDERS[l];
      for (let i = 1; i < rungs.length; i++) expect(rungs[i][0]).toBeGreaterThan(rungs[i - 1][0]);
      expect(standingOf(l, 0).title).toBe(l === 'combat' ? 'Peaceful' : 'Newcomer');
      expect(standingOf(l, 1e9)).toMatchObject({ title: 'Elite', next: null, progress: 1 });
    }
  });

  it('is made up as well as it can be from an older save', () => {
    const sim = new Simulation();
    sim.state.surveys = { mars: { time: 0, value: 360, sold: true } };
    const old = JSON.parse(serialize(sim.state));
    for (const k of ['career', 'rock', 'assayed', 'mined', 'drill', 'rigs', 'rigsAboard', 'clearance']) delete old.state[k];
    const back = new Simulation(parse(JSON.stringify(old))!);
    expect(back.state.career.data).toBe(360);
    expect(back.state.rigs).toEqual([]);
    run(back, 1);
    expect(back.state.career.time).toBeCloseTo(1, 1);
    expect(specOf(back.state.ship).cutter).toBe(0);
  });
});
