import { AU, LOCAL_SCALE, SUN_SCALE } from './constants';
import type { Look } from '../data/looks';
import {
  type Quat, type Vec3, conjugate, fromAxisAngle, fromUnitVectors, multiply, rotate, vec,
} from './math';
import {
  type OrbitDefinition, type OrbitalElements, equatorialToSim, makeElements,
} from './OrbitalMechanics';

export type BodyKind = 'star' | 'planet' | 'moon' | 'station' | 'port';

export interface BodyDefinition {
  id: string;
  name: string;
  kind: BodyKind;
  parent?: string;
  /** Real mean radius. Stations give theirs in game km. */
  radiusKm: number;
  /** Surface gravity in m/s2. */
  gravity: number;
  /** Sidereal day; negative is retrograde. Omit for tidally locked moons. */
  rotationHours?: number;
  /** Pole right ascension and declination. Moons without one use their parent's pole. */
  pole?: [number, number];
  /** Frame-of-reference radius in game km. */
  soi: number;
  color: string;
  /** Scattering colour (r, g, b) and strength. */
  atmosphere?: [number, number, number, number];
  rings?: 'saturn' | 'uranus';
  /** Axis stretch for small irregular moons. */
  shape?: [number, number, number];
  /** Arrival distance in body radii; defaults by kind. */
  standoff?: number;
  /** The orbit is given against the ecliptic, not the parent's equator. */
  eclipticOrbit?: boolean;
  /** Latitude and longitude of a port on its parent, degrees. */
  site?: [number, number];
  /** Semi-major axis is in AU for planets and in real km for moons. */
  orbit?: OrbitDefinition;
  /** How a made-up world is painted; and which design a station of another star follows, in whose colours. */
  look?: Look;
  design?: string;
  paint?: { hull: number; trim: number; accent: number };
  note: string;
}

const UP = vec(0, 1, 0);

/** Static properties of a body, converted to game units. */
export class CelestialBody {
  readonly id: string;
  readonly name: string;
  readonly kind: BodyKind;
  readonly radius: number;
  /** Gravitational parameter, from real surface gravity at the scaled radius. */
  readonly mu: number;
  readonly soi: number;
  readonly orbit?: OrbitalElements;
  readonly tilt: Quat;
  readonly children: CelestialBody[] = [];

  constructor(readonly def: BodyDefinition, readonly parent?: CelestialBody) {
    this.id = def.id;
    this.name = def.name;
    this.kind = def.kind;
    this.radius = def.radiusKm * (def.kind === 'star' ? SUN_SCALE : def.kind === 'station' || def.kind === 'port' ? 1 : LOCAL_SCALE);
    this.mu = (def.gravity / 1000) * this.radius ** 2;
    this.soi = def.soi;
    this.tilt = def.pole
      ? fromUnitVectors(UP, equatorialToSim(def.pole[0], def.pole[1]))
      : parent!.tilt;
    if (def.orbit) {
      this.orbit = makeElements(def.orbit, def.orbit.a * (def.kind === 'planet' ? AU : LOCAL_SCALE));
    }
    parent?.children.push(this);
  }

  /** Has a dock: in orbit or on the ground. */
  get isStation(): boolean { return this.kind === 'station' || this.kind === 'port'; }

  /** Distance from the centre that is clear of the air and the hills. Low flight goes below it. */
  get surfaceRadius(): number {
    return this.radius * (this.def.atmosphere ? 1.03 : this.def.shape ? 1.25 : 1.004);
  }

  /** Distance from the centre at which the autopilot parks. */
  get standoff(): number {
    if (this.kind === 'station') return 2.5;
    if (this.kind === 'port') return 5;
    const radii = this.def.standoff ?? (this.kind === 'star' ? 6 : this.kind === 'planet' ? 3 : 4);
    return Math.max(this.radius * radii, 4);
  }

  /** The planet this belongs to, or itself. The Sun is its own. */
  get planet(): CelestialBody {
    return this.kind === 'moon' || this.isStation ? this.parent!.planet : this;
  }

  /** Whether a ship this far from the centre counts as having arrived. */
  isNear(distance: number): boolean { return distance < this.standoff * 1.1; }

  /** Orbit rotation: moons follow their parent's equator unless told otherwise. */
  orbitToSim(v: Vec3): Vec3 {
    return this.kind !== 'planet' && !this.def.eclipticOrbit ? rotate(this.parent!.tilt, v) : v;
  }

  /** Attitude at `time`. `toParent` is the direction to the parent, for locked moons. */
  orientation(time: number, toParent: Vec3): Quat {
    let angle: number;
    if (this.def.rotationHours) {
      const turns = time / (this.def.rotationHours * 3600);
      angle = (turns - Math.floor(turns)) * 2 * Math.PI;
    } else {
      const d = rotate(conjugate(this.tilt), toParent);
      angle = Math.atan2(-d.z, d.x);
    }
    return multiply(this.tilt, fromAxisAngle(UP, angle));
  }
}
