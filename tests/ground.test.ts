import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../src/core/SaveSystem';
import { Simulation } from '../src/core/Simulation';
import { STATIONS } from '../src/data/stations';
import { TERRAIN } from '../src/data/terrain';
import { addScaled, cross, distance, length, normalize, rotate, scale } from '../src/sim/math';
import { courseTo } from '../src/sim/Navigation';
import { LEGS, PAD, groundRadius, spinOf } from '../src/sim/Surface';
import { directionAt, landAt, portSites, terrainHeight } from '../src/sim/Terrain';

const ports = STATIONS.filter((s) => s.body.kind === 'port').map((s) => s.body);

const run = (sim: Simulation, seconds: number, until: () => boolean = () => false) => {
  let i = 0;
  for (; i < seconds * 60 && !until(); i++) sim.tick();
  return i / 60;
};
/** Height of the ship's legs above the ground. */
const clearance = (sim: Simulation) => {
  const { ship } = sim.state;
  const body = sim.system.get(ship.refId);
  return length(ship.position) - LEGS - groundRadius(body, normalize(ship.position), sim.system.orientation(body, sim.eph));
};
/** Put the ship at rest over a point of a world, `up` km above the radius, nose level to the north. */
const over = (sim: Simulation, id: string, lat: number, lon: number, up: number) => {
  const { ship } = sim.state;
  const body = sim.system.get(id);
  ship.refId = id;
  ship.position = scale(rotate(sim.system.orientation(body, sim.eph), directionAt(lat, lon)), body.radius + up);
  ship.velocity = cross(spinOf(body), ship.position);
  return body;
};
const place = (sim: Simulation) => {
  const f = sim.surface!;
  return [f.lat, f.lon];
};

describe('ground', () => {
  it('has hills of a sensible height on every solid world, and is smooth', () => {
    for (const id of Object.keys(TERRAIN)) {
      const { radius } = new Simulation().system.get(id);
      let high = 0, low = Infinity;
      for (let i = 0; i < 600; i++) {
        const dir = directionAt(Math.asin(1 - (2 * (i + 0.5)) / 600) * 57.3, i * 137.5);
        const h = terrainHeight(id, dir, radius);
        const beside = terrainHeight(id, normalize(addScaled(dir, { x: 0.3, y: 0.5, z: 0.4 }, 0.002 / radius)), radius);
        expect(Math.abs(h - beside)).toBeLessThan(0.006);
        high = Math.max(high, h); low = Math.min(low, h);
      }
      expect(low).toBeGreaterThanOrEqual(0);
      expect(high).toBeLessThan(1.7);
      expect(high - low).toBeGreaterThan(0.04);
    }
  });

  it('knows land from sea on Earth', () => {
    for (const [lat, lon, land] of [[46, 7, 1], [40, -100, 1], [0, -160, 0], [35, -40, 0], [-25, 134, 1], [-80, 90, 1], [-31.1, 136.8, 1]]) {
      expect(landAt('earth', directionAt(lat, lon)) > 0.5, `${lat},${lon}`).toBe(land === 1);
    }
    expect(terrainHeight('earth', directionAt(0, -160), 637.1)).toBe(0);
  });

  it('is level at every port', () => {
    const { system } = new Simulation();
    for (const p of ports) {
      const { radius } = system.get(p.parent!);
      const site = portSites(p.parent!, radius).find((s) => s.id === p.id)!;
      for (const [x, y] of [[0.5, 0], [0, 0.5], [-0.5, 0.3]]) {
        const dir = directionAt(p.site![0] + (x / radius) * 57.3, p.site![1] + (y / radius) * 57.3);
        expect(terrainHeight(p.parent!, dir, radius)).toBeCloseTo(site.height, 9);
      }
    }
  });
});

describe('landing', () => {
  it.each(ports.map((p) => p.id))('flies to %s, lands, stays and leaves', (id) => {
    const sim = new Simulation();
    sim.setTarget(id);
    const planned = courseTo(id, sim.state, sim.system, sim.eph).eta, t0 = sim.state.time;
    sim.toggleAutopilot();
    sim.setWarp(10_000);
    let least = Infinity;
    const took = run(sim, 300, () => { if (sim.surface) least = Math.min(least, clearance(sim)); return !sim.state.autopilot; });
    expect(sim.state.autopilot).toBeNull();
    expect(sim.state.ship.hull).toBe(100);
    expect(least).toBeGreaterThan(0.2);
    expect(took).toBeLessThan(170);
    expect((sim.state.time - t0) / planned).toBeGreaterThan(0.6);
    expect((sim.state.time - t0) / planned).toBeLessThan(1.8);
    sim.dockOrLaunch();
    expect(sim.state.clearance).toBe(id);
    expect(sim.state.docking).toBeNull();
    sim.dockOrLaunch();
    expect(sim.state.docking?.stationId).toBe(id);
    expect(run(sim, 90, () => sim.state.docked === id)).toBeLessThan(80);
    expect(sim.state.docked).toBe(id);
    expect(clearance(sim)).toBeCloseTo(PAD, 5);
    expect(sim.jobs.offers().length).toBeGreaterThan(3);
    // Stay for a while: the ship has to turn with the world.
    sim.setWarp(100_000);
    run(sim, 3);
    expect(clearance(sim)).toBeCloseTo(PAD, 5);
    const back = new Simulation(parse(serialize(sim.state))!);
    back.setTarget('meridian');
    back.toggleAutopilot();
    back.setWarp(10_000);
    run(back, 400, () => !back.state.autopilot && !back.state.docking);
    expect(back.state.ship.refId).toBe('meridian');
    expect(back.state.ship.hull).toBe(100);
  });

  it('comes down in open country from where the autopilot parks', () => {
    for (const id of ['moon', 'europa', 'enceladus', 'mercury', 'titan']) {
      const sim = new Simulation();
      const body = over(sim, id, -20, 100, 0);
      sim.state.ship.position = scale(normalize(sim.state.ship.position), body.standoff);
      sim.state.ship.velocity = { x: 0, y: 0, z: 0 };
      sim.dockOrLaunch();
      sim.setWarp(10);
      expect(run(sim, 120, () => !!sim.state.landed)).toBeLessThan(110);
      expect(sim.state.docked).toBeNull();
      expect(sim.state.ship.hull).toBe(100);
      expect(clearance(sim)).toBeCloseTo(0, 5);
      sim.dockOrLaunch();
      run(sim, 20, () => !sim.state.docking);
      run(sim, 2);
      expect(clearance(sim)).toBeGreaterThan(0.2);
      expect(length(sim.drift)).toBeLessThan(1e-6);
    }
  });

  it('is refused at sea and over gas', () => {
    const sim = new Simulation();
    over(sim, 'earth', 0, -160, 3);
    sim.dockOrLaunch();
    expect(sim.state.docking).toBeNull();
    const jupiter = over(sim, 'jupiter', 0, 0, 0);
    sim.state.ship.position = scale(normalize(sim.state.ship.position), jupiter.standoff);
    sim.dockOrLaunch();
    expect(sim.state.docking).toBeNull();
  });
});

describe('low flight', () => {
  it('holds still over one spot while the world turns', () => {
    const sim = new Simulation();
    over(sim, 'earth', 20, 20, 5);
    const before = place(sim);
    sim.setWarp(1000);
    run(sim, 10);
    const after = place(sim);
    expect(sim.state.warp.effective).toBe(1000);
    expect(after[0]).toBeCloseTo(before[0], 4);
    expect(after[1]).toBeCloseTo(before[1], 4);
  });

  it.each(['moon', 'mars', 'enceladus'])('cruises over the hills of %s without touching them', (id) => {
    const sim = new Simulation();
    const body = over(sim, id, 10, 40, 0);
    const up = normalize(sim.state.ship.position);
    sim.state.ship.position = scale(up, groundRadius(body, up, sim.system.orientation(body, sim.eph)) + LEGS + 0.3);
    const north = cross(up, normalize(cross(rotate(body.tilt, { x: 0, y: 1, z: 0 }), up)));
    sim.state.ship.attitude = lookLevel(north, up);
    sim.toggleCruise();
    let least = Infinity, most = 0;
    const start = sim.state.ship.position;
    run(sim, 60, () => { const c = clearance(sim); least = Math.min(least, c); most = Math.max(most, c); return false; });
    expect(sim.state.ship.hull).toBe(100);
    expect(least).toBeGreaterThan(0.003);
    expect(most).toBeLessThan(4);
    expect(distance(start, sim.state.ship.position)).toBeGreaterThan(6);
    expect(sim.surface!.heading < 25 || sim.surface!.heading > 335 || id === 'enceladus').toBe(true);
    sim.stop();
    run(sim, 20);
    expect(length(sim.drift)).toBeLessThan(1e-6);
  });

  it('settles gently when flown into the ground, and never with a crash', () => {
    const sim = new Simulation();
    over(sim, 'moon', 5, 5, 12);
    const up = normalize(sim.state.ship.position);
    sim.state.ship.attitude = lookLevel(scale(up, -1), normalize(cross(up, { x: 0, y: 1, z: 0 })));
    sim.input = { ...sim.input, thrust: 1, boost: true };
    run(sim, 25);
    sim.input = { ...sim.input, thrust: 0, boost: false };
    run(sim, 20, () => !!sim.state.landed);
    expect(sim.state.ship.hull).toBe(100);
    expect(clearance(sim)).toBeGreaterThan(-0.001);
  });
});

/** Attitude with the nose along `z` and `y` up. */
function lookLevel(nose: { x: number; y: number; z: number }, up: { x: number; y: number; z: number }) {
  const z = scale(nose, -1), x = normalize(cross(up, z)), y = cross(z, x);
  const w = Math.sqrt(Math.max(0, 1 + x.x + y.y + z.z)) / 2;
  if (w > 0.05) return { w, x: (y.z - z.y) / (4 * w), y: (z.x - x.z) / (4 * w), z: (x.y - y.x) / (4 * w) };
  // Rare half-turn case: build it from two quarter steps instead.
  const s = Math.sqrt(Math.max(0, 1 + x.x - y.y - z.z)) / 2 || 1e-6;
  return { x: s, y: (x.y + y.x) / (4 * s), z: (x.z + z.x) / (4 * s), w: (y.z - z.y) / (4 * s) };
}
