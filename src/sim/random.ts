/** The same number from 0 to 1 every time for the same text. */
export function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** One entry of a list, chosen by text. */
export const pick = <T>(list: readonly T[], text: string): T => list[Math.floor(hash(text) * list.length)];
