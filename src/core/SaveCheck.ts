import { COMMODITIES } from '../data/commodities';
import { UPGRADES } from '../data/upgrades';
import { WEAPONS } from '../data/weapons';
import { type Career, createCareer } from '../sim/Career';
import { WARP_LEVELS } from '../sim/constants';
import type { Quat, Vec3 } from '../sim/math';
import type { ActiveMission, MissionRecord } from '../sim/Missions';
import { MAX_RIGS, type Rig } from '../sim/Rigs';
import { isPlace } from '../sim/Sector';
import { type ShipState, SPACECRAFT, createShip } from '../sim/Spacecraft';
import type { Craft } from '../sim/Traffic';
import type { GameState, TradeRecord } from './GameState';

/**
 * A saved flight can come from anybody: a file, or text from a friend. So nothing in it is taken on trust. Each field is copied
 * only if it is of the right kind and within bounds, and whatever the game does not know is left behind.
 */

/** Longest save that is read, in characters. A long career takes less than a tenth of this. */
export const LONGEST = 2_000_000;

/** Returns the checked value, or throws `Bad`. */
type Check<T> = (value: unknown) => T;
class Bad extends Error {}
const bad = (): never => { throw new Bad(); };

const number = (least = -1e15, most = 1e15): Check<number> => (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(most, Math.max(least, v)) : bad());
const whole = (least: number, most: number): Check<number> => (v) => Math.round(number(least, most)(v));
const amount = number(0);
const text: Check<string> = (v) => (typeof v === 'string' && v.length <= 80 ? v : bad());
const flag: Check<boolean> = (v) => (typeof v === 'boolean' ? v : bad());
const oneOf = <T extends string | number>(...all: readonly T[]): Check<T> => (v) => (all.includes(v as T) ? (v as T) : bad());
const good = oneOf(...COMMODITIES.map((c) => c.id));
const place: Check<string> = (v) => (isPlace(text(v)) ? (v as string) : bad());

/** What `check` makes of it, or something else if that fails. */
const or = <T, U>(check: Check<T>, other: U): Check<T | U> => (v) => {
  try { return check(v); } catch (e) { if (e instanceof Bad) return other; throw e; }
};
const maybe = <T>(check: Check<T>): Check<T | null> => or(check, null);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : bad());

/** An object with exactly these fields. Fields whose check gives undefined are left out. */
const shape = <T extends object>(fields: { [K in keyof Required<T>]: Check<T[K]> }): Check<T> => (v) => {
  const from = record(v), made: Record<string, unknown> = {};
  for (const key of Object.keys(fields) as (keyof T & string)[]) {
    const value = fields[key](Object.hasOwn(from, key) ? from[key] : undefined);
    if (value !== undefined) made[key] = value;
  }
  return made as T;
};
/** A list, less the entries that fail. */
const list = <T>(check: Check<T>, most: number): Check<T[]> => (v) => {
  if (!Array.isArray(v)) return [];
  return v.slice(0, most).map(or(check, undefined)).filter((x) => x !== undefined) as T[];
};
/** The same for a table. */
const table = <T>(check: Check<T>, most: number, name: Check<string> = text): Check<Record<string, T>> => (v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const made: [string, T][] = [];
  for (const [key, value] of Object.entries(v).slice(0, most)) {
    const id = or(name, undefined)(key), entry = or(check, undefined)(value);
    // Names that every object has would be mistaken for entries, or worse.
    if (id !== undefined && entry !== undefined && !(id in Object.prototype)) made.push([id, entry]);
  }
  return Object.fromEntries(made);
};

const vec3 = shape<Vec3>({ x: number(), y: number(), z: number() });
const unit = number(-1.01, 1.01);
const turn: Check<Quat> = (v) => {
  const q = shape<Quat>({ x: unit, y: unit, z: unit, w: unit })(v);
  return Math.hypot(q.x, q.y, q.z, q.w) > 0.5 ? q : bad();
};

const levels = shape<ShipState['upgrades']>(Object.fromEntries(UPGRADES.map((u) => [u.kind, or(whole(1, u.levels.length), undefined)])) as never);
const fresh = createShip();
const ship = shape<ShipState>({
  specId: oneOf(...Object.keys(SPACECRAFT)), upgrades: or(levels, {}), refId: text, position: vec3, velocity: vec3, attitude: turn,
  angularVelocity: or(vec3, fresh.angularVelocity), fuel: number(0, 100), hull: number(0, 100), heat: or(number(0, 1000), 0), thrust: or(number(-5, 5), 0),
  weapons: list(maybe(oneOf(...WEAPONS.map((w) => w.id))), 8), missiles: or(whole(0, 100), 0), screen: or(number(0, 1e4), 0), charge: or(number(0, 1e4), fresh.charge), gunHeat: or(number(0, 100), 0),
});

const kind = oneOf('delivery', 'emergency', 'passengers', 'collection', 'survey', 'race', 'bounty', 'escort', 'rescue');
const anyMission = shape<ActiveMission>({
  id: text, kind, from: place, to: place, good: maybe(good), tonnes: number(0, 1e4), passengers: whole(0, 1000), stops: list(place, 20), reward: amount, allowance: amount, honour: number(0, 100), standing: number(0, 100),
  quarry: or(shape<NonNullable<ActiveMission['quarry']>>({ name: text, ship: oneOf(...Object.keys(SPACECRAFT)), tough: whole(0, 2) }), undefined),
  accepted: number(), deadline: number(), progress: whole(0, 20),
});
/** Each kind of job speaks of its own things, which have to be there. */
const mission: Check<ActiveMission> = (v) => {
  const m = anyMission(v), { kind: k } = m;
  const goods = k === 'delivery' || k === 'emergency' || k === 'collection', ships = k === 'bounty' || k === 'escort' || k === 'rescue', places = k === 'survey' || k === 'race';
  return (goods && !m.good) || (ships && !m.quarry) || (places && !m.stops.length) ? bad() : m;
};
const craft = shape<Craft>({
  id: text, kind: oneOf('trader', 'patrol', 'pirate', 'pod', 'wreck'), name: text, ship, mood: oneOf('lane', 'attack', 'flee', 'leave', 'convoy', 'adrift', 'inspect', 'demand'),
  prey: maybe(text), from: maybe(place), to: maybe(place), cargo: maybe(shape({ good, tonnes: number(0, 1e4) })), bounty: number(0, 1e6), known: flag,
  age: number(), reload: number(), away: number(), side: vec3, punch: number(0, 10), mission: maybe(text),
});
const rig = shape<Rig>({ id: whole(0, 1e9), bodyId: place, site: vec3, good, rate: number(0, 1000), stored: number(0, 1e5), left: number(0, 1e9), since: number() });
const trade = shape<TradeRecord>({ time: number(), stationId: place, commodity: good, tonnes: number(), credits: number(), profit: number() });
const job = shape<MissionRecord>({ kind, from: place, to: place, reward: amount, time: number(), success: flag });
const none = createCareer();
const career = (before: Career): Check<Career> => (v) => {
  const from = or(record, {})(v) as Record<string, unknown>, made = { ...before };
  for (const key of Object.keys(none) as (keyof Career)[]) if (key !== 'landedOn') made[key] = or(amount, before[key])(from[key]);
  return { ...made, landedOn: list(place, 2000)(from.landedOn) };
};

const GUIDE = ['target', 'autopilot', 'warp', 'arrived', 'docked', 'bought', 'sold', 'job', 'jobDone', 'scanned', 'upgraded', 'scooped', 'mined'] as const;

/** The whole of a flight. `base` is a new one, for what an older save does not have yet. Null if it cannot be flown. */
export function checkState(value: unknown, base: GameState, careerSoFar: (s: Pick<GameState, 'missions' | 'surveys' | 'ledger'>) => Career): GameState | null {
  try {
    const flight = shape<GameState>({
      // Later than this, dates can no longer be written.
      time: (v) => (number()(v) === number(0, 1e12)(v) ? (v as number) : bad()),
      ship,
      targetId: maybe(text),
      autopilot: maybe(shape({ phase: oneOf('align', 'burn', 'brake', 'turn'), waypoint: maybe(shape({ bodyId: text, offset: vec3 })) })),
      docking: maybe(shape<NonNullable<GameState['docking']>>({ stationId: text, site: or(vec3, undefined), phase: oneOf('gate', 'final', 'launch'), thenAutopilot: or(flag, false) })),
      clearance: maybe(text), docked: maybe(text),
      landed: maybe(shape({ bodyId: text, position: vec3, attitude: turn })),
      credits: or(number(0), base.credits),
      cargo: table(shape({ tonnes: number(0, 1e4), cost: amount }), 100, good),
      market: table(shape({ amount: number(-1e6, 1e6), time: number() }), 5000),
      ledger: (v) => { const l = or(record, {})(v) as Record<string, unknown>; return { profit: or(number(), 0)(l.profit), trades: list(trade, 20)(l.trades) }; },
      cruise: or(flag, false), assist: or(flag, true), stopping: or(flag, false),
      warp: or(shape({ requested: oneOf(...WARP_LEVELS), effective: oneOf(...WARP_LEVELS), reason: text }), base.warp),
      guide: (v) => { const g = or(record, {})(v) as Record<string, unknown>; return Object.fromEntries(GUIDE.map((k) => [k, g[k] === true])) as GameState['guide']; },
      missions: (v) => {
        const m = or(record, {})(v) as Record<string, unknown>;
        return { active: list(mission, 5)(m.active), taken: list(text, 5000)(m.taken), record: list(job, 200)(m.record), completed: or(whole(0, 1e9), 0)(m.completed) };
      },
      reputation: or(number(0, 100), 0),
      scan: maybe(shape({ bodyId: text, progress: number(0, 1) })),
      surveys: table(shape({ time: number(), value: amount, sold: flag }), 2000, place),
      circling: or(flag, false),
      visited: (v) => (Array.isArray(v) ? list(place, 2000)(v) : base.visited),
      career: () => base.career,
      rock: maybe(text), assayed: list(text, 200), mined: table(amount, 300), drill: maybe(number(0, 1)),
      rigs: list(rig, MAX_RIGS), rigsAboard: or(whole(0, MAX_RIGS), 0),
      craft: list(craft, 40), contact: maybe(text), gone: table(number(), 5000),
      law: or(shape({ fine: number(0, 1e9), since: number(), wanted: number(0, 1e9) }), base.law),
      system: or(text, base.system), star: maybe(text), stars: (v) => (Array.isArray(v) ? list(text, 100)(v) : base.stars),
      jump: maybe(shape<NonNullable<GameState['jump']>>({ to: text, phase: oneOf('clear', 'align', 'charge', 'tunnel'), left: number(0, 100), wrong: or(flag, undefined) })),
      cloud: maybe(shape({ at: vec3, time: number() })),
      met: or(text, ''),
    })(value);
    return { ...flight, career: career(careerSoFar(flight))((value as GameState).career) };
  } catch (e) {
    if (e instanceof Bad) return null;
    throw e;
  }
}
