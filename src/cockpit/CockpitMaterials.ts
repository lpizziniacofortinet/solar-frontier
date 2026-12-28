import * as THREE from 'three';
import { takesShade } from '../render/ContactShade';
import { FONT } from './CockpitScreens';
import { INK, LOOK } from './config';

export type Finish = 'frame' | 'panel' | 'trim' | 'steel' | 'accent' | 'quilt' | 'label' | 'cyan' | 'amber' | 'red' | 'dim';
/** Finishes that glow by themselves or lie flat on others. */
export const FLAT: readonly Finish[] = ['label', 'cyan', 'amber', 'red', 'dim'];

/** Small, repeatable random numbers, so that the cockpit is the same on every visit. */
export function dice(seed: number): () => number {
  return () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
}

const sheet = (size: number, fill = '#808080') => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.fillStyle = fill;
  c.fillRect(0, 0, size, size);
  return c;
};
const texture = (c: CanvasRenderingContext2D, color = false) => {
  const t = new THREE.CanvasTexture(c.canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
/** Draw something near the edge of a sheet on the opposite edge too, so that the sheet repeats without seams. */
const wrapped = (size: number, x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
  for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
    if (x + dx > -r && x + dx < size + r && y + dy > -r && y + dy < size + r) draw(x + dx, y + dy);
  }
};

/**
 * Painted metal. `map` is stain and scuff, `relief` is the orange-peel of sprayed paint with fine
 * scratches. `rough` holds roughness in green, and in blue how easily the paint chips there.
 * One sheet covers 0.8 metres.
 */
function wornPaint(): { map: THREE.Texture; relief: THREE.Texture; rough: THREE.Texture } {
  const size = 1024, random = dice(71);
  const paint = sheet(size, '#e4e5e3'), relief = sheet(size), rough = sheet(size, 'rgb(0,190,90)');
  const cloud = (c: CanvasRenderingContext2D, count: number, least: number, most: number, tints: string[], strength: number) => {
    for (let i = 0; i < count; i++) {
      const r = least + random() * (most - least), tint = tints[Math.floor(random() * tints.length)];
      wrapped(size, random() * size, random() * size, r, (x, y) => {
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${tint},${strength})`); g.addColorStop(1, `rgba(${tint},0)`);
        c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
      });
    }
  };
  // Uneven tone, then grime, then patches that hands have polished.
  cloud(paint, 70, 60, 220, ['255,255,252', '150,152,150', '120,116,106'], 0.12);
  cloud(paint, 50, 14, 60, ['92,86,74'], 0.13);
  cloud(rough, 60, 40, 170, ['0,235,90', '0,120,90'], 0.3);
  cloud(rough, 420, 6, 34, ['0,190,235', '0,190,0'], 0.4);
  cloud(rough, 1500, 2, 8, ['0,150,255', '0,220,0'], 0.4);
  // Specks and the skin of the paint.
  const skin = relief.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) skin.data[i * 4] = skin.data[i * 4 + 1] = skin.data[i * 4 + 2] = 118 + random() * 20;
  relief.putImageData(skin, 0, 0);
  for (let i = 0; i < 900; i++) {
    paint.fillStyle = `rgba(${random() < 0.5 ? '250,250,246' : '70,68,62'},${0.08 + random() * 0.22})`;
    paint.fillRect(random() * size, random() * size, 1 + random() * 2, 1 + random() * 2);
  }
  // Scratches, mostly along the length of a part, as things have slid past.
  for (let i = 0; i < 260; i++) {
    const a = random() < 0.7 ? (random() - 0.5) * 0.35 : random() * 7, l = 10 + random() ** 2 * 170, deep = random() < 0.12;
    const x1 = Math.cos(a) * l, y1 = Math.sin(a) * l;
    wrapped(size, random() * size, random() * size, l, (x, y) => {
      for (const [c, style, w] of [
        [paint, deep ? 'rgba(226,230,230,0.65)' : `rgba(${i % 3 ? '252,253,250' : '66,64,58'},0.16)`, deep ? 1.7 : 1],
        [relief, 'rgba(30,30,30,0.5)', deep ? 2 : 1], [rough, deep ? 'rgba(0,70,255,0.9)' : 'rgba(0,120,90,0.3)', deep ? 2 : 1.5],
      ] as const) { c.strokeStyle = style; c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(x + x1, y + y1); c.stroke(); }
    });
  }
  return { map: texture(paint, true), relief: texture(relief), rough: texture(rough) };
}

/** Long fine lines of brushed or machined metal: relief in red, roughness in green. */
function brushed(): THREE.Texture {
  const size = 512, c = sheet(size), random = dice(5);
  for (let i = 0; i < 2600; i++) {
    const v = Math.round(90 + random() * 90), y = random() * size;
    c.fillStyle = `rgba(${v},${v},${v},0.35)`;
    c.fillRect(random() * size - 200, y, 200 + random() * 400, 1);
  }
  return texture(c);
}

/** Fine leathery grain for the padding and plastics. */
function grain(): THREE.Texture {
  const c = sheet(256), random = dice(9);
  for (let i = 0; i < 5000; i++) {
    c.fillStyle = `rgba(${random() < 0.5 ? '40,40,40' : '210,210,210'},0.22)`;
    c.beginPath(); c.arc(random() * 256, random() * 256, 1 + random() * 1.6, 0, 7); c.fill();
  }
  return texture(c);
}

/** Insulating blanket: woven cloth sewn into squares of a tenth of a metre. */
function quilting(): { map: THREE.Texture; relief: THREE.Texture } {
  const size = 1024, cells = 8, side = size / cells, random = dice(33);
  const relief = sheet(size), map = sheet(size, '#e8e5dc');
  const puff = relief.createImageData(size, size), cloth = map.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x % side) / side, v = (y % side) / side, i = (y * size + x) * 4;
    const pillow = Math.pow(Math.sin(u * Math.PI) * Math.sin(v * Math.PI), 0.4);
    const weave = ((x >> 1) + (y >> 1)) % 2 ? 5 : -5, wrinkle = Math.sin((u + v * 0.3) * 21 + y * 0.02) * 5 * (1 - pillow);
    puff.data[i] = puff.data[i + 1] = puff.data[i + 2] = 40 + pillow * 180 + weave + wrinkle;
    const tone = 206 + pillow * 24 + weave * 0.8 + random() * 8;
    cloth.data[i] = tone; cloth.data[i + 1] = tone - 3; cloth.data[i + 2] = tone - 12;
    puff.data[i + 3] = cloth.data[i + 3] = 255;
  }
  relief.putImageData(puff, 0, 0); map.putImageData(cloth, 0, 0);
  // Stitches along the seams.
  map.strokeStyle = 'rgba(120,112,96,0.85)'; map.lineWidth = 2; map.setLineDash([9, 5]);
  for (let i = 0; i < cells; i++) {
    for (const o of [-5, 5]) {
      map.beginPath(); map.moveTo(i * side + o, 0); map.lineTo(i * side + o, size); map.stroke();
      map.beginPath(); map.moveTo(0, i * side + o); map.lineTo(size, i * side + o); map.stroke();
    }
  }
  return { map: texture(map, true), relief: texture(relief) };
}

/** Everything written on the cabin itself. A leading "!" is a warning plate and "#" is hazard striping. */
export const LABELS = [
  'EXT LIGHTS', 'CABIN PRESS', 'HEATER', 'WATER RECYC', 'AIR SCRUB', 'BUS A', 'BUS B', 'COMMS', 'ANTENNA', 'SAMPLE BAY', 'SURVEY CAM', 'BEACON',
  'THRUST', 'TRIM', 'LANDING GEAR', 'CIRCUIT BREAKERS', 'LIGHTING', 'DEFROST', 'O2 RESERVE', 'FIRST AID', 'TOOLS', 'RATIONS', 'SUIT LINK', 'FIRE',
  'HX-4 WAYFARER', 'SURVEY & SUPPLY', '!LOCK BEFORE LAUNCH', '!NO STEP', '!MIND YOUR HEAD', '!PULL TO OPEN', '#', 'COOLANT', 'MAIN BUS', 'ATT CTRL', 'FUEL', 'PRESS',
] as const;
export type Label = (typeof LABELS)[number];
export const LABEL_GRID = { columns: 4, rows: 12, aspect: 256 / 85.33 };

/** Letter one place on the sheet of labels. */
function letter(c: CanvasRenderingContext2D, i: number, text: string): void {
  const w = 256, h = 1024 / LABEL_GRID.rows, x = (i % LABEL_GRID.columns) * w, y = Math.floor(i / LABEL_GRID.columns) * h;
  c.clearRect(x, y, w, h);
  if (text === '#') {
    c.save(); c.beginPath(); c.rect(x + 2, y + 2, w - 4, h - 4); c.clip();
    c.fillStyle = '#c98a2b'; c.fillRect(x, y, w, h); c.fillStyle = '#1a1c1d';
    for (let k = -1; k < 6; k++) { c.beginPath(); c.moveTo(x + k * 52, y + h); c.lineTo(x + k * 52 + 26, y + h); c.lineTo(x + k * 52 + 66, y); c.lineTo(x + k * 52 + 40, y); c.fill(); }
    c.restore();
    return;
  }
  const warn = text.startsWith('!'), words = text.replace('!', '');
  c.textAlign = 'center'; c.textBaseline = 'middle';
  let size = 40;
  c.font = `700 ${size}px ${FONT}`;
  size *= Math.min(1, (w - 26) / c.measureText(words).width);
  c.font = `700 ${size}px ${FONT}`;
  if (warn) { c.fillStyle = '#c98a2b'; c.fillRect(x + 4, y + h / 2 - 25, w - 8, 50); c.fillStyle = '#16191a'; } else c.fillStyle = '#d8dcd6';
  c.fillText(words, x + w / 2, y + h / 2 + 2);
}

function lettering(): { sheet: CanvasRenderingContext2D; map: THREE.Texture } {
  const c = sheet(1024, '#000');
  LABELS.forEach((text, i) => letter(c, i, text));
  const map = texture(c, true);
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  return { sheet: c, map };
}

/** What the metal reflects of the cabin itself: dark walls, light from the screens below and lamps above. */
function cabinReflections(gl: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  const panel = (color: number, power: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  room.background = new THREE.Color(0x191b1c);
  panel(0x59666c, 0.8, 7, 2.2, 0, 1.4, -4);
  panel(LOOK.cyanLight, 0.7, 4, 1, 0, -2.2, -3);
  panel(LOOK.amberLight, 3.6, 0.7, 0.35, -1.3, 3.6, -1.4);
  panel(LOOK.amberLight, 3.6, 0.7, 0.35, 1.3, 3.6, -1.4);
  panel(0x777468, 0.9, 5, 1.6, 0, 3.4, 2);
  panel(0x6d6a60, 0.8, 3, 2, 0, 0.2, 4);
  const pmrem = new THREE.PMREMGenerator(gl);
  const map = pmrem.fromScene(room, 0.05).texture;
  pmrem.dispose();
  return map;
}

/** Light from outside, shared by every material in the cabin. Directions and places are in the cabin's own axes. */
export const cabinUniforms = () => ({
  uToCabin: { value: new THREE.Matrix3() },
  uEye: { value: new THREE.Vector3() },
  uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunSeen: { value: 0 },
  /** The nearest world: where it is, the cosine of its apparent radius, and its light. */
  uWorld: { value: new THREE.Vector4(0, -1, 0, 1) }, uWorldLight: { value: new THREE.Vector3() },
  /** Light from an open sky, all round. */
  uSky: { value: new THREE.Vector3() },
  /** Sunlight thrown back by the patch it falls on. */
  uPatch: { value: new THREE.Vector3() }, uPatchLight: { value: new THREE.Vector3() },
});
export type CabinUniforms = ReturnType<typeof cabinUniforms>;

const OUTSIDE = /* glsl */ `
uniform mat3 uToCabin; uniform vec3 uEye, uSun, uWorldLight, uSky, uPatch, uPatchLight; uniform vec4 uWorld; uniform float uSunSeen;
/** How much of what a ray meets is window, softened for rough metal. */
float windowAt(vec3 d, float soft) {
  float w = 0.06 + soft * 0.5;
  return smoothstep(-0.30 - w, -0.30 + w, d.y) * (1.0 - smoothstep(0.42 - w, 0.42 + w, d.y)) * (1.0 - smoothstep(0.25 - w, 0.25 + w, d.z));
}
vec3 outsideAt(vec3 d, float soft) {
  float w = 0.02 + soft * 0.6;
  return windowAt(d, soft) * (uSky + uWorldLight * smoothstep(uWorld.w - w, uWorld.w + w, dot(d, uWorld.xyz)));
}`;

/** Everything the cockpit is made of. Each finish is one material, so each is one draw call. */
export class CockpitMaterials {
  readonly finish: Record<Finish, THREE.Material>;
  readonly glass: THREE.ShaderMaterial;
  readonly light = cabinUniforms();
  private readonly env: THREE.Texture;
  private readonly labels = lettering();

  constructor(gl: THREE.WebGLRenderer) {
    this.env = cabinReflections(gl);
    const { map, relief, rough } = wornPaint(), quilt = quilting();
    const soft = grain(), lines = brushed();
    const solid = (color: number, roughness: number, metalness: number, chips: number, more: THREE.MeshStandardMaterialParameters = {}) =>
      this.lit(new THREE.MeshStandardMaterial({ color, roughness, metalness, envMap: this.env, vertexColors: true, ...more }), chips);
    const lamp = (color: number, power: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) });
    const paint = { map, bumpMap: relief, bumpScale: 0.35, roughnessMap: rough };
    this.finish = {
      frame: solid(LOOK.frame, 0.72, 0.25, 1, { ...paint, envMapIntensity: 0.75 }),
      panel: solid(LOOK.panel, 0.78, 0.35, 0.8, { ...paint, envMapIntensity: 0.7 }),
      trim: solid(LOOK.trim, 0.8, 0, 0, { bumpMap: soft, bumpScale: 0.6, envMapIntensity: 0.6 }),
      steel: solid(LOOK.steel, 0.42, 1, 0, { roughnessMap: lines, bumpMap: lines, bumpScale: 0.25, envMapIntensity: 1.25 }),
      accent: solid(LOOK.accent, 0.6, 0.1, 1, { ...paint, envMapIntensity: 0.6 }),
      quilt: solid(LOOK.quilt, 0.95, 0, 0, { map: quilt.map, bumpMap: quilt.relief, bumpScale: 5, envMapIntensity: 0.45 }),
      label: this.lit(new THREE.MeshStandardMaterial({ map: this.labels.map, roughness: 0.7, metalness: 0, envMap: this.env, envMapIntensity: 0.6, vertexColors: true,
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0),
      cyan: lamp(LOOK.cyanLight, 0.95), amber: lamp(0xffa63a, 1), red: lamp(0xff5a44, 0.95), dim: lamp(0x1b3a40, 1),
    };
    this.glass = this.windowGlass(rough);
  }

  /** The builder's colour and name plate of the ship that this cabin belongs to. */
  dress(accent: number, name: string): void {
    (this.finish.accent as THREE.MeshStandardMaterial).color.set(accent);
    letter(this.labels.sheet, LABELS.indexOf('HX-4 WAYFARER'), name.toUpperCase());
    this.labels.map.needsUpdate = true;
  }

  /** Lets a finish take the light that comes in from outside, and wear down to bare metal along its edges. */
  private lit(material: THREE.MeshStandardMaterial, chips: number): THREE.MeshStandardMaterial {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.light);
      takesShade(shader);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float shade; attribute vec4 outlook; varying float vShade; varying vec4 vOutlook; varying vec3 vCabin;`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vShade = shade; vOutlook = outlook; vCabin = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying float vShade; varying vec4 vOutlook; varying vec3 vCabin; ${OUTSIDE}`)
        // Reflections turn with the ship.
        .replace('#include <envmap_physical_pars_fragment>', '#define envMapRotation uToCabin\n#include <envmap_physical_pars_fragment>\n#undef envMapRotation')
        .replace('#include <color_fragment>', `
          float bare = 0.0;
          #ifdef USE_ROUGHNESSMAP
            float edge = clamp((vColor.r - 1.0) * 1.6, 0.0, 1.0);
            float chip = texture2D(roughnessMap, vRoughnessMapUv).b + 0.25 * texture2D(roughnessMap, vRoughnessMapUv * 5.3 + 0.2).b;
            bare = ${chips.toFixed(1)} * max(smoothstep(0.42, 0.62, chip * edge), smoothstep(0.93, 1.0, texture2D(roughnessMap, vRoughnessMapUv).b) * 0.8);
          #endif
          diffuseColor.rgb = mix(diffuseColor.rgb * min(vColor.rgb, 1.0) * mix(1.0, 1.25, step(1.01, vColor.r)), vec3(0.50, 0.52, 0.53), bare);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.38, bare);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(metalness, 0.95, bare);')
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          {
            vec3 n = normalize(uToCabin * transformNormalByInverseViewMatrix(geometryNormal, viewMatrix));
            vec3 r = normalize(uToCabin * transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, geometryNormal), viewMatrix));
            irradiance *= vShade; radiance *= 0.25 + 0.75 * vShade;
            // The nearest world and the sky, as far as this spot can see them through the windows.
            vec3 w = uWorld.xyz; float wide = 1.0 - uWorld.w;
            float seen = clamp(vOutlook.w + dot(vOutlook.xyz, w), 0.0, 1.0);
            vec3 incoming = uWorldLight * wide * 2.0 * seen * mix(max(dot(n, w), 0.0), 0.5 + 0.5 * dot(n, w), wide);
            incoming += uSky * max(vOutlook.w + 0.667 * dot(vOutlook.xyz, n), 0.0);
            vec3 to = uPatch - vCabin; float far = length(to);
            incoming += uPatchLight * vShade * (0.35 + 0.65 * max(dot(n, to / far), 0.0)) / (0.35 + far * far);
            irradiance += incoming * PI;
            radiance += outsideAt(r, material.roughness) * smoothstep(0.1, 0.7, vShade)
              + uPatchLight * 0.6 * vShade * pow(max(dot(r, to / far), 0.0), mix(24.0, 2.0, material.roughness)) / (0.35 + far * far);
          }`);
    };
    material.customProgramCacheKey = () => `cabin${chips}`;
    return material;
  }

  /** Window glass: nearly nothing, until the Sun catches the dust and fine scratches on it. */
  private windowGlass(dust: THREE.Texture): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { ...this.light, uDust: { value: dust } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vCabin, vOut; varying vec2 vUv;
        void main() {
          vCabin = position; vUv = uv; vOut = normal;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying vec3 vCabin, vOut; varying vec2 vUv; uniform sampler2D uDust; ${OUTSIDE}
        void main() {
          #include <logdepthbuf_fragment>
          vec3 look = normalize(vCabin - uEye), n = normalize(vOut);
          float specks = texture2D(uDust, vUv * 0.9).b, film = texture2D(uDust, vUv * 0.31 + 0.4).g;
          float dirt = 0.16 * film + 0.28 * smoothstep(0.66, 1.0, specks);
          float ahead = max(dot(look, uSun), 0.0);
          // Dust glows when it lies towards the Sun, and the pane mirrors a little of the lit cabin.
          vec3 c = vec3(1.0, 0.93, 0.82) * uSunSeen * dirt * (0.26 * pow(ahead, 14.0) + 0.04 * pow(ahead, 3.0) + 0.004);
          float grazing = pow(1.0 - abs(dot(look, n)), 4.0);
          vec3 back = reflect(look, n);
          c += (vec3(0.010, 0.022, 0.024) * smoothstep(0.1, -0.7, back.y) + uPatchLight * 0.05) * (0.12 + grazing);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
  }

  /** A lit display. Its cover glass is a separate layer over it. */
  screen(map: THREE.Texture): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({ color: 0x010202, roughness: 0.4, metalness: 0, specularIntensity: 0.12, emissive: new THREE.Color(1, 1, 1).multiplyScalar(LOOK.screens), emissiveMap: map });
  }

  /** Cover glass: a faint mirror image of the cabin behind the pilot, a bright rim, and glints that move with the head. */
  cover(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { ...this.light, uRim: { value: new THREE.Color(INK.cyan) }, uLamp: { value: new THREE.Color(LOOK.amberLight) } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 pane; varying vec3 vCabin, vFront; varying vec4 vPane;
        void main() {
          vCabin = position; vFront = normal; vPane = pane;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying vec3 vCabin, vFront; varying vec4 vPane; // place on the pane from its middle, and half its size, in metres
        uniform vec3 uRim, uLamp; ${OUTSIDE}
        void main() {
          #include <logdepthbuf_fragment>
          vec3 look = normalize(vCabin - uEye), n = normalize(vFront);
          // The glass curves down at its edges, which bends reflections there.
          vec3 across = normalize(cross(vec3(0.0, 1.0, 0.0), n)), up = cross(n, across);
          vec2 q = vPane.xy / vPane.zw; vec2 edge = vPane.zw - abs(vPane.xy);
          vec2 roll = sign(vPane.xy) * exp(-edge / 0.0035);
          vec3 bent = normalize(n + across * (q.x * 0.035 + roll.x * 0.9) + up * (q.y * 0.03 + roll.y * 0.9));
          float mirror = 0.05 + 0.95 * pow(1.0 - max(dot(-look, bent), 0.0), 5.0);
          vec3 r = reflect(look, bent);
          // Where the reflected ray meets the cabin walls.
          vec3 far = max((vec3(1.15, 0.62, 0.92) - vCabin) / r, (vec3(-1.15, -1.1, -1.4) - vCabin) / r);
          vec3 hit = vCabin + r * min(far.x, min(far.y, far.z));
          vec3 seen = vec3(0.030, 0.034, 0.035) * (0.6 + 0.7 * smoothstep(-0.6, 0.6, hit.y));
          // Roof ribs, the two lamps, the light strips by the hatch, and the side windows.
          seen *= 0.7 + 0.6 * smoothstep(0.02, 0.06, abs(fract(hit.z * 2.0) - 0.5));
          for (int s = -1; s <= 1; s += 2) {
            vec3 lamp = vec3(float(s) * 0.33, 0.46, -0.97) - vCabin;
            seen += uLamp * (2.2 * smoothstep(0.9985, 0.9996, dot(normalize(lamp), r)) + 0.12 * smoothstep(0.93, 1.0, dot(normalize(lamp), r)));
            seen += uLamp * 0.7 * smoothstep(0.03, 0.01, abs(hit.x - float(s) * 0.46)) * smoothstep(0.09, 0.05, abs(hit.y - 0.42)) * step(0.9, hit.z);
          }
          float pane = smoothstep(0.98, 1.05, abs(hit.x)) * smoothstep(-0.42, -0.36, hit.y) * smoothstep(0.5, 0.44, hit.y) * smoothstep(0.3, 0.25, hit.z);
          seen = mix(seen, uSky + uWorldLight * smoothstep(uWorld.w - 0.05, uWorld.w + 0.05, dot(r, uWorld.xyz)) + vec3(0.004, 0.006, 0.01), pane);
          vec3 to = hit - uPatch;
          seen += uPatchLight * 1.6 * exp(-dot(to, to) * 5.0);
          vec3 c = seen * mirror;
          // The rim light runs inside the bezel and spills over the edge of the picture.
          float d = min(edge.x, edge.y);
          c += uRim * (0.30 * smoothstep(0.0019, 0.0011, abs(d - 0.0020)) + 0.035 * exp(-d / 0.007));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
  }
}
