/**
 * Minimal double-precision vector maths for the simulation layer.
 * The simulation never imports Three.js, so it can run in tests or a worker.
 */
export interface Vec3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => vec(a.x * s, a.y * s, a.z * s);
/** a + b * s */
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 =>
  vec(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const length = (a: Vec3): number => Math.sqrt(dot(a, a));
export const distance = (a: Vec3, b: Vec3): number => length(sub(a, b));
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => addScaled(a, sub(b, a), t);
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l > 0 ? scale(a, 1 / l) : vec(0, 0, -1);
};
/** Shorten a vector to at most `max`, keeping its direction. */
export const clampLength = (a: Vec3, max: number): Vec3 => {
  const l = length(a);
  return l > max ? scale(a, max / l) : a;
};
/** Any unit vector perpendicular to a unit vector. */
export const perpendicular = (a: Vec3): Vec3 =>
  normalize(Math.abs(a.y) < 0.9 ? cross(a, vec(0, 1, 0)) : cross(a, vec(1, 0, 0)));

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const quat = (x = 0, y = 0, z = 0, w = 1): Quat => ({ x, y, z, w });
export const multiply = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});
export const conjugate = (q: Quat): Quat => quat(-q.x, -q.y, -q.z, q.w);
export const normalizeQuat = (q: Quat): Quat => {
  const l = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return quat(q.x / l, q.y / l, q.z / l, q.w / l);
};
export const fromAxisAngle = (axis: Vec3, angle: number): Quat => {
  const s = Math.sin(angle / 2);
  return quat(axis.x * s, axis.y * s, axis.z * s, Math.cos(angle / 2));
};
/** Rotate a vector by a unit quaternion. */
export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const t = scale(cross(q, v), 2);
  return add(addScaled(v, t, q.w), cross(q, t));
};
/** Shortest rotation that takes unit vector `a` onto unit vector `b`. */
export const fromUnitVectors = (a: Vec3, b: Vec3): Quat => {
  const d = dot(a, b);
  if (d < -0.999999) return fromAxisAngle(perpendicular(a), Math.PI);
  const c = cross(a, b);
  return normalizeQuat(quat(c.x, c.y, c.z, 1 + d));
};
/** Normalised linear interpolation; ample for the small steps between two ticks. */
export const nlerp = (a: Quat, b: Quat, t: number): Quat => {
  const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  return normalizeQuat(quat(
    a.x + (b.x * s - a.x) * t, a.y + (b.y * s - a.y) * t,
    a.z + (b.z * s - a.z) * t, a.w + (b.w * s - a.w) * t,
  ));
};
/** Attitude whose nose (local -Z) points along `dir`, with ecliptic north up. */
export const lookAlong = (dir: Vec3): Quat => {
  const z = scale(normalize(dir), -1);
  let x = cross(vec(0, 1, 0), z);
  x = length(x) < 1e-6 ? vec(1, 0, 0) : normalize(x);
  const y = cross(z, x);
  // Rotation matrix with columns x, y, z converted to a quaternion.
  const trace = x.x + y.y + z.z;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    return normalizeQuat(quat((y.z - z.y) / s, (z.x - x.z) / s, (x.y - y.x) / s, s / 4));
  }
  if (x.x > y.y && x.x > z.z) {
    const s = Math.sqrt(1 + x.x - y.y - z.z) * 2;
    return normalizeQuat(quat(s / 4, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s));
  }
  if (y.y > z.z) {
    const s = Math.sqrt(1 + y.y - x.x - z.z) * 2;
    return normalizeQuat(quat((y.x + x.y) / s, s / 4, (z.y + y.z) / s, (z.x - x.z) / s));
  }
  const s = Math.sqrt(1 + z.z - x.x - y.y) * 2;
  return normalizeQuat(quat((z.x + x.z) / s, (z.y + y.z) / s, s / 4, (x.y - y.x) / s));
};
