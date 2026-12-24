/** What a mining rig brings up on each world, and tonnes an hour from ordinary ground. Worlds not listed may not be mined. */
export interface Deposit { good: string; rate: number; note: string }

export const DEPOSITS: Record<string, Deposit[]> = {
  mercury: [{ good: 'metals', rate: 0.3, note: 'iron ore' }, { good: 'rare', rate: 0.055, note: 'platinum traces' }],
  moon: [{ good: 'metals', rate: 0.28, note: 'titanium ore' }, { good: 'industrial', rate: 0.36, note: 'basalt and glass' }],
  mars: [{ good: 'industrial', rate: 0.36, note: 'clay and basalt' }, { good: 'metals', rate: 0.26, note: 'iron ore' }],
  ceres: [{ good: 'water', rate: 0.9, note: 'ice in clay' }, { good: 'metals', rate: 0.24, note: 'iron salts' }, { good: 'rare', rate: 0.05, note: 'platinum traces' }],
  europa: [{ good: 'water', rate: 1.1, note: 'clean ice' }],
  ganymede: [{ good: 'water', rate: 0.9, note: 'ice' }, { good: 'industrial', rate: 0.32, note: 'silicates' }],
  callisto: [{ good: 'water', rate: 0.8, note: 'ice' }, { good: 'metals', rate: 0.24, note: 'nickel ore' }],
  enceladus: [{ good: 'water', rate: 1.2, note: 'fresh ice' }],
  titan: [{ good: 'fuel', rate: 0.8, note: 'methane and deuterium' }],
};
