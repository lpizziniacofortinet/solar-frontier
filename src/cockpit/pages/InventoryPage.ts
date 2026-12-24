import type { Simulation } from '../../core/Simulation';
import { commodity } from '../../data/commodities';
import { SURVEYS } from '../../data/surveys';
import { apart, MAX_RIGS, RIG_LOAD, RIG_PRICE, RIG_RETURN, bunkerOf, fullIn, storedIn } from '../../sim/Rigs';
import { conjugate, normalize, rotate } from '../../sim/math';
import { formatDuration, formatPlace } from '../../ui/format';
import { listing } from '../../sim/Economy';
import { berth } from '../../sim/Missions';
import type { SolarSystem } from '../../sim/SolarSystem';
import { specOf } from '../../sim/Spacecraft';
import { KIND_NAMES, headline } from '../../ui/missionText';
import { AREA, INK } from '../config';
import type { Painter } from '../CockpitScreens';
import type { Page } from '../ConsolePages';
import { arrows, credits, heading, number, row, stepIn } from './widgets';

/** Worlds of the system that can be scanned, the Sun's in their usual order. */
const worldsOf = (system: SolarSystem): string[] => Object.keys(SURVEYS).filter((id) => system.has(id));

/** What is in the hold, and what the scanner has found. */
export class InventoryPage implements Page {
  private world = 'earth';
  private view: 'scans' | 'rigs' = 'scans';
  private rig = 0;
  constructor(private readonly sim: Simulation) {}

  key(code: string): boolean {
    if (code === 'ArrowLeft' || code === 'ArrowRight') { this.view = this.view === 'scans' ? 'rigs' : 'scans'; return true; }
    const by = arrows(code), { rigs } = this.sim.state;
    if (by && this.view === 'rigs') { if (rigs.length) this.rig = (this.rig + by + rigs.length) % rigs.length; }
    else if (by) this.world = stepIn(worldsOf(this.sim.system), this.world, by);
    return !!by;
  }

  paint(p: Painter): void {
    const { sim } = this;
    const { state, system } = sim;
    const { x, y } = AREA, w = 640;
    const spec = specOf(state.ship), used = spec.cargo - sim.trade.cargoFree;
    p.text(x, y + 14, 'Hold', { size: 22, color: INK.cyan });
    p.text(x + w, y + 14, `${used} of ${spec.cargo} t used`, { size: 16, align: 'right' });
    p.bar(x, y + 32, w, 12, used / spec.cargo, INK.cyan);
    const columns = [{ x: 14, max: 230 }, { x: 290, right: true }, { x: 440, right: true }, { x: 628, right: true }];
    heading(p, x, y + 68, columns, ['Goods', 'Tonnes', 'Paid a tonne', 'Best price now']);
    let at = y + 84;
    const goods = Object.entries(state.cargo).sort((a, b) => b[1].tonnes * commodity(b[0]).price - a[1].tonnes * commodity(a[0]).price);
    for (const [id, c] of goods) {
      const best = system.stations.map((s) => ({ name: s.body.name, sell: listing(state.market, s.body.id, id, state.time).sell })).sort((a, b) => b.sell - a.sell)[0];
      const paid = c.cost / Math.max(1, c.tonnes);
      p.rect(x, at, w, 46, INK.panel);
      p.text(x + 14, at + 23, commodity(id).name, { size: 17 });
      p.text(x + 290, at + 23, String(c.tonnes), { size: 17, align: 'right' });
      p.text(x + 440, at + 23, number(paid), { size: 17, align: 'right', color: INK.quiet });
      p.text(x + 628, at + 14, best ? number(best.sell) : '--', { size: 17, align: 'right', color: best && best.sell > paid ? INK.green : INK.red });
      p.text(x + 628, at + 34, best?.name ?? 'no market here', { size: 13, align: 'right', color: INK.quiet });
      at += 50;
    }
    for (const m of state.missions.active.filter((j) => berth(j) > 0)) {
      p.rect(x, at, w, 46, INK.panel);
      p.text(x + 14, at + 23, `${KIND_NAMES[m.kind]}: ${headline(m, system)}`, { size: 16, color: INK.amber, max: 500 });
      p.text(x + 628, at + 23, `${berth(m)} t`, { size: 17, align: 'right', color: INK.amber });
      at += 50;
    }
    if (state.rigsAboard) {
      p.rect(x, at, w, 46, INK.panel);
      p.text(x + 14, at + 23, state.rigsAboard > 1 ? `${state.rigsAboard} mining rigs, folded` : 'Mining rig, folded', { size: 17, color: INK.cyan });
      p.text(x + 628, at + 23, `${state.rigsAboard * RIG_LOAD} t`, { size: 17, align: 'right', color: INK.cyan });
      at += 50;
    }
    if (at === y + 84) p.text(x + 14, at + 22, 'The hold is empty.', { size: 16, color: INK.quiet });

    for (const [i, view, label] of [[0, 'scans', 'Scans'], [1, 'rigs', 'Mining rigs']] as const) {
      p.button(`hold-${view}`, 712 + 544 - 292 + i * 148, y, 144, 32, label, { run: () => { this.view = view; }, tone: this.view === view ? 'on' : 'plain', hint: this.view === view ? '' : i ? '→' : '←', size: 15 });
    }
    if (this.view === 'rigs') return this.rigs(p);
    const x2 = 712, w2 = 544, worlds = worldsOf(system), found = worlds.filter((id) => state.surveys[id]);
    p.text(x2, y + 14, `Scanned: ${found.length} of ${worlds.length}`, { size: 20, color: INK.cyan });
    const h = Math.min(24, 380 / Math.ceil(worlds.length / 2)), half = Math.ceil(worlds.length / 2);
    worlds.forEach((id, i) => {
      const s = state.surveys[id], column = i < half ? 0 : 1, bw = w2 / 2 - 4;
      const bx = x2 + column * (w2 / 2 + 4), by = y + 40 + (i - column * half) * h;
      row(p, `world-${id}`, bx, by, bw, h, id === this.world, () => { this.world = id; }, [{ x: 34 }, { x: bw - 10, right: true }],
        [{ text: system.get(id).name, size: 15, color: s ? INK.text : INK.quiet }, { text: !s ? '--' : s.sold ? 'sold' : credits(s.value), size: 14, color: s && !s.sold ? INK.amber : INK.quiet }]);
      p.circle(bx + 20, by + h / 2, 5, s ? system.get(id).def.color : INK.line, s ? 0 : 1.5);
    });
    if (!worlds.includes(this.world)) this.world = worlds[0];
    const top = y + 40 + half * h + 14, survey = SURVEYS[this.world], body = system.get(this.world);
    const bottom = AREA.y + AREA.h - (state.docked && sim.surveyor.worth ? 56 : 0);
    p.rect(x2, top, w2, bottom - top, INK.panel);
    p.box(x2, top, w2, bottom - top);
    p.text(x2 + 18, top + 26, body.name, { size: 20, color: INK.cyan });
    if (state.surveys[this.world]) {
      survey.readings.forEach(([name, value], i) => {
        p.text(x2 + 18, top + 58 + i * 26, name, { size: 15, color: INK.quiet });
        p.text(x2 + 190, top + 58 + i * 26, value, { size: 15 });
      });
      p.wrap(x2 + 18, top + 64 + survey.readings.length * 26, w2 - 36, survey.finding, { size: 15, lines: 5 });
    } else p.wrap(x2 + 18, top + 60, w2 - 36, `Not scanned yet. Fly to ${body.name} and press R. Stations pay for the data, once for each world.`, { size: 15, color: INK.quiet });
    if (state.docked && sim.surveyor.worth) p.button('data', x2, bottom + 12, w2, 44, `Sell survey data for ${credits(sim.surveyor.worth)}`, { run: () => sim.surveyor.sell(), tone: 'sell' });
  }

  private rigs(p: Painter): void {
    const { sim } = this, { state, system } = sim, { y } = AREA, x = 712, w = 544, { ship } = state;
    p.text(x, y + 14, `At work: ${state.rigs.length} of ${MAX_RIGS}`, { size: 20, color: INK.cyan });
    const columns = [{ x: 14 }, { x: 150 }, { x: 390, right: true }, { x: 530, right: true }];
    heading(p, x, y + 56, columns, ['World', 'Digs', 'In the bunker', 'Full in']);
    this.rig = Math.min(this.rig, Math.max(0, state.rigs.length - 1));
    state.rigs.forEach((r, i) => {
      const full = storedIn(r, state.time), left = fullIn(r, state.time);
      row(p, `rig-${r.id}`, x, y + 70 + i * 42, w, 42, i === this.rig, () => { this.rig = i; }, columns, [
        { text: system.get(r.bodyId).name, size: 17 }, commodity(r.good).name, { text: `${full.toFixed(1)} of ${bunkerOf(r.good)} t`, color: left ? INK.text : INK.green }, left ? formatDuration(left) : r.left - (full - r.stored) < 1 ? 'worked out' : 'full']);
    });
    if (!state.rigs.length) p.wrap(x + 14, y + 92, w - 28, 'No rigs at work. Buy one at any station or port, land in open country on a solid moon or planet, and press B. It digs while you fly, and you come back to load.', { size: 16, color: INK.quiet });

    const r = state.rigs[this.rig], top = y + 300;
    if (r) {
      p.rect(x, top, w, 200, INK.panel);
      p.box(x, top, w, 200);
      const world = system.get(r.bodyId), here = ship.refId === r.bodyId;
      p.text(x + 20, top + 28, `${world.name}, ${formatPlace((Math.asin(r.site.y) * 180) / Math.PI, (Math.atan2(-r.site.z, r.site.x) * 180) / Math.PI)}`, { size: 19, color: INK.cyan });
      p.text(x + 20, top + 60, `${(r.rate * 24).toFixed(1)} t of ${commodity(r.good).name.toLowerCase()} a day, ${Math.round(r.left + r.stored)} t still in reach`, { size: 16, max: w - 40 });
      const beside = sim.miner.nearRig === r, onWay = here && !state.landed && sim.canLand;
      const far = here ? apart(normalize(rotate(conjugate(system.orientation(world, sim.eph)), ship.position)), r.site, world.radius) : 0;
      p.text(x + 20, top + 88, beside ? 'You stand beside it.' : here ? `${Math.round(far)} km from below you` : 'On another world', { size: 15, color: INK.quiet });
      if (beside) {
        p.button('load-rig', x + 20, top + 130, 246, 46, 'Load the hold', { hint: 'B', run: () => sim.miner.collect(), tone: 'primary' });
        p.button('pack-rig', x + 278, top + 130, 246, 46, 'Fold it up', { run: () => sim.miner.pack() });
      } else p.button('go-rig', x + 20, top + 130, w - 40, 46, onWay ? 'Land beside it' : here ? 'Come closer to land beside it' : `Set course for ${world.name}`,
        { run: () => (onWay ? sim.landAt(r) : sim.goTo(r.bodyId)), tone: 'primary', disabled: here && !onWay });
    }
    const bottom = y + 520;
    p.text(x, bottom + 14, `Rigs on board: ${state.rigsAboard}`, { size: 18 });
    p.text(x + w, bottom + 14, `each takes ${RIG_LOAD} t of the hold`, { size: 15, align: 'right', color: INK.quiet });
    const no = !state.docked ? 'Stations and ports sell rigs' : state.credits < RIG_PRICE ? `${credits(RIG_PRICE)}: not enough credits` : sim.trade.cargoFree < RIG_LOAD ? `Needs ${RIG_LOAD} t of room` : '';
    p.button('buy-rig', x, bottom + 36, state.docked && state.rigsAboard ? 306 : w, 46, no || state.rigsAboard ? `Buy another: ${credits(RIG_PRICE)}` : `Buy a mining rig for ${credits(RIG_PRICE)}`, { run: () => sim.miner.buyRig(), tone: 'primary', disabled: !!no });
    if (state.docked && state.rigsAboard) p.button('sell-rig', x + 318, bottom + 36, 226, 46, `Hand back: ${credits(RIG_RETURN)}`, { run: () => sim.miner.sellRig() });
  }
}
