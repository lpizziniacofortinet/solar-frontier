import type { Simulation } from '../../core/Simulation';
import { SHIPS } from '../../data/ships';
import { sellsShip, station } from '../../data/stations';
import { WEAPONS, usedPrice, weapon } from '../../data/weapons';
import { UPGRADES, type UpgradeKind, partPrice, upgrade } from '../../data/upgrades';
import { SPACECRAFT, type SpacecraftSpec, specOf, tradeIn } from '../../sim/Spacecraft';
import { AREA, INK } from '../config';
import { schematic } from '../plans';
import type { Painter } from '../CockpitScreens';
import type { Page } from '../ConsolePages';
import { arrows, credits, fact, heading, number, row, stepIn } from './widgets';

const KINDS = UPGRADES.map((u) => u.kind);
const FLEET = SHIPS.map((s) => s.id);

type View = 'parts' | 'guns' | 'ships';
const VIEWS: [View, string][] = [['parts', 'Parts'], ['guns', 'Weapons'], ['ships', 'Shipyard']];
const GUNS = WEAPONS.map((w) => w.id);

/** What a buyer compares. More is better, except for the scan time. */
const FIGURES: [string, (s: SpacecraftSpec) => number, (s: SpacecraftSpec) => string, boolean?][] = [
  ['Main engines', (s) => s.acceleration, (s) => `${s.acceleration.toFixed(2)} km/s²`],
  ['Full tank', (s) => s.deltaV, (s) => `${number(s.deltaV)} km/s`],
  ['Hold', (s) => s.cargo, (s) => `${s.cargo} t`],
  ['Turning', (s) => s.turnRate.x, (s) => `${Math.round((s.turnRate.x * 180) / Math.PI)}°/s`],
  ['Hull strength', (s) => s.armour, (s) => `×${s.armour}`],
  ['Heat it stands', (s) => s.heatLimit, (s) => `${Math.round(s.heatLimit * 100)}%`],
  ['Scan', (s) => s.scanTime, (s) => `${+s.scanTime.toFixed(1)} s, range ×${s.scanRange}`, true],
  ['Hyperdrive', (s) => s.jumpEase, (s) => `×${s.jumpEase}`],
  ['Weapon mounts', (s) => s.hardpoints, (s) => String(s.hardpoints)],
];

/** The state of the ship, services while docked, and the parts that a shipyard can fit. */
export class SystemsPage implements Page {
  private selected: UpgradeKind = 'computer';
  private view: View = 'parts';
  private slot = 0;
  private gun = 'pulse';
  private ship = 'swallow';
  /** A ship is only bought on the second press. */
  private sure = '';
  constructor(private readonly sim: Simulation) {}

  key(code: string): boolean {
    const by = arrows(code), parts = this.view === 'parts', guns = this.view === 'guns';
    if (code === 'ArrowLeft' || code === 'ArrowRight') {
      const next = VIEWS[VIEWS.findIndex(([v]) => v === this.view) + (code === 'ArrowRight' ? 1 : -1)];
      if (next) this.turnTo(next[0]);
      return true;
    }
    if (by) {
      if (parts) this.selected = stepIn(KINDS, this.selected, by); else if (guns) this.gun = stepIn(GUNS, this.gun, by); else this.choose(stepIn(FLEET, this.ship, by));
      return true;
    }
    if (code === 'Enter' && this.sim.state.docked) { if (parts) this.sim.trade.buyUpgrade(this.selected); else if (guns) this.sim.trade.mount(this.slot, this.gun); else this.buy(); return true; }
    return false;
  }

  private turnTo(view: View): void { this.view = view; this.sure = ''; }
  private choose(id: string): void { this.ship = id; this.sure = ''; }
  private buy(): void {
    if (this.sim.trade.shipRefusal(this.ship)) return;
    if (this.sure !== this.ship) { this.sure = this.ship; return; }
    this.sure = '';
    this.sim.trade.buyShip(this.ship);
  }

  paint(p: Painter): void {
    const { sim } = this;
    const { state } = sim;
    const { ship } = state, spec = specOf(ship), { x, y } = AREA, w = 480;
    p.text(x, y + 14, spec.name, { size: 22, color: INK.cyan });
    schematic(p, spec.id, x + 130, y + 210, ship.thrust, ship.hull, (spec.cargo - sim.trade.cargoFree) / spec.cargo, 1.25);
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
      const costs = sim.trade.serviceCosts(), broke = state.credits <= 0;
      const full = ship.fuel > 99.5 || costs.fuel <= 0, sound = costs.hull <= 0;
      p.button('fuel', x, at, w, 46, full ? 'Tank full' : `Fill the tank for ${credits(costs.fuel)}`, { run: () => sim.trade.service('fuel'), tone: 'primary', disabled: full || broke });
      p.button('hull', x, at + 56, w, 46, sound ? 'Hull sound' : `Repair the hull for ${credits(costs.hull)}`, { run: () => sim.trade.service('hull'), tone: 'primary', disabled: sound || broke });
    } else p.wrap(x, at + 20, w, 'Dock at any station or port for fuel, repairs and new parts.', { size: 15, color: INK.quiet });

    const x2 = 552, w2 = 704;
    const shown = VIEWS.findIndex(([v]) => v === this.view);
    VIEWS.forEach(([view, label], i) => p.button(`view-${view}`, x2 + w2 - 440 + i * 148, y, 144, 32, label,
      { run: () => this.turnTo(view), tone: i === shown ? 'on' : 'plain', hint: i === shown + 1 ? '→' : i === shown - 1 ? '←' : '', size: 15 }));
    if (this.view === 'parts') this.parts(p, x2, w2); else if (this.view === 'guns') this.weapons(p, x2, w2); else this.ships(p, x2, w2);
  }

  private parts(p: Painter, x2: number, w2: number): void {
    const { sim } = this, { state } = sim, { ship } = state, { y } = AREA, built = SPACECRAFT[ship.specId];
    const columns = [{ x: 16 }, { x: 440, right: true }, { x: 688, right: true }], h = 31;
    p.text(x2, y + 14, 'Fitted parts', { size: 22, color: INK.cyan });
    heading(p, x2, y + 48, columns, ['Part', 'Fitted now', 'Next level']);
    UPGRADES.forEach((u, i) => {
      const level = ship.upgrades[u.kind] ?? 0, next = u.levels[level];
      row(p, `part-${u.kind}`, x2, y + 62 + i * h, w2, h, u.kind === this.selected, () => { this.selected = u.kind; }, columns, [
        { text: u.name, size: 17 }, level ? `Mark ${level + 1}` : 'Standard', { text: next ? credits(partPrice(next, built)) : 'Best fitted', color: next && partPrice(next, built) <= state.credits ? INK.green : INK.text }]);
    });
    const u = upgrade(this.selected), level = ship.upgrades[u.kind] ?? 0, next = u.levels[level], price = next ? partPrice(next, built) : 0;
    const top = y + 62 + UPGRADES.length * h + 16, l = x2 + 20;
    p.rect(x2, top, w2, AREA.y + AREA.h - top, INK.panel);
    p.box(x2, top, w2, AREA.y + AREA.h - top);
    p.text(l, top + 25, u.name, { size: 21, color: INK.cyan });
    p.text(l, top + 50, u.note, { size: 16, max: w2 - 40 });
    [`Standard: ${u.effect(built)}`, ...u.levels.map((n, i) => `Mark ${i + 2}: ${u.effect({ ...built, ...n.change(built) })}`)].forEach((t, i) => {
      if (i === level) p.circle(l + 5, top + 76 + i * 22, 5, INK.green, 0);
      p.text(l + 20, top + 76 + i * 22, t, { size: 16, color: i === level ? INK.green : INK.quiet, max: w2 - 60 });
    });
    const short = next && price > state.credits;
    p.button('fit', l, AREA.y + AREA.h - 66, w2 - 40, 48, !next ? 'Nothing better is made' : !state.docked ? `Mark ${level + 2} costs ${credits(price)}. Dock to have it fitted.`
      : short ? `${credits(price)}: you need ${credits(price - state.credits)} more` : `Fit Mark ${level + 2} for ${credits(price)}`,
      { run: () => sim.trade.buyUpgrade(this.selected), tone: 'primary', disabled: !next || !state.docked || !!short, hint: next && state.docked && !short ? 'Enter' : '' });
  }

  /** What is on each mount, and what a yard would put there. */
  private weapons(p: Painter, x2: number, w2: number): void {
    const { sim } = this, { state } = sim, { ship } = state, { y } = AREA, spec = specOf(ship);
    p.text(x2, y + 14, 'Weapon mounts', { size: 22, color: INK.cyan });
    this.slot = Math.min(this.slot, spec.hardpoints - 1);
    const wide = (w2 - 12 * 3) / 4;
    for (let i = 0; i < spec.hardpoints; i++) {
      const w = weapon(ship.weapons[i]);
      p.button(`mount-${i}`, x2 + i * (wide + 12), y + 52, wide, 48, w ? w.short : 'Empty', { run: () => { this.slot = i; }, tone: i === this.slot ? 'on' : 'plain', hint: String(i + 1), size: 16 });
    }
    const columns = [{ x: 16 }, { x: 400, right: true }, { x: 540, right: true }, { x: 688, right: true }], h = 38, list = y + 142;
    heading(p, x2, list - 14, columns, ['Weapon', 'Harm', 'Range', 'Price']);
    WEAPONS.forEach((w, i) => row(p, `gun-${w.id}`, x2, list + i * h, w2, h, w.id === this.gun, () => { this.gun = w.id; }, columns, [
      { text: w.name, size: 17 }, w.kind === 'pulse' ? `${Math.round(w.damage / w.every)} a second` : w.kind === 'beam' ? `${w.damage} a second` : `${w.damage} each`, `${w.range} km`, { text: credits(w.price), color: w.price <= state.credits ? INK.green : INK.text }]));
    const w = weapon(this.gun)!, old = weapon(ship.weapons[this.slot]), same = old?.id === w.id, cost = w.price - (old ? usedPrice(old) : 0);
    const top = list + WEAPONS.length * h + 16, l = x2 + 20, bottom = AREA.y + AREA.h, inner = w2 - 40;
    p.rect(x2, top, w2, bottom - top, INK.panel);
    p.box(x2, top, w2, bottom - top);
    p.text(l, top + 28, w.name, { size: 21, color: INK.cyan });
    p.wrap(l, top + 58, inner, w.note, { size: 16, lines: 2 });
    p.text(l, top + 116, w.kind === 'missiles' ? 'Enter launches one at the target.' : `Space fires it. Uses ${Math.round(w.kind === 'beam' ? w.charge : w.charge / w.every)} of the ${spec.powerRate} units of charge made each second.`, { size: 15, color: INK.quiet, max: inner });
    const two = (inner - 12) / 2, short = cost > state.credits, racks = sim.trade.rackCost;
    p.button('take-off', l, bottom - 118, two, 44, old ? `Hand in the ${old.short} for ${credits(usedPrice(old))}` : 'Mount is empty', { run: () => sim.trade.mount(this.slot, null), disabled: !old || !state.docked, size: 15 });
    p.button('rearm', l + two + 12, bottom - 118, two, 44, sim.trade.rackSize ? (racks ? `Refill missiles for ${credits(racks)}` : 'Missiles full') : 'No missile rack', { run: () => sim.trade.rearm(), disabled: !racks || !state.docked, size: 15 });
    p.button('mount-it', l, bottom - 66, inner, 48, !state.docked ? 'Dock to have it fitted' : same ? 'Already on this mount' : short ? `You need ${credits(cost - state.credits)} more` : cost < 0 ? `Fit it to mount ${this.slot + 1} and get ${credits(-cost)} back` : `Fit it to mount ${this.slot + 1} for ${credits(cost)}`,
      { run: () => sim.trade.mount(this.slot, this.gun), tone: 'primary', disabled: !state.docked || same || short, hint: state.docked && !same && !short ? 'Enter' : '' });
  }

  private ships(p: Painter, x2: number, w2: number): void {
    const { sim } = this, { state } = sim, { y } = AREA, mine = specOf(state.ship);
    const columns = [{ x: 16 }, { x: 230 }, { x: 520, right: true }, { x: 688, right: true }], h = 36;
    p.text(x2, y + 14, 'Ships for sale', { size: 22, color: INK.cyan });
    heading(p, x2, y + 48, columns, ['Ship', 'Made for', 'Price', 'After trade-in']);
    SHIPS.forEach((s, i) => {
      const own = s.id === state.ship.specId, here = !!state.docked && sellsShip(state.docked, s), cost = sim.trade.shipCost(s.id);
      row(p, `ship-${s.id}`, x2, y + 62 + i * h, w2, h, s.id === this.ship, () => this.choose(s.id), columns, [
        { text: s.name, size: 17, color: here || own ? INK.text : INK.quiet }, { text: s.role, color: INK.quiet }, credits(s.price),
        { text: own ? 'Yours' : credits(cost), color: own ? INK.cyan : cost <= state.credits ? INK.green : INK.text }]);
    });

    const s = SPACECRAFT[this.ship], own = s.id === state.ship.specId;
    const top = y + 62 + SHIPS.length * h + 14, l = x2 + 20, bottom = AREA.y + AREA.h;
    p.rect(x2, top, w2, bottom - top, INK.panel);
    p.box(x2, top, w2, bottom - top);
    p.text(l, top + 26, s.name, { size: 21, color: INK.cyan });
    p.wrap(l, top + 52, w2 - 40, s.note, { size: 15, lines: 2 });
    schematic(p, s.id, x2 + w2 - 112, top + 180, 0, 100, 0, 0.8);
    const line = (i: number) => top + 104 + i * 19.5;
    p.text(l + 290, line(-1) + 2, 'Yours now', { size: 13, color: INK.quiet, align: 'right' });
    p.text(l + 465, line(-1) + 2, own ? 'As built' : s.name, { size: 13, color: INK.quiet, align: 'right' });
    FIGURES.forEach(([name, value, text, less], i) => {
      const gain = (value(s) - value(mine)) * (less ? -1 : 1);
      p.text(l, line(i), name, { size: 15, color: INK.quiet });
      p.text(l + 290, line(i), text(mine), { size: 15, align: 'right' });
      p.text(l + 465, line(i), text(s), { size: 15, align: 'right', color: Math.abs(gain) < 1e-6 ? INK.text : gain > 0 ? INK.green : INK.amber });
    });
    const places = sim.system.id === 'sol' ? s.yards.map((id) => station(id)!.body.name.replace(' Station', '')).join(', ')
      : sim.system.stations.filter((o) => sellsShip(o.body.id, s)).map((o) => o.body.name).join(', ') || 'none of the yards here';
    p.text(l, bottom - 82, `Sold at ${places}`, { size: 14, color: INK.quiet, max: w2 - 40 });
    const no = sim.trade.shipRefusal(s.id), cost = sim.trade.shipCost(s.id), worth = credits(tradeIn(state.ship));
    p.button('buy-ship', l, bottom - 64, w2 - 40, 48, no ?? (this.sure === s.id ? `Press again to hand over your ${SPACECRAFT[state.ship.specId].name}`
      : cost < 0 ? `Swap your ship and get ${credits(-cost)} back` : `Buy for ${credits(cost)} and your ship, worth ${worth}`),
      { run: () => this.buy(), tone: this.sure === s.id ? 'sell' : 'primary', disabled: !!no, hint: no ? '' : 'Enter' });
  }
}
