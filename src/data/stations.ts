import type { BodyDefinition } from '../sim/CelestialBody';

export interface StationDefinition {
  body: BodyDefinition;
  /**
   * What the station needs, per commodity: -1 makes far more than it uses (cheap,
   * plenty in stock), 1 depends on imports (dear, scarce).
   */
  needs: Record<string, number>;
  /** Ships that its yard sells, and goods that are legal there and banned elsewhere. Those of the Solar System are listed with the ships and the goods. */
  yard?: string[];
  legal?: string[];
}

/** Whether the yard of a station sells a ship. */
export const sellsShip = (stationId: string, ship: { id: string; yards: string[] }): boolean => ship.yards.includes(stationId) || !!station(stationId)?.yard?.includes(ship.id);

/** Stations share these; each has its own orbit. Radii are game km, as nothing real is being scaled. */
const common = { kind: 'station', radiusKm: 0.35, gravity: 0, soi: 30, color: '#6fd9e4' } as const;

/** Ports on the ground. They have no pull of their own: the world they stand on stays the frame of reference. */
const ground = { kind: 'port', radiusKm: 0.3, gravity: 0, soi: 0, color: '#74f0a4' } as const;

/** Orbits use real distances in km and real periods, like the moons. */
export const STATIONS: StationDefinition[] = [
  {
    body: { ...common, id: 'meridian', name: 'Meridian Station', parent: 'earth',
      orbit: { a: 42164, e: 0, i: 0, L: 40, peri: 0, node: 0, period: 0.99727 },
      note: 'Earth\'s main port, in stationary orbit. It exports food, electronics and medicine.' },
    needs: { food: -0.8, water: -0.2, industrial: 0.3, metals: 0.5, rare: 0.8, electronics: -0.7, machinery: -0.3, medical: -0.7, fuel: 0.3, science: -0.5, arms: 0.9, stims: 0.9 },
  },
  {
    body: { ...common, id: 'tranquility', name: 'Tranquility Dock', parent: 'moon',
      orbit: { a: 5000, e: 0, i: 8, L: 120, peri: 0, node: 0, period: 0.3672 },
      note: 'Freight dock for the lunar mines. It exports metals and building stock.' },
    needs: { food: 0.6, water: 0.5, industrial: -0.6, metals: -0.8, rare: 0.1, electronics: 0.2, machinery: 0.3, medical: 0.3, fuel: -0.1, science: 0.3, arms: 0.6, stims: 0.6 },
  },
  {
    body: { ...common, id: 'tharsis', name: 'Tharsis High', parent: 'mars',
      orbit: { a: 20428, e: 0, i: 0, L: 200, peri: 0, node: 0, period: 1.02596 },
      note: 'Dug into a captured asteroid, stationary above the Tharsis volcanoes. It exports rare metals.' },
    needs: { food: 0.5, water: 0.3, industrial: -0.3, metals: -0.5, rare: -0.7, electronics: 0.45, machinery: 0.4, medical: 0.4, fuel: 0.2, science: 0.3, arms: -0.8, stims: 0.6 },
  },
  {
    body: { ...common, id: 'galileo', name: 'Galileo Station', parent: 'jupiter',
      orbit: { a: 300000, e: 0, i: 4, L: 300, peri: 0, node: 0, period: 1.0615 },
      note: 'Fuel port for the skimmers that work Jupiter\'s upper air.' },
    needs: { food: 0.8, water: -0.5, industrial: 0.6, metals: 0.4, rare: 0.2, electronics: 0.7, machinery: 0.7, medical: 0.6, fuel: -0.8, science: 0.5, arms: 0.6, stims: 0.9 },
  },
  {
    body: { ...common, id: 'huygens', name: 'Huygens Station', parent: 'saturn',
      orbit: { a: 200000, e: 0, i: 16, L: 80, peri: 0, node: 0, period: 1.0561 },
      note: 'Research outpost outside the rings, and the furthest port from home.' },
    needs: { food: 0.9, water: -0.8, industrial: 0.7, metals: 0.6, rare: -0.4, electronics: 0.8, machinery: 0.8, medical: 0.8, fuel: -0.6, science: 0.9, arms: 0.3, stims: 0.6 },
  },

  {
    body: { ...ground, id: 'woomera', name: 'Woomera Spaceport', parent: 'earth', site: [-31.1, 136.8],
      note: 'In the desert of South Australia. Farms and factories sell here at the source.' },
    needs: { food: -0.9, water: -0.5, industrial: -0.2, metals: 0.5, rare: 0.9, electronics: -0.4, machinery: -0.5, medical: -0.5, fuel: 0.4, science: -0.3, arms: 0.9, stims: 0.6 },
  },
  {
    body: { ...ground, id: 'littrow', name: 'Littrow Base', parent: 'moon', site: [20.2, 30.8],
      note: 'Mine and smelter near the Apollo 17 landing site. Metals cost less here than in orbit.' },
    needs: { food: 0.8, water: 0.7, industrial: -0.5, metals: -0.95, rare: -0.2, electronics: 0.4, machinery: 0.6, medical: 0.5, fuel: 0, science: 0.4, arms: 0.6, stims: 0.6 },
  },
  {
    body: { ...ground, id: 'chryse', name: 'Chryse Landing', parent: 'mars', site: [22.5, -48],
      note: 'The oldest town on Mars, near the Viking 1 landing site.' },
    needs: { food: 0.6, water: 0.2, industrial: -0.4, metals: -0.6, rare: -0.5, electronics: 0.6, machinery: 0.5, medical: 0.6, fuel: 0.3, science: 0.2, arms: -0.5, stims: 0.6 },
  },
  {
    body: { ...ground, id: 'caloris', name: 'Caloris Mine', parent: 'mercury', site: [30, 170],
      note: 'Digs rare metals out of the largest crater on Mercury.' },
    needs: { food: 0.9, water: 1, industrial: 0.2, metals: -0.7, rare: -0.9, electronics: 0.5, machinery: 0.8, medical: 0.7, fuel: 0.6, science: 0.3, arms: 0.6, stims: 0.2 },
  },
  {
    body: { ...ground, id: 'occator', name: 'Occator Works', parent: 'ceres', site: [19.8, -120.7],
      note: 'Smelter and supply store for the prospectors of the asteroid belt, beside the salt fields of Ceres.' },
    needs: { food: 0.9, water: -0.6, industrial: 0.2, metals: -0.2, rare: 0.3, electronics: 0.6, machinery: 0.9, medical: 0.7, fuel: 0.2, science: 0.4, arms: -0.2, stims: -0.7 },
  },
  {
    body: { ...ground, id: 'conamara', name: 'Conamara Ice Base', parent: 'europa', site: [9.7, 87],
      note: 'Drills through the ice towards the ocean below. It sells pure water.' },
    needs: { food: 0.8, water: -1, industrial: 0.7, metals: 0.5, rare: 0.3, electronics: 0.6, machinery: 0.8, medical: 0.6, fuel: 0.1, science: 0.8, arms: 0.6, stims: 0.6 },
  },
  {
    body: { ...ground, id: 'asgard', name: 'Asgard Outpost', parent: 'callisto', site: [32, -140],
      note: 'Quiet base outside the radiation belts, where crews of the outer planets rest.' },
    needs: { food: 0.7, water: -0.7, industrial: 0.3, metals: -0.3, rare: -0.4, electronics: 0.7, machinery: 0.5, medical: 0.9, fuel: 0.2, science: 0.5, arms: 0.6, stims: 0.6 },
  },
  {
    body: { ...ground, id: 'kraken', name: 'Kraken Harbour', parent: 'titan', site: [38, 50],
      note: 'Pumps liquid methane into fuel tankers under an orange sky.' },
    needs: { food: 0.9, water: -0.4, industrial: 0.6, metals: 0.7, rare: 0.4, electronics: 0.8, machinery: 0.7, medical: 0.8, fuel: -1, science: 0.7, arms: 0.6, stims: -0.5 },
  },
];

/** Stations of other stars, once their system has been looked at. */
export const FOREIGN = new Map<string, StationDefinition>();
export const station = (id: string): StationDefinition | undefined => STATIONS.find((s) => s.body.id === id) ?? FOREIGN.get(id);
