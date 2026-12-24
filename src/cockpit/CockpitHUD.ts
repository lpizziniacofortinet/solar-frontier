import { CHARGE } from '../core/JumpDesk';
import { starNamed } from '../data/catalogue';
import { CUT_RANGE } from '../core/MinerDesk';
import { commodity } from '../data/commodities';
import type { GameEvent } from '../core/GameState';
import type { Simulation, Snapshot } from '../core/Simulation';
import { type Approach, CATCH, FINE_RANGE, FRAMES, PAD_CATCH, advice } from '../sim/Approach';
import { ROCK_KINDS, rocksRound } from '../sim/Asteroids';
import { bunkerOf, richnessName, storedIn } from '../sim/Rigs';
import { AU, WARP_LEVELS } from '../sim/constants';
import { orbitOf } from '../sim/FlightPhysics';
import { freight, nextStop } from '../sim/Missions';
import { type Course, courseTo, tripFuel } from '../sim/Navigation';
import { specOf } from '../sim/Spacecraft';
import { DOCKING_RANGE } from '../sim/Stations';
import { bearing } from '../sim/Surface';
import type { CelestialBody } from '../sim/CelestialBody';
import { type Vec3, conjugate, length, normalize, rotate, sub } from '../sim/math';
import { formatDate, formatDistance, formatDuration, formatHeight, formatPlace, formatSpeed, formatWarp } from '../ui/format';
import { INK } from './config';
import { type Displays, KEY, type RadioDisplays, type Painter, STRIP, textWidth } from './CockpitScreens';
import { Console, type PageName } from './ConsolePages';
import { kindOf, title } from './drawing';
import { schematic } from './plans';
import { HAIL_KEY, radioTall, radioWide } from './RadioScreen';

const PHASES = { align: 'Turning to course', burn: 'Accelerating', brake: 'Braking', turn: 'Arriving' };
const MESSAGE_SECONDS = 6;

export interface Actions { open: (page: PageName) => void; close: () => void; menu: () => void; dock: () => void; view: () => void; target: () => void }

/**
 * Writes the state of the game on the cockpit's displays. It reads the simulation and holds nothing
 * of its own except messages and the pilot's place in the lessons.
 */
export class CockpitHUD {
  readonly console: Console;
  private messages: { text: string; level: GameEvent['level']; left: number }[] = [];
  private heard = '';
  private guideDone = 0;
  private guide = '';
  private course: Course | null = null;
  private readonly due = { fast: 1, slow: 1, page: 1, radio: 1 };
  /** For screen readers, which cannot see a canvas. */
  private readonly spoken: HTMLElement;

  constructor(private readonly displays: Displays, private readonly sim: Simulation, private readonly on: Actions, consoleParts: ConstructorParameters<typeof Console>[1], spoken: HTMLElement, private readonly radio: RadioDisplays) {
    this.spoken = spoken;
    this.console = new Console(sim, consoleParts, () => this.message);
  }

  notify(event: GameEvent): void {
    this.messages.push({ ...event, left: MESSAGE_SECONDS });
    if (this.messages.length > 3) this.messages.shift();
    this.spoken.textContent = event.text;
    this.due.slow = 1;
  }
  get message(): { text: string; level: GameEvent['level'] } | null { return this.messages[this.messages.length - 1] ?? null; }
  hideGuide(): void { this.guideDone = 100; }
  showGuide(): void { this.guideDone = 0; }
  /** Draw everything again on the next frame, after a press or when the pointer moves to another key. */
  refresh(): void { this.due.fast = this.due.slow = this.due.page = this.due.radio = 1; }

  update(frame: Snapshot, dt: number, state: { consoleOpen: boolean; steering: boolean; external: boolean }): void {
    const { due, displays } = this;
    for (const m of this.messages) m.left -= dt;
    this.messages = this.messages.filter((m) => m.left > 0);
    due.fast += dt; due.slow += dt; due.page += dt; due.radio += dt;
    if (due.slow > 0.1) {
      const { targetId } = this.sim.state;
      this.course = targetId ? courseTo(targetId, this.sim.state, this.sim.system, this.sim.eph) : null;
      this.updateGuide(due.slow, state);
      displays.left.paint((p) => this.ship(p));
      displays.right.paint((p) => this.destination(p));
      displays.strip.paint((p) => this.strip(p));
      displays.keys.paint((p) => this.keys(p));
      due.slow = 0;
    }
    if (due.fast > 0.05) { displays.centre.paint((p) => this.navigation(p, frame)); due.fast = 0; }
    if (due.radio > 0.06) {
      const { radio } = this.sim, { now, beat } = radio, hands = { answer: (i: number) => { radio.answer(i); this.refresh(); }, skip: () => { radio.skip(); this.refresh(); } };
      // The last words stay on the glass while it folds away.
      if (now) (state.consoleOpen ? this.radio.tall : this.radio.wide).paint((p) => (state.consoleOpen ? radioTall : radioWide)(p, now, beat, hands));
      if (now && beat >= 0 && now.text !== this.heard && !now.talking) { this.heard = now.text; this.spoken.textContent = `${now.mine ? 'You' : now.from.name}: ${now.text}`; }
      due.radio = 0;
    }
    // The lower console is only half in sight until the pilot leans in.
    const wait = !state.consoleOpen ? 1 : this.console.page === 'map' ? 0.04 : 0.2;
    if (due.page > wait) { displays.console.paint((p) => this.console.paint(p, frame)); due.page = 0; }
  }

  // --- Left: the ship ----------------------------------------------------

  private ship(p: Painter): void {
    const { state } = this.sim;
    const { ship } = state, spec = specOf(ship);
    title(p, 'SHIP', spec.name);
    const loaded = spec.cargo - this.sim.trade.cargoFree;
    schematic(p, spec.id, 118, 188, ship.thrust, ship.hull, loaded / spec.cargo, 0.94);
    const x = 250, w = 366;
    const gauge = (y: number, name: string, value: string, share: number, color: string) => {
      p.text(x, y, name, { size: 21, color: INK.quiet });
      p.text(x + w, y, value, { size: 24, align: 'right', color });
      p.bar(x, y + 17, w, 10, share, color);
    };
    gauge(80, 'HULL', `${Math.round(ship.hull)}%`, ship.hull / 100, ship.hull < 35 ? INK.red : ship.hull < 70 ? INK.amber : INK.cyan);
    gauge(142, 'FUEL', `${Math.round(ship.fuel)}%`, ship.fuel / 100, ship.fuel < 15 ? INK.red : ship.fuel < 35 ? INK.amber : INK.cyan);
    gauge(204, 'CARGO', `${loaded} of ${spec.cargo} t`, loaded / spec.cargo, INK.cyan);
    const t = ship.thrust;
    const engine = ship.fuel <= 0 ? ['TANK EMPTY', INK.red] : state.docked || state.landed ? ['SHUT DOWN', INK.quiet]
      : t > 1.01 ? ['BOOST', INK.amber] : t < -0.01 ? ['BRAKING', INK.amber] : t > 0.01 ? ['THRUST', INK.green] : ['IDLE', INK.cyan];
    gauge(266, 'ENGINES', t ? `${engine[0]} ${Math.round(Math.abs(t) * 100)}%` : engine[0], Math.abs(t), engine[1]);
    p.line([24, 318, 616, 318]);
    // Heat takes the place of the cargo list while there is any.
    const { air } = this.sim, limit = spec.heatLimit * 100;
    if (ship.heat > 4 || air.scoop) {
      const share = ship.heat / limit, ink = share > 0.95 ? INK.red : share > 0.7 ? INK.amber : INK.cyan;
      p.text(24, 338, 'HEAT', { size: 21, color: INK.quiet });
      p.text(330, 338, `${Math.round(ship.heat)}%${limit > 100 ? ` of ${Math.round(limit)}` : ''}`, { size: 24, align: 'right', color: ink });
      p.bar(24, 355, 306, 10, Math.min(1, share), ink);
      const [note, color] = share > 1 ? ['HULL BURNING', INK.red] : air.scoop && ship.fuel < 100 ? [`SCOOPING +${air.scoop.toFixed(1)}%/s`, INK.green]
        : air.scoop ? ['TANK FULL', INK.green] : share > 0.8 ? ['TOO FAST', INK.amber] : air.density > 0 ? ['IN THE AIR', INK.quiet] : ['COOLING', INK.quiet];
      p.text(616, 346, note, { size: 20, align: 'right', color, max: 270 });
      return;
    }
    if (this.fighting) return this.guns(p);
    const goods = Object.entries(state.cargo).sort((a, b) => b[1].tonnes - a[1].tonnes).map(([id, c]) => `${commodity(id).name} ${c.tonnes}`);
    const booked = freight(state.missions.active);
    if (booked) goods.unshift(`For jobs ${booked}`);
    p.text(24, 346, goods.length ? goods.join(', ') : 'Hold empty', { size: 21, color: goods.length ? INK.text : INK.quiet, max: 592 });
  }

  /** Whether the ship is in a fight, or was a moment ago. */
  private get fighting(): boolean {
    const { fleet, state } = this.sim, { ship } = state, spec = specOf(ship);
    return !state.docked && (fleet.hostiles.length > 0 || ship.gunHeat > 1 || ship.screen < spec.screen - 1 || (fleet.guns.length > 0 && fleet.contact?.kind === 'pirate'));
  }

  /** Shield, charge and gun heat, side by side. */
  private guns(p: Painter): void {
    const { fleet, state } = this.sim, { ship } = state, spec = specOf(ship), w = 184;
    const bar = (i: number, name: string, value: string, share: number, color: string) => {
      const x = 24 + i * (w + 20);
      p.text(x, 338, name, { size: 18, color: INK.quiet });
      p.text(x + w, 338, value, { size: 20, align: 'right', color });
      p.bar(x, 355, w, 10, Math.min(1, Math.max(0, share)), color);
    };
    if (spec.screen) bar(0, 'SHIELD', String(Math.round(ship.screen)), ship.screen / spec.screen, ship.screen < spec.screen * 0.25 ? INK.red : INK.cyan); else bar(0, 'SHIELD', 'none', 0, INK.quiet);
    bar(1, 'CHARGE', String(Math.round(ship.charge)), ship.charge / spec.power, ship.charge < 15 ? INK.red : INK.cyan);
    bar(2, fleet.jammed ? 'TOO HOT' : 'GUNS', fleet.rackLeft === null ? `${Math.round(ship.gunHeat)}%` : `${fleet.rackLeft} msl`, ship.gunHeat / 100, fleet.jammed ? INK.red : ship.gunHeat > 70 ? INK.amber : INK.cyan);
  }

  // --- Right: the destination -------------------------------------------

  private destination(p: Painter): void {
    const { sim, course: c } = this;
    const { state, system } = sim;
    if (sim.fleet.contact && !state.docked) return this.contact(p);
    if (state.rock && !state.autopilot) return this.rock(p);
    if (state.landed && !state.docked && (sim.miner.nearRig || state.rigsAboard)) return this.digging(p);
    if (state.star && (state.jump || !state.targetId)) return this.leap(p);
    const target = state.targetId ? system.get(state.targetId) : null;
    title(p, 'DESTINATION', target ? kindOf(target) : '');
    p.text(24, 84, target?.name ?? 'None set', { size: 36, color: target ? INK.amber : INK.quiet, max: 592 });
    const there = !!target && !!c && target.isNear(c.distance);
    const row = (i: number, name: string, value: string, color: string = INK.text) => {
      const y = 134 + i * 36;
      p.text(24, y, name, { size: 21, color: INK.quiet });
      p.text(616, y, value, { size: 25, align: 'right', color });
    };
    row(0, 'DISTANCE', c ? formatDistance(c.distance) : '--');
    row(1, !c ? 'RELATIVE VELOCITY' : c.closing < -0.005 ? 'MOVING AWAY AT' : 'CLOSING AT', c ? `${formatSpeed(Math.abs(c.closing))} km/s` : '--');
    row(2, state.autopilot || !c || there ? 'ARRIVAL' : 'BY AUTOPILOT', !c ? '--' : there ? 'here' : formatDuration(c.eta), INK.cyan);
    if (c && !there && !state.autopilot) row(3, 'AT THIS SPEED', c.coasting === null ? 'never' : formatDuration(c.coasting));
    else if (c && !there) {
      const fuel = Math.max(0.1, tripFuel(c.remaining, state));
      row(3, 'FUEL FOR THE TRIP', `${fuel.toFixed(1)}%`, fuel > state.ship.fuel ? INK.red : INK.text);
    }
    const on = !!state.autopilot;
    p.rect(24, 272, 592, 42, on ? '#10311d' : INK.panel);
    p.box(24, 272, 592, 42, on ? INK.green : INK.line);
    p.circle(48, 293, 7, on ? INK.green : INK.line, 0);
    p.text(70, 294, on ? 'AUTOPILOT' : 'MANUAL', { size: 21, color: on ? INK.green : INK.quiet });
    p.text(604, 294, this.status(target, there), { size: 21, align: 'right', color: on ? INK.green : INK.text, max: 390 });
    const job = state.missions.active[0];
    if (job) {
      const left = job.deadline - state.time;
      const more = state.missions.active.length > 1 ? ` (+${state.missions.active.length - 1})` : '';
      p.text(24, 348, `Job: ${system.get(nextStop(job)).name}${more}`, { size: 21, color: INK.green, max: 380 });
      p.text(616, 348, `${formatDuration(left)} left`, { size: 21, align: 'right', color: left < job.allowance * 0.25 ? INK.red : INK.quiet });
    } else p.text(24, 348, 'No jobs under way', { size: 21, color: INK.quiet });
  }

  /** A star as the destination, and the countdown to the jump. */
  private leap(p: Painter): void {
    const { sim } = this, { state, system, drive } = sim, { jump } = state, goal = starNamed(state.star ?? jump!.to)!, route = drive.routeTo(goal.id), next = starNamed(jump?.to ?? route?.stops[0] ?? goal.id)!;
    title(p, 'DESTINATION', 'Star');
    p.text(24, 84, goal.name, { size: 36, color: INK.amber, max: 592 });
    const row = (i: number, name: string, value: string, color: string = INK.text) => {
      p.text(24, 134 + i * 36, name, { size: 21, color: INK.quiet });
      p.text(616, 134 + i * 36, value, { size: 25, align: 'right', color, max: 380 });
    };
    const fuel = drive.range && route ? drive.fuelFor(drive.awayFrom(next.id)) : 0, away = drive.awayFrom(goal.id);
    row(0, 'DISTANCE', away ? `${away.toFixed(1)} ly` : 'here');
    row(1, 'JUMPS', route ? String(route.stops.length) : goal.id === system.id ? 'arriving' : drive.range ? 'out of reach' : 'no hyperdrive', route || goal.id === system.id ? INK.cyan : INK.red);
    row(2, 'NEXT STAR', goal.id === system.id ? '--' : next === goal ? 'the same' : next.name);
    row(3, 'FUEL FOR THE JUMP', route ? `${Math.ceil(fuel)}%` : '--', fuel > state.ship.fuel ? INK.red : INK.text);
    const done = jump?.phase === 'charge' ? 1 - jump.left / CHARGE : jump?.phase === 'tunnel' ? 1 : 0;
    p.rect(24, 272, 592, 42, jump ? '#0d2b33' : INK.panel);
    if (done) p.rect(24, 272, Math.round(592 * done), 42, '#155563');
    p.box(24, 272, 592, 42, jump ? INK.cyan : INK.line);
    p.circle(48, 293, 7, jump ? INK.cyan : INK.line, 0);
    p.text(70, 294, 'HYPERDRIVE', { size: 21, color: jump ? INK.cyan : INK.quiet });
    const no = drive.refusal;
    p.text(604, 294, !jump ? no ?? 'Press P to jump' : jump.phase === 'clear' ? 'Moving clear' : jump.phase === 'align' ? 'Turning to the star' : jump.phase === 'charge' ? `Jump in ${Math.ceil(jump.left)} s` : 'In hyperspace',
      { size: 21, align: 'right', color: jump ? INK.cyan : no ? INK.red : INK.text, max: 390 });
    p.text(24, 348, `You are at ${system.star.name}`, { size: 21, color: INK.quiet });
    if (jump && jump.phase !== 'tunnel') p.text(616, 348, 'P calls it off', { size: 21, align: 'right', color: INK.quiet });
  }

  /** Another ship: who it is, how it stands, and what can be done about it. */
  private contact(p: Painter): void {
    const { sim } = this, { fleet, state, system } = sim, c = fleet.contact!, spec = specOf(c.ship), foe = fleet.isHostile(c);
    title(p, c.kind === 'pod' ? 'CANISTER' : c.kind === 'wreck' ? 'WRECK' : foe ? 'HOSTILE SHIP' : 'SHIP', c.kind === 'pod' ? '' : spec.name);
    p.text(24, 84, c.name, { size: 36, color: foe ? INK.red : INK.amber, max: 400 });
    p.text(616, 86, c.kind === 'pirate' ? 'Pirate' : c.kind === 'patrol' ? 'Police' : c.kind === 'trader' ? 'Trader' : '', { size: 21, align: 'right', color: c.kind === 'pirate' ? INK.red : INK.green });
    const row = (y: number, name: string, value: string, color: string = INK.text) => {
      p.text(24, y, name, { size: 21, color: INK.quiet });
      p.text(616, y, value, { size: 25, align: 'right', color, max: 400 });
    };
    const gap = fleet.gap(c), closing = fleet.closing(c);
    row(130, 'DISTANCE', formatDistance(gap), foe && gap < 4 ? INK.red : INK.text);
    row(164, closing < -0.005 ? 'MOVING AWAY AT' : 'CLOSING AT', `${formatSpeed(Math.abs(closing))} km/s`);
    if (c.kind === 'trader' || c.kind === 'pirate' || c.kind === 'patrol') {
      const half = 286, bar = (x: number, name: string, share: number, color: string) => { p.text(x, 196, name, { size: 18, color: INK.quiet }); p.bar(x + 82, 191, half - 82, 11, Math.max(0, Math.min(1, share)), color); };
      bar(24, 'SHIELD', c.ship.screen / Math.max(20, spec.screen), INK.cyan);
      bar(330, 'HULL', c.ship.hull / 100, c.ship.hull < 35 ? INK.red : INK.green);
      const lane = c.mood === 'lane' && c.from ? `${system.get(c.from).name.split(' ')[0]} to ${system.get(c.to!).name.split(' ')[0]}` : '';
      row(230, c.kind === 'pirate' ? 'BOUNTY' : c.kind === 'patrol' ? 'DOING' : 'HOLD', c.kind === 'pirate' ? `${c.bounty.toLocaleString('en-GB')} cr`
        : c.kind === 'patrol' ? (c.mood === 'inspect' ? 'checking your hold' : c.mood === 'attack' ? (foe ? 'hunting you' : 'hunting pirates') : 'on patrol')
          : c.known ? (c.cargo ? `${c.cargo.tonnes} t ${commodity(c.cargo.good).name.toLowerCase()}` : 'empty') : lane || 'not scanned', c.kind === 'pirate' ? INK.amber : INK.text);
    } else if (c.cargo) row(198, 'HOLDS', `${c.cargo.tonnes} t ${commodity(c.cargo.good).name.toLowerCase()}`, INK.cyan);
    const { offer } = fleet, armed = fleet.lasers.length > 0, bears = foe && armed && fleet.lasers.some((w) => fleet.aim(w) === c);
    const help = offer ? `Press B: ${offer}` : c.kind === 'wreck' || c.mood === 'adrift' ? (state.cruise ? 'Flying up to it' : 'Press J to fly to it')
      : foe ? (bears ? 'In your sights: Space to fire' : armed ? 'Bring it into your sights' : 'Unarmed: run with Shift, or stay near a station')
        : c.mood === 'convoy' ? 'Keep them off until it docks' : c.known ? 'R has read its hold' : 'R scans its hold';
    const ink = offer || bears ? INK.amber : INK.line;
    p.rect(24, 266, 592, 48, offer || bears ? '#3a2408' : INK.panel);
    p.box(24, 266, 592, 48, ink);
    p.text(320, 291, help, { size: 20, align: 'center', color: offer || bears ? INK.amber : INK.text, max: 570 });
    const scan = fleet.inspected, d = fleet.demand;
    p.text(24, 348, d ? `They wait ${Math.ceil(d.left)} s for ${d.tonnes} t` : scan ? `Police check ${Math.floor(scan.progress * 100)}%` : state.scan ? `Scanning ${Math.floor(state.scan.progress * 100)}%` : fleet.snared ? 'Snared: no boost or cruise' : `T picks another target, ${HAIL_KEY} calls it`, { size: 21, color: d || fleet.snared ? INK.red : INK.quiet });
  }

  /** The asteroid that was picked out, and the work on it. */
  private rock(p: Painter): void {
    const { sim } = this, { state } = sim, fix = sim.miner.fix;
    if (!fix) return;
    const { rock } = fix, kind = ROCK_KINDS[rock.kind], cutter = specOf(state.ship).cutter;
    title(p, 'ASTEROID', `${(rock.size * 2).toFixed(1)} km across`);
    p.text(24, 84, rock.name, { size: 36, color: INK.amber });
    p.text(616, 86, fix.known ? kind.name : 'not scanned', { size: 21, align: 'right', color: fix.known ? INK.green : INK.quiet, max: 360 });
    const row = (i: number, name: string, value: string, color: string = INK.text) => {
      p.text(24, 134 + i * 36, name, { size: 21, color: INK.quiet });
      p.text(616, 134 + i * 36, value, { size: 25, align: 'right', color });
    };
    row(0, 'TO THE SURFACE', formatDistance(fix.gap), fix.gap <= CUT_RANGE ? INK.green : INK.text);
    row(1, fix.closing < -0.005 ? 'MOVING AWAY AT' : 'CLOSING AT', `${formatSpeed(Math.abs(fix.closing))} km/s`);
    row(2, 'WORTH CUTTING', fix.known ? `${fix.left} t` : '--', INK.cyan);
    row(3, 'MADE OF', fix.known ? kind.goods.slice(0, 2).map(([g, share]) => `${commodity(g).name.split(' ')[0]} ${Math.round(share * 100)}%`).join(', ') : '--');
    const on = state.drill !== null, ready = fix.gap <= CUT_RANGE && fix.facing && fix.left > 0;
    p.rect(24, 272, 592, 42, on ? '#3a2408' : INK.panel);
    if (on) p.rect(24, 272, Math.round(592 * state.drill!), 42, '#6b430c');
    p.box(24, 272, 592, 42, on ? INK.amber : INK.line);
    p.circle(48, 293, 7, on ? INK.amber : INK.line, 0);
    p.text(70, 294, 'LASER', { size: 21, color: on ? INK.amber : INK.quiet });
    p.text(604, 294, on ? `Cutting, ${sim.trade.cargoFree} t of room left` : !cutter ? 'No mining laser fitted' : ready ? 'Press B to cut' : fix.gap > CUT_RANGE ? (fix.facing ? 'Press J to close in' : 'Point the nose at it') : fix.left ? 'Point the nose at it' : 'Worked out',
      { size: 21, align: 'right', color: on || ready ? INK.amber : INK.text, max: 440 });
    p.text(24, 348, fix.known ? 'T picks another rock' : 'R scans it, T picks another', { size: 21, color: INK.quiet });
  }

  /** The ground under a ship that carries a rig, or stands beside one. */
  private digging(p: Painter): void {
    const { sim } = this, { state, system } = sim, rig = sim.miner.nearRig, ground = sim.miner.ground, world = system.get(state.landed!.bodyId);
    title(p, rig ? 'MINING RIG' : 'GROUND SURVEY', world.name);
    const good = rig?.good ?? ground?.good;
    p.text(24, 84, good ? commodity(good).name : 'Protected', { size: 36, color: good ? INK.amber : INK.quiet });
    const row = (i: number, name: string, value: string, color: string = INK.text) => {
      p.text(24, 134 + i * 36, name, { size: 21, color: INK.quiet });
      p.text(616, 134 + i * 36, value, { size: 25, align: 'right', color });
    };
    if (rig) {
      const full = storedIn(rig, state.time), most = bunkerOf(rig.good);
      row(0, 'IN THE BUNKER', `${full.toFixed(1)} of ${most} t`, INK.green);
      p.bar(24, 156, 592, 10, full / most, INK.green);
      row(1.4, 'DIGS', `${(rig.rate * 24).toFixed(1)} t a day`);
      row(2.4, 'ROOM IN THE HOLD', `${sim.trade.cargoFree} t`);
    } else if (ground) {
      row(0, 'FOUND AS', ground.note);
      row(1, 'QUALITY', richnessName(ground.richness), ground.richness > 1.3 ? INK.green : INK.text);
      row(2, 'A RIG WOULD DIG', `${(ground.rate * 24).toFixed(1)} t a day`, INK.cyan);
      row(3, 'RIGS ON BOARD', String(state.rigsAboard));
    }
    const no = rig ? null : sim.miner.refusal();
    p.rect(24, 272, 592, 42, no ? INK.panel : '#3a2408');
    p.box(24, 272, 592, 42, no ? INK.line : INK.amber);
    p.text(320, 294, no ?? (rig ? 'Press B to load the hold' : 'Press B to set up a rig'), { size: 21, align: 'center', color: no ? INK.text : INK.amber, max: 570 });
    p.text(24, 348, 'F to take off', { size: 21, color: INK.quiet });
  }

  private status(target: CelestialBody | null, there: boolean): string {
    const { state, system } = this.sim;
    if (state.autopilot) {
      const { waypoint, phase } = state.autopilot;
      return waypoint ? `${PHASES[phase]} past ${system.get(waypoint.bodyId).name}` : PHASES[phase];
    }
    if (state.docked) return state.landed ? 'Landed' : 'Docked';
    if (state.landed) return 'On the ground';
    if (state.clearance && !state.docking) return 'Cleared: by hand, or F';
    if (state.docking) {
      const ground = !!state.docking.site;
      return state.docking.phase === 'launch' ? (ground ? 'Taking off' : 'Leaving the station') : ground ? 'Landing, hands off' : 'Docking, hands off';
    }
    if (this.sim.fleet.inspected) return 'Police check under way';
    if (state.scan) return `Scanning ${Math.floor(state.scan.progress * 100)}%`;
    if (state.circling) return 'Entering orbit';
    if (state.stopping) return 'Stopping';
    if (state.cruise) return 'Cruising';
    if (there) return target!.isStation ? `Press F for clearance` : 'You are here';
    return target ? 'Press P for autopilot' : 'Press Tab to choose';
  }

  // --- Centre: radar and chart, or the surface instruments in low flight --

  private navigation(p: Painter, frame: Snapshot): void {
    const { sim } = this;
    const { state, system } = sim;
    this.radar(p, 168, 172, 142, frame);
    p.line([336, 16, 336, 312]);
    const close = sim.closeIn ?? (state.docking && state.docking.phase !== 'launch' ? null : sim.approach);
    if (close) this.wayIn(p, close); else if (sim.surface) this.surface(p, frame); else this.chart(p, 568, 172, 142, frame);

    const { ship } = state, ref = system.get(ship.refId);
    p.line([20, 322, 780, 322]);
    const metres = !!close && close.distance < FINE_RANGE, pace = length(state.assist ? sim.drift : ship.velocity);
    p.text(24, 354, metres ? String(Math.round(pace * 1000)) : formatSpeed(pace), { size: 38, color: INK.cyan });
    p.text(172, 358, metres ? 'm/s' : 'km/s', { size: 21, color: INK.quiet });
    const path = !state.assist && ref.mu > 0 ? orbitOf(ship.position, ship.velocity, ref.mu) : null;
    const high = (r: number) => Math.round(r - ref.radius).toLocaleString('en-GB');
    const falling = !!path && path.low < ref.surfaceRadius;
    if (close) { p.text(780, 356, metres ? 'arrows slide, W S move' : 'fly to the way in', { size: 21, align: 'right', color: INK.quiet, max: 520 }); return; }
    p.text(780, 356, !path ? (sim.surface ? 'over the ground' : `relative to ${ref.name}`)
      : falling ? 'falling: path meets the surface' : `orbit ${high(path.low)} to ${high(path.high)} km`, { size: 21, align: 'right', color: falling ? INK.red : INK.quiet, max: 520 });
  }

  /** The inner disc is everything ahead and the outer ring everything behind; the middle is dead ahead. */
  private radar(p: Painter, x: number, y: number, R: number, frame: Snapshot): void {
    const { state, system } = this.sim;
    p.circle(x, y, R, '#071a20', 0);
    for (const [r, color] of [[1, '#2f737c'], [0.75, INK.faint], [0.5, '#22505a'], [0.25, INK.faint]] as const) p.circle(x, y, R * r, color, r === 1 ? 2.5 : 1.5);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, inner = i % 6 === 0 ? 0.9 : 0.955;
      p.line([x + Math.cos(a) * R * inner, y + Math.sin(a) * R * inner, x + Math.cos(a) * R, y + Math.sin(a) * R], '#2f737c');
    }
    p.line([x - R, y, x - 14, y], INK.line); p.line([x + 14, y, x + R, y], INK.line);
    p.line([x, y - R, x, y - 14], INK.line); p.line([x, y + 14, x, y + R], INK.line);
    p.line([x - 9, y + 6, x, y - 8, x + 9, y + 6], INK.cyan, 2);
    const inverse = conjugate(frame.attitude);
    const plot = (offset: Vec3) => {
      const l = rotate(inverse, normalize(offset));
      const angle = Math.acos(Math.max(-1, Math.min(1, -l.z))) / Math.PI, s = Math.hypot(l.x, l.y) || 1;
      return { x: x + (l.x / s) * angle * R, y: y - (l.y / s) * angle * R, ahead: angle < 0.5 };
    };
    const near = system.bodies.map((body) => ({ body, offset: sub(frame.eph.position[body.id], frame.shipPosition) }))
      .map((o) => ({ ...o, d: length(o.offset) }))
      .filter(({ body, d }) => body.id === state.targetId || (body.id !== state.docked && (body.kind === 'star' || d < (body.kind === 'port' ? 2500 : body.kind === 'station' ? 20_000 : 300_000))))
      .sort((a, b) => Number(b.body.id === state.targetId) - Number(a.body.id === state.targetId) || a.d - b.d);
    if (state.ship.refId === 'sun') for (const rock of rocksRound(frame.shipPosition)) {
      const offset = sub(rock.at, frame.shipPosition), picked = rock.id === state.rock;
      if (!picked && length(offset) > 120) continue;
      const at = plot(offset);
      p.circle(at.x, at.y, picked ? 5 : 2, picked ? INK.amber : '#7d8f86', at.ahead ? 0 : 1.2);
      if (picked) p.box(at.x - 9, at.y - 9, 18, 18, INK.amber, 2.5);
    }
    for (const c of this.sim.fleet.all) {
      const { gap } = { gap: this.sim.fleet.gap(c) }, picked = c.id === state.contact;
      if (gap > 120 && !picked && c.kind !== 'pirate') continue;
      const at = plot(sub(c.ship.position, state.ship.position)), ink = c.kind === 'pirate' || this.sim.fleet.isHostile(c) ? INK.red : c.kind === 'patrol' ? '#8fb8ff' : c.kind === 'trader' ? '#d8e6e8' : INK.amber;
      p.poly([at.x, at.y - 6, at.x + 5, at.y + 5, at.x - 5, at.y + 5], ink);
      if (picked) p.box(at.x - 10, at.y - 10, 20, 20, ink, 2.5);
    }
    const taken: [number, number, number][] = [];
    near.forEach(({ body, offset }, i) => {
      const at = plot(offset), isTarget = body.id === state.targetId;
      const color = isTarget ? INK.amber : body.kind === 'star' ? '#ffe2b0' : body.isStation ? INK.cyan : INK.green;
      const r = body.kind === 'star' ? 7 : body.kind === 'planet' ? 6 : 4;
      if (isTarget) { p.box(at.x - 9, at.y - 9, 18, 18, color, 2.5); if (at.ahead) p.rect(at.x - 3, at.y - 3, 6, 6, color); }
      else p.circle(at.x, at.y, r, color, at.ahead ? 0 : 2);
      const left = at.x > x + 20, wide = Math.min(130, textWidth(body.name, 16)), from = left ? at.x - 14 - wide : at.x + 14;
      if (i < 6 && !taken.some(([a, b, ty]) => a < from + wide + 6 && from < b + 6 && Math.abs(ty - at.y) < 18)) {
        taken.push([from, from + wide, at.y]);
        p.text(at.x + (left ? -14 : 14), at.y, body.name, { size: 16, color: isTarget ? INK.amber : INK.text, align: left ? 'right' : 'left', max: 130 });
      }
    });
  }

  /**
   * The way in to a berth or a pad, flown by hand. For a berth it is seen from the seat: the frame
   * is the port and the cross is where the ship would arrive. A pad is seen from above, nose up.
   */
  private wayIn(p: Painter, a: Approach): void {
    const { state, system } = this.sim, x = 470, y = 160, R = 108, l = 612, r = 780;
    const catchAside = a.port ? PAD_CATCH.aside : CATCH.aside, m = (km: number) => (Math.abs(km) < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);
    const square = a.square >= (a.port ? PAD_CATCH.square : CATCH.square), placed = a.aside <= catchAside && (a.port || a.left > -0.01), slow = a.closing <= Math.max(a.limit, a.left * 0.5);
    p.text(352, 28, system.get(a.id).name.toUpperCase(), { size: 18, color: INK.quiet, max: 260 });
    p.circle(x, y, R, '#071a20', 0);
    p.circle(x, y, R, '#2f737c', 2.5);
    p.line([x - R, y, x + R, y], INK.faint); p.line([x, y - R, x, y + R], INK.faint);
    // The scale tightens with the distance, so that there is always something to steer by.
    const span = a.port ? Math.max(0.12, a.aside * 1.25) : Math.max(0.05, a.aside * 1.25), k = R / span;
    if (a.port) {
      // Along the ground: right, and ahead, as the nose lies.
      const { ship } = state, nose = rotate(ship.attitude, { x: 0, y: 0, z: -1 }), away = sub(a.goal, ship.position);
      const ahead = nose.x * away.x + nose.y * away.y + nose.z * away.z, px = x + a.right * k, py = y - ahead * k;
      p.clip(x - R, y - R, R * 2, R * 2);
      p.circle(px, py, 0.062 * k, placed ? INK.green : INK.amber, 3);
      p.circle(px, py, Math.max(3, 0.03 * k), placed ? INK.green : INK.amber, 1.5);
      p.line([px - 6, py, px + 6, py], INK.amber, 2); p.line([px, py - 6, px, py + 6], INK.amber, 2);
      p.unclip();
      p.poly([x, y - 13, x + 9, y + 10, x, y + 5, x - 9, y + 10], INK.cyan);
    } else {
      const behind = a.left < 0, px = x + a.right * k, py = y - a.up * k, h = Math.max(7, catchAside * k);
      p.clip(x - R, y - R, R * 2, R * 2);
      for (const f of FRAMES) if (f < a.left) { const s = h * (1 + 0.5 * Math.min(4, f / 0.25)); p.box(px - s, py - s, s * 2, s * 2, INK.faint, 1.5); }
      p.box(px - h, py - h, h * 2, h * 2, behind ? INK.red : placed ? INK.green : INK.amber, 3);
      // Where the nose points: straight in when it sits on the cross.
      const out = rotate(conjugate(state.ship.attitude), a.out);
      p.circle(x - out.x * R * 1.6, y + out.y * R * 1.6, 9, square ? INK.green : INK.amber, 2.5);
      p.unclip();
      p.line([x - 26, y, x - 8, y], INK.cyan, 2.5); p.line([x + 8, y, x + 26, y], INK.cyan, 2.5);
      p.line([x, y - 26, x, y - 8], INK.cyan, 2.5); p.line([x, y + 8, x, y + 26], INK.cyan, 2.5);
    }
    const row = (at: number, name: string, value: string, fine: boolean) => {
      p.text(l, at, name, { size: 17, color: INK.quiet });
      p.text(r, at + 25, value, { size: 26, align: 'right', color: fine ? INK.green : INK.amber });
    };
    row(40, a.port ? 'HEIGHT' : 'TO THE CLAMPS', m(a.left), a.left > 0);
    row(100, 'OFF THE LINE', m(a.aside), placed);
    row(160, `${a.port ? 'SINKING' : 'CLOSING'}, MAX ${Math.round(a.limit * 1000)}`, `${Math.round(a.closing * 1000)} m/s`, slow);
    row(220, a.port ? 'LEVEL' : 'NOSE OFF', `${Math.round((Math.acos(Math.min(1, a.square)) * 180) / Math.PI)}°`, square);
    p.text(352, 298, advice(a), { size: 19, color: INK.amber, max: 430 });
  }

  /** The Sun's planets, or a planet's moons while the journey stays among them, seen from above. */
  private chart(p: Painter, x: number, y: number, R: number, frame: Snapshot): void {
    const { state, system } = this.sim;
    const target = state.targetId ? system.get(state.targetId) : null;
    const here = system.get(state.ship.refId);
    const local = here.kind !== 'star' && here.planet && here.planet.children.some((c) => c.kind === 'moon') && (!target || target.planet === here.planet);
    const middle = local ? here.planet! : system.sun;
    const outer = Math.max(...middle.children.map((b) => b.orbit?.semiMajorAxis ?? 0)) * 1.04;
    // Distances are squeezed so that the inner orbits stay apart.
    const squeeze = local ? 0.6 : 0.45;
    const centre = frame.eph.position[middle.id];
    const place = (at: Vec3): [number, number] => {
      const dx = at.x - centre.x, dz = at.z - centre.z, d = Math.hypot(dx, dz) || 1, r = Math.min(1.08, (d / outer) ** squeeze) * R;
      return [x + (dx / d) * r, y + (dz / d) * r];
    };
    if (!local && system.id === 'sol') for (const au of [2.2, 2.6, 3.1]) p.circle(x, y, ((au * AU) / outer) ** squeeze * R, '#1c2a2a', 3);
    for (const b of middle.children) {
      if (!b.orbit) continue;
      p.circle(x, y, (b.orbit.semiMajorAxis / outer) ** squeeze * R, b.id === state.targetId ? '#7a5a24' : b.kind === 'station' ? '#174047' : '#1f4a53');
    }
    p.circle(x, y, local ? 9 : 7, middle.def.color, 0);
    for (const b of middle.children) {
      const [bx, by] = place(frame.eph.position[b.id]);
      if (b.isStation) { if (b.kind === 'station') p.rect(bx - 3, by - 3, 6, 6, INK.cyan); } else p.circle(bx, by, b.kind === 'planet' ? 4.5 : 3.5, b.def.color, 0);
    }
    const [sx, sy] = place(frame.shipPosition);
    if (target) {
      const [tx, ty] = place(frame.eph.position[target.id]);
      p.line([sx, sy, tx, ty], INK.amber, 2, 6);
      p.box(tx - 9, ty - 9, 18, 18, INK.amber, 2.5);
      const right = tx < x + 40;
      p.text(tx + (right ? 15 : -15), ty, target.name, { size: 17, color: INK.amber, align: right ? 'left' : 'right' });
    }
    // The ship, with its nose where it points on the chart.
    const nose = rotate(frame.attitude, { x: 0, y: 0, z: -1 }), l = Math.hypot(nose.x, nose.z) || 1, nx = nose.x / l, nz = nose.z / l;
    p.poly([sx + nx * 13, sy + nz * 13, sx - nx * 7 - nz * 8, sy - nz * 7 + nx * 8, sx - nx * 7 + nz * 8, sy - nz * 7 - nx * 8], INK.green);
    p.text(352, 28, local || system.id !== 'sol' ? middle.name.toUpperCase() : 'SOLAR SYSTEM', { size: 18, color: INK.quiet });
    p.text(352, 300, state.docked ? system.get(state.docked).name : here.kind === 'star' ? '' : here.name, { size: 17, color: INK.green, max: 180 });
  }

  /** Compass with the ports round about, height, climb and position. */
  private surface(p: Painter, frame: Snapshot): void {
    const { state, system } = this.sim;
    const fix = this.sim.surface!;
    const x0 = 352, w = 428, mid = x0 + w / 2, span = 110;
    const at = (degrees: number) => mid + ((((degrees - fix.heading) % 360) + 540) % 360 - 180) * (w / span);
    p.clip(x0, 14, w, 90);
    for (let d = 0; d < 360; d += 5) {
      const x = at(d);
      if (x < x0 || x > x0 + w) continue;
      const major = d % 45 === 0, named = d % 15 === 0;
      p.line([x, 18, x, major ? 34 : named ? 30 : 25], major ? INK.cyan : '#4a7a82', 2);
      if (named) p.text(x, 52, major ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][d / 45] : String(d), { size: 20, align: 'center', color: major ? INK.cyan : INK.quiet });
    }
    const world = system.get(state.ship.refId), up = normalize(sub(frame.shipPosition, frame.eph.position[world.id]));
    for (const body of system.bodies) {
      const isTarget = body.id === state.targetId;
      if (body === world || body.id === state.docked || (!isTarget && (body.kind !== 'port' || body.parent !== world))) continue;
      const x = at(bearing(sub(frame.eph.position[body.id], frame.shipPosition), up, world));
      const edge = Math.max(x0 + 14, Math.min(x0 + w - 14, x)), color = isTarget ? INK.amber : INK.green;
      if (edge === x) p.poly([x, 72, x + 11, 92, x - 11, 92], color);
      else { const s = x < mid ? -1 : 1; p.poly([edge + s * 11, 82, edge - s * 7, 71, edge - s * 7, 93], color); }
    }
    for (const rig of state.rigs) {
      if (rig.bodyId !== world.id) continue;
      const to = sub(rotate(system.orientation(world, frame.eph), rig.site), up), x = at(bearing(to, up, world));
      if (x > x0 + 8 && x < x0 + w - 8) p.poly([x, 74, x + 8, 82, x, 90, x - 8, 82], INK.cyan);
    }
    p.unclip();
    p.line([mid, 14, mid, 64], '#ffffff', 3);
    const climb = Math.round(fix.climb * 1000), sinking = !state.docking && fix.climb < 0 && fix.height / -fix.climb < 4;
    const row = (y: number, name: string, value: string, color: string, size = 26) => {
      p.text(x0, y, name, { size: 20, color: INK.quiet });
      p.text(x0 + w, y, value, { size, align: 'right', color });
    };
    row(138, 'HEIGHT', state.landed ? 'landed' : formatHeight(fix.height), INK.cyan, 36);
    row(192, 'CLIMB', `${climb > 0 ? '+' : climb < 0 ? '−' : ''}${Math.abs(climb).toLocaleString('en-GB')} m/s`, sinking ? INK.red : INK.text);
    row(236, 'POSITION', formatPlace(fix.lat, fix.lon), INK.text);
    row(280, 'WORLD', world.name, INK.text);
  }

  // --- Strip over the displays -------------------------------------------

  private strip(p: Painter): void {
    const { sim } = this;
    const { state } = sim;
    const { warp } = state;
    const [a, b, c] = STRIP;
    p.text(a + 14, 26, formatDate(state.time), { size: 21, color: INK.cyan });
    const at = a + 268;
    p.button('slower', at, 7, 36, 38, '−', { run: () => sim.changeWarp(-1), size: 24 });
    p.button('faster', at + 200, 7, 36, 38, '+', { run: () => sim.changeWarp(1), size: 24 });
    const held = warp.effective < warp.requested;
    p.text(at + 118, 18, held ? `${formatWarp(warp.effective)} (${formatWarp(warp.requested)})` : formatWarp(warp.effective),
      { size: held ? 18 : 23, align: 'center', color: held ? INK.amber : warp.effective > 1 ? INK.green : INK.text });
    WARP_LEVELS.forEach((level, i) => {
      const x = at + 45 + i * 21.5;
      p.rect(Math.round(x), 35, 17, 7, level <= warp.effective ? INK.green : level <= warp.requested ? INK.amber : INK.faint);
      p.spot(`warp${i}`, x - 2, 28, 21, 22, () => sim.setWarp(level));
    });

    const m = this.message;
    const text = m?.text ?? (this.guide || (held && warp.reason ? `Time held at ${formatWarp(warp.effective)}: ${warp.reason}` : ''));
    const color = m ? (m.level === 'warn' ? INK.amber : m.level === 'good' ? INK.green : INK.text) : INK.amber;
    const size = text.length * 20 * 0.62 > 1180 ? 16 : text.length * 20 * 0.62 > 612 ? 18 : 20;
    const lines = text.length * size * 0.62 > 612 ? 2 : 1;
    p.wrap(b + 14, lines === 1 ? 27 : 16, 612, text, { size, color, lines: 2, leading: 1.18 });

    const ref = sim.system.get(state.ship.refId), the = ref.id === 'moon' ? 'the Moon' : ref.name;
    const place = state.docked ? `At ${sim.system.get(state.docked).name}` : state.landed ? `Landed on ${the}` : sim.surface ? `Low over ${the}`
      : state.jump?.phase === 'tunnel' ? 'In hyperspace' : ref.kind === 'star' ? (ref.id === 'sun' ? 'Between the planets' : `${ref.name}, open space`) : ref.kind === 'station' ? `Near ${ref.name}`
      : `${the}, ${formatDistance(Math.max(0, length(state.ship.position) - ref.radius))} up`;
    const money = `${state.credits.toLocaleString('en-GB')} cr`;
    p.text(c + 14, 26, place, { size: 19, color: INK.text, max: 470 - money.length * 13 });
    p.text(c + 498, 26, money, { size: 21, align: 'right', color: INK.amber });
  }

  // --- Lit keys ----------------------------------------------------------

  private keys(p: Painter): void {
    const { sim, on } = this;
    const { state, system } = sim;
    const { ship } = state, ref = system.get(ship.refId);
    const path = !state.assist && ref.mu > 0 ? orbitOf(ship.position, ship.velocity, ref.mu) : null;
    const nearStation = ref.kind === 'station' && length(ship.position) <= DOCKING_RANGE;
    const landing = state.docking ? !!state.docking.site : !nearStation && sim.canLand;
    const berthed = !!state.docked || !!state.landed || !!state.docking;
    const world = sim.surveyor.inRange;
    const page = this.console.open ? this.console.page : null;
    let i = 0;
    const key = (label: string, hint: string, run: () => void, lit = false, offer = false) => {
      const x = i * KEY.w;
      const over = p.spot(label + i++, x, 0, KEY.w, KEY.h, run);
      const color = offer ? '#1d1200' : lit ? INK.green : INK.text;
      p.rect(x, 0, KEY.w, KEY.h, offer ? INK.amber : lit ? '#113321' : '#0a171c');
      p.box(x + 2, 2, KEY.w - 4, KEY.h - 4, over ? '#ffffff' : lit ? INK.green : offer ? '#ffd48a' : '#1f474f', over ? 3.5 : 2);
      p.text(x + KEY.w / 2, 17, label, { size: 16, align: 'center', color, bold: lit || offer });
      p.text(x + KEY.w / 2, 33, hint, { size: 12, align: 'center', color: offer ? color : INK.amber });
    };
    key('AUTO', 'P', () => sim.toggleAutopilot(), !!state.autopilot || !!state.jump);
    key('CRUISE', 'J', () => sim.toggleCruise(), state.cruise);
    key('ASSIST', 'Z', () => sim.toggleAssist(), state.assist);
    key('STOP', 'X', () => sim.stop(), state.stopping);
    const wild = !!state.landed && !state.docked;
    // There is no orbit to enter among the rocks or on the ground, so the key serves the miner there.
    const { offer } = sim.fleet;
    const tanker = sim.drive.offer;
    if (tanker) key('TANKER', 'B', () => { sim.drive.callTanker(); }, false, true);
    else if (offer) key(sim.fleet.demand ? 'PAY OFF' : 'HELP', 'B', () => { sim.fleet.hail(); }, false, true);
    else if (wild || state.rock || state.drill !== null) key('MINE', 'B', () => sim.miner.use(), state.drill !== null, state.drill === null && (wild ? !!sim.miner.nearRig || !sim.miner.refusal() : specOf(ship).cutter > 0 && (sim.miner.fix?.gap ?? 9) <= CUT_RANGE));
    else key('ORBIT', 'G', () => sim.toggleOrbit(), state.circling || (!!path && path.low >= ref.surfaceRadius));
    key('NAV', 'Tab', () => on.open('nav'), page === 'nav');
    key('MAP', 'M', () => on.open('map'), page === 'map');
    key('TRADE', 'K', () => on.open('trade'), page === 'trade', !!state.docked && page !== 'trade');
    key('MISSIONS', 'I', () => on.open('missions'), page === 'missions');
    key('CARGO', 'Y', () => on.open('inventory'), page === 'inventory');
    key('SYSTEMS', 'U', () => on.open('systems'), page === 'systems');
    key(state.scan ? 'SCANNING' : 'SCAN', 'R', () => sim.surveyor.toggle(), !!state.scan, !state.scan && !state.autopilot && (state.rock ? !sim.miner.fix?.known : !!world && sim.surveyor.wants(world)));
    key(state.docked ? 'LAUNCH' : state.landed ? 'TAKE OFF' : state.clearance ? 'COMPUTER' : landing ? 'LAND' : 'DOCK', 'F', () => on.dock(), berthed, (nearStation || !!sim.portInRange) && !berthed && !state.autopilot);
    key('TARGET', 'T', () => on.target());
    key('VIEW', 'V C', () => on.view());
    key('HELP', 'H', () => on.menu());
  }

  /** Two short lists: how to fly somewhere, and then how to trade. */
  private updateGuide(dt: number, view: { steering: boolean; external: boolean }): void {
    const { state } = this.sim;
    const g = state.guide;
    const flying = !g.arrived && !g.docked, career = g.sold;
    const steps: [string, boolean][] = flying ? [
      ['Press Tab and pick a world', g.target], ['Press P to let the autopilot fly', g.autopilot],
      ['Press the full stop key to speed up time', g.warp], ['Arrive at your destination', g.arrived],
    ] : career ? [
      ['Dock at a station and take a job (I)', g.job], ['Finish the job (press I to see it)', g.jobDone],
      ['Arrive at a world and press R to scan it', g.scanned], ['Fit an upgrade at a station (U)', g.upgraded],
    ] : [
      ['Fly to a station (Tab, then P)', g.docked || !!this.sim.portInRange || this.sim.system.get(state.ship.refId).kind === 'station'],
      ['Close by, press F twice: clearance, then the computer', g.docked],
      ['Buy goods marked green (K)', g.bought], ['Sell them for a profit elsewhere', g.sold],
    ];
    const next = steps.findIndex(([, done]) => !done);
    if (next === -1) this.guideDone += dt;
    this.guide = state.docked && !this.console.open && this.guideDone > 6 ? 'Press K to trade, or F to launch'
      : this.sim.drive.offer ? `Too little fuel to jump, and none for sale here. Press B to ${this.sim.drive.offer}.`
      : state.docking ? '' : this.guideDone <= 6
        ? (next === -1 ? 'Well flown. The Solar System is yours.' : `${flying ? 'First flight' : career ? 'Freelance pilot' : 'First trade'} ${next + 1} of 4: ${steps[next][0]}`)
        : !state.autopilot && !state.targetId && !state.star && !view.steering
          ? (view.external ? 'Click or drag the view to steer with the mouse' : 'Click the window to look round. Right button steers.') : '';
  }
}
