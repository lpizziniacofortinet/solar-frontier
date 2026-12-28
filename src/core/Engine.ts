import { Simulation } from './Simulation';
import { type Settings, loadGame, loadSettings, loadSlot, parse, saveGame, saveSettings, saveSlot, serialize } from './SaveSystem';
import { type GameState, neutralControls } from './GameState';
import { Sound } from '../audio/Sound';
import { type Scene, cuesBetween, sceneOf } from '../audio/cues';
import { rocksRound } from '../sim/Asteroids';
import { TICK } from '../sim/constants';
import { dot, length, normalize, sub } from '../sim/math';
import { route } from '../sim/Navigation';
import { noseOf } from '../sim/Spacecraft';
import type { Craft } from '../sim/Traffic';
import { Renderer } from '../render/Renderer';
import type { Hit } from '../cockpit/Cockpit';
import { CockpitHUD } from '../cockpit/CockpitHUD';
import { PAGES, type PageName } from '../cockpit/ConsolePages';
import { el } from '../ui/format';
import type { Press } from '../ui/Gamepad';
import { FrameMeter } from '../ui/FrameMeter';
import { Input } from '../ui/Input';
import { Menu } from '../ui/Menu';

/** What the pilot is busy with: flying, the lower console, or the title page. */
type Panel = 'none' | 'console' | 'menu';

const AUTOSAVE_SECONDS = 10;
/** Pixels of looking round a second with the stick of a controller held over. */
const PAD_LOOK = 700;
/** Rocks further off than this are not picked out, km. */
const ROCK_SIGHT = 170;
/** Drop simulated time instead of spiralling when the machine cannot keep up. */
const MAX_TICKS_PER_FRAME = 6;

/** Keys that work a switch, and so click. */
const KEYS = new Set(['Tab', 'Enter', ...[...'MKIYUCVFRGPJZXTOLB'].map((k) => `Key${k}`), 'Period', 'Comma', 'Digit8', 'Digit9', 'Digit0', 'BracketLeft', 'BracketRight']);
const PAGE_KEYS = /^(Digit[1-7]|Enter|Escape|Arrow\w+|Key[BN])$/;

/** Connects simulation, renderer and interface, and runs the main loop. */
export class Engine {
  readonly sim: Simulation;
  private readonly settings: Settings = loadSettings();
  private readonly input: Input;
  readonly sound: Sound;
  private heard: Scene | null = null;
  private readonly hud: CockpitHUD;
  /** What the pointer, or the middle of the view, is on. */
  private over: Hit | null = null;
  private pressed: Hit | null = null;
  private pointer = { x: -1, y: -1 };
  private wasDocked: string | null = null;
  private readonly menu: Menu;
  private readonly meter: FrameMeter;
  private panel: Panel = 'menu';
  private started = false;
  private mapSeen = false;
  private relock = false;
  private last = 0;
  private accumulator = 0;
  private sinceSave = 0;
  private warnedSave = false;

  static async create(canvas: HTMLCanvasElement, ui: HTMLElement, textureWidth: number, progress: (p: number, name: string) => void): Promise<Engine> {
    const saved = loadGame();
    const sim = new Simulation(saved ?? undefined);
    const renderer = await Renderer.create(canvas, sim.system, textureWidth, progress);
    return new Engine(canvas, ui, sim, renderer, saved !== null);
  }

  private constructor(private readonly canvas: HTMLCanvasElement, ui: HTMLElement, sim: Simulation, readonly renderer: Renderer, hasSave: boolean) {
    this.sim = sim;
    renderer.showOrbits = this.settings.orbits;
    sim.fleet.pirates = this.settings.pirates;
    this.input = new Input(canvas, this.settings);
    this.sound = new Sound(this.settings);
    this.input.pad.onPress = (press) => this.onPad(press);
    const spoken = el('div', 'spoken', '', ui);
    spoken.setAttribute('role', 'status');
    this.hud = new CockpitHUD(renderer.cockpit.displays, sim, {
      open: (page) => this.openPage(page), close: () => this.open('none'), menu: () => this.open('menu'), dock: () => this.dockKey(),
      view: () => this.look(renderer.rig.mode === 'cockpit' ? 'external' : 'cockpit'), target: () => this.targetAhead(),
    }, {
      map: renderer.map, close: () => this.open('none'), go: (page) => { if (this.hud.console.page !== page) this.openPage(page); },
      launch: () => { sim.dockOrLaunch(); this.open('none'); },
    }, spoken, renderer.cockpit.radio);
    this.meter = new FrameMeter(ui);
    if (!hasSave) sim.radio.welcome();
    if (sim.state.guide.sold && sim.state.guide.upgraded) this.hud.hideGuide();
    this.menu = new Menu(ui, this.settings, hasSave, {
      play: () => { this.started = true; if (sim.state.docked) this.openPage('trade'); else this.open('none'); this.wasDocked = sim.state.docked; },
      restart: () => { this.restart(); },
      sound: () => { this.sound.apply(); if (this.settings.sound) this.sound.click(); },
      saveSlot: (slot) => saveSlot(slot, sim.state), loadSlot: (slot) => { const saved = loadSlot(slot); return !!saved && this.resume(saved); },
      text: () => serialize(sim.state), loadText: (text) => { const saved = parse(text); return !!saved && this.resume(saved); },
    }, sim.system, this.input.pad);
    this.input.onLook = (dx, dy) => {
      if (renderer.rig.mode === 'cockpit') renderer.rig.head.look(dx, dy, this.settings.sensitivity); else renderer.rig.orbit(dx, dy);
    };
    this.input.onZoom = (steps, x, y) => {
      const wheel = renderer.pick(x, y)?.spot.wheel;
      if (wheel) wheel(steps); else if (this.panel === 'none') renderer.rig.zoomBy(steps);
    };
    this.input.onPoint = (x, y) => { this.pointer = { x, y }; };
    this.input.onPress = (x, y) => this.press(x, y);
    this.input.onDrag = (dx, dy) => {
      // A pixel of the view is a little more than a unit of the console.
      this.pressed?.spot.drag?.(dx, dy);
    };
    window.addEventListener('resize', () => renderer.resize());
    window.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => { this.sound.sleep(document.hidden); if (document.hidden) this.save(); });
    // Browsers allow sound only from a press.
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => this.sound.wake());
    window.addEventListener('pagehide', () => this.save());
    this.open('menu');
  }

  run(): void {
    this.last = performance.now();
    const frame = (now: number) => {
      requestAnimationFrame(frame);
      this.advance(Math.max(0, (now - this.last) / 1000), now / 1000);
      this.last = now;
    };
    requestAnimationFrame(frame);
  }

  /** One displayed frame: fixed ticks for the elapsed time, then an interpolated picture. */
  advance(elapsed: number, seconds: number): void {
    const { sim, renderer } = this;
    const dt = Math.min(elapsed, 0.1);
    this.input.pad.armed = this.panel === 'none' && sim.fleet.lasers.length > 0 && sim.fleet.hostiles.length > 0;
    sim.fleet.pirates = this.settings.pirates;
    sim.radio.on = this.settings.radio;
    this.input.pad.poll();
    const { lookX, lookY } = this.input.pad.motion;
    // Close to a berth the second stick slides the ship instead.
    const close = !!sim.closeIn || (!!sim.state.docking && sim.state.docking.phase !== 'launch');
    if (!close && (lookX || lookY) && this.panel === 'none') this.input.onLook(lookX * PAD_LOOK * dt, lookY * PAD_LOOK * dt);
    sim.mapOpen = this.panel === 'console' && this.hud.console.page === 'map';
    sim.drive.ready = renderer.ready;
    // A save from another star waits until its worlds are painted.
    if (this.panel !== 'menu' && (renderer.ready || sim.state.jump)) {
      sim.input = this.panel === 'none' ? this.input.read(dt, close) : neutralControls();
      this.accumulator += dt;
      let ticks = 0;
      while (this.accumulator >= TICK && ticks < MAX_TICKS_PER_FRAME) {
        sim.tick();
        this.accumulator -= TICK;
        ticks++;
      }
      if (ticks === MAX_TICKS_PER_FRAME) this.accumulator = 0;
      this.sinceSave += dt;
      if (this.sinceSave > AUTOSAVE_SECONDS) this.save();
      this.followDocking();
    }

    const snapshot = sim.snapshot(this.accumulator / TICK);
    const { console: lower } = this.hud, inConsole = this.panel === 'console', { rig } = renderer;
    const onMap = inConsole && lower.page === 'map';
    // The console is in the cabin, so the pilot takes the seat to use it.
    rig.mode = this.panel === 'menu' && !this.started ? 'external' : inConsole ? 'cockpit' : this.settings.view;
    rig.head.leaning = inConsole;
    this.input.steers = rig.mode === 'external' || this.settings.mouseSteers;
    const events = sim.events.splice(0);
    for (const event of events) this.hud.notify(event);
    this.listen(rig.mode === 'cockpit', events.some((e) => e.level === 'warn'), dt);
    const { stick, steering, locked } = this.input;
    this.hud.update(snapshot, dt, { consoleOpen: inConsole, steering: steering || locked, external: rig.mode === 'external' });
    renderer.effects = this.settings.effects;
    renderer.graphics = this.settings.graphics;
    renderer.draw(sim.state, sim.air, { approach: sim.approach, rock: sim.state.rock ? sim.miner.fix : null, fleet: sim.fleet, drive: sim.drive }, snapshot, seconds, dt, {
      labels: this.settings.labels, stick: steering || stick.x || stick.y ? stick : null,
      map: onMap, route: onMap ? route(sim.state, sim.system, snapshot.eph) : [],
      band: this.panel === 'none', menu: this.panel === 'menu', radio: !!sim.radio.now, aiming: locked && rig.mode === 'cockpit', over: !!this.over,
    });
    this.meter.update(this.settings.meter, elapsed, () => renderer.cost);
    this.point();
  }

  /** Let what happened since the last frame be heard. */
  private listen(inside: boolean, warned: boolean, dt: number): void {
    const { sound, sim } = this, paused = this.panel === 'menu';
    const scene = sceneOf(sim);
    if (this.heard && !paused) {
      const place = sim.state.docked, cues = cuesBetween(this.heard, scene, !!place && sim.system.get(place).kind === 'station');
      for (const cue of cues) sound.play(cue);
      if (warned && !cues.some((c) => typeof c !== 'string' || c === 'lowFuel' || c === 'empty')) sound.alert();
    }
    for (const cue of new Set(sim.fleet.cues.splice(0))) if (!paused) sound.play(cue);
    for (const cue of sim.radio.cues.splice(0)) if (!paused) sound.squelch(cue === 'open');
    const now = sim.radio.now;
    if (now?.talking && sim.radio.beat > 0 && !paused) sound.speak(now.from.face);
    this.heard = paused ? null : scene;
    sound.update(scene, inside, paused, dt);
  }

  /** Light up what the pointer is on. */
  private point(): void {
    const { renderer, input } = this;
    const hit = this.panel === 'menu' ? null : input.locked
      ? (input.steers ? null : renderer.pick(renderer.width / 2, renderer.height / 2)) : renderer.pick(this.pointer.x, this.pointer.y);
    const usable = hit && this.reachable(hit) && (hit.spot.run || hit.spot.drag) ? hit : null;
    if (usable?.spot.id !== this.over?.spot.id || usable?.display !== this.over?.display) {
      if (this.over) this.over.display.hover = null;
      if (usable) usable.display.hover = usable.spot.id;
      this.over = usable;
      this.hud.refresh();
      this.canvas.style.cursor = usable ? (usable.spot.run ? 'pointer' : 'grab') : '';
    } else this.over = usable;
  }

  /** The lower console only takes presses while the pilot leans over it. Before that, a press opens it. */
  private reachable(hit: Hit): boolean { return hit.display.name !== 'console' || this.panel === 'console'; }

  private press(x: number, y: number): boolean {
    if (this.panel === 'menu') return false;
    const hit = this.renderer.pick(x, y);
    if (!hit) return this.renderer.onBand(y);
    if (!this.reachable(hit)) { this.openPage(this.hud.console.page); return true; }
    this.pressed = hit;
    if (hit.spot.run) { this.sound.click(); hit.spot.run(); }
    this.hud.refresh();
    return true;
  }

  /** Show the station when the ship docks, and put its screen away when it leaves. */
  private followDocking(): void {
    const { docked } = this.sim.state;
    if (docked === this.wasDocked) return;
    this.wasDocked = docked;
    if (docked) { if (this.panel === 'none') this.openPage('trade'); this.save(); }
    else if (this.panel === 'console') this.open('none');
  }

  private dockKey(): void { this.sim.dockOrLaunch(); }

  /** Lean in to a page of the lower console, or sit back when it is already open. */
  private openPage(page: PageName): void {
    const { console: lower } = this.hud;
    if (this.panel === 'console' && lower.page === page) return this.open('none');
    lower.show(page);
    if (page === 'map') {
      const { refId } = this.sim.state.ship, { map } = this.renderer;
      if (map.focusId === this.sim.system.sun.id && refId !== this.sim.system.sun.id && !this.mapSeen) map.frame('inner');
      this.mapSeen = true;
    }
    if (this.panel !== 'console') this.open('console');
    this.hud.refresh();
  }

  private open(panel: Panel): void {
    // Give the mouse back while a panel is open, and take it again afterwards.
    if (panel !== 'none' && this.input.locked) { this.relock = true; this.input.free(); }
    this.panel = panel;
    this.input.release();
    this.pressed = null;
    this.input.enabled = panel === 'none';
    this.hud.console.open = panel === 'console';
    if (panel === 'menu') this.menu.open(this.started); else this.menu.close();
    if (panel === 'none') {
      (document.activeElement as HTMLElement | null)?.blur();
      if (this.relock) { this.relock = false; this.input.capture(); }
    }
    this.hud.refresh();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.panel === 'menu') {
      if ((e.code === 'Escape' || e.code === 'KeyH') && this.started) this.open('none');
      return;
    }
    if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat && !e.code.startsWith('Arrow')) return;
    this.command(e.code);
  }

  /** What a key does in flight or on a page. */
  private command(code: string): void {
    const { sim, renderer } = this;
    if (KEYS.has(code) || (this.panel === 'console' && PAGE_KEYS.test(code))) this.sound.click();
    if (this.panel === 'console') {
      if (code === 'Escape') return this.open('none');
      if (this.hud.console.key(code)) return this.hud.refresh();
    }
    this.hud.refresh();
    const digit = /^Digit([1-7])$/.exec(code);
    if (digit) return this.openPage(PAGES[Number(digit[1]) - 1][0]);
    switch (code) {
      case 'Digit8': case 'Digit9': sim.radio.answer(code === 'Digit8' ? 0 : 1); return;
      case 'Digit0': return sim.radio.hail();
      case 'Tab': return this.openPage('nav');
      case 'KeyM': return this.openPage('map');
      case 'KeyK': return this.openPage('trade');
      case 'KeyI': return this.openPage('missions');
      case 'KeyY': return this.openPage('inventory');
      case 'KeyU': return this.openPage('systems');
      case 'KeyH': case 'Escape': return this.open('menu');
      case 'KeyC': case 'KeyV': {
        const view = code === 'KeyC' ? 'cockpit' : 'external';
        // Pressed again in the same view, the key looks straight ahead.
        if (renderer.rig.mode === view) renderer.rig.recentre();
        return this.look(view);
      }
      case 'KeyF': return this.dockKey();
      case 'KeyB': if (!sim.fleet.hail() && !sim.drive.callTanker()) sim.miner.use(); return;
      case 'Enter': if (sim.fleet.guns.length) sim.fleet.launch(); return;
      case 'KeyR': return sim.surveyor.toggle();
      case 'KeyG': return sim.toggleOrbit();
      case 'KeyP': return sim.toggleAutopilot();
      case 'KeyJ': return sim.toggleCruise();
      case 'KeyZ': return sim.toggleAssist();
      case 'KeyX': this.input.centre(); return sim.stop();
      case 'KeyT': return this.targetAhead();
      case 'KeyO': this.settings.orbits = renderer.showOrbits = !this.settings.orbits; saveSettings(this.settings); return;
      case 'KeyL': this.settings.labels = !this.settings.labels; saveSettings(this.settings); return;
      case 'KeyN': this.settings.sound = !this.settings.sound; saveSettings(this.settings); this.sound.apply();
        this.hud.notify({ text: this.settings.sound ? 'Sound on' : 'Sound off', level: 'info' }); return;
      case 'Period': case 'BracketRight': return sim.changeWarp(1);
      case 'Comma': case 'BracketLeft': return sim.changeWarp(-1);
    }
  }

  /** A button of the controller: the same commands as the keys, by what is open. */
  private onPad(press: Press): void {
    if (this.panel === 'menu') { if (press === 'pause' || press === 'dock') this.menu.press(); return; }
    if (press === 'pause') return this.open('menu');
    const page = this.hud.console.page;
    if (this.panel === 'console') {
      const next = PAGES[(PAGES.findIndex(([id]) => id === page) + 1) % PAGES.length][0];
      if (press === 'pages') return this.openPage(next);
      const code = { dock: page === 'trade' ? 'KeyB' : 'Enter', autopilot: page === 'trade' ? 'KeyN' : 'KeyP', stop: 'Escape', target: 'KeyF',
        faster: 'ArrowUp', slower: 'ArrowDown', scan: 'ArrowLeft', view: 'ArrowRight' }[press as string];
      if (code) this.command(code);
      return;
    }
    // In a fight the button that docks holds the trigger, and the one for the autopilot sends a missile.
    if (this.input.pad.armed && press === 'dock') return;
    if (this.input.pad.armed && press === 'autopilot' && this.sim.state.ship.missiles) return this.sim.fleet.launch();
    if (press === 'ahead') return this.renderer.rig.recentre();
    this.command({ dock: 'KeyF', stop: 'KeyX', autopilot: 'KeyP', target: 'KeyT', pages: 'Tab', faster: 'Period', slower: 'Comma', scan: 'KeyR',
      view: this.renderer.rig.mode === 'cockpit' ? 'KeyV' : 'KeyC' }[press as string]!);
  }

  private look(view: Settings['view']): void {
    if (this.panel !== 'none') this.open('none');
    this.settings.view = view;
    saveSettings(this.settings);
  }

  /** Pick the ship, rock or world closest to the nose, within a generous cone. Those who shoot come first. */
  private targetAhead(): void {
    const { state, system, eph } = this.sim;
    const nose = noseOf(state.ship);
    const ship = this.sim.snapshot(1).shipPosition;
    let best: string | null = null, rock: string | null = null, closest = Math.cos(0.35);
    const { fleet } = this.sim, towards = (c: Craft) => dot(nose, normalize(sub(c.ship.position, state.ship.position)));
    const seen = fleet.all.filter((c) => c.id !== state.contact && towards(c) > closest && (fleet.gap(c) < 60 || c.mood === 'adrift')).sort((a, b) => Number(fleet.isHostile(b)) - Number(fleet.isHostile(a)) || towards(b) - towards(a));
    // With nobody ahead, look round for whoever is attacking.
    const other = seen[0] ?? fleet.hostiles.filter((c) => c.id !== state.contact).sort((a, b) => fleet.gap(a) - fleet.gap(b))[0];
    if (other) return fleet.pick(other.id);
    if (fleet.hostiles.some((c) => c.id === state.contact)) return;
    fleet.pick(null);
    for (const body of system.bodies) {
      const d = dot(nose, normalize(sub(eph.position[body.id], ship)));
      if (d > closest) { closest = d; best = body.id; }
    }
    // In the belt, a rock near the nose comes before a world far behind it.
    if (state.ship.refId === 'sun') for (const r of rocksRound(ship)) {
      const to = sub(r.at, ship), d = length(to), ahead = dot(nose, normalize(to));
      if (d > ROCK_SIGHT || ahead < Math.cos(0.35) || r.id === state.rock) continue;
      const near = ahead - d * 2e-4;
      if (!rock || near > closest) { closest = near; rock = r.id; }
    }
    if (rock) return this.sim.miner.select(rock);
    this.sim.miner.select(null);
    if (best) this.sim.setTarget(best);
    else this.hud.notify({ text: 'Nothing ahead to target', level: 'info' });
  }

  private save(): void {
    this.sinceSave = 0;
    if (!this.started) return;
    if (!saveGame(this.sim.state) && !this.warnedSave) {
      this.warnedSave = true;
      this.hud.notify({ text: 'This browser is blocking saves, so progress will be lost on closing', level: 'warn' });
    }
  }

  /** Carry on with a flight that was put aside. */
  private resume(saved: GameState): boolean {
    if (!this.sim.load(saved)) return false;
    this.accumulator = 0;
    this.started = true;
    this.heard = null;
    this.wasDocked = saved.docked;
    if (saved.docked) this.openPage('trade'); else this.open('none');
    this.save();
    return true;
  }

  private restart(): void {
    this.sim.reset();
    this.accumulator = 0;
    this.started = true;
    this.hud.showGuide();
    this.wasDocked = null;
    this.open('none');
    this.save();
  }
}
