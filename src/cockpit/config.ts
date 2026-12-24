/**
 * The look and layout of the cockpit in one place. Metres, with the pilot's eye at the origin,
 * +X to the right, +Y up and -Z towards the nose. Angles are in degrees.
 */
export const LOOK = {
  /** Paint and trim. */
  frame: 0x7b8385, panel: 0x4a5256, trim: 0x1d2022, steel: 0xb4babc, accent: 0xb8642a, quilt: 0xa39d8f,
  /** Light. */
  cyanLight: 0x6fd9e4, amberLight: 0xffb060, cabinLight: 0.6, lampLight: 0.55,
  /** Sunlight thrown back into the cabin by what it falls on. */
  sunBounce: 0.9,
  /** Brightness of the screens. */
  screens: 1.0,
};

/** Colour of the trim in each ship; the Wayfarer's is `LOOK.accent`. */
export const TRIM: Record<string, number> = { swallow: 0x2f7f8a, pathfinder: 0xb8892a, packhorse: 0x9c6a1e, sentinel: 0x8a3a30, atlas: 0x44785a };

/** Colours used on every display. */
export const INK = {
  back: '#020607', panel: '#07141a', line: '#275660', faint: '#11282f', text: '#e4f3f5', quiet: '#94b6bd',
  cyan: '#6fd9e4', amber: '#ffb547', green: '#82e09a', red: '#ff7a63', select: '#12323a',
};

export const VIEW = {
  /** Vertical field of view, and the least horizontal one, so that narrow windows still show the outer displays. */
  fov: 68, leastAcross: 95,
  /** Where the head points at rest, below the nose. */
  pitch: -4.5,
  /** How far the head turns. */
  yawLimit: 150, up: 65, down: 62,
  /** Share of the view's height that the lower console fills when the pilot leans in. */
  lean: 0.82,
  narrowest: 30,
  /** In low flight the seat rises by this much, to see the ground ahead over the dashboard. */
  rise: 0.075, risePitch: -3,
};

/** The middle panel stands at `y` and `z` and leans back by `tilt`. The outer two are hinged to its edges and turned towards the pilot. */
export const PANELS = { y: -0.385, z: -0.87, tilt: 16, turn: 12, joint: 0.03, centreWidth: 0.6, sideWidth: 0.485, height: 0.375 };
/** Heights within a panel, from its middle: the strip, the display and the row of keys. */
export const ROWS = { strip: [0.143, 0.045], display: [-0.018, 0.268], keys: [-0.174, 0.034] } as const;
export const SCREENS = { centre: 0.56, side: 0.446 };
export const CONSOLE = { pitch: -55, distance: 0.72, width: 0.66, height: 0.44, screen: [0.576, 0.36] } as const;

/** The radio folds down from the roof at the top left when somebody calls. Its middle, how far it turns to the pilot in degrees, and its size, 64 to 29. */
export const RADIO = { x: -0.575, y: 0.283, z: -0.86, turn: 17, tilt: 9, width: 0.44, height: 0.2 };

/** Window corners of the right-hand side, mirrored for the left. */
export const GLASS = {
  frontLow: [0.95, -0.43, -1.62], frontHigh: [0.68, 0.5, -1.18],
  sideLow: [1.4, -0.44, -0.62], sideHigh: [1.03, 0.51, -0.42],
  rearLow: [1.42, -0.44, 0.34], rearHigh: [1.08, 0.52, 0.34],
} as const satisfies Record<string, readonly [number, number, number]>;

/** The part of the lower console between its tabs and its foot, in the display's own units. */
export const AREA = { x: 24, y: 76, w: 1232, h: 656 };
