import * as THREE from 'three';

/**
 * Things full of holes, drawn as flat sheets with a picture of what is there and what is not: gratings, braced
 * frames, wire mesh, and plates torn from a hull. Modelled bar by bar they would cost far more.
 */
export type Cutout = 'grate' | 'web' | 'mesh' | 'torn';
export const CUT_PARTS: ReadonlySet<string> = new Set<Cutout>(['grate', 'web', 'mesh']);

const SIZE = 256;
const maps = new Map<Cutout, THREE.CanvasTexture>();

/** White where there is metal. */
function draw(kind: Cutout): THREE.CanvasTexture {
  const c = document.createElement('canvas').getContext('2d')!, n = SIZE;
  c.canvas.width = c.canvas.height = n;
  c.fillStyle = '#000'; c.fillRect(0, 0, n, n);
  c.fillStyle = c.strokeStyle = '#fff';
  const line = (x0: number, y0: number, x1: number, y1: number, w: number) => { c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
  if (kind === 'grate') {
    // Bearing bars close together, tied by a few rods, in a frame.
    for (let i = 0; i < 8; i++) c.fillRect(i * 32 + 10, 0, 12, n);
    for (let i = 0; i < 4; i++) c.fillRect(0, i * 64 + 28, n, 8);
    c.fillRect(0, 0, n, 8); c.fillRect(0, n - 8, n, 8); c.fillRect(0, 0, 8, n); c.fillRect(n - 8, 0, 8, n);
  } else if (kind === 'web') {
    // One bay of a truss: chords along two edges, a post, and crossed braces with plates where they meet.
    c.fillRect(0, 0, n, 22); c.fillRect(0, n - 22, n, 22); c.fillRect(0, 0, 9, n); c.fillRect(n - 9, 0, 9, n);
    line(0, 10, n, n - 10, 15); line(0, n - 10, n, 10, 15);
    c.fillRect(n / 2 - 20, n / 2 - 20, 40, 40);
    for (const x of [0, n]) for (const y of [0, n]) { c.beginPath(); c.arc(x, y, 44, 0, 7); c.fill(); }
  } else if (kind === 'mesh') {
    for (let i = 0; i < 16; i++) { const w = i % 8 ? 4 : 9; c.fillRect(i * 16 + 8 - w / 2, 0, w, n); c.fillRect(0, i * 16 + 8 - w / 2, n, w); }
  } else {
    // A plate with a jagged edge, a bite out of it and rows of empty rivet holes.
    const near = (i: number) => { const s = Math.sin(i * 127.1 + 4.7) * 43758.5453; return s - Math.floor(s); };
    c.beginPath();
    for (let i = 0; i < 38; i++) { const a = (i / 38) * Math.PI * 2, box = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), r = n * 0.47 * Math.min(1.25, box) * (0.62 + 0.36 * near(i)); c.lineTo(n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r); }
    c.closePath(); c.fill();
    c.fillStyle = '#000';
    for (let i = 0; i < 9; i++) { c.beginPath(); c.arc(40 + i * 22, 92, 3.4, 0, 7); c.arc(40 + i * 22, 170, 3.4, 0, 7); c.fill(); }
    for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(near(i + 60) * n, near(i + 70) * n, 6 + 16 * near(i + 80), 0, 7); c.fill(); }
  }
  const t = new THREE.CanvasTexture(c.canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function cutoutMap(kind: Cutout): THREE.CanvasTexture {
  let t = maps.get(kind);
  if (!t) maps.set(kind, t = draw(kind));
  return t;
}

/** Metal with holes. Give it to `weathered`, or call `cutsOut` from its own shader hook. */
export const cutout = (kind: Cutout, color: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
  color, roughness: 0.6, metalness: 0.35, flatShading: true, side: THREE.DoubleSide, alphaMap: cutoutMap(kind), alphaToCoverage: true,
});

/**
 * Near by the holes have sharp edges. Far off, where they are smaller than a pixel, the metal covers part of each
 * pixel instead of flickering or vanishing. The smoothing of edges on the screen does the rest.
 */
export function cutsOut(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', /* glsl */ `
    #ifdef USE_ALPHAMAP
    {
      float texels = max(length(dFdx(vAlphaMapUv)), length(dFdy(vAlphaMapUv))) * ${SIZE}.0;
      float sharp = clamp((diffuseColor.a - 0.5) / max(texels, 0.08) + 0.5, 0.0, 1.0);
      diffuseColor.a = mix(sharp, diffuseColor.a, smoothstep(0.8, 2.5, texels));
      if (diffuseColor.a < 0.04) discard;
    }
    #endif`);
}
