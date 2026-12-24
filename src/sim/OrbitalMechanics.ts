import { DAY, DEG } from './constants';
import { type Vec3, vec } from './math';

/** Classical orbital elements at J2000. Angles in radians, distances in game km. */
export interface OrbitalElements {
  semiMajorAxis: number;
  eccentricity: number;
  inclination: number;
  /** Longitude of the ascending node. */
  node: number;
  /** Argument of periapsis. */
  argPeriapsis: number;
  meanAnomalyAtEpoch: number;
  /** Radians per second. */
  meanMotion: number;
}

export interface OrbitState { position: Vec3; velocity: Vec3 }

/** Data-file form: degrees, days, and longitudes as published. */
export interface OrbitDefinition {
  a: number; e: number; i: number;
  /** Mean longitude at J2000. */
  L: number;
  /** Longitude of periapsis. */
  peri: number;
  node: number;
  /** Sidereal period in days. */
  period: number;
}

export function makeElements(def: OrbitDefinition, semiMajorAxis: number): OrbitalElements {
  return {
    semiMajorAxis,
    eccentricity: def.e,
    inclination: def.i * DEG,
    node: def.node * DEG,
    argPeriapsis: (def.peri - def.node) * DEG,
    meanAnomalyAtEpoch: (def.L - def.peri) * DEG,
    meanMotion: (2 * Math.PI) / (def.period * DAY),
  };
}

/** Solve M = E - e sin E for E with Newton's method. */
export function solveKepler(meanAnomaly: number, e: number): number {
  const turn = 2 * Math.PI;
  let M = meanAnomaly % turn;
  if (M > Math.PI) M -= turn;
  else if (M < -Math.PI) M += turn;
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 12; i++) {
    const step = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= step;
    if (Math.abs(step) < 1e-13) break;
  }
  return E;
}

/** Position in the orbital frame for a given eccentric anomaly. */
export function positionAtAnomaly(el: OrbitalElements, E: number): Vec3 {
  const { semiMajorAxis: a, eccentricity: e } = el;
  return toSim(el, a * (Math.cos(E) - e), a * Math.sqrt(1 - e * e) * Math.sin(E));
}

/** Position and velocity relative to the parent body at `time` seconds since J2000. */
export function stateAt(el: OrbitalElements, time: number): OrbitState {
  const { semiMajorAxis: a, eccentricity: e } = el;
  const E = solveKepler(el.meanAnomalyAtEpoch + el.meanMotion * time, e);
  const b = a * Math.sqrt(1 - e * e);
  const rate = el.meanMotion / (1 - e * Math.cos(E));
  return {
    position: positionAtAnomaly(el, E),
    velocity: toSim(el, -a * Math.sin(E) * rate, b * Math.cos(E) * rate),
  };
}

/**
 * Rotate perifocal coordinates by argument of periapsis, inclination and node,
 * then map the z-up ecliptic frame to the simulation's y-up frame:
 * (x, y, z) ecliptic becomes (x, z, -y).
 */
function toSim(el: OrbitalElements, p: number, q: number): Vec3 {
  const cw = Math.cos(el.argPeriapsis), sw = Math.sin(el.argPeriapsis);
  const cn = Math.cos(el.node), sn = Math.sin(el.node);
  const ci = Math.cos(el.inclination), si = Math.sin(el.inclination);
  const x = (cw * cn - sw * sn * ci) * p + (-sw * cn - cw * sn * ci) * q;
  const y = (cw * sn + sw * cn * ci) * p + (-sw * sn + cw * cn * ci) * q;
  const z = sw * si * p + cw * si * q;
  return vec(x, z, -y);
}

/** Convert equatorial right ascension and declination (degrees) to a simulation direction. */
export function equatorialToSim(raDeg: number, decDeg: number): Vec3 {
  const ra = raDeg * DEG, dec = decDeg * DEG, eps = 23.4393 * DEG;
  const x = Math.cos(dec) * Math.cos(ra);
  const y = Math.cos(dec) * Math.sin(ra);
  const z = Math.sin(dec);
  const ey = y * Math.cos(eps) + z * Math.sin(eps);
  const ez = -y * Math.sin(eps) + z * Math.cos(eps);
  return vec(x, ez, -ey);
}
