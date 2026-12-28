import * as THREE from 'three';
import { type Blueprint, Hull, section } from './kit';

/** The HX-7 Pathfinder: a cabin and an observation dome out in front, four round tanks on a long truss, and a survey dish. */
export const pathfinder: Blueprint = {
  paint: 0xf4efe2, trim: 0xd9a21f, reach: 24,
  engines: [[0, 2.0, 17.8, 1.15], [-2.0, -0.7, 17.8, 1.15], [2.0, -0.7, 17.8, 1.15]],
  retros: [[-3.2, 0, -11.6, 0.5], [3.2, 0, -11.6, 0.5]],
  crates: [-1, 1].flatMap((s) => [0, 1].map((i) => ({ at: [s * 1.95, -0.1, 9.7 + i * 2.4 - 1.2] as [number, number, number], size: [1.7, 1.9, 2.2] as [number, number, number] }))),
  lights: { side: [7.35, 0.2, 2.6], nose: [1.7, -1.3, -18.6], strobes: [[0, 9.2, -5], [-6.8, 0.2, -4.2], [6.8, 0.2, -4.2]], windows: [0, 1, 2, 3, 4].map((i) => [2.92, 0.35, -16.4 + i * 0.95]) },
  jets: { nose: [2.7, -0.2, -17.5], tail: [0, 0.6, 15.5], side: [7.2, 0, 2] },
  legs: [[2, -1.2, -14.5], [2.2, -1.5, 14.5]],
  build({ paint, dark, trim, steel, black, glass, grating, foil, radiator, add, box, loft, tube }) {
    // Cabin, with a wide window and a glass dome on top for looking at things.
    loft([section(1.2, 0.5, -20.4, -0.5), section(2.3, 1.1, -18.8, -0.35), section(2.9, 1.5, -15.6, -0.1), section(2.9, 1.5, -11.8, 0), section(2.0, 1.2, -10.2, 0.1)], paint);
    loft([section(1.35, 0.16, -19, 0.55), section(1.95, 0.75, -17.2, 1), section(2.05, 0.85, -15.6, 1.15)], glass);
    for (const x of [-0.95, 0, 0.95]) box(0.12, 0.12, 2, x * 1.2, 1.55 - Math.abs(x) * 0.2, -16.6, dark);
    add(new THREE.SphereGeometry(1.35, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.4, -13), glass);
    add(new THREE.TorusGeometry(1.38, 0.14, 6, 20).rotateX(Math.PI / 2).translate(0, 1.45, -13), trim);
    box(5.94, 0.35, 1.0, 0, -0.75, -13.4, trim);
    box(1.6, 0.7, 0.1, 0, -0.62, -20.4, black);
    // Instrument booms ahead of the nose.
    for (const [x, y, z] of [[-1.5, -1.5, -25.5], [0.9, -1.7, -23.5]]) {
      tube(x, y, z, -15, 0.07, 0.13, steel, 6);
      box(0.55, 0.55, 0.8, x, y, z, dark);
    }

    // Truss: four long rails with frames.
    for (const x of [-0.9, 0.9]) for (const y of [-0.7, 0.9]) tube(x, y, -10.5, 13, 0.14, 0.14, steel, 6);
    for (let i = 0; i < 11; i++) {
      box(2.1, 0.14, 0.18, 0, 0.9, -9.6 + i * 2.2, dark); box(2.1, 0.14, 0.18, 0, -0.7, -9.6 + i * 2.2, dark);
      for (const x of [-0.95, 0.95]) box(0.14, 1.7, 0.18, x, 0.1, -9.6 + i * 2.2, dark);
    }
    box(0.9, 0.8, 21, 0, 0.1, 0.8, dark);
    add(new THREE.PlaneGeometry(1.7, 22.6).rotateX(-Math.PI / 2).translate(0, 1.06, 1.2), grating);
    // Tanks: the reason to own one.
    for (const s of [-1, 1]) for (const z of [-4.2, 2.6]) {
      add(new THREE.SphereGeometry(3.05, 22, 14).translate(s * 4.1, 0.1, z), foil);
      add(new THREE.TorusGeometry(3.08, 0.13, 6, 28).translate(s * 4.1, 0.1, z), trim);
      add(new THREE.TorusGeometry(3.08, 0.1, 6, 28).rotateY(Math.PI / 2).translate(s * 4.1, 0.1, z), steel);
      box(1.2, 0.5, 0.9, s * 1.3, 0.1, z, dark);
      tube(s * 0.6, 1.3, z - 2, z + 2, 0.18, 0.18, trim, 8);
    }
    // Survey dish on a mast.
    box(0.35, 4.6, 0.35, 0, 3.2, -5, steel);
    const dish = add(new THREE.SphereGeometry(3.4, 26, 7, 0, Math.PI * 2, 0, 0.72), steel);
    dish.rotation.x = 1.95;
    dish.position.set(0, 5.6, -2.9);
    tube(0, 6.75, -8.6, -5, 0.09, 0.05, dark, 6);
    box(0.5, 0.5, 0.5, 0, 6.8, -8.6, trim);
    box(0.06, 3, 0.06, 0, 7.7, -5, steel);

    loft([section(1.4, 1.0, 12.2, 0.2), section(2.9, 2.3, 13.6, 0.4), section(3.1, 2.5, 15.6, 0.4), section(2.5, 2.1, 17, 0.35)], paint);
    box(6.26, 0.5, 0.7, 0, 0.4, 14.6, trim);
    for (const s of [-1, 1]) add(new Hull().loft([
      [[s * 2.7, 0.9, 12.8], [s * 2.82, 0.9, 12.8], [s * 2.82, 0.9, 16.4], [s * 2.7, 0.9, 16.4]],
      [[s * 7.6, 4.0, 14.6], [s * 7.68, 4.0, 14.6], [s * 7.68, 4.0, 18], [s * 7.6, 4.0, 18]],
    ]).build(), radiator);
  },
};
