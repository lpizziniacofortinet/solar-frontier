/** Shape of the ground on the worlds with a solid surface. Heights and sizes in game km. */
export interface TerrainDefinition {
  /** Height of the highest ridges. */
  relief: number;
  /** Size of mountain regions, and of single hills. */
  region: number;
  hills: number;
  /** 0 to 1: how cratered it is. */
  craters: number;
  /** Diameter scale of the large craters. */
  craterSize: number;
  /** Follows Earth's coastlines, with flat sea. */
  sea?: boolean;
}

/** A world that is missing here cannot be landed on. */
export const TERRAIN: Record<string, TerrainDefinition> = {
  mercury: { relief: 0.45, region: 60, hills: 9, craters: 1, craterSize: 8 },
  earth: { relief: 1.1, region: 70, hills: 11, craters: 0, craterSize: 1, sea: true },
  moon: { relief: 0.4, region: 45, hills: 8, craters: 1, craterSize: 7 },
  mars: { relief: 0.9, region: 70, hills: 12, craters: 0.35, craterSize: 6 },
  ceres: { relief: 0.22, region: 16, hills: 3.5, craters: 0.8, craterSize: 3.2 },
  europa: { relief: 0.16, region: 30, hills: 4, craters: 0.06, craterSize: 5 },
  ganymede: { relief: 0.3, region: 45, hills: 7, craters: 0.5, craterSize: 7 },
  callisto: { relief: 0.25, region: 45, hills: 8, craters: 1, craterSize: 8 },
  enceladus: { relief: 0.09, region: 9, hills: 1.8, craters: 0.2, craterSize: 1.6 },
  titan: { relief: 0.35, region: 60, hills: 9, craters: 0.05, craterSize: 6 },
};
