import { describe, expect, it } from 'vitest';
import { neutralControls } from '../src/core/GameState';
import { parse, serialize } from '../src/core/SaveSystem';
import { Simulation } from '../src/core/Simulation';
import { COMMODITIES, banned } from '../src/data/commodities';
import { STATIONS } from '../src/data/stations';
import { WEAPONS } from '../src/data/weapons';
import { LADDERS, score, standingOf } from '../src/sim/Career';
import { DAY } from '../src/sim/constants';
import { listing } from '../src/sim/Economy';
import { add, distance, length, lookAlong, normalize, perpendicular, scale, sub, vec } from '../src/sim/math';
import { type ActiveMission, type MissionKind, offersAt } from '../src/sim/Missions';
import { specOf } from '../src/sim/Spacecraft';
import { dockingAxis } from '../src/sim/Stations';
import { YOU, makeCraft, sailingPosition, sailingsAt } from '../src/sim/Traffic';

const run = (sim: Simulation, seconds: number, each: () => boolean | void = () => false) => {
  for (let i = 0; i < seconds * 60; i++) { if (each()) return true; sim.tick(); }
  return false;
};
/** Outside a station, at rest. */
const at = (id: string, out = 5): Simulation => {
  const sim = new Simulation(), side = perpendicular(dockingAxis(sim.system.get(id)));
  Object.assign(sim.state.ship, { refId: id, position: scale(side, out), velocity: vec(), attitude: lookAlong(scale(side, -1)) });
  return sim;
};
/** In empty space between Earth and Mars. */
const deep = (): Simulation => {
  const sim = new Simulation(), away = normalize(vec(1, 0.4, 0.2));
  Object.assign(sim.state.ship, { refId: 'sun', position: add(sim.eph.position.earth, scale(away, 60_000)), velocity: vec(), attitude: lookAlong(vec(1, 0, 0)) });
  return sim;
};
const face = (sim: Simulation, id: string) => { const c = sim.fleet.find(id); if (c) sim.state.ship.attitude = lookAlong(normalize(sub(c.ship.position, sim.state.ship.position))); };
const pirate = (sim: Simulation, gap = 2, more = {}) => {
  const c = makeCraft('r.test', 'pirate', 'swallow', { mood: 'attack', prey: YOU, bounty: 500, ...more });
  Object.assign(c.ship, { refId: sim.state.ship.refId, position: add(sim.state.ship.position, vec(gap, 0, 0)), velocity: { ...sim.state.ship.velocity } });
  sim.state.craft.push(c);
  return c;
};
const arm = (sim: Simulation, ...weapons: string[]) => { sim.state.ship.weapons = weapons; sim.state.ship.missiles = weapons.includes('missiles') ? 4 : 0; };

describe('the timetable', () => {
  it.each(STATIONS.map((s) => s.body.id))('keeps ships moving smoothly and clear of %s', (id) => {
    const sim = new Simulation(), place = sim.system.get(id), port = place.kind === 'port', axis = port ? vec(0, 1, 0) : dockingAxis(place);
    const ports = STATIONS.map((s) => s.body.id);
    let seen = 0, looks = 0;
    for (let t = sim.state.time; t < sim.state.time + 6000; t += 20) {
      const now = sailingsAt(place, t, ports), soon = sailingsAt(place, t + 0.1, ports);
      looks++;
      now.forEach((s, i) => {
        const a = sailingPosition(s, place, axis, false);
        if (!a) return;
        if (s.kind === 'trader') seen++;
        if (!port) expect(length(a), `${s.id} in the wheel`).toBeGreaterThan(0.34);
        else expect(a.y).toBeGreaterThanOrEqual(0);
        const b = soon[i].id === s.id ? sailingPosition(soon[i], place, axis, false) : null;
        if (b) expect(distance(a, b)).toBeLessThan(0.08);
      });
    }
    // There is nearly always someone about.
    expect(seen / looks).toBeGreaterThan(port ? 0.8 : 1.8);
  });

  it('shows them to a pilot near a station, and to nobody in the dark', () => {
    const sim = at('meridian');
    run(sim, 1);
    const all = sim.fleet.all;
    expect(all.filter((c) => c.kind === 'patrol')).toHaveLength(2);
    expect(all.filter((c) => c.kind === 'trader').length).toBeGreaterThan(0);
    for (const c of all) expect(c.ship.refId).toBe('meridian');
    const far = deep();
    run(far, 1);
    expect(far.fleet.all).toHaveLength(0);
  });

  it('comes and goes over a day without piling up', () => {
    const sim = at('tharsis');
    for (let i = 0; i < 60; i++) { sim.state.time += 900; sim.eph = sim.system.ephemeris(sim.state.time); sim.tick(); expect(sim.fleet.all.length).toBeLessThan(8); }
    expect(sim.state.craft).toHaveLength(0);
  });
});

describe('weapons', () => {
  it('needs something on the mounts to fire', () => {
    const sim = deep();
    pirate(sim);
    sim.input = { ...neutralControls(), fire: true };
    run(sim, 1);
    expect(sim.fleet.shots.filter((s) => s.by === YOU)).toHaveLength(0);
    expect(sim.events.some((e) => /No weapons/.test(e.text))).toBe(true);
  });

  it.each(['pulse', 'pulse-gimbal', 'beam', 'beam-gimbal'])('%s destroys a pirate and brings the bounty', (id) => {
    const sim = deep(), c = pirate(sim, 2);
    arm(sim, id);
    sim.state.contact = c.id;
    sim.input = { ...neutralControls(), fire: true };
    const credits = sim.state.credits;
    expect(run(sim, 60, () => { face(sim, c.id); return !sim.state.craft.some((o) => o.id === c.id); })).toBe(true);
    expect(sim.state.credits).toBe(credits + 500);
    expect(sim.state.career.kills).toBe(1);
    expect(score(sim.state, 'combat')).toBeGreaterThan(0);
  });

  it('overheats when the trigger is held, and works again once cool', () => {
    const sim = deep();
    arm(sim, 'beam');
    sim.state.ship.upgrades = { power: 2 };
    sim.state.ship.charge = 200;
    sim.input = { ...neutralControls(), fire: true };
    expect(run(sim, 20, () => sim.fleet.jammed)).toBe(true);
    sim.input = neutralControls();
    expect(run(sim, 10, () => !sim.fleet.jammed)).toBe(true);
  });

  it('runs out of charge before it runs out of patience', () => {
    const sim = deep();
    arm(sim, 'beam', 'beam');
    sim.state.ship.specId = 'packhorse';
    sim.input = { ...neutralControls(), fire: true };
    run(sim, 4);
    expect(sim.state.ship.charge).toBeLessThan(60);
    sim.input = neutralControls();
    run(sim, 12);
    expect(sim.state.ship.charge).toBeCloseTo(specOf(sim.state.ship).power);
  });

  it('sends missiles that find a picked ship', () => {
    const sim = deep(), c = pirate(sim, 6);
    arm(sim, 'missiles');
    c.ship.screen = 0;
    sim.state.contact = c.id;
    face(sim, c.id);
    sim.fleet.launch(); sim.fleet.launch();
    expect(sim.state.ship.missiles).toBe(2);
    expect(run(sim, 20, () => !sim.state.craft.some((o) => o.id === c.id))).toBe(true);
  });

  it('is bought, handed in and refilled at a yard', () => {
    const sim = new Simulation();
    Object.assign(sim.state, { docked: 'meridian', credits: 20_000 });
    sim.state.ship.refId = 'meridian';
    sim.trade.mount(0, 'pulse');
    expect(sim.state.ship.weapons).toEqual(['pulse']);
    expect(sim.state.credits).toBe(20_000 - 1900);
    sim.trade.mount(1, 'pulse');
    expect(sim.state.ship.weapons).toHaveLength(1);
    sim.trade.mount(0, 'missiles');
    expect(sim.state.ship.missiles).toBe(4);
    sim.state.ship.missiles = 1;
    sim.trade.rearm();
    expect(sim.state.ship.missiles).toBe(4);
    sim.trade.mount(0, null);
    expect(sim.state.ship.missiles).toBe(0);
    for (const w of WEAPONS) expect(w.note.length).toBeGreaterThan(20);
  });
});

describe('shields', () => {
  it('take fire before the hull does, and charge again after a rest', () => {
    const sim = deep();
    sim.state.ship.upgrades = { screen: 1 };
    sim.state.ship.screen = 60;
    sim.fleet.hurt(40, 'x');
    expect(sim.state.ship.screen).toBe(20);
    expect(sim.state.ship.hull).toBe(100);
    sim.fleet.hurt(40, 'x');
    expect(sim.state.ship.hull).toBe(80);
    run(sim, 4);
    expect(sim.state.ship.screen).toBe(0);
    run(sim, 30);
    expect(sim.state.ship.screen).toBe(60);
  });
});

describe('pirates', () => {
  const laden = () => { const sim = deep(); sim.state.cargo = { food: { tonnes: 10, cost: 400 }, rare: { tonnes: 6, cost: 3000 } }; return sim; };

  it('name a price and leave when it is paid', () => {
    const sim = laden();
    sim.fleet.ambush();
    expect(sim.fleet.demand!.tonnes).toBe(6);
    run(sim, 5);
    expect(sim.state.ship.hull).toBe(100);
    expect(sim.fleet.hail()).toBe(true);
    expect(sim.state.cargo.rare).toBeUndefined();
    expect(run(sim, 120, () => !sim.state.craft.length)).toBe(true);
    expect(sim.state.ship.hull).toBe(100);
  });

  it('attack when it is not, and can win against a ship that does nothing', () => {
    const sim = laden();
    sim.fleet.ambush();
    expect(run(sim, 34)).toBe(false);
    expect(sim.state.craft.some((c) => c.mood === 'attack')).toBe(true);
    const lost = sim.state.career.shipsLost;
    // It takes them a while, so there is time to do something about it.
    expect(run(sim, 25, () => sim.state.career.shipsLost > lost)).toBe(false);
    expect(run(sim, 400, () => sim.state.career.shipsLost > lost)).toBe(true);
    expect(sim.state.craft).toHaveLength(0);
    expect(sim.state.cargo).toEqual({});
  });

  it('can be outrun with boost', () => {
    const sim = laden();
    sim.fleet.ambush();
    sim.input = { ...neutralControls(), thrust: 1, boost: true };
    expect(run(sim, 150, () => !sim.state.craft.length)).toBe(true);
    expect(sim.state.career.shipsLost).toBe(0);
    expect(sim.state.ship.hull).toBeGreaterThan(40);
  });

  it('bring the police near a station', () => {
    const sim = at('meridian', 8);
    pirate(sim, 12);
    expect(run(sim, 20, () => sim.state.craft.some((c) => c.kind === 'patrol' && c.prey === 'r.test'))).toBe(true);
    expect(run(sim, 240, () => !sim.state.craft.some((c) => c.kind === 'pirate'))).toBe(true);
    expect(sim.state.career.shipsLost).toBe(0);
    // The patrol goes back to its rounds.
    run(sim, 5);
    expect(sim.state.craft.filter((c) => c.kind === 'patrol')).toHaveLength(0);
    expect(sim.state.career.kills).toBe(0);
  });

  describe('on the way to Galileo', () => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    const trip = (pirates: boolean, dockings: number, seed: number) => {
      const sim = new Simulation(), { state } = sim;
      sim.fleet.pirates = pirates;
      state.career.dockings = dockings;
      state.time += seed * 7200;
      sim.load(state);
      state.cargo = { rare: { tonnes: 18, cost: 9000 } };
      sim.setTarget('galileo');
      sim.toggleAutopilot();
      sim.setWarp(10_000);
      let met = false;
      run(sim, 90, () => { met ||= !!state.craft.length; return met || !state.autopilot; });
      return met;
    };

    it('are met on some trips by those with something to lose', () => {
      const met = seeds.filter((s) => trip(true, 20, s)).length;
      expect(met).toBeGreaterThan(0);
      expect(met).toBeLessThan(8);
    }, 60_000);

    // A trip that is known to go wrong says more than many that might not.
    it('leave a beginner alone, and stay away when switched off', () => {
      const risky = seeds.find((s) => trip(true, 20, s))!;
      expect(trip(true, 1, risky)).toBe(false);
      expect(trip(false, 20, risky)).toBe(false);
    }, 60_000);
  });

  it('hold time at normal speed', () => {
    const sim = deep();
    pirate(sim, 20);
    sim.setWarp(1000);
    sim.tick();
    expect(sim.state.warp.effective).toBe(1);
  });

  it.each(['inspect', 'missile'])('hold time at normal speed: %s', (what) => {
    const sim = deep();
    sim.setWarp(1000);
    sim.tick();
    expect(sim.state.warp.effective).toBeGreaterThan(1);
    const c = pirate(sim, 3, what === 'inspect' ? { mood: 'inspect' } : { mood: 'adrift' });
    if (what === 'inspect') sim.tick();
    else {
      const { position, velocity } = sim.state.ship;
      sim.fleet.missiles.push({ position, velocity, prey: c.id, by: YOU, age: 0, damage: 1 });
      sim.tick();
    }
    expect(sim.state.warp.effective).toBe(1);
  });

  it('are still there after saving and loading', () => {
    const sim = laden();
    sim.fleet.ambush();
    run(sim, 2);
    const again = new Simulation(parse(serialize(sim.state))!);
    expect(again.state.craft).toHaveLength(sim.state.craft.length);
    run(again, 2);
    expect(again.state.craft.length).toBeGreaterThan(0);
  });
});

describe('help on the way', () => {
  it('saves a trader from a pirate for a reward', () => {
    const sim = deep();
    arm(sim, 'pulse-gimbal');
    sim.fleet.distress(false);
    const rogue = sim.state.craft.find((c) => c.kind === 'pirate')!, trader = sim.state.craft.find((c) => c.kind === 'trader')!;
    // The trader holds out long enough to be reached.
    run(sim, 60);
    expect(sim.fleet.find(trader.id)).not.toBeNull();
    const { credits } = sim.state;
    sim.fleet.harm(rogue, 500, YOU);
    expect(sim.state.credits).toBe(credits + rogue.bounty + 600);
  });

  it('gives fuel to a stranded one, flown to with cruise', () => {
    const sim = deep();
    sim.fleet.distress(true);
    const c = sim.fleet.contact!;
    face(sim, c.id);
    sim.toggleCruise();
    expect(run(sim, 200, () => sim.fleet.offer !== null)).toBe(true);
    const { fuel } = sim.state.ship, { credits } = sim.state;
    expect(sim.fleet.hail()).toBe(true);
    expect(sim.state.ship.fuel).toBeCloseTo(fuel - 10);
    expect(sim.state.credits).toBeGreaterThan(credits);
  });

  it('takes canisters on board', () => {
    const sim = deep(), c = pirate(sim, 0.4, { cargo: { good: 'rare', tonnes: 30 } });
    sim.fleet.harm(c, 500, YOU);
    const pod = sim.state.craft.find((o) => o.kind === 'pod')!;
    sim.state.contact = pod.id;
    expect(run(sim, 60, () => { face(sim, pod.id); sim.state.cruise = true; const g = sim.fleet.find(pod.id); if (g && sim.fleet.gap(g) < 0.5) { sim.state.cruise = false; sim.input.thrust = length(sim.state.ship.velocity) < 0.08 ? 1 : 0; } return !g; })).toBe(true);
    expect(sim.state.cargo.rare.tonnes).toBeGreaterThan(0);
  });
});

describe('the law', () => {
  it('bans some goods in most places, and pays more for them there', () => {
    const secret = COMMODITIES.filter((c) => c.legalAt);
    expect(secret.length).toBeGreaterThan(1);
    for (const c of secret) for (const s of STATIONS) {
      const l = listing({}, s.body.id, c.id, 1e9);
      if (banned(c.id, s.body.id)) { expect(l.stock).toBe(0); expect(l.demand).toBeGreaterThan(0); }
    }
    const mean = (ids: string[], id: string) => ids.reduce((sum, s) => sum + listing({}, s, id, 1e9).sell, 0) / ids.length;
    for (const c of secret) expect(mean(STATIONS.map((s) => s.body.id).filter((s) => banned(c.id, s)), c.id)).toBeGreaterThan(mean(c.legalAt!, c.id) * 1.4);
  });

  it('finds contraband when it looks, and fines for it', () => {
    const sim = at('meridian', 6);
    sim.state.cargo = { stims: { tonnes: 4, cost: 4000 }, food: { tonnes: 3, cost: 100 } };
    for (let i = 0; i < 12 && !sim.fleet.inspected; i++) { sim.state.career.dockings++; sim.state.clearance = 'meridian'; sim.tick(); }
    expect(sim.fleet.inspected).not.toBeNull();
    expect(run(sim, 90, () => !sim.fleet.inspected)).toBe(true);
    expect(sim.state.cargo.stims).toBeUndefined();
    expect(sim.state.cargo.food.tonnes).toBe(3);
    expect(sim.state.law.fine).toBeGreaterThan(1500);
    Object.assign(sim.state, { docked: 'meridian', credits: 9000 });
    sim.fleet.pay();
    expect(sim.state.law.fine).toBe(0);
    expect(sim.state.credits).toBeLessThan(9000);
  });

  it('turns unpaid fines into a hunt', () => {
    const sim = at('meridian', 6);
    sim.state.law = { fine: 700, since: sim.state.time - 6 * DAY, wanted: 0 };
    run(sim, 30);
    expect(sim.state.law).toMatchObject({ fine: 0, wanted: 700 });
    expect(sim.fleet.hostiles.some((c) => c.kind === 'patrol')).toBe(true);
  });

  it('forgives a stray shot, but not a massacre', () => {
    const sim = at('meridian', 5);
    run(sim, 1);
    const c = sim.fleet.all.find((o) => o.kind === 'trader')!;
    sim.fleet.harm(c, 5, YOU);
    expect(c.ship.hull).toBe(100);
    expect(sim.state.law.fine).toBe(0);
    for (let i = 0; i < 60; i++) sim.fleet.harm(c, 10, YOU);
    expect(sim.fleet.find(c.id)).toBeNull();
    expect(sim.state.law.wanted).toBeGreaterThan(4000);
    run(sim, 1);
    // It does not come back on the timetable either.
    expect(sim.fleet.find(c.id)).toBeNull();
  });
});

describe('jobs with others in them', () => {
  const offer = (kind: MissionKind, fits: (m: ReturnType<typeof offersAt>[number]) => boolean = () => true): [Simulation, ActiveMission] => {
    const sim = new Simulation();
    for (let day = 0; day < 200; day++) for (const s of STATIONS) {
      const m = offersAt(sim.system, s.body.id, sim.state.time + day * DAY).find((o) => o.kind === kind && fits(o));
      if (!m) continue;
      const active: ActiveMission = { ...m, accepted: sim.state.time, deadline: sim.state.time + m.allowance, progress: 0 };
      sim.state.missions.active = [active];
      return [sim, active];
    }
    throw new Error(`no ${kind}`);
  };
  const arrive = (sim: Simulation, id: string) => {
    const b = sim.system.get(id), side = vec(1, 0, 0);
    Object.assign(sim.state.ship, { refId: id, position: scale(side, b.kind === 'station' ? 4 : b.standoff), velocity: vec(), attitude: lookAlong(vec(0, 0, 1)) });
    sim.tick();
  };

  it('pays for a wanted pirate as soon as it is gone', () => {
    const [sim, m] = offer('bounty');
    arrive(sim, m.stops[0]);
    const c = sim.fleet.contact!;
    expect(c.name).toBe(m.quarry!.name);
    const { credits } = sim.state;
    sim.fleet.harm(c, 5000, YOU);
    expect(sim.state.missions.active).toHaveLength(0);
    expect(sim.state.credits).toBe(credits + c.bounty + m.reward);
  });

  it('finds a wreck, and takes the survivors back', () => {
    const [sim, m] = offer('rescue', (o) => o.quarry!.tough === 0);
    arrive(sim, m.stops[0]);
    const c = sim.fleet.contact!;
    expect(c.kind).toBe('wreck');
    face(sim, c.id);
    sim.toggleCruise();
    expect(run(sim, 300, () => sim.fleet.offer !== null)).toBe(true);
    sim.fleet.hail();
    expect(sim.state.missions.active[0].progress).toBe(1);
    sim.jobs.settle(m.to);
    expect(sim.state.missions.completed).toBe(1);
  });

  it('sees a freighter in, with the pirates out of the way', () => {
    const [sim, m] = offer('escort');
    arrive(sim, m.to);
    for (const c of sim.state.craft.filter((o) => o.kind === 'pirate')) sim.fleet.harm(c, 5000, YOU);
    expect(sim.state.missions.active).toHaveLength(1);
    expect(run(sim, 200, () => !sim.state.missions.active.length)).toBe(true);
    expect(sim.state.missions.completed).toBe(1);
  });

  it('gives a lone freighter a fair chance', () => {
    const [sim, m] = offer('escort');
    arrive(sim, m.to);
    run(sim, 45);
    expect(sim.state.missions.active, 'the freighter should last long enough to be helped').toHaveLength(1);
  });
});

it('counts fights on a ladder of their own', () => {
  expect(Object.keys(LADDERS)).toEqual(['trade', 'explorer', 'miner', 'combat']);
  expect(standingOf('combat', 0).title).toBe('Peaceful');
  expect(standingOf('combat', 4000).title).toBe('Elite');
});
