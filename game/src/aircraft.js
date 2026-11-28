// The aircraft: its flight model (throttle, lift, banked turns, stall, drag,
// ground contact) and the two ways the game shows it, a chase view and a cockpit.
import { DEG, RAD, clamp, lerp, wrap360, wrapPi, approach, v3, add, scale, norm, dot, headingVector } from './math.js';
import { heightAt, RUNWAY_Y } from './terrain.js';

export const PLANE = {
  name: 'Kestrel K-7',
  maxSpeed: 128, // m/s at sea level, full throttle
  stallSpeed: 42,
  cruise: 96,
  climbRate: 26,
  rollRate: 2.6, // rad/s at full stick
  maxBank: 68 * DEG,
  gLimit: 7.2,
  fuelBurn: 0.0032, // fraction per second at full throttle
};

export class Aircraft {
  constructor() {
    this.pos = v3(0, 400, -2400);
    this.heading = 0; // degrees, 0 = north (+z)
    this.pitch = 0; // radians, + nose up
    this.roll = 0; // radians, + right wing down
    this.speed = 90;
    this.throttle = 0.72;
    this.fuel = 1;
    this.damage = 0;
    this.stickX = 0;
    this.stickY = 0;
    this.gForce = 1;
    this.stalled = false;
    this.onGround = false;
    this.crashed = false;
    this.rpm = 0.7;
    this.afterburner = 0;
    this.aileron = 0;
    this.elevator = 0;
    this.rudder = 0;
    this.alpha = 0;
  }

  reset(pos, headingDeg, speed = 96, altitude = null) {
    this.pos = v3(pos.x, altitude ?? pos.y, pos.z);
    this.heading = wrap360(headingDeg);
    this.pitch = 0;
    this.roll = 0;
    this.speed = speed;
    this.throttle = 0.72;
    this.fuel = 1;
    this.damage = 0;
    this.crashed = false;
    this.onGround = false;
    this.stalled = false;
    this.gForce = 1;
  }

  get altitude() {
    return this.pos.y;
  }

  get agl() {
    return this.pos.y - heightAt(this.pos.x, this.pos.z);
  }

  /** One physics step. `dt` in seconds, `input` normalised in [-1,1]. */
  step(dt, input) {
    const plane = PLANE;
    this.stickX = approach(this.stickX, input.roll, dt * 5.5);
    this.stickY = approach(this.stickY, input.pitch, dt * 5.5);
    this.rudder = approach(this.rudder, input.yaw, dt * 5);
    this.throttle = clamp(this.throttle + input.throttle * dt * 0.55, 0.15, 1);

    const airspeed = this.speed;
    const lift = clamp((airspeed - plane.stallSpeed * 0.55) / (plane.stallSpeed * 0.9), 0.05, 1.35);
    this.stalled = airspeed < plane.stallSpeed && this.pitch > 0.04;

    // Roll: the stick rolls, and letting go of a banked aircraft keeps the bank
    // unless the pilot levels it, so turn discipline matters.
    this.aileron = this.stickX;
    this.roll = clamp(this.roll + this.stickX * plane.rollRate * dt * (0.55 + lift * 0.6), -1.15, 1.15);
    if (Math.abs(this.stickX) < 0.05) this.roll = approach(this.roll, 0, dt * 0.42);

    // Pitch: the elevator pulls the nose, and a fast aircraft answers harder.
    const authority = clamp(airspeed / 110, 0.35, 1.3);
    const pitchInput = this.stickY * (this.stalled ? 0.35 : 1);
    this.pitch = clamp(this.pitch + pitchInput * dt * 1.05 * authority, -0.62, 0.55);
    if (Math.abs(this.stickY) < 0.05) this.pitch = approach(this.pitch, 0, dt * 0.34);

    // Turn rate from bank: a 60 degree bank gives a hard, fast turn and costs speed.
    const bank = this.roll;
    const turn = Math.tan(clamp(bank, -1.2, 1.2)) * 1.15 * clamp(airspeed / 110, 0.4, 1.25);
    this.heading = wrap360(this.heading + (turn + this.rudder * 0.06) * RAD * dt);

    // Speed: thrust against drag, and the bank's induced drag.
    const thrust = this.throttle * 1.0;
    const drag = 0.42 + Math.abs(this.pitch) * 0.7 + Math.abs(bank) * 0.55 + (this.fuel <= 0 ? 0.9 : 0);
    const target = plane.maxSpeed * clamp(thrust / drag, 0.28, 1);
    this.speed += (target - this.speed) * clamp(dt * 0.55, 0, 1);
    this.speed = clamp(this.speed, 16, plane.maxSpeed * 1.06);

    // Vertical: climbing costs speed, diving gains it, gravity always pulls.
    const climb = Math.sin(this.pitch) * this.speed;
    const sink = this.stalled ? -18 : 0;
    this.verticalSpeed = climb + sink;

    this.alpha = clamp(this.pitch * 1.4 - Math.atan2(this.verticalSpeed, Math.max(20, this.speed)), -0.3, 0.5);
    this.gForce = 1 + Math.abs(bank) * 1.4 + Math.abs(this.stickY) * 1.6;

    // Integrate.
    const dir = headingVector(this.heading, 0);
    this.pos.x += dir.x * this.speed * dt;
    this.pos.z += dir.z * this.speed * dt;
    this.pos.y += this.verticalSpeed * dt;

    this.fuel = clamp(this.fuel - this.throttle * plane.fuelBurn * dt, 0, 1);
    this.afterburner = approach(this.afterburner, this.throttle > 0.9 ? 1 : this.throttle, dt * 2);
    this.rpm = approach(this.rpm, 0.35 + this.throttle * 0.65, dt * 2);

    // Ground: wheels on the runway are a landing, anywhere else is a crash.
    const ground = heightAt(this.pos.x, this.pos.z);
    const floor = Math.max(ground, this.pos.y > ground ? ground : RUNWAY_Y);
    if (this.pos.y <= floor + 2.2) {
      const onRunway = Math.abs(this.pos.x) < 34 && Math.abs(this.pos.z) < 1400;
      if (onRunway && Math.abs(this.verticalSpeed) < 16 && Math.abs(this.roll) < 0.22) {
        this.pos.y = floor + 2.2;
        this.onGround = true;
        this.verticalSpeed = 0;
        this.pitch = approach(this.pitch, 0, dt);
        this.roll = approach(this.roll, 0, dt * 2);
        this.speed = Math.max(0, this.speed - dt * this.throttle * 6);
      } else if (this.pos.y <= ground + 1.2 || onRunway) {
        this.crashed = true;
      }
    } else {
      this.onGround = false;
    }
  }
}

/* --- drawing the aircraft --------------------------------------------------- */

/** A smoothly shaded polygon in camera space, filled with a vertical gradient. */
function shape(ctx, cam, pts, top, bottom, outline = null) {
  const out = [];
  for (let i = 0; i < pts.length; i += 1) {
    const c = cam.toCamera(pts[i]);
    if (c.z < 0.8) return;
    out.push(cam.project(c, { x: 0, y: 0, z: 0 }));
  }
  let minY = 1e9;
  let maxY = -1e9;
  ctx.beginPath();
  ctx.moveTo(out[0].x, out[0].y);
  for (let i = 1; i < out.length; i += 1) {
    ctx.lineTo(out[i].x, out[i].y);
    if (out[i].y < minY) minY = out[i].y;
    if (out[i].y > maxY) maxY = out[i].y;
  }
  if (out[0].y < minY) minY = out[0].y;
  if (out[0].y > maxY) maxY = out[0].y;
  ctx.closePath();
  const g = ctx.createLinearGradient(0, minY, 0, maxY);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

/** Builds the aircraft's body points in world space for a given basis. */
function bodyPoints(pos, fwd, right, up, s = 1) {
  const p = (f, r, u) => v3(
    pos.x + fwd.x * f * s + right.x * r * s + up.x * u * s,
    pos.y + fwd.y * f * s + right.y * r * s + up.y * u * s,
    pos.z + fwd.z * f + right.z * r * s + up.z * u * s,
  );
  return { p };
}

/**
 * The chase view of the aircraft: a delta-winged jet seen from behind and above,
 * with its canopy, tail fin, afterburner plume and the shadow it throws on the ground.
 */
export function drawChaseAircraft(ctx, cam, plane, time) {
  const fwd = headingVector(plane.heading, plane.pitch);
  const rightRaw = norm(v3(Math.cos(plane.heading * DEG), 0, -Math.sin(plane.heading * DEG)));
  const rollC = Math.cos(plane.roll);
  const rollS = Math.sin(plane.roll);
  const right = add(scale(rightRaw, rollC), scale(v3(0, 1, 0), rollS));
  const upRaw = norm(v3(-Math.sin(plane.heading * DEG) * Math.sin(plane.pitch), Math.cos(plane.pitch), -Math.cos(plane.heading * DEG) * Math.sin(plane.pitch)));
  const up = norm(add(scale(upRaw, rollC), scale(rightRaw, -rollS)));
  const L = 18;
  const halfSpan = 11;
  const b = bodyPoints(plane.pos, fwd, right, up, 1);
  const p = b.p;
  // Wings: a swept delta read from behind as two tapering panels.
  shape(ctx, cam, [p(-9, 0.4, 0.3), p(-6.4, halfSpan, 0.5), p(-12.4, halfSpan * 0.96, 0.2), p(-13.4, 0.3, 0.2)],
    '#cdd6dd', '#7d8a96', 'rgba(30,40,50,0.55)');
  shape(ctx, cam, [p(-9, -0.4, 0.3), p(-6.4, -halfSpan, 0.5), p(-12.4, -halfSpan * 0.96, 0.2), p(-13.4, -0.3, 0.2)],
    '#bcc6ce', '#6f7c88', 'rgba(30,40,50,0.55)');
  // Horizontal tailplane.
  shape(ctx, cam, [p(-12.6, 0.2, 0.2), p(-12.2, 5.4, 0.5), p(-14.4, 5.0, 0.2), p(-14.6, 0.2, 0.2)],
    '#a9b4bd', '#63707c', 'rgba(30,40,50,0.5)');
  shape(ctx, cam, [p(-12.6, -0.2, 0.2), p(-12.2, -5.4, 0.5), p(-14.4, -5.0, 0.2), p(-14.6, -0.2, 0.2)],
    '#a9b4bd', '#63707c', 'rgba(30,40,50,0.5)');
  // Fuselage: engines and body as one tapered block.
  shape(ctx, cam, [p(-3.5, 1.5, 1.5), p(-3.5, -1.5, 1.5), p(-4, -1.6, -1.6), p(-4, 1.6, -1.6)],
    '#e3e9ee', '#93a0ab', 'rgba(30,40,50,0.5)');
  shape(ctx, cam, [p(-12.0, 1.2, 1.2), p(-12.0, -1.2, 1.2), p(-4, -1.6, -1.6), p(-4, 1.6, -1.6)],
    '#d6dee5', '#7f8b96', 'rgba(30,40,50,0.5)');
  // Twin exhausts, hot and bright.
  for (let s = -1; s <= 1; s += 2) {
    shape(ctx, cam, [p(-12.4, s * 0.35 + 0.55, 0.55), p(-12.4, s * 0.35 - 0.55, 0.55), p(-12.4, s * 0.35 - 0.5, -0.5), p(-12.4, s * 0.35 + 0.5, -0.5)],
      '#2b2f34', '#14171a');
    const glow = 0.35 + plane.afterburner * 0.65;
    const tailWorld = plane.pos;
    const c = cam.toCamera(tailWorld);
    if (c.z > 1) {
      const s2 = cam.project(c, { x: 0, y: 0, z: 0 });
      const rad = Math.max(2, cam.scaleAt(s2.z) * (1.2 + plane.afterburner * 1.6));
      const g = ctx.createRadialGradient(s2.x, s2.y, 0, s2.x, s2.y, rad * 3.2);
      g.addColorStop(0, `rgba(190,225,255,${0.55 * glow})`);
      g.addColorStop(0.4, `rgba(255,170,80,${0.32 * glow})`);
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s2.x, s2.y, rad * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Canopy glass, catching the sky.
  shape(ctx, cam, [p(0.5, 1.1, 1.5), p(0.5, -1.1, 1.5), p(-3.2, -1.2, 1.3), p(-3.2, 1.2, 1.3)],
    'rgba(150,200,230,0.95)', 'rgba(30,60,90,0.95)', 'rgba(220,240,255,0.7)');
  // Tail fin, prominent so the silhouette reads as a jet.
  shape(ctx, cam, [p(-10.4, 0.05, 1.4), p(-12.8, 0.05, 1.2), p(-13.6, 0.05, 6.0), p(-11.6, 0.05, 6.4)],
    '#f0f5f8', '#8c99a5', 'rgba(30,40,50,0.5)');
  // Wingtip missiles, the small details that make it read as built.
  for (let s = -1; s <= 1; s += 2) {
    shape(ctx, cam, [p(-7.6, s * halfSpan * 0.99, 0.45), p(-7.6, s * halfSpan * 0.99, -0.35), p(-11.6, s * halfSpan * 0.97, -0.35), p(-11.6, s * halfSpan * 0.97, 0.45)],
      '#d9dee2', '#5f6b76', 'rgba(30,40,50,0.5)');
  }
  // Navigation lights: red left wing, green right, a strobe on the tail.
  const blink = Math.sin(time * 6) > 0.4 ? 1 : 0.25;
  const navPts = [
    { w: p(-10.6, -halfSpan * 0.93, 0.5), c: `rgba(255,70,60,${0.9 * blink})` },
    { w: p(-10.6, halfSpan * 0.93, 0.5), c: `rgba(90,255,120,${0.9 * blink})` },
    { w: p(-13.4, 0.05, 6.2), c: `rgba(255,255,240,${Math.sin(time * 9) > 0.7 ? 1 : 0.15})` },
  ];
  for (const n of navPts) {
    const c = cam.toCamera(n.w);
    if (c.z < 1) continue;
    const s = cam.project(c, { x: 0, y: 0, z: 0 });
    const r = Math.max(1.6, cam.scaleAt(s.z) * 0.55);
    const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 4);
    g.addColorStop(0, n.c);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  return { fwd, right, up };
}

/**
 * The cockpit: instrument panel, canopy frame and the glareshield, drawn over the
 * world. The panel is the plane's own: a heading card, an airspeed dial, an
 * altimeter, a climb indicator and the throttle quadrant, all lit.
 */
export function drawCockpit(ctx, w, h, plane, time) {
  const horizon = h * 0.60;
  const panelTop = horizon + 46;
  const steel = ctx.createLinearGradient(0, panelTop, 0, h);
  steel.addColorStop(0, '#2f353d');
  steel.addColorStop(0.35, '#23282f');
  steel.addColorStop(1, '#15181d');
  ctx.fillStyle = steel;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, panelTop + 18);
  ctx.quadraticCurveTo(w * 0.5, panelTop - 26, w, panelTop + 18);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  // Glareshield lip, a soft black curve above the panel.
  ctx.fillStyle = 'rgba(10,12,15,0.95)';
  ctx.beginPath();
  ctx.moveTo(0, panelTop + 20);
  ctx.quadraticCurveTo(w * 0.5, panelTop - 30, w, panelTop + 20);
  ctx.lineTo(w, panelTop + 34);
  ctx.quadraticCurveTo(w * 0.5, panelTop - 14, 0, panelTop + 34);
  ctx.closePath();
  ctx.fill();

  // Canopy bow: a thin bright arc across the top corners, and frame posts.
  ctx.strokeStyle = 'rgba(190,205,215,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.20);
  ctx.quadraticCurveTo(w * 0.5, -h * 0.10, w, h * 0.20);
  ctx.stroke();
  for (const x of [w * 0.055, w * 0.945]) {
    const g = ctx.createLinearGradient(x, 0, x, panelTop);
    g.addColorStop(0, 'rgba(210,220,228,0.55)');
    g.addColorStop(1, 'rgba(60,70,80,0.85)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - 10, 0);
    ctx.lineTo(x + 18, 0);
    ctx.lineTo(x + 30, panelTop + 30);
    ctx.lineTo(x - 22, panelTop + 30);
    ctx.closePath();
    ctx.fill();
  }
  // The nose of the aircraft, so the cockpit view still shows the machine.
  ctx.fillStyle = '#4b5560';
  ctx.beginPath();
  ctx.moveTo(w * 0.5 - 120, h);
  ctx.lineTo(w * 0.5 - 46, horizon - 26);
  ctx.lineTo(w * 0.5 + 46, horizon - 26);
  ctx.lineTo(w * 0.5 + 120, h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(200,215,225,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Side consoles with a couple of lit switches, to fill the lower corners.
  for (const s of [-1, 1]) {
    const x = s < 0 ? 0 : w;
    const grad = ctx.createLinearGradient(x, panelTop, x + s * 240, h);
    grad.addColorStop(0, 'rgba(46,52,60,0.9)');
    grad.addColorStop(1, 'rgba(18,21,25,0.95)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x, panelTop + 10);
    ctx.lineTo(x + s * 260, panelTop + 60);
    ctx.lineTo(x + s * 210, h);
    ctx.lineTo(x, h);
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = i === 1 ? 'rgba(120,255,180,0.85)' : 'rgba(255,190,90,0.8)';
      ctx.beginPath();
      ctx.arc(x + s * (70 + i * 46), panelTop + 92 + i * 16, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** The panel's round dials, lit the way a real cockpit is at dusk. */
export function drawPanelGauges(ctx, w, h, plane) {
  const y = h * 0.905;
  const cx = w * 0.5;
  const dials = [
    { x: cx - 300, label: 'AIRSPEED', value: plane.speed * 1.944, min: 0, max: 260, unit: 'KT', arc: 0.75 },
    { x: cx - 100, label: 'ATTITUDE', kind: 'horizon' },
    { x: cx + 100, label: 'ALTITUDE', value: plane.pos.y * 3.281, min: 0, max: 12000, unit: 'FT' },
    { x: cx + 300, label: 'CLIMB', value: (plane.verticalSpeed ?? 0) * 196.85, min: -4000, max: 4000, unit: 'FPM' },
  ];
  for (const d of dials) {
    const r = w * 0.048;
    // Bezel.
    const bez = ctx.createRadialGradient(d.x - r * 0.4, y - r * 0.4, r * 0.1, d.x, y, r);
    bez.addColorStop(0, '#3c444d');
    bez.addColorStop(1, '#11151a');
    ctx.fillStyle = bez;
    ctx.beginPath();
    ctx.arc(d.x, y, r, 0, Math.PI * 2);
    ctx.fill();
    // Face.
    ctx.fillStyle = '#0b0f13';
    ctx.beginPath();
    ctx.arc(d.x, y, r * 0.86, 0, Math.PI * 2);
    ctx.fill();
    if (d.kind === 'horizon') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(d.x, y, r * 0.84, 0, Math.PI * 2);
      ctx.clip();
      ctx.translate(d.x, y);
      ctx.rotate(-plane.roll);
      ctx.translate(0, plane.pitch * r * 3.4);
      ctx.fillStyle = '#3e7fb0';
      ctx.fillRect(-r, -r * 3, r * 2, r * 3);
      ctx.fillStyle = '#6d5a3f';
      ctx.fillRect(-r, 0, r * 2, r * 3);
      ctx.strokeStyle = '#ffe9a8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, 0);
      ctx.lineTo(r * 0.85, 0);
      ctx.stroke();
      ctx.restore();
    } else {
      // Tick arc and needle.
      const a0 = Math.PI * 0.75;
      const a1 = Math.PI * 2.25;
      for (let i = 0; i <= 10; i += 1) {
        const a = a0 + (i / 10) * (a1 - a0);
        const r0 = r * (i % 5 === 0 ? 0.62 : 0.7);
        ctx.strokeStyle = 'rgba(210,225,235,0.75)';
        ctx.lineWidth = i % 5 === 0 ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(d.x + Math.cos(a) * r0, y + Math.sin(a) * r0);
        ctx.lineTo(d.x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
        ctx.stroke();
      }
      const t = clamp((d.value - d.min) / (d.max - d.min), 0.02, 0.98);
      const a = a0 + t * (a1 - a0);
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(d.x - Math.cos(a) * r * 0.14, y - Math.sin(a) * r * 0.14);
      ctx.lineTo(d.x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72);
      ctx.stroke();
      ctx.fillStyle = '#ffd166';
      ctx.font = `600 ${Math.round(r * 0.38)}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      const shown = Math.abs(d.value) >= 1000 ? Math.round(d.value).toLocaleString('en-US') : Math.round(d.value).toString();
      ctx.fillText(shown, d.x, y + r * 0.46);
    }
    ctx.fillStyle = 'rgba(190,205,215,0.85)';
    ctx.font = `600 ${Math.round(r * 0.26)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(d.label, d.x, y + r * 1.22);
  }
}
