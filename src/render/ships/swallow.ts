import { type Blueprint, Hull, section } from './kit';

/** The KS-1 Swallow: a needle between two engines that look a size too large for it, on swept wings. */
export const swallow: Blueprint = {
  paint: 0xf3f6f5, trim: 0x2f93a0, reach: 14,
  engines: [[-3.0, 0.1, 10.2, 1.35], [3.0, 0.1, 10.2, 1.35]],
  retros: [[-3.0, 0.1, -3.4, 0.6], [3.0, 0.1, -3.4, 0.6]],
  crates: [{ at: [0, -1.55, -0.6], size: [1.7, 1.2, 3] }, { at: [0, -1.55, 2.9], size: [1.7, 1.2, 3] }],
  lights: { side: [8.7, 0.35, 8.2], nose: [0.55, -0.75, -10], strobes: [[0, 4.5, 9.3], [0, -1.5, 6.5]], windows: [[1.62, 0.35, -3.6], [1.72, 0.35, -2.6]] },
  jets: { nose: [1, 0, -10], tail: [0, 0.4, 8.5], side: [8.6, 0.35, 7] },
  legs: [[0.5, -0.8, -8], [3, -1, 4.5]],
  build({ paint, dark, trim, steel, black, glass, radiator, add, box, loft, tube }) {
    loft([section(0.18, 0.1, -13.4, -0.3), section(0.75, 0.4, -11, -0.2), section(1.35, 0.8, -7.4, -0.05), section(1.75, 1.05, -2, 0.1), section(1.8, 1.1, 4, 0.15), section(1.3, 0.8, 8.8, 0.2)], paint);
    // Tandem canopy set into the back, with a spine behind it.
    loft([section(0.2, 0.06, -9.5, 0.45), section(0.72, 0.42, -7.6, 0.85), section(0.86, 0.56, -5.6, 1.05), section(0.7, 0.5, -3.4, 1.12)], glass);
    for (const [z, w, y] of [[-7.6, 1.5, 1.28], [-5.6, 1.78, 1.62]]) box(w * 0.55, 0.09, 0.12, 0, y, z, dark);
    loft([section(0.74, 0.54, -3.4, 1.1), section(0.6, 0.42, 1, 1.25), section(0.3, 0.2, 7, 1.15)], trim);
    // A stripe down each flank and a keel for the post.
    for (const s of [-1, 1]) box(0.08, 0.32, 9, s * 1.79, 0.15, 0.6, trim);
    box(0.5, 0.35, 8, 0, -1.0, 1.2, dark);
    for (const z of [-2, 1.1, 4.4]) box(2.0, 0.12, 0.22, 0, -0.98, z, steel);

    for (const s of [-1, 1]) {
      // Engine pods hug the body and carry the wings.
      box(1.6, 0.7, 6, s * 1.9, 0.1, 4.6, dark);
      tube(s * 3, 0.1, -3.2, -1.4, 0.75, 1.3, black, 14);
      tube(s * 3, 0.1, -1.6, 6.4, 1.42, 1.5, paint, 14);
      tube(s * 3, 0.1, 6.4, 9.3, 1.5, 1.15, dark, 14);
      for (const z of [-0.9, 5.9]) tube(s * 3, 0.1, z, z + 0.45, 1.56, 1.58, trim, 14);
      for (let i = 0; i < 3; i++) box(0.5, 0.1, 1.2, s * 3, 1.56, 1 + i * 1.7, radiator);
      add(new Hull().loft([
        [[s * 4.3, 0.42, 0.6], [s * 4.3, 0.42, 6.8], [s * 4.3, -0.05, 6.8], [s * 4.3, -0.05, 0.2]],
        [[s * 8.5, 0.42, 6.2], [s * 8.5, 0.42, 9.0], [s * 8.5, 0.22, 9.0], [s * 8.5, 0.22, 6.0]],
      ]).build(), paint);
      add(new Hull().loft([
        [[s * 7.4, 0.5, 5.0], [s * 7.4, 0.5, 8.5], [s * 7.4, 0.16, 8.5], [s * 7.4, 0.16, 4.8]],
        [[s * 8.7, 0.46, 6.5], [s * 8.7, 0.46, 9.2], [s * 8.7, 0.2, 9.2], [s * 8.7, 0.2, 6.3]],
      ]).build(), trim);
      box(0.12, 0.12, 2.6, s * 8.62, 0.35, 5.2, steel);
    }
    // Tail fin.
    add(new Hull().loft([
      [[-0.18, 1.2, 4.4], [0.18, 1.2, 4.4], [0.18, 1.2, 9], [-0.18, 1.2, 9]],
      [[-0.07, 4.4, 8], [0.07, 4.4, 8], [0.07, 4.4, 9.8], [-0.07, 4.4, 9.8]],
    ]).build(), paint);
    box(0.24, 0.7, 1.9, 0, 4.05, 8.75, trim);
    tube(0.5, -0.5, -14.6, -12, 0.05, 0.07, steel, 6);
  },
};
