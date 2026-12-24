import type { CelestialBody } from './CelestialBody';
import { clamp } from './math';
import { isSolid } from './Terrain';

/** Scale height of the air, in body radii; the same figure as in render/airShader.ts. */
const SCALE = 0.006;
/** The Sun's corona, stretched so that there is room to work in it. */
const CORONA = { density: 0.35, scale: 0.16, top: 1.8 };

/** Slowing by the air, per km of path at full density. At full thrust a Wayfarer near the ground tops out at 4 km/s. */
const DRAG = 0.0125;
/** Heat that builds up per second for each unit of flow, and the share of it lost per second. */
const FRICTION = 0.3;
const COOLING = 0.24;

/** How thick the air is at a distance from a body's centre: 1 at the ground on Earth, 0 where there is none. */
export function airDensity(body: CelestialBody, r: number): number {
  const thickness = body.def.atmosphere?.[3] ?? 0;
  const high = r / body.radius - 1;
  return thickness === 0 || high > SCALE * 9 ? 0 : thickness * Math.exp(-Math.max(0, high) / SCALE);
}

/** A world of gas: no ground, and air worth scooping. */
export const isGiant = (body: CelestialBody): boolean => body.kind === 'planet' && !!body.def.atmosphere && !isSolid(body.id);

/** How far down a ship may go: to the ground, or as deep as its hull stands on a world without any. */
export const floorOf = (body: CelestialBody): number => (isGiant(body) ? body.radius * 1.002 : body.surfaceRadius);

/** Speed left after `dt` seconds in air of this density. Exact, so that long steps do not overshoot. */
export const slowed = (speed: number, density: number, dt: number): number => speed / (1 + DRAG * density * speed * dt);

/** Percent on the heat gauge where a hull settles in a stream of air, and in sunlight close to the Sun. */
export function settledHeat(body: CelestialBody, r: number, density: number, speed: number): number {
  const friction = (FRICTION / COOLING) * Math.sqrt(density) * speed ** 3;
  return body.kind === 'star' ? 95 * (1.2 * body.radius / r) ** 4 : friction;
}

/** Fastest speed through this air that keeps the hull at a share of what it stands. */
export const coolSpeed = (density: number, heat: number): number =>
  (density > 0 ? Math.cbrt((heat * COOLING) / (FRICTION * Math.sqrt(density))) : Infinity);

export const heatAfter = (heat: number, settled: number, dt: number): number => {
  const next = settled + (heat - settled) * Math.exp(-COOLING * dt);
  return next < 0.01 ? 0 : next;
};

/** Percent of the tank that a standard scoop gathers in a second. It needs speed as well as gas. */
export function scoopRate(body: CelestialBody, r: number, density: number, speed: number): number {
  if (body.kind === 'star') {
    if (r > body.radius * CORONA.top) return 0;
    density = CORONA.density * Math.exp(-(r / body.radius - 1) / CORONA.scale);
  } else if (!isGiant(body)) return 0;
  const flow = density * speed;
  return speed < 0.8 || flow < 0.02 ? 0 : clamp(flow * 0.8, 0, 1.6);
}

/** How rough the ride is, 0 to 1: low down, and more with speed. */
export function turbulence(body: CelestialBody, height: number, density: number, speed: number): number {
  if (density <= 0) return 0;
  const low = isGiant(body) ? 1 : clamp(1.15 - height / 12, 0, 1);
  return clamp(Math.sqrt(density) * (0.12 + speed * 0.3) * low, 0, 1);
}

/** Whether a ship is in the thin gas over a giant or the Sun, where assist flies along the curve of the horizon as it does over ground. */
export function skims(body: CelestialBody, r: number): boolean {
  return body.kind === 'star' ? r < body.radius * CORONA.top : isGiant(body) && r < body.radius * (1 + SCALE * 7);
}
/** The height at which a scoop works best without cooking the hull, from the body's centre. */
export const scoopingRadius = (body: CelestialBody): number => body.radius * (body.kind === 'star' ? 1.3 : 1.006);
