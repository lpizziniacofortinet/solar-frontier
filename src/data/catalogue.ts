/** Who runs a system. Their colours are those of the map and of their stations. */
export type Power = 'sol' | 'league' | 'combine' | 'independent' | 'none';
export const POWERS: Record<Power, { name: string; color: string; hull: number; trim: number; accent: number }> = {
  sol: { name: 'Concord of Sol', color: '#74c8ff', hull: 0xf0efe8, trim: 0x2f6fa8, accent: 0xd8702c },
  league: { name: 'Free Stations League', color: '#f0b452', hull: 0xe2d2b4, trim: 0xa8481e, accent: 0x3f8f7a },
  combine: { name: 'Eridani Combine', color: '#7fe08e', hull: 0xcfd6d2, trim: 0x2f7a52, accent: 0xd8c04a },
  independent: { name: 'Independent', color: '#d8a6e8', hull: 0xb8b4ae, trim: 0x6a4a86, accent: 0xb9782c },
  none: { name: 'Nobody', color: '#7d9197', hull: 0xb0b0b0, trim: 0x606060, accent: 0x909090 },
};

/** What a system lives by, which decides what is cheap and what is dear there. */
export type Economy = 'farming' | 'industry' | 'mining' | 'fuel' | 'technology' | 'research' | 'none';
export const ECONOMIES: Record<Economy, { name: string; needs: Record<string, number> }> = {
  farming: { name: 'Farming', needs: { food: -1.5, water: -1, industrial: 0.4, metals: 0.7, rare: 0.9, electronics: 0.8, machinery: 1.1, medical: 0.5, fuel: 0.6, science: 0.5, arms: 0.7, stims: 0.6 } },
  industry: { name: 'Industry', needs: { food: 0.9, water: 0.6, industrial: -1.2, metals: 1.1, rare: 0.9, electronics: 0.4, machinery: -1.4, medical: 0.5, fuel: 0.7, science: 0.3, arms: -0.4, stims: 0.8 } },
  mining: { name: 'Mining', needs: { food: 1.2, water: 0.9, industrial: -0.6, metals: -1.4, rare: -1.3, electronics: 0.7, machinery: 1.2, medical: 0.8, fuel: 0.5, science: 0.2, arms: 0.8, stims: -0.4 } },
  fuel: { name: 'Fuel and chemicals', needs: { food: 1, water: -0.6, industrial: 0.7, metals: 0.5, rare: 0.4, electronics: 0.7, machinery: 0.9, medical: 0.6, fuel: -1.5, science: 0.4, arms: 0.6, stims: -0.7 } },
  technology: { name: 'High technology', needs: { food: 0.8, water: 0.5, industrial: 0.6, metals: 0.8, rare: 1.5, electronics: -1.4, machinery: 0.4, medical: -1.2, fuel: 0.6, science: -1, arms: 0.9, stims: 0.8 } },
  research: { name: 'Research', needs: { food: 1.2, water: 0.7, industrial: 0.6, metals: 0.4, rare: -0.5, electronics: 1, machinery: 1, medical: 1, fuel: 0.4, science: 1.4, arms: 0.2, stims: 0.7 } },
  none: { name: 'None', needs: {} },
};

export interface StarDefinition {
  id: string;
  name: string;
  /** Right ascension in hours, declination in degrees, distance from the Sun in light-years. */
  at: [number, number, number];
  /** Spectral class, and mass, radius and light against the Sun's. */
  kind: string;
  mass: number;
  radius: number;
  light: number;
  color: string;
  /** Places to dock: none, few, or many. */
  people: 0 | 1 | 2 | 3;
  power: Power;
  economy: Economy;
  /** How often pirates are met, against the Solar System. */
  danger: number;
  note: string;
}

const star = (id: string, name: string, at: [number, number, number], kind: string, body: [number, number, number], people: 0 | 1 | 2 | 3, power: Power, economy: Economy, danger: number, note: string): StarDefinition => {
  const color = { A: '#cfdcff', F: '#f3f3ff', G: '#ffe9c4', K: '#ffc98a', M: '#ff9a63' }[kind[0]]!;
  return { id, name, at, kind, mass: body[0], radius: body[1], light: body[2], color, people, power, economy, danger, note };
};

/**
 * Real stars at their real places, within about 25 light-years. Their figures are rounded. What goes round
 * them, and who lives there, belongs to the game: `sim/Sector.ts` makes it up, always in the same way.
 */
export const STARS: StarDefinition[] = [
  { ...star('sol', 'Sol', [0, 0, 0], 'G2', [1, 1, 1], 3, 'sol', 'none', 1, 'The Solar System. Everyone here came from somewhere round this star.'), color: '#ffd9a0' },
  star('alpha-centauri', 'Alpha Centauri', [14.66, -60.83, 4.37], 'G2', [1.08, 1.22, 1.52], 3, 'sol', 'farming', 0.8, 'The first system to be settled, round the brighter star of the pair. It feeds half of the frontier.'),
  star('barnard', 'Barnard\'s Star', [17.963, 4.69, 5.96], 'M4', [0.16, 0.19, 0.0035], 1, 'league', 'mining', 1.4, 'An old red dwarf that crosses our sky faster than any other star. Its miners like to be left alone.'),
  star('wolf-359', 'Wolf 359', [10.941, 7.01, 7.86], 'M6', [0.09, 0.16, 0.001], 0, 'none', 'none', 1.6, 'Dim, restless and empty. It flares without warning.'),
  star('lalande', 'Lalande 21185', [11.055, 35.97, 8.31], 'M2', [0.39, 0.39, 0.021], 2, 'league', 'industry', 1.2, 'Shipwrights and foundries, on the road to the northern stars.'),
  star('sirius', 'Sirius', [6.752, -16.72, 8.6], 'A1', [2.06, 1.71, 25.4], 1, 'sol', 'research', 0.7, 'The brightest star in the sky of Earth, with a white dwarf for company. Observatories work here behind heavy shields.'),
  star('luyten-726', 'Luyten 726-8', [1.65, -17.95, 8.73], 'M5', [0.1, 0.14, 0.0006], 0, 'none', 'none', 2, 'A flare star with no port. People who do not wish to be found come here.'),
  star('ross-154', 'Ross 154', [18.83, -23.84, 9.69], 'M3', [0.17, 0.2, 0.0038], 2, 'independent', 'fuel', 1.8, 'Fuel, chemicals, and few questions. A good place to sell what others will not touch.'),
  star('ross-248', 'Ross 248', [23.698, 44.18, 10.3], 'M5', [0.14, 0.16, 0.0018], 1, 'independent', 'mining', 1.7, 'A handful of diggers under a small red sun.'),
  star('epsilon-eridani', 'Epsilon Eridani', [3.549, -9.46, 10.47], 'K2', [0.82, 0.74, 0.34], 3, 'combine', 'technology', 0.8, 'A young star that grew rich. The Combine is run from its stations, and its laboratories never close.'),
  star('lacaille-9352', 'Lacaille 9352', [23.098, -35.85, 10.7], 'M1', [0.49, 0.47, 0.037], 1, 'league', 'fuel', 1.3, 'A bright red dwarf with a fuel port that serves the southern road.'),
  star('ross-128', 'Ross 128', [11.796, 0.8, 11], 'M4', [0.17, 0.2, 0.0036], 1, 'league', 'research', 1.1, 'A calm old star. Its observers listen more than they talk.'),
  star('61-cygni', '61 Cygni', [21.115, 38.75, 11.4], 'K5', [0.7, 0.67, 0.15], 2, 'league', 'industry', 1.1, 'The first star whose distance was ever measured. Two orange suns; the settlers chose the larger.'),
  star('procyon', 'Procyon', [7.655, 5.22, 11.46], 'F5', [1.5, 2.05, 6.9], 2, 'sol', 'farming', 0.9, 'A hot white star with far-out, well-lit farms.'),
  star('struve-2398', 'Struve 2398', [18.713, 59.63, 11.5], 'M3', [0.33, 0.36, 0.015], 0, 'none', 'none', 1.5, 'A pair of red dwarfs that nobody has claimed.'),
  star('groombridge-34', 'Groombridge 34', [0.306, 44.02, 11.6], 'M1', [0.38, 0.38, 0.022], 1, 'independent', 'mining', 1.6, 'Its miners sell to whoever arrives first.'),
  star('epsilon-indi', 'Epsilon Indi', [22.056, -56.79, 11.87], 'K5', [0.76, 0.71, 0.22], 2, 'combine', 'farming', 0.9, 'Quiet orange light over broad fields. The Combine eats from here.'),
  star('tau-ceti', 'Tau Ceti', [1.734, -15.94, 11.91], 'G8', [0.78, 0.79, 0.49], 3, 'combine', 'industry', 1, 'A steady yellow star in a thick cloud of comets. Its yards build most of the ships on this side.'),
  star('luyten', 'Luyten\'s Star', [7.457, 5.23, 12.2], 'M3', [0.26, 0.35, 0.011], 0, 'none', 'none', 1.4, 'A light-year from Procyon and visited by nobody but surveyors.'),
  star('kapteyn', 'Kapteyn\'s Star', [5.195, -45.02, 12.83], 'M1', [0.28, 0.29, 0.012], 1, 'independent', 'research', 1.3, 'Older than the disc of the Galaxy, and flying through it backwards.'),
  star('lacaille-8760', 'Lacaille 8760', [21.288, -38.87, 12.95], 'M0', [0.6, 0.51, 0.07], 1, 'league', 'mining', 1.4, 'The brightest red dwarf of the southern sky.'),
  star('kruger-60', 'Kruger 60', [22.466, 57.7, 13.1], 'M3', [0.27, 0.35, 0.01], 0, 'none', 'none', 1.8, 'Two small red stars that turn round each other in the dark.'),
  star('wolf-1061', 'Wolf 1061', [16.505, -12.66, 14.05], 'M3', [0.29, 0.31, 0.01], 1, 'independent', 'fuel', 1.7, 'Its pilots say that the dark behind it is full of ships without names.'),
  star('40-eridani', '40 Eridani', [4.254, -7.65, 16.3], 'K1', [0.78, 0.81, 0.46], 2, 'combine', 'research', 0.9, 'An orange sun with a white and a red one far off. Much is written about it, little of it true.'),
  star('altair', 'Altair', [19.846, 8.87, 16.7], 'A7', [1.79, 1.8, 10.6], 1, 'sol', 'technology', 0.9, 'It turns so fast that it bulges. Its workshops make instruments for the whole frontier.'),
  star('70-ophiuchi', '70 Ophiuchi', [18.091, 2.5, 16.7], 'K0', [0.9, 0.83, 0.55], 2, 'league', 'farming', 1, 'The far market of the League, and the last good meal for a long way.'),
  star('sigma-draconis', 'Sigma Draconis', [19.539, 69.66, 18.8], 'K0', [0.85, 0.78, 0.43], 1, 'independent', 'technology', 1.2, 'A lone settlement in the north, known for strange and excellent machines.'),
  star('82-eridani', '82 Eridani', [3.333, -43.07, 19.7], 'G6', [0.8, 0.92, 0.69], 1, 'combine', 'mining', 1.3, 'The Combine digs here for what its laboratories need.'),
  star('delta-pavonis', 'Delta Pavonis', [20.145, -66.18, 19.9], 'G8', [1.05, 1.2, 1.24], 2, 'independent', 'farming', 1.1, 'A sun very like our own, only older. Those who come rarely leave.'),
  star('gliese-832', 'Gliese 832', [21.559, -49.01, 16.2], 'M2', [0.45, 0.48, 0.03], 0, 'none', 'none', 1.5, 'A plain red dwarf, and the last stop before Fomalhaut.'),
  star('vega', 'Vega', [18.616, 38.78, 25], 'A0', [2.1, 2.4, 40], 0, 'none', 'none', 1.2, 'Blue-white and fierce, in a ring of dust. Few have seen it from close by.'),
  star('fomalhaut', 'Fomalhaut', [22.96, -29.62, 25.1], 'A4', [1.9, 1.84, 16.6], 0, 'none', 'none', 1.2, 'A young star with a great cold ring. The furthest that anyone goes.'),
];

const BY_ID = new Map(STARS.map((s) => [s.id, s]));
export const starNamed = (id: string): StarDefinition | undefined => BY_ID.get(id);
