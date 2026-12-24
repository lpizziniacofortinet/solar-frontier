import type { DockingState } from '../core/GameState';
import type { CelestialBody } from './CelestialBody';
import {
  type Quat, type Vec3, add, addScaled, clamp, clampLength, cross, dot, length, normalize, perpendicular, rotate, scale, sub,
} from './math';
import type { DockingStep } from './Stations';
import { type ShipState, noseOf, specOf } from './Spacecraft';
import { LEGS, PAD, east, groundGuard, groundRadius, spinOf } from './Surface';
import { terrainHeight } from './Terrain';

/** Ports within this distance take over a landing, km. */
export const LANDING_RANGE = 15;
/** Fastest that the landing computer will take over at, relative to the ground, km/s. */
export const LANDING_SPEED = 1.5;
/** How high a take-off goes: enough to look round, or enough for the autopilot to clear the hills. */
const HOVER = 0.25;
const CLEAR = 6;

/** Distance from the world's centre to the ship when it stands at `site`. */
export const standingRadius = (body: CelestialBody, site: Vec3, port: boolean): number =>
  body.radius + terrainHeight(body.id, site, body.radius) + LEGS + (port ? PAD : 0);

/**
 * The landing computer, for one integration step in the frame of the world below. It flies to a
 * point above the site, comes to rest over it and sinks to the ground. Take-off rises straight up.
 */
export function landingGuidance(docking: DockingState, ship: ShipState, body: CelestialBody, orientation: Quat, dt: number): DockingStep {
  const port = docking.stationId !== body.id;
  const site = docking.site!;
  const { acceleration } = specOf(ship);
  const spin = spinOf(body);
  const r = length(ship.position);
  const up = scale(ship.position, 1 / r);
  const relative = sub(ship.velocity, cross(spin, ship.position));
  const level = (v: Vec3): Vec3 => {
    const flat = addScaled(v, up, -dot(v, up));
    return length(flat) > 0.05 ? normalize(flat) : perpendicular(up);
  };
  const above = rotate(orientation, site);
  const stand = standingRadius(body, site, port);
  const height = r - groundRadius(body, up, orientation) - LEGS;

  if (docking.phase === 'launch') {
    const goal = docking.thenAutopilot ? CLEAR : HOVER;
    const left = goal - height;
    const speed = Math.min(0.02 + height * 0.8, docking.thenAutopilot ? 1 : Math.max(0, left) / 0.8 + 0.01);
    return { dv: clampLength(sub(scale(up, speed), relative), acceleration * dt), heading: level(noseOf(ship)), done: left < 0.01 };
  }

  const aside = addScaled(scale(above, r), up, -dot(above, up) * r);
  const off = length(aside);
  if (docking.phase === 'gate' && off < 0.006 && height < 0.5 && length(relative) < 0.02) docking.phase = 'final';

  if (docking.phase === 'final') {
    const left = r - stand;
    const wanted = addScaled(scale(aside, 0.8), up, -Math.min(0.06, Math.max(0, left) * 0.6 + 0.003));
    return {
      dv: clampLength(sub(wanted, relative), acceleration * dt),
      heading: port ? cross(up, east(up, body)) : level(noseOf(ship)), done: left < 0.0003,
    };
  }

  // Stay high while still far to the side, so that hills in between are cleared. A site beyond the
  // horizon is reached round the world: aim for a point 40 degrees on along the way there.
  const beyond = dot(above, up) < 0.72 && r * (1 - dot(above, up)) > 5;
  const goal = beyond ? scale(normalize(add(scale(up, 0.766), scale(level(scale(above, r)), 0.643))), body.radius * 1.12 + 4)
    : scale(above, stand + 0.2 + clamp((off - 0.3) * 0.35, 0, 3));
  const path = sub(goal, ship.position);
  const d = length(path);
  const speed = Math.min(Math.sqrt(acceleration * d), d / 1.4 + 0.002);
  const wanted = add(scale(normalize(path), speed), cross(spin, goal));
  let dv = clampLength(sub(wanted, ship.velocity), acceleration * dt);
  dv = add(dv, groundGuard(ship, add(relative, dv), body, orientation, acceleration, dt));
  const heading = height > 4 ? normalize(path) : port && off < 0.5 ? cross(up, east(up, body)) : off > 0.5 ? level(path) : level(noseOf(ship));
  return { dv, heading, done: false };
}
