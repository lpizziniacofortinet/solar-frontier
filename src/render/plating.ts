import * as THREE from 'three';

/** Paint and panelling, drawn once: seams, rivets, hatches, wear and stencils. Covers 8 metres. */
function drawPlating(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 1024;
  let seed = 41;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const sheet = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    return canvas.getContext('2d')!;
  };
  const paint = sheet(), relief = sheet();
  paint.fillStyle = '#d6d8d6'; paint.fillRect(0, 0, size, size);
  relief.fillStyle = '#808080'; relief.fillRect(0, 0, size, size);
  // Cut the sheet into plates by repeated splitting.
  const plates: [number, number, number, number][] = [];
  const split = (x: number, y: number, w: number, h: number, depth: number) => {
    if (depth === 0 || (depth < 3 && random() < 0.25) || Math.min(w, h) < 80) { plates.push([x, y, w, h]); return; }
    const at = Math.round((0.3 + random() * 0.4) * 16) / 16;
    if (w > h) { split(x, y, w * at, h, depth - 1); split(x + w * at, y, w * (1 - at), h, depth - 1); }
    else { split(x, y, w, h * at, depth - 1); split(x, y + h * at, w, h * (1 - at), depth - 1); }
  };
  split(0, 0, size, size, 6);
  for (const [x, y, w, h] of plates) {
    const tone = 196 + random() * 34;
    paint.fillStyle = `rgb(${tone},${tone + 2},${tone})`;
    paint.fillRect(x, y, w, h);
    const pick = random();
    if (pick < 0.12) { // vent
      for (let v = y + 16; v < y + h - 14; v += 13) {
        paint.fillStyle = '#3b4144'; paint.fillRect(x + 16, v, w - 32, 6);
        relief.fillStyle = '#383838'; relief.fillRect(x + 16, v, w - 32, 6);
      }
    } else if (pick < 0.24) { // darker service hatch
      paint.fillStyle = '#8f979a'; paint.fillRect(x + 12, y + 12, w - 24, h - 24);
      relief.fillStyle = '#a2a2a2'; relief.fillRect(x + 12, y + 12, w - 24, h - 24);
    } else if (pick < 0.29) { // stencil bars
      paint.fillStyle = '#b5622a';
      for (let i = 0; i < 3; i++) paint.fillRect(x + 18 + i * 14, y + 18, 7, 26);
    }
    paint.strokeStyle = '#5b6265'; paint.lineWidth = 3; paint.strokeRect(x, y, w, h);
    relief.strokeStyle = '#303030'; relief.lineWidth = 5; relief.strokeRect(x, y, w, h);
    relief.fillStyle = '#b0b0b0'; paint.fillStyle = '#7f8689';
    for (let r = x + 10; r < x + w - 6; r += 26) for (const c of [paint, relief]) { c.fillRect(r, y + 8, 3, 3); c.fillRect(r, y + h - 11, 3, 3); }
    // Streaks of wear run aft.
    if (random() < 0.5) {
      const g = paint.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, 'rgba(60,54,48,0.28)'); g.addColorStop(1, 'rgba(60,54,48,0)');
      paint.fillStyle = g; paint.fillRect(x + random() * w * 0.7, y, 6 + random() * 24, h);
    }
  }
  const texture = (c: CanvasRenderingContext2D) => {
    const t = new THREE.CanvasTexture(c.canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const map = texture(paint);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bump: texture(relief) };
}

/** Lay the panel sheet over flat-shaded triangles, seen along whichever axis each one faces. */
export function wrapPanels(source: THREE.BufferGeometry, metres = 8): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source;
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    let nx = 0, ny = 0, nz = 0;
    for (let k = 0; k < 3; k++) { nx += Math.abs(n.getX(i + k)); ny += Math.abs(n.getY(i + k)); nz += Math.abs(n.getZ(i + k)); }
    for (let k = i; k < i + 3; k++) {
      const [u, v] = nz > nx && nz > ny ? [p.getX(k), p.getY(k)] : nx > ny ? [p.getY(k), p.getZ(k)] : [p.getX(k), p.getZ(k)];
      uv.set([u / metres + 0.13, v / metres], k * 2);
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

let sheet: ReturnType<typeof drawPlating> | null = null;
/** The one sheet of hull plates that ships, stations and ports share. */
export const plating = () => (sheet ??= drawPlating());

/** Painted plate for large structures, in the finish of the ship's own hull. */
export const plated = (color: number, roughness: number, metalness = 0.2, bumpScale = 2): THREE.MeshStandardMaterial => {
  const { map, bump } = plating();
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, map, bumpMap: bump, bumpScale, flatShading: true });
};
