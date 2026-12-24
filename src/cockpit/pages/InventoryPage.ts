import type { Simulation } from '../../core/Simulation';
import { commodity } from '../../data/commodities';
import { STATIONS } from '../../data/stations';
import { SURVEYS } from '../../data/surveys';
import { listing } from '../../sim/Economy';
import { berth } from '../../sim/Missions';
import { specOf } from '../../sim/Spacecraft';
import { KIND_NAMES, headline } from '../../ui/missionText';
import { AREA, INK } from '../config';
import type { Painter } from '../CockpitScreens';
import type { Page } from '../ConsolePages';
import { arrows, credits, heading, number, row, stepIn } from './widgets';

const WORLDS = Object.keys(SURVEYS);

/** What is in the hold, and what the scanner has found. */
export class InventoryPage implements Page {
  private world = 'earth';
  constructor(private readonly sim: Simulation) {}

  key(code: string): boolean {
    const by = arrows(code);
    if (by) this.world = stepIn(WORLDS, this.world, by);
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
      const best = STATIONS.map((s) => ({ name: s.body.name, sell: listing(state.market, s.body.id, id, state.time).sell })).sort((a, b) => b.sell - a.sell)[0];
      const paid = c.cost / Math.max(1, c.tonnes);
      p.rect(x, at, w, 46, INK.panel);
      p.text(x + 14, at + 23, commodity(id).name, { size: 17 });
      p.text(x + 290, at + 23, String(c.tonnes), { size: 17, align: 'right' });
      p.text(x + 440, at + 23, number(paid), { size: 17, align: 'right', color: INK.quiet });
      p.text(x + 628, at + 14, number(best.sell), { size: 17, align: 'right', color: best.sell > paid ? INK.green : INK.red });
      p.text(x + 628, at + 34, best.name, { size: 13, align: 'right', color: INK.quiet });
      at += 50;
    }
    for (const m of state.missions.active.filter((j) => berth(j) > 0)) {
      p.rect(x, at, w, 46, INK.panel);
      p.text(x + 14, at + 23, `${KIND_NAMES[m.kind]}: ${headline(m, system)}`, { size: 16, color: INK.amber, max: 500 });
      p.text(x + 628, at + 23, `${berth(m)} t`, { size: 17, align: 'right', color: INK.amber });
      at += 50;
    }
    if (at === y + 84) p.text(x + 14, at + 22, 'The hold is empty.', { size: 16, color: INK.quiet });

    const x2 = 712, w2 = 544, found = WORLDS.filter((id) => state.surveys[id]);
    p.text(x2, y + 14, 'Worlds scanned', { size: 22, color: INK.cyan });
    p.text(x2 + w2, y + 14, `${found.length} of ${WORLDS.length}`, { size: 16, align: 'right' });
    const h = Math.min(24, 380 / Math.ceil(WORLDS.length / 2)), half = Math.ceil(WORLDS.length / 2);
    WORLDS.forEach((id, i) => {
      const s = state.surveys[id], column = i < half ? 0 : 1, bw = w2 / 2 - 4;
      const bx = x2 + column * (w2 / 2 + 4), by = y + 40 + (i - column * half) * h;
      row(p, `world-${id}`, bx, by, bw, h, id === this.world, () => { this.world = id; }, [{ x: 34 }, { x: bw - 10, right: true }],
        [{ text: system.get(id).name, size: 15, color: s ? INK.text : INK.quiet }, { text: !s ? '--' : s.sold ? 'sold' : credits(s.value), size: 14, color: s && !s.sold ? INK.amber : INK.quiet }]);
      p.circle(bx + 20, by + h / 2, 5, s ? system.get(id).def.color : INK.line, s ? 0 : 1.5);
    });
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
}
