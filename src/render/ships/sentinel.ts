import * as THREE from 'three';
import { type Blueprint, Hull, section } from './kit';

/** The PV-3 Sentinel: a low armoured wedge with canted fins, a slit for a window and four mounts under the chin. */
export const sentinel: Blueprint = {
  paint: 0x7e909c, trim: 0xe3b23a, reach: 17,
  engines: [[-2.3, 0.2, 11.6, 1.3], [2.3, 0.2, 11.6, 1.3], [-5.3, 0, 9.8, 0.75], [5.3, 0, 9.8, 0.75]],
  retros: [[-5.3, 0, -1.6, 0.6], [5.3, 0, -1.6, 0.6]],
  crates: [{ at: [0, -1.75, 5.6], size: [2.6, 1.1, 4.4] }],
  lights: { side: [8.1, 0.1, 6], nose: [1.2, -0.95, -11.6], strobes: [[-8.2, 4.1, 9.7], [8.2, 4.1, 9.7], [0, -1.6, 1]], windows: [] },
  jets: { nose: [1.8, 0, -11], tail: [0, 0.3, 9.6], side: [7.6, 0, 5] },
  legs: [[1.3, -0.8, -8.5], [3.4, -1.1, 6]],
  build({ paint, dark, trim, steel, black, glass, grating, radiator, add, box, loft, tube }) {
    loft([section(0.7, 0.25, -14.6, -0.35, 0.3), section(1.9, 0.8, -11.2, -0.15, 0.3), section(3.3, 1.35, -5, 0.05, 0.3), section(4.3, 1.6, 2, 0.15, 0.3), section(4.2, 1.6, 8, 0.2, 0.3), section(3.4, 1.3, 10.2, 0.2, 0.3)], paint);
    // Raised armour over the cabin, with only a slit left open.
    loft([section(0.9, 0.08, -10.4, 0.75, 0.3), section(1.5, 0.5, -8.4, 1.05, 0.3), section(1.65, 0.62, -7.2, 1.2, 0.3)], glass);
    loft([section(1.9, 0.75, -7.2, 1.2, 0.3), section(2.2, 0.95, -4, 1.4, 0.3), section(1.8, 0.8, 1.5, 1.5, 0.3), section(1.1, 0.4, 6.5, 1.5, 0.3)], paint);
    for (const s of [-1, 1]) {
      const plate = box(0.9, 0.12, 2.8, 0, 0, 0, dark);
      plate.position.set(s * 1.3, 1.35, -8.8); plate.rotation.set(0.34, 0, -s * 0.5);
    }
    // Bright bands across the hull: this ship wants to be seen.
    for (const z of [-3.2, -2.3]) loft([section(3.72 + (z + 3.2) * 0.143, 1.5, z, 0.08, 0.3), section(3.78 + (z + 3.2) * 0.143, 1.5, z + 0.45, 0.08, 0.3)], trim);
    // Turret behind the cabin.
    add(new THREE.CylinderGeometry(1.0, 1.25, 0.7, 10).translate(0, 2.5, -1.2), dark);
    tube(0.35, 2.7, -4.6, -1, 0.12, 0.16, steel, 8); tube(-0.35, 2.7, -4.6, -1, 0.12, 0.16, steel, 8);
    for (const s of [-1, 1]) {
      // Chin guns, and mounts under the wing roots.
      box(0.9, 0.55, 3.2, s * 1.7, -1.15, -7, dark); tube(s * 1.7, -1.2, -13.4, -8, 0.12, 0.2, steel, 8);
      box(0.7, 0.9, 2.6, s * 4.9, -1.0, 1.2, dark); tube(s * 4.9, -1.3, -3.6, 4, 0.42, 0.42, steel, 10);
      // Outer engines in the wing roots.
      add(new Hull().loft([
        [[s * 3.4, 0.9, -3.6], [s * 3.9, 0.9, 8.6], [s * 3.9, -0.8, 8.6], [s * 3.4, -0.7, -4.2]],
        [[s * 7.8, 0.35, 3.4], [s * 7.8, 0.35, 8.4], [s * 7.8, -0.15, 8.4], [s * 7.8, -0.15, 3]],
      ]).build(), paint);
      tube(s * 5.3, 0, -1.4, 8.8, 0.85, 1.0, dark, 12); tube(s * 5.3, 0, 0.6, 1.2, 1.02, 1.04, trim, 12);
      // Canted fins.
      add(new Hull().loft([
        [[s * 6.6, 0.3, 3.8], [s * 6.9, 0.3, 3.8], [s * 6.9, 0.3, 8.8], [s * 6.6, 0.3, 8.8]],
        [[s * 8.1, 4.0, 7.8], [s * 8.22, 4.0, 7.8], [s * 8.22, 4.0, 10.2], [s * 8.1, 4.0, 10.2]],
      ]).build(), paint);
      box(0.3, 0.6, 2.4, s * 8.05, 3.75, 8.9, trim);
      add(new Hull().loft([
        [[s * 6.4, -0.1, 4.4], [s * 6.7, -0.1, 4.4], [s * 6.7, -0.1, 8.4], [s * 6.4, -0.1, 8.4]],
        [[s * 7.4, -2.6, 7.2], [s * 7.5, -2.6, 7.2], [s * 7.5, -2.6, 9], [s * 7.4, -2.6, 9]],
      ]).build(), dark);
      for (let i = 0; i < 4; i++) box(1.6, 0.14, 0.5, s * 2.4, 1.86, 3.2 + i * 1.2, radiator);
      box(1.3, 0.8, 0.3, s * 2.9, 0.5, -4.9, black);
      add(new THREE.PlaneGeometry(1.24, 0.74).rotateY(Math.PI).translate(s * 2.9, 0.5, -5.12), grating);
    }
  },
};
