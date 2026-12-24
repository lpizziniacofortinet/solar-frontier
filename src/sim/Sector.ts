import { BODIES } from '../data/bodies';
import { ECONOMIES, POWERS, STARS, type StarDefinition, starNamed } from '../data/catalogue';
import { type Deposit, DEPOSITS } from '../data/deposits';
import type { Look } from '../data/looks';
import { FOREIGN, STATIONS, type StationDefinition } from '../data/stations';
import { type Survey, SURVEYS } from '../data/surveys';
import { TERRAIN, type TerrainDefinition } from '../data/terrain';
import type { BodyDefinition } from './CelestialBody';
import { type Vec3, distance, scale } from './math';
import { equatorialToSim } from './OrbitalMechanics';
import { hash, pick } from './random';

/** Everything that goes round one star, and who lives there. */
export interface Chart { star: StarDefinition; bodies: BodyDefinition[]; stations: StationDefinition[] }

export const HOME = 'sol';
/** Worlds of other stars are called `<star>:<letter>`, so the name alone tells where something is. */
export const starOf = (id: string): string => (id.includes(':') ? id.slice(0, id.indexOf(':')) : starNamed(id) ? id : HOME);

/** Whether there is a world, station or star of this name anywhere. */
export const isPlace = (id: string): boolean => {
  const star = starOf(id);
  if (!starNamed(star)) return false;
  const { bodies, stations } = chartOf(star);
  return bodies.some((b) => b.id === id) || stations.some((s) => s.body.id === id);
};

const places = new Map(STARS.map((s) => [s.id, scale(equatorialToSim(s.at[0] * 15, s.at[1]), s.at[2])]));
/** Where a star is, in light-years from the Sun and along the simulation's axes. */
export const placeOf = (starId: string): Vec3 => places.get(starId)!;
export const lightYears = (a: string, b: string): number => distance(placeOf(a), placeOf(b));

const charts = new Map<string, Chart>();
/** The chart of a system. The first look at it draws it up; after that it is always the same. */
export function chartOf(starId: string): Chart {
  let chart = charts.get(starId);
  if (!chart) {
    const star = starNamed(starId)!;
    chart = starId === HOME ? { star, bodies: BODIES, stations: STATIONS } : draw(star);
    charts.set(starId, chart);
    if (starId !== HOME) for (const s of chart.stations) FOREIGN.set(s.body.id, s);
  }
  return chart;
}

// --- Making up a system -------------------------------------------------------

type Climate = 'lava' | 'barren' | 'desert' | 'living' | 'shroud' | 'ice' | 'giant';
type Rgb = [number, number, number];

const EARTH = { radius: 6371, gravity: 9.81 };
const WORLD_NAMES = ['Halden', 'Marrow', 'New Carrara', 'Ostrava Deep', 'Sorrel', 'Kestrel', 'Lowmoor', 'Tamsin', 'Verity', 'Corrigan', 'Ansel', 'Ondine', 'Bellweather', 'Harrow', 'Isolde', 'Juniper', 'Calloway', 'Mirren', 'Nettle', 'Oriel', 'Penrose', 'Quill', 'Rowan', 'Saltmarsh', 'Thessaly', 'Umber', 'Vesper', 'Wexford', 'Yarrow', 'Zennor', 'Arden', 'Briar', 'Cinder', 'Dunmore', 'Ember', 'Fallow', 'Gannet', 'Hollis'];
const PORT_NAMES = ['Anning', 'Bose', 'Curie', 'Dirac', 'Earhart', 'Fermi', 'Gagarin', 'Hopper', 'Ibn Sina', 'Jemison', 'Kepler', 'Lovelace', 'Meitner', 'Noether', 'Oberth', 'Payne', 'Ramanujan', 'Somerville', 'Tereshkova', 'Ulugh Beg', 'Vesalius', 'Wegener', 'Yalow', 'Zhang Heng', 'Banneker', 'Chawla', 'Du Bois', 'Euler', 'Franklin', 'Galle', 'Herschel', 'Joliot', 'Leavitt', 'Mitchell', 'Nansen', 'Purcell'];
const HARBOURS = ['Station', 'Dock', 'High', 'Terminal', 'Anchorage'], TOWNS = ['Landing', 'Field', 'Base', 'Works', 'Harbour'];
const NUMERALS = ['I', 'II', 'III', 'IV'];

const AIRS: Partial<Record<Climate, [number, number, number, number]>> = {
  desert: [0.85, 0.62, 0.45, 0.4], living: [0.36, 0.6, 1, 1], shroud: [0.95, 0.8, 0.52, 1],
};
const PALETTES: Record<Climate, Rgb[][]> = {
  lava: [[[0.10, 0.08, 0.08], [0.32, 0.24, 0.21], [1, 0.36, 0.06]], [[0.13, 0.11, 0.12], [0.36, 0.31, 0.29], [1, 0.52, 0.12]]],
  barren: [[[0.27, 0.25, 0.24], [0.66, 0.62, 0.57], [0.8, 0.78, 0.74]], [[0.24, 0.20, 0.17], [0.58, 0.46, 0.36], [0.74, 0.62, 0.48]], [[0.22, 0.24, 0.27], [0.55, 0.6, 0.64], [0.72, 0.78, 0.82]], [[0.30, 0.25, 0.16], [0.68, 0.60, 0.40], [0.84, 0.78, 0.56]]],
  desert: [[[0.36, 0.20, 0.13], [0.82, 0.58, 0.38], [0.94, 0.92, 0.88]], [[0.34, 0.29, 0.18], [0.80, 0.71, 0.48], [0.95, 0.93, 0.88]], [[0.33, 0.16, 0.17], [0.76, 0.46, 0.40], [0.92, 0.88, 0.86]]],
  living: [[[0.13, 0.25, 0.10], [0.72, 0.60, 0.40], [0.03, 0.10, 0.22]], [[0.22, 0.20, 0.08], [0.76, 0.62, 0.42], [0.03, 0.15, 0.20]], [[0.10, 0.22, 0.20], [0.66, 0.60, 0.48], [0.05, 0.10, 0.24]]],
  shroud: [[[0.66, 0.50, 0.28], [0.95, 0.88, 0.70], [1, 1, 1]], [[0.52, 0.56, 0.46], [0.86, 0.88, 0.76], [1, 1, 1]], [[0.58, 0.42, 0.40], [0.92, 0.80, 0.74], [1, 1, 1]]],
  ice: [[[0.60, 0.66, 0.72], [0.95, 0.97, 0.99], [0.36, 0.55, 0.66]], [[0.62, 0.56, 0.48], [0.93, 0.90, 0.84], [0.48, 0.28, 0.18]], [[0.54, 0.58, 0.66], [0.90, 0.90, 0.95], [0.46, 0.34, 0.48]]],
  giant: [[[0.55, 0.38, 0.26], [0.93, 0.87, 0.76], [0.72, 0.34, 0.20]], [[0.18, 0.30, 0.62], [0.42, 0.60, 0.88], [0.92, 0.95, 1]], [[0.44, 0.66, 0.70], [0.76, 0.92, 0.92], [0.9, 1, 1]], [[0.46, 0.30, 0.42], [0.88, 0.74, 0.76], [0.62, 0.24, 0.30]], [[0.34, 0.42, 0.26], [0.84, 0.84, 0.62], [0.50, 0.36, 0.18]]],
};
const GROUND: Partial<Record<Climate, TerrainDefinition>> = {
  lava: { relief: 0.8, region: 50, hills: 8, craters: 0.15, craterSize: 5 },
  barren: { relief: 0.45, region: 48, hills: 8, craters: 1, craterSize: 7 },
  desert: { relief: 0.95, region: 66, hills: 11, craters: 0.3, craterSize: 6 },
  living: { relief: 1.1, region: 70, hills: 11, craters: 0, craterSize: 1, sea: true },
  ice: { relief: 0.22, region: 32, hills: 5, craters: 0.12, craterSize: 5 },
};
const DIGS: Partial<Record<Climate, Deposit[]>> = {
  lava: [{ good: 'metals', rate: 0.4, note: 'heavy ores' }, { good: 'rare', rate: 0.08, note: 'platinum in cooled lava' }],
  barren: [{ good: 'metals', rate: 0.3, note: 'iron ore' }, { good: 'industrial', rate: 0.36, note: 'basalt' }],
  desert: [{ good: 'industrial', rate: 0.38, note: 'clay and basalt' }, { good: 'metals', rate: 0.27, note: 'iron ore' }],
  ice: [{ good: 'water', rate: 1.1, note: 'clean ice' }, { good: 'fuel', rate: 0.4, note: 'deuterium in ice' }],
};
const NOTES: Record<Climate, string[]> = {
  lava: ['Its day side never quite sets hard. Rivers of rock glow through the crust.', 'So near its star that the ground is soft.'],
  barren: ['Airless and cratered, and unchanged for billions of years.', 'Bare rock under a black sky.', 'Grey plains between the walls of old craters.'],
  desert: ['Thin air, dunes, and storms that last for months.', 'Dry sea beds and long canyons. Water ran here once.', 'Dust as far as the eye can see, and ice at the poles.'],
  living: ['Open seas, green coasts and air that can be breathed.', 'Warm, wet and alive. People argue about how much of it should be left alone.'],
  shroud: ['Cloud from pole to pole, and an oven below.', 'Its clouds never part. Probes that go down do not last an hour.'],
  ice: ['A shell of ice over something darker.', 'Frozen hard, and bright enough to read by.', 'Cracks run round it from pole to pole.'],
  giant: ['A giant of gas, with weather larger than worlds.', 'Bands of cloud race round it in opposite directions.', 'Deep, cold and heavy. Skimmers would do well here.'],
};
const FINDINGS: Record<Climate, string[]> = {
  lava: ['The crust is young everywhere: nothing on the surface is older than a few thousand years.', 'Metal vapour rises from the day side and falls as frost on the other.'],
  barren: ['A large iron core and hardly any crust. Something big must have hit it early on.', 'Ice survives in craters that never see the light.'],
  desert: ['Buried glaciers reach almost to the equator.', 'Layers in the canyon walls record a sea that came and went a dozen times.'],
  living: ['Oxygen, methane and chlorophyll: there is life here, and it is not from Earth.', 'The green along the coasts is not grass. Nobody has a word for it yet.'],
  shroud: ['Below the cloud the pressure would crush a hull in minutes.', 'Lightning never stops under the cloud tops.'],
  ice: ['There is a salt ocean under the ice, kept warm by the tides.', 'Fresh frost shows that water still comes to the surface.'],
  giant: ['The bands go down for thousands of kilometres.', 'It gives off more heat than it receives.'],
};
const WORTH: Record<Climate, number> = { lava: 900, barren: 480, desert: 700, living: 2400, shroud: 800, ice: 760, giant: 1100 };

const hex = (c: Rgb): string => `#${c.map((v) => Math.round(255 * Math.min(1, v)).toString(16).padStart(2, '0')).join('')}`;
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;

function draw(star: StarDefinition): Chart {
  const roll = (key: string): number => hash(`${star.id}/${key}`);
  const between = (low: number, high: number, key: string): number => low + (high - low) * roll(key);
  const bodies: BodyDefinition[] = [{
    id: star.id, name: star.name, kind: 'star', radiusKm: 695_700 * star.radius, gravity: (274 * star.mass) / star.radius ** 2, rotationHours: 600,
    pole: [270, 66.56], soi: Infinity, color: star.color, note: star.note,
  }];
  survey(star.id, { value: Math.round(500 + 90 * Math.sqrt(star.at[2]) + 200 * Math.max(0, Math.log10(star.light))), finding: `${star.name} is a star of class ${star.kind}. ${star.note}`,
    readings: [['Class', star.kind], ['Mass', `${star.mass} of the Sun`], ['Light', `${star.light} of the Sun`]] });

  const names = [...WORLD_NAMES].sort((a, b) => hash(star.id + a) - hash(star.id + b));
  const count = star.people === 3 ? 6 : star.people ? 5 : 3 + Math.floor(roll('count') * 3);
  // Orbits widen outwards. The first keeps clear of the star's own fire.
  const warm = Math.sqrt(star.light), first = Math.max(0.055, 0.0155 * star.radius * 12, 0.33 * warm);
  let a = first * between(1, 1.3, 'first');
  const orbits = Array.from({ length: count }, (_, i) => { const at = a; a *= between(1.5, 2.1, `gap${i}`); return at; }).filter((at) => at < 32);

  orbits.forEach((au, i) => {
    const key = `p${i}`, id = `${star.id}:${'bcdefgh'[i]}`, heat = (278 * star.light ** 0.25) / Math.sqrt(au), r = roll(`${key}.kind`);
    let climate: Climate = heat > 560 ? 'lava' : heat > 330 ? (r < 0.45 ? 'barren' : 'shroud') : heat > 215 ? (r < 0.6 ? 'desert' : 'barren')
      : i === 1 && r < 0.5 ? 'ice' : r < 0.66 ? 'giant' : 'ice';
    // Where people farm there is a living world: the one with the kindest light.
    const best = orbits.reduce((b, o, n) => (Math.abs(Math.log(o / Math.max(warm, first))) < Math.abs(Math.log(orbits[b] / Math.max(warm, first))) ? n : b), 0);
    if (i === best && star.people && climate !== 'giant' && (star.economy === 'farming' || star.people === 3)) climate = 'living';
    // Everybody needs somewhere to stand, and fuel to skim.
    if (i === best && star.people && (climate === 'shroud' || climate === 'giant')) climate = star.light < 0.05 ? 'ice' : 'desert';
    if (i === orbits.length - 1 && !orbits.some((_, n) => bodies.some((b) => b.id === `${star.id}:${'bcdefgh'[n]}` && b.atmosphere && b.radiusKm > 20_000))) climate = 'giant';
    const size = climate === 'giant' ? between(3.4, 11.5, `${key}.size`) : climate === 'living' ? between(0.8, 1.15, `${key}.size`) : climate === 'ice' ? between(0.2, 0.7, `${key}.size`) : between(0.35, 1.2, `${key}.size`);
    const radius = Math.round(EARTH.radius * size), gravity = climate === 'giant' ? between(8, 26, `${key}.g`) : EARTH.gravity * size * between(0.8, 1.1, `${key}.g`);
    const room = Math.min(i ? au - orbits[i - 1] : au, (orbits[i + 1] ?? au * 1.7) - au) * 1.495978707e6, moons = climate === 'giant' ? 1 + Math.floor(roll(`${key}.moons`) * 3) : roll(`${key}.moons`) < 0.4 ? 1 : 0;
    // Moon orbits in radii of the planet, wider and wider.
    const ways = Array.from({ length: moons }, (_, m) => (climate === 'giant' ? 7 : 24) * (1 + roll(`${key}.m${m}`) * 0.4) * 1.75 ** m).filter((w) => w * radius * 0.1 < room * 0.2);
    const soi = Math.min(room * 0.36, Math.max(radius * 0.1 * 55, (ways.at(-1) ?? 0) * radius * 0.1 * 1.45));
    const named = star.people > 0 && (i === best || roll(`${key}.name`) < 0.2 * star.people), name = named ? names.pop()! : `${star.name} ${'bcdefgh'[i]}`;
    bodies.push({
      ...world(id, climate, key), name, kind: 'planet', parent: star.id, radiusKm: radius, gravity: +gravity.toFixed(2), rotationHours: climate === 'giant' ? between(9, 17, `${key}.spin`) : between(16, 60, `${key}.spin`),
      pole: [270 + between(-50, 50, `${key}.ra`), between(50, 80, `${key}.dec`)], soi,
      rings: climate === 'giant' && roll(`${key}.rings`) < 0.4 ? (roll(`${key}.wide`) < 0.6 ? 'saturn' : 'uranus') : undefined, standoff: climate === 'giant' ? 3.4 : undefined,
      orbit: { a: au, e: between(0, 0.07, `${key}.e`), i: between(0, 4, `${key}.i`), L: roll(`${key}.L`) * 360, peri: roll(`${key}.w`) * 360, node: roll(`${key}.n`) * 360, period: 365.25 * Math.sqrt(au ** 3 / star.mass) },
    });
    scan(id, climate, `${key}`, heat);
    ways.forEach((w, m) => {
      const mk = `${key}.m${m}`, mid = `${id}${m + 1}`, kind: Climate = heat < 190 ? (roll(`${mk}.kind`) < 0.6 ? 'ice' : 'barren') : roll(`${mk}.kind`) < 0.12 && climate === 'giant' && heat < 320 ? 'desert' : 'barren';
      const mr = Math.round(EARTH.radius * (climate === 'giant' ? between(0.1, 0.42, `${mk}.size`) : between(0.08, 0.27, `${mk}.size`))), g = EARTH.gravity * (mr / EARTH.radius) * 0.75, far = w * radius;
      bodies.push({
        ...world(mid, kind, mk), name: `${name} ${NUMERALS[m]}`, kind: 'moon', parent: id, radiusKm: mr, gravity: +g.toFixed(3), soi: Math.min(far * 0.1 * 0.28, mr * 0.1 * 26),
        orbit: { a: far, e: between(0, 0.02, `${mk}.e`), i: between(0, 5, `${mk}.i`), L: roll(`${mk}.L`) * 360, peri: 0, node: roll(`${mk}.n`) * 360, period: orbitDays(far, gravity, radius) },
      });
      scan(mid, kind, mk, heat);
    });
  });

  return { star, bodies, stations: settle(star, bodies) };

  function world(id: string, climate: Climate, key: string): Pick<BodyDefinition, 'id' | 'color' | 'atmosphere' | 'note' | 'look'> {
    const colors = pick(PALETTES[climate], `${star.id}/${key}.paint`).map((c) => c.map((v) => Math.min(1, v * between(0.9, 1.1, `${key}.tone`))) as Rgb);
    const air = climate === 'giant' ? [...blend(colors[1], [0.8, 0.85, 1], 0.4), 0.45] as [number, number, number, number] : AIRS[climate];
    if (GROUND[climate]) TERRAIN[id] = { ...GROUND[climate]!, relief: GROUND[climate]!.relief * between(0.8, 1.15, `${key}.relief`) };
    if (DIGS[climate]) DEPOSITS[id] = DIGS[climate]!;
    const look: Look = { style: ({ lava: 'lava', barren: 'rock', desert: 'desert', living: 'ocean', shroud: 'shroud', ice: 'ice', giant: 'giant' } as const)[climate], seed: Math.round(roll(`${key}.seed`) * 900), colors, detail: roll(`${key}.detail`) };
    return { id, look, atmosphere: air, color: climate === 'living' ? '#7db4e0' : hex(blend(colors[0], colors[1], 0.7)), note: pick(NOTES[climate], `${star.id}/${key}.note`) };
  }
  function scan(id: string, climate: Climate, key: string, heat: number): void {
    const names: Record<Climate, string> = { lava: 'molten rock', barren: 'bare rock', desert: 'dust and thin air', living: 'sea and living land', shroud: 'thick cloud', ice: 'water ice', giant: 'hydrogen, helium' };
    const c = Math.round((heat + (climate === 'living' ? 20 : climate === 'shroud' ? 380 : 0) - 273) / 5) * 5;
    survey(id, { value: Math.round((WORTH[climate] * (1 + star.at[2] / 14) * between(0.85, 1.2, `${key}.worth`)) / 10) * 10, finding: pick(FINDINGS[climate], `${star.id}/${key}.found`),
      readings: [[climate === 'giant' ? 'Cloud tops' : 'Surface', `${String(c).replace('-', '−')} °C`], ['Made of', names[climate]], ['Air', climate === 'living' ? 'nitrogen, oxygen' : climate === 'desert' ? 'thin' : climate === 'shroud' || climate === 'giant' ? 'crushing' : 'none']] });
  }
}

const survey = (id: string, s: Survey): void => { SURVEYS[id] = s; };
/** Days for one orbit at `a` real km round a world of that pull and radius. */
const orbitDays = (a: number, gravity: number, radius: number): number => (2 * Math.PI * Math.sqrt(a ** 3 / ((gravity / 1000) * radius ** 2))) / 86_400;

/** Put stations and ports where people would. */
function settle(star: StarDefinition, bodies: BodyDefinition[]): StationDefinition[] {
  if (!star.people) return [];
  const roll = (key: string): number => hash(`${star.id}/${key}`), names = [...PORT_NAMES].sort((a, b) => hash(a + star.id) - hash(b + star.id));
  const solid = bodies.filter((b) => TERRAIN[b.id] && b.radiusKm > 900), giants = bodies.filter((b) => b.kind === 'planet' && !TERRAIN[b.id]);
  const main = solid.find((b) => TERRAIN[b.id].sea) ?? solid.find((b) => b.kind === 'planet' && !b.name.startsWith(star.name)) ?? solid[0] ?? bodies[1];
  const rest = [...solid.filter((b) => b !== main), ...giants].sort((a, b) => roll(a.id) - roll(b.id));
  // In orbit round the main world first, then on it, then wherever there is work.
  const sites: [BodyDefinition, boolean][] = [[main, false], [main, true]];
  for (const b of rest.slice(0, star.people === 3 ? 4 : star.people === 2 ? 2 : 0)) sites.push([b, !!TERRAIN[b.id] && roll(`${b.id}.down`) < 0.5]);
  const livery = POWERS[star.power], used = new Set<string>();
  const choose = (list: string[], key: string): string => { const free = list.filter((d) => !used.has(d)), d = pick(free.length ? free : list, key); used.add(d); return d; };
  return sites.filter(([b, down]) => !down || TERRAIN[b.id]).map(([b, down], n) => {
    const id = `${star.id}:${down ? 'port' : 'dock'}${n + 1}`, key = `s${n}`, person = names[n];
    const giant = !TERRAIN[b.id], economy = n < 2 ? star.economy : giant ? 'fuel' : b.look?.style === 'ice' ? 'fuel' : pick(['mining', 'mining', star.economy, 'research'] as const, `${star.id}/${key}.eco`);
    const base = ECONOMIES[economy === 'none' ? 'mining' : economy].needs, needs = Object.fromEntries(Object.entries(base).map(([g, v]) => [g, Math.max(-1.6, Math.min(1.6, v + (roll(`${key}.${g}`) - 0.5) * 0.5))]));
    const icy = b.look?.style === 'ice', trade = ECONOMIES[economy === 'none' ? 'mining' : economy].name.toLowerCase();
    const looks = { trim: livery.trim, hull: livery.hull, accent: livery.accent };
    const body: BodyDefinition = down
      ? { id, name: `${person} ${pick(TOWNS, `${star.id}/${key}.town`)}`, kind: 'port', parent: b.id, radiusKm: 0.3, gravity: 0, soi: 0, color: '#74f0a4', site: siteOn(b, `${star.id}/${key}`),
        design: choose(b.atmosphere ? ['woomera', 'chryse', 'kraken'] : icy ? ['conamara', 'occator', 'asgard'] : ['littrow', 'caloris', 'asgard', 'occator'], `${star.id}/${key}.design`), paint: looks,
        note: `On the ground of ${b.name}. ${TRADES[trade] ?? ''}` }
      : { id, name: `${person} ${pick(HARBOURS, `${star.id}/${key}.dock`)}`, kind: 'station', parent: b.id, radiusKm: 0.35, gravity: 0, soi: 30, color: '#6fd9e4',
        orbit: { a: b.radiusKm * 3.4, e: 0, i: 6 * roll(`${key}.i`), L: roll(`${key}.L`) * 360, peri: 0, node: 0, period: orbitDays(b.radiusKm * 3.4, b.gravity, b.radiusKm) },
        design: choose(giant ? ['galileo', 'huygens'] : ['meridian', 'tranquility', 'huygens', 'tharsis'], `${star.id}/${key}.design`), paint: looks,
        note: `In orbit round ${b.name}. ${TRADES[trade] ?? ''}` };
    // Shipyards are where there are people to build and to buy.
    const yard = down ? [] : star.people === 3 && n === 0 ? ['wayfarer', 'swallow', 'pathfinder', 'packhorse', 'sentinel', 'atlas'] : star.people >= 2 && n === 0 ? ['wayfarer', 'swallow', 'packhorse', 'pathfinder'] : ['wayfarer'];
    const legal = star.power === 'independent' ? ['arms', 'stims'] : star.power === 'league' && economy === 'mining' ? ['arms'] : [];
    return { body, needs, yard, legal };
  });
}

const TRADES: Record<string, string> = {
  farming: 'It sells food and water, and wants machines.', industry: 'It sells machinery and building stock, and wants metals.', mining: 'It sells metals, and wants food and machinery.',
  'fuel and chemicals': 'It sells fuel, and wants food.', 'high technology': 'It sells electronics and medicine, and wants rare metals.', research: 'It wants nearly everything, scientific equipment most of all.',
};

/** Somewhere dry and not too close to a pole. */
function siteOn(b: BodyDefinition, key: string): [number, number] {
  for (let i = 0; i < 40; i++) {
    const lat = (hash(`${key}.lat${i}`) - 0.5) * 90, lon = hash(`${key}.lon${i}`) * 360 - 180;
    if (!TERRAIN[b.id].sea || dry(b.id, lat, lon)) return [+lat.toFixed(1), +lon.toFixed(1)];
  }
  return [0, 0];
}
let dry: (id: string, lat: number, lon: number) => boolean = () => true;
/** Terrain.ts tells here how to find land, as it needs the list of ports itself. */
export const findLandWith = (test: typeof dry): void => { dry = test; };
