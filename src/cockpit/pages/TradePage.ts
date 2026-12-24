import type { Simulation } from '../../core/Simulation';
import { COMMODITIES, banned, commodity } from '../../data/commodities';
import { STARS } from '../../data/catalogue';
import { chartOf, lightYears } from '../../sim/Sector';
import { listing, market, quote } from '../../sim/Economy';
import { averageCost, held } from '../../sim/Inventory';
import { courseTo } from '../../sim/Navigation';
import { formatDuration } from '../../ui/format';
import { AREA, INK } from '../config';
import type { Painter } from '../CockpitScreens';
import type { Page } from '../ConsolePages';
import { arrows, credits, heading, number, row, signed, stepIn } from './widgets';

const IDS = COMMODITIES.map((c) => c.id);

/** The market while docked, and a board of prices elsewhere at any time. */
export class TradePage implements Page {
  private selected = 'food';
  private amount = 1;

  constructor(private readonly sim: Simulation) {}

  open(): void {
    // Start on cargo that is ready to sell, or else on the cheapest good for its kind.
    const { state } = this.sim;
    const cargo = Object.keys(state.cargo)[0];
    const bargain = state.docked ? market(state.market, state.docked, state.time)
      .filter((l) => this.sim.trade.maxBuy(l.id) > 0).sort((a, b) => a.level - b.level)[0]?.id : undefined;
    this.select(cargo ?? bargain ?? this.selected);
  }

  private select(id: string): void {
    this.selected = id;
    // Offer the likely order straight away: sell what is held, or else fill the hold.
    if (this.sim.state.docked) this.amount = Math.max(1, this.sim.trade.maxSell(id) || this.sim.trade.maxBuy(id));
  }
  private change(by: number): void { this.amount = Math.max(1, Math.min(999, this.amount + by)); }

  key(code: string): boolean {
    const by = arrows(code);
    if (by) { this.select(stepIn(IDS, this.selected, by)); return true; }
    if (!this.sim.state.docked) return false;
    if (code === 'ArrowRight') { this.change(1); return true; }
    if (code === 'ArrowLeft') { this.change(-1); return true; }
    if (code === 'KeyB') { this.sim.trade.buy(this.selected, this.amount); return true; }
    if (code === 'KeyN') { this.sim.trade.sell(this.selected, this.amount); return true; }
    return false;
  }

  paint(p: Painter): void {
    const { state, system } = this.sim;
    const here = state.docked;
    const { x, y } = AREA, w = 724;
    if (here) {
      const body = system.get(here);
      p.text(x, y + 14, body.name, { size: 22, color: INK.cyan });
      p.wrap(x, y + 38, w, body.def.note, { size: 14, color: INK.quiet, lines: 2, leading: 1.2 });
    } else {
      p.text(x, y + 14, 'Prices round the system', { size: 22, color: INK.cyan });
      p.text(x, y + 42, 'Dock at a station or land at a port to buy and sell.', { size: 14, color: INK.quiet });
    }
    const top = y + 86, h = 36;
    if (here) {
      const columns = [{ x: 16 }, { x: 370, right: true }, { x: 456, right: true }, { x: 540, right: true }, { x: 624, right: true }, { x: 712, right: true }];
      heading(p, x, top - 14, columns, ['Goods', 'Buy at', 'Sell at', 'In stock', 'Wanted', 'On board']);
      market(state.market, here, state.time).forEach((l, i) => {
        const on = held(state.cargo, l.id), arrow = l.trend > 0.01 ? '↑' : l.trend < -0.01 ? '↓' : ' ';
        // Green marks a good price for that column: cheap to buy, or dear to sell.
        row(p, `good-${l.id}`, x, top + i * h, w, h, l.id === this.selected, () => this.select(l.id), columns, [
          { text: commodity(l.id).name, size: 17 }, { text: `${number(l.buy)}${arrow}`, color: l.level < 0.85 ? INK.green : INK.text, size: 17 },
          { text: number(l.sell), color: l.level > 1.15 ? INK.green : INK.text, size: 17 },
          banned(l.id, here) ? { text: 'banned', color: INK.red } : l.stock ? String(l.stock) : 'none', l.demand ? String(l.demand) : 'none', { text: on ? `${on} t` : '', color: INK.amber }]);
      });
      const last = state.ledger.trades.slice(0, 3);
      const at = top + COMMODITIES.length * h + 24;
      p.text(x, at, `Trading profit ${signed(state.ledger.profit)} cr`, { size: 16, color: state.ledger.profit < 0 ? INK.red : INK.green });
      if (!last.length) p.text(x, at + 28, 'No trades yet. Buy where a price is green, sell where it is dearer.', { size: 15, color: INK.quiet });
      last.forEach((t, i) => {
        p.text(x, at + 28 + i * 24, `${t.tonnes > 0 ? 'Bought' : 'Sold'} ${Math.abs(t.tonnes)} t ${commodity(t.commodity).name.toLowerCase()} for ${credits(t.credits)}`, { size: 15, color: INK.quiet });
        if (t.tonnes < 0) p.text(x + w, at + 28 + i * 24, signed(t.profit), { size: 15, align: 'right', color: t.profit < 0 ? INK.red : INK.green });
      });
      this.deal(p, here);
      return;
    }
    const columns = [{ x: 16 }, { x: 244 }, { x: 490 }];
    heading(p, x, top - 14, columns, ['Goods', 'Cheapest to buy', 'Best place to sell']);
    for (const [i, c] of COMMODITIES.entries()) {
      const all = this.sim.system.stations.map((s) => ({ name: s.body.name, ...listing(state.market, s.body.id, c.id, state.time) }));
      const from = all.filter((l) => l.stock > 0).sort((a, b) => a.buy - b.buy)[0], to = [...all].sort((a, b) => b.sell - a.sell)[0];
      const say = (l: typeof to | undefined, price?: number) => (l ? `${number(price!)}  ${l.name}` : 'none for sale');
      row(p, `good-${c.id}`, x, top + i * h, w, h, c.id === this.selected, () => this.select(c.id), columns.map((k, n) => ({ ...k, max: n === 0 ? 222 : 232 })),
        [{ text: c.name, size: 17 }, say(from, from?.buy), { text: say(to, to?.sell), color: INK.green }]);
    }
    this.elsewhere(p, 780, AREA.y, 476, null);
  }

  private deal(p: Painter, here: string): void {
    const { sim } = this;
    const { state } = sim;
    const id = this.selected, n = this.amount, c = commodity(id);
    const x = 780, y = AREA.y, w = 476, l = x + 20, inner = w - 40;
    p.rect(x, y, w, AREA.h, INK.panel);
    p.box(x, y, w, AREA.h);
    p.text(l, y + 30, c.name, { size: 24, color: INK.cyan });
    p.wrap(l, y + 62, inner, c.note, { size: 15, color: INK.text, lines: 2 });
    const at = y + 108;
    const step = (i: number, label: string, by: number) => p.button(`by${by}`, l + [0, 62, 246, 308][i], at, 56, 44, label, { run: () => this.change(by) });
    step(0, '−10', -10); step(1, '−1', -1); step(2, '+1', 1); step(3, '+10', 10);
    p.rect(l + 124, at, 116, 44, INK.back);
    p.box(l + 124, at, 116, 44, INK.line);
    p.text(l + 182, at + 22, `${n} t`, { size: 22, align: 'center' });
    p.button('max', l + 370, at, inner - 370, 44, 'Max', { run: () => { this.amount = Math.max(1, sim.trade.maxSell(id), sim.trade.maxBuy(id)); } });

    const canBuy = sim.trade.maxBuy(id), canSell = sim.trade.maxSell(id), on = held(state.cargo, id);
    const cost = quote(state.market, here, id, state.time, n, 'buy'), income = quote(state.market, here, id, state.time, n, 'sell');
    const mayBuy = n <= canBuy, maySell = n <= canSell;
    const whyNot = () => (banned(id, here) ? 'Banned here' : listing(state.market, here, id, state.time).stock < 1 ? 'Out of stock' : sim.trade.cargoFree < 1 ? 'Hold is full' : 'Not enough credits');
    p.button('buy', l, at + 58, (inner - 10) / 2, 50, mayBuy ? `Buy ${credits(cost)}` : canBuy ? `${canBuy} t at most` : whyNot(),
      { hint: mayBuy ? 'B' : '', run: () => sim.trade.buy(id, this.amount), tone: 'primary', disabled: !mayBuy });
    p.button('sell', l + (inner + 10) / 2, at + 58, (inner - 10) / 2, 50, maySell ? `Sell ${credits(income)}` : canSell ? `${canSell} t at most` : on ? 'None wanted' : 'None on board',
      { hint: maySell ? 'N' : '', run: () => { sim.trade.sell(id, this.amount); this.amount = Math.max(1, Math.min(this.amount, sim.trade.maxSell(id))); }, tone: 'sell', disabled: !maySell });
    if (on) {
      const paid = averageCost(state.cargo, id), gain = income - paid * n;
      p.text(l, at + 130, `You paid ${number(paid)} cr a tonne${maySell ? `. Selling makes ${signed(gain)} cr` : ''}`, { size: 15, color: !maySell ? INK.quiet : gain < 0 ? INK.red : INK.green, max: inner });
    }
    this.elsewhere(p, x, at + 152, w, here);
  }

  /** Compare what a tonne fetches elsewhere with its price here, or with what was paid. */
  private elsewhere(p: Painter, x: number, y: number, w: number, here: string | null): void {
    const { sim } = this;
    const { state } = sim;
    const id = this.selected, l = x + 20, on = held(state.cargo, id);
    if (!here) { p.rect(x, y, w, AREA.h, INK.panel); p.box(x, y, w, AREA.h); p.text(l, y + 30, commodity(id).name, { size: 24, color: INK.cyan }); y += 46; }
    const basis = on ? averageCost(state.cargo, id) : here ? listing(state.market, here, id, state.time).buy : null;
    p.text(l, y + 16, here ? 'Elsewhere, a tonne sells for' : 'A tonne sells for', { size: 15, color: INK.quiet });
    const others = sim.system.stations.filter((s) => s.body.id !== here).map((s) => ({
      id: s.body.id, name: s.body.name, sell: listing(state.market, s.body.id, id, state.time).sell, time: courseTo(s.body.id, state, sim.system, sim.eph).eta,
    })).sort((a, b) => b.sell - a.sell);
    const h = here ? 28 : 40, columns = [{ x: 12, max: 170 }, { x: 278, right: true }, { x: 350, right: true }, { x: w - 28, right: true }];
    others.forEach((o, i) => row(p, `to-${o.id}`, x + 8, y + 32 + i * h, w - 16, h, o.id === state.targetId, () => sim.setTarget(o.id), columns, [
      { text: o.name, size: 15, color: o.id === state.targetId ? INK.amber : INK.text }, { text: formatDuration(o.time), size: 14, color: INK.quiet }, { text: number(o.sell), size: 15 },
      basis === null ? '' : { text: signed(o.sell - basis), size: 15, color: o.sell < basis ? INK.red : INK.green }]));
    const end = y + 32 + others.length * h + 14;
    if (!others.length && !here) p.text(l, y + 48, 'Nobody trades at this star.', { size: 15, color: INK.quiet });
    const best = this.abroad(id);
    if (best) {
      const over = p.spot('abroad', x + 8, end - 12, w - 16, 26, () => sim.drive.setCourse(best.star));
      p.text(l, end + 1, `To ${best.name}`, { size: 14, color: over ? '#ffffff' : INK.cyan, max: 290 });
      p.text(x + w - 20, end + 1, `${number(best.sell)}${basis === null ? '' : `  ${signed(best.sell - basis)}`}`, { size: 15, align: 'right', color: basis !== null && best.sell < basis ? INK.red : INK.green });
    } else p.text(l, end, 'Press a place to set course for it.', { size: 13, color: INK.quiet });
  }

  /** The place among the nearest stars that pays most for a good. */
  private abroad(id: string): { star: string; name: string; sell: number } | null {
    const { state, system, drive } = this.sim;
    if (!drive.range) return null;
    const near = STARS.filter((s) => s.people && s.id !== system.id).sort((a, b) => lightYears(system.id, a.id) - lightYears(system.id, b.id)).slice(0, 5);
    return near.flatMap((s) => chartOf(s.id).stations.map((o) => ({ star: s.id, name: `${s.name}, ${lightYears(system.id, s.id).toFixed(1)} ly`, sell: listing(state.market, o.body.id, id, state.time).sell }))).sort((a, b) => b.sell - a.sell)[0] ?? null;
  }
}
