import { commodity } from '../data/commodities';
import { sellsShip } from '../data/stations';
import { usedPrice, weapon } from '../data/weapons';
import { type UpgradeKind, partPrice, upgrade } from '../data/upgrades';
import { listing, quote, recordTrade, REPAIR_COST } from '../sim/Economy';
import { cargoTonnes, held, load, unload } from '../sim/Inventory';
import { RIG_LOAD } from '../sim/Rigs';
import { freight } from '../sim/Missions';
import { SPACECRAFT, WAYFARER, specOf, tradeIn } from '../sim/Spacecraft';
import { Desk } from './Desk';

/** Buying and selling, services and the shipyard. All of it needs a berth. */
export class TradeDesk extends Desk {
  get cargoFree(): number {
    return specOf(this.state.ship).cargo - cargoTonnes(this.state.cargo) - freight(this.state.missions.active) - this.state.rigsAboard * RIG_LOAD;
  }

  /** The most that can be bought here with the money, space and stock there is. */
  maxBuy(id: string): number {
    const { state } = this;
    if (!state.docked) return 0;
    let n = Math.min(this.cargoFree, listing(state.market, state.docked, id, state.time).stock);
    while (n > 0 && quote(state.market, state.docked, id, state.time, n, 'buy') > state.credits) n--;
    return n;
  }

  maxSell(id: string): number {
    const { state } = this;
    if (!state.docked) return 0;
    return Math.min(held(state.cargo, id), listing(state.market, state.docked, id, state.time).demand);
  }

  buy(id: string, wanted: number): void {
    const { state } = this;
    const tonnes = Math.min(Math.floor(wanted), this.maxBuy(id));
    if (!state.docked || !(tonnes > 0)) return;
    const cost = quote(state.market, state.docked, id, state.time, tonnes, 'buy');
    state.credits -= cost;
    load(state.cargo, id, tonnes, cost);
    recordTrade(state.market, state.docked, id, state.time, -tonnes);
    state.guide.bought = true;
    this.logTrade(id, tonnes, cost, 0);
    this.say(`Bought ${tonnes} t of ${commodity(id).name.toLowerCase()} for ${cost.toLocaleString('en-GB')} cr`);
  }

  sell(id: string, wanted: number): void {
    const { state } = this;
    const tonnes = Math.min(Math.floor(wanted), this.maxSell(id));
    if (!state.docked || !(tonnes > 0)) return;
    const income = quote(state.market, state.docked, id, state.time, tonnes, 'sell');
    const profit = Math.round(income - unload(state.cargo, id, tonnes));
    state.credits += income;
    state.ledger.profit += profit;
    state.career.traded += tonnes;
    recordTrade(state.market, state.docked, id, state.time, tonnes);
    if (profit > 0) state.guide.sold = true;
    this.logTrade(id, -tonnes, income, profit);
    this.say(`Sold ${tonnes} t of ${commodity(id).name.toLowerCase()} for ${income.toLocaleString('en-GB')} cr: ${profit < 0 ? 'loss' : 'profit'} ${Math.abs(profit).toLocaleString('en-GB')} cr`, profit < 0 ? 'warn' : 'good');
  }

  private logTrade(id: string, tonnes: number, credits: number, profit: number): void {
    const { state } = this;
    state.ledger.trades.unshift({ time: state.time, stationId: state.docked!, commodity: id, tonnes, credits, profit });
    state.ledger.trades.length = Math.min(state.ledger.trades.length, 20);
  }

  /** Price of filling the tank, and of repairing the hull, in whole credits. */
  serviceCosts(): { fuel: number; hull: number } {
    const { state } = this;
    const { ship } = state, spec = specOf(ship);
    if (!state.docked) return { fuel: 0, hull: 0 };
    return {
      fuel: Math.ceil((100 - ship.fuel) / 100 * spec.tank * listing(state.market, state.docked, 'fuel', state.time).buy),
      hull: Math.ceil((100 - ship.hull) * REPAIR_COST * Math.sqrt(spec.price / WAYFARER.price)),
    };
  }

  /** Buy as much of a service as the player can afford. */
  service(kind: 'fuel' | 'hull'): void {
    const { state } = this;
    const full = this.serviceCosts()[kind];
    if (!state.docked || full <= 0) return;
    const paid = Math.min(full, state.credits);
    if (paid <= 0) return this.say('Not enough credits', 'warn');
    state.ship[kind] += (100 - state.ship[kind]) * (paid / full);
    state.credits -= paid;
    this.say(`${kind === 'fuel' ? 'Refuelled' : 'Repaired'} to ${Math.round(state.ship[kind])}% for ${paid.toLocaleString('en-GB')} cr`, 'good');
  }


  buyUpgrade(kind: UpgradeKind): void {
    const { state } = this;
    const { ship } = state;
    const level = ship.upgrades[kind] ?? 0;
    const next = upgrade(kind).levels[level];
    if (!state.docked || !next) return;
    const price = partPrice(next, SPACECRAFT[ship.specId]);
    if (state.credits < price) return;
    const before = specOf(ship).deltaV;
    state.credits -= price;
    ship.upgrades = { ...ship.upgrades, [kind]: level + 1 };
    // A bigger tank holds the same fuel as before, so it reads less full.
    ship.fuel *= before / specOf(ship).deltaV;
    state.guide.upgraded = true;
    this.say(`${upgrade(kind).name} fitted: ${upgrade(kind).effect(specOf(ship))}`, 'good');
  }

  /** Put a weapon on a mount, or take one off with null. What was there is handed in. */
  mount(slot: number, id: string | null): void {
    const { state } = this, { ship } = state, spec = specOf(ship), old = weapon(ship.weapons[slot]), next = weapon(id);
    if (!state.docked || slot < 0 || slot >= spec.hardpoints || (old?.id ?? null) === (next?.id ?? null)) return;
    const cost = (next?.price ?? 0) - (old ? usedPrice(old) : 0);
    if (cost > state.credits) return this.say(`You need ${(cost - state.credits).toLocaleString('en-GB')} cr more`, 'warn');
    state.credits -= cost;
    ship.weapons = Array.from({ length: spec.hardpoints }, (_, i) => (i === slot ? next?.id ?? null : ship.weapons[i] ?? null));
    ship.missiles = Math.min(this.rackSize, ship.missiles + (next?.rack ?? 0));
    this.say(next ? `${next.name} fitted. Space fires lasers, Enter launches missiles.` : `${old!.name} handed in for ${usedPrice(old!).toLocaleString('en-GB')} cr`, 'good');
  }

  get rackSize(): number { return this.sim.fleet.guns.reduce((sum, w) => sum + (w.rack ?? 0), 0); }
  /** Price of filling the missile racks. */
  get rackCost(): number { return (this.rackSize - this.state.ship.missiles) * (weapon('missiles')!.refill ?? 0); }
  rearm(): void {
    const { state } = this, one = weapon('missiles')!.refill!, n = Math.min(this.rackSize - state.ship.missiles, Math.floor(state.credits / one));
    if (!state.docked || n < 1) return;
    state.credits -= n * one;
    state.ship.missiles += n;
    this.say(`${n} missile${n === 1 ? '' : 's'} loaded for ${(n * one).toLocaleString('en-GB')} cr`, 'good');
  }

  /** Credits still to pay for a ship here, after trading in the present one. */
  shipCost(id: string): number { return SPACECRAFT[id].price - tradeIn(this.state.ship); }

  /** Why a ship cannot be bought here and now, or null when it can. */
  shipRefusal(id: string): string | null {
    const { state } = this;
    const spec = SPACECRAFT[id];
    if (id === state.ship.specId) return 'This is your ship';
    if (!state.docked) return 'Dock at a station or port that sells it';
    if (!sellsShip(state.docked, spec)) return 'Not sold here';
    const load = specOf(state.ship).cargo - this.cargoFree;
    if (load > spec.cargo) return `Your ${load} t of cargo would not fit in ${spec.cargo} t`;
    const short = this.shipCost(id) - state.credits;
    return short > 0 ? `You need ${short.toLocaleString('en-GB')} cr more` : null;
  }

  /** Hand in the present ship with its parts and take a new one, fuelled. The cargo is carried over. */
  buyShip(id: string): void {
    const { state } = this;
    if (!SPACECRAFT[id] || this.shipRefusal(id)) return;
    state.credits -= this.shipCost(id);
    Object.assign(state.ship, { specId: id, upgrades: {}, weapons: [], missiles: 0, screen: SPACECRAFT[id].screen, charge: SPACECRAFT[id].power, gunHeat: 0, fuel: 100, hull: 100, heat: 0 });
    this.say(`The ${SPACECRAFT[id].name} is yours. Fly it well.`, 'good');
  }
}
