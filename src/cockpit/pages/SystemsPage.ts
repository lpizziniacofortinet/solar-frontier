import type { Simulation } from '../../core/Simulation';
import { UPGRADES, type UpgradeKind, upgrade } from '../../data/upgrades';
import { specOf } from '../../sim/Spacecraft';
import { AREA, INK } from '../config';
import { schematic } from '../drawing';
import type { Painter } from '../CockpitScreens';
import type { Page } from '../ConsolePages';
import { arrows, credits, fact, heading, number, row, stepIn } from './widgets';

const KINDS = UPGRADES.map((u) => u.kind);

/** The state of the ship, services while docked, and the parts that a shipyard can fit. */
export class SystemsPage implements Page {
  private selected: UpgradeKind = 'computer';
  constructor(private readonly sim: Simulation) {}

  key(code: string): boolean {
    const by = arrows(code);
    if (by) { this.selected = stepIn(KINDS, this.selected, by); return true; }
    if (code === 'Enter' && this.sim.state.docked) { this.sim.buyUpgrade(this.selected); return true; }
    return false;
  }

  paint(p: Painter): void {
    const { sim } = this;
    const { state } = sim;
    const { ship } = state, spec = specOf(ship), { x, y } = AREA, w = 480;
    p.text(x, y + 14, spec.name, { size: 22, color: INK.cyan });
    schematic(p, x + 130, y + 210, ship.thrust, ship.hull, (spec.cargo - sim.cargoFree) / spec.cargo, 1.25);
    const gx = x + 280, gw = w - 280;
    const gauge = (i: number, name: string, value: number, warn: number) => {
      const at = y + 74 + i * 62;
      fact(p, gx, at, gw, name, `${Math.round(value)}%`, value < warn ? INK.red : INK.text);
      p.bar(gx, at + 15, gw, 10, value / 100, value < warn ? INK.red : INK.cyan);
    };
    gauge(0, 'Hull', ship.hull, 35);
    gauge(1, 'Fuel', ship.fuel, 15);
    gauge(2, 'Thrust', Math.min(100, Math.abs(ship.thrust) * 100), -1);
    fact(p, gx, y + 270, gw, 'Assist', state.assist ? 'on' : 'off', state.assist ? INK.green : INK.amber);
    fact(p, gx, y + 298, gw, 'Autopilot', state.autopilot ? 'on' : 'off', state.autopilot ? INK.green : INK.text);

    const rows: [string, string][] = [
      ['Main engines', `${spec.acceleration.toFixed(2)} km/s²`], ['Full tank', `${number(spec.deltaV)} km/s of thrust`],
      ['Hold', `${spec.cargo} t`], ['Scan time', `${spec.scanTime} s`], ['Bumps that do no harm', `under ${spec.safeImpact} km/s`],
    ];
    rows.forEach(([name, value], i) => fact(p, x, y + 392 + i * 28, w, name, value));

    const at = y + 552;
    if (state.docked) {
      const costs = sim.serviceCosts(), broke = state.credits <= 0;
      const full = ship.fuel > 99.5 || costs.fuel <= 0, sound = costs.hull <= 0;
      p.button('fuel', x, at, w, 46, full ? 'Tank full' : `Fill the tank for ${credits(costs.fuel)}`, { run: () => sim.service('fuel'), tone: 'primary', disabled: full || broke });
      p.button('hull', x, at + 56, w, 46, sound ? 'Hull sound' : `Repair the hull for ${credits(costs.hull)}`, { run: () => sim.service('hull'), tone: 'primary', disabled: sound || broke });
    } else p.wrap(x, at + 20, w, 'Dock at any station or port for fuel, repairs and new parts.', { size: 15, color: INK.quiet });

    const x2 = 552, w2 = 704, columns = [{ x: 16 }, { x: 440, right: true }, { x: 688, right: true }], h = 44;
    p.text(x2, y + 14, 'Fitted parts', { size: 22, color: INK.cyan });
    heading(p, x2, y + 48, columns, ['Part', 'Fitted now', 'Next level']);
    UPGRADES.forEach((u, i) => {
      const level = ship.upgrades[u.kind] ?? 0, next = u.levels[level];
      row(p, `part-${u.kind}`, x2, y + 62 + i * h, w2, h, u.kind === this.selected, () => { this.selected = u.kind; }, columns, [
        { text: u.name, size: 17 }, level ? `Mark ${level + 1}` : 'Standard', { text: next ? credits(next.price) : 'Best fitted', color: next && next.price <= state.credits ? INK.green : INK.text }]);
    });
    const u = upgrade(this.selected), level = ship.upgrades[u.kind] ?? 0, next = u.levels[level];
    const top = y + 62 + UPGRADES.length * h + 16, l = x2 + 20;
    p.rect(x2, top, w2, AREA.y + AREA.h - top, INK.panel);
    p.box(x2, top, w2, AREA.y + AREA.h - top);
    p.text(l, top + 28, u.name, { size: 21, color: INK.cyan });
    p.text(l, top + 58, u.note, { size: 16, max: w2 - 40 });
    [`Standard: ${u.standard}`, ...u.levels.map((n, i) => `Mark ${i + 2}: ${n.effect}`)].forEach((t, i) => {
      if (i === level) p.circle(l + 5, top + 94 + i * 30, 5, INK.green, 0);
      p.text(l + 20, top + 94 + i * 30, t, { size: 16, color: i === level ? INK.green : INK.quiet, max: w2 - 60 });
    });
    const short = next && next.price > state.credits;
    p.button('fit', l, AREA.y + AREA.h - 66, w2 - 40, 48, !next ? 'Nothing better is made' : !state.docked ? `Mark ${level + 2} costs ${credits(next.price)}. Dock to have it fitted.`
      : short ? `${credits(next.price)}: you need ${credits(next.price - state.credits)} more` : `Fit Mark ${level + 2} for ${credits(next.price)}`,
      { run: () => sim.buyUpgrade(this.selected), tone: 'primary', disabled: !next || !state.docked || !!short, hint: next && state.docked && !short ? 'Enter' : '' });
  }
}
