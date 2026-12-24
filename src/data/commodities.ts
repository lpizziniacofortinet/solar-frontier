import { station } from './stations';

export interface Commodity {
  id: string;
  name: string;
  /** Typical price, credits per tonne. */
  price: number;
  /** Tonnes a station typically handles. Thin markets move further when you trade. */
  volume: number;
  note: string;
  /** Dealt in openly at these stations only. Everywhere else it is contraband. */
  legalAt?: string[];
}

export const COMMODITIES: Commodity[] = [
  { id: 'food', name: 'Food', price: 40, volume: 300, note: 'Grain, protein and fresh produce. Stations far from Earth never have enough.' },
  { id: 'water', name: 'Water', price: 12, volume: 500, note: 'Cheap and heavy. The icy outer moons have it in plenty.' },
  { id: 'industrial', name: 'Industrial materials', price: 70, volume: 200, note: 'Polymers, glass and structural stock for building.' },
  { id: 'metals', name: 'Metals', price: 95, volume: 200, note: 'Refined iron, aluminium and titanium from lunar and Martian mines.' },
  { id: 'rare', name: 'Rare metals', price: 620, volume: 40, note: 'Platinum group metals and rare earths. Earth pays well for them.' },
  { id: 'electronics', name: 'Electronics', price: 480, volume: 60, note: 'Processors, sensors and control systems, mostly made on Earth.' },
  { id: 'machinery', name: 'Machinery', price: 260, volume: 80, note: 'Pumps, drills and fabricators that keep settlements running.' },
  { id: 'medical', name: 'Medical supplies', price: 540, volume: 45, note: 'Medicines and surgical equipment.' },
  { id: 'fuel', name: 'Fuel', price: 24, volume: 600, note: 'Deuterium and helium-3 skimmed from the gas giants. Your own tank takes the same fuel.' },
  { id: 'science', name: 'Scientific equipment', price: 850, volume: 30, note: 'Spectrometers, drills and probes for the outer research stations.' },
  { id: 'arms', name: 'Personal arms', price: 780, volume: 24, legalAt: ['tharsis', 'chryse', 'occator', 'huygens'],
    note: 'Legal where help is far away. Elsewhere the police take them, and a back door pays double.' },
  { id: 'stims', name: 'Stimulants', price: 1150, volume: 16, legalAt: ['occator', 'kraken', 'caloris'],
    note: 'They keep miners awake for a week. Banned nearly everywhere, and wanted nearly everywhere.' },
];

/** Whether having it on board breaks the law at a station. */
export const banned = (id: string, stationId: string): boolean => { const { legalAt } = commodity(id); return !!legalAt && !legalAt.includes(stationId) && !station(stationId)?.legal?.includes(id); };
export const commodity = (id: string): Commodity => COMMODITIES.find((c) => c.id === id)!;
