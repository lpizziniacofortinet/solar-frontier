import { Simulation } from './Simulation';
import { type Settings, loadGame, loadSettings, saveGame, saveSettings } from './SaveSystem';
import { neutralControls } from './GameState';
import { TICK } from '../sim/constants';
import { dot, normalize, sub } from '../sim/math';
import { route } from '../sim/Navigation';
import { noseOf } from '../sim/Spacecraft';
import { Renderer } from '../render/Renderer';
import type { Hit } from '../cockpit/Cockpit';
import { CockpitHUD } from '../cockpit/CockpitHUD';
import type { PageName } from '../cockpit/ConsolePages';
import { el } from '../ui/format';
import { Input } from '../ui/Input';
import { Menu } from '../ui/Menu';

/** What the pilot is busy with: flying, the lower console, or the title page. */
type Panel = 'none' | 'console' | 'menu';

const AUTOSAVE_SECONDS = 10;
/** Drop simulated time instead of spiralling when the machine cannot keep up. */
const MAX_TICKS_PER_FRAME = 6;

/** Connects simulation, renderer and interface, and runs the main loop. */
export class Engine {
  readonly sim: Simulation;
  private readonly settings: Settings = loadSettings();
  private readonly input: Input;
  private readonly hud: CockpitHUD;
  /** What the pointer, or the middle of the view, is on. */
  private over: Hit | null = null;
  private pressed: Hit | null = null;
  private pointer = { x: -1, y: -1 };
  private wasDocked: string | null = null;
  private readonly menu: Menu;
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
    this.input = new Input(canvas, this.settings);
    const spoken = el('div', 'spoken', '', ui);
    spoken.setAttribute('role', 'status');
    this.hud = new CockpitHUD(renderer.cockpit.displays, sim, {
      open: (page) => this.openPage(page), close: () => this.open('none'), menu: () => this.open('menu'), dock: () => this.dockKey(),
      view: () => this.look(renderer.rig.mode === 'cockpit' ? 'external' : 'cockpit'), target: () => this.targetAhead(),
    }, {
      map: renderer.map, close: () => this.open('none'), go: (page) => { if (this.hud.console.page !== page) this.openPage(page); },
      launch: () => { sim.dockOrLaunch(); this.open('none'); },
    }, spoken);
    if (sim.state.guide.sold && sim.state.guide.upgraded) this.hud.hideGuide();
    this.menu = new Menu(ui, this.settings, hasSave, {
      play: () => { this.started = true; if (sim.state.docked) this.openPage('trade'); else this.open('none'); this.wasDocked = sim.state.docked; },
      restart: () => { this.restart(); },
    });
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
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); });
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
    sim.mapOpen = this.panel === 'console' && this.hud.console.page === 'map';
    if (this.panel !== 'menu') {
      sim.input = this.panel === 'none' ? this.input.read(dt) : neutralControls();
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
    for (const event of sim.events.splice(0)) this.hud.notify(event);
    const { stick, steering, locked } = this.input;
    this.hud.update(snapshot, dt, { consoleOpen: inConsole, steering: steering || locked, external: rig.mode === 'external' });
    renderer.effects = this.settings.effects;
    renderer.draw(sim.state, snapshot, seconds, dt, {
      labels: this.settings.labels, stick: steering || stick.x || stick.y ? stick : null,
      map: onMap, route: onMap ? route(sim.state, sim.system, snapshot.eph) : [],
      band: this.panel === 'none', aiming: locked && rig.mode === 'cockpit', over: !!this.over,
    });
    this.point();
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
    hit.spot.run?.();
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
      if (map.focusId === 'sun' && refId !== 'sun' && !this.mapSeen) map.frame('inner');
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
    const { sim, renderer } = this;
    if (this.panel === 'console') {
      if (e.code === 'Escape') return this.open('none');
      if (this.hud.console.key(e.code)) return this.hud.refresh();
    }
    this.hud.refresh();
    switch (e.code) {
      case 'Tab': return this.openPage('nav');
      case 'KeyM': return this.openPage('map');
      case 'KeyK': return this.openPage('trade');
      case 'KeyI': return this.openPage('missions');
      case 'KeyY': return this.openPage('inventory');
      case 'KeyU': return this.openPage('systems');
      case 'KeyH': case 'Escape': return this.open('menu');
      case 'KeyC': case 'KeyV': {
        const view = e.code === 'KeyC' ? 'cockpit' : 'external';
        // Pressed again in the same view, the key looks straight ahead.
        if (renderer.rig.mode === view) renderer.rig.recentre();
        return this.look(view);
      }
      case 'KeyF': return this.dockKey();
      case 'KeyR': return sim.toggleScan();
      case 'KeyG': return sim.toggleOrbit();
      case 'KeyP': return sim.toggleAutopilot();
      case 'KeyJ': return sim.toggleCruise();
      case 'KeyZ': return sim.toggleAssist();
      case 'KeyX': this.input.centre(); return sim.stop();
      case 'KeyT': return this.targetAhead();
      case 'KeyO': this.settings.orbits = renderer.showOrbits = !this.settings.orbits; saveSettings(this.settings); return;
      case 'KeyL': this.settings.labels = !this.settings.labels; saveSettings(this.settings); return;
      case 'Period': case 'BracketRight': return sim.changeWarp(1);
      case 'Comma': case 'BracketLeft': return sim.changeWarp(-1);
    }
  }

  private look(view: Settings['view']): void {
    if (this.panel !== 'none') this.open('none');
    this.settings.view = view;
    saveSettings(this.settings);
  }

  /** Pick the body closest to the nose, within a generous cone. */
  private targetAhead(): void {
    const { state, system, eph } = this.sim;
    const nose = noseOf(state.ship);
    const ship = this.sim.snapshot(1).shipPosition;
    let best: string | null = null, closest = Math.cos(0.35);
    for (const body of system.bodies) {
      const d = dot(nose, normalize(sub(eph.position[body.id], ship)));
      if (d > closest) { closest = d; best = body.id; }
    }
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
