import type { Simulation } from '../../core/Simulation';
import { SURVEYS } from '../../data/surveys';
import type { CelestialBody } from '../../sim/CelestialBody';
import { nextStop } from '../../sim/Missions';
import { courseTo, tripFuel } from '../../sim/Navigation';
import { formatDistance, formatDuration } from '../../ui/format';
import { AREA, INK } from '../config';
import type { Painter } from '../CockpitScreens';
import { kindOf } from '../drawing';
import type { ConsoleParts, Page } from '../ConsolePages';
import { arrows, fact, heading, row, stepIn } from './widgets';

/** Every place to go, with distance and flight time, and the details of the chosen one. */
export class NavigationPage implements Page {
  selected = 'mars';
  private order: CelestialBody[] = [];
  private listed = '';

  constructor(private readonly sim: Simulation, private readonly parts: ConsoleParts) { this.list(); }

  /** Write the list of places anew when the ship has come to another star. */
  private list(): void {
    const { system } = this.sim;
    if (this.listed === system.id) return;
    this.listed = system.id;
    this.order = [];
    // Stations in orbit first, then ports on the ground, then moons.
    const rank = (b: CelestialBody) => (b.kind === 'station' ? 0 : b.kind === 'port' ? 1 : 2);
    const add = (body: CelestialBody) => {
      this.order.push(body);
      if (body.kind !== 'star') [...body.children].sort((a, b) => rank(a) - rank(b)).forEach(add);
    };
    add(system.sun);
    system.sun.children.forEach(add);
    if (!system.has(this.selected)) this.selected = system.stations[0]?.body.id ?? this.order[1].id;
  }

  open(): void { this.list(); this.selected = this.sim.state.targetId ?? this.selected; }

  key(code: string): boolean {
    this.list();
    const by = arrows(code);
    if (by) { this.selected = stepIn(this.order, this.sim.system.get(this.selected), by).id; return true; }
    if (code === 'Enter') { this.act(); return true; }
    return false;
  }

  private act(): void {
    const { state } = this.sim;
    if (state.targetId !== this.selected) return this.sim.setTarget(this.selected);
    this.sim.toggleAutopilot();
    if (state.autopilot || state.docking) this.parts.close();
  }

  paint(p: Painter): void {
    this.list();
    const { sim } = this;
    const { state, system, eph } = sim;
    const wanted = new Set(state.missions.active.map(nextStop));
    const h = Math.min(this.order.length < 18 ? 32 : 24, (AREA.h - 26) / this.order.length), w = 736;
    const columns = [{ x: 14 }, { x: 500, right: true }, { x: 722, right: true }];
    heading(p, AREA.x, AREA.y + 10, columns, ['Destination', 'Distance', 'By autopilot']);
    this.order.forEach((body, i) => {
      const c = courseTo(body.id, state, system, eph), here = body.isNear(c.distance), target = body.id === state.targetId;
      const y = AREA.y + 26 + i * h, depth = body.kind === 'star' || body.kind === 'planet' ? 0 : body.parent!.kind === 'moon' ? 2 : 1;
      const color = target ? INK.amber : depth ? '#a9c3c8' : INK.text;
      row(p, `go-${body.id}`, AREA.x, y, w, h, body.id === this.selected, () => { if (this.selected === body.id) this.act(); this.selected = body.id; },
        columns.map((k, n) => (n ? k : { x: 38 + depth * 22 })), [{ text: body.name, color }, { text: here ? 'here' : formatDistance(c.distance), color }, { text: here ? '' : formatDuration(c.eta), color }]);
      const x = AREA.x + 22 + depth * 22, m = y + h / 2;
      if (body.isStation) p.rect(x - 4, m - 4, 8, 8, INK.cyan); else p.circle(x, m, body.kind === 'moon' ? 3.5 : 5.5, body.def.color, 0);
      if (wanted.has(body.id)) { p.rect(AREA.x + 306, y + 3, 40, h - 6, INK.amber); p.text(AREA.x + 326, m, 'job', { size: 14, align: 'center', color: '#1d1200' }); }
    });
    this.detail(p, 796, AREA.y, 460);
  }

  /** Shared with the map page. */
  detail(p: Painter, x: number, y: number, w: number, centre?: () => void): void {
    this.list();
    const { state, system, eph } = this.sim;
    const body = system.get(this.selected), c = courseTo(body.id, state, system, eph), here = body.isNear(c.distance);
    p.rect(x, y, w, AREA.h, INK.panel);
    p.box(x, y, w, AREA.h);
    const inner = w - 40, l = x + 20;
    p.text(l, y + 34, body.name, { size: 28, color: INK.cyan, max: inner });
    p.text(l, y + 64, kindOf(body), { size: 15, color: INK.quiet });
    const used = p.wrap(l, y + 100, inner, state.surveys[body.id] ? SURVEYS[body.id].finding : body.def.note, { size: 16, lines: 6 });
    let at = y + 124 + Math.max(68, used);
    p.line([l, at - 22, l + inner, at - 22]);
    const fuel = Math.max(0.1, tripFuel(c.remaining, state)), short = !here && fuel > state.ship.fuel;
    fact(p, l, at, inner, 'Distance', formatDistance(c.distance));
    fact(p, l, at + 30, inner, 'Flight time by autopilot', here ? 'you are here' : formatDuration(c.eta));
    fact(p, l, at + 60, inner, 'Fuel needed', here ? '--' : `${fuel.toFixed(1)}%${short ? ' (short)' : ''}`, short ? INK.red : INK.text);
    fact(p, l, at + 90, inner, 'Fuel on board', `${Math.floor(state.ship.fuel)}%`);
    at += 120;
    const isTarget = state.targetId === body.id;
    p.button('act', l, at, inner, 46, !isTarget ? 'Set destination' : here ? 'You are here' : state.autopilot ? 'Stop autopilot' : 'Engage autopilot',
      { hint: 'Enter', run: () => this.act(), tone: 'primary', disabled: here && isTarget, size: 17 });
    if (centre) p.button('centre', l, at + 58, inner, 40, 'Centre the map here', { run: centre });
  }
}
