import type { Role } from '../data/voices';
import type { RadioDesk } from '../core/RadioDesk';
import { INK } from './config';
import type { Painter } from './CockpitScreens';

const TONE: Record<Role, string> = { tower: INK.cyan, docker: INK.amber, officer: '#8fb8ff', police: '#8fb8ff', pilot: INK.green, pirate: INK.red };
/** Keys for the answers, and for calling somebody. */
export const ANSWER_KEYS = ['8', '9'], HAIL_KEY = '0';

type Heard = NonNullable<RadioDesk['now']>;
interface Hands { answer: (i: number) => void; skip: () => void }

/** The face in its frame, with a trace of the voice below it. */
function portrait(p: Painter, now: Heard, x: number, y: number, size: number, beat: number): void {
  const tone = TONE[now.from.role];
  p.image(now.from.face, x, y, size, size, beat < 0 ? 0.35 : 1);
  if (beat < 0) for (let i = 0; i < 9; i++) p.rect(x, y + ((i * 37 + Math.round(-beat * 90) * 23) % size), size, 5, 'rgba(160,220,230,0.35)');
  p.box(x, y, size, size, tone, 2.5);
  const n = 16, w = size / n;
  for (let i = 0; i < n; i++) {
    const h = now.talking ? 3 + 13 * Math.abs(Math.sin(i * 1.7 + beat * 9) * Math.sin(i * 0.6 + beat * 5.3)) : 2;
    p.rect(x + i * w + 1.5, y + size + 16 - h / 2, w - 3, h, tone);
  }
}

function answers(p: Painter, now: Heard, hands: Hands, x: number, y: number, w: number, size: number): void {
  const h = size * 1.75;
  now.replies.forEach((text, i) => p.button(`answer${i}`, x, y + i * (h + 6), w, h, text, { run: () => hands.answer(i), hint: ANSWER_KEYS[i], size, align: 'left', tone: 'on' }));
}

/** The set at the top left of the cabin: the face on the left, the words beside it. `beat` is time in seconds, below 0 while the picture settles. */
export function radioWide(p: Painter, now: Heard | null, beat: number, hands: Hands): void {
  if (!now) { p.text(320, 145, 'RADIO', { size: 24, align: 'center', color: INK.line }); return; }
  p.spot('skip', 0, 0, 640, 290, hands.skip);
  p.box(2, 2, 636, 286, INK.line, 2);
  portrait(p, now, 14, 14, 226, beat);
  const x = 258, w = 370, tone = TONE[now.from.role];
  p.text(x, 30, now.from.name, { size: 26, color: tone, max: w });
  p.text(x, 58, now.from.post, { size: 18, color: INK.quiet, max: w });
  p.line([x, 76, x + w, 76]);
  const two = now.replies.length > 0;
  if (now.mine) p.text(x, 98, 'YOU', { size: 17, color: INK.amber });
  p.wrap(x, now.mine ? 126 : 99, w, now.text, { size: two ? 20 : 23, color: now.mine ? INK.amber : INK.text, leading: 1.25 });
  if (!two) return;
  answers(p, now, hands, x, 206, w, 18);
  p.bar(14, 278, 226, 4, now.patience, INK.line);
}

/** The same upright, for the edge of the view while the pilot reads the lower console. */
export function radioTall(p: Painter, now: Heard | null, beat: number, hands: Hands): void {
  if (!now) return;
  p.spot('skip', 0, 0, 300, 640, hands.skip);
  p.box(2, 2, 296, 636, INK.line, 2);
  portrait(p, now, 14, 14, 272, beat);
  p.text(14, 332, now.from.name, { size: 24, color: TONE[now.from.role], max: 272 });
  p.text(14, 358, now.from.post, { size: 17, color: INK.quiet, max: 272 });
  p.line([14, 374, 286, 374]);
  if (now.mine) p.text(14, 394, 'YOU', { size: 16, color: INK.amber });
  p.wrap(14, now.mine ? 420 : 396, 272, now.text, { size: 21, color: now.mine ? INK.amber : INK.text, leading: 1.26 });
  if (now.replies.length) answers(p, now, hands, 14, 566, 272, 16);
}
