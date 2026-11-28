// Keyboard and mouse: held keys become an axis, the mouse can fly the stick,
// and the wheel is the throttle. Every source of input lands in one `state`
// object the flight model reads, so shots and autopilot can drive it too.
import { clamp } from './math.js';

const BINDINGS = {
  pitchUp: ['KeyS', 'ArrowDown'],
  pitchDown: ['KeyW', 'ArrowUp'],
  rollLeft: ['KeyA', 'ArrowLeft'],
  rollRight: ['KeyD', 'ArrowRight'],
  yawLeft: ['KeyQ'],
  yawRight: ['KeyE'],
  throttleUp: ['ShiftLeft', 'ShiftRight', 'Equal'],
  throttleDown: ['ControlLeft', 'ControlRight', 'Minus'],
  fire: ['Space'],
  view: ['KeyC'],
  reset: ['KeyR'],
  pause: ['Escape', 'KeyP'],
  map: ['KeyM'],
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.mouse = { x: 0, y: 0, down: false, inside: false, dragX: 0, dragY: 0 };
    this.useMouse = false;
    this.throttleAxis = 0;
    window.addEventListener('keydown', this.onKeyDown.bind(this));
    window.addEventListener('keyup', this.onKeyUp.bind(this));
    window.addEventListener('blur', () => this.down.clear());
    canvas.addEventListener('mousemove', this.onMouseMove.bind(this));
    canvas.addEventListener('mousedown', this.onMouseDown.bind(this));
    window.addEventListener('mouseup', this.onMouseUp.bind(this));
    canvas.addEventListener('wheel', this.onWheel.bind(this), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  onKeyDown(e) {
    if (e.repeat) return;
    this.down.add(e.code);
    this.pressed.add(e.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  }

  onKeyUp(e) {
    this.down.delete(e.code);
  }

  onMouseMove(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse.x = (e.clientX - rect.left) / rect.width;
    this.mouse.y = (e.clientY - rect.top) / rect.height;
    this.mouse.inside = true;
    if (this.mouse.down) this.useMouse = true;
  }

  onMouseDown(e) {
    this.mouse.down = true;
    this.useMouse = true;
    e.preventDefault();
  }

  onMouseUp() {
    this.mouse.down = false;
    this.mouse.dragX = 0;
    this.mouse.dragY = 0;
  }

  onWheel(e) {
    e.preventDefault();
    this.throttleAxis = clamp(this.throttleAxis - Math.sign(e.deltaY) * 0.08, -1, 1);
  }

  held(action) {
    const keys = BINDINGS[action];
    if (!keys) return false;
    for (const k of keys) if (this.down.has(k)) return true;
    return false;
  }

  /** True once per key press, for commands that must not repeat. */
  once(action) {
    const keys = BINDINGS[action];
    if (!keys) return false;
    for (const k of keys) if (this.pressed.has(k)) return true;
    return false;
  }

  /** The axis the flight model consumes this frame. */
  read() {
    let roll = 0;
    let pitch = 0;
    let yaw = 0;
    if (this.held('rollLeft')) roll -= 1;
    if (this.held('rollRight')) roll += 1;
    if (this.held('pitchUp')) pitch += 1;
    if (this.held('pitchDown')) pitch -= 1;
    if (this.held('yawLeft')) yaw -= 1;
    if (this.held('yawRight')) yaw += 1;
    // Mouse: hold the left button and steer toward the pointer like a stick.
    if (this.useMouse && this.mouse.down) {
      roll = clamp((this.mouse.x - 0.5) * 2.4, -1, 1);
      pitch = clamp(-(this.mouse.y - 0.5) * 2.4, -1, 1);
    }
    let throttle = 0;
    if (this.held('throttleUp')) throttle += 1;
    if (this.held('throttleDown')) throttle -= 1;
    throttle += this.throttleAxis;
    this.throttleAxis *= 0.55;
    if (Math.abs(this.throttleAxis) < 0.01) this.throttleAxis = 0;
    return { roll, pitch, yaw, throttle: clamp(throttle, -1, 1), fire: this.held('fire') };
  }

  /** Call at the end of each frame so `once` sees every key exactly once. */
  endFrame() {
    this.pressed.clear();
  }
}
