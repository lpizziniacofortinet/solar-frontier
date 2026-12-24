import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core/Simulation';
import { distance } from '../src/sim/math';
import { courseTo, shipGlobal } from '../src/sim/Navigation';
import { SolarSystem } from '../src/sim/SolarSystem';

const run = (sim: Simulation, seconds: number, until: () => boolean) => {
  let i = 0;
  for (; i < seconds * 60 && !until(); i++) sim.tick();
  return i / 60;
};

export const tripTests = (part: number) => describe('autopilot', () => {
  // Two halves, so that the test runner can work on them side by side.
  const ids = new SolarSystem().bodies.filter((b) => b.kind !== 'port').map((b) => b.id).filter((id, i) => id !== 'earth' && i % 2 === part);
  it.each(ids)('flies from Earth to %s and back unharmed', (id) => {
    const sim = new Simulation();
    let worst = 0;
    for (const target of [id, 'earth']) {
      sim.setTarget(target);
      const planned = courseTo(target, sim.state, sim.system, sim.eph).eta;
      const t0 = sim.state.time;
      sim.toggleAutopilot();
      sim.setWarp(10_000);
      const log: [number, number][] = [];
      const took = run(sim, 400, () => {
        log.push([sim.state.time, courseTo(target, sim.state, sim.system, sim.eph).eta]);
        return !sim.state.autopilot;
      });
      // The arrival time shown during the flight has to come true.
      for (const [at, eta] of log) {
        const left = sim.state.time - at;
        if (left > 60) worst = Math.max(worst, Math.abs(eta - left) / left);
      }
      expect(sim.state.autopilot).toBeNull();
      expect(sim.state.ship.hull).toBe(100);
      expect(sim.state.ship.refId).toBe(target);
      const body = sim.system.get(target);
      const gap = distance(shipGlobal(sim.state, sim.eph), sim.eph.position[target]);
      expect(Math.abs(gap - body.standoff)).toBeLessThan(0.5);
      expect(took).toBeLessThan(150);
      const actual = sim.state.time - t0;
      expect(actual / planned).toBeGreaterThan(0.6);
      expect(actual / planned).toBeLessThan(1.6);
    }
    expect(worst).toBeLessThan(0.05);
  });
});
