import type { GameState } from '../core/GameState';
import { SLOTS, type Settings, loadSlot, saveSettings } from '../core/SaveSystem';
import { LONGEST } from '../core/SaveCheck';
import type { SolarSystem } from '../sim/SolarSystem';
import { GRAPHICS, type Graphics } from '../render/Pace';
import { el, formatDate } from './format';
import { type Gamepad, MOTIONS, PRESSES, type PadMap, type Source } from './Gamepad';

const CONTROLS: [string, [string, string][]][] = [
  ['Flying', [
    ['W  S', 'Thrust forward, reverse'], ['Arrows', 'Pitch and turn'], ['A  D', 'Turn left, right'], ['Q  E', 'Roll left, right'],
    ['Shift', 'Boost while thrusting'], ['X', 'Stop the ship'], ['Z', 'Flight assist on, off'],
    ['Arrows', 'Close to a berth: slide sideways, up, down'],
    ['Right drag', 'Steer with the mouse'],
  ]],
  ['Travelling', [
    ['T', 'Target the ship, rock or world ahead'], ['P', 'Autopilot, or the jump to a star chosen on the map'],
    ['F', 'Clearance; again for the computer; take off'], ['R', 'Scan a world, a rock or a ship'], ['B', 'Mining laser, rig; help or pay another ship'], ['0', 'Call the targeted ship, or the nearest station'], ['8  9', 'Answer on the radio'], ['G', 'Enter, leave orbit'], ['J', 'Cruise towards the nose, or up to a targeted ship'], ['.  ,', 'Time faster, slower'],
  ]],
  ['Weapons', [
    ['Space', 'Fire the lasers'], ['Enter', 'Launch a missile at the target'], ['T', 'Target: attackers come first'],
  ]],
  ['Cockpit', [
    ['Mouse', 'Look round (click the window first, Esc lets go)'], ['Click', 'Press any lit key or screen'], ['Wheel', 'Look closer'],
    ['Tab  M', 'Navigation, map'], ['K  I', 'Trade, missions'], ['Y  U', 'Inventory, ship'], ['1 to 7', 'Open a page of the lower console'],
  ]],
  ['Views', [
    ['C', 'Cockpit, look straight ahead'], ['V', 'Outside: mouse steers, right drag looks round'],
    ['L  O', 'Body labels, orbits'], ['N', 'Sound on, off'], ['H  Esc', 'This page, paused'],
  ]],
];

const LEVELS: Record<Graphics, string> = { auto: 'Automatic', low: 'Low', medium: 'Medium', high: 'High' };

export interface MenuActions {
  play: () => void;
  restart: () => void;
  /** The sound settings changed. */
  sound: () => void;
  saveSlot: (slot: number) => boolean;
  /** These return whether the flight could be loaded. */
  loadSlot: (slot: number) => boolean;
  loadText: (text: string) => boolean;
  /** The present flight, written out. */
  text: () => string;
}

/** Title page, which is also the pause and help page. */
export class Menu {
  readonly root: HTMLElement;
  private readonly primary: HTMLButtonElement;
  private readonly fresh: HTMLButtonElement;
  private readonly side: HTMLElement;
  private confirming = false;
  private readonly soundBox: HTMLInputElement;
  private readonly flights: HTMLElement;
  private readonly controller: HTMLElement;
  private started = false;
  private bindingsOpen = false;

  constructor(parent: HTMLElement, private readonly settings: Settings, private readonly hasSave: boolean, private readonly on: MenuActions,
    private readonly system: SolarSystem, private readonly pad: Gamepad) {
    const root = this.root = el('div', 'menu', '', parent);
    const intro = el('div', 'intro', '', root);
    el('h1', '', 'Solar Frontier', intro);
    el('p', '', 'One small ship, the Sun and everything that circles it, and thirty other stars when you are ready. Pick a world and go.', intro);
    const buttons = el('div', 'buttons', '', intro);
    this.primary = el('button', 'primary', hasSave ? 'Continue flight' : 'Start flight', buttons);
    this.primary.type = 'button';
    this.primary.addEventListener('click', on.play);
    this.fresh = el('button', '', 'New flight', buttons);
    this.fresh.type = 'button';
    this.fresh.hidden = !hasSave;
    this.fresh.addEventListener('click', () => {
      if (!this.confirming) {
        this.confirming = true;
        this.fresh.textContent = 'Erase this flight and start again';
        return;
      }
      on.restart();
    });

    const help = el('div', 'help', '', root);
    let sideLabel: HTMLElement | null = null;
    for (const [title, keys] of CONTROLS) {
      const section = el('section', '', '', help);
      el('h2', '', title, section);
      const dl = el('dl', '', '', section);
      for (const [key, what] of keys) {
        const row = el('div', '', '', dl);
        el('dt', '', key, row);
        const dd = el('dd', '', what, row);
        if (key === 'A  D') sideLabel = dd;
      }
    }
    this.side = sideLabel!;

    const options = el('section', 'options', '', help);
    el('h2', '', 'Settings', options);
    const showSide = () => { this.side.textContent = settings.sideKeys === 'yaw' ? 'Turn left, right' : 'Roll left, right'; };
    const toggle = (name: string, get: () => boolean, set: (v: boolean) => void) => {
      check(options, name, get(), (v) => { set(v); saveSettings(settings); showSide(); });
    };
    toggle('A and D roll instead of turn', () => settings.sideKeys === 'roll', (v) => { settings.sideKeys = v ? 'roll' : 'yaw'; });
    toggle('Mouse steers in the cockpit, right button looks', () => settings.mouseSteers, (v) => { settings.mouseSteers = v; });
    toggle('Invert mouse pitch when steering', () => settings.invertY, (v) => { settings.invertY = v; });
    toggle('Pirates and distress calls between stations', () => settings.pirates, (v) => { settings.pirates = v; });
    toggle('People on the radio', () => settings.radio, (v) => { settings.radio = v; });
    const level = el('select', '', '', el('label', '', 'Graphics', options));
    for (const g of GRAPHICS) el('option', '', LEVELS[g], level).value = g;
    level.value = settings.graphics;
    level.addEventListener('change', () => { settings.graphics = level.value as Graphics; saveSettings(settings); });
    toggle('Glow and soft highlights (turn off on a slow computer)', () => settings.effects, (v) => { settings.effects = v; });
    toggle('Show frame rate and cost', () => settings.meter, (v) => { settings.meter = v; });
    slider(options, 'Mouse sensitivity', [0.3, 2.5, 0.1], settings.sensitivity, (v) => { settings.sensitivity = v; saveSettings(settings); });
    showSide();

    const sound = el('section', 'options', '', help);
    el('h2', '', 'Sound', sound);
    this.soundBox = check(sound, 'Sound', settings.sound, (v) => { settings.sound = v; saveSettings(settings); on.sound(); });
    check(sound, 'Music while the docking computer flies', settings.music, (v) => { settings.music = v; saveSettings(settings); });
    slider(sound, 'Volume', [0, 1, 0.05], settings.volume, (v) => { settings.volume = v; saveSettings(settings); on.sound(); });

    this.flights = el('section', 'options flights', '', help);
    this.controller = el('section', 'options controller', '', help);
    pad.onChange = () => this.showController();
    this.showController();
  }

  /** The main button, pressed from a controller. */
  press(): void { this.primary.click(); }

  /** Flights put aside, and ways to carry one to another browser. */
  private showFlights(said = ''): void {
    const { flights, on, started } = this;
    flights.replaceChildren();
    el('h2', '', 'Saved flights', flights);
    const say = (text: string) => this.showFlights(text);
    for (let slot = 1; slot <= SLOTS; slot++) {
      const saved = loadSlot(slot), row = el('div', 'slot', '', flights);
      el('span', '', saved ? this.describe(saved) : 'Empty', row);
      if (started) button(row, 'Save', () => say(on.saveSlot(slot) ? `Saved in place ${slot}.` : 'This browser is blocking saves.'), !!saved && 'Replace it?');
      if (saved) button(row, 'Load', () => { if (!on.loadSlot(slot)) say('That flight could not be loaded.'); }, (started || this.hasSave) && 'Leave this flight?');
    }
    const row = el('div', 'slot', '', flights);
    const open = (text: string) => { if (!on.loadText(text)) say('That is not a Solar Frontier flight.'); };
    if (started) {
      // A page inside another page may not start a download, so the text can be copied as well.
      if (window.top === window) button(row, 'Save to a file', () => {
        const link = el('a'), url = URL.createObjectURL(new Blob([on.text()], { type: 'application/json' }));
        link.href = url; link.download = 'solar-frontier-flight.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        say('Saved to your downloads.');
      });
      button(row, 'Copy as text', () => {
        const text = on.text(), shown = () => { say('Copy this text and keep it.'); const box = el('textarea', '', '', flights); box.readOnly = true; box.value = text; box.select(); };
        try { navigator.clipboard.writeText(text).then(() => say('Copied. Paste it somewhere safe.'), shown); } catch { shown(); }
      });
    }
    const file = el('input', '', '', row);
    file.type = 'file'; file.accept = '.json,.txt,application/json'; file.hidden = true;
    file.addEventListener('change', () => { const chosen = file.files?.[0]; if (chosen && chosen.size > LONGEST) return say('That is not a Solar Frontier flight.'); void chosen?.text().then(open, () => say('That file could not be read.')); });
    button(row, 'Load a file', () => file.click());
    button(row, 'Paste text', () => {
      const box = el('textarea', '', '', flights);
      box.placeholder = 'Paste a flight here';
      box.addEventListener('input', () => { if (box.value.trim().endsWith('}')) open(box.value.trim()); });
      box.focus();
    });
    if (said) el('p', '', said, flights).setAttribute('role', 'status');
  }

  private describe(s: GameState): string {
    const place = s.docked ?? s.landed?.bodyId ?? s.ship.refId;
    return `${formatDate(s.time)}, ${this.system.knows(place) ? this.system.get(place).name : place}, ${Math.round(s.credits).toLocaleString('en-GB')} cr`;
  }

  private showController(waiting = ''): void {
    const { controller, pad, settings } = this;
    controller.replaceChildren();
    el('h2', '', 'Controller', controller);
    if (!pad.pad) { el('p', '', 'Connect a controller or joystick and press a button on it.', controller); return; }
    el('p', '', pad.pad.id.replace(/\s*\(.*$/, ''), controller);
    slider(controller, 'Dead zone', [0, 0.4, 0.02], settings.pad.deadZone, (v) => { settings.pad.deadZone = v; saveSettings(settings); });
    const change = (edit: (m: PadMap) => void) => { const m = structuredClone(pad.map); edit(m); pad.setMap(m); saveSettings(settings); };
    const named = (s: Source | null) => (!s ? 'not set' : 'axis' in s ? `axis ${s.axis + 1}` : `buttons ${s.plus + 1}, ${s.minus + 1}`);
    const rows = el('details', 'bindings', '', controller);
    rows.open = this.bindingsOpen;
    rows.addEventListener('toggle', () => { this.bindingsOpen = rows.open; });
    el('summary', '', 'Change the controls', rows);
    for (const [id, name, first, second] of MOTIONS) {
      const row = el('div', 'slot', '', rows), source = pad.map.motions[id];
      el('span', '', name, row);
      button(row, waiting === id ? first : waiting === `${id}-` ? second : named(source), () => {
        this.showController(id);
        pad.learn((a) => {
          if ('axis' in a) return change((m) => { m.motions[id] = { axis: a.axis, flip: a.sign < 0 }; });
          this.showController(`${id}-`);
          pad.learn((b) => change((m) => { if ('button' in b) m.motions[id] = { plus: a.button, minus: b.button }; }));
        });
      });
      if (source) button(row, 'Flip', () => change((m) => { m.motions[id]!.flip = !m.motions[id]!.flip; }));
    }
    for (const [id, name] of PRESSES) {
      const row = el('div', 'slot', '', rows), at = pad.map.presses[id];
      el('span', '', name, row);
      button(row, waiting === id ? 'Press a button' : at === null ? 'not set' : `button ${at + 1}`, () => {
        this.showController(id);
        pad.learn((a) => change((m) => { if ('button' in a) { for (const [other] of PRESSES) if (m.presses[other] === a.button) m.presses[other] = null; m.presses[id] = a.button; } }));
      });
    }
    button(rows, 'Back to the usual controls', () => { pad.setMap(null); saveSettings(settings); });
  }

  open(started: boolean): void {
    this.started = started;
    this.soundBox.checked = this.settings.sound;
    this.showFlights();
    this.root.hidden = false;
    this.root.classList.toggle('paused', started);
    this.primary.textContent = started ? 'Resume' : this.hasSave ? 'Continue flight' : 'Start flight';
    this.confirming = false;
    this.fresh.textContent = 'New flight';
    this.fresh.hidden = !started && !this.hasSave;
    this.primary.focus();
  }
  close(): void { this.root.hidden = true; this.pad.forget(); }
}

function check(parent: Element, name: string, value: boolean, set: (v: boolean) => void): HTMLInputElement {
  const label = el('label', '', '', parent), box = el('input', '', '', label);
  box.type = 'checkbox';
  box.checked = value;
  label.append(name);
  box.addEventListener('change', () => set(box.checked));
  return box;
}

function slider(parent: Element, name: string, [min, max, step]: [number, number, number], value: number, set: (v: number) => void): void {
  const range = el('input', '', '', el('label', 'range', name, parent));
  range.type = 'range';
  range.min = String(min); range.max = String(max); range.step = String(step);
  range.value = String(value);
  range.addEventListener('input', () => set(Number(range.value)));
}

/** A small button. With `sure`, it asks that once before it acts. */
function button(parent: Element, name: string, run: () => void, sure: string | false = false): void {
  const b = el('button', 'small', name, parent);
  b.type = 'button';
  b.addEventListener('click', () => {
    if (sure && b.textContent !== sure) b.textContent = sure; else run();
  });
}
