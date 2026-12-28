import { banned, commodity } from '../data/commodities';
import { type Weapon, weapon } from '../data/weapons';
import type { CelestialBody } from '../sim/CelestialBody';
import { AU, TICK } from '../sim/constants';
import { load, unload } from '../sim/Inventory';
import {
  type Quat, type Vec3, add, addScaled, cross, distance, dot, fromAxisAngle, length, lerp, multiply, nlerp, normalize, normalizeQuat, perpendicular, rotate, scale, sub, vec,
} from '../sim/math';
import type { ActiveMission } from '../sim/Missions';
import { courseTo, shipGlobal } from '../sim/Navigation';
import { GUNS, fly, gapTo, join, keepClear, marksmanship, press } from '../sim/Pilots';
import { hash } from '../sim/random';
import { noseOf, specOf } from '../sim/Spacecraft';
import { dockingAxis } from '../sim/Stations';
import { isSolid } from '../sim/Terrain';
import { type Craft, ROADS, YOU, closingOn, facing, makeCraft, sailingPosition, sailingsAt } from '../sim/Traffic';
import { Desk } from './Desk';
import { Weight } from './RadioDesk';

/** One flash of a laser, in the frame that the ships move in. */
export interface Shot { by: string; from: Vec3; to: Vec3; beam: boolean; foe: boolean; left: number }
export interface Missile { position: Vec3; velocity: Vec3; prey: string; by: string; age: number; damage: number }
/** What is left of a ship that was shot down. It drifts on for a while. */
export interface Hulk { id: string; kind: Craft['kind']; specId: string; attitude: Quat; position: Vec3; velocity: Vec3; age: number }
/** Seconds that a hulk is drawn, and how many at once. */
export const HULK_TIME = 120;
const HULKS = 3;
/** Something that went off: a hit on a shield or a hull, a missile, or a ship. */
export interface Burst { position: Vec3; velocity: Vec3; size: number; age: number; kind: 'shield' | 'hull' | 'ship'; on: string }
export type FleetCue = 'pulse' | 'shield' | 'missile' | 'boom' | 'raiders';

/** Further than this, ships are neither drawn nor picked out, km. */
export const SIGHT = 400;
const PULSE_HARM = 3.1;
/** Fuel that a stranded ship asks for, percent of the pilot's tank. */
const GIFT = 10;
export const ALONGSIDE = 0.6;
const HOUR = 3600;
const money = (n: number): string => `${Math.round(n).toLocaleString('en-GB')} cr`;

/** The other ships: who is about, weapons, fights, and what happens on the way. */
export class FleetDesk extends Desk {
  /** Whether pirates lie in wait. The pilot can switch them off; tests leave them off. */
  pirates = false;
  shots: Shot[] = [];
  missiles: Missile[] = [];
  bursts: Burst[] = [];
  /** Broken hulls of ships that were shot down. Scenery only: they are not saved, and nothing collides with them. */
  hulks: Hulk[] = [];
  cues: FleetCue[] = [];
  /** Guns shut down until they have cooled. */
  jammed = false;
  /** Seconds that a snare still holds the pilot's drive. */
  snared = 0;
  /** What pirates want, while they wait for it. */
  demand: { tonnes: number; left: number; name: string } | null = null;
  /** How far a police scan has got. */
  inspected: { by: string; progress: number } | null = null;
  /** A beam of the pilot's is burning. */
  burning = false;
  private readonly lanes = new Map<string, Craft>();
  private reloads: number[] = [];
  private firing = false;
  private quiet = 99;
  private snag = 0;
  private help = 0;
  private strays = 0;
  private checked = '';
  private dice = 1;

  /** Same rolls for the same flight, so that a fight can be tested. */
  private readonly chance = (): number => hash(`roll${this.dice++}`);

  // --- Who is about ----------------------------------------------------------

  /** Every ship near enough to matter, on the timetable or off it. */
  get all(): Craft[] { return [...this.state.craft, ...this.lanes.values()]; }
  find(id: string | null): Craft | null { return id ? this.state.craft.find((c) => c.id === id) ?? this.lanes.get(id) ?? null : null; }
  get contact(): Craft | null { return this.find(this.state.contact); }
  isHostile(c: Craft): boolean { return c.kind === 'pirate' ? c.mood === 'attack' || c.mood === 'demand' : c.kind === 'patrol' && c.prey === YOU && c.mood === 'attack'; }
  /** Those who mean harm to the pilot now. */
  get hostiles(): Craft[] { return this.state.craft.filter((c) => this.isHostile(c) && (c.prey === YOU || c.mood === 'demand')); }
  gap(c: Craft): number { return gapTo(c, this.state.ship); }
  closing(c: Craft): number { return closingOn(c, this.state.ship.position, this.state.ship.velocity); }

  pick(id: string | null): void {
    const { state } = this;
    if (state.contact === id) return;
    if (state.scan && this.find(state.scan.bodyId)) state.scan = null;
    state.contact = id;
    const c = this.contact;
    if (!c) return;
    this.sim.miner.select(null);
    this.say(`${c.name}: ${this.describe(c)}`, this.isHostile(c) ? 'warn' : 'info');
  }

  describe(c: Craft): string {
    if (c.kind === 'pod') return `drifting canister, ${c.cargo!.tonnes} t`;
    if (c.kind === 'wreck') return 'wreck, survivors on board';
    return `${specOf(c.ship).role.toLowerCase()}, ${c.kind === 'pirate' ? 'pirate' : c.kind === 'patrol' ? 'police' : c.mood === 'adrift' ? 'out of fuel' : 'trader'}`;
  }

  /** The timetable, for the place that the pilot is near. */
  private sail(dt: number): void {
    const { state, system, sim } = this, { ship } = state, { lanes } = this;
    const { eph } = sim, here = shipGlobal(state, eph), seen = new Set<string>();
    // At speed there is nobody to see, and nothing is worked out.
    if (state.warp.effective <= 100) for (const place of system.bodies) {
      if (!place.isStation || distance(eph.position[place.id], here) > ROADS * 2) continue;
      const port = place.kind === 'port', ref = ship.refId, parent = place.parent!;
      const axis = port ? normalize(sub(eph.position[place.id], eph.position[parent.id])) : dockingAxis(place);
      const centre = sub(eph.position[place.id], eph.position[ref]), carried = sub(eph.velocity[place.id], eph.velocity[ref]);
      const busy = port && (state.clearance === place.id || state.docked === place.id);
      for (const s of sailingsAt(place, state.time, this.system.stations.map((s) => s.body.id))) {
        if (state.gone[s.id] || state.craft.some((c) => c.id === s.id)) continue;
        const at = sailingPosition(s, place, axis, busy);
        if (!at) continue;
        const next = sailingPosition({ ...s, phase: s.phase + 0.5 }, place, axis, busy) ?? at, own = scale(sub(next, at), 2), pace = length(own);
        const position = add(centre, at), velocity = add(carried, own), known = lanes.get(s.id);
        const c = known ?? makeCraft(s.id, s.kind, s.specId, { from: s.from, to: s.to });
        if (!known && s.good) c.cargo = { good: s.good, tonnes: Math.max(1, Math.round(specOf(c.ship).cargo * s.share)) };
        const level = port ? addScaled(own, axis, -dot(own, axis)) : own, up = port ? axis : vec(0, 1, 0);
        const way = length(level) > 0.004 ? normalize(level) : null;
        if (!known || state.warp.effective > 10) { c.ship.position = position; c.ship.attitude = facing(way ?? normalize(perpendicular(up)), up); }
        else {
          // It eases back on to its line after a change of plan.
          const off = sub(position, c.ship.position), far = length(off);
          c.ship.position = c.ship.refId === ref ? addScaled(c.ship.position, off, Math.min(1, ((pace + 0.6 + length(carried)) * dt) / (far || 1))) : position;
          if (way) c.ship.attitude = nlerp(c.ship.attitude, facing(way, up), 1 - Math.exp(-dt * 1.1));
        }
        Object.assign(c.ship, { refId: ref, velocity, thrust: s.kind === 'patrol' ? 0.12 : pace > 0.3 ? 0.75 : pace > 0.02 ? 0.15 : 0 });
        lanes.set(s.id, c);
        seen.add(s.id);
      }
    }
    for (const id of lanes.keys()) if (!seen.has(id)) lanes.delete(id);
  }

  /** Take a ship off the timetable. */
  private wake(c: Craft, mood: Craft['mood'], prey: string | null = null): Craft {
    if (this.lanes.delete(c.id)) this.state.craft.push(c);
    Object.assign(c, { mood, prey, age: 0 });
    return c;
  }

  /** Put a ship near the pilot, `gap` km away, moving along with them. */
  private bring(c: Craft, gap: number, way?: Vec3): Craft {
    const { ship } = this.state, body = this.system.get(ship.refId);
    let at = addScaled(ship.position, way ?? normalize(vec(this.chance() - 0.5, this.chance() - 0.5, this.chance() - 0.5)), gap);
    // Never inside a world, nor behind it.
    const least = body.surfaceRadius * 1.05 + 3;
    if (body.kind !== 'station' && length(at) < least) at = scale(normalize(at), least);
    Object.assign(c.ship, { refId: ship.refId, position: at, velocity: { ...ship.velocity }, attitude: facing(normalize(sub(ship.position, at)), vec(0, 1, 0)) });
    this.state.craft = [...this.state.craft.filter((o) => o.id !== c.id), c];
    return c;
  }

  /** The ships move in the pilot's frame, so they change it together. */
  shift(position: Vec3, velocity: Vec3, refId: string): void {
    for (const c of this.all) { c.ship.position = add(c.ship.position, position); c.ship.velocity = add(c.ship.velocity, velocity); c.ship.refId = refId; }
    for (const m of [...this.missiles, ...this.bursts, ...this.hulks]) { m.position = add(m.position, position); m.velocity = add(m.velocity, velocity); }
    this.shots = [];
  }

  /** Forget everyone: the pilot has docked, or lost the ship. */
  clear(): void {
    Object.assign(this.state, { craft: [], contact: null });
    this.shots = []; this.missiles = []; this.bursts = []; this.hulks = [];
    this.demand = this.inspected = null;
    this.snared = this.snag = this.help = 0;
    this.burning = this.jammed = false;
    this.lanes.clear();
  }

  // --- One tick --------------------------------------------------------------

  step(): void {
    const { state } = this, dt = TICK * state.warp.effective, held = !!(state.docked || state.landed);
    this.sail(dt);
    this.charge(Math.min(dt, 60));
    if (held && state.craft.length) { const { contact } = state; this.clear(); this.sail(dt); state.contact = contact; }
    for (const s of this.shots) s.left -= TICK;
    this.shots = this.shots.filter((s) => s.left > 0);
    for (const b of this.bursts) { b.age += TICK; b.position = addScaled(b.position, b.velocity, TICK); }
    this.bursts = this.bursts.filter((b) => b.age < (b.kind === 'ship' ? 2.6 : 0.4));
    if (state.warp.effective > 1) this.hulks = [];
    for (const h of this.hulks) { h.age += TICK; h.position = addScaled(h.position, h.velocity, TICK); }
    this.hulks = this.hulks.filter((h) => h.age < HULK_TIME).slice(-HULKS);
    this.trigger();
    this.hunt();
    if (!held) {
      this.meet();
      for (const m of [...state.missions.active]) this.stage(m);
      for (const c of [...state.craft]) if (state.craft.includes(c)) this.act(c, dt);
      this.watch(dt);
      this.police(dt);
    }
    if (state.law.fine && state.time - state.law.since > 5 * 86_400) {
      state.law.wanted += state.law.fine;
      state.law.fine = 0;
      this.say('Your fines are overdue. The police are looking for you. Pay at any station (7).', 'warn');
    }
    if (state.contact) {
      const c = this.contact;
      if (!c || this.gap(c) > SIGHT) state.contact = null;
    }
  }

  private charge(dt: number): void {
    const { ship } = this.state, spec = specOf(ship);
    ship.charge = Math.min(spec.power, ship.charge + spec.powerRate * dt);
    ship.gunHeat = Math.max(0, ship.gunHeat - 13 * dt);
    if (this.jammed && ship.gunHeat < 45) this.jammed = false;
    this.quiet += dt;
    if (this.quiet > 5 && ship.screen < spec.screen) {
      const back = Math.min(spec.screen - ship.screen, spec.screenRate * dt, ship.charge);
      ship.screen += back;
      ship.charge -= back * 0.6;
    }
    ship.screen = Math.min(ship.screen, spec.screen);
  }

  // --- The pilot's guns ------------------------------------------------------

  /** Weapons on the mounts, in order. */
  get guns(): Weapon[] { const { ship } = this.state; return ship.weapons.slice(0, specOf(ship).hardpoints).flatMap((id) => weapon(id) ?? []); }
  get lasers(): Weapon[] { return this.guns.filter((w) => w.kind !== 'missiles'); }

  /** Missiles left, or null without a rack. */
  get rackLeft(): number | null { return this.guns.some((w) => w.kind === 'missiles') ? this.state.ship.missiles : null; }

  /** What a laser would hit now: a ship close enough to the line of fire. */
  aim(w: Weapon): Craft | null {
    const { ship } = this.state, nose = noseOf(ship), picked = this.contact;
    const off = (c: Craft) => { const to = sub(c.ship.position, ship.position), d = length(to); return { d, angle: Math.acos(Math.max(-1, Math.min(1, dot(to, nose) / (d || 1)))) }; };
    if (picked && picked.kind !== 'wreck' && w.cone > 0.1) { const at = off(picked); if (at.d < w.range && at.angle < w.cone) return picked; }
    let best: Craft | null = null, least = w.range;
    for (const c of this.all) {
      if (c.kind === 'wreck') continue;
      const { d, angle } = off(c);
      if (d < least && angle < 0.014 + 0.018 / Math.max(d, 0.05)) { best = c; least = d; }
    }
    return best;
  }

  private trigger(): void {
    const { state, sim } = this, { ship } = state, on = sim.input.fire && !sim.berth;
    const fresh = on && !this.firing;
    this.firing = on;
    this.burning = false;
    this.reloads = this.reloads.map((r) => r - TICK);
    if (!on) return;
    const guns = this.lasers;
    if (!guns.length) { if (fresh) this.say(this.guns.length ? 'No lasers fitted. Enter launches a missile.' : 'No weapons fitted. Stations and ports sell them (U).', 'warn'); return; }
    if (this.jammed) { if (fresh) this.say('Guns too hot, let them cool', 'warn'); return; }
    const nose = noseOf(ship), under = rotate(ship.attitude, vec(0, -1, 0)), right = rotate(ship.attitude, vec(1, 0, 0));
    guns.forEach((w, i) => {
      if ((this.reloads[i] ?? 0) > 0) return;
      const time = w.kind === 'beam' ? TICK : 1;
      if (ship.charge < w.charge * time) { if (fresh) this.say('Power plant drained', 'warn'); return; }
      ship.charge -= w.charge * time;
      ship.gunHeat += w.heat * time;
      this.reloads[i] = w.every;
      const c = this.aim(w), from = addScaled(addScaled(addScaled(ship.position, nose, 0.012), under, 0.003), right, (i % 2 ? 1 : -1) * 0.002 * (1 + (i >> 1)));
      this.shots.push({ by: YOU, from, to: c ? c.ship.position : addScaled(ship.position, nose, w.range), beam: w.kind === 'beam', foe: false, left: w.kind === 'beam' ? TICK * 1.5 : 0.09 });
      if (w.kind === 'beam') this.burning = true; else this.cues.push('pulse');
      if (c) this.harm(c, w.damage * time, YOU);
    });
    if (ship.gunHeat < 100) return;
    ship.gunHeat = 100;
    this.jammed = true;
    this.say('Guns overheated', 'warn');
  }

  /** Send a missile after the picked ship. */
  launch(): void {
    const { state } = this, { ship } = state, w = this.guns.find((g) => g.kind === 'missiles'), c = this.contact;
    if (this.sim.berth) return;
    if (!w) return this.say('No missile rack fitted', 'warn');
    if (ship.missiles < 1) return this.say('The missile rack is empty. Stations refill it (U).', 'warn');
    if (!c || c.kind === 'pod' || c.kind === 'wreck') return this.say('Pick a ship first (T)', 'warn');
    const to = sub(c.ship.position, ship.position);
    if (length(to) > w.range) return this.say(`${c.name} is out of range`, 'warn');
    if (dot(noseOf(ship), normalize(to)) < Math.cos(w.cone)) return this.say(`Point the nose at ${c.name}`, 'warn');
    ship.missiles--;
    this.missiles.push({ position: addScaled(ship.position, noseOf(ship), 0.02), velocity: addScaled(ship.velocity, noseOf(ship), 0.25), prey: c.id, by: YOU, age: 0, damage: w.damage });
    this.cues.push('missile');
    this.say(`Missile away: ${c.name}`);
  }

  private hunt(): void {
    const { ship } = this.state;
    for (const m of this.missiles) {
      const prey = m.prey === YOU ? ship : this.find(m.prey)?.ship;
      m.age += TICK;
      if (!prey) continue;
      const to = sub(prey.position, m.position), d = length(to), way = scale(to, 1 / (d || 1));
      // It steers for where the target is going. Its motor is strong but its fins are slow, so a hard turn close in can shake it.
      const apart = sub(prey.velocity, m.velocity), wanted = add(scale(way, 1.1), addScaled(apart, way, -dot(apart, way)));
      const dv = sub(add(prey.velocity, wanted), m.velocity), l = length(dv), most = 0.62 * TICK;
      m.velocity = addScaled(m.velocity, dv, Math.min(1, most / (l || 1)));
      m.position = addScaled(m.position, m.velocity, TICK);
      if (d > 0.035 + 1.2 * TICK) continue;
      m.age = 99;
      this.bursts.push({ position: m.position, velocity: prey.velocity, size: 0.05, age: 0, kind: 'hull', on: m.prey });
      if (m.prey === YOU) this.hurt(m.damage, m.by); else this.harm(this.find(m.prey)!, m.damage, m.by);
    }
    this.missiles = this.missiles.filter((m) => m.age < 16);
  }

  // --- Harm ------------------------------------------------------------------

  private flash(c: Craft, kind: Burst['kind']): void {
    if (this.bursts.some((b) => b.on === c.id && b.kind === kind && b.age < 0.1)) return;
    this.bursts.push({ position: c.ship.position, velocity: c.ship.velocity, size: kind === 'shield' ? 0.022 : 0.012, age: 0, kind, on: c.id });
  }

  harm(c: Craft, amount: number, by: string): void {
    const { state } = this, { ship } = c;
    if (by === YOU && !this.mayShoot(c, amount)) return;
    const stopped = Math.min(ship.screen, amount);
    ship.screen -= stopped;
    ship.hull -= (amount - stopped) / specOf(ship).armour;
    this.flash(c, ship.screen > 0 ? 'shield' : 'hull');
    if (c.kind === 'pirate' && by === YOU && c.mood !== 'flee') this.provoke(c);
    if (ship.hull > 0) return;
    const { position, velocity } = ship;
    this.bursts.push({ position, velocity, size: c.kind === 'pod' ? 0.03 : 0.12, age: 0, kind: 'ship', on: c.id });
    if (c.kind !== 'pod') this.hulks.push({ id: c.id, kind: c.kind, specId: ship.specId, attitude: { ...ship.attitude }, position, velocity, age: 0 });
    this.cues.push('boom');
    this.sim.radio.cut(c.id);
    this.lanes.delete(c.id);
    state.craft = state.craft.filter((o) => o !== c);
    if (/^[tp]\./.test(c.id)) state.gone = Object.fromEntries([...Object.entries(state.gone).slice(-40), [c.id, state.time]]);
    if (c.kind === 'pod') return;
    if (c.cargo) for (let i = 0; i < 2; i++) {
      const tonnes = Math.min(6, Math.round(c.cargo.tonnes * (0.12 + 0.2 * this.chance())));
      if (tonnes < 1) continue;
      const pod = makeCraft(`${c.id}.pod${i}`, 'pod', 'wayfarer', { name: commodity(c.cargo.good).name, mood: 'adrift', cargo: { good: c.cargo.good, tonnes }, known: true });
      const kick = scale(normalize(vec(this.chance() - 0.5, this.chance() - 0.5, this.chance() - 0.5)), 0.01);
      Object.assign(pod.ship, { refId: ship.refId, position: addScaled(position, kick, 3), velocity: add(lerp(state.ship.velocity, velocity, 0.15), kick), hull: 12 });
      state.craft.push(pod);
    }
    const job = state.missions.active.find((m) => m.id === c.mission);
    if (by !== YOU) {
      if (c.kind === 'trader') this.say(`The ${c.name} is lost`, 'warn');
      if (job?.kind === 'escort' && c.kind === 'trader') this.sim.jobs.end(job, false, 'failed: the freighter is lost');
      else if (job?.kind === 'bounty') this.sim.jobs.end(job, false, 'ended: the police got there first');
      return;
    }
    if (c.kind === 'pirate') {
      const { career } = state;
      state.credits += c.bounty;
      career.kills++; career.bounties += c.bounty; career.fought += Math.round(4 + c.punch * 5 + specOf(ship).screen / 10);
      state.reputation = Math.min(100, state.reputation + 1);
      this.say(`${c.name} destroyed. Bounty: ${money(c.bounty)}`, 'good');
      if (job?.kind === 'bounty') { job.progress++; this.sim.jobs.end(job, true); }
      const saved = state.craft.find((o) => o.id === c.id.replace(/\.r$/, '') && o.kind === 'trader');
      if (saved && !state.craft.some((o) => o.kind === 'pirate' && o.prey === saved.id)) {
        state.credits += 600;
        state.reputation = Math.min(100, state.reputation + 2);
        career.rescued++;
        saved.mood = 'leave'; saved.age = 0;
        this.say(`The ${saved.name} thanks you and sends 600 cr`, 'good');
        this.sim.radio.craft(saved, 'saved');
      }
      return;
    }
    state.law.wanted += c.kind === 'patrol' ? 9000 : 4500;
    state.reputation = Math.max(0, state.reputation - 20);
    if (job) this.sim.jobs.end(job, false, 'failed');
    this.say(`You destroyed the ${c.name}. There is a price of ${money(state.law.wanted)} on your head.`, 'warn');
  }

  /** Stray shots at honest ships bring a warning, and more than a few a charge. */
  private mayShoot(c: Craft, amount: number): boolean {
    const { state } = this;
    if (c.kind === 'pirate' || c.kind === 'pod' || this.isHostile(c)) return true;
    const before = this.strays;
    this.strays += amount;
    if (before === 0) { this.say(`${c.name}: watch your fire!`, 'warn'); this.sim.radio.craft(c, 'stray'); }
    if (this.strays < 14) return false;
    if (before < 14) {
      state.law.fine += 800;
      state.law.since ||= state.time;
      state.reputation = Math.max(0, state.reputation - 5);
      this.say('You fired on an honest ship: 800 cr fine, and the police know', 'warn');
      if (state.law.wanted === 0) state.law.wanted = 500;
    }
    if (c.kind === 'patrol') this.wake(c, 'attack', YOU); else if (c.mood !== 'flee') this.wake(c, 'flee', YOU);
    return true;
  }

  private provoke(c: Craft): void {
    if (this.demand) this.sim.radio.settled(c, 'refused');
    this.demand = null;
    for (const o of this.state.craft) if (o === c || (o.kind === 'pirate' && o.mood === 'demand')) Object.assign(o, { mood: 'attack', prey: o === c || o.mood === 'demand' ? YOU : o.prey });
  }

  /** Fire that lands on the pilot's own ship. */
  hurt(amount: number, by: string): void {
    const { state } = this, { ship } = state, stopped = Math.min(ship.screen, amount), before = this.quiet;
    ship.screen -= stopped;
    this.quiet = 0;
    ship.hull = Math.max(0, ship.hull - (amount - stopped) / specOf(ship).armour);
    this.bursts.push({ position: ship.position, velocity: ship.velocity, size: 0.02, age: 0, kind: stopped ? 'shield' : 'hull', on: YOU });
    if (stopped) this.cues.push('shield');
    if (ship.hull <= 0) {
      const police = this.find(by)?.kind === 'patrol';
      if (police) state.law = { fine: 0, since: 0, wanted: 0 };
      this.clear();
      return this.sim.wreck(police ? 'shot down by the police' : 'shot down');
    }
    if (before > 8) this.say(`Under fire! ${ship.screen > 0 ? `Shield ${Math.round(ship.screen)}` : `Hull ${Math.round(ship.hull)}%`}`, 'warn');
  }

  // --- The others ------------------------------------------------------------

  private drop(c: Craft): void { this.state.craft = this.state.craft.filter((o) => o !== c); }

  private act(c: Craft, dt: number): void {
    const { state, system } = this, { ship } = state, body = system.get(ship.refId);
    c.age += dt;
    const gap = this.gap(c);
    if (gap > SIGHT * 1.5) return this.drop(c);
    if (c.ship.screen < specOf(c.ship).screen && c.mood !== 'attack') c.ship.screen += 2 * dt;
    switch (c.mood) {
      case 'adrift': {
        c.ship.position = addScaled(c.ship.position, c.ship.velocity, dt);
        c.ship.attitude = normalizeQuat(multiply(c.ship.attitude, fromAxisAngle(normalize(vec(0.4, 1, 0.3)), Math.min(dt, 1) * (c.kind === 'trader' ? 0.02 : 0.2))));
        c.ship.thrust = 0;
        if (c.kind === 'pod') this.scoop(c, gap);
        break;
      }
      case 'demand': {
        join(c, ship.position, ship.velocity, 2.2, dt);
        if (gap > 40 || !this.demand) { c.mood = 'attack'; c.prey = YOU; }
        break;
      }
      case 'attack': this.fight(c, body, dt); break;
      case 'inspect': join(c, ship.position, ship.velocity, 0.3, dt, 1.2); if (!this.inspected) this.wake(c, 'leave'); break;
      case 'convoy': {
        const place = system.get(c.to!), out = scale(dockingAxis(place), 0.7), centre = sub(this.sim.eph.position[place.id], this.sim.eph.position[ship.refId]);
        const left = join(c, add(centre, out), sub(this.sim.eph.velocity[place.id], this.sim.eph.velocity[ship.refId]), 0, dt, 0.3);
        if (left > 0.25) break;
        this.drop(c);
        const job = state.missions.active.find((m) => m.id === c.mission);
        for (const o of state.craft) if (o.mission === c.mission) { o.mood = 'leave'; o.age = 0; }
        if (job) { this.say(`The ${c.name} is safe in dock`, 'good'); this.sim.radio.craft(c, 'inPort'); this.sim.jobs.end(job, true); }
        break;
      }
      case 'flee': case 'leave': {
        if (c.kind === 'patrol' && /^p\..*\.[01]$/.test(c.id)) {
          // Back to the beat.
          this.drop(c);
          c.mood = 'lane'; c.prey = null;
          this.lanes.set(c.id, c);
          break;
        }
        const away = normalize(sub(c.ship.position, ship.position));
        fly(c, addScaled(ship.velocity, away, 30), away, dt);
        if (gap > 90 || c.age > 90) { if (c.kind === 'trader' && c.id.startsWith('t.')) state.gone[c.id] = state.time; this.drop(c); }
        break;
      }
      case 'lane': c.mood = 'leave'; break;
    }
    keepClear(c, body);
  }

  private fight(c: Craft, body: CelestialBody, dt: number): void {
    const { state } = this, { ship } = state, other = c.prey === YOU ? null : this.find(c.prey), pirate = c.kind === 'pirate';
    const over = () => {
      // The next one, if there is any.
      const next = c.kind === 'patrol' ? state.craft.find((o) => o.kind === 'pirate') : null;
      if (next) c.prey = next.id; else { c.mood = 'leave'; c.age = 0; }
    };
    if (c.prey !== YOU && !other) return over();
    const prey = other?.ship ?? ship, gap = distance(prey.position, c.ship.position);
    if (c.prey === YOU) {
      if (gap > 90) { if (pirate) { this.say(`${c.name} gives up the chase`, 'good'); this.sim.radio.craft(c, 'shaken'); } return over(); }
      if (pirate && isSolid(body.id) && length(ship.position) - body.radius < 4) { this.say(`${c.name} will not follow you down`, 'good'); return over(); }
      if (!pirate && !state.law.wanted) return over();
    }
    if (pirate && c.ship.hull < 25 && !c.mission) { c.mood = 'flee'; c.age = 0; if (c.prey === YOU) this.sim.radio.craft(c, 'flees'); return this.say(`${c.name} breaks off`, 'good'); }
    c.reload -= dt;
    const bears = press(c, prey, dt, this.chance);
    if (pirate && c.prey === YOU && gap < 6 && (state.autopilot || state.cruise || this.sim.input.boost)) this.snag += dt / Math.max(1, this.hostiles.length);
    if (pirate && c.punch >= 1.4 && gap > 1.5 && gap < 8 && this.chance() < dt / 30 && this.missiles.length < 2) {
      this.missiles.push({ position: c.ship.position, velocity: c.ship.velocity, prey: c.prey!, by: c.id, age: 0, damage: 26 });
      if (c.prey === YOU) this.say('Missile coming! Boost and turn hard across its path', 'warn');
    }
    if (!bears || c.reload > 0 || gap > GUNS) return;
    c.reload = 0.45 + this.chance() * 0.35;
    const apart = sub(prey.velocity, c.ship.velocity), way = normalize(sub(prey.position, c.ship.position));
    const hits = this.chance() < marksmanship(gap, length(addScaled(apart, way, -dot(apart, way))));
    const wide = hits ? vec() : scale(perpendicular(way), 0.02 + 0.05 * this.chance());
    this.shots.push({ by: c.id, from: addScaled(c.ship.position, noseOf(c.ship), 0.012), to: hits ? prey.position : addScaled(add(prey.position, wide), way, 1), beam: false, foe: pirate || c.prey === YOU, left: 0.1 });
    if (gapTo(c, ship) < 6) this.cues.push('pulse');
    if (!hits) return;
    if (c.prey === YOU) this.hurt(PULSE_HARM * c.punch, c.id);
    // Between themselves they take longer, so that the pilot is in time to matter.
    else this.harm(other!, PULSE_HARM * c.punch * (other!.kind === 'trader' ? 0.35 : 1.4), c.id);
  }

  /** A canister that the ship passes slowly enough is taken on board. */
  private scoop(c: Craft, gap: number): void {
    const { state } = this;
    if (gap > 0.15 || Math.abs(length(sub(c.ship.velocity, state.ship.velocity))) > 0.3) return;
    const tonnes = Math.min(c.cargo!.tonnes, this.sim.trade.cargoFree);
    if (tonnes < 1) return;
    load(state.cargo, c.cargo!.good, tonnes, 0);
    this.drop(c);
    this.say(`Took ${tonnes} t of ${commodity(c.cargo!.good).name.toLowerCase()} on board`, 'good');
  }

  /** Snares, demands and help. */
  private watch(dt: number): void {
    const { state } = this, foes = state.craft.filter((c) => c.kind === 'pirate' && c.mood === 'attack');
    this.snared = Math.max(0, this.snared - dt);
    if (!foes.some((c) => c.prey === YOU)) this.snag = 0;
    if (this.snag > 4 && !this.snared) {
      this.snag = 0;
      this.snared = 9;
      state.autopilot = null;
      state.cruise = false;
      this.say('Caught in a snare: autopilot, cruise and boost are down for a few seconds', 'warn');
    }
    if (this.demand) {
      this.demand.left -= dt;
      const waiting = state.craft.some((c) => c.mood === 'demand');
      if (!waiting) this.demand = null;
      else if (this.demand.left <= 0) { this.demand = null; this.say('"Time is up."', 'warn'); this.sim.radio.settled(state.craft.find((c) => c.mood === 'demand'), 'timeUp'); }
    }
    const place = foes.length ? this.nearPlace(45) : null;
    this.help = place ? this.help + dt : 0;
    if (!place || this.help < 7 || state.craft.some((c) => c.kind === 'patrol' && c.mood === 'attack' && c.prey !== YOU)) return;
    const patrols = [...this.lanes.values()].filter((c) => c.kind === 'patrol');
    if (!patrols.length) patrols.push(this.bring(makeCraft(`p.${place.id}.9`, 'patrol', 'sentinel'), 14));
    patrols.forEach((c, i) => this.wake(c, 'attack', foes[i % foes.length].id));
    this.say(`${patrols[0].name}: we see them. Hold on.`, 'good');
    this.sim.radio.craft(patrols[0], 'patrol');
  }

  private nearPlace(within: number): CelestialBody | null {
    const { eph } = this.sim, here = shipGlobal(this.state, eph);
    return this.system.bodies.find((b) => b.isStation && distance(eph.position[b.id], here) < within) ?? null;
  }

  // --- Meetings on the way ---------------------------------------------------

  /** What the goods on board would fetch, roughly. */
  get worth(): number { return Object.entries(this.state.cargo).reduce((sum, [id, c]) => sum + commodity(id).price * c.tonnes, 0); }

  /** Once on each trip, as the autopilot nears its destination, chance decides whether someone is there. */
  private meet(): void {
    const { state, system, sim } = this, { autopilot, targetId, career } = state;
    if (!this.pirates || !autopilot || autopilot.phase !== 'brake' || !targetId || state.craft.length) return;
    const trip = `${targetId}.${career.dockings + career.landings}.${Math.floor(state.time / (2 * HOUR))}`;
    if (state.met === trip) return;
    const { eta, remaining } = courseTo(targetId, state, system, sim.eph);
    if (eta > 75 || eta < 30 || remaining < 150) return;
    state.met = trip;
    // New pilots are left in peace until they know their way.
    if (career.dockings + career.landings < 5) return;
    const target = system.get(targetId), sunward = length(sim.eph.position[targetId]) / AU, wild = target.kind !== 'star' && sunward > 2.2;
    const roll = hash(trip), raid = Math.min(0.6, (wild ? 0.32 : 0.12) * system.star.danger) * (state.cargo && this.worth ? 0.25 + 0.75 * Math.min(1, this.worth / 8000) : 0);
    if (roll < raid) return this.ambush();
    if (roll > 0.9) this.distress(roll > 0.95);
  }

  /** How hard the opposition is: 0 for a beginner with little on board. */
  private get grade(): number { return Math.min(2, Math.floor(this.worth / 9000 + this.state.career.fought / 160)); }

  private rogue(id: string, tough: number, more: Partial<Craft> = {}): Craft {
    const c = makeCraft(id, 'pirate', tough > 1 ? 'sentinel' : tough > 0 ? (this.chance() < 0.5 ? 'wayfarer' : 'pathfinder') : 'swallow',
      { mood: 'attack', prey: YOU, punch: [0.8, 1.1, 1.5][tough], bounty: Math.round((350 + 550 * tough + 250 * this.chance()) / 10) * 10, ...more });
    if (tough) c.ship.screen = 20 * tough;
    if (this.chance() < 0.5) c.cargo = { good: ['electronics', 'medical', 'rare', 'machinery', 'arms'][Math.floor(this.chance() * 5)], tonnes: 8 };
    return c;
  }

  ambush(): void {
    const { state } = this, { grade } = this, n = 1 + grade;
    const held = Object.values(state.cargo).reduce((sum, c) => sum + c.tonnes, 0), back = scale(noseOf(state.ship), -1);
    for (let i = 0; i < n; i++) {
      const c = this.rogue(`r.${Math.floor(state.time)}.${i}`, i ? Math.min(1, grade - 1) : grade, { mood: 'demand' });
      this.bring(c, 16 + i * 2, normalize(addScaled(addScaled(back, perpendicular(back), this.chance() - 0.5), cross(back, perpendicular(back)), this.chance() - 0.5)));
    }
    const lead = state.craft.find((c) => c.kind === 'pirate')!;
    this.demand = { tonnes: Math.max(1, Math.ceil(held * 0.35)), left: 30, name: lead.name };
    state.warp.requested = 1;
    state.contact = lead.id;
    this.cues.push('raiders');
    this.say(`${lead.name}: "Drop ${this.demand.tonnes} t of cargo and fly on." Press B to drop it, or run for it.`, 'warn');
    this.sim.radio.demand(lead, this.demand.tonnes);
  }

  distress(dry: boolean): void {
    const { state } = this, id = `d.${Math.floor(state.time)}`, gap = 60 + 60 * this.chance();
    const c = makeCraft(id, 'trader', this.chance() < 0.5 ? 'wayfarer' : 'packhorse', { mood: 'adrift', cargo: { good: 'food', tonnes: 9 } });
    this.bring(c, gap);
    if (!dry) { c.ship.screen = 0; const r = this.rogue(`${id}.r`, Math.min(1, this.grade), { prey: id }); this.bring(r, gap); r.ship.position = addScaled(c.ship.position, vec(1, 0, 0), 2); }
    state.contact = id;
    state.warp.requested = 1;
    this.cues.push('raiders');
    this.say(`Distress call: the ${c.name} is ${dry ? 'out of fuel' : 'under attack'}, ${Math.round(gap)} km off. Point at it and press J to help.`, 'warn');
    this.sim.radio.craft(c, dry ? 'dry' : 'attacked');
  }

  /** The parts of a job that happen out there. */
  private stage(m: ActiveMission): void {
    const { state, system } = this, { ship } = state;
    if ((m.kind !== 'bounty' && m.kind !== 'escort' && m.kind !== 'rescue') || state.autopilot || state.craft.some((c) => c.mission === m.id)) return;
    const near = (id: string) => { const b = system.get(id); return b.id === ship.refId && (b.kind === 'station' ? length(ship.position) < 25 : b.isNear(length(ship.position))); };
    if (m.kind === 'escort') {
      if (!near(m.to)) return;
      const axis = dockingAxis(system.get(m.to)), way = normalize(addScaled(perpendicular(axis), axis, 0.5));
      const c = makeCraft(`m.${m.id}`, 'trader', m.quarry!.ship, { name: m.quarry!.name, mood: 'convoy', to: m.to, mission: m.id, cargo: { good: 'machinery', tonnes: 20 } });
      this.bring(c, 1);
      c.ship.position = scale(way, 26);
      for (let i = 0; i < m.quarry!.tough + 1; i++) {
        const r = this.rogue(`m.${m.id}.${i}`, Math.min(1, m.quarry!.tough), { prey: c.id, mission: m.id });
        this.bring(r, 1);
        r.ship.position = scale(normalize(addScaled(way, cross(axis, way), i ? -0.4 : 0.4)), 44 + i * 8);
      }
      state.contact = c.id;
      this.cues.push('raiders');
      this.sim.radio.craft(c, 'convoy');
      return this.say(`The ${c.name} is 26 km out, with company. See it in to ${system.get(m.to).name}.`, 'warn');
    }
    if (m.progress >= m.stops.length || !near(m.stops[0])) return;
    if (m.kind === 'bounty') {
      const { name, ship: specId, tough } = m.quarry!;
      const c = this.bring({ ...this.rogue(`m.${m.id}`, tough, { mission: m.id }), name }, 28);
      if (specId !== c.ship.specId) c.ship.specId = specId;
      state.contact = c.id;
      this.cues.push('raiders');
      this.sim.radio.craft(c, 'hunted');
      return this.say(`There is the ${name}, and it has seen you`, 'warn');
    }
    const wreck = this.bring(makeCraft(`m.${m.id}`, 'wreck', m.quarry!.ship, { name: m.quarry!.name, mood: 'adrift', mission: m.id }), 70 + 50 * this.chance());
    if (m.quarry!.tough) this.bring(this.rogue(`m.${m.id}.r`, 0, { mission: m.id }), 40);
    state.contact = wreck.id;
    this.sim.radio.craft(wreck, 'beacon');
    this.say(`Beacon of the ${wreck.name}, ${Math.round(this.gap(wreck))} km off. Point at it and press J.`, 'good');
  }

  // --- The key for dealing with others ---------------------------------------

  /** What the B key would do about another ship now, or null. */
  get offer(): string | null {
    const { state } = this, c = this.contact;
    if (this.demand) return `Drop ${this.demand.tonnes} t of cargo`;
    if (!c || this.gap(c) > ALONGSIDE || length(sub(c.ship.velocity, state.ship.velocity)) > 0.12) return null;
    if (c.kind === 'wreck') return 'Take the survivors on board';
    return c.kind === 'trader' && c.mood === 'adrift' && !state.craft.some((o) => o.prey === c.id) && state.ship.fuel > GIFT + 5 ? `Give ${GIFT}% of your fuel` : null;
  }

  /** Returns whether there was anything to do. */
  hail(): boolean {
    const { state } = this, c = this.contact;
    if (!this.offer) return false;
    if (this.demand) {
      let left = this.demand.tonnes;
      for (const id of Object.keys(state.cargo).sort((a, b) => commodity(b).price - commodity(a).price)) {
        const n = Math.min(left, state.cargo[id].tonnes);
        if (n > 0) unload(state.cargo, id, n);
        left -= n;
      }
      this.say(`${this.demand.name}: "A pleasure." You dropped ${this.demand.tonnes - left} t.`);
      this.demand = null;
      this.sim.radio.settled(state.craft.find((o) => o.mood === 'demand'), 'paid');
      this.letGo();
      return true;
    }
    if (c!.kind === 'wreck') {
      const job = state.missions.active.find((m) => m.id === c!.mission);
      this.sim.radio.craft(c!, 'aboard');
      this.drop(c!);
      if (job) { job.progress++; state.career.rescued++; this.say(`Survivors on board. Take them to ${this.system.get(job.to).name}.`, 'good'); }
      return true;
    }
    const pay = 500 + Math.round(this.chance() * 40) * 10;
    state.ship.fuel -= GIFT;
    state.credits += pay;
    state.reputation = Math.min(100, state.reputation + 3);
    state.career.rescued++;
    c!.mood = 'leave'; c!.age = 0;
    this.say(`The ${c!.name} is under way again, and pays ${money(pay)}`, 'good');
    this.sim.radio.craft(c!, 'fuelled', { pay: money(pay).replace(' cr', '') });
    return true;
  }

  private letGo(): void { for (const o of this.state.craft) if (o.mood === 'demand') { o.mood = 'leave'; o.age = 0; } }

  /** Chance that pirates believe in police that are not there. They know who has fought before. */
  get nerve(): number { return Math.min(0.65, 0.25 + this.state.career.fought / 500 + (this.nearPlace(400) ? 0.15 : 0)); }

  /** Try to talk pirates out of it. If they do not believe it, they attack. */
  bluff(): void {
    const lead = this.state.craft.find((o) => o.mood === 'demand');
    if (!this.demand || !lead) return;
    const works = this.chance() < this.nerve;
    this.demand = null;
    this.sim.radio.settled(lead, works ? 'bluffed' : 'called');
    this.say(works ? `${lead.name} believes you, and leaves` : `${lead.name} does not believe a word`, works ? 'good' : 'warn');
    if (works) this.letGo(); else this.provoke(lead);
  }

  // --- The law ---------------------------------------------------------------

  /** Goods on board that are against the law at a place. */
  contraband(place: string): string[] { return Object.keys(this.state.cargo).filter((id) => banned(id, place)); }

  private police(dt: number): void {
    const { state } = this, patrols = this.all.filter((c) => c.kind === 'patrol');
    if (!patrols.length) { this.inspected = null; return; }
    const near = patrols.reduce((a, b) => (this.gap(b) < this.gap(a) ? b : a));
    if (state.law.wanted > 0 && near.mood !== 'attack' && this.gap(near) < 14 && !state.docking) {
      this.inspected = null;
      this.wake(near, 'attack', YOU);
      this.sim.radio.craft(near, 'wanted', {}, Weight.Danger);
      return this.say(`${near.name}: you are wanted for ${money(state.law.wanted)}. Heave to!`, 'warn');
    }
    const place = this.nearPlace(12), scan = this.inspected;
    if (scan) {
      const c = this.find(scan.by);
      if (!c || !place || this.gap(c) > 25) { this.inspected = null; return; }
      if (this.gap(c) > 1.2) return;
      scan.progress += dt / 7;
      if (scan.progress < 1) return;
      this.inspected = null;
      const found = this.contraband(place.id);
      if (!found.length) this.sim.radio.craft(c, 'clean');
      if (!found.length) return this.say(`${c.name}: all in order. Safe flying.`, 'good');
      let value = 0;
      for (const id of found) { value += commodity(id).price * state.cargo[id].tonnes; delete state.cargo[id]; }
      const fine = Math.max(400, Math.round((value * 0.5) / 10) * 10);
      state.law.fine += fine;
      state.law.since ||= state.time;
      state.reputation = Math.max(0, state.reputation - 6);
      this.sim.radio.craft(c, 'seized', { fine: money(fine).replace(' cr', '') });
      return this.say(`${c.name}: contraband. It is seized, and the fine is ${money(fine)}.`, 'warn');
    }
    if (!place || state.clearance !== place.id || near.mood !== 'lane') return;
    const visit = `${place.id}.${state.career.dockings + state.career.landings}.${Math.floor(state.time / HOUR)}`;
    if (this.checked === visit) return;
    this.checked = visit;
    if (hash(`law.${visit}`) > (this.contraband(place.id).length ? 0.6 : 0.14)) return;
    this.inspected = { by: near.id, progress: 0 };
    this.wake(near, 'inspect', YOU);
    this.sim.radio.craft(near, 'check');
    this.say(`${near.name}: routine check of your hold. Carry on, we will come alongside.`, 'warn');
  }

  /** Settle with the police, at any station or port. */
  pay(): void {
    const { state } = this, due = state.law.fine + state.law.wanted;
    if (!state.docked || !due || state.credits < due) return;
    state.credits -= due;
    state.law = { fine: 0, since: 0, wanted: 0 };
    this.strays = 0;
    this.say(`Paid ${money(due)}. Your record is clean.`, 'good');
  }

  // --- Scanning a ship ---------------------------------------------------------

  /** Look into the hold of the picked ship. */
  read(): void {
    const { state } = this, c = this.contact!, far = 12 * specOf(state.ship).scanRange;
    if (c.known) return this.say(`${c.name}: already scanned`);
    if (this.gap(c) > far) return this.say(`Get within ${far} km of ${c.name} to scan it`, 'warn');
    state.scan = { bodyId: c.id, progress: 0 };
    this.say(`Scanning ${c.name}`);
  }

  /** One tick of that. Returns false when the scan is of something else. */
  reading(): boolean {
    const { state } = this, { scan } = state, c = this.find(scan!.bodyId);
    if (!c) return false;
    if (dot(noseOf(state.ship), normalize(sub(c.ship.position, state.ship.position))) < 0.8) { state.scan = null; this.say('Scan lost: the nose turned away', 'warn'); return true; }
    scan!.progress += (TICK * 4) / specOf(state.ship).scanTime;
    if (scan!.progress < 1) return true;
    state.scan = null;
    c.known = true;
    this.say(`${c.name}: ${c.cargo ? `${c.cargo.tonnes} t of ${commodity(c.cargo.good).name.toLowerCase()}` : 'empty hold'}${c.bounty ? `, ${money(c.bounty)} on its head` : ''}`, 'good');
    return true;
  }
}
