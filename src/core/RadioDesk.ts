import { COMMODITIES, banned, commodity } from '../data/commodities';
import { POWERS } from '../data/catalogue';
import { ALIENS, ALIEN_SHARE, FACES, LINES, type Role, SURNAMES, type Topic } from '../data/voices';
import { listing } from '../sim/Economy';
import { length } from '../sim/math';
import type { ActiveMission } from '../sim/Missions';
import { hash, pick } from '../sim/random';
import { HOME, starOf } from '../sim/Sector';
import { specOf } from '../sim/Spacecraft';
import type { Craft } from '../sim/Traffic';
import { Desk } from './Desk';

/** Somebody on the radio: a name, where they speak from, and which picture they have. */
export interface Speaker { name: string; post: string; role: Role; face: string; alien?: boolean }
interface Line { from: Speaker; text: string }
export interface Reply {
  text: string;
  /** Does it, and returns what the other side says to that. */
  run: () => { lines: Line[]; replies?: Reply[] } | null;
  /** An answer that has become pointless is no longer offered. */
  open?: () => boolean;
}
/** How much a call matters: chatter gives way to anything, and danger cuts in on everything else. */
export enum Weight { Chatter, Routine, News, Danger }
interface Call { lines: Line[]; replies: Reply[]; weight: Weight; about: string | null; waited: number }

/** Letters shown a second, and how long a finished line stays: some seconds, and more for each letter. */
const PACE = 42, STAY = 1.5, READ = 0.042;
/** How long an answer is waited for. */
const PATIENCE = 14;
/** The pilot's own words stay this long before the other side speaks. */
const SAID = 1.3;
/** Calls that waited longer than this are out of date. */
const STALE = 25;
const HEARING = 200;
const cr = (n: number): string => Math.round(n).toLocaleString('en-GB');
const spell = (seconds: number): string => { const h = Math.max(1, Math.round(seconds / 3600)), d = Math.round(h / 24); return h < 48 ? `${h} hour${h > 1 ? 's' : ''}` : `${d} days`; };
const small = (good: string): string => commodity(good).name.toLowerCase();

/**
 * The radio: who calls the pilot, what they say, and what the pilot answers. It hears of things from the other
 * desks. Nothing here is saved, and only answers have any effect on the flight. Its clock is that of the cabin, not of the game.
 */
export class RadioDesk extends Desk {
  /** The pilot can switch the radio off. */
  on = true;
  /** For the sounds: a channel opened, or closed. */
  cues: ('open' | 'close')[] = [];
  private call: Call | null = null;
  private waiting: Call[] = [];
  private line = 0;
  /** Seconds that this line has lasted. */
  private age = 0;
  private said = '';
  private calm = 0;
  private rolls = 0;
  private lastTold = '';
  private told = '';
  private nextChat = 40;

  // --- For the screen ----------------------------------------------------------

  /** What is on the screen now, or null while it is quiet. */
  get now(): { from: Speaker; text: string; talking: boolean; mine: boolean; replies: string[]; patience: number } | null {
    const { call } = this;
    if (!call) return null;
    const { from, text } = call.lines[this.line];
    if (this.said) return { from, text: this.said, talking: false, mine: true, replies: [], patience: 0 };
    const shown = Math.max(0, Math.floor(this.age * PACE)), done = shown >= text.length, replies = done && this.line === call.lines.length - 1 ? this.answers : [];
    return { from, text: done ? text : text.slice(0, shown), talking: !done && this.age >= 0, mine: false, replies: replies.map((r) => r.text), patience: replies.length ? Math.max(0, 1 - (this.age - text.length / PACE) / PATIENCE) : 0 };
  }
  private get answers(): Reply[] { return this.call?.replies.filter((r) => !r.open || r.open()) ?? []; }
  /** Seconds into this line; below 0 while the channel opens. */
  get beat(): number { return this.age; }
  get busy(): boolean { return !!this.call || this.waiting.length > 0; }

  // --- Calls -------------------------------------------------------------------

  private put(lines: Line[], weight: Weight, { replies = [], about = null, over = false }: { replies?: Reply[]; about?: string | null; /** Takes the place of what is said now. */ over?: boolean } = {}): void {
    if (!this.on || !lines.length) return;
    const next: Call = { lines, replies, weight, about, waited: 0 };
    if (!this.call || over) return this.start(next);
    if (weight === Weight.Chatter) return;
    if (weight > this.call.weight && (weight >= Weight.News || this.call.weight === Weight.Chatter)) {
      this.waiting = this.waiting.filter((c) => c.weight >= weight);
      return this.start(next);
    }
    this.waiting.push(next);
    this.waiting.sort((a, b) => b.weight - a.weight);
    this.waiting.length = Math.min(this.waiting.length, 3);
  }

  private start(call: Call): void {
    Object.assign(this, { call, line: 0, age: -0.45, said: '', calm: 0 });
    this.cues.push('open');
  }

  private finish(): void {
    if (this.call) this.cues.push('close');
    this.call = null;
    this.said = '';
    const next = this.waiting.shift();
    if (next) this.start(next);
  }

  clear(): void { Object.assign(this, { call: null, waiting: [], said: '', cues: [], calm: 0, nextChat: 40 }); }

  /** Somebody can no longer speak: gone, or shot down. */
  cut(craftId: string): void {
    this.waiting = this.waiting.filter((c) => c.about !== craftId);
    if (this.call?.about === craftId) this.finish();
  }

  /** On to the next line, or the end of the call. */
  skip(): void {
    const { call } = this;
    if (!call) return;
    if (this.said) { this.age = SAID; return; }
    const { text } = call.lines[this.line];
    if (this.age * PACE < text.length) { this.age = text.length / PACE; return; }
    if (this.line < call.lines.length - 1) { this.line++; this.age = 0; } else this.finish();
  }

  /** Give one of the answers on the screen. Returns whether there was one. */
  answer(i: number): boolean {
    const { call } = this, choice = this.now?.replies.length ? this.answers[i] : undefined;
    if (!call || !choice) return false;
    const spoken = call.lines[this.line], back = choice.run();
    // What was done may have started another call, which then answers the pilot.
    const next = this.call ?? call;
    if (next === call) { call.lines = back?.lines ?? []; call.replies = back?.replies ?? []; }
    next.lines = [spoken, ...next.lines];
    Object.assign(this, { call: next, said: choice.text, age: 0, line: 0 });
    return true;
  }

  /** One tick of cabin time. */
  step(dt: number): void {
    if (!this.on) { if (this.busy) this.clear(); return; }
    for (const c of this.waiting) c.waited += dt;
    this.waiting = this.waiting.filter((c) => c.waited < (c.weight >= Weight.News ? STALE * 3 : STALE));
    const { call } = this;
    if (!call) { this.calm += dt; this.chatter(); return; }
    this.age += dt;
    if (this.said) {
      if (this.age < SAID) return;
      this.said = '';
      this.age = 0;
      if (this.line < call.lines.length - 1) this.line++; else this.finish();
      return;
    }
    const { text } = call.lines[this.line], last = this.line === call.lines.length - 1;
    const stay = last && this.answers.length ? PATIENCE : STAY + text.length * READ;
    if (this.age < text.length / PACE + stay) return;
    if (last) this.finish(); else { this.line++; this.age = 0; }
  }

  // --- Who speaks, and their words ---------------------------------------------

  private get ship(): string { return specOf(this.state.ship).name.split(' ').pop()!; }

  /** `star` is where they live. */
  private speaker(role: Role, seed: string, post: string, star = this.system.id): Speaker {
    const aliens = star === HOME ? undefined : ALIENS[role];
    if (aliens && hash(`${seed}.kind`) < ALIEN_SHARE) {
      const { face, names } = pick(aliens, `${seed}.face`);
      return { role, post, name: pick(names, `${seed}.name`), face, alien: true };
    }
    return { role, post, name: pick(SURNAMES[role], `${seed}.name`), face: pick(FACES[role], `${seed}.face`) };
  }
  /** The same people work at a place every time. */
  private at(place: string, role: Role = 'tower'): Speaker {
    const { name } = this.system.get(place);
    return this.speaker(role, `${place}.${role}`, role === 'tower' ? `${name} control` : name);
  }
  private aboard(c: Craft): Speaker {
    const role: Role = c.kind === 'pirate' ? 'pirate' : c.kind === 'patrol' ? 'police' : hash(`${c.id}.trade`) < 0.7 ? 'pilot' : 'docker';
    return this.speaker(role, c.id, c.name);
  }

  /** One way to say something, not the same twice running. */
  private words(topic: Topic, facts: Record<string, string | number> = {}): string[] {
    const ways: readonly (readonly string[])[] = LINES[topic];
    let i = Math.floor(hash(`radio${this.rolls++}.${Math.floor(this.state.time)}`) * ways.length);
    if (ways.length > 1 && `${topic}${i}` === this.lastTold) i = (i + 1) % ways.length;
    this.lastTold = `${topic}${i}`;
    const all: Record<string, string | number> = { ship: this.ship, ...facts };
    return ways[i].map((line) => {
      const text = line.replace(/\{(\w+)\}/g, (_, k: string) => String(all[k] ?? '...'));
      return text.replace(/(^|[.!?] )([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
    });
  }
  private tell(from: Speaker, topic: Topic, facts: Record<string, string | number> = {}): Line[] { return this.words(topic, facts).map((text) => ({ from, text })); }

  // --- What is true about prices --------------------------------------------------

  private get places(): string[] { return this.system.stations.map((s) => s.body.id); }

  /** The good that is cheapest at a place against its usual price, and the one that is dearest. */
  private prices(place: string): { cheap: string; dear: string; price: string } {
    const { state } = this, all = COMMODITIES.filter((c) => !banned(c.id, place)).map((c) => listing(state.market, place, c.id, state.time)).sort((a, b) => a.level - b.level);
    const cheap = all.find((l) => l.stock > 0) ?? all[0], dear = all[all.length - 1];
    return { cheap: small(cheap.id), dear: small(dear.id), price: cr(dear.sell) };
  }

  /** A trade that pays, somewhere in this system. */
  private tip(): { good: string; place: string; to: string; price: string; source: string; cost: string } | null {
    const { state, places } = this, found = [];
    for (const { id } of COMMODITIES) {
      const lists = places.filter((p) => !banned(id, p)).map((p) => ({ p, l: listing(state.market, p, id, state.time) }));
      const from = lists.filter(({ l }) => l.stock > 0).sort((a, b) => a.l.buy - b.l.buy)[0], to = [...lists].sort((a, b) => b.l.sell - a.l.sell)[0];
      if (from && to && to.l.sell > from.l.buy * 1.15) found.push({ good: small(id), place: this.system.get(to.p).name, to: to.p, price: cr(to.l.sell), source: this.system.get(from.p).name, cost: cr(from.l.buy) });
    }
    return found.length ? pick(found, `tip${this.rolls++}.${Math.floor(state.time / 3600)}`) : null;
  }

  private voyage(c: Craft): Record<string, string> {
    const name = (id: string | null) => (id && this.system.has(id) ? this.system.get(id).name : 'the next port');
    return { other: c.name, from: name(c.from), to: name(c.to), load: c.cargo ? small(c.cargo.good) : 'empty crates' };
  }

  // --- Chatter --------------------------------------------------------------------

  /** Now and then somebody nearby talks, when nothing else goes on. */
  private chatter(): void {
    const { state, sim } = this, { fleet } = sim;
    if (this.calm < this.nextChat || state.docked || state.landed || state.jump || fleet.hostiles.length || fleet.demand || fleet.inspected) return;
    this.calm = 0;
    this.nextChat = 45 + 70 * hash(`chat${this.rolls++}`);
    const trader = fleet.all.filter((c) => c.kind === 'trader' && c.mood === 'lane').sort((a, b) => fleet.gap(a) - fleet.gap(b))[0];
    if (trader && fleet.gap(trader) < 40 && state.warp.effective <= 10) {
      const place = trader.id.split('.')[1], who = this.aboard(trader), facts = this.voyage(trader);
      if (hash(`who${this.rolls++}`) < 0.35 || !this.system.has(place)) return this.put(this.tell(who, who.alien ? 'passingAlien' : 'passing', facts), Weight.Chatter, { about: trader.id });
      const tower = this.at(place), lines = this.words('overheard', { ...facts, place: this.system.get(place).name });
      return this.put(lines.map((l) => { const [role, ...text] = l.split(':'), spoken = text.join(':'); return { from: role.toLowerCase() === 'tower' ? tower : who, text: spoken }; }), Weight.Chatter, { about: trader.id });
    }
    if (!state.autopilot || !this.places.length) return;
    const office = this.speaker('officer', `${this.system.id}.news`, `${this.system.star.name} traffic`), t = this.tip();
    if (this.system.star.danger >= 1 && hash(`news${this.rolls++}`) < 0.25) return this.put(this.tell(office, 'bulletinDanger'), Weight.Chatter);
    if (t) this.put(this.tell(office, 'bulletin', t), Weight.Chatter);
  }

  // --- The pilot calls ---------------------------------------------------------------

  /** Call the ship that was picked, or the nearest station. */
  hail(): void {
    const { state, sim } = this, { fleet } = sim, c = fleet.contact;
    if (!this.on) return this.say('The radio is off. Switch it on in the settings (H).', 'warn');
    if (this.call && this.call.weight >= Weight.News) return;
    const quiet = () => this.say('No answer', 'info');
    this.call = null;
    if (c) {
      if (c.kind === 'pod' || c.kind === 'wreck' || fleet.gap(c) > HEARING) return quiet();
      const who = this.aboard(c), facts = this.voyage(c), more = { about: c.id };
      if (c.kind === 'pirate') return this.put(this.tell(who, c.mood === 'flee' ? 'flees' : 'taunt', facts), Weight.Routine, more);
      if (c.kind === 'patrol') {
        if (fleet.isHostile(c)) return this.put(this.tell(who, 'wanted', facts), Weight.Routine, more);
        return this.put(this.tell(who, 'police', facts), Weight.Routine, { ...more, replies: [
          { text: 'Any trouble about?', run: () => ({ lines: this.tell(who, state.law.fine ? 'policeFine' : this.system.star.danger > 1 ? 'policeRough' : 'policeCalm', { fine: cr(state.law.fine) }) }) },
          { text: 'All well. Thank you.', run: () => ({ lines: this.tell(who, 'farewell', facts) }) },
        ] });
      }
      if (c.mood === 'adrift') return this.put(this.tell(who, state.craft.some((o) => o.prey === c.id) ? 'attacked' : 'dry', facts), Weight.Routine, more);
      return this.put(this.tell(who, 'hail', facts), Weight.Routine, { ...more, replies: this.smallTalk(who, facts) });
    }
    const near = this.near;
    if (!near || state.jump) return quiet();
    const who = this.at(near), facts = { place: this.system.get(near).name, ...this.prices(near) };
    this.put(this.tell(who, 'tower', facts), Weight.Routine, { replies: [
      { text: 'What sells here?', run: () => ({ lines: this.tell(who, 'towerSells', facts) }) },
      { text: 'Any news?', run: () => this.news(who, facts) },
    ] });
  }

  private smallTalk(who: Speaker, facts: Record<string, string>): Reply[] {
    return [{ text: 'What sells well?', run: () => this.news(who, facts) }, { text: 'Just saying hello.', run: () => ({ lines: this.tell(who, 'farewell', facts) }) }];
  }

  /** A tip, with the course for it if the pilot wants. */
  private news(who: Speaker, facts: Record<string, string>): { lines: Line[]; replies?: Reply[] } {
    const t = this.tip();
    if (!t) return { lines: this.tell(who, 'farewell', { to: 'the next port', ...facts }) };
    return { lines: this.tell(who, 'tip', t), replies: [
      { text: `Go to ${t.place}`, open: () => !this.state.docking && !this.state.autopilot, run: () => { this.sim.setTarget(t.to); return null; } },
      { text: 'Good to know.', run: () => null },
    ] };
  }

  /** The place that hears a call: the one where the ship is, or the nearest in range. */
  private get near(): string | null {
    const { state, system } = this;
    if (state.docked) return state.docked;
    if (state.ship.refId && system.get(state.ship.refId).kind === 'station' && length(state.ship.position) < HEARING) return state.ship.refId;
    const { portInRange } = this.sim;
    if (portInRange) return portInRange;
    // Any station of the world that the ship is at will do.
    return this.places.find((p) => system.get(p).parent!.id === state.ship.refId) ?? null;
  }

  // --- What the other desks report --------------------------------------------------------

  /** A new pilot takes the seat. */
  welcome(): void { this.put(this.tell(this.speaker('officer', 'licence', 'Pilots\' office'), 'welcome'), Weight.Routine); }

  station(place: string, topic: 'cleared' | 'computer' | 'fast' | 'lapsed' | 'launched'): void {
    // The computer taking over after a clearance is not worth a second call.
    if (topic === 'computer' && this.told === place) return;
    this.told = topic === 'cleared' || topic === 'computer' ? place : '';
    const body = this.system.get(place);
    this.put(this.tell(this.at(place), topic, { place: body.name, dock: body.kind === 'port' ? 'land' : 'dock' }), Weight.Routine);
  }

  docked(place: string, byHand: boolean): void {
    this.told = '';
    const who = this.at(place, 'docker');
    this.put(this.tell(who, byHand ? 'byHand' : who.alien ? 'dockedAlien' : 'docked', { place: this.system.get(place).name, ...this.prices(place) }), Weight.Routine);
  }

  /** Something that a ship has to say, by what happened to it. */
  craft(c: Craft, topic: Topic, facts: Record<string, string | number> = {}, weight = Weight.News): void {
    this.put(this.tell(this.aboard(c), topic, { ...this.voyage(c), ...facts }), weight, { about: c.id });
  }

  /** Pirates name their price. The pilot can pay, bluff, or refuse by flying on. */
  demand(c: Craft, tonnes: number): void {
    const { fleet } = this.sim, who = this.aboard(c), open = () => !!fleet.demand;
    this.put(this.tell(who, 'demand', { tonnes }), Weight.Danger, { about: c.id, replies: [
      { text: `Drop ${tonnes} t of cargo`, open, run: () => { fleet.hail(); return null; } },
      { text: 'The police are behind me', open, run: () => { fleet.bluff(); return null; } },
    ] });
  }

  /** How that ended. */
  settled(c: Craft | undefined, topic: 'paid' | 'bluffed' | 'called' | 'refused' | 'timeUp'): void { if (c) this.put(this.tell(this.aboard(c), topic), Weight.Danger, { about: c.id, over: true }); }

  job(m: ActiveMission, what: 'taken' | 'done' | 'failed'): void {
    const { system } = this, office = m.kind === 'bounty' || m.kind === 'escort' || m.kind === 'rescue' || m.kind === 'survey';
    const people = m.kind === 'passengers' || m.kind === 'race', role: Role = office ? 'officer' : people ? 'pilot' : 'docker';
    const who = this.speaker(role, `${m.id}.client`, people ? (m.kind === 'race' ? 'A rival' : 'Your passenger') : system.get(m.from).name, starOf(m.from));
    const goal = system.get(m.stops[0] ?? m.to).name, facts = { to: goal, tonnes: m.tonnes, good: m.good ? small(m.good) : '', quarry: m.quarry?.name ?? '', pay: cr(m.reward), time: spell(m.allowance) };
    if (what === 'failed') return this.put(this.tell(who, 'jobLate', facts), Weight.Routine);
    if (what === 'done') {
      // Whoever took delivery at the other end speaks, not the one who gave the job.
      const there = people ? who : this.speaker(role, `${m.id}.${m.to}.end`, system.get(m.kind === 'bounty' || m.kind === 'survey' ? m.from : m.to).name);
      const thanks = m.kind === 'survey' ? 'jobDoneSurvey' : m.kind === 'race' ? 'jobDoneRace' : m.kind === 'passengers' ? 'jobDonePeople' : office || m.kind === 'emergency' ? 'jobDoneHard' : 'jobDone';
      return this.put(this.tell(there, thanks, facts), Weight.News);
    }
    const topic = { delivery: 'jobFreight', emergency: 'jobUrgent', collection: 'jobGoods', passengers: 'jobPeople', survey: 'jobSurvey', race: 'jobRace', bounty: 'jobBounty', escort: 'jobEscort', rescue: 'jobRescue' } as const;
    this.put(this.tell(who, topic[m.kind], facts), Weight.News);
  }

  /** Out of a jump. Empty systems stay silent. */
  arrived(wrong: boolean): void {
    const { star, stations } = this.system;
    if (!star.people || !stations.length) return;
    this.put(this.tell(this.speaker('officer', `${star.id}.news`, `${star.name} traffic`), wrong ? 'misjump' : 'arrived', { star: star.name, power: POWERS[star.power].name, place: stations[0].body.name }), Weight.Routine);
  }

  tanker(): void { this.put(this.tell(this.speaker('docker', `tanker${this.state.career.jumps}`, 'Tanker'), 'tanker'), Weight.News); }
}
