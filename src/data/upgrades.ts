import type { SpacecraftSpec } from '../sim/Spacecraft';

export type UpgradeKind = 'hold' | 'engine' | 'tank' | 'scanner' | 'shield' | 'computer' | 'scoop' | 'laser' | 'screen' | 'power' | 'drive';

export interface UpgradeLevel {
  /** For a Wayfarer; larger ships pay more, see `partPrice`. */
  price: number;
  /** New values, worked out from the ship as built. Each level states all it changes. */
  change: (ship: SpacecraftSpec) => Partial<SpacecraftSpec>;
}

export interface Upgrade {
  kind: UpgradeKind; name: string; note: string;
  /** What the player gets, in one line. */
  effect: (fitted: SpacecraftSpec) => string;
  levels: UpgradeLevel[];
}

const figure = (n: number) => Math.round(n).toLocaleString('en-GB');
const nice = (n: number, step: number) => Math.round(n / step) * step;

export const UPGRADES: Upgrade[] = [
  { kind: 'hold', name: 'Cargo hold', note: 'More room for goods, freight and passengers.',
    effect: (s) => `${s.cargo} t`, levels: [
      { price: 2500, change: (s) => ({ cargo: Math.round(s.cargo * 1.6) }) },
      { price: 7500, change: (s) => ({ cargo: Math.round(s.cargo * 2.4) }) },
    ] },
  { kind: 'engine', name: 'Main engines', note: 'Shorter trips. Going faster uses more fuel.',
    effect: (s) => `${s.acceleration.toFixed(2)} km/s²`, levels: [
      { price: 4000, change: (s) => ({ acceleration: +(s.acceleration * 1.3).toFixed(3) }) },
      { price: 11000, change: (s) => ({ acceleration: +(s.acceleration * 1.7).toFixed(3) }) },
    ] },
  { kind: 'tank', name: 'Fuel tank', note: 'Longer range between stations.',
    effect: (s) => `${figure(s.deltaV)} km/s of thrust`, levels: [
      { price: 1800, change: (s) => ({ deltaV: nice(s.deltaV * 4 / 3, 1000), tank: s.tank * 4 / 3 }) },
      { price: 5200, change: (s) => ({ deltaV: nice(s.deltaV * 1.75, 1000), tank: s.tank * 1.75 }) },
    ] },
  { kind: 'scanner', name: 'Scanner', note: 'Scans faster and from further out, and the data sells for more.',
    effect: (s) => `${+s.scanTime.toFixed(1)} s a scan, range ×${s.scanRange}, data worth ×${+s.scanValue.toFixed(2)}`, levels: [
      { price: 1500, change: (s) => ({ scanTime: s.scanTime * 2 / 3, scanRange: s.scanRange * 2, scanValue: s.scanValue * 1.25 }) },
      { price: 4500, change: (s) => ({ scanTime: s.scanTime * 5 / 12, scanRange: s.scanRange * 4, scanValue: s.scanValue * 1.6 }) },
    ] },
  { kind: 'shield', name: 'Impact shield', note: 'Softens collisions and turns heat away, and so saves on repairs.',
    effect: (s) => `bumps under ${+s.safeImpact.toFixed(1)} km/s do no harm, stands ${figure(s.heatLimit * 100)}% heat`, levels: [
      { price: 1200, change: (s) => ({ impactDamage: s.impactDamage * 2 / 3, safeImpact: s.safeImpact + 0.3, heatLimit: s.heatLimit + 0.2 }) },
      { price: 3600, change: (s) => ({ impactDamage: s.impactDamage / 3, safeImpact: s.safeImpact + 0.7, heatLimit: s.heatLimit + 0.4 }) },
    ] },
  { kind: 'computer', name: 'Navigation computer', note: 'Makes the autopilot cleverer.',
    effect: (s) => (!s.autoDock ? 'autopilot' : s.thrift < 1 ? 'also burns 25% less fuel on autopilot' : 'docks by itself on arrival at a station'), levels: [
      { price: 1000, change: () => ({ autoDock: true }) },
      { price: 4200, change: () => ({ autoDock: true, thrift: 0.75 }) },
    ] },
  { kind: 'scoop', name: 'Fuel scoop', note: 'Fills the tank in the air of a giant planet, or near the Sun.',
    effect: (s) => (!s.scoop ? 'none' : s.scoop > 1 ? 'fills twice as fast' : 'gathers fuel at speed in thin air'), levels: [
      { price: 3200, change: () => ({ scoop: 1 }) },
      { price: 8800, change: () => ({ scoop: 2 }) },
    ] },
  { kind: 'laser', name: 'Mining laser', note: 'Cuts metal, ice and stone out of asteroids.',
    effect: (s) => (s.cutter ? `cuts a tonne every ${Math.round(1 / s.cutter)} seconds` : 'none'), levels: [
      { price: 2800, change: () => ({ cutter: 1 / 6 }) },
      { price: 9500, change: () => ({ cutter: 1 / 3 }) },
    ] },
  { kind: 'screen', name: 'Energy shield', note: 'Stops lasers and missiles, and charges itself again after a rest. No help in a collision.',
    effect: (s) => (s.screen ? `takes ${s.screen} points of fire, back at ${s.screenRate} a second` : 'none'), levels: [
      { price: 3800, change: (s) => ({ screen: s.screen + 60, screenRate: s.screenRate + 3 }) },
      { price: 12_000, change: (s) => ({ screen: s.screen + 140, screenRate: s.screenRate + 6 }) },
    ] },
  { kind: 'power', name: 'Power plant', note: 'Charge for lasers and the energy shield.',
    effect: (s) => `holds ${s.power} units, makes ${s.powerRate} a second`, levels: [
      { price: 2600, change: (s) => ({ power: s.power + 50, powerRate: s.powerRate + 6 }) },
      { price: 8500, change: (s) => ({ power: s.power + 120, powerRate: s.powerRate + 15 }) },
    ] },
  { kind: 'drive', name: 'Hyperdrive', note: 'Jumps to other stars, on fuel from the tank. See the star map.',
    effect: (s) => (s.jump ? `up to ${s.jump.toFixed(1)} light-years` : 'none'), levels: [
      { price: 9000, change: (s) => ({ jump: 8 * s.jumpEase }) },
      { price: 26_000, change: (s) => ({ jump: 10.5 * s.jumpEase }) },
      { price: 70_000, change: (s) => ({ jump: 14 * s.jumpEase }) },
    ] },
];

export const upgrade = (kind: UpgradeKind): Upgrade => UPGRADES.find((u) => u.kind === kind)!;

/** Parts for a big or dear ship cost more, though not in full proportion. */
export const partPrice = (level: UpgradeLevel, ship: SpacecraftSpec): number =>
  nice(level.price * Math.sqrt(ship.price / 24_000), 50);
