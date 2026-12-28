import { el, setText } from './format';

export interface Cost { calls: number; triangles: number; width: number; height: number; quality: string; gpu: number | null; card: string }

/** A line in the corner that says how fast frames come and what they cost. For tuning, and off unless asked for. */
export class FrameMeter {
  private readonly root: HTMLElement;
  private readonly lines: HTMLElement[];
  private frames = 0;
  private time = 0;
  private worst = 0;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'meter', '', parent);
    this.lines = [0, 1, 2].map(() => el('div', '', '', this.root));
    this.root.hidden = true;
  }

  /** `elapsed` is the time since the last frame, in seconds. */
  update(on: boolean, elapsed: number, cost: () => Cost): void {
    this.root.hidden = !on;
    if (!on || elapsed <= 0) return;
    this.frames++;
    this.time += elapsed;
    this.worst = Math.max(this.worst, elapsed);
    if (this.time < 0.5) return;
    const c = cost();
    setText(this.lines[0], `${Math.round(this.frames / this.time)} fps, slowest ${(this.worst * 1000).toFixed(0)} ms${c.gpu === null ? '' : `, graphics card ${c.gpu.toFixed(1)} ms`}`);
    setText(this.lines[1], `${c.quality}, ${c.width}×${c.height}, ${c.calls} draws, ${(c.triangles / 1e6).toFixed(2)} M triangles`);
    setText(this.lines[2], c.card);
    this.frames = this.time = this.worst = 0;
  }
}
