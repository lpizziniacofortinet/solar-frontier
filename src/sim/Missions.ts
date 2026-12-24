import { COMMODITIES, commodity } from '../data/commodities';
import { station } from '../data/stations';
import { STARS } from '../data/catalogue';
import { SURVEYS } from '../data/surveys';
import { distance } from './math';
import { travelTime } from './Navigation';
import { hash, pick } from './random';
import { chartOf, lightYears, starOf } from './Sector';
import type { Ephemeris, SolarSystem } from './SolarSystem';
import { WAYFARER } from './Spacecraft';
import { nameFor } from './Traffic';

export type MissionKind = 'delivery' | 'emergency' | 'passengers' | 'collection' | 'survey' | 'race' | 'bounty' | 'escort' | 'rescue';

/** A job as offered. Like prices, offers follow from the station and the date alone. */
export interface Mission {
  id: string;
  kind: MissionKind;
  from: string;
  /** Where the job ends: a station to dock at, or the last body of a race. */
  to: string;
  /** Freight, or goods to be found and brought. */
  good: string | null;
  tonnes: number;
  passengers: number;
  /** Bodies to scan or to pass, in order. */
  stops: string[];
  reward: number;
  /** Seconds allowed from the moment the job is taken. */
  allowance: number;
  /** Reputation gained for success. */
  honour: number;
  /** Reputation needed to be given the job. */
  standing: number;
  /** The ship that the job is about, and how hard those round it are, 0 to 2. */
  quarry?: { name: string; ship: string; tough: number };
}

export interface ActiveMission extends Mission {
  accepted: number;
  deadline: number;
  /** Stops done so far. */
  progress: number;
}

export interface MissionRecord { kind: MissionKind; from: string; to: string; reward: number; time: number; success: boolean }

export interface MissionState {
  active: ActiveMission[];
  /** Offers already taken, so that they leave the board. */
  taken: string[];
  /** Latest first. */
  record: MissionRecord[];
  completed: number;
}

export const createMissions = (): MissionState => ({ active: [], taken: [], record: [], completed: 0 });

export const MAX_JOBS = 5;
/** Hold space for one passenger's cabin and supplies, tonnes. */
export const CABIN = 2;

/** Hold space a job takes while it is under way. */
export const berth = (m: Mission): number =>
  m.kind === 'delivery' || m.kind === 'emergency' ? m.tonnes : m.passengers * CABIN;
export const freight = (active: Mission[]): number => active.reduce((sum, m) => sum + berth(m), 0);

const RANKS: [number, string][] = [[75, 'Renowned'], [50, 'Respected'], [30, 'Trusted'], [12, 'Known'], [0, 'Newcomer']];
export const rankOf = (reputation: number): string => RANKS.find(([least]) => reputation >= least)![1];
/** Stations pay well-known pilots up to half as much again. */
export const payFor = (m: Mission, reputation: number): number => Math.round((m.reward * (1 + reputation / 200)) / 10) * 10;

const HOUR = 3600;
/** Each place on the board: the kinds of job it holds, and the standing it asks for. */
const SLOTS: { kinds: MissionKind[]; standing: number; far?: boolean }[] = [
  { kinds: ['delivery'], standing: 0 },
  { kinds: ['passengers'], standing: 0 },
  { kinds: ['collection'], standing: 0 },
  { kinds: ['survey'], standing: 0 },
  { kinds: ['emergency'], standing: 0 },
  { kinds: ['race'], standing: 0 },
  { kinds: ['delivery', 'passengers', 'emergency'], standing: 12 },
  { kinds: ['delivery', 'survey', 'race'], standing: 30 },
  { kinds: ['rescue'], standing: 0 },
  { kinds: ['bounty'], standing: 0 },
  { kinds: ['escort', 'bounty'], standing: 12 },
  { kinds: ['delivery', 'passengers'], standing: 0, far: true },
];

/** Autopilot time between two places for an unimproved ship, with docking. */
const tripTime = (eph: Ephemeris, a: string, b: string): number =>
  travelTime(Math.max(50, distance(eph.position[a], eph.position[b])), 0, WAYFARER.acceleration) + 600;

const round = (n: number): number => Math.round(n / 10) * 10;
const between = (low: number, high: number, seed: string): number => low + Math.floor(hash(seed) * (high - low + 1));

/** The jobs on a station's board at a given time. */
export function offersAt(system: SolarSystem, from: string, time: number): Mission[] {
  return SLOTS.map(({ kinds, standing, far }, slot) => {
    // Places change at different times, so the board is never swept clean at once.
    const period = (40 + slot * 7) * HOUR;
    const n = Math.floor(time / period + hash(`${from}.${slot}`));
    const id = `${from}.${slot}.${n}`;
    const eph = system.ephemeris((n - hash(`${from}.${slot}`)) * period);
    if (far) return makeFar(system, id, from, pick(kinds, `${id}.kind`));
    return makeOffer(system, eph, id, from, pick(kinds, `${id}.kind`), standing);
  });
}

/** Work that leads to another star. */
function makeFar(system: SolarSystem, id: string, from: string, kind: MissionKind): Mission {
  const near = STARS.filter((s) => s.people && s.id !== system.id).sort((a, b) => lightYears(system.id, a.id) - lightYears(system.id, b.id)).slice(0, 4);
  const goal = pick(near, `${id}.star`), ly = lightYears(system.id, goal.id), places = chartOf(goal.id).stations, to = pick(places.slice(0, 6), `${id}.to`).body.id;
  const m: Mission = { id, kind, from, to, good: null, tonnes: 0, passengers: 0, stops: [], reward: 0, allowance: Math.ceil(ly * 30 + 96) * HOUR, honour: 6, standing: 0 };
  if (kind === 'delivery') {
    m.good = pick(['electronics', 'medical', 'science', 'machinery', 'food'], `${id}.good`);
    m.tonnes = between(4, 14, `${id}.t`);
    m.reward = round((900 + 420 * ly) * (0.7 + m.tonnes / 14));
  } else {
    m.passengers = between(1, 5, `${id}.p`);
    m.reward = round((500 + 240 * ly) * (m.passengers + 1) * 0.7);
  }
  return m;
}

/** Whether a job ends at another star than the one it was given at. */
export const isFar = (m: Mission): boolean => starOf(m.to) !== starOf(m.from);

function makeOffer(system: SolarSystem, eph: Ephemeris, id: string, from: string, kind: MissionKind, standing: number): Mission {
  const big = standing > 0;
  const others = system.stations.map((s) => s.body.id).filter((s) => s !== from);
  // A freighter can only be seen in to a station in orbit.
  if (kind === 'escort' && !others.some((s) => station(s)!.body.kind === 'station')) kind = 'bounty';
  const m: Mission = {
    id, kind, from, to: pick(others, `${id}.to`), good: null, tonnes: 0, passengers: 0, stops: [],
    reward: 0, allowance: 0, honour: big ? 5 : 3, standing,
  };
  const needs = (s: string, good: string) => station(s)!.needs[good];
  const best = (score: (good: string) => number, choices: number) =>
    pick(COMMODITIES.filter((c) => !c.legalAt).map((c) => c.id).sort((a, b) => score(b) - score(a)).slice(0, choices), `${id}.good`);
  const hours = tripTime(eph, from, m.to) / HOUR;

  switch (kind) {
    case 'delivery':
      m.good = best((g) => needs(m.to, g) - needs(from, g), 4);
      m.tonnes = big ? between(16, 30, `${id}.t`) : between(3, 14, `${id}.t`);
      m.reward = (220 + 270 * hours) * (0.55 + m.tonnes / 12);
      m.allowance = (hours * 2.5 + 6) * HOUR;
      break;
    case 'emergency':
      m.good = pick(['medical', 'food', 'water', 'machinery'], `${id}.good`);
      m.tonnes = big ? between(12, 20, `${id}.t`) : between(2, 8, `${id}.t`);
      m.reward = (420 + 420 * hours) * (0.7 + m.tonnes / 14);
      m.allowance = (hours * 1.35 + 0.5) * HOUR;
      m.honour += 2;
      break;
    case 'passengers':
      m.passengers = big ? between(7, 12, `${id}.p`) : between(1, 5, `${id}.p`);
      m.reward = (130 + 150 * hours) * (m.passengers + 1);
      m.allowance = (hours * 2 + 4) * HOUR;
      break;
    case 'collection': {
      // The station asks for something it is short of. The pilot finds it anywhere and is paid well over the odds.
      m.to = from;
      m.good = best((g) => needs(from, g), 4);
      m.tonnes = between(3, 10, `${id}.t`);
      m.reward = m.tonnes * commodity(m.good).price * (1 + 0.38 * needs(from, m.good)) * 1.45 + 150;
      const suppliers = others.filter((s) => needs(s, m.good!) < 0);
      const source = (suppliers.length ? suppliers : others).reduce((near, s) =>
        (tripTime(eph, from, s) < tripTime(eph, from, near) ? s : near));
      m.allowance = ((tripTime(eph, from, source) * 4) / HOUR + 24) * HOUR;
      break;
    }
    case 'survey': {
      m.to = from;
      m.stops = [pick(Object.keys(SURVEYS).filter((b) => b !== 'earth' && system.has(b)), `${id}.body`)];
      const out = tripTime(eph, from, m.stops[0]) / HOUR;
      m.reward = 380 + 480 * out + (big ? 700 : 0);
      m.allowance = (out * 4 + 12) * HOUR;
      break;
    }
    case 'race': {
      const bodies = system.bodies.filter((b) => b.kind === 'planet' || b.kind === 'moon').map((b) => b.id);
      let at = from, total = 0;
      for (let i = 0; i < (big ? 4 : 3); i++) {
        const next = pick(bodies.filter((b) => !m.stops.includes(b)), `${id}.stop${i}`);
        total += tripTime(eph, at, next) / HOUR;
        m.stops.push(next);
        at = next;
      }
      m.to = at;
      m.reward = 260 + 330 * total;
      m.allowance = (total * 1.2 + 0.5) * HOUR;
      break;
    }
  }
  if (kind === 'rescue' || kind === 'bounty') {
    // Somewhere with an orbit to be found in, and not too far off to be worth the trip.
    const worlds = system.bodies.filter((b) => (b.kind === 'planet' || b.kind === 'moon') && b.radius > 20).map((b) => b.id).sort((a, b) => tripTime(eph, from, a) - tripTime(eph, from, b));
    const where = pick(worlds.slice(0, big ? 12 : 7), `${id}.world`), out = tripTime(eph, from, where) / HOUR;
    m.to = from;
    m.stops = [where];
    m.allowance = (out * 5 + 24) * HOUR;
    m.honour += 1;
    if (kind === 'rescue') {
      m.passengers = between(2, 4, `${id}.p`);
      m.quarry = { name: nameFor('trader', id), ship: pick(['wayfarer', 'packhorse', 'pathfinder'], `${id}.ship`), tough: hash(`${id}.lurks`) < 0.35 ? 1 : 0 };
      m.reward = 700 + 420 * out + 500 * m.quarry.tough;
    } else {
      const tough = big ? 1 + Math.round(hash(`${id}.tough`)) : 0;
      m.quarry = { name: nameFor('pirate', id), ship: ['swallow', 'wayfarer', 'sentinel'][tough], tough };
      m.reward = 900 + 1300 * tough + 330 * out;
    }
  }
  if (kind === 'escort') {
    const orbital = others.filter((s) => station(s)!.body.kind === 'station');
    m.to = pick(orbital, `${id}.port`);
    m.quarry = { name: nameFor('trader', id), ship: pick(['packhorse', 'atlas'], `${id}.ship`), tough: Math.round(hash(`${id}.tough`)) };
    m.reward = 1500 + 900 * m.quarry.tough + 330 * (tripTime(eph, from, m.to) / HOUR);
    m.allowance = ((tripTime(eph, from, m.to) / HOUR) * 3 + 24) * HOUR;
  }
  m.reward = round(m.reward);
  m.allowance = Math.ceil(m.allowance / HOUR) * HOUR;
  return m;
}

/** Where a job sends the pilot next. */
export function nextStop(m: Mission & { progress?: number }): string {
  return m.stops[m.progress ?? 0] ?? m.to;
}
