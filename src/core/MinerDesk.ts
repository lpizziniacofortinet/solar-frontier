import { commodity } from '../data/commodities';
import { LANDING_RANGE } from '../sim/Landing';
import { ROCK_KINDS, type Rock, nextTonne, rockAt, rockRadius } from '../sim/Asteroids';
import { TICK } from '../sim/constants';
import { load } from '../sim/Inventory';
import { addScaled, conjugate, cross, distance, dot, length, normalize, rotate, scale, sub } from '../sim/math';
import {
  type Ground, MAX_RIGS, RIG_LOAD, RIG_PRICE, RIG_REACH, RIG_RETURN, RIG_SPACING, type Rig, apart, freshRig, groundAt, richnessName, storedIn, unloadRig,
} from '../sim/Rigs';
import { shipGlobal, shipGlobalVelocity } from '../sim/Navigation';
import { noseOf, specOf } from '../sim/Spacecraft';
import { Desk } from './Desk';

/** How far the laser cuts and the scanner reads a rock, from its surface, km. */
export const CUT_RANGE = 1.5;
export const ASSAY_RANGE = 25;

/** Where the chosen rock is, seen from the ship. */
export interface RockFix {
  rock: Rock;
  /** km to its surface, and closing speed, km/s. */
  gap: number;
  closing: number;
  /** The nose points at it. */
  facing: boolean;
  /** Tonnes left, once it has been read. */
  left: number;
  known: boolean;
}

/** Cutting asteroids, and rigs that dig on the ground. */
export class MinerDesk extends Desk {
  // --- Asteroids -----------------------------------------------------------

  select(id: string | null): void {
    const { state } = this;
    if (id === state.rock) return;
    this.stop();
    if (state.scan && !this.system.has(state.scan.bodyId)) state.scan = null;
    const rock = id ? rockAt(id) : null;
    state.rock = rock?.id ?? null;
    if (rock) this.say(`Rock ${rock.name} picked${state.assayed.includes(rock.id) ? '' : '. Press R close by to see what it is made of.'}`);
  }

  get fix(): RockFix | null {
    const { state } = this, rock = state.rock ? rockAt(state.rock) : null;
    if (!rock) return null;
    const to = sub(rock.at, shipGlobal(state, this.sim.eph)), d = length(to), way = scale(to, 1 / (d || 1));
    const nose = noseOf(state.ship), miss = length(addScaled(to, nose, -dot(to, nose)));
    return {
      rock, gap: Math.max(0, d - rockRadius(rock, scale(way, -1), state.time)), closing: dot(shipGlobalVelocity(state, this.sim.eph), way),
      facing: dot(to, nose) > 0 && miss < rock.size * 0.75, left: Math.max(0, rock.tonnes - (state.mined[rock.id] ?? 0)), known: state.assayed.includes(rock.id),
    };
  }

  /** Read what the chosen rock is made of, with the ordinary scanner. */
  assay(): void {
    const { state } = this, fix = this.fix;
    if (!fix) return;
    if (fix.known) return this.say(`${fix.rock.name}: ${ROCK_KINDS[fix.rock.kind].name.toLowerCase()}, ${fix.left} t left`);
    if (fix.gap > ASSAY_RANGE * specOf(state.ship).scanRange) return this.say(`Get within ${ASSAY_RANGE * specOf(state.ship).scanRange} km of ${fix.rock.name} to scan it`, 'warn');
    if (!fix.facing) return this.say(`Point the nose at ${fix.rock.name} to scan it`, 'warn');
    state.scan = { bodyId: fix.rock.id, progress: 0 };
    this.say(`Scanning ${fix.rock.name}`);
  }

  /** One tick of that. */
  readRock(): void {
    const { state } = this, { scan } = state, fix = this.fix;
    if (!scan) return;
    if (!fix || fix.rock.id !== scan.bodyId || !fix.facing) { state.scan = null; return this.say('Scan lost: the nose turned away', 'warn'); }
    scan.progress += (TICK * 3) / specOf(state.ship).scanTime;
    if (scan.progress < 1) return;
    state.scan = null;
    state.assayed = [...state.assayed, fix.rock.id].slice(-120);
    const { name, goods } = ROCK_KINDS[fix.rock.kind];
    this.say(`${fix.rock.name}: ${name.toLowerCase()}, ${fix.left} t of ${goods.filter(([, s]) => s >= 0.1).map(([g]) => commodity(g).name.toLowerCase()).join(' and ')}`, 'good');
  }

  /** The mining key: the laser in flight, and rigs on the ground. */
  use(): void {
    const { state } = this;
    if (state.landed && !state.docked) return this.nearRig ? this.collect() : this.deploy();
    if (state.drill !== null) { this.stop(); return this.say('Mining laser off'); }
    if (!specOf(state.ship).cutter) return this.say('No mining laser fitted. Stations and ports fit one (U).', 'warn');
    const fix = this.fix;
    if (!fix) return this.say('Pick a rock first: point at one in the asteroid belt and press T', 'warn');
    if (fix.gap > CUT_RANGE) return this.say(`Get within ${CUT_RANGE} km of ${fix.rock.name}. Cruise (J) stops in range.`, 'warn');
    if (!fix.facing) return this.say(`Point the nose at ${fix.rock.name}`, 'warn');
    if (!fix.left) return this.say(`${fix.rock.name} is worked out`, 'warn');
    if (this.sim.trade.cargoFree < 1) return this.say('The hold is full', 'warn');
    state.drill = 0;
    if (!fix.known) state.assayed = [...state.assayed, fix.rock.id].slice(-120);
    this.say(`Cutting ${fix.rock.name}: ${ROCK_KINDS[fix.rock.kind].name.toLowerCase()}`, 'good');
  }

  stop(): void { this.state.drill = null; }

  step(): void {
    const { state } = this;
    if (state.rock && (state.ship.refId !== 'sun' || distance(rockAt(state.rock)!.at, shipGlobal(state, this.sim.eph)) > 1500)) this.select(null);
    if (state.drill === null) return;
    const fix = this.fix;
    const end = (text: string, level: 'good' | 'warn') => { this.stop(); this.say(text, level); };
    if (!fix || state.autopilot || this.sim.berth) return this.stop();
    if (fix.gap > CUT_RANGE * 1.1) return end('Laser off: too far from the rock', 'warn');
    if (!fix.facing) return end('Laser off: the nose turned away', 'warn');
    state.drill += TICK * specOf(state.ship).cutter;
    if (state.drill < 1) return;
    state.drill -= 1;
    const taken = state.mined[fix.rock.id] ?? 0, good = nextTonne(fix.rock, taken);
    load(state.cargo, good, 1, 0);
    // Taken out and put back, so that the rocks worked last are the last to be forgotten.
    delete state.mined[fix.rock.id];
    state.mined[fix.rock.id] = taken + 1;
    const worked = Object.keys(state.mined);
    if (worked.length > 200) delete state.mined[worked[0]];
    state.career.mined++;
    state.guide.mined = true;
    if (fix.left <= 1) return end(`${fix.rock.name} is worked out`, 'good');
    if (this.sim.trade.cargoFree < 1) return end('Hold full. Take it to a station that pays well.', 'good');
  }

  // --- Rigs ----------------------------------------------------------------

  /** The place where the ship stands in open country, in the world's own axes. */
  private get standing() {
    const { landed, docked } = this.state;
    return landed && !docked ? { body: this.system.get(landed.bodyId), site: normalize(landed.position) } : null;
  }

  /** What lies under the ship, when it stands on ground that may be mined. */
  get ground(): Ground | null { const at = this.standing; return at && groundAt(at.body, at.site); }

  /** The rig that the ship stands beside. */
  get nearRig(): Rig | null {
    const at = this.standing;
    return at ? this.state.rigs.find((r) => r.bodyId === at.body.id && apart(r.site, at.site, at.body.radius) < RIG_REACH) ?? null : null;
  }

  /** Why a rig cannot be set up here, or null when it can. */
  refusal(): string | null {
    const { state } = this, at = this.standing;
    if (!at) return 'Land in open country to set up a rig';
    if (!this.ground) return `Mining is not allowed on ${at.body.name}`;
    if (!state.rigsAboard) return 'No rig on board. Any station sells them (Y).';
    if (state.rigs.length >= MAX_RIGS) return `Your licence covers ${MAX_RIGS} rigs`;
    if (state.rigs.some((r) => r.bodyId === at.body.id && apart(r.site, at.site, at.body.radius) < RIG_SPACING)) return `Another rig is digging here. Go ${RIG_SPACING} km further.`;
    return null;
  }

  deploy(): void {
    const { state } = this, no = this.refusal();
    if (no) return this.say(no, 'warn');
    const { body, site } = this.standing!, ground = this.ground!;
    // Beside the ship, clear of its legs.
    const right = rotate(state.landed!.attitude, { x: 1, y: 0, z: 0 }), beside = normalize(addScaled(site, right, 0.045 / body.radius));
    state.rigsAboard--;
    state.rigs.push(freshRig(1 + Math.max(0, ...state.rigs.map((r) => r.id)), body.id, beside, ground, state.time));
    state.guide.mined = true;
    this.say(`Rig set up. ${commodity(ground.good).name} (${ground.note}), ${richnessName(ground.richness)} ground: ${(ground.rate * 24).toFixed(1)} t a day.`, 'good');
  }

  collect(): void {
    const { state } = this, rig = this.nearRig;
    if (!rig) return;
    const ready = Math.floor(storedIn(rig, state.time) + 1e-6), name = commodity(rig.good).name.toLowerCase();
    if (!ready) return this.say(rig.left < 1 ? 'This seam is worked out. Fold the rig up (Y) and try elsewhere.' : `Nothing in the bunker yet. It digs ${(rig.rate * 24).toFixed(1)} t of ${name} a day.`);
    const tonnes = Math.min(ready, this.sim.trade.cargoFree);
    if (tonnes < 1) return this.say('The hold is full', 'warn');
    unloadRig(rig, tonnes, state.time);
    load(state.cargo, rig.good, tonnes, 0);
    state.career.mined += tonnes;
    this.say(`Loaded ${tonnes} t of ${name} from the rig`, 'good');
  }

  /** Fold up the rig beside the ship and take it along. */
  pack(): void {
    const { state } = this, rig = this.nearRig;
    if (!rig) return;
    if (this.sim.trade.cargoFree < RIG_LOAD) return this.say(`A rig needs ${RIG_LOAD} t of room`, 'warn');
    state.rigs = state.rigs.filter((r) => r !== rig);
    state.rigsAboard++;
    this.say('Rig folded up and stowed', 'good');
  }

  buyRig(): void {
    const { state } = this;
    if (!state.docked || state.credits < RIG_PRICE || this.sim.trade.cargoFree < RIG_LOAD) return;
    state.credits -= RIG_PRICE;
    state.rigsAboard++;
    this.say('Mining rig in the hold. Land in open country and press B to set it up.', 'good');
  }

  sellRig(): void {
    const { state } = this;
    if (!state.docked || !state.rigsAboard) return;
    state.rigsAboard--;
    state.credits += RIG_RETURN;
    this.say(`Rig handed back for ${RIG_RETURN.toLocaleString('en-GB')} cr`);
  }

  /** The nearest rig that is close enough to land beside without being asked. */
  get rigInRange(): Rig | null {
    const { state } = this, body = this.system.get(state.ship.refId);
    const here = state.rigs.length ? normalize(rotate(conjugate(this.system.orientation(body, this.sim.eph)), state.ship.position)) : null;
    if (!here || length(state.ship.position) - body.radius > LANDING_RANGE) return null;
    return state.rigs.filter((r) => r.bodyId === body.id && apart(r.site, here, body.radius) < LANDING_RANGE)
      .sort((a, b) => distance(a.site, here) - distance(b.site, here))[0] ?? null;
  }

  /** A clear spot to come down beside a rig. */
  beside(rig: Rig) {
    const body = this.system.get(rig.bodyId), way = normalize(cross(rig.site, Math.abs(rig.site.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 }));
    return normalize(addScaled(rig.site, way, 0.05 / body.radius));
  }
}
