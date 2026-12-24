import { commodity } from '../data/commodities';
import { type ActiveMission, type Mission, type MissionKind, berth } from '../sim/Missions';
import { starNamed } from '../data/catalogue';
import { starOf } from '../sim/Sector';
import type { SolarSystem } from '../sim/SolarSystem';

export const KIND_NAMES: Record<MissionKind, string> = {
  delivery: 'Delivery', emergency: 'Emergency', passengers: 'Passengers',
  collection: 'Goods wanted', survey: 'Survey', race: 'Time trial', bounty: 'Bounty', escort: 'Escort', rescue: 'Rescue',
};

/** A place, with its star when that is another one. */
const nameOf = (id: string, system: SolarSystem): string => (system.has(id) ? system.get(id).name : `${system.get(id).name}, ${starNamed(starOf(id))!.name}`);
const people = (n: number): string => `${n} passenger${n === 1 ? '' : 's'}`;

/** What the job is, in a few words, for a list. */
export function headline(m: Mission, system: SolarSystem): string {
  const to = system.has(m.to) ? system.get(m.to).name : starNamed(starOf(m.to))!.name;
  switch (m.kind) {
    case 'delivery': case 'emergency': return `${m.tonnes} t ${commodity(m.good!).name.toLowerCase()} to ${to}`;
    case 'passengers': return `${people(m.passengers)} to ${to}`;
    case 'collection': return `Bring ${m.tonnes} t ${commodity(m.good!).name.toLowerCase()}`;
    case 'survey': return `Scan ${system.get(m.stops[0]).name}`;
    case 'race': return m.stops.map((s) => system.get(s).name).join(', ');
    case 'bounty': return `The ${m.quarry!.name}, last seen at ${system.get(m.stops[0]).name}`;
    case 'escort': return `See the ${m.quarry!.name} in to ${to}`;
    case 'rescue': return `${people(m.passengers).replace('passenger', 'survivor')} at ${system.get(m.stops[0]).name}`;
  }
}

/** What to do, in full. */
export function briefing(m: Mission, system: SolarSystem): string {
  const to = nameOf(m.to, system), from = nameOf(m.from, system);
  switch (m.kind) {
    case 'delivery': return `Carry ${m.tonnes} tonnes of ${commodity(m.good!).name.toLowerCase()} to ${to}. The freight is loaded when you accept and handed over when you dock.`;
    case 'emergency': return `${to} is out of ${commodity(m.good!).name.toLowerCase()} and needs ${m.tonnes} tonnes at once. The time allowed leaves little room for detours.`;
    case 'passengers': return `Take ${people(m.passengers)} to ${to}. Cabins use ${berth(m)} tonnes of the hold until they leave the ship.`;
    case 'collection': return `${from} is short of ${commodity(m.good!).name.toLowerCase()}. Buy ${m.tonnes} tonnes wherever you like and bring them back here. The pay is well above the market price.`;
    case 'survey': return `Fly to ${system.get(m.stops[0]).name}, scan it with R, and bring the results back to ${from}.`;
    case 'race': return `Pass ${m.stops.map((s) => system.get(s).name).join(', then ')}, in that order and before time runs out. A close fly-by counts. There is no need to stop.`;
    case 'bounty': return `The ${m.quarry!.name} preys on ships near ${system.get(m.stops[0]).name}. Go there and destroy it. ${['It is one light ship.', 'It carries a shield.', 'It is a stolen patrol craft with a shield and missiles.'][m.quarry!.tough]} The pay comes at once, and its bounty with it.`;
    case 'escort': return `Fly to ${to} and wait outside. The freighter ${m.quarry!.name} is due there, and pirates know it. Keep them off until it has docked.`;
    case 'rescue': return `The ${m.quarry!.name} was wrecked near ${system.get(m.stops[0]).name}. Follow its beacon, stop beside it and press B. Bring the survivors to ${from}. ${m.quarry!.tough ? 'Whoever wrecked it may still be there.' : ''}`;
  }
}

/** What a job under way needs next. */
export function nextStep(m: ActiveMission, system: SolarSystem): string {
  const stop = m.stops[m.progress];
  if (m.kind === 'bounty') return `Destroy the ${m.quarry!.name} at ${nameOf(stop ?? m.to, system)}`;
  if (m.kind === 'escort') return `Escort the ${m.quarry!.name} in to ${nameOf(m.to, system)}`;
  if (m.kind === 'rescue' && stop) return `Find the ${m.quarry!.name} at ${nameOf(stop, system)}`;
  if (m.kind === 'survey' && stop) return `Scan ${nameOf(stop, system)}`;
  if (m.kind === 'race') return `Pass ${nameOf(stop, system)} (${m.progress + 1} of ${m.stops.length})`;
  if (m.kind === 'collection') return `Bring ${m.tonnes} t ${commodity(m.good!).name.toLowerCase()} to ${nameOf(m.to, system)}`;
  return `Dock at ${nameOf(m.to, system)}`;
}
