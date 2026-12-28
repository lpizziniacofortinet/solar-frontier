import * as THREE from 'three';
import { type Blueprint, Hull, section } from './kit';

/**
 * The HX-4 Wayfarer: 32 m of light freighter. A glazed command module, an open cargo spine with
 * real containers, a broad engine block, outrigger engines and raked radiators.
 */
export const wayfarer: Blueprint = {
  paint: 0xfaf6ec, trim: 0xd8702c, reach: 21,
  engines: [[-1.75, 0.1, 14.2, 1.15], [1.75, 0.1, 14.2, 1.15], [-8.2, 0.5, 13.4, 0.8], [8.2, 0.5, 13.4, 0.8]],
  retros: [[-8.2, 0.5, 0.3, 0.62], [8.2, 0.5, 0.3, 0.62], [-3.1, -0.35, -12.7, 0.42], [3.1, -0.35, -12.7, 0.42]],
  crates: [0, 1, 2, 3, 4, 5].map((i) => ({ at: [i % 2 ? 2.05 : -2.05, 0.2, -4.6 + Math.floor(i / 2) * 4.3], size: [2.1, 2.1, 3.9] })),
  lights: {
    side: [9.35, 0.5, 5.5], nose: [1.55, -1.25, -16.5], strobes: [[-5.25, 6.7, 15.3], [5.25, 6.7, 15.3], [0, -1.7, 9]],
    windows: [0, 1, 2, 3].map((i) => [2.77, 0.3, -12 + i * 0.85]),
  },
  jets: { nose: [2.6, -0.5, -15], tail: [0, 0.3, 12.6], side: [8.2, 0.5, 6.5] },
  legs: [[2.2, -0.9, -13], [3, -1.2, 9.5]],
  build({ paint, dark, trim, steel, black, glass, grating, radiator, add, box, loft }) {
    // Command module: blunt nose, wrap-round glazing with frames, and a brow over it.
    loft([section(0.9, 0.35, -17.6, -0.55), section(2.0, 0.75, -16, -0.5), section(2.75, 1.05, -12.4, -0.35), section(2.75, 1.2, -8.6, -0.2), section(1.9, 1.1, -7, -0.1)], paint);
    loft([section(1.15, 0.12, -15.7, 0.25), section(1.75, 0.62, -13.9, 0.75), section(1.95, 0.8, -11.8, 0.95)], glass);
    loft([section(2.05, 0.86, -11.8, 0.95), section(2.1, 0.95, -9, 0.95), section(1.4, 0.55, -7.2, 0.9)], paint);
    // Window frames follow the glass: sloping up from the nose, then more gently to the brow.
    for (const x of [-1, -0.36, 0.36, 1]) {
      const edge = [[0.67 * x, 0.39, -15.7], [1.02 * x, 1.39, -13.9], [1.13 * x, 1.77, -11.8]].map((v) => new THREE.Vector3(...v));
      for (const i of [0, 1]) {
        const bar = add(new THREE.BoxGeometry(0.1, 0.1, edge[i].distanceTo(edge[i + 1])), dark);
        bar.position.copy(edge[i]).lerp(edge[i + 1], 0.5);
        bar.lookAt(edge[i + 1]);
      }
    }
    box(2.06, 0.1, 0.12, 0, 1.4, -13.9, dark);
    box(1.0, 0.5, 0.05, 0, -0.62, -17.66, black); // sensor window
    for (const s of [-1, 1]) {
      box(0.5, 0.55, 3.2, s * 2.85, -0.35, -10.8, trim);
      box(0.24, 0.24, 2.4, s * 1.55, -1.25, -15.2, steel); // sensor booms
    }

    // Spine: a truss with tanks and conduits, open so that the cargo shows.
    box(1.5, 1.3, 14.5, 0, 0.35, -0.2, dark);
    box(0.7, 0.5, 13, 0, 1.25, 0, paint);
    for (let i = 0; i < 7; i++) {
      box(2.5, 0.16, 0.22, 0, 1.0, -6 + i * 2, steel);
      box(0.3, 0.34, 0.8, i % 2 ? 0.55 : -0.55, 1.45, -5.4 + i * 1.9, i % 3 ? dark : trim);
    }
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.13, 0.13, 13.4, 6).rotateX(Math.PI / 2).translate(s * 0.95, 0.85, -0.2), steel);
      add(new THREE.CylinderGeometry(0.13, 0.13, 13.4, 6).rotateX(Math.PI / 2).translate(s * 0.95, -0.35, -0.2), steel);
    }
    // Walkways along the spine, and grating between its rails.
    for (const s of [-1, 1]) {
      add(new THREE.PlaneGeometry(13.2, 1.1).rotateY(Math.PI / 2).translate(s * 0.96, 0.25, -0.2), grating);
      add(new THREE.PlaneGeometry(2.6, 13).rotateX(-Math.PI / 2).translate(s * 2.2, -1.06, -0.2), grating);
    }
    // Empty cradles stay visible.
    for (const { at: [x, , z] } of this.crates) for (const e of [-1.4, 1.4]) box(1.9, 0.14, 0.2, Math.sign(x) * 1.75, -0.95, z + e, steel);

    // Engine block, with intakes, main nozzles and outriggers on raked pylons.
    loft([section(2.0, 1.2, 7, 0.2), section(3.7, 1.75, 8.6, 0.2), section(3.9, 1.85, 11.6, 0.2), section(3.3, 1.5, 13, 0.15)], paint);
    box(3.4, 0.3, 3.2, 0, 2.1, 10, dark);
    box(1.1, 0.5, 1.8, 0, 2.4, 10.2, trim);
    for (const s of [-1, 1]) {
      box(1.0, 1.1, 0.4, s * 2.7, 0.45, 8.0, black);
      const pylon = add(new Hull().loft([
        [[s * 3.5, 0.75, 8], [s * 3.5, 0.75, 12], [s * 3.5, 0.15, 12], [s * 3.5, 0.15, 7.6]],
        [[s * 7.6, 0.75, 6.4], [s * 7.6, 0.75, 9.4], [s * 7.6, 0.35, 9.4], [s * 7.6, 0.35, 6.2]],
      ]).build(), paint);
      pylon.castShadow = true;
      add(new THREE.BoxGeometry(2.6, 0.08, 0.5).translate(s * 5.6, 0.8, 8.2), trim);
      // Outrigger engine: long, thin and unmistakable in outline.
      add(new THREE.CylinderGeometry(0.62, 1.05, 2.2, 10).rotateX(-Math.PI / 2).translate(s * 8.2, 0.5, 1.6), dark);
      add(new THREE.CylinderGeometry(1.08, 1.08, 7.6, 10).rotateX(-Math.PI / 2).translate(s * 8.2, 0.5, 6.5), paint);
      add(new THREE.CylinderGeometry(1.16, 1.16, 0.5, 10).rotateX(-Math.PI / 2).translate(s * 8.2, 0.5, 4.2), trim);
      add(new THREE.CylinderGeometry(1.0, 0.8, 2.4, 10).rotateX(Math.PI / 2).translate(s * 8.2, 0.5, 11.4), dark);
      // Radiators rake up and back from the engine block.
      const panel = add(new Hull().loft([
        [[s * 2.3, 1.9, 8.4], [s * 2.42, 1.9, 8.4], [s * 2.42, 1.9, 12.6], [s * 2.3, 1.9, 12.6]],
        [[s * 5.2, 6.6, 11.6], [s * 5.27, 6.6, 11.6], [s * 5.27, 6.6, 15.4], [s * 5.2, 6.6, 15.4]],
      ]).build(), radiator);
      panel.castShadow = true;
      for (let i = 0; i < 5; i++) {
        const t = 0.12 + i * 0.19;
        box(0.26, 0.1, 4.1, s * (2.36 + 2.88 * t), 1.9 + 4.7 * t, 10.5 + 3.0 * t, steel);
      }
    }
    // Dish and masts.
    add(new THREE.SphereGeometry(0.85, 14, 6, 0, Math.PI * 2, 0, 0.9).rotateX(-0.7).translate(0, 1.9, -7.6), steel);
    box(0.07, 2.2, 0.07, 1.2, 2.7, -9.4, steel);
    box(0.07, 1.5, 0.07, 0.9, 2.4, -9.0, steel);
  },
};
