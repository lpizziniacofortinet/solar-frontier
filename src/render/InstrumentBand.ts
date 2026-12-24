import * as THREE from 'three';
import type { Hit } from '../cockpit/Cockpit';
import { CONSOLE, VIEW } from '../cockpit/config';
import type { Display, Displays, RadioDisplays } from '../cockpit/CockpitScreens';

const RIM = 8;
interface Item { display: Display; mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; x: number; y: number; w: number; h: number }

/** The cockpit's own displays along the foot of the outside view, and the pilot's aiming point inside. */
export class InstrumentBand {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private readonly band = new THREE.Group();
  private readonly back: THREE.Mesh;
  private readonly items: Item[] = [];
  /** The radio at the top left, wherever the one in the cabin is out of sight: lying, and upright beside the lower console. */
  private readonly radio: Item[] = [];
  private shown: Item | null = null;
  private readonly dot: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private height = 1;
  /** Top of the band in pixels from the top of the view. */
  top = 0;

  constructor(displays: Displays, radio: RadioDisplays) {
    const plane = new THREE.PlaneGeometry(1, 1);
    const flat = (material: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, ...material });
    this.back = new THREE.Mesh(plane, flat({ color: 0x12181b }));
    this.band.add(this.back);
    for (const display of [displays.strip, displays.left, displays.centre, displays.right, displays.keys]) {
      const mesh = new THREE.Mesh(plane, flat({ map: display.texture }));
      mesh.renderOrder = 1;
      this.items.push({ display, mesh, x: 0, y: 0, w: 1, h: 1 });
      this.band.add(mesh);
    }
    for (const display of [radio.wide, radio.tall]) {
      const mesh = new THREE.Mesh(plane, flat({ map: display.texture, transparent: true, opacity: 0 }));
      mesh.renderOrder = 3;
      this.radio.push({ display, mesh, x: 0, y: 0, w: 1, h: 1 });
      this.scene.add(mesh);
    }
    this.dot = new THREE.Mesh(new THREE.RingGeometry(4, 5.6, 24), flat({ color: 0xffffff, transparent: true, opacity: 0.55 }));
    this.scene.add(this.band, this.dot);
  }

  resize(width: number, height: number): void {
    this.height = height;
    Object.assign(this.camera, { right: width, top: height });
    this.camera.updateProjectionMatrix();
    const [strip, left, centre, right, keys] = this.items;
    const ratio = [left, centre, right].reduce((s, i) => s + i.display.width / i.display.height, 0);
    const across = Math.min(width - 24, 1180, height * 0.175 * ratio) - RIM * 2;
    const h = (across - RIM * 2) / ratio, sh = across * strip.display.height / strip.display.width, kh = across * keys.display.height / keys.display.width;
    const total = sh + h + kh + RIM * 4, x0 = (width - across) / 2;
    this.top = height - total;
    const place = (i: Item, x: number, y: number, w: number, ih: number) => {
      Object.assign(i, { x, y, w, h: ih });
      i.mesh.scale.set(w, ih, 1);
      i.mesh.position.set(x + w / 2, height - y - ih / 2, 0);
    };
    let y = this.top + RIM;
    place(strip, x0, y, across, sh);
    y += sh + RIM;
    let x = x0;
    for (const i of [left, centre, right]) { const w = h * i.display.width / i.display.height; place(i, x, y, w, h); x += w + RIM; }
    place(keys, x0, y + h + RIM, across, kh);
    const [wide, tall] = this.radio, ww = Math.min(440, width * 0.42), ratioOf = (i: Item) => i.display.height / i.display.width;
    place(wide, 14, 14, ww, ww * ratioOf(wide));
    // Beside the console, as far as the window leaves room.
    const console = Math.min(height * VIEW.lean * CONSOLE.screen[0] / CONSOLE.screen[1], width * 0.96), tw = Math.min(300, Math.max(172, (width - console) / 2 - 14), (height * 0.8) / ratioOf(tall));
    place(tall, 8, 8, tw, tw * ratioOf(tall));
    this.back.scale.set(across + RIM * 2, total, 1);
    this.back.position.set(width / 2, total / 2, 0);
    this.dot.position.set(width / 2, height / 2, 0);
  }

  /** `aiming` shows the point at the middle of the view that presses keys while the mouse looks round. */
  update(external: boolean, aiming: boolean, over: boolean, radio: 'wide' | 'tall' | null, dt: number): void {
    this.shown = radio && this.radio[radio === 'wide' ? 0 : 1];
    for (const i of this.radio) {
      const { material } = i.mesh, to = i === this.shown ? 1 : 0;
      material.opacity += (to - material.opacity) * (1 - Math.exp(-dt * 12));
      i.mesh.visible = material.opacity > 0.02;
    }
    this.band.visible = external;
    this.dot.visible = aiming;
    this.dot.scale.setScalar(over ? 1.7 : 1);
    this.dot.material.color.set(over ? 0xffb547 : 0xffffff);
    this.dot.material.opacity = over ? 1 : 0.5;
  }

  pick(x: number, y: number): Hit | null {
    for (const i of [...(this.shown ? [this.shown] : []), ...(this.band.visible ? this.items : [])]) {
      if (x < i.x || x > i.x + i.w || y < i.y || y > i.y + i.h) continue;
      const spot = i.display.at((x - i.x) / i.w, 1 - (y - i.y) / i.h);
      return spot && { display: i.display, spot };
    }
    return null;
  }
  /** Whether a point lies on the band, so that a press there does not steer. */
  covers(y: number): boolean { return y > this.top && y <= this.height; }
}
