import { SURVEYS } from '../data/surveys';
import { TICK } from '../sim/constants';
import { dot, length, normalize, scale } from '../sim/math';
import { noseOf, specOf } from '../sim/Spacecraft';
import { Desk } from './Desk';

/** Scanning worlds and selling the data. */
export class SurveyDesk extends Desk {
  /** The body in scanning range, if any. */
  get inRange(): string | null {
    const { ship } = this.state;
    const body = this.system.get(ship.refId);
    if (!SURVEYS[body.id] || this.sim.berth) return null;
    return length(ship.position) <= body.standoff * 1.5 * specOf(ship).scanRange ? body.id : null;
  }

  /** Whether a scan would bring anything new: data to sell, or a job's results. */
  wants(id: string): boolean {
    return !this.state.surveys[id] || this.state.missions.active.some((m) => m.kind === 'survey' && m.progress === 0 && m.stops[0] === id);
  }

  toggle(): void {
    const { state } = this;
    if (state.scan) { state.scan = null; return this.say('Scan stopped'); }
    if (this.sim.fleet.contact) return this.sim.fleet.read();
    if (state.rock) return this.sim.miner.assay();
    const id = this.inRange;
    if (!id) return this.say('Nothing in scanning range. Fly to a planet or moon first.', 'warn');
    const { name } = this.system.get(id);
    if (!this.wants(id)) return this.say(`${name} is already in your survey log`);
    if (!this.facing) return this.say(`Point the nose at ${name} to scan it`, 'warn');
    state.scan = { bodyId: id, progress: 0 };
    this.say(`Scanning ${name}. Keep the nose on it.`);
  }

  /** Whether the nose is within 30 degrees of the reference body. */
  private get facing(): boolean {
    const { ship } = this.state;
    return dot(noseOf(ship), normalize(scale(ship.position, -1))) > 0.86;
  }

  step(): void {
    const { state } = this;
    const { scan } = state;
    if (!scan) return;
    if (this.sim.fleet.reading()) return;
    if (!this.system.has(scan.bodyId)) return this.sim.miner.readRock();
    const { name } = this.system.get(scan.bodyId);
    if (this.inRange !== scan.bodyId || !this.facing) {
      state.scan = null;
      return this.say(`Scan of ${name} lost: ${this.inRange === scan.bodyId ? 'the nose turned away' : 'out of range'}`, 'warn');
    }
    scan.progress += TICK / specOf(state.ship).scanTime;
    if (scan.progress < 1) return;
    state.scan = null;
    state.guide.scanned = true;
    const isNew = !state.surveys[scan.bodyId];
    if (isNew) state.surveys[scan.bodyId] = { time: state.time, value: Math.round(SURVEYS[scan.bodyId].value * specOf(state.ship).scanValue), sold: false };
    this.say(`${name} scanned. ${isNew ? SURVEYS[scan.bodyId].finding : ''}`.trim(), 'good');
    for (const m of state.missions.active) {
      if (m.kind === 'survey' && m.stops[m.progress] === scan.bodyId) {
        m.progress++;
        this.say(`Survey complete. Take the results to ${this.system.get(m.to).name}.`, 'good');
      }
    }
  }

  /** Credits that unsold survey data would bring. */
  get worth(): number {
    return Object.values(this.state.surveys).reduce((sum, s) => sum + (s.sold ? 0 : s.value), 0);
  }

  sell(): void {
    const { state } = this;
    const value = this.worth;
    if (!state.docked || !value) return;
    for (const s of Object.values(state.surveys)) s.sold = true;
    state.credits += value;
    state.career.data += value;
    this.say(`Survey data sold for ${value.toLocaleString('en-GB')} cr`, 'good');
  }
}
