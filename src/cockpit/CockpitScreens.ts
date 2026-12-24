import * as THREE from 'three';
import { INK } from './config';
import { faceOf } from './faces';

export const FONT = '"B612 Mono", ui-monospace, Menlo, Consolas, monospace';
/** Width of a character as a share of the type size. Set once the font has loaded. */
let advance = 0.62;

export async function loadScreenFont(): Promise<void> {
  try { await Promise.all([document.fonts.load(`20px ${FONT}`), document.fonts.load(`700 20px ${FONT}`)]); } catch { /* the fallback font will do */ }
  const c = document.createElement('canvas').getContext('2d')!;
  c.font = `100px ${FONT}`;
  advance = c.measureText('0').width / 100;
}

export const textWidth = (text: string, size: number): number => text.length * size * advance;

/** A part of a display that can be pressed, dragged or scrolled. */
export interface Spot {
  id: string; x: number; y: number; w: number; h: number;
  run?: () => void;
  drag?: (dx: number, dy: number) => void;
  wheel?: (steps: number) => void;
}

export interface TextStyle { size?: number; color?: string; align?: CanvasTextAlign; bold?: boolean; max?: number }
export interface ButtonStyle { run: () => void; hint?: string; tone?: 'plain' | 'primary' | 'sell' | 'on'; disabled?: boolean; size?: number; align?: 'left' | 'center' }
type Op = (string | number | boolean | number[])[];

/**
 * Collects drawing steps. A display compares them with the last ones it drew, so a screen
 * whose contents have not changed costs neither a repaint nor a texture upload.
 */
export class Painter {
  readonly ops: Op[] = [];
  readonly spots: Spot[] = [];
  constructor(private readonly hover: string | null) {}

  rect(x: number, y: number, w: number, h: number, color: string): void { this.ops.push(['rect', x, y, w, h, color]); }
  box(x: number, y: number, w: number, h: number, color = INK.line, width = 1.5): void { this.ops.push(['box', x, y, w, h, color, width]); }
  line(points: number[], color = INK.line, width = 1.5, dash = 0): void { this.ops.push(['line', points.map(round), color, width, dash]); }
  poly(points: number[], color: string): void { this.ops.push(['poly', points.map(round), color]); }
  /** A ring, or a disc when `width` is 0. */
  circle(x: number, y: number, r: number, color: string, width = 1.5): void { this.ops.push(['circle', round(x), round(y), round(r), color, width]); }
  clip(x: number, y: number, w: number, h: number): void { this.ops.push(['clip', x, y, w, h]); }
  unclip(): void { this.ops.push(['unclip']); }
  /** Make an area see-through, for the map behind the glass. */
  hole(x: number, y: number, w: number, h: number): void { this.ops.push(['hole', x, y, w, h]); }

  /** A picture of somebody. Until it has loaded, its place stays dark. */
  image(name: string, x: number, y: number, w: number, h: number, light = 1): void { this.ops.push(['image', name, x, y, w, h, light, !!faceOf(name)]); }

  /** One line, centred on `y`. Text longer than `max` ends in dots. */
  text(x: number, y: number, text: string, { size = 17, color = INK.text, align = 'left', bold = false, max = 0 }: TextStyle = {}): void {
    if (max && textWidth(text, size) > max) text = `${text.slice(0, Math.max(1, Math.floor(max / (size * advance)) - 1)).trimEnd()}…`;
    this.ops.push(['text', round(x), round(y), text, size, color, align, bold]);
  }
  /** Wrapped text. Returns the height used. */
  wrap(x: number, y: number, width: number, text: string, style: TextStyle & { lines?: number; leading?: number } = {}): number {
    const size = style.size ?? 17, step = size * (style.leading ?? 1.42), room = Math.floor(width / (size * advance));
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      if (line && line.length + 1 + word.length > room) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    if (line) lines.push(line);
    const shown = lines.slice(0, style.lines ?? lines.length);
    shown.forEach((l, i) => this.text(x, y + step * i, l, style));
    return shown.length * step;
  }

  bar(x: number, y: number, w: number, h: number, share: number, color: string): void {
    this.rect(x, y, w, h, INK.faint);
    this.rect(x, y, Math.round(w * Math.max(0, Math.min(1, share))), h, color);
  }

  /** Mark an area as pressable. Returns whether it is being pointed at. */
  spot(id: string, x: number, y: number, w: number, h: number, run?: () => void, more: Pick<Spot, 'drag' | 'wheel'> = {}): boolean {
    this.spots.push({ id, x, y, w, h, run, ...more });
    return this.hover === id;
  }

  button(id: string, x: number, y: number, w: number, h: number, label: string, { run, hint = '', tone = 'plain', disabled = false, size = 16, align = 'center' }: ButtonStyle): void {
    const over = !disabled && this.spot(id, x, y, w, h, run);
    const solid = !disabled && (tone === 'primary' || tone === 'sell');
    const lit = tone === 'on' && !disabled;
    this.rect(x, y, w, h, solid ? (tone === 'primary' ? INK.amber : INK.green) : lit ? INK.select : INK.panel);
    this.box(x, y, w, h, over ? '#ffffff' : solid ? INK.amber : lit ? INK.cyan : INK.line, over ? 2.5 : 1.5);
    const color = solid ? '#101408' : disabled ? INK.quiet : lit ? INK.cyan : INK.text;
    const extra = hint ? hint.length + 1 : 0;
    const total = textWidth(label, size) + extra * size * advance;
    const from = align === 'left' ? x + 12 : x + (w - total) / 2;
    if (hint) this.text(from, y + h / 2, hint, { size, color: solid ? color : INK.amber });
    this.text(from + extra * size * advance, y + h / 2, label, { size, color, bold: solid, max: w - 12 - extra * size * advance });
  }
}

const round = (n: number): number => Math.round(n * 2) / 2;

/** One physical screen: a canvas, its texture, and what on it can be pressed. */
export class Display {
  readonly texture: THREE.CanvasTexture;
  spots: Spot[] = [];
  hover: string | null = null;
  /** Repaints so far, for performance checks. */
  painted = 0;
  private readonly c: CanvasRenderingContext2D;
  private last = '';

  constructor(readonly name: string, readonly width: number, readonly height: number, private readonly scale: number, private readonly bezel = true) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    this.c = canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  paint(draw: (p: Painter) => void): void {
    const p = new Painter(this.hover);
    draw(p);
    this.spots = p.spots;
    const key = JSON.stringify(p.ops);
    if (key === this.last) return;
    this.last = key;
    this.painted++;
    this.replay(p.ops);
    this.texture.needsUpdate = true;
  }

  /** What lies under a texture coordinate. The last one drawn is on top. */
  at(u: number, v: number): Spot | null {
    const x = u * this.width, y = (1 - v) * this.height;
    for (let i = this.spots.length - 1; i >= 0; i--) {
      const s = this.spots[i];
      if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return s;
    }
    return null;
  }

  private replay(ops: Op[]): void {
    const { c, width, height } = this;
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = INK.back;
    c.fillRect(0, 0, width, height);
    if (this.bezel) {
      // Restrained glow, a touch brighter in the middle, as on a lit panel.
      const g = c.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, width * 0.62);
      g.addColorStop(0, 'rgba(40,110,120,0.07)'); g.addColorStop(1, 'rgba(10,40,50,0.02)');
      c.fillStyle = g;
      c.fillRect(0, 0, width, height);
    }
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    for (const op of ops) {
      const [name, ...a] = op as [string, ...any[]];
      switch (name) {
        case 'rect': c.fillStyle = a[4]; c.fillRect(a[0], a[1], a[2], a[3]); break;
        case 'box': c.strokeStyle = a[4]; c.lineWidth = a[5]; c.strokeRect(a[0], a[1], a[2], a[3]); break;
        case 'line': case 'poly': {
          const pts = a[0] as number[];
          c.beginPath();
          for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
          if (name === 'poly') { c.closePath(); c.fillStyle = a[1]; c.fill(); break; }
          c.strokeStyle = a[1]; c.lineWidth = a[2];
          c.setLineDash(a[3] ? [a[3], a[3]] : []);
          c.stroke();
          c.setLineDash([]);
          break;
        }
        case 'circle':
          c.beginPath(); c.arc(a[0], a[1], a[2], 0, Math.PI * 2);
          if (a[4]) { c.strokeStyle = a[3]; c.lineWidth = a[4]; c.stroke(); } else { c.fillStyle = a[3]; c.fill(); }
          break;
        case 'text':
          c.font = `${a[6] ? '700 ' : ''}${a[3]}px ${FONT}`;
          c.textAlign = a[5]; c.fillStyle = a[4];
          c.fillText(a[2], a[0], a[1] + a[3] * 0.06);
          break;
        case 'image': {
          const face = faceOf(a[0]);
          c.fillStyle = '#0a1b20'; c.fillRect(a[1], a[2], a[3], a[4]);
          if (face) { c.globalAlpha = a[5]; c.drawImage(face, a[1], a[2], a[3], a[4]); c.globalAlpha = 1; }
          break;
        }
        case 'clip': c.save(); c.beginPath(); c.rect(a[0], a[1], a[2], a[3]); c.clip(); break;
        case 'unclip': c.restore(); break;
        case 'hole': c.clearRect(a[0], a[1], a[2], a[3]); break;
      }
    }
  }
}

/** Units and sharpness of each display. The names are used for pointing and in tests. */
export const createDisplays = () => ({
  left: new Display('left', 640, 385, 1.6),
  centre: new Display('centre', 800, 383, 1.6),
  right: new Display('right', 640, 385, 1.6),
  strip: new Display('strip', 1664, 52, 1.23, false),
  keys: new Display('keys', 1536, 44, 1.33, false),
  console: new Display('console', 1280, 800, 1.25),
});
/** The radio, lying and upright. */
export const createRadio = () => ({ wide: new Display('radio', 640, 290, 1.6), tall: new Display('radioTall', 300, 640, 1.6) });
export type RadioDisplays = ReturnType<typeof createRadio>;
export type Displays = ReturnType<typeof createDisplays>;
/** Where the strip is divided between the three panels. */
export const STRIP = [0, 512, 1152, 1664];
export const KEY = { w: 96, h: 44, groups: [5, 6, 5] };
