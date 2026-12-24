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
