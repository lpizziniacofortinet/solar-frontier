import * as THREE from 'three';
import { type Blueprint, section } from './kit';

/** The BR-20 Atlas: twelve great containers hung round a keel, a bridge on a tower behind them, and six engines. */
export const atlas: Blueprint = {
  paint: 0xc3cccd, trim: 0x4f8f66, reach: 32,
  engines: [-1, 0, 1].flatMap((x) => [-1.9, 2.1].map((y) => [x * 4.2, y, 25.4, 1.6] as [number, number, number, number])),
  retros: [[-7.6, 0, -22.4, 0.8], [7.6, 0, -22.4, 0.8], [-7.6, 0, 14.6, 0.7], [7.6, 0, 14.6, 0.7]],
  crates: [0, 1, 2].flatMap((row) => [[-4.1, 2.9], [4.1, 2.9], [-4.1, -2.7], [4.1, -2.7]].map(([x, y]) => ({ at: [x, y, -13.6 + row * 9.6] as [number, number, number], size: [5.6, 4.7, 8.6] as [number, number, number] }))),
  lights: { side: [9.6, 0.1, 19], nose: [4, -2.4, -24.9], strobes: [[0, 13.4, 16.5], [-8, 5.6, 23], [8, 5.6, 23], [0, -5.6, 0]], windows: [0, 1, 2, 3].map((i) => [3.02, 8.2, 14.2 + i * 1.2]) },
  jets: { nose: [6.6, 0, -23], tail: [0, 0, 22], side: [9.4, 0, 18] },
  legs: [[6, -4.4, -21.6], [6.6, -4.4, 18.6]],
  build({ paint, dark, trim, steel, black, glass, grating, radiator, add, box, loft, tube }) {
    // Blunt bow, a shield for what is behind it.
    loft([section(4.6, 2.6, -25.6, 0, 0.35), section(7.4, 4.8, -23.4, 0, 0.35), section(7.8, 5.2, -20.4, 0, 0.35), section(6.4, 4.2, -18.8, 0, 0.35)], paint);
    box(9.4, 1.1, 0.4, 0, 0, -25.6, black);
    for (const s of [-1, 1]) { box(2.2, 6.6, 0.3, s * 5.4, 0, -21.9, trim); box(0.4, 7.2, 1.2, s * 7.75, 0, -21.9, trim); box(1, 1, 3, s * 7.6, 0, -20.6, dark); }
    // Keel and hangers.
    box(2.0, 2.4, 34, 0, 0.1, -2, dark);
    for (const s of [-1, 1]) for (const y of [-1.4, 1.6]) tube(s * 1.2, y, -19, 15, 0.26, 0.26, steel, 8);
    for (const z of [-18.4, -8.8, 0.8, 10.4]) {
      box(14.6, 0.5, 0.6, 0, 0.1, z, paint); box(0.6, 11, 0.6, 0, 0.1, z, paint);
      for (const s of [-1, 1]) { box(0.4, 11, 0.4, s * 7.1, 0.1, z, dark); for (const y of [-5.4, 5.6]) box(14.4, 0.3, 0.4, 0, y, z, dark); }
    }
    for (const s of [-1, 1]) for (const y of [-5.4, 5.6]) tube(s * 7.1, y, -19, 14, 0.16, 0.16, steel, 6);
    // Walkways along the four edges of the cage.
    for (const s of [-1, 1]) for (const y of [-5.2, 5.8]) add(new THREE.PlaneGeometry(1.8, 32.6).rotateX(-Math.PI / 2).translate(s * 6.3, y, -2.4), grating);
    // Engine house.
    loft([section(6.6, 4.2, 13.4, 0.1, 0.25), section(8.4, 5.2, 15.4, 0.1, 0.25), section(8.4, 5.2, 21.6, 0.1, 0.25), section(6.8, 4.4, 24.2, 0.1, 0.25)], paint);
    for (const s of [-1, 1]) {
      box(1.2, 1.6, 7.4, s * 8.9, 0.1, 18.6, trim);
      for (let i = 0; i < 5; i++) box(0.12, 4.4, 1.0, s * 8.5, 0.1 + 3.6 * (i % 2 ? 0.02 : -0.02), 15.6 + i * 1.5, radiator);
      box(0.3, 3.6, 5, s * 6.2, 6.6, 20, radiator);
    }
    box(9, 0.6, 5, 0, 5.4, 18.8, dark);
    // Bridge tower, high enough to see over the load.
    loft([section(1.7, 1.6, 13.6, 6.6, 0.2), section(2, 1.8, 15.4, 6.6, 0.2), section(2, 1.8, 18.6, 6.6, 0.2)], paint);
    box(6, 2.0, 5.6, 0, 9.0, 15.8, paint); box(9.6, 0.9, 1.7, 0, 9.2, 14.8, paint);
    box(5.6, 0.85, 0.2, 0, 9.3, 12.95, glass); box(6.1, 0.3, 5.8, 0, 10.1, 15.8, trim);
    for (const s of [-1, 1]) { box(1.6, 0.6, 0.15, s * 3.9, 9.3, 13.92, glass); box(0.08, 2.6, 0.08, s * 1.6, 11.4, 17, steel); }
    add(new THREE.SphereGeometry(1.0, 14, 6, 0, Math.PI * 2, 0, 1).rotateX(-0.8).translate(0, 11.0, 15.4), steel);
    box(0.1, 3, 0.1, 0, 11.8, 16.5, steel);
  },
};
