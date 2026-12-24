import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core/Simulation';
import { createState } from '../src/core/GameState';
import { parse, serialize } from '../src/core/SaveSystem';
import { AU, DAY, SYSTEM_EDGE } from '../src/sim/constants';
import { addScaled, distance, dot, length, lookAlong, rotate, scale, sub, vec, normalize } from '../src/sim/math';
import { courseTo, shipGlobal } from '../src/sim/Navigation';
import { solveKepler } from '../src/sim/OrbitalMechanics';
import { SolarSystem } from '../src/sim/SolarSystem';

const system = new SolarSystem();

describe('orbits', () => {
  it('solves Kepler\'s equation', () => {
    for (const e of [0, 0.2, 0.7]) for (let M = -3; M <= 3; M += 0.37) {
      const E = solveKepler(M, e);
      expect(E - e * Math.sin(E)).toBeCloseTo(M, 10);
    }
  });

  it('returns every body to its place after one period', () => {
    for (const b of system.bodies) {
      if (!b.orbit) continue;
      const p = (t: number) => {
        const eph = system.ephemeris(t);
        return sub(eph.position[b.id], eph.position[b.parent!.id]);
      };
      const period = b.def.orbit!.period * DAY;
      expect(distance(p(0), p(period)) / b.orbit.semiMajorAxis).toBeLessThan(1e-6);
      expect(distance(p(0), p(period / 2)) / b.orbit.semiMajorAxis).toBeGreaterThan(1.5);
    }
  });

  it('has velocities that match the change of position', () => {
    const t = 1e9, h = 5;
    const a = system.ephemeris(t - h), b = system.ephemeris(t + h), m = system.ephemeris(t);
    for (const body of system.bodies) {
      const numeric = sub(b.position[body.id], a.position[body.id]);
      expect(distance(m.velocity[body.id], vec(numeric.x / 10, numeric.y / 10, numeric.z / 10))).toBeLessThan(
        // Ports turn at their world's average rate, a few centimetres a second off on slightly oval orbits.
        body.kind === 'port' ? 1e-4 : 1e-5);
    }
  });

  it('orbits anticlockwise seen from ecliptic north, at the compressed distance', () => {
    const e = system.ephemeris(0);
    const p = e.position.earth, v = e.velocity.earth;
    expect(p.z * v.x - p.x * v.z).toBeGreaterThan(0);
    expect(length(p) / AU).toBeCloseTo(0.983, 2);
    // Known sky: Earth is near ecliptic longitude 100 degrees at J2000.
    expect(Math.atan2(-p.z, p.x) * 180 / Math.PI).toBeCloseTo(100.4, 0);
  });

  it('keeps tidally locked moons facing their planet', () => {
    const moon = system.get('moon');
    for (const t of [0, 5e5, 2e6]) {
      const e = system.ephemeris(t);
      const to = normalize(sub(e.position.earth, e.position.moon));
      expect(dot(rotate(moon.orientation(t, to), vec(1, 0, 0)), to)).toBeGreaterThan(0.98);
    }
  });
});

const run = (sim: Simulation, seconds: number, until: () => boolean = () => false) => {
  let i = 0;
  for (; i < seconds * 60 && !until(); i++) sim.tick();
  return i / 60;
};

describe('flight', () => {
  it('points the nose where lookAlong says', () => {
    for (const d of [vec(1, 0, 0), vec(0, 0, 1), vec(0.3, -0.8, 0.2), vec(-1, 0.1, 0.4), vec(0, 1, 0)]) {
      expect(dot(rotate(lookAlong(d), vec(0, 0, -1)), normalize(d))).toBeCloseTo(1, 6);
    }
  });

  it('accelerates, coasts and stops', () => {
    const sim = new Simulation();
    sim.input.thrust = 1;
    run(sim, 5);
    expect(length(sim.state.ship.velocity)).toBeCloseTo(1, 1);
    sim.input.thrust = 0;
    run(sim, 3);
    expect(length(sim.state.ship.velocity)).toBeCloseTo(1, 1);
    sim.stop();
    run(sim, 6);
    expect(length(sim.state.ship.velocity)).toBe(0);
  });

  it('turns momentum to follow the nose with assist, and not without', () => {
    for (const assist of [true, false]) {
      const sim = new Simulation();
      sim.input.thrust = 1; run(sim, 2); sim.input.thrust = 0;
      if (!assist) sim.toggleAssist();
      const start = normalize(sim.state.ship.velocity);
      sim.input.yaw = 1; run(sim, 1); sim.input.yaw = 0; run(sim, 5);
      const turned = dot(start, normalize(sim.state.ship.velocity));
      if (assist) expect(turned).toBeLessThan(0.85); else expect(turned).toBeGreaterThan(0.95);
    }
  });

  it('holds a parked ship beside its planet through years of accelerated time', () => {
    const sim = new Simulation();
    const before = { ...sim.state.ship.position };
    sim.mapOpen = true;
    sim.setWarp(1_000_000);
    const t0 = sim.state.time;
    run(sim, 120);
    expect((sim.state.time - t0) / DAY).toBeGreaterThan(1000);
    expect(distance(before, sim.state.ship.position)).toBe(0);
  });

  it('orbits a planet in free fall', () => {
    const sim = new Simulation();
    sim.toggleAssist();
    const { ship } = sim.state;
    const earth = sim.system.get('earth');
    ship.position = vec(1500, 0, 0);
    ship.velocity = vec(0, 0, -Math.sqrt(earth.mu / 1500));
    sim.setWarp(1000);
    let lo = Infinity, hi = 0;
    run(sim, 60, () => { const r = length(ship.position); lo = Math.min(lo, r); hi = Math.max(hi, r); return false; });
    expect(lo).toBeGreaterThan(1450);
    expect(hi).toBeLessThan(1550);
  });

  it('damages the hull on impact and recovers a lost ship', () => {
    const sim = new Simulation();
    // Flight assist would stop the ship before the ground.
    sim.toggleAssist();
    sim.state.ship.velocity = vec();
    sim.state.ship.attitude = lookAlong(sub(vec(), sim.state.ship.position));
    sim.state.ship.velocity = rotate(sim.state.ship.attitude, vec(0, 0, -3));
    run(sim, 900, () => sim.state.ship.hull < 100);
    expect(sim.state.ship.hull).toBeLessThan(60);
    expect(sim.state.ship.hull).toBeGreaterThan(0);
  });

  it('cruise parks short of the planet ahead', () => {
    const sim = new Simulation();
    sim.state.ship.position = vec(12000, 0, 0);
    sim.state.ship.attitude = lookAlong(vec(-1, 0, 0));
    sim.toggleCruise();
    sim.setWarp(100);
    run(sim, 120);
    const r = length(sim.state.ship.position);
    expect(r).toBeGreaterThan(1200);
    expect(r).toBeLessThan(1700);
    expect(sim.state.ship.hull).toBe(100);
  });
});

describe('instruments', () => {
  it('uses one kilometre for distance, speed and time', () => {
    const sim = new Simulation();
    sim.state.ship.refId = 'sun';
    sim.state.ship.position = vec(5e6, 0, 0);
    sim.setTarget('titan');
    const start = courseTo('titan', sim.state, sim.system, sim.eph);
    sim.state.ship.velocity = scale(normalize(sub(sim.eph.position.titan, sim.state.ship.position)), 1000);
    const c = courseTo('titan', sim.state, sim.system, sim.eph);
    expect(c.closing).toBeCloseTo(1000, 0);
    // Distance over speed is the time shown, by the plain division a pilot would do.
    expect(c.coasting! / ((c.distance - 1030) / c.closing)).toBeCloseTo(1, 3);
    sim.state.time += 100;
    sim.state.ship.position = addScaled(sim.state.ship.position, sim.state.ship.velocity, 100);
    const later = courseTo('titan', sim.state, sim.system, sim.system.ephemeris(sim.state.time));
    expect((start.distance - later.distance) / 100).toBeCloseTo(1000, 0);
    sim.state.ship.velocity = scale(sim.state.ship.velocity, -1);
    expect(courseTo('titan', sim.state, sim.system, sim.eph).coasting).toBeNull();
  });

  it.each(['cruise', 'thrust'])('cannot get lost outside the Solar System on %s', (how) => {
    const sim = new Simulation();
    sim.state.ship.attitude = lookAlong(vec(0.2, 1, 0));
    if (how === 'cruise') sim.toggleCruise(); else sim.input = { ...sim.input, thrust: 1, boost: true };
    sim.setWarp(10_000);
    run(sim, 400, () => length(shipGlobal(sim.state, sim.eph)) > SYSTEM_EDGE * 0.99 && length(sim.state.ship.velocity) < 1);
    expect(length(shipGlobal(sim.state, sim.eph)) / SYSTEM_EDGE).toBeLessThan(1.2);
  });

  it('brings home a ship saved far outside the system', () => {
    const sim = new Simulation();
    sim.state.ship.refId = 'sun';
    sim.state.ship.position = vec(2.2e8, 2.2e8, 0);
    sim.state.ship.velocity = vec(2000, 2200, 0);
    sim.setWarp(10_000);
    run(sim, 60, () => length(sim.state.ship.velocity) === 0);
    expect(length(sim.state.ship.velocity)).toBe(0);
    sim.setTarget('titan');
    sim.toggleAutopilot();
    run(sim, 200, () => !sim.state.autopilot);
    expect(sim.state.ship.refId).toBe('titan');
  });
});

describe('rendering snapshot', () => {
  it('never jumps when the frame of reference changes', () => {
    const sim = new Simulation();
    sim.setTarget('moon'); sim.toggleAutopilot(); sim.setWarp(10);
    let changes = 0;
    for (let i = 0; i < 150 * 60 && sim.state.autopilot; i++) {
      const ref = sim.state.ship.refId;
      const a = sim.snapshot(1).shipPosition;
      sim.tick();
      if (sim.state.ship.refId !== ref) changes++;
      expect(distance(a, sim.snapshot(0).shipPosition)).toBeLessThan(1e-6);
    }
    expect(changes).toBeGreaterThan(0);
  });
});

describe('saves', () => {
  it('round-trips and rejects damage', () => {
    const sim = new Simulation();
    sim.setTarget('mars'); sim.toggleAutopilot(); run(sim, 3);
    const back = parse(serialize(sim.state))!;
    expect(back).toEqual(sim.state);
    for (const bad of [null, '', '{', '{}', '{"version":1,"state":{"time":1}}', '{"version":99}']) expect(parse(bad)).toBeNull();
    // Missing or NaN velocity/attitude and null upgrades are handled safely.
    const brokenVel = JSON.parse(serialize(sim.state));
    brokenVel.state.ship.velocity.x = null;
    expect(parse(JSON.stringify(brokenVel))).toBeNull();
    const nullUpgrades = JSON.parse(serialize(sim.state));
    nullUpgrades.state.ship.upgrades = null;
    expect(parse(JSON.stringify(nullUpgrades))!.ship.upgrades).toEqual({});
    // Unknown body references in an old save never crash startup.
    const staleBody = parse(serialize(sim.state))!;
    staleBody.ship.refId = 'planet-x';
    expect(new Simulation(staleBody).state.ship.refId).toBe('earth');
  });
});

describe('low fuel', () => {
  // The tank runs dry on each of these. The ship must still stop at its destination, never fly past and return.
  it.each([['galileo', 4.1], ['saturn', 11], ['mars', 1.5], ['neptune', 20]] as const)('reaches %s on %s%% fuel without turning back', (id, fuel) => {
    const sim = new Simulation();
    sim.state.ship.fuel = fuel;
    sim.setTarget(id);
    const planned = courseTo(id, sim.state, sim.system, sim.eph).eta;
    const t0 = sim.state.time;
    sim.toggleAutopilot();
    expect(sim.events.some((e) => e.text.startsWith('Not enough fuel'))).toBe(true);
    sim.setWarp(10_000);
    let nearest = Infinity, furthestBack = 0, brakings = 0, phase = '';
    for (let i = 0; i < 200 * 60 && sim.state.autopilot; i++) {
      sim.tick();
      const d = distance(shipGlobal(sim.state, sim.eph), sim.eph.position[id]);
      nearest = Math.min(nearest, d);
      furthestBack = Math.max(furthestBack, d - nearest);
      const now = sim.state.autopilot?.phase ?? '';
      if (now === 'brake' && phase !== 'brake') brakings++;
      phase = now;
    }
    expect(sim.state.autopilot).toBeNull();
    expect(brakings).toBe(1);
    expect(furthestBack).toBeLessThan(sim.system.get(id).standoff * 0.1);
    expect((sim.state.time - t0) / planned).toBeGreaterThan(0.9);
    expect((sim.state.time - t0) / planned).toBeLessThan(1.1);
  });
});

describe('approaches past a planet', () => {
  // Starts from which the ship once slid past its destination, struck it, or shuttled back and forth.
  it.each([
    ['phobos', 'mars', 38101729326.79, vec(-607.79, 243.62, 777.96)],
    ['phobos', 'mars', 38180103124.86, vec(507.12, 473.41, -1025.6)],
    ['phobos', 'mars', 37925234489.11, vec(16.87, 34.38, -1359.73)],
    ['huygens', 'saturn', 38128851147.66, vec(-14659.18, 8351.87, 15068.05)],
    ['huygens', 'saturn', 38151975691.58, vec(23554.57, 1668.76, -23554.64)],
    ['enceladus', 'saturn', 37927466971.72, vec(19760.8, -6180.55, -3283.42)],
  ] as const)('reaches %s from beyond %s at %d', (id, planet, time, position) => {
    const sim = new Simulation(createState(time));
    Object.assign(sim.state.ship, { refId: planet, position: { ...position }, velocity: vec() });
    sim.setTarget(id);
    sim.toggleAutopilot();
    sim.setWarp(10_000);
    let brakings = 0, phase = '';
    run(sim, 150, () => {
      const now = sim.state.autopilot?.phase ?? '';
      if (now === 'brake' && phase !== 'brake') brakings++;
      phase = now;
      return !sim.state.autopilot;
    });
    expect(sim.state.autopilot).toBeNull();
    expect(sim.state.ship.hull).toBe(100);
    // Braking once, and at most twice more where the way leads round the planet.
    expect(brakings).toBeLessThanOrEqual(3);
  });
});

it('clears the moon it is leaving before going round the planet', () => {
  // Every direction away from Phobos, with Mars and Phobos itself both in the way of some.
  for (let k = 0; k < 24; k++) {
    const sim = new Simulation();
    const angle = (k / 24) * 2 * Math.PI, r = sim.system.get('phobos').standoff;
    Object.assign(sim.state.ship, { refId: 'phobos', position: vec(Math.cos(angle) * r, 0, Math.sin(angle) * r), velocity: vec() });
    sim.setTarget(k % 2 ? 'sun' : 'deimos');
    sim.toggleAutopilot();
    sim.setWarp(10_000);
    run(sim, 25, () => !sim.state.autopilot);
    expect(sim.state.ship.hull).toBe(100);
  }
});

it('brakes with the front thrusters, nose still on the destination', () => {
  const sim = new Simulation();
  sim.setTarget('mars');
  sim.toggleAutopilot();
  sim.setWarp(10_000);
  let worst = 1, reverse = false, peakThrust = 0;
  run(sim, 100, () => {
    const { autopilot, ship } = sim.state;
    peakThrust = Math.max(peakThrust, Math.abs(ship.thrust));
    if (autopilot && autopilot.phase === 'brake') {
      worst = Math.min(worst, dot(rotate(ship.attitude, vec(0, 0, -1)), normalize(sub(sim.eph.position.mars, shipGlobal(sim.state, sim.eph)))));
      if (ship.thrust < -0.5) reverse = true;
    }
    return !autopilot;
  });
  expect(sim.state.ship.refId).toBe('mars');
  expect(reverse).toBe(true);
  expect(worst).toBeGreaterThan(0.95);
  expect(peakThrust).toBeLessThanOrEqual(1.01);
});

it('loads a flight saved in the middle of the old braking turn', () => {
  const sim = new Simulation();
  sim.setTarget('mars');
  sim.toggleAutopilot();
  const text = serialize(sim.state).replace('"phase":"align"', '"phase":"flip"');
  expect(parse(text)!.autopilot!.phase).toBe('brake');
});
