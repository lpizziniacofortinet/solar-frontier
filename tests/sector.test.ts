import { describe, expect, it } from 'vitest';
import { CHARGE, JumpDesk, TUNNEL } from '../src/core/JumpDesk';
import { parse, serialize } from '../src/core/SaveSystem';
import { Simulation } from '../src/core/Simulation';
import { STARS, starNamed } from '../src/data/catalogue';
import { COMMODITIES } from '../src/data/commodities';
import { UPGRADES } from '../src/data/upgrades';
import { SURVEYS } from '../src/data/surveys';
import { TERRAIN } from '../src/data/terrain';
import { rocksRound } from '../src/sim/Asteroids';
import { AU } from '../src/sim/constants';
import { listing } from '../src/sim/Economy';
import { distance, length, vec } from '../src/sim/math';
import { isFar } from '../src/sim/Missions';
import { planRoute } from '../src/sim/Route';
import { chartOf, lightYears, starOf } from '../src/sim/Sector';
import { SolarSystem } from '../src/sim/SolarSystem';
import { directionAt, landAt } from '../src/sim/Terrain';
import { STATION_DESIGNS } from '../src/render/structures/stations';
import { PORT_DESIGNS } from '../src/render/structures/ports';

const others = STARS.filter((s) => s.id !== 'sol');
const run = (sim: Simulation, seconds: number, until?: () => boolean) => { for (let i = 0; i < seconds * 60 && !until?.(); i++) sim.tick(); };
/** A ship with a drive, in open space near the Earth's orbit. */
function traveller(level = 1): Simulation {
  const sim = new Simulation(), { ship } = sim.state;
  sim.fleet.pirates = false;
  ship.upgrades.drive = level;
  ship.refId = 'sun';
  ship.position = { x: 0.8 * AU, y: 0.02 * AU, z: 0.5 * AU };
  ship.velocity = { x: 1, y: 0, z: 0 };
  return sim;
}

const berthAt = (sim: Simulation, id: string) => {
  Object.assign(sim.state.ship, { refId: id, position: vec(2.5, 0, 0), velocity: vec() });
  sim.useComputer();
  run(sim, 90, () => sim.state.docked === id);
};

describe('the stars', () => {
  it('are where they should be', () => {
    expect(lightYears('sol', 'alpha-centauri')).toBeCloseTo(4.37, 0);
    expect(STARS.length).toBeGreaterThan(25);
    expect(new Set(STARS.map((s) => s.id)).size).toBe(STARS.length);
  });

  it.each(others.map((s) => s.id))('%s has a sound chart', (id) => {
    const system = new SolarSystem(id), { bodies, stations } = chartOf(id), star = starNamed(id)!;
    expect(system.sun.id).toBe(id);
    expect(stations.length > 0).toBe(star.people > 0);
    if (star.people) expect(stations.some((s) => s.body.kind === 'station')).toBe(true);
    expect(new Set(system.bodies.map((b) => b.name)).size).toBe(system.bodies.length);
    for (const b of bodies) {
      expect(starOf(b.id)).toBe(id);
      expect(SURVEYS[b.id], b.id).toBeDefined();
    }
    for (const b of system.bodies) for (const v of [b.radius, b.mu, b.orbit?.semiMajorAxis ?? 0]) expect(Number.isFinite(v), b.id).toBe(true);
    // Planets keep clear of the star and of each other's neighbourhoods, and moons and stations of their planet's edge.
    const planets = system.bodies.filter((b) => b.kind === 'planet');
    planets.forEach((b, i) => {
      const o = b.orbit!, low = o.semiMajorAxis * (1 - o.eccentricity), before = planets[i - 1];
      if (!before) expect(low - b.soi, b.name).toBeGreaterThan(system.sun.radius * 5);
      else expect(low - b.soi, b.name).toBeGreaterThan(before.orbit!.semiMajorAxis * (1 + before.orbit!.eccentricity) + before.soi);
      for (const c of b.children) if (c.orbit) expect(c.orbit.semiMajorAxis * 1.03 + (c.kind === 'moon' ? c.soi : 0), c.name).toBeLessThan(b.soi);
      const moons = b.children.filter((c) => c.kind === 'moon');
      for (const m of moons) for (const s of b.children) if (s !== m && s.orbit && s.kind !== 'port') expect(Math.abs(s.orbit.semiMajorAxis - m.orbit!.semiMajorAxis), `${s.name} ${m.name}`).toBeGreaterThan(m.soi);
    });
    for (const s of stations) {
      expect((s.body.kind === 'port' ? PORT_DESIGNS : STATION_DESIGNS)[s.body.design!], s.body.design).toBeDefined();
      for (const c of COMMODITIES) expect(s.needs[c.id], `${s.body.id} ${c.id}`).toBeTypeOf('number');
      if (s.body.site && TERRAIN[s.body.parent!].sea) expect(landAt(s.body.parent!, directionAt(...s.body.site)), s.body.id).toBeGreaterThan(0.6);
    }
  });

  it('can all be reached from the Sun with the best drive, and the nearest with the first', () => {
    for (const s of others) expect(planRoute('sol', s.id, 13.5), s.id).not.toBeNull();
    const first = others.filter((s) => s.people && planRoute('sol', s.id, 8));
    expect(first.length).toBeGreaterThan(3);
    expect(planRoute('sol', 'alpha-centauri', 0)).toBeNull();
  });

  it('pay better between them than within one system', () => {
    const { state } = new Simulation(), price = (id: string, good: string) => listing(state.market, id, good, state.time);
    const homes = STARS.filter((s) => s.people && lightYears('sol', s.id) < 13).map((s) => chartOf(s.id).stations.map((o) => o.body.id));
    const gain = (from: string[], to: string[]) => Math.max(...COMMODITIES.filter((c) => c.price < 2000).map((c) => (Math.max(...to.map((t) => price(t, c.id).sell)) - Math.min(...from.map((f) => price(f, c.id).buy))) / c.price));
    const within = gain(homes[0], homes[0]), between = Math.max(...homes.slice(1).map((h) => Math.max(gain(homes[0], h), gain(h, homes[0]))));
    expect(between).toBeGreaterThan(within);
  });
});

describe('the hyperdrive', () => {
  it('is a part that every yard sells, in three levels', () => {
    const sim = traveller(0);
    expect(sim.drive.range).toBe(0);
    sim.drive.setCourse('alpha-centauri');
    expect(sim.drive.refusal).toMatch(/hyperdrive/);
    expect(UPGRADES.find((u) => u.kind === 'drive')!.levels).toHaveLength(3);
  });

  it('takes the ship to another star, for fuel and time', () => {
    const sim = traveller(), { state } = sim, before = state.time;
    sim.drive.riskOf = () => 0;
    sim.setTarget('mars');
    sim.drive.setCourse('alpha-centauri');
    expect(state.targetId).toBeNull();
    const need = sim.drive.fuelFor(lightYears('sol', 'alpha-centauri'));
    sim.toggleAutopilot();
    expect(state.jump?.phase).toBe('align');
    run(sim, 40, () => state.jump?.phase === 'charge');
    run(sim, CHARGE + 1, () => state.jump?.phase === 'tunnel');
    expect(state.jump?.phase).toBe('tunnel');
    expect(sim.system.id).toBe('alpha-centauri');
    expect(state.ship.fuel).toBeCloseTo(100 - need, 0);
    run(sim, TUNNEL + 1);
    expect(state.jump).toBeNull();
    expect(state.star).toBeNull();
    expect(state.time - before).toBeGreaterThan(48 * 3600);
    expect(state.ship.refId).toBe('alpha-centauri');
    expect(state.stars).toEqual(['sol', 'alpha-centauri']);
    // Within reach of a port, and of nothing that it could hit.
    const d = Math.min(...sim.system.stations.map((s) => distance(state.ship.position, sim.eph.position[s.body.id])));
    expect(d).toBeLessThan(1.5 * AU);
    for (const b of sim.system.bodies) expect(distance(state.ship.position, sim.eph.position[b.id]) - b.radius).toBeGreaterThan(b.soi === Infinity ? b.radius * 3 : b.soi);
  });

  it('is called off by the pilot\'s hand, and moves clear of a world first', () => {
    const sim = traveller(), { state } = sim, earth = sim.system.get('earth');
    state.ship.refId = 'earth';
    state.ship.position = { x: earth.radius * 1.6, y: 0, z: 0 };
    state.ship.velocity = { x: 0, y: 0, z: 0 };
    sim.drive.setCourse('barnard');
    sim.toggleAutopilot();
    expect(state.jump?.phase).toBe('clear');
    run(sim, 90, () => state.jump?.phase !== 'clear');
    expect(state.jump?.phase).toBe('align');
    expect(state.ship.hull).toBe(100);
    sim.input.thrust = 1;
    run(sim, 0.1);
    expect(state.jump).toBeNull();
    expect(sim.system.id).toBe('sol');
  });

  it('leaves a berth by itself', () => {
    const sim = new Simulation(), { state } = sim;
    sim.fleet.pirates = false;
    state.ship.upgrades.drive = 1;
    berthAt(sim, 'meridian');
    sim.drive.setCourse('barnard');
    sim.toggleAutopilot();
    run(sim, 400, () => state.jump?.phase === 'tunnel');
    expect(state.jump?.phase).toBe('tunnel');
    expect(state.ship.hull).toBeGreaterThan(75);
  });

  it('goes wrong now and then, but never beyond repair', () => {
    const sim = traveller(), { state } = sim;
    sim.drive.riskOf = () => 1;
    sim.drive.setCourse('alpha-centauri');
    sim.toggleAutopilot();
    run(sim, 60, () => state.jump?.phase === 'tunnel');
    run(sim, TUNNEL + 1);
    expect(state.ship.hull).toBeLessThan(100);
    expect(state.ship.hull).toBeGreaterThan(5);
    expect(sim.system.id !== 'alpha-centauri' || length(state.ship.position) > 20 * AU).toBe(true);
    expect(new JumpDesk(new Simulation()).riskOf('alpha-centauri')).toBeGreaterThan(0);
  });

  it('leaves the rocks of the belt behind', () => {
    const rock = rocksRound(vec(2.66 * AU, 900, 4000))[0], inside = { ...rock.at, x: rock.at.x + rock.size * 0.1 };
    const drift = (star: string) => {
      const sim = traveller(3), { ship } = sim.state;
      if (star !== 'sun') sim.travel(star);
      Object.assign(ship, { refId: star, position: { ...inside }, velocity: vec() });
      sim.tick();
      return distance(ship.position, inside);
    };
    expect(drift('sun')).toBeGreaterThan(rock.size * 0.3);
    expect(drift(others[0].id)).toBeLessThan(0.001);
  });

  it('survives saving anywhere, and a tanker saves the stranded', () => {
    const sim = traveller(3), { state } = sim;
    const empty = STARS.find((s) => !s.people)!.id;
    sim.travel(empty);
    state.ship.refId = empty;
    state.ship.fuel = 2;
    state.credits = 700;
    const back = new Simulation(parse(serialize(state))!);
    expect(back.system.id).toBe(empty);
    expect(back.drive.offer).toMatch(/700/);
    expect(back.drive.callTanker()).toBe(true);
    expect(back.state.ship.fuel).toBeGreaterThan(50);
    expect(back.state.credits).toBe(0);
    run(back, 5);
    // From there to a flight that began at the Sun, and the other way.
    expect(sim.load(new Simulation().state)).toBe(true);
    expect(sim.system.id).toBe('sol');
    sim.reset();
    expect(sim.state.system).toBe('sol');
  });

  it('opens saves from before there were other stars', () => {
    const old = JSON.parse(serialize(new Simulation().state));
    for (const key of ['system', 'star', 'stars', 'jump', 'cloud']) delete (old.state ?? old)[key];
    for (const key of ['jumps', 'light']) delete (old.state ?? old).career[key];
    const state = parse(JSON.stringify(old))!;
    expect(state.system).toBe('sol');
    expect(state.stars).toEqual(['sol']);
    expect(state.career.jumps).toBe(0);
    expect(new Simulation(state).state.ship.refId).toBe(state.ship.refId);
  });
});

describe('life at another star', () => {
  it.each(others.filter((s) => s.people).map((s) => s.id))('there is work, trade and traffic at %s', (id) => {
    const sim = traveller(), { state } = sim;
    sim.travel(id);
    for (const s of sim.system.stations) {
      state.docked = state.ship.refId = s.body.id;
      const offers = sim.jobs.offers();
      expect(offers.length).toBeGreaterThan(5);
      for (const o of offers) {
        expect(o.reward, o.kind).toBeGreaterThan(0);
        for (const stop of [o.to, ...o.stops]) expect(isFar(o) || sim.system.has(stop), `${o.kind} ${stop}`).toBe(true);
      }
      expect(offers.some(isFar)).toBe(true);
      expect(sim.trade.maxBuy('food')).toBeGreaterThanOrEqual(0);
    }
    state.docked = null;
    const at = sim.system.stations[0].body;
    state.ship.refId = at.id;
    state.ship.position = { x: 3, y: 3, z: 0 };
    state.ship.velocity = { x: 0, y: 0, z: 0 };
    run(sim, 20);
    expect(state.ship.hull).toBe(100);
  });

  it('a job for another star is paid there', () => {
    const sim = traveller(3), { state } = sim;
    state.docked = state.ship.refId = 'meridian';
    let job = sim.jobs.offers().find(isFar);
    for (let i = 0; !job && i < 20; i++) { state.time += 86_400; job = sim.jobs.offers().find(isFar); }
    sim.jobs.accept(job!.id);
    expect(state.star).toBe(starOf(job!.to));
    const back = new Simulation(parse(serialize(state))!);
    expect(back.state.missions.active).toHaveLength(1);
  });

  it('the autopilot and the docking computer bring the ship in', () => {
    const sim = traveller(), { state } = sim;
    sim.drive.riskOf = () => 0;
    sim.drive.setCourse('barnard');
    sim.toggleAutopilot();
    run(sim, 60, () => state.jump?.phase === 'tunnel');
    run(sim, TUNNEL + 1);
    const goal = sim.system.stations[0].body.id;
    sim.setTarget(goal);
    sim.toggleAutopilot();
    sim.setWarp(1000);
    run(sim, 900, () => !state.autopilot);
    sim.setWarp(1);
    sim.dockOrLaunch(); sim.dockOrLaunch();
    run(sim, 400, () => !!state.docked);
    expect(state.docked).toBe(goal);
  });
});
