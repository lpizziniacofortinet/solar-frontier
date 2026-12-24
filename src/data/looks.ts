/** Surfaces for worlds that are made up. `render/PlanetBaker.ts` paints them. */
export type Style = 'rock' | 'desert' | 'ocean' | 'ice' | 'lava' | 'shroud' | 'giant';

export interface Look {
  style: Style;
  /** Moves the pattern, so that no two worlds are alike. */
  seed: number;
  /** Dark, light and accent colour, each as red, green and blue from 0 to 1. */
  colors: [number, number, number][];
  /** 0 to 1: craters on a rock, banding on a giant, dryness of a living world, cracks in ice. */
  detail: number;
}
