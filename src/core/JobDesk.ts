import { held, unload } from '../sim/Inventory';
import { length } from '../sim/math';
import { type ActiveMission, type Mission, MAX_JOBS, berth, nextStop, offersAt, payFor, rankOf } from '../sim/Missions';
import { Desk } from './Desk';

/** The job board, the jobs under way and the pilot's name. */
export class JobDesk extends Desk {
  /** Jobs on the board where the ship is docked. */
  offers(): Mission[] {
    const { state } = this;
    return state.docked ? offersAt(this.system, state.docked, state.time).filter((m) => !state.missions.taken.includes(m.id)) : [];
  }

  /** Why a job cannot be taken, or null when it can. */
  refusal(m: Mission): string | null {
    const { state } = this;
    if (state.reputation < m.standing) return `For ${rankOf(m.standing).toLowerCase()} pilots only`;
    if (state.missions.active.length >= MAX_JOBS) return `${MAX_JOBS} jobs at most`;
    if (berth(m) > this.sim.trade.cargoFree) return `Needs ${berth(m)} t free, you have ${this.sim.trade.cargoFree} t`;
    return null;
  }

  accept(id: string): void {
    const { state } = this;
    const m = this.offers().find((o) => o.id === id);
    if (!m || this.refusal(m)) return;
    state.missions.taken = [...state.missions.taken, id].slice(-80);
    state.missions.active.push({ ...m, reward: payFor(m, state.reputation), accepted: state.time, deadline: state.time + m.allowance, progress: 0 });
    state.missions.active.sort((a, b) => a.deadline - b.deadline);
    state.guide.job = true;
    if (m.kind !== 'collection') this.sim.goTo(nextStop(m));
    this.say('Job accepted', 'good');
    this.sim.radio.job(state.missions.active.find((a) => a.id === id)!, 'taken');
  }

  abandon(id: string): void {
    const m = this.state.missions.active.find((j) => j.id === id);
    if (m) this.end(m, false, 'given up');
  }

  /** Hand over goods that a station asked for. */
  handOver(id: string): void {
    const { state } = this;
    const m = state.missions.active.find((j) => j.id === id);
    if (!m || m.kind !== 'collection' || state.docked !== m.to || held(state.cargo, m.good!) < m.tonnes) return;
    unload(state.cargo, m.good!, m.tonnes);
    this.end(m, true);
  }

  end(m: ActiveMission, success: boolean, why = 'failed'): void {
    const { state } = this;
    const { missions } = state;
    missions.active = missions.active.filter((j) => j !== m);
    missions.record = [{ kind: m.kind, from: m.from, to: m.to, reward: success ? m.reward : 0, time: state.time, success }, ...missions.record].slice(0, 20);
    state.reputation = Math.min(100, Math.max(0, state.reputation + (success ? m.honour : -4)));
    this.sim.radio.job(m, success ? 'done' : 'failed');
    if (!success) return this.say(`Job for ${this.system.get(m.from).name} ${why}`, 'warn');
    missions.completed++;
    state.career.wages += m.reward;
    state.credits += m.reward;
    state.guide.jobDone = true;
    this.say(`Job done for ${this.system.get(m.from).name}: ${m.reward.toLocaleString('en-GB')} cr`, 'good');
  }

  /** Jobs that end by docking at their destination. */
  settle(stationId: string): void {
    for (const m of [...this.state.missions.active]) {
      if (m.to === stationId && m.kind !== 'race' && m.kind !== 'collection' && m.kind !== 'escort' && m.progress >= m.stops.length) this.end(m, true);
    }
  }

  watch(): void {
    const { state } = this;
    for (const m of [...state.missions.active]) {
      if (state.time > m.deadline) { this.end(m, false, 'ran out of time'); continue; }
      if (m.kind !== 'race' || m.stops[m.progress] !== state.ship.refId) continue;
      const body = this.system.get(state.ship.refId);
      if (!body.isNear(length(state.ship.position))) continue;
      m.progress++;
      if (m.progress === m.stops.length) this.end(m, true);
      else this.say(`${body.name} passed. Next: ${this.system.get(m.stops[m.progress]).name}`, 'good');
    }
  }
}
