import { INK } from '../config';
import type { Painter, TextStyle } from '../CockpitScreens';

export const number = (n: number): string => Math.round(n).toLocaleString('en-GB');
export const credits = (n: number): string => `${number(n)} cr`;
export const signed = (n: number): string => `${n < 0 ? '−' : '+'}${number(Math.abs(n))}`;

export interface Cell extends TextStyle { text: string }
/** Column positions: left edge for text, right edge for figures. */
export interface Column { x: number; right?: boolean; max?: number }

/** One line of a list that can be picked. */
export function row(p: Painter, id: string, x: number, y: number, w: number, h: number, selected: boolean, run: () => void, columns: Column[], cells: (Cell | string)[]): void {
  const over = p.spot(id, x, y, w, h, run);
  if (selected) { p.rect(x, y, w, h, INK.select); p.rect(x, y, 4, h, INK.cyan); } else if (over) p.rect(x, y, w, h, INK.panel);
  if (over) p.box(x, y, w, h, INK.cyan, 1);
  cells.forEach((cell, i) => {
    const { text, ...style } = typeof cell === 'string' ? { text: cell } : cell;
    const c = columns[i];
    if (text) p.text(x + c.x, y + h / 2, text, { size: 16, align: c.right ? 'right' : 'left', max: c.max, ...style });
  });
}

export function heading(p: Painter, x: number, y: number, columns: Column[], names: string[]): void {
  names.forEach((n, i) => p.text(x + columns[i].x, y, n, { size: 14, color: INK.quiet, align: columns[i].right ? 'right' : 'left' }));
}

export function fact(p: Painter, x: number, y: number, w: number, name: string, value: string, color: string = INK.text): void {
  p.text(x, y, name, { size: 15, color: INK.quiet });
  p.text(x + w, y, value, { size: 17, align: 'right', color });
}

/** Move a selection up or down a list, round the ends. */
export const stepIn = <T>(list: readonly T[], current: T, by: number): T => list[(list.indexOf(current) + by + list.length) % list.length];
export const arrows = (code: string): number => (code === 'ArrowDown' ? 1 : code === 'ArrowUp' ? -1 : 0);
