import type { ControlInput } from '../core/GameState';
import type { Settings } from '../core/SaveSystem';
import { clamp } from '../sim/math';
import { Gamepad } from './Gamepad';

/** Mouse travel in pixels for full deflection. */
const STICK_RANGE = 260;
const DEAD_ZONE = 0.05;
/** Pixels in one event that no hand could make. */
const SPIKE = 400;

/**
 * Keyboard, mouse and controller. The mouse does two things in flight: it looks round, or it works as a stick,
 * where moving it deflects and the deflection sets a turn rate. One is the rule and the right button
 * gives the other. In the cockpit the rule is looking; outside it is steering.
 * If the browser refuses to capture the pointer, holding a button and dragging does the same job.
 */
export class Input {
  readonly stick = { x: 0, y: 0 };
  readonly pad: Gamepad;
  /** False while the lower console or the menu is open. */
  enabled = false;
  /** Whether the bare mouse steers. */
  steers = false;
  onLook: (dx: number, dy: number) => void = () => {};
  onZoom: (steps: number, x: number, y: number) => void = () => {};
  /** The pointer moved freely over the view. */
  onPoint: (x: number, y: number) => void = () => {};
  /** Returns whether the press landed on something in the cockpit. */
  onPress: (x: number, y: number) => boolean = () => false;
  onDrag: (dx: number, dy: number) => void = () => {};
  private readonly keys = new Set<string>();
  private left = false;
  private right = false;
  private pressing = false;
  private start = { x: 0, y: 0 };

  constructor(private readonly canvas: HTMLCanvasElement, private readonly settings: Settings) {
    this.pad = new Gamepad(settings.pad);
    window.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && !e.altKey) this.keys.add(e.code); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.release());
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // While one button is held, a second one arrives as a move, so read the buttons from every event.
    const buttons = (e: PointerEvent) => {
      const left = (e.buttons & 1) !== 0, right = (e.buttons & 2) !== 0;
      const pressedLeft = left && !this.left, pressedRight = right && !this.right;
      const wasSteering = this.steering;
      this.left = left; this.right = right;
      if (pressedLeft && this.onPress(...this.pointer(e))) this.pressing = true;
      else if (pressedLeft && this.enabled) this.capture();
      if (!left) this.pressing = false;
      if (pressedLeft || pressedRight) this.start = { x: e.clientX, y: e.clientY };
      if (wasSteering && !this.steering) this.centre();
    };
    canvas.addEventListener('pointerdown', (e) => { if (!this.locked) canvas.setPointerCapture(e.pointerId); buttons(e); });
    canvas.addEventListener('pointerup', buttons);
    canvas.addEventListener('pointercancel', () => { this.left = this.right = this.pressing = false; this.centre(); });
    canvas.addEventListener('pointermove', (e) => {
      // Some browsers report a wild jump now and then while the pointer is captured.
      if (this.locked && Math.hypot(e.movementX, e.movementY) > SPIKE) return;
      buttons(e);
      if (this.pressing) this.onDrag(e.movementX, e.movementY);
      else if (this.enabled && this.moving) {
        if (!this.steering) this.onLook(e.movementX, e.movementY);
        else if (this.locked) this.deflect(this.stick.x, this.stick.y, e.movementX, e.movementY);
        // A drag holds the stick at its distance from where it began.
        else this.deflect(0, 0, e.clientX - this.start.x, e.clientY - this.start.y);
      }
      if (!this.locked) this.onPoint(e.clientX, e.clientY);
    });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.onZoom(clamp(e.deltaY / 100, -2, 2), ...this.pointer(e)); }, { passive: false });
    document.addEventListener('pointerlockchange', () => { if (!this.locked) this.centre(); });
  }

  /** Where the pointer is; while it is captured, the middle of the view. */
  private pointer(e: MouseEvent): [number, number] {
    return this.locked ? [this.canvas.clientWidth / 2, this.canvas.clientHeight / 2] : [e.clientX, e.clientY];
  }
  private get moving(): boolean { return this.locked || this.left || this.right; }
  /** The mouse is working as a stick at this moment. */
  get steering(): boolean { return this.enabled && this.moving && !this.pressing && this.steers !== this.right; }
  get locked(): boolean { return document.pointerLockElement === this.canvas; }

  capture(): void {
    if (this.locked || !this.canvas.requestPointerLock) return;
    // Refusal is fine: dragging still works.
    try { Promise.resolve(this.canvas.requestPointerLock() as unknown).catch(() => {}); } catch { /* not allowed here */ }
  }
  free(): void { if (this.locked) document.exitPointerLock(); }

  private deflect(fromX: number, fromY: number, dx: number, dy: number): void {
    const k = this.settings.sensitivity / STICK_RANGE;
    const x = fromX + dx * k, y = fromY + dy * k;
    const l = Math.max(1, Math.hypot(x, y));
    this.stick.x = x / l;
    this.stick.y = y / l;
  }
  centre(): void { this.stick.x = this.stick.y = 0; }
  release(): void { this.keys.clear(); this.centre(); this.left = this.right = this.pressing = false; }

  /** Read the controls for this frame. Close to a berth the arrow keys slide the ship, and turn it only with Shift. */
  read(dt: number, close = false): ControlInput {
    const on = (...codes: string[]) => (this.enabled && codes.some((c) => this.keys.has(c)) ? 1 : 0);
    // A stick left near the middle drifts home, so small nudges do not leave the ship turning.
    if (this.locked && Math.hypot(this.stick.x, this.stick.y) < 0.3) {
      const k = Math.exp(-dt * 2.5);
      this.stick.x *= k;
      this.stick.y *= k;
    }
    const curve = (v: number) => {
      const a = Math.max(0, Math.abs(v) - DEAD_ZONE) / (1 - DEAD_ZONE);
      return Math.sign(v) * a * (0.4 + 0.6 * a);
    };
    const x = this.enabled ? curve(this.stick.x) : 0;
    const y = this.enabled ? curve(this.stick.y) * (this.settings.invertY ? -1 : 1) : 0;
    const side = on('KeyA') - on('KeyD');
    const none = { thrust: 0, pitch: 0, yaw: 0, roll: 0, lookX: 0, lookY: 0 }, pad = this.enabled ? this.pad.motion : none;
    const shift = on('ShiftLeft', 'ShiftRight') === 1, slides = close && !shift;
    const across = on('ArrowRight') - on('ArrowLeft'), upward = on('ArrowUp') - on('ArrowDown');
    const rolls = this.settings.sideKeys === 'roll';
    return {
      thrust: clamp(on('KeyW') - on('KeyS') + pad.thrust, -1, 1),
      pitch: clamp(-y + (slides ? 0 : upward) + pad.pitch, -1, 1),
      yaw: clamp(-x + (slides ? 0 : -across) + (rolls ? 0 : side) - pad.yaw, -1, 1),
      roll: clamp(on('KeyQ') - on('KeyE') + (rolls ? side : 0) - pad.roll, -1, 1),
      slide: slides ? clamp(across + pad.lookX, -1, 1) : 0,
      lift: slides ? clamp(upward - pad.lookY, -1, 1) : 0,
      boost: (shift && !close) || (this.enabled && this.pad.boost),
      fire: on('Space') === 1 || (this.enabled && this.pad.fire),
    };
  }
}
