import type { Simulation } from '../core/Simulation';
import { CHARGE } from '../core/JumpDesk';
import { specOf } from '../sim/Spacecraft';
import { normalize, dot } from '../sim/math';

/** Everything about a moment in the game that can be heard. Plain numbers, so that it can be tested without sound. */
export interface Scene {
  /** Main engine, 0 to 3; and the front thrusters. */
  engine: number;
  retro: number;
  /** Turn rate in rad/s about each axis. */
  turn: [number, number, number];
  /** 0 to 1: how loud the air is over the hull. */
  wind: number;
  /** Progress of a scan, or null. */
  scan: number | null;
  /** The mining laser is at work, and what the hold has gained from it. */
  cutting: boolean;
  mined: number;
  approach: boolean;
  berth: string | null;
  autopilot: boolean;
  target: string | null;
  surveys: number;
  fuel: number;
  hull: number;
  /** Seconds until the ship meets the ground at this rate of descent; Infinity when it is safe. */
  impact: number;
  /** Heat of the hull as a share of what it stands. */
  heat: number;
  scooping: boolean;
  /** The hyperdrive: how far it is charged, or 2 in the tunnel. */
  jump: number;
}

export type Cue = 'engage' | 'disengage' | 'lock' | 'scanned' | 'clamp' | 'touchdown' | 'release' | 'lowFuel' | 'empty' | 'scoop' | 'full' | 'load' | 'leap' | 'arrive';
/** Something that struck the ship, and how hard, from 0 to 1. */
export interface Hit { hit: number }

export function sceneOf(sim: Simulation): Scene {
  const { state } = sim, { ship } = state;
  const w = ship.angularVelocity, { surface } = sim, held = !!(state.docked || state.landed);
  const falling = surface && !held && !state.docking ? -dot(sim.drift, normalize(ship.position)) : 0;
  return {
    engine: held ? 0 : Math.max(0, ship.thrust), retro: held ? 0 : Math.max(0, -ship.thrust), turn: [w.x, w.y, w.z],
    wind: held ? 0 : Math.min(1, Math.sqrt(sim.air.density) * Math.min(1, sim.air.speed / 1.6)),
    scan: state.scan?.progress ?? null, cutting: state.drill !== null || sim.fleet.burning, mined: state.career.mined, approach: !!state.docking && state.docking.phase !== 'launch',
    berth: state.docked ?? (state.landed ? 'ground' : null), autopilot: !!state.autopilot, target: state.targetId,
    surveys: Object.keys(state.surveys).length, fuel: ship.fuel, hull: ship.hull,
    impact: surface && falling > 0.05 ? surface.height / falling : Infinity,
    heat: ship.heat / (100 * specOf(ship).heatLimit), scooping: sim.air.scoop > 0, jump: !state.jump ? 0 : state.jump.phase === 'tunnel' ? 2 : state.jump.phase === 'charge' ? 1 - state.jump.left / CHARGE : 0,
  };
}

/** The single sounds that belong to what changed between two moments. */
export function cuesBetween(a: Scene, b: Scene, atStation: boolean): (Cue | Hit)[] {
  const out: (Cue | Hit)[] = [];
  if (b.autopilot && !a.autopilot) out.push('engage');
  if (a.autopilot && !b.autopilot) out.push('disengage');
  if (b.target && b.target !== a.target) out.push('lock');
  if (a.scan !== null && b.scan === null && (b.surveys > a.surveys || a.scan > 0.9)) out.push('scanned');
  if (b.berth && !a.berth) out.push(atStation ? 'clamp' : 'touchdown');
  if (a.berth && !b.berth) out.push('release');
  // A hull that burns loses a little at a time; that is not a knock.
  if (a.hull - b.hull > 0.5) out.push({ hit: Math.min(1, 0.25 + (a.hull - b.hull) / 40) });
  if (a.fuel >= 15 && b.fuel < 15 && b.fuel > 0) out.push('lowFuel');
  if (a.fuel > 0 && b.fuel <= 0) out.push('empty');
  if (b.scooping && !a.scooping && a.fuel < 99) out.push('scoop');
  if (b.scooping && a.fuel < 100 && b.fuel >= 100) out.push('full');
  if (b.jump === 2 && a.jump < 2) out.push('leap');
  if (a.jump === 2 && b.jump < 2) out.push('arrive');
  if (b.mined > a.mined) out.push('load');
  return out;
}
