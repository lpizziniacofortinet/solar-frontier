import type { ControlInput } from '../core/GameState';
import type { CelestialBody } from './CelestialBody';
import {
  type Quat, type Vec3, add, addScaled, clamp, clampLength, cross, dot, length, rotate, scale, sub, vec,
} from './math';
import { LANDING_RANGE, standingRadius } from './Landing';
import { LIMP, type ShipState, noseOf, specOf } from './Spacecraft';
import { DOCKING_RANGE, DOCK_DISTANCE, dockingAxis } from './Stations';
import { spinOf } from './Surface';
import { portSites } from './Terrain';

/**
 * Coming in by hand, once traffic control has cleared the ship. Everything is measured against the
 * way in: a straight line out of a station's port, or straight up from a pad.
 */

/** Within this distance the thrusters answer gently, and slide the ship sideways, km. */
export const FINE_RANGE = 2;
/** The clamps, or the pad, take a ship that is this well placed: km, km/s and the cosine of 12 degrees. */
export const CATCH = { left: 0.03, aside: 0.016, speed: 0.035, square: 0.978 };
export const PAD_CATCH = { left: 0.0012, aside: 0.055, speed: 0.03, drift: 0.012, square: 0.97 };
/** The open way through the arms in front of a station's port. */
export const LANE = 0.045;

export interface Approach {
  id: string;
  port: boolean;
  /** Where the ship has to come to rest, and the way out from there, in the frame of `ship.position`. */
  goal: Vec3;
  out: Vec3;
  /** Velocity of the place itself in that frame. */
  carried: Vec3;
  /** km still to go along the way in. Negative means past the place, or behind the station. */
  left: number;
  distance: number;
  /** Offset from the ship to the line, km, to its right and upwards. */
  right: number;
  up: number;
  aside: number;
  /** Speed towards the place along the line, and across it, km/s. */
  closing: number;
  drift: number;
  /** 1 when the ship points straight in; over a pad, when it stands level. */
  square: number;
  /** The most that the clamps or legs will take, km/s. */
  limit: number;
}

/** How far off a place gives clearance, km. */
export const clearanceRange = (place: CelestialBody): number => (place.kind === 'port' ? LANDING_RANGE : DOCKING_RANGE);

export function approachTo(place: CelestialBody, ship: ShipState, orientation: Quat | null): Approach {
  const port = place.kind === 'port';
  let goal: Vec3, out: Vec3, carried = vec();
  if (port) {
    const world = place.parent!, { dir } = portSites(world.id, world.radius).find((s) => s.id === place.id)!;
    out = rotate(orientation!, dir);
    goal = scale(out, standingRadius(world, dir, true));
    carried = cross(spinOf(world), goal);
  } else {
    out = dockingAxis(place);
    goal = scale(out, DOCK_DISTANCE);
  }
  const from = sub(ship.position, goal), left = dot(from, out);
  const aside = sub(scale(out, left), from), velocity = sub(ship.velocity, carried), closing = -dot(velocity, out);
  return {
    id: place.id, port, goal, out, carried, left, distance: length(from),
    right: dot(aside, rotate(ship.attitude, vec(1, 0, 0))), up: dot(aside, rotate(ship.attitude, vec(0, 1, 0))), aside: length(aside),
    closing, drift: length(addScaled(velocity, out, closing)),
    square: port ? dot(rotate(ship.attitude, vec(0, 1, 0)), out) : -dot(noseOf(ship), out),
    limit: port ? PAD_CATCH.speed : CATCH.speed,
  };
}

/** Whether the clamps can close, or the legs are down on the pad. */
export function caught(a: Approach): boolean {
  if (a.port) return a.left < PAD_CATCH.left && a.left > -0.02 && a.aside < PAD_CATCH.aside && a.closing < PAD_CATCH.speed && a.drift < PAD_CATCH.drift && a.square > PAD_CATCH.square;
  return a.left < CATCH.left && a.left > -0.01 && a.aside < CATCH.aside && a.closing > 0 && a.closing < CATCH.speed && a.drift < CATCH.speed && a.square > CATCH.square;
}

/** Fastest speed ahead that flight assist allows this close in. */
export const closeSpeed = (a: Approach): number => 0.016 + a.distance * 0.4;
/** Share of the engines' push that suits the distance. */
const gentleness = (a: Approach): number => clamp(a.distance / FINE_RANGE, 0.08, 1);

/**
 * Velocity change from the pilot's hand close to a port. The throttle sets the speed ahead and the
 * slide keys push the ship sideways, up and down. With flight assist, letting go of a slide stops it.
 */
export function fineThrust(ship: ShipState, input: ControlInput, assist: boolean, a: Approach, dt: number): Vec3 {
  const budget = specOf(ship).acceleration * (ship.fuel > 0 ? 1 : LIMP) * dt, share = gentleness(a);
  const side = rotate(ship.attitude, vec(1, 0, 0)), top = rotate(ship.attitude, vec(0, 1, 0)), nose = noseOf(ship);
  if (!assist) {
    const push = add(add(scale(nose, input.thrust), scale(side, input.slide * 0.6)), scale(top, input.lift * 0.6));
    return scale(clampLength(push, 1), budget * share);
  }
  const v = sub(ship.velocity, a.carried), cap = closeSpeed(a);
  let ahead = dot(v, nose) + input.thrust * budget * share;
  if (input.thrust === 0 && Math.abs(ahead) < 0.0015) ahead = 0;
  // Over a pad the way in is down, so it is the sinking that has to slow with the height.
  const sideways = clamp(0.01 + a.aside * 0.5, 0.014, 0.2), upright = a.port ? clamp(0.008 + Math.abs(a.left) * 0.4, 0.01, 0.3) : sideways;
  // It also works like a hover there: the throttle moves the ship along, and letting go stops it.
  ahead = a.port ? input.thrust * Math.min(cap, 0.012 + a.aside * 0.5) : clamp(ahead, -Math.min(cap, 0.2), cap);
  const wanted = add(add(scale(nose, ahead), scale(side, input.slide * sideways)), scale(top, input.lift * upright));
  return clampLength(sub(wanted, v), budget * Math.max(share, 0.25));
}

/** With assist, a ship that is nearly straight swings the rest of the way by itself. Returns a small turn. */
export function straighten(ship: ShipState, a: Approach, dt: number): Vec3 {
  if (a.square > 0.999999 || a.square < 0.8 || a.distance > 1) return vec();
  const from = a.port ? rotate(ship.attitude, vec(0, 1, 0)) : noseOf(ship), to = a.port ? a.out : scale(a.out, -1);
  const axis = cross(from, to), s = length(axis);
  return s < 1e-6 ? vec() : scale(axis, (Math.asin(Math.min(1, s)) / s) * (1 - Math.exp(-0.9 * dt)));
}

/** Places along the way in where the marker frames hang, km out from the goal. */
export const FRAMES = [1.1, 0.8, 0.55, 0.34, 0.18, 0.07];
export const PAD_FRAMES = [0.5, 0.32, 0.18, 0.08];

/** What the pilot should do next, in a few words. */
export function advice(a: Approach): string {
  if (!a.port && a.left < 0) return 'Fly round to the port';
  if (a.aside > Math.max(0.03, a.left * 0.35)) return a.port ? (a.aside > 0.3 ? 'Fly over the pad' : 'Slide over the pad') : 'Get in line with the port';
  if (a.square < (a.port ? PAD_CATCH.square : CATCH.square)) return a.port ? 'Hold her level' : 'Point the nose at the port';
  if (a.closing > Math.max(a.limit, a.left * 0.6)) return 'Too fast';
  if (a.aside > (a.port ? PAD_CATCH.aside * 0.7 : CATCH.aside * 0.7)) return a.port ? 'Slide over the pad' : 'Slide on to the line';
  return a.closing < 0.002 ? (a.port ? 'Lined up: come down' : 'Lined up: go in') : a.port ? 'Coming down nicely' : 'Looking good';
}
