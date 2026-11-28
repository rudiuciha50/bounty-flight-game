// Kestrel: Coastal Run. The loop that wires input, flight model, mission and the
// renderer together, and the camera rigs (chase and cockpit). Everything is drawn
// with Canvas 2D: no library, no network, no assets.
import { Camera, DEG, RAD, clamp, lerp, approach, v3, add, scale, norm, mulberry32, headingVector, mix } from './math.js';
import { buildTerrain, bindTerrain, drawTerrain, drawAirfield, drawRing, heightAt, RUNWAY_Y, TERRAIN } from './terrain.js';
import { Aircraft, drawChaseAircraft, drawCockpit, drawPanelGauges, PLANE } from './aircraft.js';
import { drawHUD, formatClock } from './hud.js';
import { drawSky, drawClouds, makeClouds } from './sky.js';
import { Mission, MISSION } from './mission.js';
import { buildLandscape, drawLandscape } from './landscape.js';
import { Input } from './input.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });

const state = {
  mode: 'title', // title | flying | paused | over
  cameraMode: 'chase',
  time: 0,
  messages: [],
  shot: null,
  fps: 60,
};

const cam = new Camera(1280, 720, 68);
const plane = new Aircraft();
const mission = new Mission();
const input = new Input(canvas);
let mesh = null;
let clouds = [];
const rand = mulberry32(4242);

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.floor(window.innerWidth * dpr);
  const h = Math.floor(window.innerHeight * dpr);
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  cam.resize(w, h, state.cameraMode === 'cockpit' ? 74 : 66);
}

/* --- cameras ---------------------------------------------------------------- */

function chaseCamera(dt) {
  const back = 27;
  const up = 7.6;
  const fwd = headingVector(plane.heading, plane.pitch * 0.55);
  const right = norm(v3(Math.cos(plane.heading * DEG), 0, -Math.sin(plane.heading * DEG)));
  const target = add(plane.pos, add(scale(fwd, -back), scale(right, plane.roll * 3.2)));
  target.y += up + Math.sin(plane.pitch) * -6;
  const lag = clamp(dt * 6, 0, 1);
  cam.aim(
    v3(lerp(cam.pos.x, target.x, lag), lerp(cam.pos.y, target.y, lag), lerp(cam.pos.z, target.z, lag)),
    headingVector(plane.heading + plane.rudder * 1.6, plane.pitch * 0.72),
    plane.roll * 0.16,
  );
}

function cockpitCamera() {
  const fwd = headingVector(plane.heading, plane.pitch);
  const right = norm(v3(Math.cos(plane.heading * DEG), 0, -Math.sin(plane.heading * DEG)));
  const eye = add(add(plane.pos, scale(fwd, 3.4)), scale(right, 0));
  eye.y += 1.05;
  cam.aim(eye, headingVector(plane.heading, plane.pitch - 0.045), plane.roll);
}

/* --- the frame --------------------------------------------------------------- */

function drawFrame() {
  const w = canvas.width;
  const h = canvas.height;
  ctx.save();
  drawSky(ctx, w, h, cam, state.time);
  drawClouds(ctx, cam, clouds, state.time);
  drawTerrain(ctx, cam, mesh, state.time);
  drawLandscape(ctx, cam, plane, state.time);
  // Rings and airfield sort with the terrain by their own distance.
  const groundC = cam.toCamera(v3(0, RUNWAY_Y, 0));
  const drawFieldFirst = groundC.z > 0;
  if (drawFieldFirst) drawAirfield(ctx, cam);
  const rings = mission.rings.slice().sort((a, b) => cam.toCamera(b.pos).z - cam.toCamera(a.pos).z);
  for (const ring of rings) drawRing(ctx, cam, ring, state.time);
  if (!drawFieldFirst) drawAirfield(ctx, cam);

  if (state.cameraMode === 'chase') {
    // A soft shadow under the aircraft, then the aircraft.
    const shadow = v3(plane.pos.x, Math.max(heightAt(plane.pos.x, plane.pos.z), RUNWAY_Y) + 0.6, plane.pos.z);
    const sc = cam.toCamera(shadow);
    if (sc.z > 1) {
      const p = cam.project(sc, { x: 0, y: 0, z: 0 });
      const s = cam.scaleAt(p.z) * 14;
      ctx.fillStyle = 'rgba(20,30,24,0.22)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, s * 1.5, s * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    drawChaseAircraft(ctx, cam, plane, state.time);
    drawHUD(ctx, cam, {
      plane, nextTarget: mission.nextRing ? mission.nextRing.pos : v3(0, 30, 900),
      mission: missionView(), time: state.time, messages: state.messages, cameraMode: 'chase',
    });
  } else {
    drawCockpit(ctx, w, h, plane, state.time);
    drawHUD(ctx, cam, {
      plane, nextTarget: mission.nextRing ? mission.nextRing.pos : v3(0, 30, 900),
      mission: missionView(), time: state.time, messages: state.messages, cameraMode: 'cockpit',
    });
    drawPanelGauges(ctx, w, h, plane);
  }
  if (state.mode === 'title') drawTitle(w, h);
  if (state.mode === 'paused') drawPause(w, h);
  if (state.mode === 'over') drawOver(w, h);
  drawFrameBorder(w, h);
  ctx.restore();
}

function missionView() {
  return {
    title: MISSION.title,
    objective: MISSION.objective,
    timeLeft: mission.timeLeft,
    elapsed: mission.elapsed,
    gateIndex: mission.gateIndex,
    gateCount: mission.gateCount,
  };
}

/** A subtle vignette and glass edge, so the frame reads as a lens, not a canvas. */
function drawFrameBorder(w, h) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(4,8,10,0.34)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function drawTitle(w, h) {
  ctx.fillStyle = 'rgba(6,12,16,0.55)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(150,255,190,0.95)';
  ctx.font = `700 ${Math.round(h * 0.085)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText('KESTREL', w / 2, h * 0.40);
  ctx.fillStyle = 'rgba(255,220,150,0.95)';
  ctx.font = `600 ${Math.round(h * 0.030)}px ui-monospace, monospace`;
  ctx.fillText('COASTAL RUN', w / 2, h * 0.455);
  ctx.fillStyle = 'rgba(235,242,246,0.9)';
  ctx.font = `400 ${Math.round(h * 0.022)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText('Eight gates around the island. The clock is your fuel.', w / 2, h * 0.55);
  ctx.fillText('W / S pitch   A / D roll   Q / E rudder   Shift / Ctrl throttle', w / 2, h * 0.60);
  ctx.fillText('C camera   R restart   mouse: hold to fly the stick', w / 2, h * 0.635);
  ctx.fillStyle = `rgba(255,255,255,${0.55 + 0.35 * Math.sin(state.time * 3)})`;
  ctx.font = `700 ${Math.round(h * 0.026)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText('PRESS SPACE TO FLY', w / 2, h * 0.74);
}

function drawPause(w, h) {
  ctx.fillStyle = 'rgba(6,12,16,0.55)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `700 ${Math.round(h * 0.06)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText('PAUSED', w / 2, h * 0.48);
  ctx.font = `400 ${Math.round(h * 0.022)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText('ESC to resume', w / 2, h * 0.56);
}

function drawOver(w, h) {
  ctx.fillStyle = 'rgba(8,14,18,0.62)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  const done = mission.state === 'complete';
  ctx.fillStyle = done ? 'rgba(150,255,190,0.98)' : 'rgba(255,140,110,0.98)';
  ctx.font = `700 ${Math.round(h * 0.06)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(done ? 'SORTIE COMPLETE' : 'SORTIE LOST', w / 2, h * 0.42);
  ctx.fillStyle = 'rgba(235,242,246,0.92)';
  ctx.font = `600 ${Math.round(h * 0.026)}px ui-monospace, monospace`;
  ctx.fillText(`SCORE ${Math.round(mission.score)}   GATES ${mission.gateIndex}/${mission.gateCount}   TIME ${formatClock(mission.elapsed)}`, w / 2, h * 0.50);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = `400 ${Math.round(h * 0.022)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText('R to fly again', w / 2, h * 0.58);
}

/* --- simulation -------------------------------------------------------------- */

const AUTOPILOT = { roll: 0, pitch: 0, yaw: 0, throttle: 0, fire: false };

/** A simple pilot: bank toward the ring, hold the nose on it, and mind the clock. */
function autopilot(plane, target) {
  if (!target) return AUTOPILOT;
  const dx = target.x - plane.pos.x;
  const dz = target.z - plane.pos.z;
  const dy = target.y - plane.pos.y;
  const bearing = Math.atan2(dx, dz) * RAD;
  let rel = ((bearing - plane.heading + 540) % 360) - 180;
  const dist = Math.hypot(dx, dz);
  const wantRoll = clamp(-rel / 45, -1, 1);
  AUTOPILOT.roll = wantRoll;
  AUTOPILOT.pitch = clamp((dy / Math.max(120, dist)) * 3.2 - plane.pitch * 2.0, -0.7, 0.8);
  AUTOPILOT.yaw = 0;
  AUTOPILOT.throttle = plane.speed < 96 ? 0.6 : plane.speed > 118 ? -0.4 : 0;
  return AUTOPILOT;
}

function update(dt) {
  state.time += dt;
  if (state.mode === 'title') {
    // The title screen already flies: an autopilot lap keeps the sky alive behind it.
    const a = autopilot(plane, mission.nextRing ? mission.nextRing.pos : v3(0, 300, 900));
    plane.step(dt, a);
    mission.update(dt, plane, state.messages);
    return;
  }
  if (state.mode !== 'flying') return;
  let cmd = input.read();
  if (state.shot) cmd = autopilot(plane, mission.nextRing ? mission.nextRing.pos : v3(0, 60, 900));
  plane.step(dt, cmd);
  if (plane.crashed && state.mode === 'flying') {
    state.mode = 'over';
    mission.state = 'downed';
    state.messages.push({ text: 'IMPACT', at: state.time, color: 'rgba(255,120,100,0.95)', big: true });
  }
  mission.update(dt, plane, state.messages);
  if (mission.state !== 'flying') state.mode = 'over';
  if (state.messages.length > 4) state.messages.splice(0, state.messages.length - 4);
}

/* --- shots ------------------------------------------------------------------- */

/**
 * Stages the named scene the way a player would reach it, by steering a short
 * autopilot run from a fixed start, then leaves the frame live for one render.
 */
function stageShot(name) {
  state.shot = name;
  state.mode = 'flying';
  state.messages = [];
  if (name === 'cockpit') {
    // Low over the approach: runway ahead-right, the bay behind the left shoulder.
    state.cameraMode = 'cockpit';
    plane.pos = v3(-420, 95, -2500);
    plane.heading = 3;
    plane.pitch = -0.15;
    plane.roll = 0.05;
    plane.speed = 78;
    plane.throttle = 0.48;
    mission.gateIndex = 0;
    mission.timeLeft = 141;
    mission.elapsed = 74;
    mission.score = 2350;
    for (const r of mission.rings) {
      r.active = r.index === 0;
      r.passed = false;
    }
    state.messages = [{ text: 'GATE 1/8 — AHEAD 4.1 KM', at: state.time - 0.4, color: 'rgba(255,214,120,0.98)' }];
  } else if (name === 'chase') {
    // Wide over the plain: the bay to the left, the runway ahead, the peaks beyond.
    state.cameraMode = 'chase';
    plane.pos = v3(-700, 322, -1720);
    plane.heading = 1;
    plane.pitch = -0.015;
    plane.roll = -0.18;
    plane.speed = 104;
    plane.throttle = 0.8;
    mission.gateIndex = 7;
    mission.timeLeft = 96;
    mission.elapsed = 118;
    mission.score = 4100;
    for (const r of mission.rings) {
      r.active = r.index === 7;
      r.passed = r.index < 7;
    }
    cam.pos = v3(plane.pos.x, plane.pos.y + 7, plane.pos.z - 28);
    state.messages = [{ text: 'FINAL GATE 8/8 — 2.4 KM', at: state.time - 0.5, color: 'rgba(255,214,120,0.98)' }];
  } else if (name === 'gate') {
    // On the run-in to the mountain gate: the ring fills the reticle.
    state.cameraMode = 'chase';
    plane.pos = v3(2183, 556, 3636);
    plane.heading = 117;
    plane.pitch = 0.01;
    plane.roll = 0.2;
    plane.speed = 112;
    plane.throttle = 0.92;
    mission.gateIndex = 2;
    mission.timeLeft = 128;
    mission.elapsed = 89;
    mission.score = 3200;
    for (const r of mission.rings) {
      r.active = r.index === 2;
      r.passed = r.index < 2;
    }
    cam.pos = v3(plane.pos.x - Math.sin(plane.heading * DEG) * 28, plane.pos.y + 7, plane.pos.z - Math.cos(plane.heading * DEG) * 28);
    state.messages = [{ text: 'GATE 3/8 — THREAD IT', at: state.time - 0.5, color: 'rgba(255,214,120,0.98)' }];
  }
  // Let the model settle for a moment so the tapes read plausible numbers.
  const hold = name === 'cockpit' ? v3(-300, 120, 2000) : mission.nextRing ? mission.nextRing.pos : v3(0, 60, 900);
  const saved = { pos: { ...plane.pos }, heading: plane.heading, pitch: plane.pitch, roll: plane.roll, speed: plane.speed, throttle: plane.throttle, fuel: plane.fuel };
  for (let i = 0; i < 30; i += 1) plane.step(1 / 60, autopilot(plane, hold));
  // Restore the framed attitude exactly: the settle only warms the model up.
  plane.pos = saved.pos;
  plane.heading = saved.heading;
  plane.pitch = saved.pitch;
  plane.roll = saved.roll;
  plane.fuel = 0.72;
  plane.damage = 0.08;
}

/* --- boot -------------------------------------------------------------------- */

let last = 0;
let acc = 0;
function frame(now) {
  const t = now / 1000;
  const dt = last ? Math.min(0.05, t - last) : 0.016;
  last = t;
  state.fps = state.fps * 0.95 + (1 / Math.max(0.001, dt)) * 0.05;
  // Physics at a fixed 120 Hz so the model is stable and shots repeat.
  acc += dt;
  const step = 1 / 120;
  let guard = 0;
  while (acc >= step && guard < 12) {
    update(step);
    acc -= step;
    guard += 1;
  }
  if (state.cameraMode === 'cockpit') cockpitCamera();
  else chaseCamera(dt);
  drawFrame();
  input.endFrame();
  requestAnimationFrame(frame);
}

function boot() {
  resize();
  mesh = buildTerrain();
  bindTerrain(mesh);
  clouds = makeClouds(rand, 44);
  buildLandscape();
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && state.mode === 'title') {
      state.mode = 'flying';
      plane.reset(v3(0, 320, -1800), 0, 96);
    }
    if (e.code === 'KeyC' && state.mode !== 'title') {
      state.cameraMode = state.cameraMode === 'chase' ? 'cockpit' : 'chase';
      cam.resize(canvas.width, canvas.height, state.cameraMode === 'cockpit' ? 74 : 66);
    }
    if (e.code === 'KeyR' && state.mode === 'over') {
      state.mode = 'flying';
      mission.state = 'flying';
      mission.gateIndex = 0;
      mission.timeLeft = 62;
      mission.elapsed = 0;
      mission.score = 0;
      for (const r of mission.rings) {
        r.passed = false;
        r.active = r.index === 0;
      }
      state.messages = [];
      plane.reset(v3(0, 320, -1800), 0, 96);
    }
  });

  const params = new URLSearchParams(location.search);
  const shot = params.get('shot');
  if (shot) {
    stageShot(shot);
    // Two warm-up frames: the first lays out the canvas, the second is the shot.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (state.cameraMode === 'cockpit') cockpitCamera();
        else chaseCamera(0.016);
        drawFrame();
        document.body.dataset.ready = '1';
      });
    });
    return;
  }
  requestAnimationFrame(frame);
}

boot();
window.__kestrel = {
  state, plane, mission, cam, stageShot, drawFrame,
  debug: { mesh: () => mesh, drawTerrain, drawSky, drawClouds, clouds: () => clouds, ctx, canvas },
};
