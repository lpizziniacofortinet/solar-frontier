import {
  type ControlInput, type GameEvent, type GameState, createState, neutralControls,
} from './GameState';
import {
  MAX_SUBSTEP, MAX_SUBSTEPS, SYSTEM_EDGE, TICK, WARP_LEVELS, fromDate,
} from '../sim/constants';
import {
  type ManualFlight, circularVelocity, fuelFor, gravityAt, manualThrust, stepAttitude, turnTowards,
} from '../sim/FlightPhysics';
import {
  type Quat, type Vec3, add, addScaled, distance, dot, length, lerp, lookAlong, nlerp, normalize,
  rotate, scale, sub, vec, fromAxisAngle, clampLength, conjugate, cross, multiply,
} from '../sim/math';
import { commodity } from '../data/commodities';
import { SURVEYS } from '../data/surveys';
import { type UpgradeKind, upgrade } from '../data/upgrades';
import {
  type ActiveMission, type Mission, MAX_JOBS, berth, freight, nextStop, offersAt, payFor, rankOf,
} from '../sim/Missions';
import { fuelPricePerPercent, listing, quote, recordTrade, REPAIR_COST } from '../sim/Economy';
import { cargoTonnes, held, load, unload } from '../sim/Inventory';
import { LANDING_SPEED, PORT_RANGE, landingGuidance, standingRadius } from '../sim/Landing';
import {
  type SurfaceFix, HIGHEST, LEGS, carry, groundGuard, groundRadius, heldFrame, isLow, landingSpot, levelWings, spinOf, surfaceFix,
} from '../sim/Surface';
import { isSolid, portSites } from '../sim/Terrain';
import { DOCKING_RANGE, DOCKING_SPEED, DOCK_DISTANCE, dockingAxis, dockingGuidance } from '../sim/Stations';
import { courseTo, guide, shipGlobal, shipGlobalVelocity, tripFuel } from '../sim/Navigation';
import { type Ephemeris, SolarSystem } from '../sim/SolarSystem';
import { LIMP, SPACECRAFT, WAYFARER, specOf, noseOf } from '../sim/Spacecraft';
import { warpLimit } from '../sim/TimeControl';

/** New games start here, with Mars a comfortable first trip away. */
export const START_TIME = fromDate(Date.UTC(3201, 5, 1, 9));

const called = (body: { id: string; name: string }): string => (body.id === 'moon' ? 'the Moon' : body.name);

/** Ship and world for one drawn frame, between two physics ticks. */
export interface Snapshot {
  eph: Ephemeris;
  shipPosition: Vec3;
  attitude: Quat;
}

/**
 * Owns the game state and is the only thing that changes it. The interface calls
 * its command methods; the engine calls tick() at a fixed 60 Hz.
 */
export class Simulation {
  readonly system = new SolarSystem();
  state: GameState;
  eph: Ephemeris;
  input: ControlInput = neutralControls();
  mapOpen = false;
  /** Controls after the station and the edge of the system have had their say. */
  private applied: ControlInput = neutralControls();
  /** Messages for the interface, which empties the list as it shows them. */
  events: GameEvent[] = [];

  private previous: { time: number; position: Vec3; attitude: Quat; refId: string };

  constructor(saved?: GameState) {
    this.state = saved && this.sanitize(saved) ? saved : this.newState();
    this.eph = this.system.ephemeris(this.state.time);
    this.previous = this.capture();
  }

  /** Reject saves whose core frame or berth no longer exists, and clear stale optional references. */
  private sanitize(s: GameState): boolean {
    const { system } = this;
    if (!system.has(s.ship.refId) || !SPACECRAFT[s.ship.specId]) return false;
    if (s.docked && !system.has(s.docked)) return false;
    if (s.landed && !system.has(s.landed.bodyId)) return false;
    if (s.targetId && !system.has(s.targetId)) s.targetId = null;
    if (s.docking && !system.has(s.docking.stationId)) s.docking = null;
    if (s.scan && !system.has(s.scan.bodyId)) s.scan = null;
    if (s.autopilot?.waypoint && !system.has(s.autopilot.waypoint.bodyId)) s.autopilot.waypoint = null;
    if (s.autopilot && !s.targetId) s.autopilot = null;
    return true;
  }

  private newState(): GameState {
    const state = createState(START_TIME);
    this.placeNear(state, 'earth');
    return state;
  }

  /** Begin a new game in place. */
  reset(): void {
    this.state = this.newState();
    this.eph = this.system.ephemeris(this.state.time);
    this.previous = this.capture();
    this.events = [];
  }

  /** Carry on with another saved flight. Returns false, and changes nothing, when it cannot be flown. */
  load(saved: GameState): boolean {
    if (!this.sanitize(saved)) return false;
    this.state = saved;
    this.eph = this.system.ephemeris(saved.time);
    this.previous = this.capture();
    this.events = [];
    return true;
  }

  /** Park beside a body with its sunlit side in view. */
  private placeNear(state: GameState, id: string): void {
    const body = this.system.get(id);
    const eph = this.system.ephemeris(state.time);
    const toSun = normalize(scale(eph.position[id], -1));
    const offset = rotate(fromAxisAngle(vec(0, 1, 0), 0.95), toSun);
    const direction = normalize(add(offset, vec(0, 0.22, 0)));
    const { ship } = state;
    ship.refId = id;
    ship.position = scale(direction, body.standoff);
    ship.velocity = vec();
    ship.angularVelocity = vec();
    ship.thrust = 0;
    // Look a little past the planet so that it sits to one side.
    ship.attitude = lookAlong(rotate(fromAxisAngle(vec(0, 1, 0), 0.3), scale(direction, -1)));
  }

  // --- Commands -----------------------------------------------------------

  setTarget(id: string | null): void {
    const { state } = this;
    if (id !== null && !this.system.has(id)) return;
    if (state.targetId === id) return;
    if (state.docking) state.docking.thenAutopilot = false;
    if (state.autopilot) this.disengage('Autopilot off: destination changed');
    state.targetId = id;
    if (id) {
      state.guide.target = true;
      this.say(`Destination: ${this.system.get(id).name}`);
    }
  }

  toggleAutopilot(): void {
    const { state } = this;
    if (state.autopilot) return this.disengage('Autopilot off');
    if (!state.targetId) return this.say('Choose a destination first (Tab or M)', 'warn');
    const target = this.system.get(state.targetId);
    const gap = distance(shipGlobal(state, this.eph), this.eph.position[target.id]);
    if (target.isNear(gap)) return this.say(`Already at ${target.name}`);
    if (state.docking && state.docking.phase !== 'launch') return this.say('Docking in progress. Press F to cancel it.', 'warn');
    if (state.docked || state.landed || state.docking) {
      // Leave first; the autopilot takes over at the gate.
      if (!state.docking) this.launch();
      state.docking!.thenAutopilot = true;
      return;
    }
    if (this.surface && this.surface.height < 5) {
      // Gain height before setting off across the hills.
      state.docking = { ...this.takeOff(), thenAutopilot: true };
      state.cruise = state.stopping = state.circling = false;
      return this.say('Climbing clear of the ground first');
    }
    state.autopilot = { phase: 'align', waypoint: null };
    state.cruise = state.circling = false;
    state.stopping = false;
    state.guide.autopilot = true;
    this.say(`Autopilot on: ${target.name}`, 'good');
    const course = courseTo(target.id, state, this.system, this.eph);
    if (tripFuel(course.remaining, state) > state.ship.fuel) {
      this.say('Not enough fuel for full speed. The ship will limp part of the way.', 'warn');
    }
  }

  toggleCruise(): void {
    const { state } = this;
    if (this.berthed()) return;
    if (state.autopilot) this.disengage('Autopilot off');
    state.cruise = !state.cruise;
    state.stopping = state.circling = false;
    this.say(state.cruise ? 'Cruise on: flying where the nose points' : 'Cruise off');
  }

  toggleAssist(): void {
    const { state } = this;
    state.assist = !state.assist;
    state.cruise = state.circling = false;
    this.say(state.assist ? 'Flight assist on' : 'Flight assist off: gravity and drift apply',
      state.assist ? 'info' : 'warn');
  }

  stop(): void {
    const { state } = this;
    if (state.docked || state.landed || state.docking?.phase === 'launch') return;
    if (state.docking) return this.dockOrLaunch();
    if (state.autopilot) this.disengage('Autopilot off');
    state.cruise = state.circling = false;
    state.stopping = true;
  }

  changeWarp(direction: 1 | -1): void {
    const { warp, guide } = this.state;
    // Slowing down starts from the setting in effect, so the key always does something.
    const from = direction < 0 ? Math.min(warp.requested, warp.effective * 10) : warp.requested;
    const i = WARP_LEVELS.findIndex((l) => l >= from);
    warp.requested = WARP_LEVELS[Math.min(WARP_LEVELS.length - 1, Math.max(0, i + direction))];
    if (warp.requested > 1) guide.warp = true;
  }

  setWarp(level: number): void {
    this.state.warp.requested = level;
    if (level > 1) this.state.guide.warp = true;
  }

  /** The docking key: request docking, cancel it, or launch, whichever applies. */
  dockOrLaunch(): void {
    const { state, system } = this;
    if (state.docked || state.landed) return this.launch();
    if (state.docking) {
      if (state.docking.phase === 'launch') return;
      const landing = !!state.docking.site;
      state.docking = null;
      state.stopping = true;
      return this.say(landing ? 'Landing cancelled' : 'Docking cancelled', 'warn');
    }
    const ref = system.get(state.ship.refId);
    if (this.canLand) return this.land();
    if (ref.kind !== 'station' || length(state.ship.position) > DOCKING_RANGE) {
      return this.say(`Nowhere to dock or land here. Set course for a station or a world with solid ground.`, 'warn');
    }
    if (length(state.ship.velocity) > DOCKING_SPEED) return this.say(`${ref.name}: request refused, slow down first (X)`, 'warn');
    if (state.autopilot) state.autopilot = null;
    state.cruise = state.stopping = state.circling = false;
    state.scan = null;
    state.docking = { stationId: ref.id, phase: 'gate', thenAutopilot: false };
    this.say(`${ref.name}: docking approved, hands off the controls`, 'good');
  }

  /** What the surface instruments read in low flight or on the ground. */
  get surface(): SurfaceFix | null { return surfaceFix(this.state.ship, this.system, this.eph); }

  /** Whether the landing computer could take the ship down from here. */
  get canLand(): boolean {
    const { ship } = this.state;
    const body = this.system.get(ship.refId);
    return isSolid(body.id) && length(ship.position) < body.standoff * 1.3;
  }

  /** The port close enough to land at, if any. */
  get portInRange(): string | null {
    const { ship } = this.state;
    const body = this.system.get(ship.refId);
    if (!isSolid(body.id)) return null;
    let best: string | null = null, least = PORT_RANGE;
    for (const { id } of portSites(body.id, body.radius)) {
      const d = distance(ship.position, sub(this.eph.position[id], this.eph.position[body.id]));
      if (d < least) { least = d; best = id; }
    }
    return best;
  }

  private land(): void {
    const { state, system } = this;
    const { ship } = state;
    const body = system.get(ship.refId);
    const portId = this.portInRange;
    const orientation = system.orientation(body, this.eph);
    const site = portId ? portSites(body.id, body.radius).find((p) => p.id === portId)!.dir
      : landingSpot(body, normalize(rotate(conjugate(orientation), ship.position)));
    if (!site) return this.say(`Only sea below. Fly on to land, or set course for a port on ${body.name}.`, 'warn');
    if (length(sub(ship.velocity, cross(spinOf(body), ship.position))) > LANDING_SPEED) return this.say('Too fast to land, slow down first (X)', 'warn');
    state.autopilot = null;
    state.cruise = state.stopping = state.circling = false;
    state.assist = true;
    state.scan = null;
    state.docking = { stationId: portId ?? body.id, site, phase: 'gate', thenAutopilot: false };
    this.say(portId ? `${system.get(portId).name}: landing approved, hands off the controls` : `Landing on ${called(body)}, hands off the controls`, 'good');
  }

  /** A landing in reverse, from wherever the ship is. */
  private takeOff(): NonNullable<GameState['docking']> {
    const { ship } = this.state;
    const body = this.system.get(ship.refId);
    return { stationId: this.state.docked ?? body.id, site: normalize(rotate(conjugate(this.system.orientation(body, this.eph)), ship.position)), phase: 'launch', thenAutopilot: false };
  }

  private launch(): void {
    const { state, system } = this;
    if (state.landed) {
      state.docking = this.takeOff();
      state.docked = state.landed = null;
      return this.say(`Taking off from ${system.get(state.docking.stationId).name}`);
    }
    state.docking = { stationId: state.docked!, phase: 'launch', thenAutopilot: false };
    state.docked = null;
    this.say(`Leaving ${system.get(state.docking.stationId).name}`);
  }

  /** True, with a hint, while the station has hold of the ship. */
  private berthed(): boolean {
    if (this.state.docked) this.say('Docked. Press F to launch.');
    else if (this.state.landed) this.say('On the ground. Press F to take off.');
    return !!(this.state.docked || this.state.landed || this.state.docking);
  }

  // --- Station services ---------------------------------------------------

  get cargoFree(): number {
    return specOf(this.state.ship).cargo - cargoTonnes(this.state.cargo) - freight(this.state.missions.active);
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
    if (!state.docked) return { fuel: 0, hull: 0 };
    return {
      fuel: Math.ceil((100 - state.ship.fuel) * fuelPricePerPercent(state.market, state.docked, state.time)
        * (specOf(state.ship).deltaV / WAYFARER.deltaV)),
      hull: Math.ceil((100 - state.ship.hull) * REPAIR_COST),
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

  // --- Shipyard -------------------------------------------------------------

  buyUpgrade(kind: UpgradeKind): void {
    const { state } = this;
    const { ship } = state;
    const level = ship.upgrades[kind] ?? 0;
    const next = upgrade(kind).levels[level];
    if (!state.docked || !next || state.credits < next.price) return;
    const before = specOf(ship).deltaV;
    state.credits -= next.price;
    ship.upgrades = { ...ship.upgrades, [kind]: level + 1 };
    // A bigger tank holds the same fuel as before, so it reads less full.
    ship.fuel *= before / specOf(ship).deltaV;
    state.guide.upgraded = true;
    this.say(`${upgrade(kind).name} fitted: ${next.effect}`, 'good');
  }

  // --- Missions -------------------------------------------------------------

  /** Jobs on the board where the ship is docked. */
  offers(): Mission[] {
    const { state } = this;
    return state.docked ? offersAt(this.system, state.docked, state.time).filter((m) => !state.missions.taken.includes(m.id)) : [];
  }

  /** Why a job cannot be taken, or null when it can. */
  refusal(m: Mission): string | null {
    const { state } = this;
    if (state.reputation < m.standing) return `For ${rankOf(m.standing).toLowerCase()} pilots only`;
    if (state.missions.active.length >= MAX_JOBS) return `${MAX_JOBS} jobs at most`;
    if (berth(m) > this.cargoFree) return `Needs ${berth(m)} t free, you have ${this.cargoFree} t`;
    return null;
  }

  acceptMission(id: string): void {
    const { state } = this;
    const m = this.offers().find((o) => o.id === id);
    if (!m || this.refusal(m)) return;
    state.missions.taken = [...state.missions.taken, id].slice(-80);
    state.missions.active.push({ ...m, reward: payFor(m, state.reputation), accepted: state.time, deadline: state.time + m.allowance, progress: 0 });
    state.missions.active.sort((a, b) => a.deadline - b.deadline);
    state.guide.job = true;
    if (m.kind !== 'collection') this.setTarget(nextStop(m));
    this.say('Job accepted', 'good');
  }

  abandonMission(id: string): void {
    const m = this.state.missions.active.find((j) => j.id === id);
    if (m) this.endMission(m, false, 'given up');
  }

  /** Hand over goods that a station asked for. */
  handOver(id: string): void {
    const { state } = this;
    const m = state.missions.active.find((j) => j.id === id);
    if (!m || m.kind !== 'collection' || state.docked !== m.to || held(state.cargo, m.good!) < m.tonnes) return;
    unload(state.cargo, m.good!, m.tonnes);
    this.endMission(m, true);
  }

  private endMission(m: ActiveMission, success: boolean, why = 'failed'): void {
    const { state } = this;
    const { missions } = state;
    missions.active = missions.active.filter((j) => j !== m);
    missions.record = [{ kind: m.kind, from: m.from, to: m.to, reward: success ? m.reward : 0, time: state.time, success }, ...missions.record].slice(0, 20);
    state.reputation = Math.min(100, Math.max(0, state.reputation + (success ? m.honour : -4)));
    if (!success) return this.say(`Job for ${this.system.get(m.from).name} ${why}`, 'warn');
    missions.completed++;
    state.credits += m.reward;
    state.guide.jobDone = true;
    this.say(`Job done for ${this.system.get(m.from).name}: ${m.reward.toLocaleString('en-GB')} cr`, 'good');
  }

  /** Jobs that end by docking at their destination. */
  private settleMissions(stationId: string): void {
    for (const m of [...this.state.missions.active]) {
      if (m.to === stationId && m.kind !== 'race' && m.kind !== 'collection' && m.progress >= m.stops.length) this.endMission(m, true);
    }
  }

  private watchMissions(): void {
    const { state } = this;
    for (const m of [...state.missions.active]) {
      if (state.time > m.deadline) { this.endMission(m, false, 'ran out of time'); continue; }
      if (m.kind !== 'race' || m.stops[m.progress] !== state.ship.refId) continue;
      const body = this.system.get(state.ship.refId);
      if (!body.isNear(length(state.ship.position))) continue;
      m.progress++;
      if (m.progress === m.stops.length) this.endMission(m, true);
      else this.say(`${body.name} passed. Next: ${this.system.get(m.stops[m.progress]).name}`, 'good');
    }
  }

  // --- Scanning -------------------------------------------------------------

  /** The body in scanning range, if any. */
  get scannable(): string | null {
    const { ship } = this.state;
    const body = this.system.get(ship.refId);
    if (!SURVEYS[body.id] || this.berth) return null;
    return length(ship.position) <= body.standoff * 1.5 * specOf(ship).scanRange ? body.id : null;
  }

  /** Whether a scan would bring anything new: data to sell, or a job's results. */
  wantsScan(id: string): boolean {
    return !this.state.surveys[id] || this.state.missions.active.some((m) => m.kind === 'survey' && m.progress === 0 && m.stops[0] === id);
  }

  toggleScan(): void {
    const { state } = this;
    if (state.scan) { state.scan = null; return this.say('Scan stopped'); }
    const id = this.scannable;
    if (!id) return this.say('Nothing in scanning range. Fly to a planet or moon first.', 'warn');
    const { name } = this.system.get(id);
    if (!this.wantsScan(id)) return this.say(`${name} is already in your survey log`);
    if (!this.facing) return this.say(`Point the nose at ${name} to scan it`, 'warn');
    state.scan = { bodyId: id, progress: 0 };
    this.say(`Scanning ${name}. Keep the nose on it.`);
  }

  /** Whether the nose is within 30 degrees of the reference body. */
  private get facing(): boolean {
    const { ship } = this.state;
    return dot(noseOf(ship), normalize(scale(ship.position, -1))) > 0.86;
  }

  private stepScan(): void {
    const { state } = this;
    const { scan } = state;
    if (!scan) return;
    const { name } = this.system.get(scan.bodyId);
    if (this.scannable !== scan.bodyId || !this.facing) {
      state.scan = null;
      return this.say(`Scan of ${name} lost: ${this.scannable === scan.bodyId ? 'the nose turned away' : 'out of range'}`, 'warn');
    }
    scan.progress += TICK / specOf(state.ship).scanTime;
    if (scan.progress < 1) return;
    state.scan = null;
    state.guide.scanned = true;
    const isNew = !state.surveys[scan.bodyId];
    if (isNew) state.surveys[scan.bodyId] = { time: state.time, value: Math.round(SURVEYS[scan.bodyId].value * specOf(state.ship).scanValue), sold: false };
    this.say(`${name} scanned. ${isNew ? SURVEYS[scan.bodyId].finding : ''}`.trim(), 'good');
    for (const m of state.missions.active) {
      if (m.kind === 'survey' && m.stops[m.progress] === scan.bodyId) {
        m.progress++;
        this.say(`Survey complete. Take the results to ${this.system.get(m.to).name}.`, 'good');
      }
    }
  }

  /** Credits that unsold survey data would bring. */
  get surveyValue(): number {
    return Object.values(this.state.surveys).reduce((sum, s) => sum + (s.sold ? 0 : s.value), 0);
  }

  sellSurveys(): void {
    const { state } = this;
    const value = this.surveyValue;
    if (!state.docked || !value) return;
    for (const s of Object.values(state.surveys)) s.sold = true;
    state.credits += value;
    this.say(`Survey data sold for ${value.toLocaleString('en-GB')} cr`, 'good');
  }

  // --- Orbit ----------------------------------------------------------------

  /** Enter a circular orbit round the body here, or leave one by stopping. */
  toggleOrbit(): void {
    const { state } = this;
    if (this.berthed()) return;
    if (state.circling || !state.assist) {
      state.circling = false;
      state.assist = state.stopping = true;
      return this.say('Leaving orbit: flight assist on');
    }
    const body = this.system.get(state.ship.refId);
    const r = length(state.ship.position);
    if (body.kind === 'star' || r > body.soi * 0.7) return this.say('No planet or moon close enough to orbit', 'warn');
    if (Math.sqrt(body.mu / r) < 0.02) return this.say(`${body.name} is too light to hold an orbit`, 'warn');
    if (state.autopilot) this.disengage('Autopilot off');
    state.cruise = state.stopping = false;
    state.scan = null;
    state.circling = true;
    this.say(`Entering orbit round ${body.name}`);
  }

  private disengage(text: string): void {
    this.state.autopilot = null;
    this.say(text);
  }

  private say(text: string, level: GameEvent['level'] = 'info'): void {
    this.events.push({ text, level });
  }

  // --- Simulation ---------------------------------------------------------

  tick(): void {
    const { state } = this;
    this.previous = this.capture();
    const held = this.berth;
    const input = held ? neutralControls() : { ...this.input };
    // The engines will not push a ship further out of charted space.
    if (input.thrust !== 0 && !state.autopilot && this.leavingSystem
      && dot(shipGlobal(state, this.eph), noseOf(state.ship)) * input.thrust > 0) input.thrust = 0;
    this.applied = input;
    if (state.docking && state.docking.phase !== 'launch' && this.input.thrust !== 0) this.dockOrLaunch();
    if (state.docked || state.landed) state.stopping = false;
    const steering = Math.abs(input.pitch) + Math.abs(input.yaw) + Math.abs(input.roll) > 0.15;

    if (state.autopilot && (input.thrust !== 0 || steering)) this.disengage('Autopilot off: manual control');
    if (input.thrust !== 0) {
      state.stopping = state.circling = false;
      if (state.cruise) { state.cruise = false; this.say('Cruise off'); }
    }

    const limit = warpLimit(state, this.system, this.eph, input.thrust !== 0, this.mapOpen);
    state.warp.effective = Math.min(state.warp.requested, limit.max);
    state.warp.reason = state.warp.requested > limit.max ? limit.reason : '';

    if (!state.autopilot && !held && !state.circling) stepAttitude(state.ship, input, state.assist, TICK);
    this.level(input);

    const total = TICK * state.warp.effective;
    const parked = this.isParked();
    const steps = parked ? 1 : Math.min(MAX_SUBSTEPS, Math.ceil(total / MAX_SUBSTEP));
    const dt = total / steps;
    let peak = 0;
    let heading: Vec3 | null = null;

    for (let i = 0; i < steps; i++) {
      const before = state.autopilot?.phase;
      const result = this.step(dt);
      heading = result.heading ?? heading;
      if (Math.abs(result.thrust) > Math.abs(peak)) peak = result.thrust;
      // A phase change needs a lower time setting, so give up the rest of this tick.
      if (state.autopilot?.phase !== before) break;
    }

    state.ship.thrust = peak;
    if (heading) turnTowards(state.ship, heading, TICK);
    this.noteVisits();
    this.stepScan();
    this.watchMissions();
    this.holdInside();
  }

  /** Held by a station, the ground, or the computer that goes to or from one. */
  private get berth(): boolean { return !!(this.state.docked || this.state.landed || this.state.docking); }

  /** Near a solid world the computer keeps the horizon level, unless the pilot is rolling. */
  private level(input: ControlInput): void {
    const { state } = this;
    if (state.landed || !state.assist || input.roll !== 0 || (state.docking && !state.docking.site)) return;
    const { ship } = state;
    if (isLow(this.system.get(ship.refId), length(ship.position))) levelWings(ship, normalize(ship.position), TICK);
  }

  private isParked(): boolean {
    const { state } = this;
    if (state.docked || state.landed) return true;
    return state.assist && !state.docking && !state.autopilot && !state.cruise
      && !state.circling && this.applied.thrust === 0 && length(this.drift) < 1e-9;
  }

  /** Velocity relative to what flight assist holds still in: the ground when low, the reference body otherwise. */
  get drift(): Vec3 {
    const { ship } = this.state;
    return sub(ship.velocity, heldFrame(this.system.get(ship.refId), ship.position).velocity);
  }

  /** Advance the world and ship by `dt` seconds of game time. */
  private step(dt: number): { heading: Vec3 | null; thrust: number } {
    const { state, system } = this;
    const { ship } = state;
    const spec = specOf(ship);
    const world = system.get(ship.refId);
    const held = heldFrame(world, ship.position);
    const hovering = !state.docked && !state.landed && this.isParked();
    let heading: Vec3 | null = null;
    let dv: Vec3;
    let boost = false;

    if (state.docked || state.landed) dv = vec();
    else if (state.docking) {
      const d = state.docking.site ? landingGuidance(state.docking, ship, world, system.orientation(world, this.eph), dt)
        : dockingGuidance(state.docking, ship, system.get(state.docking.stationId), dt);
      dv = d.dv;
      heading = d.heading;
      if (d.done) this.finishDocking();
      if (state.docked || state.landed) dv = vec();
    } else if (state.circling) {
      const wanted = circularVelocity(ship, system.get(ship.refId).mu);
      const change = sub(wanted, ship.velocity);
      const budget = spec.acceleration * (ship.fuel > 0 ? 1 : LIMP) * dt;
      dv = clampLength(change, budget);
      heading = normalize(wanted);
      if (length(change) <= budget) {
        state.circling = false;
        state.assist = false;
        this.say(`In orbit round ${system.get(ship.refId).name}. Press G to leave it.`, 'good');
      }
    } else if (state.autopilot) {
      const g = guide(state.autopilot, state, system, this.eph, dt);
      dv = g.dv;
      heading = g.heading;
      if (g.arrived) {
        state.autopilot = null;
        state.warp.requested = 1;
        state.guide.arrived = true;
        const place = system.get(state.targetId!);
        const docks = place.isStation && spec.autoDock;
        this.say(`Arrived at ${place.name}${place.isStation && !docks ? `. Press F to ${place.kind === 'port' ? 'land' : 'dock'}.` : ''}`, 'good');
        if (docks) this.dockOrLaunch();
      }
    } else {
      const flight: ManualFlight = {
        input: this.applied, assist: state.assist, stopping: state.stopping,
        cruiseSpeed: state.cruise ? this.cruiseSpeed() : null,
      };
      const relative = sub(ship.velocity, held.velocity);
      dv = manualThrust({ ...ship, velocity: relative }, flight, dt);
      if (state.assist && isSolid(world.id)) {
        dv = add(dv, groundGuard(ship, add(relative, dv), world, system.orientation(world, this.eph), spec.acceleration, dt));
      }
      boost = this.applied.boost && this.applied.thrust !== 0;
      if (state.stopping && length(relative) <= length(dv) + 1e-9) state.stopping = false;
    }

    const spent = length(dv);
    ship.velocity = add(ship.velocity, dv);
    ship.fuel = Math.max(0, ship.fuel - fuelFor(ship, spent, boost) * (state.autopilot ? spec.thrift : 1));
    if (!state.assist && !state.autopilot && !state.stopping && !this.berth) {
      ship.velocity = addScaled(ship.velocity, gravityAt(ship.position, system.get(ship.refId).mu), dt);
    }
    if (state.assist && !state.landed && !state.docked && held.spin.x + held.spin.y + held.spin.z !== 0) {
      // Turn with the ground, and with the curve of the horizon when flying along it.
      const r = length(ship.position), up = scale(ship.position, 1 / r);
      const along = scale(cross(up, sub(ship.velocity, held.velocity)), isLow(world, r) && !state.autopilot ? 1 / r : 0);
      carry(ship, scale(add(held.spin, along), dt));
    }
    if (hovering && length(held.spin) > 0) {
      const rate = length(held.spin);
      ship.position = rotate(fromAxisAngle(scale(held.spin, 1 / rate), rate * dt), ship.position);
      ship.velocity = heldFrame(world, ship.position).velocity;
    } else ship.position = addScaled(ship.position, ship.velocity, dt);

    state.time += dt;
    this.eph = system.ephemeris(state.time);
    if (state.landed) this.stand();
    else {
      this.updateReference();
      this.checkCollision();
    }

    // Ignore the tiny corrections that assist makes when deciding whether engines look lit.
    const level = spent / (spec.acceleration * dt);
    // Pushing against the nose is the work of the front thrusters.
    const sign = dot(dv, noseOf(ship)) < -0.3 * spent ? -1 : 1;
    return { heading, thrust: level > 0.03 ? level * sign : 0 };
  }

  private finishDocking(): void {
    const { state, system } = this;
    const { stationId, phase, thenAutopilot, site } = state.docking!;
    state.docking = null;
    if (phase === 'launch') {
      state.stopping = true;
      if (thenAutopilot) this.toggleAutopilot();
      return;
    }
    if (site) return this.touchDown(stationId === state.ship.refId ? null : stationId);
    const station = system.get(stationId);
    state.docked = stationId;
    state.ship.position = scale(dockingAxis(station), DOCK_DISTANCE);
    state.ship.velocity = vec();
    state.ship.angularVelocity = vec();
    state.warp.requested = 1;
    state.guide.docked = true;
    this.say(`Docked at ${station.name}`, 'good');
    this.settleMissions(stationId);
  }

  /** Come to rest on the ground: at a port, or in open country. */
  private touchDown(portId: string | null): void {
    const { state, system } = this;
    const { ship } = state;
    const body = system.get(ship.refId);
    const local = conjugate(system.orientation(body, this.eph));
    const dir = normalize(rotate(local, ship.position));
    state.landed = {
      bodyId: body.id, position: scale(dir, standingRadius(body, dir, portId !== null)), attitude: multiply(local, ship.attitude),
    };
    state.docked = portId;
    state.warp.requested = 1;
    state.cruise = state.stopping = false;
    ship.angularVelocity = vec();
    this.stand();
    if (portId) {
      state.guide.docked = true;
      this.say(`Landed at ${system.get(portId).name}`, 'good');
      return this.settleMissions(portId);
    }
    this.say(`Landed on ${called(body)}. Press F to take off.`, 'good');
  }

  /** Keep a ship on the ground where it stands as the world turns. */
  private stand(): void {
    const { state, system } = this;
    const { position, attitude, bodyId } = state.landed!;
    const body = system.get(bodyId);
    const q = system.orientation(body, this.eph);
    state.ship.position = rotate(q, position);
    state.ship.attitude = multiply(q, attitude);
    state.ship.velocity = cross(spinOf(body), state.ship.position);
  }

  /** Cruise speed that still allows a stop before whatever lies ahead. */
  private cruiseSpeed(): number {
    const { state, system, eph } = this;
    const nose = noseOf(state.ship);
    const position = shipGlobal(state, eph);
    const accel = specOf(state.ship).acceleration;
    const fix = this.surface;
    // Low over the ground, cruise follows the land at a speed that suits the height.
    if (fix) return Math.min(12, 0.3 + fix.height * 0.25);
    let speed = Infinity;
    for (const body of system.bodies) {
      if (body.kind === 'port') continue;
      const to = sub(eph.position[body.id], position);
      const along = dot(to, nose);
      if (along <= 0) continue;
      const keepOut = body.surfaceRadius * 2.2;
      const miss = length(addScaled(to, nose, -along));
      if (miss > keepOut) continue;
      const gap = Math.max(0, along - Math.sqrt(keepOut ** 2 - miss ** 2));
      speed = Math.min(speed, Math.sqrt(1.2 * accel * gap), gap / 3);
    }
    // With nothing ahead, the edge of charted space is what to stop for.
    const outward = dot(position, nose);
    const room = Math.sqrt(Math.max(0, outward ** 2 + SYSTEM_EDGE ** 2 - dot(position, position))) - outward;
    const inside = length(position) < SYSTEM_EDGE;
    if (inside || outward > 0) speed = Math.min(speed, inside ? Math.sqrt(1.2 * accel * room) : 0);
    return Math.min(speed, 3000);
  }

  /** Whether the ship needs to brake now to stay inside charted space. */
  private get leavingSystem(): boolean {
    const { ship } = this.state;
    const position = shipGlobal(this.state, this.eph);
    const r = length(position);
    if (r === 0) return false;
    const outward = dot(position, shipGlobalVelocity(this.state, this.eph)) / r;
    const accel = specOf(ship).acceleration * (ship.fuel > 0 ? 1 : LIMP);
    return outward > 0 && r + outward ** 2 / (2 * accel) > SYSTEM_EDGE;
  }

  /** Stop a ship that is leaving the Solar System, so that nobody gets lost in the dark. */
  private holdInside(): void {
    const { state } = this;
    if (state.autopilot || this.berth || state.stopping || state.cruise || state.circling) return;
    if (length(state.ship.velocity) < 0.5 || !this.leavingSystem) return;
    state.stopping = true;
    this.say('Edge of charted space: stopping. Pick a destination and press P to return.', 'warn');
  }

  /** Move the ship into the frame of whichever body now dominates. */
  private updateReference(): void {
    const { state, system, eph } = this;
    const global = shipGlobal(state, eph);
    const ref = system.referenceAt(global, eph, state.ship.refId);
    if (ref.id === state.ship.refId) return;
    const velocity = shipGlobalVelocity(state, eph);
    state.ship.refId = ref.id;
    state.ship.position = sub(global, eph.position[ref.id]);
    state.ship.velocity = sub(velocity, eph.velocity[ref.id]);
  }

  private checkCollision(): void {
    const { state, system } = this;
    const { ship } = state;
    if (this.berth) return;
    const body = system.get(ship.refId);
    const r = length(ship.position);
    const solid = isSolid(body.id);
    if (r >= (solid ? body.radius + HIGHEST + LEGS : body.surfaceRadius)) return;
    const normal = scale(ship.position, 1 / (r || 1));
    const floor = solid ? groundRadius(body, normal, system.orientation(body, this.eph)) + LEGS : body.surfaceRadius;
    if (r >= floor) return;
    const ground = solid ? cross(spinOf(body), ship.position) : vec();
    const relative = sub(ship.velocity, ground);
    const impact = -dot(relative, normal);
    if (solid && state.assist && !state.autopilot && this.applied.thrust === 0 && length(relative) < 0.04) return this.touchDown(null);
    const { safeImpact, impactDamage } = specOf(ship);
    ship.position = scale(normal, floor);
    if (impact > 0) ship.velocity = add(ground, impact > safeImpact ? scale(normal, Math.min(impact * 0.2, 1)) : solid ? addScaled(relative, normal, impact) : vec());
    if (impact <= safeImpact) return;
    if (state.autopilot) this.disengage('Autopilot off: collision');
    state.cruise = false;
    ship.hull = Math.max(0, ship.hull - impact * impactDamage);
    if (ship.hull > 0) return this.say(`Impact with ${body.name}: hull ${Math.round(ship.hull)}%`, 'warn');
    ship.hull = 100;
    ship.fuel = 100;
    const lost = cargoTonnes(state.cargo);
    state.cargo = {};
    // Freight and passengers do not survive the loss of the ship, but other jobs go on.
    for (const m of state.missions.active.filter((j) => berth(j) > 0)) this.endMission(m, false);
    state.scan = null;
    state.circling = false;
    state.warp.requested = 1;
    state.stopping = false;
    this.placeNear(state, body.id);
    this.previous = this.capture();
    this.say(`Ship lost at ${body.name}. A rescue crew has rebuilt it${lost ? ', but the cargo is gone' : ''}.`, 'warn');
  }

  private noteVisits(): void {
    const { ship, visited } = this.state;
    const body = this.system.get(ship.refId);
    if (body.isNear(length(ship.position)) && !visited.includes(body.id)) visited.push(body.id);
  }

  // --- Interpolation ------------------------------------------------------

  private capture() {
    const { time, ship } = this.state;
    return { time, position: ship.position, attitude: ship.attitude, refId: ship.refId };
  }

  /** World state `alpha` of the way from the previous tick to the current one. */
  snapshot(alpha: number): Snapshot {
    const { state, previous, system } = this;
    const { ship } = state;
    const time = previous.time + (state.time - previous.time) * alpha;
    const eph = system.ephemeris(time);
    const { landed } = state;
    if (landed) {
      const q = system.orientation(system.get(landed.bodyId), eph);
      return { eph, shipPosition: add(eph.position[landed.bodyId], rotate(q, landed.position)), attitude: multiply(q, landed.attitude) };
    }
    let from = previous.position;
    if (previous.refId !== ship.refId) {
      const old = system.ephemeris(previous.time);
      from = sub(add(old.position[previous.refId], from), old.position[ship.refId]);
    }
    return {
      eph,
      shipPosition: add(eph.position[ship.refId], lerp(from, ship.position, alpha)),
      attitude: nlerp(previous.attitude, ship.attitude, alpha),
    };
  }
}
