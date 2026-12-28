import { describe, expect, it } from 'vitest';
import { carve } from '../src/render/AsteroidView';
import { HULK_TIME } from '../src/core/FleetDesk';
import { Simulation } from '../src/core/Simulation';
import { AU } from '../src/sim/constants';
import { rockRadius, rocksRound } from '../src/sim/Asteroids';
import { length, normalize, vec } from '../src/sim/math';
import { FURTHEST, SHAPES, rockShape } from '../src/sim/RockShape';
import { makeCraft } from '../src/sim/Traffic';

const ways = Array.from({ length: 3000 }, (_, i) => { const y = 1 - (2 * i + 1) / 3000, a = i * 2.39996, r = Math.sqrt(1 - y * y); return vec(Math.cos(a) * r, y, Math.sin(a) * r); });

describe('asteroid shapes', () => {
  it('differ from each other, but keep to one size', () => {
    const seen = new Set<string>();
    for (let i = 0; i < SHAPES; i++) {
      const r = ways.map((v) => rockShape(i).radius(v)), mean = r.reduce((a, b) => a + b, 0) / r.length;
      // The long ones are slimmer, so that their ends stay within reach.
      expect(mean).toBeGreaterThan(0.6);
      expect(mean).toBeLessThan(1.05);
      expect(Math.max(...r)).toBeLessThanOrEqual(FURTHEST);
      expect(Math.min(...r)).toBeGreaterThan(0.3);
      seen.add(r.slice(0, 5).map((v) => v.toFixed(3)).join());
    }
    expect(seen.size).toBe(SHAPES);
  });

  it('never reach beyond where ships start to look out for them', () => {
    for (const rock of rocksRound(vec(2.66 * AU, 900, 4000)).slice(0, 40)) for (const v of ways.filter((_, i) => i % 40 === 0)) {
      expect(rockRadius(rock, v, 1234)).toBeLessThan(rock.size * 1.6);
    }
  });

  it('are drawn where they are touched, closed and facing outwards', () => {
    for (let shape = 0; shape < SHAPES; shape++) {
      const work = carve(shape, 12);
      let step = work.next();
      while (!step.done) step = work.next();
      const p = step.value.attributes.position, n = step.value.attributes.normal, index = step.value.index!;
      expect(p.count).toBe(6 * 12 * 12 + 2);
      let volume = 0;
      for (let i = 0; i < p.count; i++) {
        const at = vec(p.getX(i), p.getY(i), p.getZ(i));
        expect(length(at)).toBeCloseTo(rockShape(shape).radius(normalize(at)), 4);
        expect(length(vec(n.getX(i), n.getY(i), n.getZ(i)))).toBeCloseTo(1, 3);
      }
      const at = (i: number) => [p.getX(index.getX(i)), p.getY(index.getX(i)), p.getZ(index.getX(i))];
      for (let i = 0; i < index.count; i += 3) { const [a, b, c] = [at(i), at(i + 1), at(i + 2)]; volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }
      expect(volume).toBeGreaterThan(1.5);
    }
  });
});

describe('ships that are shot down', () => {
  it('leave a hulk that drifts for a while, moves with the frame, and is not saved', () => {
    const sim = new Simulation(), { fleet, state } = sim;
    state.docked = null;
    const c = makeCraft('test', 'pirate', 'wayfarer', { name: 'Test', mood: 'attack' });
    Object.assign(c.ship, { refId: state.ship.refId, position: vec(9000, 1, 2), velocity: vec(0, 0, 0) });
    state.craft = [c];
    fleet.harm(c, 1e6, 'someone');
    expect(fleet.hulks).toHaveLength(1);
    expect(fleet.hulks[0]).toMatchObject({ specId: 'wayfarer', kind: 'pirate' });
    fleet.shift(vec(5, 0, 0), vec(1, 0, 0), state.ship.refId);
    expect(fleet.hulks[0].position.x).toBe(9005);
    expect(fleet.hulks[0].velocity.x).toBe(1);
    expect(JSON.stringify(state)).not.toContain('hulk');
    fleet.hulks[0].age = HULK_TIME;
    sim.tick();
    expect(fleet.hulks).toHaveLength(0);
  });
});
