/** What can be put on a ship's weapon mounts. */
export interface Weapon {
  id: string;
  name: string;
  short: string;
  note: string;
  kind: 'pulse' | 'beam' | 'missiles';
  price: number;
  /** Harm done by one pulse, one missile, or a second of beam. */
  damage: number;
  /** Seconds between pulses. */
  every: number;
  /** km. */
  range: number;
  /** Charge and gun heat for one pulse, or for a second of beam. */
  charge: number;
  heat: number;
  /** How far off the nose it can aim by itself, radians. Fixed mounts allow only for the pilot's shaking hand. */
  cone: number;
  /** Missiles in a full rack, and the price of one. */
  rack?: number;
  refill?: number;
}

const FIXED = 0.014, GIMBAL = 0.2;

export const WEAPONS: Weapon[] = [
  { id: 'pulse', name: 'Pulse laser, fixed', short: 'Pulse', note: 'Short, hard flashes along the nose. Cheap to run and slow to overheat.',
    kind: 'pulse', price: 1900, damage: 5, every: 0.25, range: 4, charge: 2.6, heat: 3.6, cone: FIXED },
  { id: 'pulse-gimbal', name: 'Pulse laser, gimballed', short: 'Pulse G', note: 'Turns in its mount and follows a picked target that is anywhere near the nose. Weaker for its size.',
    kind: 'pulse', price: 4200, damage: 3.8, every: 0.25, range: 4, charge: 2.6, heat: 3.6, cone: GIMBAL },
  { id: 'beam', name: 'Beam laser, fixed', short: 'Beam', note: 'A steady beam that cuts deep, drinks power and runs hot.',
    kind: 'beam', price: 7200, damage: 30, every: 0, range: 3, charge: 17, heat: 24, cone: FIXED },
  { id: 'beam-gimbal', name: 'Beam laser, gimballed', short: 'Beam G', note: 'A beam that keeps itself on a picked target near the nose.',
    kind: 'beam', price: 12_500, damage: 22, every: 0, range: 3, charge: 17, heat: 24, cone: GIMBAL },
  { id: 'missiles', name: 'Missile rack', short: 'Missiles', note: 'Four missiles that hunt a picked target. Stations refill the rack.',
    kind: 'missiles', price: 3400, damage: 55, every: 1, range: 10, charge: 0, heat: 0, cone: 0.6, rack: 4, refill: 160 },
];

export const weapon = (id: string | null | undefined): Weapon | null => WEAPONS.find((w) => w.id === id) ?? null;
/** What a yard gives back for one. */
export const usedPrice = (w: Weapon): number => Math.round((w.price * 0.6) / 10) * 10;
