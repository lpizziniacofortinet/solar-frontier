import * as THREE from 'three';
import { type Blueprint, section } from './kit';

/** The BR-9 Packhorse: a flat deck of eight cradles, with a tall cab at the front and four plain engines behind. */
export const packhorse: Blueprint = {
  paint: 0xd9d3c2, trim: 0xd98a1a, reach: 24,
  engines: [[-5.2, -0.3, 18.6, 1.1], [-1.75, -0.3, 18.6, 1.1], [1.75, -0.3, 18.6, 1.1], [5.2, -0.3, 18.6, 1.1]],
  retros: [[-6.3, -0.9, -8.2, 0.6], [6.3, -0.9, -8.2, 0.6]],
  crates: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ at: [i % 2 ? 2.75 : -2.75, 1.75, -4.9 + Math.floor(i / 2) * 5.2], size: [4.6, 3.4, 4.6] })),
  lights: { side: [6.5, -0.6, 0], nose: [2.6, -1.5, -18.1], strobes: [[0, 5.7, -10.6], [-6.4, 2.4, 16.5], [6.4, 2.4, 16.5]], windows: [0, 1, 2].map((i) => [3.33, 1.1, -14.6 + i * 1.1]) },
  jets: { nose: [3.2, 0.3, -17], tail: [0, 0, 16.5], side: [6.6, -0.5, 4] },
  legs: [[2.4, -1.4, -14], [5.6, -1.6, 14.2]],
  build({ paint, dark, trim, steel, black, glass, grating, radiator, add, box, loft, tube }) {
    // Cab: upright, with a big sloping windscreen, like a lorry's.
    loft([section(2.6, 1.2, -18.3, -0.5, 0.25), section(3.2, 1.7, -17, -0.2, 0.25), section(3.3, 2.5, -14.6, 0.6, 0.25), section(3.3, 2.7, -10.8, 0.8, 0.25), section(2.6, 2.0, -9.4, 0.4, 0.25)], paint);
    loft([section(2.55, 0.12, -17.1, 1.5, 0.2), section(2.75, 0.75, -15.6, 2.2, 0.2), section(2.8, 0.85, -14.4, 2.45, 0.2)], glass);
    for (const x of [-1.75, -0.6, 0.6, 1.75]) {
      const bar = box(0.14, 0.14, 1.95, 0, 0, 0, dark);
      bar.position.set(x, 2.3, -16.35); bar.rotation.x = 0.72;
    }
    box(5.8, 0.3, 1.2, 0, 3.55, -13.9, trim); // brow
    box(6.7, 0.7, 0.5, 0, -1.05, -17.3, trim); // bumper
    for (const s of [-1, 1]) { box(0.5, 1.7, 0.6, s * 3.6, 1.6, -13, dark); box(0.06, 2.4, 0.06, s * 2.2, 4.8, -10.8, steel); }
    box(1.6, 0.8, 1.4, 0, 3.8, -11.4, dark);

    // Deck: two heavy rails, cross members and posts at the corners of every cradle.
    for (const s of [-1, 1]) {
      box(1.1, 1.2, 25, s * 5.6, -0.75, 4.2, paint);
      box(1.14, 0.3, 25.1, s * 5.6, -0.55, 4.2, trim);
      box(0.8, 0.9, 25, s * 1.4, -0.8, 4.2, dark);
      tube(s * 3.4, -1.1, -8.6, 15, 0.3, 0.3, steel, 8);
      for (let i = 0; i < 5; i++) box(0.3, 3.6, 0.3, s * 5.35, 1.6, -7.45 + i * 5.2, dark);
    }
    for (let i = 0; i < 10; i++) box(12, 0.5, 0.5, 0, -0.45, -7.5 + i * 2.6, i % 2 ? dark : steel);
    add(new THREE.PlaneGeometry(10.1, 24.4).rotateX(-Math.PI / 2).translate(0, -0.16, 4.2), grating);
    // Handling arm folded along the middle.
    box(0.5, 0.5, 12, 0, 3.75, 3.5, trim); box(0.8, 4, 0.8, 0, 1.6, 9.8, dark); add(new THREE.SphereGeometry(0.7, 10, 8).translate(0, 3.75, 9.8), steel);

    loft([section(6.2, 1.5, 15, 0, 0.2), section(6.8, 2.1, 15.8, 0.1, 0.2), section(6.8, 2.1, 17, 0.1, 0.2), section(6.2, 1.7, 17.8, 0, 0.2)], paint);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) box(1.9, 0.12, 1.4, s * 4.3, 2.26 + i * 0.32, 16.3, i === 3 ? steel : radiator);
    box(3, 0.5, 1.9, 0, 2.3, 16.4, black);
    for (const x of [-5.2, -1.75, 1.75, 5.2]) box(2.2, 0.3, 0.8, x, -2.0, 16.6, trim);
  },
};
