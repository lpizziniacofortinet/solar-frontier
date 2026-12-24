import { type ShipState, createShip } from '../sim/Spacecraft';
import type { MarketImpacts } from '../sim/Economy';
import { type Career, createCareer } from '../sim/Career';
import type { Rig } from '../sim/Rigs';
import type { Craft } from '../sim/Traffic';
import type { Cargo } from '../sim/Inventory';
import { type MissionState, createMissions } from '../sim/Missions';
import type { Quat, Vec3 } from '../sim/math';

export type AutopilotPhase = 'align' | 'burn' | 'brake' | 'turn';

export interface AutopilotState {
  phase: AutopilotPhase;
  /** Detour around a body that blocks the direct line, relative to that body. */
  waypoint: { bodyId: string; offset: Vec3 } | null;
}

export interface DockingState {
  /** The station or port; or the world itself, for a landing in open country. */
  stationId: string;
  /** Where to touch down, in the world's own axes. Not used in orbit. */
  site?: Vec3;
  phase: 'gate' | 'final' | 'launch';
  /** Engage the autopilot once clear of the station. */
  thenAutopilot: boolean;
}

export interface TradeRecord {
  time: number;
  stationId: string;
  commodity: string;
  /** Positive when bought, negative when sold. */
  tonnes: number;
  credits: number;
  /** Gain over the price paid, for sales. */
  profit: number;
}

/** The pilot's stick and throttle for one tick, each axis from -1 to 1. */
export interface ControlInput {
  thrust: number;
  pitch: number;
  yaw: number;
  roll: number;
  /** Thrusters that push the ship right and up, for the last stretch to a port. */
  slide: number;
  lift: number;
  boost: boolean;
  /** Lasers, while held. */
  fire: boolean;
}

export const neutralControls = (): ControlInput =>
  ({ thrust: 0, pitch: 0, yaw: 0, roll: 0, slide: 0, lift: 0, boost: false, fire: false });

export interface GameEvent { text: string; level: 'info' | 'good' | 'warn' }

/** Everything that defines a game in progress. Plain data, so it saves as JSON. */
export interface GameState {
  /** Seconds since J2000. */
  time: number;
  ship: ShipState;
  targetId: string | null;
  autopilot: AutopilotState | null;
  docking: DockingState | null;
  /** The station or port that has cleared the ship to come in, by hand or by computer. */
  clearance: string | null;
  /** Station the ship is berthed at. */
  docked: string | null;
  /** Set while the ship stands on the ground, at a port or anywhere else. Place and attitude in the world's own axes. */
  landed: { bodyId: string; position: Vec3; attitude: Quat } | null;
  credits: number;
  cargo: Cargo;
  market: MarketImpacts;
  /** Running trading profit and the latest trades, newest first. */
  ledger: { profit: number; trades: TradeRecord[] };
  cruise: boolean;
  /** Flight assist: holds position, follows the nose and cancels gravity. */
  assist: boolean;
  /** Set by the stop key until the ship is at rest. */
  stopping: boolean;
  warp: { requested: number; effective: number; reason: string };
  /** First-flight guide steps already done. */
  guide: { target: boolean; autopilot: boolean; warp: boolean; arrived: boolean; docked: boolean; bought: boolean; sold: boolean;
    job: boolean; jobDone: boolean; scanned: boolean; upgraded: boolean; scooped: boolean; mined: boolean };
  missions: MissionState;
  /** 0 to 100. Better-paid jobs go to pilots with a name. */
  reputation: number;
  /** Scan of a body or a rock under way, with progress from 0 to 1. */
  scan: { bodyId: string; progress: number } | null;
  /** Bodies scanned, with what the data is worth until it is sold. */
  surveys: Record<string, { time: number; value: number; sold: boolean }>;
  /** Set while the flight computer puts the ship into a circular orbit. */
  circling: boolean;
  /** Bodies the ship has been close to. */
  visited: string[];
  career: Career;
  /** The asteroid picked out, those whose make-up is known, and tonnes taken from each that was worked. */
  rock: string | null;
  assayed: string[];
  mined: Record<string, number>;
  /** Share of the next tonne that the mining laser has cut, or null while it is off. */
  drill: number | null;
  rigs: Rig[];
  /** Folded in the hold. */
  rigsAboard: number;
  /** Ships near the pilot that have left the timetable. */
  craft: Craft[];
  /** The ship picked out. */
  contact: string | null;
  /** Timetable ships that were destroyed, and when. */
  gone: Record<string, number>;
  /** Unpaid fines with the date of the oldest, and the price on the pilot's head. */
  law: { fine: number; since: number; wanted: number };
  /** The star that the ship is at, the one that it is bound for, and those it has been to. */
  system: string;
  star: string | null;
  stars: string[];
  /** A jump under way: getting clear, turning, charging, or in the tunnel. */
  jump: { to: string; phase: 'clear' | 'align' | 'charge' | 'tunnel'; left: number; wrong?: boolean } | null;
  /** The cloud that the ship left where it came out, with its place from the star. */
  cloud: { at: Vec3; time: number } | null;
  /** The last trip on which chance decided whether anyone was waiting. */
  met: string;
}

export const createState = (time: number): GameState => ({
  time,
  ship: createShip(),
  targetId: null,
  autopilot: null,
  docking: null,
  clearance: null,
  docked: null,
  landed: null,
  credits: 1000,
  cargo: {},
  market: {},
  ledger: { profit: 0, trades: [] },
  cruise: false,
  assist: true,
  stopping: false,
  warp: { requested: 1, effective: 1, reason: '' },
  guide: { target: false, autopilot: false, warp: false, arrived: false, docked: false, bought: false, sold: false,
    job: false, jobDone: false, scanned: false, upgraded: false, scooped: false, mined: false },
  missions: createMissions(),
  reputation: 0,
  scan: null,
  surveys: {},
  circling: false,
  visited: ['earth'],
  career: createCareer(),
  rock: null,
  assayed: [],
  mined: {},
  drill: null,
  rigs: [],
  rigsAboard: 0,
  craft: [],
  contact: null,
  gone: {},
  law: { fine: 0, since: 0, wanted: 0 },
  system: 'sol',
  star: null,
  stars: ['sol'],
  jump: null,
  cloud: null,
  met: '',
});
