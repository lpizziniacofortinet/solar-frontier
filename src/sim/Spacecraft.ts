import { type UpgradeKind, upgrade } from '../data/upgrades';
import { type Quat, type Vec3, quat, rotate, vec } from './math';

/** Share of engine power left when the tank is empty, so that a ship can always limp home. */
export const LIMP = 0.15;

/** Performance figures. Later ships and upgrades only need a different one of these. */
export interface SpacecraftSpec {
  id: string;
  name: string;
  /** Main engine acceleration, km/s2. */
  acceleration: number;
  /** Multiplier while the boost key is held. */
  boost: number;
  /** Velocity change available from a full tank, km/s. */
  deltaV: number;
  /** Hold size, tonnes. */
  cargo: number;
  /** Fastest turn rate, rad/s: pitch, yaw, roll. */
  turnRate: Vec3;
  /** How quickly turn rate follows the stick, 1/s. */
  turnResponse: number;
  /** Real seconds that a scan takes, and multipliers on its range and value. */
  scanTime: number;
  scanRange: number;
  scanValue: number;
  /** Hull percentage lost per km/s of impact, and the speed below which none is. */
  impactDamage: number;
  safeImpact: number;
  /** Autopilot requests docking on arrival at a station. */
  autoDock: boolean;
  /** Multiplier on fuel used by the autopilot. */
  thrift: number;
}

export const WAYFARER: SpacecraftSpec = {
  id: 'wayfarer',
  name: 'HX-4 Wayfarer',
  acceleration: 0.2,
  boost: 3,
  deltaV: 24000,
  cargo: 20,
  turnRate: vec(0.9, 0.75, 1.6),
  turnResponse: 5,
  scanTime: 12,
  scanRange: 1,
  scanValue: 1,
  impactDamage: 18,
  safeImpact: 0.3,
  autoDock: false,
  thrift: 1,
};

export const SPACECRAFT: Record<string, SpacecraftSpec> = { [WAYFARER.id]: WAYFARER };

export interface ShipState {
  specId: string;
  /** Levels bought in the shipyard. */
  upgrades: Partial<Record<UpgradeKind, number>>;
  /** Body whose moving, non-rotating frame holds position and velocity. */
  refId: string;
  /** km from the reference body's centre. */
  position: Vec3;
  /** km/s relative to the reference body. */
  velocity: Vec3;
  attitude: Quat;
  /** Turn rate about the ship's own axes, rad/s. */
  angularVelocity: Vec3;
  /** 0 to 100. */
  fuel: number;
  hull: number;
  /** Signed main engine output, for effects and instruments: 1 is full, above 1 is boost. */
  thrust: number;
}

export const createShip = (): ShipState => ({
  specId: WAYFARER.id, upgrades: {}, refId: 'earth', position: vec(), velocity: vec(),
  attitude: quat(), angularVelocity: vec(), fuel: 100, hull: 100, thrust: 0,
});

const fitted = new Map<string, SpacecraftSpec>();
/** A ship's figures with its upgrades applied. */
export function specOf(ship: Pick<ShipState, 'specId' | 'upgrades'>): SpacecraftSpec {
  const key = `${ship.specId}${JSON.stringify(ship.upgrades)}`;
  let spec = fitted.get(key);
  if (!spec) {
    spec = { ...SPACECRAFT[ship.specId] };
    for (const [kind, level] of Object.entries(ship.upgrades)) {
      if (level) Object.assign(spec, upgrade(kind as UpgradeKind).levels[level - 1].change);
    }
    fitted.set(key, spec);
  }
  return spec;
}

/** Ship axes: +X right, +Y up, -Z out of the nose. */
export const noseOf = (ship: ShipState): Vec3 => rotate(ship.attitude, vec(0, 0, -1));
