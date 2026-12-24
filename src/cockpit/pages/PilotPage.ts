import type { Simulation } from '../../core/Simulation';
import { STARS } from '../../data/catalogue';
import { SURVEYS } from '../../data/surveys';
import type { CelestialBody } from '../../sim/CelestialBody';
import { LADDERS, type Ladder, score, standingOf } from '../../sim/Career';
import { rankOf } from '../../sim/Missions';
import { formatDistance, formatDuration, formatSpeed } from '../../ui/format';
import { AREA, INK } from '../config';
import type { Painter } from '../CockpitScreens';
import { kindOf } from '../drawing';
import type { Page } from '../ConsolePages';
import { arrows, credits, fact, number, row, stepIn } from './widgets';

/** The pilot's own page: ranks and a lifetime in figures, and a book of the places seen. */
export class PilotPage implements Page {
  private view: 'record' | 'worlds' = 'record';
  private place = 'earth';
  private order: CelestialBody[] = [];
  private listed = '';

  constructor(private readonly sim: Simulation) { this.list(); }

  /** The book opens at the star where the ship is. */
  private list(): void {
    const { sim } = this;
    if (this.listed === sim.system.id) return;
    this.listed = sim.system.id;
    this.order = [];
    const rank = (b: CelestialBody) => (b.isStation ? 1 : 0);
    const add = (b: CelestialBody) => { this.order.push(b); [...b.children].sort((a, c) => rank(c) - rank(a)).forEach(add); };
    this.order.push(sim.system.sun);
    sim.system.sun.children.forEach(add);
    if (!sim.system.has(this.place)) this.place = this.order[1].id;
  }

  key(code: string): boolean {
    this.list();
    if (code === 'ArrowLeft' || code === 'ArrowRight') { this.view = this.view === 'record' ? 'worlds' : 'record'; return true; }
    const by = arrows(code);
    if (by && this.view === 'worlds') this.place = stepIn(this.order, this.sim.system.get(this.place), by).id;
    return !!by;
  }

  paint(p: Painter): void {
    this.list();
    const { x, y, w } = AREA;
    p.text(x, y + 14, this.view === 'record' ? 'Pilot\'s record' : `Places seen at ${this.sim.system.star.name}`, { size: 22, color: INK.cyan });
    for (const [i, view, label] of [[0, 'record', 'Record'], [1, 'worlds', 'Places']] as const) {
      p.button(`pilot-${view}`, x + w - 292 + i * 148, y, 144, 32, label, { run: () => { this.view = view; }, tone: this.view === view ? 'on' : 'plain', hint: this.view === view ? '' : i ? '→' : '←', size: 15 });
    }
    if (this.view === 'record') this.record(p); else this.worlds(p);
  }

  private record(p: Painter): void {
    const { state } = this.sim, { career } = state, { x, y } = AREA, w = 640;
    (Object.keys(LADDERS) as Ladder[]).forEach((ladder, i) => {
      const { name, unit, rungs } = LADDERS[ladder], s = standingOf(ladder, score(state, ladder)), top = y + 52 + i * 113;
      p.rect(x, top, w, 103, INK.panel);
      p.box(x, top, w, 103);
      p.text(x + 20, top + 20, name, { size: 15, color: INK.quiet });
      p.text(x + 20, top + 46, s.title, { size: 25, color: s.next ? INK.amber : INK.green });
      p.text(x + w - 20, top + 22, `${number(s.score)} ${unit}`, { size: 17, align: 'right' });
      p.text(x + w - 20, top + 46, s.next ? `${s.next} at ${number(s.goal)}` : 'Nobody stands higher', { size: 15, align: 'right', color: INK.quiet });
      p.bar(x + 20, top + 64, w - 40, 10, s.progress, INK.cyan);
      const step = (w - 40) / rungs.length;
      rungs.forEach((_, n) => p.rect(x + 20 + n * step, top + 84, step - 6, 8, n <= s.rung ? INK.amber : INK.faint));
    });
    const half = (w - 12) / 2, at = y + 506, { law } = state, due = law.fine + law.wanted;
    p.rect(x, at, half, 150, INK.panel);
    p.box(x, at, half, 150);
    p.text(x + 20, at + 22, 'Good name', { size: 15, color: INK.quiet });
    p.text(x + 20, at + 50, rankOf(state.reputation), { size: 23, color: INK.amber });
    p.text(x + half - 20, at + 50, `${Math.round(state.reputation)} of 100`, { size: 17, align: 'right' });
    p.bar(x + 20, at + 72, half - 40, 10, state.reputation / 100, INK.cyan);
    p.wrap(x + 20, at + 104, half - 40, 'Jobs done well raise it, and stations pay more for it.', { size: 14, color: INK.quiet, lines: 2 });
    const x1 = x + half + 12;
    p.rect(x1, at, half, 150, INK.panel);
    p.box(x1, at, half, 150, due ? INK.red : undefined);
    p.text(x1 + 20, at + 22, 'The law', { size: 15, color: INK.quiet });
    p.text(x1 + 20, at + 50, law.wanted ? 'Wanted' : law.fine ? 'Fined' : 'Clean', { size: 23, color: due ? INK.red : INK.green });
    if (due) p.text(x1 + half - 20, at + 50, credits(due), { size: 17, align: 'right', color: INK.red });
    if (!due) p.wrap(x1 + 20, at + 80, half - 40, 'The police have nothing against you.', { size: 14, color: INK.quiet, lines: 2 });
    else {
      p.text(x1 + 20, at + 78, law.wanted ? 'Police attack on sight.' : 'Due within five days.', { size: 14, color: INK.quiet });
      p.button('pay', x1 + 20, at + 96, half - 40, 40, !state.docked ? 'Dock to pay' : state.credits < due ? 'Not enough credits' : `Pay ${credits(due)}`, { run: () => this.sim.fleet.pay(), tone: 'primary', disabled: !state.docked || state.credits < due });
    }

    const x2 = 712, w2 = 544;
    p.rect(x2, y + 52, w2, AREA.h - 52, INK.panel);
    p.box(x2, y + 52, w2, AREA.h - 52);
    const worlds = this.order.filter((b) => !b.isStation), seen = (b: CelestialBody) => state.visited.includes(b.id);
    const lines: [string, string][] = [
      ['Distance flown', formatDistance(career.distance)], ['Time under way', formatDuration(career.time)], ['Fastest', `${formatSpeed(career.topSpeed)} km/s`],
      ['Dockings in orbit', number(career.dockings)], ['Landings', number(career.landings)], ['Flown in by hand', number(career.byHand)],
      ['Worlds visited', `${worlds.filter(seen).length} of ${worlds.length}`], ['Worlds landed on', number(career.landedOn.length)], ['Stations and ports', `${this.order.filter((b) => b.isStation && seen(b)).length} of ${this.order.length - worlds.length}`],
      ['Trading profit', credits(state.ledger.profit)], ['Paid for jobs', credits(career.wages)], ['Survey data sold', credits(career.data)],
      ['Jobs done', number(state.missions.completed)], ['Goods sold', `${number(career.traded)} t`], ['Mined', `${number(career.mined)} t`],
      ['Fuel scooped', `${(career.scooped / 100).toFixed(1)} tanks`], ['Pirates destroyed', number(career.kills)], ['Bounties', credits(career.bounties)], ['Ships helped', number(career.rescued)], ['Ships lost', number(career.shipsLost)],
      ['Stars seen', `${state.stars.length} of ${STARS.length}`], ['Jumps', number(career.jumps)], ['Light-years', career.light.toFixed(1)],
    ];
    lines.forEach(([name, value], i) => fact(p, x2 + 24, y + 74 + i * 24.5 + Math.floor(i / 3) * 3, w2 - 48, name, value));
  }

  private worlds(p: Painter): void {
    const { state, system } = this.sim, { x, y } = AREA, w = 740, half = Math.ceil(this.order.length / 2), h = Math.min(34, 600 / half);
    this.order.forEach((b, i) => {
      const column = i < half ? 0 : 1, bw = w / 2 - 6, bx = x + column * (w / 2 + 6), by = y + 52 + (i - column * half) * h, seen = state.visited.includes(b.id);
      const depth = b.kind === 'star' || b.kind === 'planet' ? 0 : b.parent!.kind === 'moon' ? 2 : 1, dx = 24 + depth * 18;
      row(p, `place-${b.id}`, bx, by, bw, h, b.id === this.place, () => { this.place = b.id; }, [{ x: dx + 16 }, { x: bw - 10, right: true }], [
        { text: seen || state.surveys[b.id] ? b.name : b.isStation ? 'Not visited' : b.name, color: seen ? INK.text : INK.quiet, size: 16 },
        { text: state.career.landedOn.includes(b.id) ? 'landed' : state.surveys[b.id] ? 'scanned' : seen ? 'visited' : '--', size: 14, color: seen ? INK.green : INK.quiet }]);
      if (b.isStation) p.box(bx + dx - 4, by + h / 2 - 4, 8, 8, seen ? INK.cyan : INK.line, 2); else p.circle(bx + dx, by + h / 2, 5.5, seen ? b.def.color : INK.line, seen ? 0 : 1.5);
    });

    const b = system.get(this.place), x2 = 796, w2 = 460, top = y + 52, l = x2 + 20, inner = w2 - 40, seen = state.visited.includes(b.id), survey = SURVEYS[b.id];
    p.rect(x2, top, w2, AREA.h - 52, INK.panel);
    p.box(x2, top, w2, AREA.h - 52);
    p.text(l, top + 34, b.name, { size: 26, color: INK.cyan, max: inner });
    p.text(l, top + 62, kindOf(b), { size: 15, color: INK.quiet });
    if (!seen && !state.surveys[b.id]) { p.wrap(l, top + 104, inner, `You have not been to ${b.name}. Go there to open its page.`, { size: 16, color: INK.quiet }); return; }
    let at = top + 100 + p.wrap(l, top + 100, inner, b.def.note, { size: 16 }) + 12;
    if (b.isStation) return;
    fact(p, l, at, inner, 'Radius', `${number(b.def.radiusKm)} km`);
    fact(p, l, at + 28, inner, 'Gravity', `${b.def.gravity >= 0.1 ? b.def.gravity.toFixed(2) : b.def.gravity} m/s²`);
    if (b.def.rotationHours) fact(p, l, at + 56, inner, 'Turns once in', formatDuration(Math.abs(b.def.rotationHours) * 3600));
    else fact(p, l, at + 56, inner, 'Turns once in', 'one orbit');
    at += 96;
    if (!survey) return;
    p.line([l, at - 12, l + inner, at - 12]);
    if (!state.surveys[b.id]) { p.wrap(l, at + 12, inner, 'Not scanned yet. Press R close by.', { size: 15, color: INK.quiet }); return; }
    survey.readings.forEach(([name, value], i) => fact(p, l, at + 14 + i * 28, inner, name, value));
    p.wrap(l, at + 26 + survey.readings.length * 28, inner, survey.finding, { size: 15, lines: 6 });
  }
}
