import { INK } from './config';
import type { Painter } from './CockpitScreens';

/** A ship seen from above, in metres with the nose up: right-hand halves of its outlines, mirrored when drawn. */
interface Plan {
  /** Solid outlines, from the middle line round and back to it. */
  body: number[][];
  /** Closed shapes on the right-hand side, with a twin on the left. */
  sides: number[][];
  /** Finer lines of the same kind. */
  thin: number[][];
  crates: { at: [number, number]; size: [number, number] }[];
  /** Place of each nozzle on the right or in the middle, and its half width; and of the front thrusters. */
  engines: [number, number, number][];
  retros: [number, number][];
}

const PLANS: Record<string, Plan> = {
  wayfarer: {
    body: [[0, -17.4, 1.4, -17.4, 3.4, -14.6, 3.6, -9.3, 0, -9.3], [0, -9.3, 1, -9.3, 1, 6.7, 0, 6.7], [0, 6.7, 5.3, 6.7, 4.8, 12.9, 0, 12.9]],
    sides: [[10.4, 6.2, 12.6, 6.2, 12.9, 12.3, 10.1, 12.3], [2, 12.9, 3.9, 12.9, 4.2, 14.3, 1.7, 14.3]],
    thin: [[5.3, 7.9, 10.4, 8.7, 10.4, 10.1, 5.3, 10.9]],
    crates: [0, 1, 2].map((i) => ({ at: [3.1, -5.7 + i * 4.8], size: [3.3, 4.2] })),
    engines: [[3, 14.3, 1.1], [11.5, 12.3, 1.1]], retros: [[11.5, 5.8]],
  },
  swallow: {
    body: [[0, -13.4, 0.8, -11, 1.8, -7, 2.3, -2, 2.3, 5, 1.4, 9, 0, 9]],
    sides: [[2.6, -3, 4.9, -3, 5.1, 9.4, 2.4, 9.4]], thin: [[5, 0.6, 9.2, 6.4, 9.2, 9.2, 5, 7]],
    crates: [{ at: [0, 0.5], size: [2.6, 3] }, { at: [0, 4.3], size: [2.6, 3] }],
    engines: [[3.75, 9.6, 1.3]], retros: [[3.75, -3.3]],
  },
  pathfinder: {
    body: [[0, -20.4, 1.6, -20.4, 3.4, -16, 3.4, -11, 0, -10], [0, -10, 1, -10, 1, 12.4, 0, 12.4], [0, 12.4, 3.6, 13.4, 3.6, 17, 0, 17]],
    sides: [-4.2, 2.6].map((z) => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [4.1 + 3.05 * Math.cos((i + 0.5) * Math.PI / 4), z + 3.05 * Math.sin((i + 0.5) * Math.PI / 4)])),
    thin: [[3.6, 13.4, 8.4, 14.6, 8.4, 18, 3.6, 16.6]],
    crates: [0, 1].map((i) => ({ at: [2.6, 8.2 + i * 2.6], size: [2.2, 2.2] })),
    engines: [[0, 17.3, 1.1], [2.5, 17.3, 1.1]], retros: [[3.7, -11.8]],
  },
  packhorse: {
    body: [[0, -18.3, 3, -18.3, 3.6, -15, 3.6, -9.4, 0, -9.4], [0, 14.8, 7, 14.8, 7, 17.6, 0, 17.6]],
    sides: [[6, -8.4, 7.1, -8.4, 7.1, 14.8, 6, 14.8]], thin: [],
    crates: [0, 1, 2, 3].map((i) => ({ at: [2.95, -5.8 + i * 5.7], size: [4.9, 5] })),
    engines: [[1.8, 17.9, 1.1], [5.4, 17.9, 1.1]], retros: [[6.5, -8.7]],
  },
  sentinel: {
    body: [[0, -14.6, 0.9, -14.6, 2.3, -11, 4.4, -4.5, 4.9, 8.4, 3.6, 10.2, 0, 10.2], [0, -7.4, 1.7, -7.4, 2.1, 1, 0, 6.5]],
    sides: [[4.7, -4, 8.2, 3.4, 8.2, 8.6, 4.9, 8.6]], thin: [[8.2, 4.4, 9.2, 7.8, 9.2, 10.4, 8.2, 9]],
    crates: [{ at: [0, 3.6], size: [3, 4] }],
    engines: [[2.6, 10.6, 1.3], [6.2, 9, 0.8]], retros: [[6.2, -1.4]],
  },
  atlas: {
    body: [[0, -25.6, 5, -25.6, 8, -23, 8, -20, 0, -18.8], [0, -18.8, 1, -18.8, 1, 13.4, 0, 13.4], [0, 13.4, 7, 13.4, 9, 15.4, 9, 21.6, 7, 24.2, 0, 24.2], [0, 13.4, 3.4, 13.4, 3.4, 18.6, 0, 18.6]],
    sides: [], thin: [],
    crates: [0, 1, 2].flatMap((i) => [2.9, 6.5].map((x) => ({ at: [x, -13.6 + i * 9.8] as [number, number], size: [3.2, 8.8] as [number, number] }))),
    engines: [[0, 24.6, 1.6], [4.4, 24.6, 1.6]], retros: [[8.4, -21]],
  },
};

/**
 * A ship from above, nose up, 230 units long. Its lines turn amber and red with damage, and
 * containers fill with the hold.
 */
export function schematic(p: Painter, id: string, x: number, y: number, thrust: number, hull: number, load: number, k = 1): void {
  const plan = PLANS[id] ?? PLANS.wayfarer;
  const all = [...plan.body, ...plan.sides, ...plan.thin].flat();
  const top = Math.min(...all.filter((_, i) => i % 2)), foot = Math.max(...all.filter((_, i) => i % 2)), wide = Math.max(...all.filter((_, i) => i % 2 === 0));
  // Each ship fills the space, so that a large one is not cut off nor a small one lost.
  const m = Math.min(228 / (foot - top), 92 / wide) * k, middle = (top + foot) / 2;
  const at = (list: number[], s = 1) => list.map((n, i) => (i % 2 ? y + (n - middle) * m : x + n * s * m));
  const color = hull < 35 ? INK.red : hull < 70 ? INK.amber : INK.cyan;
  for (const b of plan.body) for (const s of [-1, 1]) p.line(at(b, s), color, 2);
  for (const s of [-1, 1]) {
    for (const o of plan.sides) p.line(at([...o, ...o.slice(0, 2)], s), color, 2);
    for (const o of plan.thin) p.line(at([...o, ...o.slice(0, 2)], s), INK.line, 1.5);
  }
  const twins = <T extends { x: number }>(list: T[]) => list.flatMap((c) => (c.x ? [{ ...c, s: -1 }, { ...c, s: 1 }] : [{ ...c, s: 1 }]));
  const crates = twins(plan.crates.map((c) => ({ ...c, x: c.at[0] })));
  crates.forEach(({ at: [cx, cy], size: [w, l], s }, i) => {
    const [bx, by] = at([cx * s - w / 2, cy - l / 2]), full = load > i / crates.length + 0.001;
    if (full) p.rect(bx, by, w * m, l * m, '#1d5a63');
    p.box(bx, by, w * m, l * m, full ? INK.cyan : INK.line);
  });
  const burn = Math.min(1.5, Math.abs(thrust));
  if (burn <= 0.01) return;
  const flame = (cx: number, cy: number, w: number, back: 1 | -1, ink: string) => {
    const [ex, ey] = at([cx, cy]), tip = (5 + 24 * (Math.round(burn * 5) / 5)) * k;
    p.poly([ex - w * m, ey + 3 * back, ex + w * m, ey + 3 * back, ex, ey + (3 + tip) * back], ink);
  };
  if (thrust > 0) for (const { x: cx, y: cy, w, s } of twins(plan.engines.map(([a, b, c]) => ({ x: a, y: b, w: c })))) flame(cx * s, cy, w, 1, thrust > 1.01 ? INK.amber : INK.cyan);
  else for (const { x: cx, y: cy, s } of twins(plan.retros.map(([a, b]) => ({ x: a, y: b })))) flame(cx * s, cy, 0.8, -1, INK.amber);
}
