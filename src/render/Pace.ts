/** How much work the picture may cost. `auto` starts at the top and steps down by itself. */
export type Graphics = 'auto' | 'low' | 'medium' | 'high';
export const GRAPHICS: readonly Graphics[] = ['auto', 'low', 'medium', 'high'];

export interface Quality {
  name: string;
  /** Samples a pixel in a shadow's edge takes, and in looking for what casts it. Without the latter every edge is equally soft. */
  shadowTaps: number; blockerTaps: number;
  /** Directions and steps of the search for contact shade. None at all turns it off. */
  slices: number; steps: number;
  /** How finely the nearest asteroid is cut: triangles along one of its twelve edges. */
  relief: number;
  /** Chips, scratches and other fine wear on surfaces close by. */
  wear: boolean;
  /** The share of sparks, gas and fire that is drawn, 0 to 1. */
  sparks: number;
  /** The clouds in the sky of other stars: 0 holds them still, 1 lets them drift, 2 adds the finest wisps. */
  clouds: number;
  /** Triangles round the edge of a world seen from orbit, on which its mountains stand up. None leaves it a smooth ball. */
  horizon: number;
  /** Steps of the search for the shadows that those mountains throw. */
  cast: number;
  /** Steps towards the Sun in working out its shafts of light. None at all leaves them out, and the dust in the cabin's sunbeams too. */
  shafts: number;
  /** Steps along a ray from a glossy surface to what it mirrors. None at all leaves only the sky and the nearest world in it. */
  rays: number;
  /** Most pixels drawn for one of the page's, on fine displays. */
  pixels: number;
}

export const QUALITIES: readonly Quality[] = [
  { name: 'Low', shadowTaps: 8, blockerTaps: 0, slices: 0, steps: 0, relief: 32, wear: false, sparks: 0.35, clouds: 0, horizon: 0, cast: 0, shafts: 0, rays: 0, pixels: 1 },
  { name: 'Medium', shadowTaps: 12, blockerTaps: 8, slices: 2, steps: 3, relief: 48, wear: true, sparks: 0.65, clouds: 1, horizon: 384, cast: 6, shafts: 14, rays: 8, pixels: 1.5 },
  { name: 'High', shadowTaps: 24, blockerTaps: 14, slices: 2, steps: 5, relief: 68, wear: true, sparks: 1, clouds: 2, horizon: 768, cast: 12, shafts: 28, rays: 14, pixels: 2 },
];

const LEAST = 0.62, STEP = 0.15;

/**
 * Watches how long frames take. When the graphics card cannot keep up it first draws a little coarser, then
 * simpler where it was left the choice, then coarser still, and gives up the glow last.
 */
export class Pace {
  /** Resolution multiplier. */
  scale = 1;
  /** The glow was given up. */
  spent = false;
  private level = QUALITIES.length - 1;
  private chosen: Graphics = 'auto';
  private slow = 0;
  private fast = 0;

  get quality(): Quality { return QUALITIES[this.level]; }

  /** True when that changes what is drawn. */
  choose(graphics: Graphics): boolean {
    if (graphics === this.chosen) return false;
    this.chosen = graphics;
    this.level = graphics === 'auto' ? QUALITIES.length - 1 : GRAPHICS.indexOf(graphics) - 1;
    this.scale = 1;
    this.spent = false;
    this.slow = this.fast = 0;
    return true;
  }

  /** Tell it how long the last frame took, in seconds. True when the size of the picture has to change. */
  watch(dt: number): boolean {
    if (dt > 0.25) return false; // the tab was hidden
    if (dt > 1 / 45) { this.slow += dt; this.fast = 0; } else if (dt < 1 / 57) { this.fast += dt; this.slow = Math.max(0, this.slow - dt); }
    if (this.slow > 1.5) {
      const simpler = this.chosen === 'auto' && this.level > 0;
      if (this.scale > LEAST && (this.scale > 0.8 || !simpler)) { this.scale = Math.max(LEAST, this.scale - STEP); this.slow = 0; return true; }
      if (simpler) { this.level--; this.slow = 0; return true; }
    }
    if (this.slow > 5) { this.spent = true; this.slow = 0; }
    if (this.fast > 20 && this.scale < 1) { this.scale = Math.min(1, this.scale + STEP); this.fast = 0; return true; }
    return false;
  }
}
