import type { Simulation } from '../../core/Simulation';
import { held } from '../../sim/Inventory';
import { type ActiveMission, MAX_JOBS, type MissionKind, berth, isFar, nextStop, payFor, rankOf } from '../../sim/Missions';
import { lightYears, starOf } from '../../sim/Sector';
import { courseTo } from '../../sim/Navigation';
import { formatDuration } from '../../ui/format';
import { KIND_NAMES, briefing, headline, nextStep } from '../../ui/missionText';
import { AREA, INK } from '../config';
import type { Painter } from '../CockpitScreens';
import type { Page } from '../ConsolePages';
import { arrows, credits, fact, heading, row, stepIn } from './widgets';

const TINT: Record<MissionKind, string> = { delivery: INK.cyan, passengers: INK.cyan, collection: INK.cyan, emergency: INK.red, survey: INK.green, race: INK.amber, bounty: INK.red, escort: INK.amber, rescue: INK.green };

/** Jobs under way, and the station's job board while docked. */
export class MissionsPage implements Page {
  private selected = '';
  private confirming: string | null = null;

  constructor(private readonly sim: Simulation) {}

  open(): void { this.confirming = null; }

  private get offers() { return this.sim.state.docked ? this.sim.jobs.offers() : []; }

  key(code: string): boolean {
    const by = arrows(code), ids = this.offers.map((o) => o.id);
    if (by && ids.length) { this.selected = stepIn(ids, this.selected, by); return true; }
    if (code === 'Enter' && ids.includes(this.selected)) { this.sim.jobs.accept(this.selected); return true; }
    return false;
  }

  paint(p: Painter): void {
    const { state } = this.sim;
    const { x, y } = AREA;
    p.text(x, y + 14, `${rankOf(state.reputation)}, reputation ${Math.round(state.reputation)} of 100`, { size: 17, color: INK.cyan });
    p.text(x + AREA.w, y + 14, `${state.missions.completed} job${state.missions.completed === 1 ? '' : 's'} finished`, { size: 15, align: 'right', color: INK.quiet });
    const top = state.docked ? this.board(p, y + 40) : y + 40;
    this.mine(p, top);
  }

  private board(p: Painter, y: number): number {
    const { sim } = this;
    const { state, system, eph } = sim;
    const { x } = AREA, w = 740, h = 26, offers = this.offers;
    const columns = [{ x: 14 }, { x: 150, max: 340 }, { x: 624, right: true }, { x: 728, right: true }];
    p.text(x, y + 8, `Work at ${system.get(state.docked!).name}`, { size: 15, color: INK.quiet });
    heading(p, x, y + 8, [{ x: 624, right: true }, { x: 728, right: true }], ['Time', 'Pay']);
    const m = offers.find((o) => o.id === this.selected) ?? offers[0];
    this.selected = m?.id ?? '';
    offers.slice(0, 12).forEach((o, i) => {
      const barred = !!sim.jobs.refusal(o);
      row(p, `job-${o.id}`, x, y + 24 + i * h, w, h, o.id === this.selected, () => { this.selected = o.id; }, columns, [
        { text: KIND_NAMES[o.kind], color: barred ? INK.quiet : TINT[o.kind], size: 15 }, { text: headline(o, system), color: barred ? INK.quiet : INK.text },
        { text: formatDuration(o.allowance), color: INK.quiet, size: 15 }, credits(payFor(o, state.reputation))]);
    });
    if (!offers.length) p.text(x, y + 44, 'Every job here is taken. New ones appear over the next day or two.', { size: 16, color: INK.quiet });
    if (m) {
      const l = 800, inner = 436;
      p.rect(780, y, 476, 322, INK.panel);
      p.box(780, y, 476, 322);
      p.text(l, y + 28, headline(m, system), { size: 19, color: INK.cyan, max: inner });
      p.wrap(l, y + 58, inner, briefing(m, system), { size: 15, lines: 6 });
      const there = m.kind === 'collection' || isFar(m) ? null : courseTo(nextStop(m), state, system, eph).eta;
      const at = y + 178;
      fact(p, l, at, inner, 'Pay', credits(payFor(m, state.reputation)), INK.amber);
      fact(p, l, at + 24, inner, 'Time allowed', formatDuration(m.allowance));
      const route = isFar(m) ? sim.drive.routeTo(starOf(m.to)) : null;
      if (isFar(m)) fact(p, l, at + 48, inner, `${lightYears(system.id, starOf(m.to)).toFixed(1)} light-years`, route ? `${route.stops.length} jump${route.stops.length > 1 ? 's' : ''}` : sim.drive.range ? 'out of reach' : 'needs a hyperdrive', route ? INK.text : INK.red);
      else fact(p, l, at + 48, inner, 'Autopilot time there', there === null ? '--' : formatDuration(there));
      fact(p, l, at + 72, inner, 'Hold space', berth(m) ? `${berth(m)} t` : 'none');
      const refusal = sim.jobs.refusal(m);
      p.button('accept', l, y + 268, inner, 42, refusal ?? 'Accept job', { hint: refusal ? '' : 'Enter', run: () => sim.jobs.accept(m.id), tone: 'primary', disabled: !!refusal });
    }
    return y + 336;
  }

  private mine(p: Painter, y: number): void {
    const { state } = this.sim;
    const { active } = state.missions, { x } = AREA;
    p.line([x, y, x + AREA.w, y]);
    p.text(x, y + 22, 'Your jobs', { size: 17, color: INK.cyan });
    p.text(x + AREA.w, y + 22, `${active.length} of ${MAX_JOBS}`, { size: 15, align: 'right', color: INK.quiet });
    if (!active.length) {
      p.text(x, y + 56, state.docked ? 'None yet. Accept one from the board above.' : 'None under way. Dock at a station to see what work it has.', { size: 16, color: INK.quiet });
      return;
    }
    const h = state.docked ? 46 : 74;
    active.forEach((m, i) => this.job(p, m, y + 42 + i * h, h));
  }

  private job(p: Painter, m: ActiveMission, y: number, h: number): void {
    const { sim } = this;
    const { state, system } = sim;
    const { x, w } = AREA, mid = y + h / 2 - 3, left = m.deadline - state.time;
    p.rect(x, y, w, h - 6, INK.panel);
    p.rect(x, y, 4, h - 6, TINT[m.kind]);
    p.text(x + 18, mid, KIND_NAMES[m.kind], { size: 16, color: TINT[m.kind] });
    p.text(x + 150, mid, nextStep(m, system), { size: 17, max: 360 });
    p.text(x + 660, mid, `${formatDuration(left)} left`, { size: 15, align: 'right', color: left < m.allowance * 0.25 ? INK.red : INK.quiet });
    p.text(x + 772, mid, credits(m.reward), { size: 16, align: 'right', color: INK.amber });
    const b = h - 16;
    if (m.kind === 'collection' && m.to === state.docked && held(state.cargo, m.good!) >= m.tonnes) {
      p.button(`give-${m.id}`, x + 796, y + 5, 180, b, 'Hand over', { run: () => sim.jobs.handOver(m.id), tone: 'sell' });
    } else p.button(`go-${m.id}`, x + 796, y + 5, 180, b, 'Set course', { run: () => sim.goTo(nextStop(m)), tone: state.targetId === nextStop(m) || (state.star && state.star === starOf(nextStop(m))) ? 'on' : 'plain' });
    const sure = this.confirming === m.id;
    p.button(`drop-${m.id}`, x + 986, y + 5, 240, b, sure ? 'Lose reputation?' : 'Give up', {
      run: () => { if (sure) { this.confirming = null; sim.jobs.abandon(m.id); } else this.confirming = m.id; },
    });
  }
}
