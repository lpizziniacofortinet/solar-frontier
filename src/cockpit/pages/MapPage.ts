import type { Simulation, Snapshot } from '../../core/Simulation';
import type { MapView } from '../../render/MapView';
import { AREA, INK } from '../config';
import { type Painter, textWidth } from '../CockpitScreens';
import type { ConsoleParts, Page } from '../ConsolePages';
import type { NavigationPage } from './NavigationPage';

/** The see-through part of the page. The 3D map is drawn behind it. */
export const MAP_WINDOW = { x: AREA.x, y: AREA.y, w: 808, h: AREA.h };

export class MapPage implements Page {
  private readonly map: MapView;
  constructor(private readonly sim: Simulation, parts: ConsoleParts, private readonly nav: NavigationPage) { this.map = parts.map; }

  open(): void { this.nav.open(); }
  key(code: string): boolean { return this.nav.key(code); }

  paint(p: Painter, frame: Snapshot): void {
    const { sim, map } = this;
    const { state, system } = sim;
    const { x, y, w, h } = MAP_WINDOW;
    p.hole(x, y, w, h);
    p.spot('map', x, y, w, h, undefined, { drag: (dx, dy) => map.orbit(dx, dy), wheel: (n) => map.zoomBy(n) });
    p.clip(x, y, w, h);
    const taken: { x: number; y: number }[] = [];
    const place = (id: string, at = frame.eph.position[id]) => {
      const m = map.project(id, at, w, h);
      return m.visible && m.x > 0 && m.x < w && m.y > 0 && m.y < h ? { x: x + m.x, y: y + m.y } : null;
    };
    const ship = place('ship', frame.shipPosition);
    if (ship) {
      p.line([ship.x, ship.y - 9, ship.x + 9, ship.y, ship.x, ship.y + 9, ship.x - 9, ship.y, ship.x, ship.y - 9], INK.green, 2.5);
      p.text(ship.x + 14, ship.y - 14, 'You', { size: 15, color: INK.green });
      taken.push(ship);
    }
    const rank = { star: 1, planet: 2, station: 3, port: 4, moon: 5 };
    for (const body of [...system.bodies].sort((a, b) => Number(b.id === state.targetId) - Number(a.id === state.targetId) || rank[a.kind] - rank[b.kind] || b.radius - a.radius)) {
      const at = place(body.id), target = body.id === state.targetId;
      if (!at || (!target && taken.some((t) => Math.abs(t.x - at.x) < 66 && Math.abs(t.y - at.y) < 19))) continue;
      taken.push(at);
      const over = p.spot(`at-${body.id}`, at.x - 10, at.y - 12, textWidth(body.name, 15) + 28, 24, () => { if (this.nav.selected === body.id) map.look(body.id); this.nav.selected = body.id; });
      const chosen = body.id === this.nav.selected;
      if (chosen) p.circle(at.x, at.y, 13, INK.cyan, 1.5);
      p.text(at.x + 15, at.y, body.name, { size: 15, color: over ? '#ffffff' : target ? INK.amber : chosen || body.isStation ? INK.cyan : body.kind === 'moon' ? '#a9c3c8' : INK.text });
    }
    p.unclip();
    p.box(x, y, w, h);
    const view = (i: number, name: string, run: () => void) => p.button(`view${i}`, x + 12 + i * 174, y + h - 48, 166, 36, name, { run, size: 15 });
    view(0, 'Inner planets', () => map.frame('inner'));
    view(1, 'All planets', () => map.frame('outer'));
    view(2, 'Round the ship', () => { const ref = system.get(state.ship.refId); map.look(ref.isStation ? ref.parent!.id : ref.id); });
    p.text(x + w - 12, y + h - 30, 'Drag to turn, scroll to zoom', { size: 13, align: 'right', color: INK.quiet });
    this.nav.detail(p, 848, AREA.y, 408, () => map.look(this.nav.selected));
  }
}
