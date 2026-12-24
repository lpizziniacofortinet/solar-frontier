import type { Simulation, Snapshot } from '../../core/Simulation';
import { CHARGE } from '../../core/JumpDesk';
import { ECONOMIES, POWERS, STARS, starNamed } from '../../data/catalogue';
import { COMMODITIES } from '../../data/commodities';
import type { MapView } from '../../render/MapView';
import { chartOf, lightYears } from '../../sim/Sector';
import { AREA, INK } from '../config';
import { type Painter, textWidth } from '../CockpitScreens';
import type { ConsoleParts, Page } from '../ConsolePages';
import type { NavigationPage } from './NavigationPage';
import { arrows, fact, stepIn } from './widgets';

/** The see-through part of the page. The 3D map is drawn behind it. */
export const MAP_WINDOW = { x: AREA.x, y: AREA.y, w: 808, h: AREA.h };
const DANGER: [number, string, string][] = [[0.8, 'low', INK.green], [1.5, 'some', INK.text], [2.2, 'high', INK.amber], [Infinity, 'very high', INK.red]];

export class MapPage implements Page {
  private readonly map: MapView;
  /** The star whose details are shown. */
  private star = 'alpha-centauri';
  constructor(private readonly sim: Simulation, private readonly parts: ConsoleParts, private readonly nav: NavigationPage) { this.map = parts.map; }

  open(): void {
    this.nav.open();
    const { star } = this.sim.state;
    if (star) this.star = star;
  }

  key(code: string): boolean {
    if (code === 'ArrowLeft' || code === 'ArrowRight') { this.map.stars = !this.map.stars; return true; }
    if (!this.map.stars) return this.nav.key(code);
    const by = arrows(code), here = this.sim.system.id;
    if (by) { this.choose(stepIn(STARS.map((s) => s.id).sort((a, b) => lightYears(here, a) - lightYears(here, b)), this.star, by)); return true; }
    if (code === 'Enter') { this.act(); return true; }
    return false;
  }

  /** Pick a star out. A second press on it brings it to the middle. */
  private choose(id: string): void {
    if (this.star === id) this.map.chart.focus = id;
    this.star = id;
  }

  private act(): void {
    const { sim } = this, { state, drive } = sim;
    if (this.star === sim.system.id) return;
    if (state.star !== this.star) return drive.setCourse(this.star);
    drive.begin();
    if (state.jump || state.docking) this.parts.close();
  }

  paint(p: Painter, frame: Snapshot): void {
    const { map } = this, { x, y, w, h } = MAP_WINDOW;
    p.hole(x, y, w, h);
    p.spot('map', x, y, w, h, undefined, { drag: (dx, dy) => map.orbit(dx, dy), wheel: (n) => map.zoomBy(n) });
    p.clip(x, y, w, h);
    if (map.stars) this.stars(p); else this.planets(p, frame);
    p.unclip();
    p.box(x, y, w, h);
    for (const [i, on, name] of [[0, false, 'Planets'], [1, true, 'Stars']] as const) {
      p.button(`scale${i}`, x + 12 + i * 132, y + 12, 124, 36, name, { run: () => { map.stars = on; }, tone: map.stars === on ? 'on' : 'plain', hint: map.stars === on ? '' : i ? '→' : '←', size: 16 });
    }
    p.text(x + w - 12, y + h - 30, 'Drag to turn, scroll to zoom', { size: 13, align: 'right', color: INK.quiet });
    if (map.stars) this.detail(p, 848, AREA.y, 408); else this.nav.detail(p, 848, AREA.y, 408, () => map.look(this.nav.selected));
  }

  private planets(p: Painter, frame: Snapshot): void {
    const { sim, map } = this, { state, system } = sim, { x, y, w, h } = MAP_WINDOW;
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
    const view = (i: number, name: string, run: () => void) => p.button(`view${i}`, x + 12 + i * 174, y + h - 48, 166, 36, name, { run, size: 15 });
    view(0, 'Inner planets', () => map.frame('inner'));
    view(1, 'All planets', () => map.frame('outer'));
    view(2, 'Round the ship', () => { const ref = system.get(state.ship.refId); map.look(ref.isStation ? ref.parent!.id : ref.id); });
  }

  private stars(p: Painter): void {
    const { sim, map } = this, { state, system, drive } = sim, { x, y, w, h } = MAP_WINDOW, { chart } = map;
    const route = state.star ? drive.routeTo(state.star) : null, stops = route?.stops ?? [];
    chart.set(system.id, drive.range, stops);
    const order = (id: string) => (id === this.star ? 0 : id === system.id ? 1 : stops.includes(id) ? 2 : 3 + (starNamed(id)!.people ? 0 : 40) + drive.awayFrom(id));
    const taken: [number, number, number][] = [];
    for (const s of [...STARS].sort((a, b) => order(a.id) - order(b.id))) {
      const at = chart.project(s.id, map.camera, w, h);
      if (!at || at.x < 0 || at.x > w || at.y < 0 || at.y > h) continue;
      const sx = x + at.x, sy = y + at.y, wide = textWidth(s.name, 15), here = s.id === system.id, chosen = s.id === this.star;
      const over = p.spot(`star-${s.id}`, sx - 12, sy - 12, wide + 30, 24, () => this.choose(s.id));
      if (chosen) p.circle(sx, sy, 14, INK.cyan, 2);
      if (here) p.circle(sx, sy, 10, INK.green, 2.5);
      if (s.id === state.star) p.box(sx - 11, sy - 11, 22, 22, INK.amber, 2);
      if (!over && !chosen && taken.some(([a, b, ty]) => a < sx + 16 + wide && sx + 16 < b && Math.abs(ty - sy) < 17)) continue;
      taken.push([sx + 16, sx + 16 + wide, sy]);
      const far = drive.awayFrom(s.id) > drive.range;
      p.text(sx + 17, sy, here ? `${s.name} (you)` : s.name, { size: 15, color: over ? '#ffffff' : s.id === state.star ? INK.amber : here ? INK.green : !s.people && far ? INK.quiet : POWERS[s.power].color });
    }
    // Who the colours stand for.
    let left = x + 14;
    for (const key of ['sol', 'league', 'combine', 'independent', 'none'] as const) {
      const { name, color } = POWERS[key];
      p.circle(left + 5, y + h - 58, 5, color, 0);
      p.text(left + 15, y + h - 58, name, { size: 13, color });
      left += textWidth(name, 13) + 32;
    }
    p.text(x + 14, y + h - 30, drive.range ? `The ball is one jump, ${drive.range.toFixed(1)} ly. Rings at 5, 10 and 15 ly.` : 'No hyperdrive yet. Rings at 5, 10 and 15 ly.', { size: 13, color: INK.quiet });
  }

  private detail(p: Painter, x: number, y: number, w: number): void {
    const { sim } = this, { state, system, drive } = sim, s = starNamed(this.star)!, here = s.id === system.id, inner = w - 40, l = x + 20;
    const far = drive.awayFrom(s.id), route = here ? null : drive.routeTo(s.id), places = s.people ? chartOf(s.id).stations : [];
    p.rect(x, y, w, AREA.h, INK.panel);
    p.box(x, y, w, AREA.h);
    p.text(l, y + 32, s.name, { size: 28, color: INK.cyan, max: inner });
    p.text(l, y + 60, `Star of class ${s.kind}`, { size: 15, color: INK.quiet });
    p.wrap(l, y + 90, inner, s.note, { size: 15, lines: 4 });
    let at = y + 176;
    const line = (name: string, value: string, color: string = INK.text) => { fact(p, l, at, inner, name, value, color); at += 27; };
    p.line([l, at - 18, l + inner, at - 18]);
    line('Distance', here ? 'you are here' : `${far.toFixed(1)} ly`);
    line('Run by', POWERS[s.power].name, POWERS[s.power].color);
    line('Lives by', s.people ? ECONOMIES[s.economy].name.toLowerCase() : 'nobody lives there');
    line('Stations and ports', String(places.length));
    const [, danger, ink] = DANGER.find(([most]) => s.danger < most)!;
    line('Pirates', danger, ink);
    if (places.length) {
      // What the average place there makes and wants.
      const need = (g: string) => places.reduce((sum, o) => sum + (o.needs[g] ?? 0), 0) / places.length, sorted = [...COMMODITIES].sort((a, b) => need(a.id) - need(b.id)), short = (c: { id: string; name: string }) => (c.id === 'arms' ? 'arms' : c.name.split(' ')[0].toLowerCase());
      line('Cheap there', sorted.slice(0, 2).map(short).join(', '), INK.green);
      line('Dear there', sorted.slice(-2).reverse().map(short).join(', '), INK.amber);
    }
    at += 8;
    p.line([l, at - 18, l + inner, at - 18]);
    if (!here) {
      const step = route ? lightYears(system.id, route.stops[0]) : 0, fuel = route ? drive.fuelFor(step) : 0;
      line('Jumps', !drive.range ? 'needs a hyperdrive' : route ? String(route.stops.length) : 'out of reach', route ? INK.text : INK.amber);
      if (route) {
        line(route.stops.length > 1 ? 'Fuel for the first' : 'Fuel', `${Math.ceil(fuel)}% of the tank`, fuel > state.ship.fuel ? INK.red : INK.text);
        line('Time that passes', `${(route.length / 2).toFixed(1)} days`);
        const names = route.stops.length > 1 ? `By way of ${route.stops.slice(0, -1).map((id) => starNamed(id)!.name).join(', ')}.` : '', dry = route.dry.length ? ' No fuel is sold on the way there.' : '';
        if (names) p.wrap(l, at, inner, names + dry, { size: 14, color: INK.quiet, lines: 3 });
      }
    }
    const bottom = y + AREA.h, chosen = state.star === s.id, no = chosen ? drive.refusal : !drive.range ? 'Shipyards sell hyperdrives' : !route ? 'Out of reach' : null;
    p.button('star-act', l, bottom - 64, inner, 46, here ? 'You are here' : state.jump && chosen ? 'Call off the jump' : no ?? (chosen ? `Jump: ${CHARGE} seconds to charge` : 'Set course'),
      { hint: here || no ? '' : 'Enter', run: () => this.act(), tone: 'primary', disabled: here || !!no, size: 17 });
    if (chosen) p.button('star-off', l, bottom - 112, inner, 38, 'Clear the course', { run: () => drive.setCourse(null) });
  }
}
