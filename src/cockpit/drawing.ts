import type { CelestialBody } from '../sim/CelestialBody';
import { INK } from './config';
import type { Painter } from './CockpitScreens';

export function kindOf(body: CelestialBody): string {
  switch (body.kind) {
    case 'star': return 'Star';
    case 'planet': return 'Planet';
    case 'port': return `Port on ${body.parent!.name}`;
    case 'station': return `Station at ${body.parent!.name}`;
    case 'moon': return `Moon of ${body.parent!.name}`;
  }
}

export function title(p: Painter, name: string, note: string): void {
  p.text(24, 30, name, { size: 21, color: INK.cyan });
  p.text(616, 30, note, { size: 19, color: INK.quiet, align: 'right', max: 400 });
  p.line([24, 50, 616, 50]);
}

/** The Wayfarer from above, nose up. Its lines turn amber and red with damage; containers fill with the hold. */
export function schematic(p: Painter, x: number, y: number, thrust: number, hull: number, load: number, k = 1): void {
  const color = hull < 35 ? INK.red : hull < 70 ? INK.amber : INK.cyan;
  const pts = (list: number[]) => list.map((n, i) => (i % 2 ? y + n * k : x + n * k));
  const outline = (list: number[], c = color, w = 2) => p.line([...pts(list), ...pts(list.slice(0, 2))], c, w);
  outline([-10, -124, 10, -124, 24, -104, 26, -66, -26, -66, -24, -104]);
  p.line(pts([-14, -106, 14, -106]), color, 1.5);
  p.line(pts([-18, -96, 18, -96]), INK.line);
  outline([-7, -66, 7, -66, 7, 48, -7, 48]);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1, row = Math.floor(i / 2), full = load > i / 6 + 0.001;
    const [bx, by] = pts([side > 0 ? 10 : -34, -56 + row * 34]);
    if (full) p.rect(bx, by, 24 * k, 30 * k, '#1d5a63');
    p.box(bx, by, 24 * k, 30 * k, full ? INK.cyan : INK.line);
  }
  outline([-38, 48, 38, 48, 34, 92, -34, 92]);
  for (const s of [-1, 1]) {
    outline([s * 38, 56, s * 74, 62, s * 74, 72, s * 38, 78], INK.line, 1.5);
    outline([s * 74, 44, s * 90, 44, s * 92, 88, s * 72, 88]);
    outline([s * 14, 92, s * 28, 92, s * 30, 102, s * 12, 102]);
  }
  const burn = Math.min(1.5, Math.abs(thrust));
  if (burn > 0.01 && thrust > 0) for (const [ex, ey, w] of [[-21, 102, 8], [21, 102, 8], [-82, 88, 8], [82, 88, 8]]) {
    p.poly(pts([ex - w, ey + 3, ex + w, ey + 3, ex, ey + 8 + 24 * Math.round(burn * 5) / 5]), thrust > 1.01 ? INK.amber : INK.cyan);
  }
  if (thrust < -0.01) for (const ex of [-82, 82]) p.poly(pts([ex - 6, 41, ex + 6, 41, ex, 36 - 22 * burn]), INK.amber);
}
