/**
 * Scale and tuning constants. All simulation units are kilometres and seconds.
 * docs/SIMULATION.md explains why each scale was chosen.
 */
export const DEG = Math.PI / 180;
export const DAY = 86400;

/** Interplanetary distances are 1:100 (a real AU is 149.6 million km). */
export const AU = 1.495978707e6;
/** Edge of charted space, a little beyond Neptune. Flight assist will not fly outwards past it. */
export const SYSTEM_EDGE = 40 * AU;
/** Planet and moon radii, and moon orbits, are 1:10. */
export const LOCAL_SCALE = 1 / 10;
/** The Sun is 1:30, or it would dwarf the compressed inner planets. */
export const SUN_SCALE = 1 / 30;

/** J2000.0 = 2000-01-01T12:00:00Z. Simulation time is seconds since this epoch. */
export const J2000_MS = Date.UTC(2000, 0, 1, 12);

/** Fixed physics tick. */
export const TICK = 1 / 60;
/** Longest integration step wanted, and the most steps spent on one tick. */
export const MAX_SUBSTEP = 0.25;
export const MAX_SUBSTEPS = 64;

export const WARP_LEVELS = [1, 10, 100, 1000, 10_000, 100_000, 1_000_000] as const;

export const toDate = (time: number): Date => new Date(J2000_MS + time * 1000);
export const fromDate = (ms: number): number => (ms - J2000_MS) / 1000;
