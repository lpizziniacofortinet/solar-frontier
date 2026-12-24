import { type PadSettings, padSettings } from '../ui/Gamepad';
import { careerFrom } from '../sim/Career';
import { type GameState, createState } from './GameState';

const KEY = 'solar-frontier.save';
const SETTINGS_KEY = 'solar-frontier.settings';
/** Raise this when the shape of GameState changes, and convert older saves in parse(). */
export const SAVE_VERSION = 1;

export interface Settings {
  /** What A and D do. */
  sideKeys: 'yaw' | 'roll';
  invertY: boolean;
  /** Multiplier on mouse movement. */
  sensitivity: number;
  labels: boolean;
  /** Orbits drawn in the flight view. */
  orbits: boolean;
  view: 'cockpit' | 'external';
  /** In the cockpit the mouse looks round and the right button steers; or the other way about. */
  mouseSteers: boolean;
  /** Glow round bright things, and softer highlights. */
  effects: boolean;
  /** Pirates and distress calls on the way. */
  pirates: boolean;
  /** People on the radio. */
  radio: boolean;
  sound: boolean;
  /** 0 to 1. */
  volume: number;
  /** A tune while the docking computer flies. */
  music: boolean;
  /** Controllers and joysticks. */
  pad: PadSettings;
}

const defaults = (): Settings =>
  ({ sideKeys: 'yaw', invertY: false, sensitivity: 1, labels: true, orbits: true, view: 'cockpit', mouseSteers: false, effects: true, pirates: true, radio: true,
    sound: true, volume: 0.6, music: true, pad: padSettings(null) });

export const serialize = (state: GameState): string => JSON.stringify({ version: SAVE_VERSION, state });

/** Returns null for anything that is not a usable save. */
export function parse(text: string | null): GameState | null {
  if (!text) return null;
  try {
    const data = JSON.parse(text);
    const s = data?.state;
    if (data?.version !== SAVE_VERSION || !Number.isFinite(s?.time)) return null;
    const p = s.ship?.position, v = s.ship?.velocity, q = s.ship?.attitude;
    if (!p || !v || !q || typeof s.ship.refId !== 'string'
      || ![p.x, p.y, p.z, v.x, v.y, v.z, q.x, q.y, q.z, q.w, s.ship.fuel, s.ship.hull, s.credits ?? 0].every(Number.isFinite)) return null;
    // Defaults fill any field added since the save was written.
    const base = createState(s.time);
    // Ships used to turn round before braking.
    if (s.autopilot?.phase === 'flip') s.autopilot.phase = 'brake';
    const upgrades = s.ship.upgrades && typeof s.ship.upgrades === 'object' && !Array.isArray(s.ship.upgrades) ? s.ship.upgrades : {};
    const missions = { ...base.missions, ...s.missions }, ledger = { ...base.ledger, ...s.ledger };
    return {
      ...base, ...s,
      ship: { ...base.ship, ...s.ship, upgrades },
      ledger,
      guide: { ...base.guide, ...s.guide },
      missions,
      career: { ...careerFrom({ missions, ledger, surveys: s.surveys ?? {} }), ...s.career },
    };
  } catch {
    return null;
  }
}

// Storage can be missing or blocked (private windows, embedded pages); the game still runs.
function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

export const saveGame = (state: GameState): boolean => write(KEY, serialize(state));
export const loadGame = (): GameState | null => parse(read(KEY));

/** Flights put aside by the pilot, besides the one that saves itself. */
export const SLOTS = 3;
const slotKey = (slot: number) => `${KEY}.${slot}`;
export const saveSlot = (slot: number, state: GameState): boolean => write(slotKey(slot), serialize(state));
export const loadSlot = (slot: number): GameState | null => parse(read(slotKey(slot)));

export const saveSettings = (s: Settings): boolean => write(SETTINGS_KEY, JSON.stringify(s));
export function loadSettings(): Settings {
  try {
    const saved = { ...defaults(), ...JSON.parse(read(SETTINGS_KEY) ?? '{}') };
    return { ...saved, volume: Number.isFinite(saved.volume) ? Math.min(1, Math.max(0, saved.volume)) : 0.6, pad: padSettings(saved.pad) };
  } catch {
    return defaults();
  }
}
