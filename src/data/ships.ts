import { vec } from '../sim/math';
import type { SpacecraftSpec } from '../sim/Spacecraft';

/** The HX-4 Wayfarer, which every pilot starts with. The rest of the fleet is given against it. */
const wayfarer: SpacecraftSpec = {
  id: 'wayfarer', name: 'HX-4 Wayfarer', role: 'Light freighter',
  note: 'Compact, honest and easy to repair. It does everything and excels at nothing.',
  price: 24_000, yards: ['meridian', 'tranquility', 'tharsis', 'woomera', 'chryse'],
  acceleration: 0.2, boost: 3, deltaV: 24_000, tank: 40, cargo: 20,
  turnRate: vec(0.9, 0.75, 1.6), turnResponse: 5,
  scanTime: 12, scanRange: 1, scanValue: 1,
  armour: 1, impactDamage: 18, safeImpact: 0.3, heatLimit: 1, hardpoints: 1,
  autoDock: false, thrift: 1, scoop: 0, cutter: 0, screen: 0, screenRate: 0, power: 100, powerRate: 11, jump: 0, jumpEase: 1,
};

export const SHIPS: SpacecraftSpec[] = [
  wayfarer,
  { ...wayfarer, id: 'swallow', name: 'KS-1 Swallow', role: 'Courier',
    note: 'Mostly engine. Quick to turn and quicker to arrive, with room for a little post.',
    price: 34_000, yards: ['meridian', 'tharsis', 'woomera'],
    acceleration: 0.36, deltaV: 26_000, tank: 26, cargo: 8, turnRate: vec(1.5, 1.2, 2.6), turnResponse: 7,
    scanTime: 9, scanRange: 2, jumpEase: 0.97, armour: 0.75, impactDamage: 24 },
  { ...wayfarer, id: 'pathfinder', name: 'HX-7 Pathfinder', role: 'Explorer',
    note: 'Two great tanks behind a survey array. It goes far, stays out long and stands heat well.',
    price: 72_000, yards: ['meridian', 'galileo', 'huygens'],
    acceleration: 0.24, deltaV: 60_000, tank: 90, cargo: 16, turnRate: vec(0.8, 0.7, 1.3),
    jumpEase: 1.35, scanTime: 6, scanRange: 4, scanValue: 1.4, armour: 1.2, impactDamage: 15, heatLimit: 1.5 },
  { ...wayfarer, id: 'packhorse', name: 'BR-9 Packhorse', role: 'Medium freighter',
    note: 'A flat deck with eight cradles. The usual sight wherever there is a mine.',
    price: 88_000, yards: ['meridian', 'tranquility', 'galileo', 'littrow'],
    acceleration: 0.16, deltaV: 28_000, tank: 90, cargo: 80, turnRate: vec(0.5, 0.42, 0.8), turnResponse: 3.2,
    jumpEase: 0.97, armour: 1.6, impactDamage: 11, hardpoints: 2 },
  { ...wayfarer, id: 'sentinel', name: 'PV-3 Sentinel', role: 'Patrol craft',
    note: 'Built for customs work in bad company. Armoured, agile, and thirsty.',
    price: 145_000, yards: ['meridian', 'tharsis'],
    acceleration: 0.32, deltaV: 26_000, tank: 60, cargo: 12, turnRate: vec(1.3, 1, 2.2), turnResponse: 6,
    scanTime: 9, scanRange: 2, armour: 3, impactDamage: 6, safeImpact: 0.6, heatLimit: 1.3, hardpoints: 4, screen: 50, screenRate: 3, power: 160, powerRate: 18 },
  { ...wayfarer, id: 'atlas', name: 'BR-20 Atlas', role: 'Heavy freighter',
    note: 'The largest ship that still fits a berth. Plan the turn before you need it.',
    price: 210_000, yards: ['tranquility', 'galileo'],
    acceleration: 0.12, deltaV: 30_000, tank: 170, cargo: 160, turnRate: vec(0.32, 0.27, 0.5), turnResponse: 2.2,
    jumpEase: 0.85, armour: 2.4, impactDamage: 7.5, hardpoints: 2 },
];
