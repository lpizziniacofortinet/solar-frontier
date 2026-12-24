import { STARS, starNamed } from '../data/catalogue';
import { AU } from '../sim/constants';
import { type Vec3, add, addScaled, clampLength, distance, dot, fromAxisAngle, length, lookAlong, normalize, rotate, scale, sub, vec } from '../sim/math';
import { hash, pick } from '../sim/random';
import { type Route, planRoute } from '../sim/Route';
import { lightYears, placeOf } from '../sim/Sector';
import { shipGlobal } from '../sim/Navigation';
import { noseOf, specOf } from '../sim/Spacecraft';
import { Desk } from './Desk';

/** Seconds that the drive takes to charge, and that the tunnel lasts for the pilot. */
export const CHARGE = 10;
export const TUNNEL = 7;
/** Game time that goes by outside, hours for a light-year. */
export const HOURS_PER_LY = 12;
/** Percent of the tank for a jump as far as the drive can go, and for the shortest. */
const FULL = 45, LEAST = 6;
/** What a tanker asks, and what it leaves in the tank. */
export const TANKER = { price: 1200, fuel: 60 };

const angleBetween = (a: Vec3, b: Vec3): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/** The hyperdrive: where it can go, and getting there. */
export class JumpDesk extends Desk {
  private plan: { key: string; route: Route | null } = { key: '', route: null };

  /** Light-years in one jump; 0 without a drive. */
  get range(): number { return specOf(this.state.ship).jump; }
  fuelFor(ly: number): number { return LEAST + (FULL - LEAST) * Math.min(1, ly / Math.max(0.1, this.range)) ** 1.6; }

  /** Stars on the way from here, in the fewest jumps. */
  routeTo(starId: string): Route | null {
    const key = `${this.system.id}>${starId}>${this.range}`;
    if (this.plan.key !== key) this.plan = { key, route: planRoute(this.system.id, starId, this.range) };
    return this.plan.route;
  }

  /** The star that the next jump leads to. */
  get next(): string | null {
    const { star } = this.state;
    return star ? this.routeTo(star)?.stops[0] ?? null : null;
  }

  /** The way to look for a star, along the simulation's axes. */
  wayTo(starId: string): Vec3 { return normalize(sub(placeOf(starId), placeOf(this.system.id))); }

  setCourse(starId: string | null): void {
    const { state } = this;
    if (starId === this.system.id) starId = null;
    if (starId && !starNamed(starId)) return;
    if (state.jump && state.jump.phase !== 'tunnel') this.cancel();
    if (starId) {
      if (state.targetId) this.sim.setTarget(null);
      this.sim.miner.select(null);
      this.sim.fleet.pick(null);
    }
    if (state.star === starId) return;
    state.star = starId;
    if (!starId) return;
    const { name } = starNamed(starId)!, route = this.range ? this.routeTo(starId) : null;
    this.say(!this.range ? `${name} is a hyperdrive away. Shipyards sell one.` : !route ? `No way to ${name} with this drive` : `Course for ${name}: ${route.stops.length} jump${route.stops.length === 1 ? '' : 's'}`, route ? 'info' : 'warn');
  }

  /** Why the ship cannot jump now, or null. */
  get refusal(): string | null {
    const { state } = this, to = this.next;
    if (!this.range) return 'No hyperdrive fitted';
    if (!state.star) return 'Choose a star on the star map';
    if (!to) return 'No way there with this drive';
    const need = this.fuelFor(lightYears(this.system.id, to));
    return state.ship.fuel < need ? `The jump needs ${Math.ceil(need)}% fuel` : null;
  }

  /** The autopilot key, when the destination is a star. */
  begin(): void {
    const { state } = this;
    if (state.jump) return this.cancel('Jump called off');
    const no = this.refusal;
    if (no) return this.say(no, 'warn');
    if (state.docking && state.docking.phase !== 'launch') return this.say('Docking in progress. Press F to cancel it.', 'warn');
    if (state.docked || state.landed || state.docking) {
      if (!state.docking) this.sim.dockOrLaunch();
      state.docking!.thenAutopilot = true;
      return;
    }
    state.autopilot = null;
    state.scan = null;
    state.clearance = null;
    this.sim.miner.stop();
    state.cruise = state.stopping = state.circling = false;
    state.assist = true;
    state.warp.requested = Math.min(10, state.warp.requested);
    const to = this.next!, phase = this.mass ? 'clear' : 'align';
    state.jump = { to, phase, left: CHARGE };
    this.say(phase === 'clear' ? `Too close to ${this.system.get(this.mass!.id).name} to jump: moving away first` : `Turning to ${starNamed(to)!.name}`, 'good');
  }

  cancel(why = 'Jump called off'): void {
    if (!this.state.jump || this.state.jump.phase === 'tunnel') return;
    this.state.jump = null;
    this.state.stopping = true;
    this.say(why, 'warn');
  }

  /** The body that is too near for a jump, and the way out from it. */
  private get mass(): { id: string; out: Vec3 } | null {
    const at = shipGlobal(this.state, this.sim.eph);
    for (const body of this.system.bodies) {
      if (body.kind === 'port') continue;
      const from = sub(at, this.sim.eph.position[body.id]), d = length(from);
      if (d < (body.kind === 'station' ? 6 : body.radius * (body.kind === 'star' ? 4 : 2))) return { id: body.id, out: scale(from, 1 / (d || 1)) };
    }
    return null;
  }

  /** What the engines do on the way to a jump. */
  steer(dt: number): { dv: Vec3; heading: Vec3 } {
    const { state, system } = this, { ship } = state, jump = state.jump!, mass = this.mass, { acceleration } = specOf(ship);
    if (jump.phase === 'clear' && mass) {
      // Out of a station's traffic slowly, and away from a world as hard as it goes.
      const small = system.get(mass.id).kind === 'station', way = small ? mass.out : normalize(add(mass.out, scale(this.wayTo(jump.to), 0.3)));
      const facing = Math.max(0.15, 1 - angleBetween(noseOf(ship), way));
      return { dv: clampLength(sub(scale(way, small ? 0.6 : 400), ship.velocity), acceleration * facing * dt), heading: way };
    }
    return { dv: clampLength(scale(ship.velocity, -1), acceleration * 0.6 * dt), heading: this.wayTo(jump.to) };
  }

  /** Once a tick. Returns whether the ship is in the tunnel, where nothing else happens. */
  step(dt: number): boolean {
    const { state } = this, { jump, ship } = state;
    if (!jump) return false;
    if (jump.phase === 'tunnel') {
      jump.left -= dt;
      if (jump.left > 0 || !this.ready) return true;
      state.jump = null;
      this.arrived(jump.wrong);
      return false;
    }
    if (this.sim.fleet.snared) jump.left = CHARGE;
    if (jump.phase === 'clear') {
      if (!this.mass) { jump.phase = 'align'; this.say(`Clear. Turning to ${starNamed(jump.to)!.name}`); }
      return false;
    }
    const off = angleBetween(noseOf(ship), this.wayTo(jump.to));
    if (jump.phase === 'align') {
      if (off < 0.03 && !this.mass) { jump.phase = 'charge'; jump.left = CHARGE; this.say(`Hyperdrive charging: ${starNamed(jump.to)!.name}`, 'good'); }
      return false;
    }
    jump.left -= dt;
    if (jump.left <= 0) this.leap(jump.to);
    return false;
  }

  /** The view may ask for more time in the tunnel, until it has drawn the worlds at the other end. */
  ready = true;

  /** Chance that a jump goes wrong. */
  riskOf(starId: string): number {
    const { ship } = this.state, far = lightYears(this.system.id, starId) / this.range;
    return 0.01 + (ship.hull < 60 ? 0.0015 * (60 - ship.hull) : 0) + (far > 0.96 ? 0.03 : 0) + (this.sim.fleet.hostiles.length ? 0.04 : 0);
  }

  private leap(to: string): void {
    const { state, system } = this, { ship, career } = state, from = system.id, ly = lightYears(from, to), seed = `${from}.${to}.${Math.floor(state.time)}`;
    const wrong = hash(seed) < this.riskOf(to);
    // Some of them come out at another star, where there is at least a port, and the rest far out in the dark.
    const others = STARS.filter((s) => s.people && s.id !== to && s.id !== from && lightYears(to, s.id) < 7);
    const end = wrong && others.length && hash(`${seed}.where`) < 0.4 ? pick(others, seed).id : to;
    ship.fuel = Math.max(0, ship.fuel - this.fuelFor(ly));
    state.time += ly * HOURS_PER_LY * 3600;
    career.jumps++;
    career.light += ly;
    this.sim.travel(end);
    this.place(from, wrong && end === to);
    if (wrong) ship.hull = Math.max(8, ship.hull - 6 - 14 * hash(`${seed}.harm`));
    state.jump = { to: end, phase: 'tunnel', left: TUNNEL, wrong };
    if (!state.stars.includes(end)) state.stars.push(end);
  }

  /** Come out in open space, on the side that the ship came from. */
  private place(from: string, far: boolean): void {
    const { state, system, sim } = this, { ship } = state;
    const main = system.stations[0]?.body.parent ?? system.bodies[1].id, home = system.get(main).planet, there = sim.eph.position[home.id], r = length(there);
    const side = rotate(fromAxisAngle(vec(0, 1, 0), 0.35), scale(there, 1 / r)), back = this.wayTo(from);
    const at = far ? scale(normalize(add(side, back)), 28 * AU) : add(scale(side, Math.max(r * 0.8, system.sun.radius * 9)), scale(back, r * 0.12));
    ship.refId = system.sun.id;
    ship.position = at;
    ship.velocity = vec();
    ship.angularVelocity = vec();
    ship.thrust = 0;
    ship.attitude = lookAlong(normalize(addScaled(normalize(sub(there, at)), vec(0, 1, 0), 0.05)));
    // The cloud closes behind the ship.
    state.cloud = { at: addScaled(at, normalize(sub(at, there)), 7), time: state.time };
  }

  private arrived(wrong = false): void {
    const { state, system } = this, { star } = system;
    this.sim.radio.arrived(wrong);
    if (state.star === system.id) state.star = null;
    const left = state.star ? this.routeTo(state.star)?.stops.length ?? 0 : 0;
    if (wrong) this.say(`Misjump! You are ${length(state.ship.position) > 20 * AU ? 'far out at' : 'at'} ${star.name}. Hull ${Math.round(state.ship.hull)}%.`, 'warn');
    else if (left) this.say(`${star.name}. ${left} more jump${left > 1 ? 's' : ''} to ${starNamed(state.star!)!.name}: press P for the next.`, 'good');
    else this.say(`Welcome to ${star.name}${star.people ? '' : '. Nobody lives here'}`, 'good');
    if (!state.star) {
      const job = state.missions.active.map((m) => m.stops[m.progress] ?? m.to).find((id) => system.has(id));
      if (job) this.sim.setTarget(job);
    }
  }

  // --- Out of fuel ------------------------------------------------------------

  /** What B offers a ship that is stuck where nobody sells fuel. */
  get offer(): string | null {
    const { state, system } = this;
    if (system.stations.length || !this.range || state.docked || state.jump || state.autopilot) return null;
    const nearest = Math.min(...STARS.filter((s) => s.id !== system.id && lightYears(system.id, s.id) <= this.range).map((s) => this.fuelFor(lightYears(system.id, s.id))));
    return state.ship.fuel < Math.min(nearest, 100) ? `call a tanker, ${Math.min(TANKER.price, state.credits).toLocaleString('en-GB')} cr` : null;
  }

  callTanker(): boolean {
    if (!this.offer) return false;
    const { state } = this, paid = Math.min(TANKER.price, state.credits);
    state.credits -= paid;
    state.time += 9 * 3600;
    this.sim.eph = this.system.ephemeris(state.time);
    state.ship.fuel = Math.max(state.ship.fuel, TANKER.fuel);
    this.sim.radio.tanker();
    this.say(`A tanker came after nine hours. Tank at ${TANKER.fuel}% for ${paid.toLocaleString('en-GB')} cr.`, 'good');
    return true;
  }

  /** How far the pilot stands from a place, in light-years. */
  awayFrom(starId: string): number { return distance(placeOf(this.system.id), placeOf(starId)); }
}
