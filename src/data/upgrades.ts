import type { SpacecraftSpec } from '../sim/Spacecraft';

export type UpgradeKind = 'hold' | 'engine' | 'tank' | 'scanner' | 'shield' | 'computer';

export interface UpgradeLevel {
  price: number;
  /** What the player gets, in one line. */
  effect: string;
  /** Values that replace the ship's own. Each level states all it changes. */
  change: Partial<SpacecraftSpec>;
}

export interface Upgrade { kind: UpgradeKind; name: string; note: string; standard: string; levels: UpgradeLevel[] }

export const UPGRADES: Upgrade[] = [
  { kind: 'hold', name: 'Cargo hold', standard: '20 t',
    note: 'More room for goods, freight and passengers.', levels: [
      { price: 2500, effect: '32 t', change: { cargo: 32 } },
      { price: 7500, effect: '48 t', change: { cargo: 48 } },
    ] },
  { kind: 'engine', name: 'Main engines', standard: '0.20 km/s²',
    note: 'Shorter trips. Going faster uses more fuel.', levels: [
      { price: 4000, effect: '0.26 km/s²', change: { acceleration: 0.26 } },
      { price: 11000, effect: '0.34 km/s²', change: { acceleration: 0.34 } },
    ] },
  { kind: 'tank', name: 'Fuel tank', standard: '24,000 km/s of thrust',
    note: 'Longer range between stations.', levels: [
      { price: 1800, effect: '32,000 km/s of thrust', change: { deltaV: 32000 } },
      { price: 5200, effect: '42,000 km/s of thrust', change: { deltaV: 42000 } },
    ] },
  { kind: 'scanner', name: 'Scanner', standard: '12 s a scan',
    note: 'Scans faster and from further out, and the data sells for more.', levels: [
      { price: 1500, effect: '8 s, twice the range, data worth 25% more', change: { scanTime: 8, scanRange: 2, scanValue: 1.25 } },
      { price: 4500, effect: '5 s, four times the range, data worth 60% more', change: { scanTime: 5, scanRange: 4, scanValue: 1.6 } },
    ] },
  { kind: 'shield', name: 'Impact shield', standard: 'none',
    note: 'Softens collisions, and so saves on repairs.', levels: [
      { price: 1200, effect: 'a third less damage, bumps under 0.6 km/s do none', change: { impactDamage: 12, safeImpact: 0.6 } },
      { price: 3600, effect: 'two thirds less damage, bumps under 1 km/s do none', change: { impactDamage: 6, safeImpact: 1 } },
    ] },
  { kind: 'computer', name: 'Navigation computer', standard: 'autopilot',
    note: 'Makes the autopilot cleverer.', levels: [
      { price: 1000, effect: 'docks by itself on arrival at a station', change: { autoDock: true } },
      { price: 4200, effect: 'also burns 25% less fuel on autopilot', change: { autoDock: true, thrift: 0.75 } },
    ] },
];

export const upgrade = (kind: UpgradeKind): Upgrade => UPGRADES.find((u) => u.kind === kind)!;
