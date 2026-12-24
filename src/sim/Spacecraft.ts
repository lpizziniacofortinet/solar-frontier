import { SHIPS } from '../data/ships';
import { usedPrice, weapon } from '../data/weapons';
import { type UpgradeKind, partPrice, upgrade } from '../data/upgrades';
import { type Quat, type Vec3, quat, rotate, vec } from './math';

/** Share of engine power left when the tank is empty, so that a ship can always limp home. */
export const LIMP = 0.15;

/** Everything about a kind of ship that the rules need. Fitted parts replace some of it. */
export interface SpacecraftSpec {
  id: string;
  name: string;
  role: string;
  note: string;
  /** New, in credits, and the stations that sell it. */
  price: number;
  yards: string[];
  /** Light-years that its hyperdrive goes in one jump, 0 without one, and how light it is on it against a Wayfarer. */
  jump: number;
  jumpEase: number;
  /** Main engine acceleration, km/s2. */
  acceleration: number;
  /** Multiplier while the boost key is held. */
  boost: number;
  /** Velocity change available from a full tank, km/s. */
  deltaV: number;
  /** Fuel in a full tank, tonnes. It only sets the price of filling it. */
  tank: number;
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
  /** How much harder than a Wayfarer's the hull is to burn or break through. */
  armour: number;
  /** Hull percentage lost per km/s of impact, and the speed below which none is. */
  impactDamage: number;
  safeImpact: number;
  /** Heat that the hull stands: 1 is 100% on the gauge. */
  heatLimit: number;
  /** Mounts for weapons. */
  hardpoints: number;
  /** Autopilot requests docking on arrival at a station. */
  autoDock: boolean;
  /** Multiplier on fuel used by the autopilot. */
  thrift: number;
  /** Tonnes a second that the mining laser cuts, or 0 without one. */
  cutter: number;
  /** Speed of the fuel scoop, or 0 without one. */
  scoop: number;
  /** Fire that the energy shield takes, and how fast it comes back, points a second. */
  screen: number;
  screenRate: number;
  /** Charge that the power plant holds for lasers and shield, and makes in a second. */
  power: number;
  powerRate: number;
}

export const SPACECRAFT: Record<string, SpacecraftSpec> = Object.fromEntries(SHIPS.map((s) => [s.id, s]));
export const WAYFARER = SPACECRAFT.wayfarer;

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
  /** Heat of the hull; it takes harm above the 100 times `heatLimit` that it stands. */
  heat: number;
  /** Signed main engine output, for effects and instruments: 1 is full, above 1 is boost. */
  thrust: number;
  /** What is on each weapon mount, by id. */
  weapons: (string | null)[];
  missiles: number;
  /** Points left in the energy shield, charge in the power plant, and heat of the guns up to 100. */
  screen: number;
  charge: number;
  gunHeat: number;
}

export const createShip = (): ShipState => ({
  specId: WAYFARER.id, upgrades: {}, refId: 'earth', position: vec(), velocity: vec(),
  attitude: quat(), angularVelocity: vec(), fuel: 100, hull: 100, heat: 0, thrust: 0,
  weapons: [], missiles: 0, screen: 0, charge: WAYFARER.power, gunHeat: 0,
});

const fitted = new Map<string, SpacecraftSpec>();
/** A ship's figures with its upgrades applied. */
export function specOf(ship: Pick<ShipState, 'specId' | 'upgrades'>): SpacecraftSpec {
  const key = `${ship.specId}${JSON.stringify(ship.upgrades)}`;
  let spec = fitted.get(key);
  if (!spec) {
    const built = SPACECRAFT[ship.specId];
    spec = { ...built };
    for (const [kind, level] of Object.entries(ship.upgrades)) {
      if (level) Object.assign(spec, upgrade(kind as UpgradeKind).levels[level - 1].change(built));
    }
    fitted.set(key, spec);
  }
  return spec;
}

/** Ship axes: +X right, +Y up, -Z out of the nose. */
export const noseOf = (ship: ShipState): Vec3 => rotate(ship.attitude, vec(0, 0, -1));

/** What a yard gives for a ship: most of its price and half that of its parts, less for a worn hull. */
export function tradeIn(ship: ShipState): number {
  const built = SPACECRAFT[ship.specId];
  let parts = 0;
  for (const [kind, level] of Object.entries(ship.upgrades)) {
    for (const l of upgrade(kind as UpgradeKind).levels.slice(0, level)) parts += partPrice(l, built);
  }
  for (const w of ship.weapons) parts += w && weapon(w) ? usedPrice(weapon(w)!) * 2 : 0;
  return Math.round((built.price * (0.8 - 0.4 * (1 - ship.hull / 100)) + parts * 0.5) / 10) * 10;
}
