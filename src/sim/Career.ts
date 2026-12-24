import { SURVEYS } from '../data/surveys';
import type { GameState } from '../core/GameState';

/** What a pilot has done in a lifetime of flying. */
export interface Career {
  /** km flown, seconds of game time under way, and the best speed over a tick, km/s. */
  distance: number;
  time: number;
  topSpeed: number;
  dockings: number;
  landings: number;
  /** How many of those were flown in by hand. */
  byHand: number;
  /** Tonnes sold, and tonnes cut from rocks or dug by rigs. */
  traded: number;
  mined: number;
  /** Paid for jobs, and for survey data. */
  wages: number;
  data: number;
  /** Percent of a tank gathered by scoop. */
  scooped: number;
  shipsLost: number;
  /** Pirates destroyed, points for how hard they were, and what was paid for them. */
  kills: number;
  fought: number;
  bounties: number;
  rescued: number;
  /** Jumps between stars, and the light-years they add up to. */
  jumps: number;
  light: number;
  /** Worlds that this pilot has stood on. */
  landedOn: string[];
}

export const createCareer = (): Career => ({
  distance: 0, time: 0, topSpeed: 0, dockings: 0, landings: 0, byHand: 0, traded: 0, mined: 0, wages: 0, data: 0, scooped: 0, shipsLost: 0, kills: 0, fought: 0, bounties: 0, rescued: 0, jumps: 0, light: 0, landedOn: [],
});

/** The record of a pilot whose save is older than these figures: what can still be told from the rest of it. */
export function careerFrom(s: Pick<GameState, 'missions' | 'surveys' | 'ledger'>): Career {
  return {
    ...createCareer(),
    wages: s.missions.record.reduce((sum, r) => sum + r.reward, 0),
    data: Object.values(s.surveys).reduce((sum, v) => sum + (v.sold ? v.value : 0), 0),
    traded: s.ledger.trades.reduce((sum, t) => sum + Math.max(0, -t.tonnes), 0),
  };
}

export type Ladder = 'trade' | 'explorer' | 'miner' | 'combat';
/** Titles, each with the score it takes. */
export const LADDERS: Record<Ladder, { name: string; unit: string; rungs: [number, string][] }> = {
  trade: { name: 'Trade', unit: 'cr earned', rungs: [[0, 'Newcomer'], [2_000, 'Pedlar'], [10_000, 'Dealer'], [35_000, 'Merchant'], [100_000, 'Broker'], [250_000, 'Magnate'], [600_000, 'Tycoon'], [1_500_000, 'Elite']] },
  explorer: { name: 'Explorer', unit: 'points', rungs: [[0, 'Newcomer'], [400, 'Sightseer'], [1_500, 'Scout'], [3_500, 'Surveyor'], [6_500, 'Trailblazer'], [10_000, 'Pathfinder'], [15_000, 'Pioneer'], [19_000, 'Elite']] },
  miner: { name: 'Miner', unit: 't dug', rungs: [[0, 'Newcomer'], [10, 'Digger'], [60, 'Driller'], [200, 'Prospector'], [600, 'Foreman'], [1_500, 'Mine captain'], [4_000, 'Rock baron'], [10_000, 'Elite']] },
  combat: { name: 'Combat', unit: 'points', rungs: [[0, 'Peaceful'], [10, 'Watchful'], [40, 'Handy'], [120, 'Marksman'], [300, 'Gunner'], [700, 'Veteran'], [1_500, 'Ace'], [3_500, 'Elite']] },
};

export function score(state: GameState, ladder: Ladder): number {
  const { career } = state;
  switch (ladder) {
    case 'trade': return Math.max(0, state.ledger.profit) + career.wages;
    // A visit counts, a scan counts for what it was worth, and so does standing there.
    case 'explorer': return state.visited.length * 100 + (state.stars.length - 1) * 500 + career.landedOn.length * 300
      + Object.keys(state.surveys).reduce((sum, id) => sum + (SURVEYS[id]?.value ?? 0), 0);
    case 'miner': return Math.floor(career.mined);
    case 'combat': return Math.floor(career.fought);
  }
}

export interface Standing { title: string; next: string | null; score: number; /** Share of the way to the next title. */ progress: number; /** Score that it takes. */ goal: number; rung: number }
export function standingOf(ladder: Ladder, points: number): Standing {
  const { rungs } = LADDERS[ladder];
  let rung = 0;
  while (rung + 1 < rungs.length && points >= rungs[rung + 1][0]) rung++;
  const next = rungs[rung + 1], from = rungs[rung][0];
  return { title: rungs[rung][1], next: next?.[1] ?? null, score: points, goal: next?.[0] ?? from, progress: next ? (points - from) / (next[0] - from) : 1, rung };
}
