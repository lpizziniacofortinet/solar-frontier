import type { GameState } from '../core/GameState';
import { WARP_LEVELS } from './constants';
import { skims } from './Atmosphere';
import { cross, distance, dot, length, normalize, sub } from './math';
import { courseTo, shipGlobal, shipGlobalVelocity } from './Navigation';
import { isLow, heldFrame } from './Surface';
import type { Ephemeris, SolarSystem } from './SolarSystem';

export interface WarpLimit { max: number; reason: string }

/** Real seconds that arrival must stay away at the current time setting. */
const ARRIVAL_LOOKAHEAD = 1;
/** The same for a body the pilot is flying towards by hand, who needs time to react. */
const HAZARD_LOOKAHEAD = 4;

/** And for the deadline of a job. */
const DEADLINE_LOOKAHEAD = 0.5;

const floorLevel = (value: number): number => {
  let level = 1;
  for (const l of WARP_LEVELS) if (l <= value) level = l;
  return level;
};

/** The fastest time setting that is safe now, and why it is not faster. */
export function warpLimit(
  state: GameState, system: SolarSystem, eph: Ephemeris, piloting: boolean, mapOpen: boolean, missiles = false,
): WarpLimit {
  // Missiles fly in real time, so everything else has to as well.
  const limit = missiles ? { max: 1, reason: 'missile in flight' } : flightLimit(state, system, eph, piloting, mapOpen);
  // Do not let a deadline slip by between two blinks.
  for (const m of state.missions.active) {
    const max = Math.max(10, floorLevel((m.deadline - state.time) / DEADLINE_LOOKAHEAD));
    if (max < limit.max) return { max, reason: 'job deadline' };
  }
  return limit;
}

function flightLimit(
  state: GameState, system: SolarSystem, eph: Ephemeris,
  piloting: boolean, mapOpen: boolean,
): WarpLimit {
  const { ship } = state;
  const world = system.get(ship.refId);
  if (!state.docked && !state.landed) for (const c of state.craft) {
    if (c.mood === 'attack' || c.mood === 'demand') return { max: 1, reason: 'pirates or police close by' };
    if (c.mood === 'inspect') return { max: 1, reason: 'police check' };
    if (c.mood === 'convoy') return { max: 1, reason: 'escort' };
  }
  if (state.docking) {
    // The long way down from orbit altitude may go faster than the landing itself.
    const high = state.docking.site && length(ship.position) - world.radius > 30;
    return { max: high ? 10 : 1, reason: state.docking.site ? 'landing computer' : 'docking computer' };
  }
  if (state.docked || state.landed) return mapOpen ? { max: 1_000_000, reason: '' } : { max: 100_000, reason: 'open the map for more' };
  if (state.jump) return { max: state.jump.phase === 'clear' ? 10 : 1, reason: 'jump' };
  if (state.scan) return { max: 1, reason: 'scanning' };
  const ap = state.autopilot;
  if (ap) {
    if (ap.phase === 'align' || ap.phase === 'turn') return { max: 1, reason: 'turning' };
    const { eta } = courseTo(state.targetId!, state, system, eph);
    const max = Math.min(10_000, floorLevel(eta / ARRIVAL_LOOKAHEAD));
    return { max, reason: max < 10_000 ? 'approach' : 'under way' };
  }

  const low = isLow(world, length(ship.position));
  const held = heldFrame(world, ship.position);
  const speed = length(sub(ship.velocity, held.velocity));
  if (state.assist && speed < 1e-6 && !state.cruise && !piloting) {
    if (length(cross(held.spin, ship.position)) > 0) return { max: 1000, reason: 'close to the ground' };
    return mapOpen ? { max: 1_000_000, reason: '' } : { max: 100_000, reason: 'open the map for more' };
  }

  if (state.circling) return { max: 10, reason: 'entering orbit' };
  if (low && state.assist) {
    const high = length(ship.position) - world.radius > 8;
    return { max: high ? 10 : 1, reason: 'low flight' };
  }
  if (skims(world, length(ship.position))) return { max: 10, reason: world.kind === 'star' ? `close to ${world.id === 'sun' ? 'the Sun' : world.name}` : 'in the air' };
  let max = 10_000;
  let reason = 'under way';
  if (!state.assist && world.kind !== 'star') { max = 1000; reason = 'free fall'; }
  if (piloting) { max = Math.min(max, 100); reason = 'manual thrust'; }

  const position = shipGlobal(state, eph);
  const velocity = shipGlobalVelocity(state, eph);
  for (const body of system.bodies) {
    if (body.kind === 'port') continue;
    const to = sub(eph.position[body.id], position);
    const closing = dot(sub(velocity, eph.velocity[body.id]), normalize(to));
    if (closing <= 0) continue;
    const gap = Math.max(0, distance(eph.position[body.id], position) - body.surfaceRadius);
    // Stations are too small to matter until one is close.
    if (body.kind === 'station' && gap > 100) continue;
    const allowed = floorLevel(gap / closing / HAZARD_LOOKAHEAD);
    if (allowed < max) { max = allowed; reason = `near ${body.name}`; }
  }
  return { max, reason };
}
