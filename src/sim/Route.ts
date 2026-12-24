import { STARS, starNamed } from '../data/catalogue';
import { lightYears } from './Sector';

export interface Route {
  /** Stars to jump to, the last of them the destination. */
  stops: string[];
  length: number;
  /** Stars on the way, short of the destination, where nobody sells fuel. */
  dry: string[];
}

/** The way with the fewest jumps, through places with fuel where that costs no extra jump, and the shortest of those. */
export function planRoute(from: string, to: string, range: number): Route | null {
  if (!range || from === to) return null;
  const cost = new Map([[from, 0]]), back = new Map<string, string>(), open = new Set([from]);
  while (open.size) {
    const at = [...open].reduce((a, b) => (cost.get(b)! < cost.get(a)! ? b : a));
    if (at === to) break;
    open.delete(at);
    for (const s of STARS) {
      const ly = lightYears(at, s.id);
      if (s.id === at || ly > range) continue;
      const c = cost.get(at)! + 1000 + ly + (s.people || s.id === to ? 0 : 60);
      if (c >= (cost.get(s.id) ?? Infinity)) continue;
      cost.set(s.id, c);
      back.set(s.id, at);
      open.add(s.id);
    }
  }
  if (!back.has(to)) return null;
  const stops = [to];
  while (back.get(stops[0]) !== from) stops.unshift(back.get(stops[0])!);
  return { stops, length: stops.reduce((sum, s, i) => sum + lightYears(i ? stops[i - 1] : from, s), 0), dry: stops.slice(0, -1).filter((s) => !starNamed(s)!.people) };
}
