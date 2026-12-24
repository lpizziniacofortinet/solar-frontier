import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core/Simulation';
import { serialize } from '../src/core/SaveSystem';
import { radioTall, radioWide } from '../src/cockpit/RadioScreen';
import { Painter } from '../src/cockpit/CockpitScreens';
import { ALIENS, FACES, LINES, type Topic } from '../src/data/voices';
import { load } from '../src/sim/Inventory';
import { add, lookAlong, normalize, scale, vec } from '../src/sim/math';
import { YOU, makeCraft } from '../src/sim/Traffic';

const run = (sim: Simulation, seconds: number, each: () => boolean | void = () => false) => {
  for (let i = 0; i < seconds * 60; i++) { if (each()) return true; sim.tick(); }
  return false;
};
const deep = (): Simulation => {
  const sim = new Simulation(), away = normalize(vec(1, 0.4, 0.2));
  Object.assign(sim.state.ship, { refId: 'sun', position: add(sim.eph.position.earth, scale(away, 60_000)), velocity: vec(), attitude: lookAlong(vec(1, 0, 0)) });
  return sim;
};
const laden = () => { const sim = deep(); load(sim.state.cargo, 'rare', 16, 0); return sim; };
const trader = (sim: Simulation) => {
  const c = makeCraft('t.test', 'trader', 'packhorse', { mood: 'adrift', from: 'meridian', to: 'tharsis', cargo: { good: 'food', tonnes: 5 } });
  Object.assign(c.ship, { refId: 'sun', position: add(sim.state.ship.position, vec(3, 0, 0)) });
  sim.state.craft.push(c);
  sim.fleet.pick(c.id);
  return c;
};
/** Wait until the other side has finished, and return all they said. */
const listen = (sim: Simulation, seconds = 40): string[] => {
  const said: string[] = [];
  run(sim, seconds, () => {
    const { now } = sim.radio;
    if (now && !now.talking && !now.mine && now.text && said[said.length - 1] !== now.text) said.push(now.text);
    return !sim.radio.busy || !!now?.replies.length;
  });
  return said;
};

describe('the radio', () => {
  it('has a picture for every kind of speaker', () => {
    const files = Object.keys(import.meta.glob('../src/assets/faces/*.webp'));
    const used = [...Object.values(FACES).flat(), ...Object.values(ALIENS).flat().map((a) => a.face)];
    for (const face of used) expect(files).toContain(`../src/assets/faces/${face}.webp`);
    expect(new Set(used).size).toBe(files.length);
  });

  it('has aliens at other stars, and none at home', () => {
    const faces = (star: string) => {
      const sim = new Simulation(), met = new Set<string>();
      if (star !== 'sol') sim.travel(star);
      for (let i = 0; i < 60; i++) for (const kind of ['pirate', 'trader'] as const) {
        sim.radio.clear();
        sim.radio.craft(makeCraft(`t.${i}`, kind, 'swallow', { mood: 'attack' }), 'shaken');
        met.add(sim.radio.now!.from.face);
      }
      return met;
    };
    const strange = Object.values(ALIENS).flat().map((a) => a.face), home = faces('sol'), away = faces('alpha-centauri');
    expect(strange.filter((f) => home.has(f))).toEqual([]);
    expect(strange.filter((f) => away.has(f))).toEqual(strange);
    for (const f of [...FACES.pirate, ...FACES.pilot]) { expect(home).toContain(f); expect(away).toContain(f); }
  });

  it('shows no words before the channel is open', () => {
    const sim = deep();
    trader(sim);
    sim.radio.hail();
    let quiet = 0, last = 0;
    run(sim, 20, () => {
      const { now } = sim.radio;
      if (!now || now.mine) return false;
      if (!now.text) { quiet++; expect(last).toBe(0); return false; }
      expect(now.text.length).toBeGreaterThanOrEqual(last);
      last = now.text.length;
      return !now.talking;
    });
    expect(quiet).toBeGreaterThan(20);
    expect(last).toBeGreaterThan(5);
  });

  it('keeps every line within its screens', () => {
    const facts: Record<string, string> = { ship: 'Pathfinder', place: 'Conamara Ice Base', other: 'Distant Ferryman', load: 'scientific equipment', good: 'scientific equipment', cheap: 'industrial materials', dear: 'scientific equipment', to: 'Conamara Ice Base',
      from: 'Conamara Ice Base', source: 'Woomera Spaceport', price: '12,345', cost: '12,345', pay: '12,345', fine: '12,345', tonnes: '36', time: '47 hours', star: 'Epsilon Eridani', power: 'Free Stations League', quarry: 'Grinning Magpie', dock: 'dock' };
    const from = { name: 'Achterberg', post: 'Conamara Ice Base control', role: 'tower' as const, face: 'tower-a' }, hands = { answer: () => {}, skip: () => {} };
    const asks = new Set<Topic>(['demand', 'hail', 'police', 'tower', 'tip']);
    for (const [topic, ways] of Object.entries(LINES)) for (const line of ways.flat()) {
      const text = line.replace(/^(tower|pilot):/, '').replace(/\{(\w+)\}/g, (_, k: string) => { expect(facts[k], `${topic}: ${k}`).toBeDefined(); return facts[k]; });
      const replies = asks.has(topic as Topic) ? ['Go to Conamara Ice Base', 'Good to know.'] : [];
      for (const [draw, foot, first] of [[radioWide, replies.length ? 200 : 284, 90], [radioTall, replies.length ? 560 : 632, 385]] as const) {
        const p = new Painter(null);
        draw(p, { from, text, talking: false, mine: false, replies, patience: 1 }, 1, hands);
        const last = Math.max(...p.ops.filter((o) => o[0] === 'text' && text.includes(String(o[3])) && Number(o[2]) > first).map((o) => Number(o[2])));
        expect(last, `${topic}: ${text}`).toBeLessThan(foot);
      }
    }
  });

  it('answers a call for clearance, and greets the ship in dock', () => {
    const sim = new Simulation();
    Object.assign(sim.state.ship, { refId: 'meridian', position: vec(5, 0, 0), velocity: vec() });
    sim.dockOrLaunch();
    expect(sim.radio.now!.from.post).toBe('Meridian Station control');
    expect(listen(sim).join()).toMatch(/Wayfarer/);
    sim.dockOrLaunch();
    expect(run(sim, 200, () => !!sim.state.docked)).toBe(true);
    expect(sim.radio.now!.from.role).toBe('docker');
    expect(listen(sim).join()).not.toMatch(/\.\.\.|\{/);
    // The same person works there next time.
    const name = sim.radio.now?.from.name;
    if (name) { sim.radio.clear(); sim.radio.docked('meridian', false); expect(sim.radio.now!.from.name).toBe(name); }
  });

  it('says that a mission is accepted, and at the end what was credited', () => {
    const sim = new Simulation();
    Object.assign(sim.state, { docked: 'meridian', reputation: 100 });
    for (const kind of ['delivery', 'survey'] as const) {
      const offer = sim.jobs.offers().find((o) => o.kind === kind && !sim.jobs.refusal(o))!;
      sim.jobs.accept(offer.id);
      const m = sim.state.missions.active.find((a) => a.id === offer.id)!, pay = m.reward.toLocaleString('en-GB'), giver = sim.radio.now!.from;
      const brief = listen(sim).join(' ');
      expect(brief).toMatch(/mission accepted/i);
      expect(brief).toContain(pay);
      const before = sim.state.credits;
      // The greeting on docking must not drown it.
      sim.radio.docked('meridian', false);
      sim.jobs.end(m, true);
      expect(sim.state.credits).toBe(before + m.reward);
      expect(sim.radio.now!.from.role).toBe(giver.role);
      const end = listen(sim).join(' ');
      expect(end).toMatch(/mission complete/i);
      expect(end).toContain(`${pay} credits`);
      run(sim, 20);
    }
  });

  it('lets the pilot ask a ship for a tip, and set course for it', () => {
    const sim = deep(), c = trader(sim);
    c.mood = 'leave';
    sim.radio.hail();
    expect(listen(sim)).toHaveLength(1);
    expect(sim.radio.now!.replies).toHaveLength(2);
    expect(sim.radio.answer(0)).toBe(true);
    expect(sim.radio.now!.mine).toBe(true);
    const [tip] = listen(sim);
    const place = sim.radio.now!.replies[0].replace('Go to ', '');
    expect(tip).toContain(place);
    sim.radio.answer(0);
    expect(sim.system.get(sim.state.targetId!).name).toBe(place);
    run(sim, 4);
    expect(sim.radio.busy).toBe(false);
  });

  it('lets a demand be paid by its answer or by the key', () => {
    for (const byKey of [true, false]) {
      const sim = laden();
      sim.fleet.ambush();
      listen(sim);
      expect(sim.radio.now!.replies).toHaveLength(2);
      if (byKey) sim.fleet.hail(); else sim.radio.answer(0);
      expect(sim.fleet.demand).toBeNull();
      expect(sim.state.cargo.rare.tonnes).toBeLessThan(16);
      expect(sim.state.craft.every((c) => c.mood === 'leave')).toBe(true);
      expect(listen(sim)).toHaveLength(1);
    }
  });

  it('lets a pilot bluff, with either outcome', () => {
    const ends = new Set<boolean>();
    for (let i = 0; i < 30 && ends.size < 2; i++) {
      const sim = laden();
      sim.state.time += i * 977;
      for (let k = 0; k < i; k++) (sim.fleet as unknown as { chance: () => number }).chance();
      sim.fleet.ambush();
      listen(sim);
      expect(sim.radio.answer(1)).toBe(true);
      expect(sim.fleet.demand).toBeNull();
      expect(sim.state.cargo.rare.tonnes).toBe(16);
      const fight = sim.fleet.hostiles.length > 0;
      expect(sim.state.craft.every((c) => c.mood === (fight ? 'attack' : 'leave'))).toBe(true);
      ends.add(fight);
    }
    expect(ends.size).toBe(2);
  });

  it('lets danger cut in, and drops whoever is gone', () => {
    const sim = laden(), c = trader(sim);
    sim.radio.hail();
    sim.fleet.ambush();
    expect(sim.radio.now!.from.role).toBe('pirate');
    sim.radio.clear();
    sim.radio.hail();
    if (sim.radio.now) expect(sim.radio.now.from.role).toBe('pirate');
    sim.radio.clear();
    sim.fleet.pick(c.id);
    sim.radio.hail();
    expect(sim.radio.busy).toBe(true);
    sim.fleet.harm(c, 500, 'r.x');
    expect(sim.radio.busy).toBe(false);
  });

  it('stays silent when it is off, and is not part of a save', () => {
    const sim = laden();
    sim.radio.on = false;
    sim.fleet.ambush();
    expect(sim.radio.now).toBeNull();
    // The key still works.
    expect(sim.fleet.hail()).toBe(true);
    expect(serialize(sim.state)).not.toContain('tonnes and');
  });

  it('picks up talk between a station and its traffic, and never for long', () => {
    const sim = new Simulation(), heard = new Set<string>();
    Object.assign(sim.state.ship, { refId: 'meridian', position: vec(8, 0, 0), velocity: vec() });
    let talk = 0, ticks = 0;
    run(sim, 900, () => { ticks++; if (sim.radio.now) { talk++; heard.add(sim.radio.now.from.role); } });
    expect(heard.size).toBeGreaterThan(1);
    expect(talk / ticks).toBeLessThan(0.25);
    expect(sim.state.craft.some((c) => c.prey === YOU)).toBe(false);
  });
});
