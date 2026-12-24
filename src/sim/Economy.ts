import { COMMODITIES, commodity } from '../data/commodities';
import { station } from '../data/stations';
import { DAY } from './constants';
import { clamp } from './math';
import { hash } from './random';

/**
 * A market is a pure function of station, good and time, plus the lasting effect of the
 * player's own trades. Nothing is simulated day by day, so any time setting gives the same prices.
 */

/** Net tonnes the player has sold (+) or bought (-), as of `time`. It fades as the market recovers. */
export interface MarketImpact { amount: number; time: number }
export type MarketImpacts = Record<string, MarketImpact>;

export interface Listing {
  id: string;
  /** What you pay, and what you are paid, for the next tonne. */
  buy: number;
  sell: number;
  /** Tonnes for sale, and tonnes the station will still take. */
  stock: number;
  demand: number;
  /** Price against this good's typical price: 1 is average. */
  level: number;
  /** Change over the past day, as a fraction. */
  trend: number;
}

const RECOVERY = 4 * DAY;
/** The station's margin on each side of a trade. */
const MARGIN = 0.03;
/** How sharply trading moves the price of a thin market. */
const PRESSURE = 0.6;

const key = (stationId: string, id: string) => `${stationId}.${id}`;

/** Smooth random wave from -1 to 1 that is always the same for the same seed. */
function wave(seed: string, t: number): number {
  const at = (n: number): number => hash(`${seed}:${n}`) * 2 - 1;
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return at(i) * (1 - u) + at(i + 1) * u;
}

/** -1 is a glut and 1 is a shortage: a quick wave of days on a slow one of weeks. */
function scarcity(stationId: string, id: string, time: number): number {
  const seed = key(stationId, id);
  return 0.45 * wave(`${seed}.fast`, time / (3 * DAY)) + 0.55 * wave(`${seed}.slow`, time / (24 * DAY));
}

const need = (stationId: string, id: string): number => station(stationId)?.needs[id] ?? 0;

function naturalPrice(stationId: string, id: string, time: number): number {
  return commodity(id).price * (1 + 0.38 * need(stationId, id)) * (1 + 0.28 * scarcity(stationId, id, time));
}

export function impactAt(impacts: MarketImpacts, stationId: string, id: string, time: number): number {
  const i = impacts[key(stationId, id)];
  return i ? i.amount * Math.exp(-Math.max(0, time - i.time) / RECOVERY) : 0;
}

function middlePrice(impacts: MarketImpacts, stationId: string, id: string, time: number): number {
  const impact = impactAt(impacts, stationId, id, time);
  return naturalPrice(stationId, id, time) * Math.exp((-PRESSURE * impact) / commodity(id).volume);
}

export function listing(impacts: MarketImpacts, stationId: string, id: string, time: number): Listing {
  const { volume, price } = commodity(id);
  const n = need(stationId, id), s = scarcity(stationId, id, time);
  const impact = impactAt(impacts, stationId, id, time);
  const middle = middlePrice(impacts, stationId, id, time);
  const before = middlePrice(impacts, stationId, id, time - DAY);
  return {
    id,
    buy: middle * (1 + MARGIN),
    sell: middle * (1 - MARGIN),
    stock: Math.max(0, Math.round(volume * clamp(0.5 - 0.55 * n - 0.3 * s, 0, 1.5) + impact)),
    demand: Math.max(0, Math.round(volume * clamp(0.5 + 0.55 * n + 0.3 * s, 0.05, 1.5) - impact)),
    level: middle / price,
    trend: middle / before - 1,
  };
}

export const market = (impacts: MarketImpacts, stationId: string, time: number): Listing[] =>
  COMMODITIES.map((c) => listing(impacts, stationId, c.id, time));

/**
 * Whole-credit total for a trade. The price moves with every tonne, so the total is the area
 * under that curve. Buying and selling straight back therefore always loses the margin.
 */
export function quote(
  impacts: MarketImpacts, stationId: string, id: string, time: number, tonnes: number, side: 'buy' | 'sell',
): number {
  if (tonnes <= 0) return 0;
  const k = PRESSURE / commodity(id).volume;
  const middle = middlePrice(impacts, stationId, id, time);
  return side === 'buy'
    ? Math.ceil(middle * (1 + MARGIN) * (Math.exp(k * tonnes) - 1) / k)
    : Math.floor(middle * (1 - MARGIN) * (1 - Math.exp(-k * tonnes)) / k);
}

/** Record a trade: positive tonnes were sold to the station. */
export function recordTrade(impacts: MarketImpacts, stationId: string, id: string, time: number, tonnes: number): void {
  impacts[key(stationId, id)] = { amount: impactAt(impacts, stationId, id, time) + tonnes, time };
}

/** Tonnes of fuel in a full tank. */
export const TANK_TONNES = 40;
/** Credits to repair one percent of the hull. */
export const REPAIR_COST = 18;

export const fuelPricePerPercent = (impacts: MarketImpacts, stationId: string, time: number): number =>
  listing(impacts, stationId, 'fuel', time).buy * TANK_TONNES / 100;
