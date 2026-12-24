import { AU } from './constants';
import { type Quat, type Vec3, clamp, conjugate, fromAxisAngle, length, normalize, rotate, vec } from './math';
import { hash } from './random';

/**
 * The rocks of the main belt. Like prices, they are worked out from their place alone: each stands in a
 * cell of a grid over the whole belt, so any of the billions can be visited, left and found again.
 */

/** Edge of a cell, and how many cells round the ship are looked at, km. */
export const CELL = 60;
export const REACH = 3;
export const SPAN = REACH * 2 + 1;
/** Half the thickness that rocks are found in. Ceres swings half an AU above and below the plane. */
const THICK = 0.62 * AU;
/** Ships slower than this can touch the rocks. Faster ones are taken to be steered between them. */
export const TOUCH_SPEED = 5;

export type RockKind = 'stony' | 'metal' | 'icy' | 'rich';
export const ROCK_KINDS: Record<RockKind, { name: string; color: number; share: number; goods: [string, number][] }> = {
  stony: { name: 'Stony', color: 0x8d8378, share: 0.52, goods: [['industrial', 0.62], ['metals', 0.34], ['rare', 0.04]] },
  metal: { name: 'Iron and nickel', color: 0x86766a, share: 0.24, goods: [['metals', 0.86], ['rare', 0.14]] },
  icy: { name: 'Icy', color: 0xa3adb3, share: 0.17, goods: [['water', 0.7], ['fuel', 0.24], ['industrial', 0.06]] },
  rich: { name: 'Platinum-bearing', color: 0xa08a5c, share: 0.07, goods: [['rare', 0.5], ['metals', 0.5]] },
};

export interface Rock {
  id: string;
  name: string;
  /** Centre, in km from the Sun. Rocks stand still, as the belt does for a ship that holds still in it. */
  at: Vec3;
  /** Mean radius, km. */
  size: number;
  spin: Vec3;
  /** rad/s. */
  turn: number;
  kind: RockKind;
  /** Tonnes worth cutting out of a fresh rock. */
  tonnes: number;
}

/** How thickly rocks are strewn at a distance from the Sun, 0 to 1, with the gaps that Jupiter keeps clear. */
export function density(au: number): number {
  if (au < 2.1 || au > 3.35) return 0;
  const gap = Math.min(...[2.5, 2.82, 2.95, 3.27].map((g) => Math.abs(au - g)));
  return Math.min(1, gap / 0.04) * Math.min(1, (au - 2.1) / 0.15, (3.35 - au) / 0.2);
}

export const inBelt = (p: Vec3): boolean => Math.abs(p.y) < THICK && density(length(p) / AU) > 0;

function rockIn(x: number, y: number, z: number, chance: number): Rock | null {
  const id = `rock${x},${y},${z}`;
  if (hash(id) > chance) return null;
  const n = (k: string): number => hash(id + k);
  const size = 0.4 + 9 * n('s') ** 4;
  let roll = n('c'), kind: RockKind = 'stony';
  for (const k of Object.keys(ROCK_KINDS) as RockKind[]) { roll -= ROCK_KINDS[k].share; if (roll <= 0) { kind = k; break; } }
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ', letter = (k: string): string => letters[Math.floor(n(k) * letters.length)];
  return {
    id, name: `${letter('1')}${letter('2')}-${100 + Math.floor(n('3') * 900)}`,
    at: vec((x + n('x')) * CELL, (y + n('y')) * CELL, (z + n('z')) * CELL), size,
    spin: normalize(vec(n('u') - 0.5, n('v') - 0.5, n('w') - 0.5)), turn: 0.002 + 0.012 * n('t'),
    kind, tonnes: Math.round((kind === 'rich' ? 8 : 16) + 12 * size),
  };
}

const chanceAt = (p: Vec3): number => (Math.abs(p.y) < THICK ? 0.45 * density(length(p) / AU) : 0);

/** The cell that a place lies in, as text. The rocks round about change only when it does. */
export const cellOf = (p: Vec3): string => [p.x, p.y, p.z].map((v) => Math.floor(v / CELL)).join();

let last: { cell: string; rocks: Rock[] } = { cell: '', rocks: [] };
/** Every rock in the cells round a place. */
export function rocksRound(p: Vec3): Rock[] {
  const cell = cellOf(p);
  if (cell === last.cell) return last.rocks;
  const [cx, cy, cz] = cell.split(',').map(Number), rocks: Rock[] = [];
  if (inBelt(p)) for (let i = 0; i < SPAN ** 3; i++) {
    const x = cx + (i % SPAN) - REACH, y = cy + (Math.floor(i / SPAN) % SPAN) - REACH, z = cz + Math.floor(i / SPAN / SPAN) - REACH;
    const rock = rockIn(x, y, z, chanceAt(vec((x + 0.5) * CELL, (y + 0.5) * CELL, (z + 0.5) * CELL)));
    if (rock) rocks.push(rock);
  }
  last = { cell, rocks };
  return rocks;
}

/** A rock by its id, wherever it is; or null when the id makes no sense. */
export function rockAt(id: string): Rock | null {
  const m = /^rock(-?\d{1,7}),(-?\d{1,7}),(-?\d{1,7})$/.exec(id);
  if (!m) return null;
  const [x, y, z] = m.slice(1).map(Number);
  return rockIn(x, y, z, chanceAt(vec((x + 0.5) * CELL, (y + 0.5) * CELL, (z + 0.5) * CELL)));
}

/** Attitude of a tumbling rock. */
export const rockTurn = (rock: Rock, time: number): Quat => fromAxisAngle(rock.spin, (time * rock.turn) % (2 * Math.PI));

/** The lumpy shape that all rocks share: where the point `v` of a unit ball goes. */
export function lump(v: Vec3): Vec3 {
  const k = 1 + 0.22 * Math.sin(v.x * 3.1 + 1) * Math.sin(v.y * 2.7 + 2) + 0.13 * Math.sin(v.z * 6.3 + v.x * 4) + 0.06 * Math.sin(v.y * 13 + v.z * 9);
  return vec(v.x * k * 1.25, v.y * k * 0.8, v.z * k);
}

/** Distance from a rock's centre to its surface, towards a direction given in the simulation's axes. */
export function rockRadius(rock: Rock, direction: Vec3, time: number): number {
  const d = rotate(conjugate(rockTurn(rock, time)), direction);
  return rock.size * length(lump(normalize(vec(d.x / 1.25, d.y / 0.8, d.z))));
}

/** What the next tonne out of a rock turns out to be. Always the same for the same tonne. */
export function nextTonne(rock: Rock, taken: number): string {
  let roll = clamp(hash(`${rock.id}.${taken}`), 0, 0.999999);
  const { goods } = ROCK_KINDS[rock.kind];
  for (const [good, share] of goods) { roll -= share; if (roll <= 0) return good; }
  return goods[0][0];
}
