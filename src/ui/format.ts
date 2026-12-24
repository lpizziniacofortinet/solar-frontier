import { toDate } from '../sim/constants';

const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

/**
 * Always kilometres, the same ones that speeds use, so that distance, speed and time agree
 * on every screen. Millions of km are written "M km".
 */
export function formatDistance(km: number): string {
  if (km < 10) return `${km.toFixed(2)} km`;
  if (km < 1_000_000) return `${whole.format(km)} km`;
  const m = km / 1e6;
  return `${m.toFixed(m < 100 ? 2 : 0)} M km`;
}

/** Height over the ground: metres when low. */
export const formatHeight = (km: number): string => (km < 1 ? `${Math.round(km * 1000)} m` : formatDistance(km));

export function formatPlace(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(1)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(1)}°${lon < 0 ? 'W' : 'E'}`;
}

export function formatSpeed(kms: number): string {
  const a = Math.abs(kms);
  return (a < 0.005 ? 0 : kms).toFixed(a < 100 ? 2 : 0);
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '--';
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} s`;
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
  return `${Math.round(m / 1440)} days`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatDate(time: number): string {
  const d = toDate(time);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}  ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

export const formatWarp = (level: number): string =>
  `×${level >= 1e6 ? `${level / 1e6}M` : level >= 1000 ? `${level / 1000}k` : level}`;

/** Small element builder, so the interface needs no framework. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className = '', text = '', parent?: Element,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  parent?.append(node);
  return node;
}

/** Write text only when it changes, which avoids needless layout. */
export function setText(node: Element, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}
