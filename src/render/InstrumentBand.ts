import * as THREE from 'three';
import type { Hit } from '../cockpit/Cockpit';
import type { Display, Displays } from '../cockpit/CockpitScreens';

const RIM = 8;

/** The cockpit's own displays along the foot of the outside view, and the pilot's aiming point inside. */
export class InstrumentBand {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private readonly band = new THREE.Group();
  private readonly back: THREE.Mesh;
  private readonly items: { display: Display; mesh: THREE.Mesh; x: number; y: number; w: number; h: number }[] = [];
  private readonly dot: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private height = 1;
  /** Top of the band in pixels from the top of the view. */
  top = 0;

  constructor(displays: Displays) {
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
    const place = (i: InstrumentBand['items'][number], x: number, y: number, w: number, ih: number) => {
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
    this.back.scale.set(across + RIM * 2, total, 1);
    this.back.position.set(width / 2, total / 2, 0);
    this.dot.position.set(width / 2, height / 2, 0);
  }

  /** `aiming` shows the point at the middle of the view that presses keys while the mouse looks round. */
  update(external: boolean, aiming: boolean, over: boolean): void {
    this.band.visible = external;
    this.dot.visible = aiming;
    this.dot.scale.setScalar(over ? 1.7 : 1);
    this.dot.material.color.set(over ? 0xffb547 : 0xffffff);
    this.dot.material.opacity = over ? 1 : 0.5;
  }

  pick(x: number, y: number): Hit | null {
    for (const i of this.items) {
      if (x < i.x || x > i.x + i.w || y < i.y || y > i.y + i.h) continue;
      const spot = i.display.at((x - i.x) / i.w, 1 - (y - i.y) / i.h);
      return spot && { display: i.display, spot };
    }
    return null;
  }
  /** Whether a point lies on the band, so that a press there does not steer. */
  covers(y: number): boolean { return y > this.top && y <= this.height; }
}
