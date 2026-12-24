import * as THREE from 'three';
import { CONSOLE, VIEW } from './config';
import { panelFrames } from './CockpitGeometry';

const rad = THREE.MathUtils.degToRad;
const clamp = THREE.MathUtils.clamp;

/** The pilot's head: looks round with the mouse, zooms with the wheel and leans in to the lower console. */
export class CockpitCamera {
  /** Head angles in radians: positive yaw is left, positive pitch is up. */
  private yaw = 0;
  private pitch = 0;
  private shownYaw = 0;
  private shownPitch = 0;
  private zoom = 1;
  private shownZoom = 1;
  /** 0 sitting back, 1 at the console. */
  private lean = 0;
  leaning = false;
  /** Set in low flight. */
  low = false;
  private height = 0;
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  fov = VIEW.fov;
  private readonly consoleAt = new THREE.Vector3();
  private readonly consoleTurn = new THREE.Quaternion();
  private readonly towards = new THREE.Vector3();

  constructor() {
    const frame = panelFrames().console;
    frame.decompose(this.consoleAt, this.consoleTurn, new THREE.Vector3());
    this.towards.setFromMatrixColumn(frame, 2);
  }

  /** Turn the head by a mouse movement in pixels. */
  look(dx: number, dy: number, sensitivity: number): void {
    const k = 0.0022 * sensitivity * this.shownZoom;
    this.yaw = clamp(this.yaw - dx * k, -rad(VIEW.yawLimit), rad(VIEW.yawLimit));
    this.pitch = clamp(this.pitch - dy * k, -rad(VIEW.down), rad(VIEW.up));
  }
  zoomBy(steps: number): void { this.zoom = clamp(this.zoom * Math.pow(1.1, steps), VIEW.narrowest / VIEW.fov, 1); }
  recentre(): void { this.yaw = this.pitch = 0; this.zoom = 1; }
  get turned(): boolean { return Math.abs(this.yaw) + Math.abs(this.pitch) > 0.02 || this.zoom < 0.99; }

  update(aspect: number, dt: number): void {
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    this.shownYaw += (this.yaw - this.shownYaw) * ease(22);
    this.shownPitch += (this.pitch - this.shownPitch) * ease(22);
    this.shownZoom += (this.zoom - this.shownZoom) * ease(12);
    this.lean += ((this.leaning ? 1 : 0) - this.lean) * ease(9);
    if (Math.abs(this.lean - (this.leaning ? 1 : 0)) < 0.001) this.lean = this.leaning ? 1 : 0;

    this.height += ((this.low ? 1 : 0) - this.height) * ease(1.5);

    // Narrow windows get a taller view, so that both outer displays stay in sight.
    const wide = 2 * Math.atan(Math.tan(rad(VIEW.leastAcross / 2)) / aspect);
    const rest = Math.min(rad(100), Math.max(rad(VIEW.fov), wide));
    const sitting = 2 * Math.atan(Math.tan(rest / 2) * this.shownZoom);
    this.quaternion.setFromEuler(new THREE.Euler(this.shownPitch + rad(VIEW.pitch + VIEW.risePitch * this.height), this.shownYaw, 0, 'YXZ'));
    this.position.set(0, VIEW.rise * this.height, 0);

    const fov = sitting + (rad(VIEW.fov) - sitting) * this.lean;
    if (this.lean > 0) {
      const [w, h] = CONSOLE.screen, reach = Math.tan(rad(VIEW.fov) / 2) * 2;
      const distance = Math.max(h / VIEW.lean / reach, w / 0.96 / (reach * aspect));
      this.quaternion.slerp(this.consoleTurn, this.lean);
      this.position.lerp(this.consoleAt.clone().addScaledVector(this.towards, distance), this.lean);
    }
    this.fov = THREE.MathUtils.radToDeg(fov);
  }
}
