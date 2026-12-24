import type { GameEvent } from '../core/GameState';
import type { Simulation, Snapshot } from '../core/Simulation';
import type { MapView } from '../render/MapView';
import { specOf } from '../sim/Spacecraft';
import { AREA, INK } from './config';
import type { Painter } from './CockpitScreens';
import { InventoryPage } from './pages/InventoryPage';
import { MapPage } from './pages/MapPage';
import { MissionsPage } from './pages/MissionsPage';
import { NavigationPage } from './pages/NavigationPage';
import { PilotPage } from './pages/PilotPage';
import { SystemsPage } from './pages/SystemsPage';
import { TradePage } from './pages/TradePage';

export type PageName = 'nav' | 'map' | 'trade' | 'missions' | 'inventory' | 'systems' | 'pilot';
export const PAGES: [PageName, string][] = [['nav', 'Navigation'], ['map', 'Map'], ['trade', 'Trade'], ['missions', 'Missions'], ['inventory', 'Inventory'], ['systems', 'Ship'], ['pilot', 'Pilot']];

export interface Page {
  open?(): void;
  paint(p: Painter, frame: Snapshot): void;
  /** Returns whether the page used the key. */
  key(code: string): boolean;
}

/** What a page may ask for besides the simulation. */
export interface ConsoleParts { map: MapView; close: () => void; launch: () => void; go: (page: PageName) => void }

/** The lower console: seven pages behind one row of tabs. */
export class Console {
  open = false;
  page: PageName = 'nav';
  readonly pages: Record<PageName, Page>;
  readonly nav: NavigationPage;

  constructor(private readonly sim: Simulation, private readonly parts: ConsoleParts, private readonly message: () => { text: string; level: GameEvent['level'] } | null) {
    this.nav = new NavigationPage(sim, parts);
    this.pages = {
      nav: this.nav, map: new MapPage(sim, parts, this.nav), trade: new TradePage(sim),
      missions: new MissionsPage(sim), inventory: new InventoryPage(sim), systems: new SystemsPage(sim), pilot: new PilotPage(sim),
    };
  }

  show(page: PageName): void {
    this.open = true;
    this.page = page;
    this.pages[page].open?.();
  }

  key(code: string): boolean {
    const digit = PAGES[Number(code.replace('Digit', '')) - 1];
    if (code.startsWith('Digit') && digit) { this.parts.go(digit[0]); return true; }
    return this.pages[this.page].key(code);
  }

  paint(p: Painter, frame: Snapshot): void {
    const { state, system } = this.sim;
    PAGES.forEach(([id, name], i) => {
      const w = 146, x = AREA.x + i * (w + 8), on = id === this.page;
      const over = p.spot(`tab-${id}`, x, 14, w, 44, () => this.parts.go(id));
      if (on) p.rect(x, 14, w, 44, INK.select);
      p.line([x, 58, x + w, 58], on ? INK.cyan : over ? '#ffffff' : INK.line, on ? 3 : 1.5);
      p.text(x + 8, 37, String(i + 1), { size: 15, color: INK.amber });
      p.text(x + 26, 37, name, { size: 16, color: on ? INK.cyan : over ? '#ffffff' : INK.text });
    });
    p.button('close', 1118, 14, 138, 44, 'Close', { hint: 'Esc', run: this.parts.close });

    this.pages[this.page].paint(p, frame);

    p.line([AREA.x, 744, AREA.x + AREA.w, 744]);
    const spec = specOf(state.ship);
    p.text(24, 772, `${state.credits.toLocaleString('en-GB')} cr`, { size: 18, color: INK.amber });
    p.text(190, 772, `Hold ${spec.cargo - this.sim.trade.cargoFree} of ${spec.cargo} t`, { size: 16, color: INK.text });
    const m = this.message();
    const right = state.docked ? 1040 : 1256;
    p.text(right, 772, m?.text ?? (state.docked ? `Docked at ${system.get(state.docked).name}` : ''),
      { size: 16, align: 'right', color: !m ? INK.quiet : m.level === 'warn' ? INK.amber : m.level === 'good' ? INK.green : INK.text, max: right - 400 });
    if (state.docked) p.button('launch', 1060, 754, 196, 38, 'Launch', { hint: 'F', run: this.parts.launch, tone: 'primary' });
  }
}
