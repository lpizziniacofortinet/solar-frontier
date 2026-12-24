import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../src/core/SaveSystem';
import { START_TIME, Simulation } from '../src/core/Simulation';
import { COMMODITIES, banned } from '../src/data/commodities';
import { STATIONS } from '../src/data/stations';
import { DAY } from '../src/sim/constants';
import { listing, market, quote, recordTrade } from '../src/sim/Economy';
import { cargoTonnes, held } from '../src/sim/Inventory';
import { length, scale, vec } from '../src/sim/math';
import { dockingAxis } from '../src/sim/Stations';

const ids = STATIONS.map((s) => s.body.id);

const run = (sim: Simulation, seconds: number, until: () => boolean) => {
  for (let i = 0; i < seconds * 60; i++) { if (until()) return; sim.tick(); }
  throw new Error('timed out');
};
const place = (sim: Simulation, id: string, position = vec(2.5, 0, 0)) => {
  Object.assign(sim.state.ship, { refId: id, position, velocity: vec() });
};
const dock = (sim: Simulation, id: string, position?: ReturnType<typeof vec>) => {
  place(sim, id, position);
  sim.useComputer();
  run(sim, 90, () => sim.state.docked === id);
};
const travel = (sim: Simulation, id: string) => {
  sim.setTarget(id);
  sim.toggleAutopilot();
  sim.setWarp(10_000);
  run(sim, 300, () => !sim.state.autopilot && !sim.state.docking);
  sim.useComputer();
  run(sim, 90, () => sim.state.docked === id);
};

describe('economy', () => {
  it('has complete data and sane prices for ten years', () => {
    expect(COMMODITIES).toHaveLength(12);
    for (const s of STATIONS) expect(Object.keys(s.needs).sort()).toEqual(COMMODITIES.map((c) => c.id).sort());
    for (const s of ids) for (let d = 0; d < 3650; d += 13) for (const l of market({}, s, START_TIME + d * DAY)) {
      expect(l.level).toBeGreaterThan(0.3);
      // Goods that are banned at a place cost far more there.
      expect(l.level).toBeLessThan(banned(l.id, s) ? 3 : 2);
      expect(l.sell).toBeLessThan(l.buy);
      expect(l.stock).toBeGreaterThanOrEqual(0);
    }
  });

  it('differs between stations and changes over time', () => {
    const at = (s: string, d: number) => listing({}, s, 'food', START_TIME + d * DAY).buy;
    expect(at('huygens', 0)).toBeGreaterThan(at('meridian', 0) * 1.5);
    expect(Math.abs(at('tharsis', 0) / at('tharsis', 8) - 1)).toBeGreaterThan(0.005);
  });

  it('never pays for buying and selling straight back', () => {
    for (const s of ids) for (const c of COMMODITIES) {
      const m = {};
      const cost = quote(m, s, c.id, START_TIME, 20, 'buy');
      recordTrade(m, s, c.id, START_TIME, -20);
      expect(quote(m, s, c.id, START_TIME, 20, 'sell')).toBeLessThan(cost);
    }
  });

  it('splitting a trade gains nothing', () => {
    const m = {};
    const whole = quote(m, 'meridian', 'rare', START_TIME, 10, 'sell');
    let parts = 0;
    for (let i = 0; i < 10; i++) { parts += quote(m, 'meridian', 'rare', START_TIME, 1, 'sell'); recordTrade(m, 'meridian', 'rare', START_TIME, 1); }
    expect(parts).toBeLessThanOrEqual(whole);
  });

  it('moves prices against the trader, then recovers', () => {
    const m = {};
    const before = listing(m, 'meridian', 'electronics', START_TIME);
    recordTrade(m, 'meridian', 'electronics', START_TIME, -20);
    const after = listing(m, 'meridian', 'electronics', START_TIME);
    expect(after.buy).toBeGreaterThan(before.buy * 1.1);
    expect(after.stock).toBe(before.stock - 20);
    const later = START_TIME + 40 * DAY;
    expect(listing(m, 'meridian', 'electronics', later).buy).toBeCloseTo(listing({}, 'meridian', 'electronics', later).buy, 1);
  });
});

describe('docking', () => {
  it.each(STATIONS.filter((s) => s.body.kind === 'station').map((s) => s.body.id))('berths at %s from any side and launches again', (id) => {
    const axis = dockingAxis(new Simulation().system.get(id));
    for (const from of [vec(2.5, 0, 0), vec(0, 0, -6), scale(axis, 2.5), scale(axis, -2.5), scale(axis, -9), vec(-3, 4, 5)]) {
      const sim = new Simulation();
      place(sim, id, from);
      sim.useComputer();
      let nearest = Infinity;
      run(sim, 90, () => {
        if (sim.state.docking?.phase === 'gate') nearest = Math.min(nearest, length(sim.state.ship.position));
        return sim.state.docked === id;
      });
      expect(nearest).toBeGreaterThan(0.45);
      expect(length(sim.state.ship.velocity)).toBe(0);
      sim.dockOrLaunch();
      run(sim, 40, () => !sim.state.docking && length(sim.state.ship.velocity) === 0);
      expect(length(sim.state.ship.position)).toBeGreaterThan(1);
      expect(sim.state.ship.hull).toBe(100);
    }
  });

  it('refuses when far away or too fast, and can be cancelled', () => {
    const sim = new Simulation();
    sim.dockOrLaunch();
    expect(sim.state.docking).toBeNull();
    place(sim, 'meridian');
    sim.state.ship.velocity = vec(0, 1, 0);
    sim.dockOrLaunch();
    expect(sim.state.docking).toBeNull();
    sim.state.ship.velocity = vec();
    sim.useComputer();
    expect(sim.state.docking).not.toBeNull();
    sim.input.thrust = 1;
    sim.tick();
    expect(sim.state.docking).toBeNull();
  });

  it('stays berthed while time runs fast', () => {
    const sim = new Simulation();
    dock(sim, 'tharsis');
    const p = { ...sim.state.ship.position };
    sim.setWarp(100_000);
    for (let i = 0; i < 600; i++) sim.tick();
    expect(sim.state.docked).toBe('tharsis');
    expect(sim.state.ship.position).toEqual(p);
    expect(sim.state.ship.refId).toBe('tharsis');
  });
});

describe('trading', () => {
  it('keeps credits, cargo and profit straight', () => {
    const sim = new Simulation();
    dock(sim, 'meridian');
    sim.trade.buy('food', 999);
    const { state } = sim;
    expect(cargoTonnes(state.cargo)).toBeLessThanOrEqual(20);
    expect(state.credits).toBeGreaterThanOrEqual(0);
    const paid = 1000 - state.credits;
    expect(state.cargo.food.cost).toBe(paid);
    const n = held(state.cargo, 'food');
    sim.trade.sell('food', n);
    expect(state.cargo).toEqual({});
    expect(state.ledger.profit).toBe(state.credits - 1000);
    expect(state.ledger.profit).toBeLessThan(0);
    sim.trade.sell('food', 5); sim.trade.buy('food', -3); sim.trade.buy('food', NaN);
    expect(state.cargo).toEqual({});
  });

  it('does nothing away from a station', () => {
    const sim = new Simulation();
    sim.trade.buy('food', 5);
    sim.trade.service('fuel');
    expect(sim.state.credits).toBe(1000);
  });

  it('sells fuel and repairs, in part when money is short', () => {
    const sim = new Simulation();
    dock(sim, 'meridian');
    sim.state.ship.fuel = 50; sim.state.ship.hull = 90;
    sim.trade.service('hull');
    expect(sim.state.ship.hull).toBe(100);
    sim.state.credits = 50;
    sim.trade.service('fuel');
    expect(sim.state.credits).toBe(0);
    expect(sim.state.ship.fuel).toBeGreaterThan(51);
    expect(sim.state.ship.fuel).toBeLessThan(60);
  });

  it('carries food from Earth to Mars and rare metals back at a profit, after fuel', () => {
    const sim = new Simulation();
    travel(sim, 'meridian');
    sim.trade.buy('food', 20);
    travel(sim, 'tharsis');
    sim.trade.sell('food', 20);
    expect(sim.state.guide.sold).toBe(true);
    sim.trade.buy('rare', 20);
    travel(sim, 'meridian');
    sim.trade.sell('rare', 20);
    sim.trade.service('fuel');
    console.log('round trip credits', sim.state.credits);
    expect(sim.state.credits).toBeGreaterThan(1300);
    expect(sim.state.credits).toBeLessThan(5000);
    expect(sim.state.ship.hull).toBe(100);
  });
});

describe('saves', () => {
  it('loads a Phase 1 save with a starting purse and empty hold', () => {
    const { docking, docked, credits, cargo, market: m, ledger, ...old } = new Simulation().state;
    void [docking, docked, credits, cargo, m, ledger];
    const { docked: d, bought, sold, ...guide } = old.guide;
    void [d, bought, sold];
    const back = parse(JSON.stringify({ version: 1, state: { ...old, guide } }))!;
    expect(back.credits).toBe(1000);
    expect(back.cargo).toEqual({});
    expect(back.guide.docked).toBe(false);
    const sim = new Simulation(back);
    dock(sim, 'meridian');
    sim.trade.buy('water', 3);
    expect(parse(serialize(sim.state))).toEqual(sim.state);
  });
});
