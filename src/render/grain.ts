import * as THREE from 'three';

/** A cube of noise that repeats without seams: height in alpha and its slope in rgb. */
function grainVolume(): THREE.Data3DTexture {
  const n = 64;
  const height = new Float32Array(n ** 3);
  for (const [cells, weight] of [[8, 0.5], [16, 0.3], [32, 0.2]]) {
    const at = (x: number, y: number, z: number) => {
      const h = Math.sin((x % cells) * 127.1 + (y % cells) * 311.7 + (z % cells) * 74.7 + cells) * 43758.5453;
      return h - Math.floor(h);
    };
    const size = n / cells;
    const lattice = new Float32Array((cells + 1) ** 3);
    const c1 = cells + 1;
    for (let z = 0; z < c1; z++) for (let y = 0; y < c1; y++) for (let x = 0; x < c1; x++) lattice[(z * c1 + y) * c1 + x] = at(x, y, z);
    const split = Array.from({ length: n }, (_, i) => { const p = i / size, c = Math.floor(p), f = p - c; return [c, f * f * (3 - 2 * f)]; });
    for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) {
      const [cx, fx] = split[x], [cy, fy] = split[y], [cz, fz] = split[z];
      const row = (dy: number, dz: number) => {
        const k = ((cz + dz) * c1 + cy + dy) * c1 + cx;
        return lattice[k] + (lattice[k + 1] - lattice[k]) * fx;
      };
      const low = row(0, 0) + (row(1, 0) - row(0, 0)) * fy, high = row(0, 1) + (row(1, 1) - row(0, 1)) * fy;
      height[i] += weight * (low + (high - low) * fz);
    }
  }
  const data = new Uint8Array(n ** 3 * 4);
  const read = (x: number, y: number, z: number) => height[((z & 63) * n + (y & 63)) * n + (x & 63)];
  const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v * 255)));
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) {
    data[i] = byte(0.5 + (read(x + 1, y, z) - read(x - 1, y, z)) * 2);
    data[i + 1] = byte(0.5 + (read(x, y + 1, z) - read(x, y - 1, z)) * 2);
    data[i + 2] = byte(0.5 + (read(x, y, z + 1) - read(x, y, z - 1)) * 2);
    data[i + 3] = byte(0.5 + (read(x, y, z) - 0.5) * 1.6);
  }
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

let shared: THREE.Data3DTexture | null = null;
/** The one noise volume that every world shares. */
export const grain = (): THREE.Data3DTexture => (shared ??= grainVolume());
