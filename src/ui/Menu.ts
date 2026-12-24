import { type Settings, saveSettings } from '../core/SaveSystem';
import { el } from './format';

const CONTROLS: [string, [string, string][]][] = [
  ['Flying', [
    ['W  S', 'Thrust forward, reverse'], ['Arrows', 'Pitch and turn'], ['A  D', 'Turn left, right'], ['Q  E', 'Roll left, right'],
    ['Shift', 'Boost while thrusting'], ['X', 'Stop the ship'], ['Z', 'Flight assist on, off'],
    ['Right drag', 'Steer with the mouse'],
  ]],
  ['Travelling', [
    ['T', 'Target the body ahead'], ['P', 'Autopilot'],
    ['F', 'Dock, land, take off'], ['R', 'Scan a planet or moon'], ['G', 'Enter, leave orbit'], ['J', 'Cruise towards the nose'], ['.  ,', 'Time faster, slower'],
  ]],
  ['Cockpit', [
    ['Mouse', 'Look round (click the window first, Esc lets go)'], ['Click', 'Press any lit key or screen'], ['Wheel', 'Look closer'],
    ['Tab  M', 'Navigation, map'], ['K  I', 'Trade, missions'], ['Y  U', 'Inventory, ship systems'], ['1 to 6', 'Change page on the lower console'],
  ]],
  ['Views', [
    ['C', 'Cockpit, look straight ahead'], ['V', 'Outside: mouse steers, right drag looks round'],
    ['L  O', 'Body labels, orbits'], ['H  Esc', 'This page, paused'],
  ]],
];

/** Title page, which is also the pause and help page. */
export class Menu {
  readonly root: HTMLElement;
  private readonly primary: HTMLButtonElement;
  private readonly fresh: HTMLButtonElement;
  private readonly side: HTMLElement;
  private confirming = false;

  constructor(parent: HTMLElement, settings: Settings, private readonly hasSave: boolean, on: { play: () => void; restart: () => void }) {
    const root = this.root = el('div', 'menu', '', parent);
    const intro = el('div', 'intro', '', root);
    el('h1', '', 'Solar Frontier', intro);
    el('p', '', 'One small ship, one star and everything that circles it. Pick a world and go.', intro);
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
      const label = el('label', '', '', options);
      const box = el('input', '', '', label);
      box.type = 'checkbox';
      box.checked = get();
      label.append(name);
      box.addEventListener('change', () => { set(box.checked); saveSettings(settings); showSide(); });
    };
    toggle('A and D roll instead of turn', () => settings.sideKeys === 'roll', (v) => { settings.sideKeys = v ? 'roll' : 'yaw'; });
    toggle('Mouse steers in the cockpit, right button looks', () => settings.mouseSteers, (v) => { settings.mouseSteers = v; });
    toggle('Invert mouse pitch when steering', () => settings.invertY, (v) => { settings.invertY = v; });
    toggle('Glow and soft highlights (turn off on a slow computer)', () => settings.effects, (v) => { settings.effects = v; });
    const label = el('label', 'range', 'Mouse sensitivity', options);
    const range = el('input', '', '', label);
    range.type = 'range';
    range.min = '0.3'; range.max = '2.5'; range.step = '0.1';
    range.value = String(settings.sensitivity);
    range.addEventListener('input', () => { settings.sensitivity = Number(range.value); saveSettings(settings); });
    showSide();
  }

  open(started: boolean): void {
    this.root.hidden = false;
    this.root.classList.toggle('paused', started);
    this.primary.textContent = started ? 'Resume' : this.hasSave ? 'Continue flight' : 'Start flight';
    this.confirming = false;
    this.fresh.textContent = 'New flight';
    this.fresh.hidden = !started && !this.hasSave;
    this.primary.focus();
  }
  close(): void { this.root.hidden = true; }
}
