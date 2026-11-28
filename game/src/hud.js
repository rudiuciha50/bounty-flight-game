// Everything drawn over the world that is not scenery: the head-up display
// (speed and altitude tapes, the compass ribbon, the flight path marker), the
// target arrow, the mission banner and the cockpit's warning strip.
import { clamp, wrap360, DEG, v3 } from './math.js';

const HUD_GREEN = 'rgba(150,255,190,0.92)';
const HUD_DIM = 'rgba(150,255,190,0.42)';
const HUD_AMBER = 'rgba(255,200,90,0.95)';
const HUD_RED = 'rgba(255,110,90,0.95)';

/** The two vertical tapes: knots on the left, feet on the right, both scaled to fit. */
function tape(ctx, x, y, height, value, unit, side, step, format) {
  const half = height / 2;
  const pxPerUnit = height / (step * 10);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 52, y - half, 104, height);
  ctx.clip();
  const top = Math.ceil((value + step * 5) / step) * step;
  ctx.textAlign = side < 0 ? 'right' : 'left';
  ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (let v = top; v >= value - step * 5; v -= step) {
    const py = y - (v - value) * pxPerUnit;
    if (py < y - half - 20 || py > y + half + 20) continue;
    const major = Math.abs(v % (step * 5)) < 0.001;
    ctx.strokeStyle = major ? HUD_GREEN : HUD_DIM;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    const tick = major ? 20 : 11;
    ctx.moveTo(x + side * 40, py);
    ctx.lineTo(x + side * (40 + tick), py);
    ctx.stroke();
    if (major) {
      ctx.fillStyle = HUD_GREEN;
      ctx.fillText(format(v), x + side * (40 + tick + 6), py + 5);
    }
  }
  ctx.restore();
  // Readout box at the tape's spine.
  const boxW = 92;
  const boxH = 34;
  const bx = x + (side < 0 ? -boxW - 2 : 2);
  ctx.fillStyle = 'rgba(6,20,14,0.72)';
  ctx.strokeStyle = HUD_GREEN;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(bx, y - boxH / 2, boxW, boxH, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = HUD_GREEN;
  ctx.textAlign = 'center';
  ctx.font = '700 21px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(Math.round(value).toString().padStart(3, '0'), bx + boxW / 2, y + 7);
  ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = HUD_DIM;
  ctx.fillText(unit, bx + boxW / 2, y + boxH / 2 + 11);
}

/** The heading ribbon across the top: a compass card that slides with the nose. */
function compass(ctx, w, y, heading, targetBearing) {
  const span = 120; // degrees across the ribbon
  const pxPerDeg = w * 0.42 / span;
  const cx = w / 2;
  const halfW = w * 0.21;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - halfW, y - 26, halfW * 2, 52);
  ctx.clip();
  const start = Math.floor((heading - span / 2) / 5) * 5;
  for (let d = start; d <= heading + span / 2; d += 5) {
    const px = cx + (d - heading) * pxPerDeg;
    const dd = wrap360(d);
    const major = Math.abs(dd % 30) < 0.01;
    ctx.strokeStyle = major ? HUD_GREEN : HUD_DIM;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(px, y - 8);
    ctx.lineTo(px, y + (major ? 8 : 3));
    ctx.stroke();
    if (major) {
      ctx.fillStyle = HUD_GREEN;
      ctx.font = '600 13px ui-monospace, monospace';
      ctx.textAlign = 'center';
      const label = dd === 0 ? 'N' : dd === 90 ? 'E' : dd === 180 ? 'S' : dd === 270 ? 'W' : dd.toString().padStart(3, '0');
      ctx.fillText(label, px, y - 14);
    }
  }
  // The bug for the next gate.
  if (Number.isFinite(targetBearing)) {
    let delta = ((targetBearing - heading + 540) % 360) - 180;
    if (Math.abs(delta) < span / 2) {
      const px = cx + delta * pxPerDeg;
      ctx.fillStyle = HUD_AMBER;
      ctx.beginPath();
      ctx.moveTo(px, y - 24);
      ctx.lineTo(px - 6, y - 34);
      ctx.lineTo(px + 6, y - 34);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
  // The fixed index and the digital heading.
  ctx.fillStyle = HUD_GREEN;
  ctx.beginPath();
  ctx.moveTo(cx, y + 2);
  ctx.lineTo(cx - 7, y + 14);
  ctx.lineTo(cx + 7, y + 14);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(6,20,14,0.72)';
  ctx.strokeStyle = HUD_GREEN;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(cx - 44, y + 18, 88, 30, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = HUD_GREEN;
  ctx.font = '700 20px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(Math.round(wrap360(heading)).toString().padStart(3, '0'), cx, y + 40);
}

/** The flight path marker: where the nose is really going, with a bank scale. */
function flightPathMarker(ctx, w, h, cam, plane, pitchOffset) {
  const cx = w / 2;
  const cy = h / 2 + pitchOffset;
  const bankRoll = plane.roll;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = HUD_GREEN;
  ctx.lineWidth = 2;
  // Waterline: the aircraft's own datum.
  ctx.beginPath();
  ctx.moveTo(-70, 0);
  ctx.lineTo(-24, 0);
  ctx.moveTo(24, 0);
  ctx.lineTo(70, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-24, 0);
  ctx.lineTo(-14, 8);
  ctx.moveTo(24, 0);
  ctx.lineTo(14, 8);
  ctx.stroke();
  // Pitch ladder, rolled with the aircraft.
  ctx.rotate(-bankRoll);
  ctx.strokeStyle = HUD_DIM;
  ctx.lineWidth = 1.5;
  for (let d = -30; d <= 30; d += 10) {
    if (d === 0) continue;
    const py = -d * 8.2;
    const span = d % 20 === 0 ? 54 : 30;
    ctx.beginPath();
    ctx.moveTo(-span, py);
    ctx.lineTo(-span * 0.35, py);
    ctx.moveTo(span * 0.35, py);
    ctx.lineTo(span, py);
    ctx.stroke();
    if (d % 20 === 0) {
      ctx.fillStyle = HUD_DIM;
      ctx.font = '600 11px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(Math.abs(d).toString(), -span - 4, py + 4);
    }
  }
  ctx.restore();
  // Bank scale arc above the marker.
  ctx.strokeStyle = HUD_DIM;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 210, -Math.PI * 0.72, -Math.PI * 0.28);
  ctx.stroke();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-bankRoll);
  ctx.fillStyle = HUD_GREEN;
  ctx.beginPath();
  ctx.moveTo(0, -210);
  ctx.lineTo(-5, -199);
  ctx.lineTo(5, -199);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** A stepped arrow around the reticle pointing at the next gate. */
function targetArrow(ctx, w, h, cam, target) {
  if (!target) return;
  const c = cam.toCamera(target);
  const onScreen = c.z > 1 && Math.abs(c.x) < c.z * 0.55 && Math.abs(c.y) < c.z * 0.4;
  if (onScreen) {
    const p = cam.project(c, { x: 0, y: 0, z: 0 });
    const s = clamp(cam.scaleAt(p.z) * 6, 14, 60);
    ctx.strokeStyle = HUD_AMBER;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(p.x - s, p.y - s);
    ctx.lineTo(p.x - s, p.y - s * 0.4);
    ctx.moveTo(p.x - s, p.y - s);
    ctx.lineTo(p.x - s * 0.4, p.y - s);
    ctx.moveTo(p.x + s, p.y - s);
    ctx.lineTo(p.x + s, p.y - s * 0.4);
    ctx.moveTo(p.x + s, p.y - s);
    ctx.lineTo(p.x + s * 0.4, p.y - s);
    ctx.moveTo(p.x - s, p.y + s);
    ctx.lineTo(p.x - s, p.y + s * 0.4);
    ctx.moveTo(p.x - s, p.y + s);
    ctx.lineTo(p.x - s * 0.4, p.y + s);
    ctx.moveTo(p.x + s, p.y + s);
    ctx.lineTo(p.x + s, p.y + s * 0.4);
    ctx.moveTo(p.x + s, p.y + s);
    ctx.lineTo(p.x + s * 0.4, p.y + s);
    ctx.stroke();
    const dist = Math.hypot(target.x - cam.pos.x, target.y - cam.pos.y, target.z - cam.pos.z);
    ctx.fillStyle = HUD_AMBER;
    ctx.font = '700 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(dist)} m`, p.x, p.y + s + 18);
    return;
  }
  // Off screen: an arrow at the edge of the glass, clamped to a safe ring.
  const cx = w / 2;
  const cy = h / 2;
  const ang = Math.atan2(-(c.y), c.x) || 0;
  const rx = w * 0.34;
  const ry = h * 0.30;
  const ax = cx + Math.cos(ang) * rx;
  const ay = cy + Math.sin(ang) * ry;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(ang);
  ctx.fillStyle = HUD_AMBER;
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(-9, -11);
  ctx.lineTo(-9, 11);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  const dist = Math.hypot(target.x - cam.pos.x, target.y - cam.pos.y, target.z - cam.pos.z);
  ctx.fillStyle = HUD_AMBER;
  ctx.font = '700 12px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.round(dist)} m`, ax + Math.cos(ang) * 24, ay + Math.sin(ang) * 24 + 6);
}

/**
 * Draws the HUD. `state` carries the plane, the next target, the mission text and
 * the camera that produced the frame, so everything lines up with the horizon.
 */
export function drawHUD(ctx, cam, state) {
  const { plane, nextTarget, mission, time, messages, cameraMode } = state;
  const w = cam.width;
  const h = cam.height;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  // A faint glass tint, never enough to hide the terrain.
  const glass = ctx.createLinearGradient(0, 0, 0, h);
  glass.addColorStop(0, 'rgba(120,200,190,0.03)');
  glass.addColorStop(0.55, 'rgba(120,200,190,0.0)');
  glass.addColorStop(1, 'rgba(0,0,0,0.10)');
  ctx.fillStyle = glass;
  ctx.fillRect(0, 0, w, h);

  const pitchOffset = clamp(-plane.pitch * h * 0.55, -h * 0.32, h * 0.32);
  if (cameraMode === 'cockpit') {
    compass(ctx, w, 58, plane.heading, nextTarget ? bearingTo(plane, nextTarget) : NaN);
    tape(ctx, w * 0.13, h * 0.46, h * 0.42, plane.speed * 1.944, 'KIAS', -1, 20, (v) => Math.round(v).toString());
    tape(ctx, w * 0.87, h * 0.46, h * 0.42, plane.pos.y * 3.281, 'FEET', 1, 500, (v) => Math.round(v / 100).toString().padStart(3, '0'));
    flightPathMarker(ctx, w, h, cam, plane, pitchOffset);
  } else {
    compass(ctx, w, 50, plane.heading, nextTarget ? bearingTo(plane, nextTarget) : NaN);
    tape(ctx, w * 0.105, h * 0.50, h * 0.36, plane.speed * 1.944, 'KIAS', -1, 20, (v) => Math.round(v).toString());
    tape(ctx, w * 0.895, h * 0.50, h * 0.36, plane.pos.y * 3.281, 'FEET', 1, 500, (v) => Math.round(v / 100).toString().padStart(3, '0'));
  }
  targetArrow(ctx, w, h, cam, nextTarget);

  // Mission strip, top left.
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(8,22,26,0.62)';
  ctx.strokeStyle = 'rgba(150,255,190,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(28, 96, 300, 96, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = HUD_GREEN;
  ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(mission.title.toUpperCase(), 44, 120);
  ctx.font = '600 12px ui-monospace, monospace';
  ctx.fillStyle = HUD_DIM;
  ctx.fillText(mission.objective, 44, 142);
  ctx.fillStyle = HUD_GREEN;
  ctx.font = '700 13px ui-monospace, monospace';
  const t = Math.max(0, mission.timeLeft);
  ctx.fillText(`T+${formatClock(mission.elapsed)}   LEFT ${formatClock(t)}`, 44, 164);
  ctx.fillStyle = HUD_AMBER;
  ctx.fillText(`GATE ${Math.min(mission.gateIndex + 1, mission.gateCount)}/${mission.gateCount}`, 44, 182);

  // Systems panel, bottom left: fuel, damage and g.
  ctx.fillStyle = 'rgba(8,22,26,0.62)';
  ctx.beginPath();
  ctx.roundRect(28, h - 132, 250, 100, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,255,190,0.35)';
  ctx.stroke();
  const bars = [
    { label: 'FUEL', v: plane.fuel, c: plane.fuel < 0.2 ? HUD_RED : HUD_GREEN },
    { label: 'AIRFRAME', v: 1 - plane.damage, c: plane.damage > 0.5 ? HUD_RED : HUD_GREEN },
  ];
  bars.forEach((b, i) => {
    const y = h - 108 + i * 26;
    ctx.fillStyle = HUD_DIM;
    ctx.font = '600 11px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(b.label, 44, y + 10);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(120, y, 120, 10);
    ctx.fillStyle = b.c;
    ctx.fillRect(120, y, 120 * clamp(b.v, 0, 1), 10);
    ctx.fillStyle = HUD_GREEN;
    ctx.fillText(`${Math.round(b.v * 100)}%`, 248, y + 10);
  });
  ctx.fillStyle = plane.gForce > 6 ? HUD_RED : HUD_GREEN;
  ctx.font = '700 13px ui-monospace, monospace';
  ctx.fillText(`${plane.gForce.toFixed(1)} G`, 44, h - 44);
  ctx.fillStyle = HUD_DIM;
  ctx.fillText(plane.throttle > 0.95 ? 'MIL PWR' : plane.throttle > 0.6 ? 'CRUISE' : 'IDLE', 120, h - 44);

  // Warning strip under the compass.
  if (plane.stalled) {
    ctx.fillStyle = HUD_RED;
    ctx.font = '800 18px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STALL', w / 2, 116);
  } else if (plane.agl < 60 && plane.verticalSpeed < -6) {
    ctx.fillStyle = HUD_RED;
    ctx.font = '800 18px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PULL UP', w / 2, 116);
  }

  // Transient messages, centred under the reticle.
  if (messages && messages.length) {
    ctx.textAlign = 'center';
    let y = h * 0.72;
    for (const m of messages) {
      const age = time - m.at;
      const alpha = clamp(1 - Math.max(0, age - 2.4) / 0.9, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${m.big ? 30 : 20}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = m.color ?? HUD_GREEN;
      ctx.fillText(m.text, w / 2, y);
      y += m.big ? 40 : 28;
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}

export function bearingTo(from, to) {
  const dx = to.x - from.pos.x;
  const dz = to.z - from.pos.z;
  return wrap360(Math.atan2(dx, dz) * (180 / Math.PI));
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}
