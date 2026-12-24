import type { Simulation } from './Simulation';
import type { GameEvent, GameState } from './GameState';
import type { SolarSystem } from '../sim/SolarSystem';

/** One part of the game's rules. It changes the state that the simulation owns, and nothing else does. */
export abstract class Desk {
  constructor(protected readonly sim: Simulation) {}
  protected get state(): GameState { return this.sim.state; }
  protected get system(): SolarSystem { return this.sim.system; }
  protected say(text: string, level: GameEvent['level'] = 'info'): void { this.sim.say(text, level); }
}
