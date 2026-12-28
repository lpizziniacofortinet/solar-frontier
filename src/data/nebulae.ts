/** A cloud in the sky of a star. There are none so close to the Sun in truth: they belong to the game, as the worlds and stations there do. */
export interface NebulaDefinition {
  /** Its light near the heart, further out, and the colour of its dust, as hex. */
  heart: string;
  rim: string;
  dust: string;
  /** How far it reaches from its heart, in radians, how bright it is, how much dust it holds, and how much of it is threads, 0 to 1. */
  wide: number;
  bright: number;
  dark: number;
  threads: number;
}

const cloud = (heart: string, rim: string, dust: string, [wide, bright, dark, threads]: [number, number, number, number]): NebulaDefinition => ({ heart, rim, dust, wide, bright, dark, threads });

/** By the id of the star. The Solar System keeps its own sky, and so do the stars that are not named here. */
export const NEBULAE: Record<string, NebulaDefinition> = {
  // Dust lit by young or hot stars: blue, or rose with a teal heart.
  sirius: cloud('#9fb8dc', '#3d5688', '#2a2420', [0.95, 0.55, 0.5, 0.35]),
  altair: cloud('#a9bcd6', '#4a5a86', '#2b2420', [0.8, 0.5, 0.65, 0.3]),
  vega: cloud('#b4c8e6', '#40609a', '#241f1e', [1.25, 0.75, 0.55, 0.45]),
  fomalhaut: cloud('#a8c0d8', '#7a4a5c', '#2e2320', [1.1, 0.65, 0.6, 0.4]),
  'epsilon-eridani': cloud('#d8b99a', '#8a4a4c', '#33231c', [1.1, 0.7, 0.75, 0.35]),
  'ross-154': cloud('#8fb8b0', '#8c4246', '#2f201c', [1.15, 0.75, 0.7, 0.4]),
  'sigma-draconis': cloud('#9cc4b4', '#3f6a72', '#26241f', [0.9, 0.6, 0.45, 0.6]),
  // What old stars threw off: threads, and little dust.
  'struve-2398': cloud('#8ec0bc', '#7c4a44', '#241f1c', [0.75, 0.6, 0.2, 0.95]),
  kapteyn: cloud('#b8a890', '#6e4038', '#241c18', [1.3, 0.5, 0.25, 1]),
  // Dark clouds that hide the stars behind them.
  'wolf-359': cloud('#b87a54', '#5c2e26', '#2a1b15', [1.2, 0.45, 0.95, 0.3]),
  'luyten-726': cloud('#8a7460', '#4a3430', '#211815', [1.4, 0.32, 1, 0.25]),
  'kruger-60': cloud('#a87a62', '#54363a', '#241a18', [1.15, 0.4, 0.9, 0.3]),
  'wolf-1061': cloud('#a86a50', '#4e2c30', '#201614', [1.35, 0.4, 1, 0.35]),
};
