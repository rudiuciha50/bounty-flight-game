// Ground detail that makes the island read as a place rather than a height field:
// conifer stands, a farm village, jetty huts on the bay, sailboats, and the lights
// that mark the runway's approach. Every prop is placed once from a seeded random
// and drawn far-to-near so it sorts with the terrain beneath it.
import { mulberry32, v3, clamp, fbm, noise2 } from './math.js';
import { heightAt, RUNWAY_Y } from './terrain.js';

const TREES = [];
const HOUSES = [];
const BOATS = [];
const LIGHTS = [];

/** One conifer: a trunk and two shaded cones. */
function drawTree(ctx, cam, t) {
  const c = cam.toCamera(t.pos);
  if (c.z < 6 || c.z > 4200) return null;
  const p = cam.project(c, { x: 0, y: 0, z: 0 });
  const s = cam.scaleAt(c.z) * t.height;
  if (s < 2.5) return null;
  const x = p.x;
  const y = p.y;
  const trunkW = Math.max(1, s * 0.035);
  ctx.fillStyle = 'rgba(48,38,28,0.9)';
  ctx.fillRect(x - trunkW / 2, y - s * 0.22, trunkW, s * 0.24);
  const dark = t.shade;
  for (let i = 0; i < 3; i += 1) {
    const k = i / 3;
    const w = s * (0.30 - k * 0.07);
    const top = y - s * (0.85 - k * 0.2);
    const bottom = y - s * (0.2 - k * 0.05);
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + w, bottom);
    ctx.quadraticCurveTo(x, bottom + s * 0.03, x - w, bottom);
    ctx.closePath();
    ctx.fillStyle = i === 0 ? dark.lit : i === 1 ? dark.mid : dark.base;
    ctx.fill();
  }
  return { z: c.z, y };
}

function drawHouse(ctx, cam, h) {
  const c = cam.toCamera(h.pos);
  if (c.z < 8 || c.z > 6000) return null;
  const p = cam.project(c, { x: 0, y: 0, z: 0 });
  const s = cam.scaleAt(c.z) * h.size;
  if (s < 2) return null;
  const x = p.x;
  const y = p.y;
  // Walls.
  ctx.fillStyle = '#d8cdb6';
  ctx.fillRect(x - s * 0.5, y - s * 0.45, s, s * 0.45);
  ctx.fillStyle = '#b3a68f';
  ctx.fillRect(x + s * 0.15, y - s * 0.45, s * 0.35, s * 0.45);
  // Gable roof, red tiles.
  ctx.beginPath();
  ctx.moveTo(x - s * 0.62, y - s * 0.44);
  ctx.lineTo(x, y - s * 0.85);
  ctx.lineTo(x + s * 0.62, y - s * 0.44);
  ctx.closePath();
  ctx.fillStyle = h.roof;
  ctx.fill();
  // A window, lit.
  if (s > 8) {
    ctx.fillStyle = 'rgba(255,214,140,0.9)';
    ctx.fillRect(x - s * 0.28, y - s * 0.34, s * 0.16, s * 0.14);
    ctx.fillRect(x + s * 0.02, y - s * 0.34, s * 0.16, s * 0.14);
  }
  return { z: c.z, y };
}

function drawBoat(ctx, cam, b) {
  const c = cam.toCamera(b.pos);
  if (c.z < 10 || c.z > 5000) return null;
  const p = cam.project(c, { x: 0, y: 0, z: 0 });
  const s = cam.scaleAt(c.z) * 9;
  if (s < 1.6) return null;
  ctx.fillStyle = '#f1efe6';
  ctx.beginPath();
  ctx.moveTo(p.x - s, p.y);
  ctx.lineTo(p.x + s, p.y);
  ctx.lineTo(p.x + s * 0.5, p.y + s * 0.22);
  ctx.lineTo(p.x - s * 0.6, p.y + s * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,70,80,0.8)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x, p.y - s * 1.1);
  ctx.stroke();
  ctx.fillStyle = 'rgba(250,250,245,0.9)';
  ctx.beginPath();
  ctx.moveTo(p.x + s * 0.05, p.y - s * 1.05);
  ctx.lineTo(p.x + s * 0.75, p.y - s * 0.16);
  ctx.lineTo(p.x + s * 0.05, p.y - s * 0.2);
  ctx.closePath();
  ctx.fill();
  return { z: c.z, y: p.y };
}

/** Builds the island's props once. */
export function buildLandscape() {
  const rand = mulberry32(90210);
  const CLUSTERS = [
    { x: 900, z: 250, r: 1500, n: 900 },
    { x: -300, z: 2400, r: 1300, n: 700 },
    { x: 2600, z: -1800, r: 1500, n: 900 },
    { x: -900, z: -2400, r: 1200, n: 600 },
    { x: 2400, z: 1400, r: 1000, n: 450 },
  ];
  for (const cl of CLUSTERS) {
    for (let i = 0; i < cl.n; i += 1) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * cl.r;
      const x = cl.x + Math.cos(a) * r;
      const z = cl.z + Math.sin(a) * r;
      const gy = heightAt(x, z);
      if (gy < 6 || gy > 640) continue;
      if (Math.abs(x) < 120 && Math.abs(z) < 1500) continue;
      const density = fbm(x * 0.0009 + 21, z * 0.0009 - 13, 3);
      if (density < 0.46) continue;
      const height = 13 + rand() * 15;
      const tint = rand();
      TREES.push({
        pos: v3(x, gy, z),
        height,
        shade: {
          lit: tint > 0.5 ? '#2f4a33' : '#33503a',
          mid: '#233a2a',
          base: '#1a2d21',
        },
      });
    }
  }
  // The farm village on the plain east of the field.
  const VILLAGE = { x: 1450, z: 780, r: 420 };
  for (let i = 0; i < 18; i += 1) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * VILLAGE.r;
    const x = VILLAGE.x + Math.cos(a) * r;
    const z = VILLAGE.z + Math.sin(a) * r;
    HOUSES.push({
      pos: v3(x, heightAt(x, z), z),
      size: 16 + rand() * 10,
      roof: rand() > 0.35 ? '#9c4a35' : '#6d5a4e',
    });
  }
  // Church tower to give the village a landmark.
  HOUSES.push({ pos: v3(VILLAGE.x - 60, heightAt(VILLAGE.x - 60, VILLAGE.z - 40), VILLAGE.z - 40), size: 30, roof: '#7d5a3c' });
  // Jetty huts on the bay shore.
  for (let i = 0; i < 6; i += 1) {
    const z = -600 + i * 260;
    const x = -2450 + i * 40;
    HOUSES.push({ pos: v3(x, Math.max(2, heightAt(x, z)), z), size: 12 + rand() * 5, roof: '#4f5f6b' });
  }
  BOATS.push({ pos: v3(-3400, 1.5, 300) }, { pos: v3(-3750, 1.5, -900) }, { pos: v3(-2900, 1.5, 1500) });
  // Runway approach lights, a line leading in from the north.
  for (let i = 0; i < 12; i += 1) {
    LIGHTS.push({ pos: v3(0, 0.4, 1500 + i * 130) });
  }
}

/** Draws every prop behind the aircraft, far first. */
export function drawLandscape(ctx, cam, plane, time) {
  const items = [];
  for (let i = 0; i < TREES.length; i += 1) {
    const t = TREES[i];
    const d2 = (t.pos.x - cam.pos.x) ** 2 + (t.pos.z - cam.pos.z) ** 2;
    if (d2 > 1600 * 1600) continue;
    const c = { pos: t.pos, height: t.height, shade: t.shade };
    const r = drawTree(ctx, cam, c);
    if (r) items.push({ z: r.z, kind: 'tree' });
  }
  for (let i = 0; i < HOUSES.length; i += 1) {
    const h = HOUSES[i];
    const d2 = (h.pos.x - cam.pos.x) ** 2 + (h.pos.z - cam.pos.z) ** 2;
    if (d2 > 5000 * 5000) continue;
    const r = drawHouse(ctx, cam, h);
    if (r) items.push({ z: r.z, kind: 'house' });
  }
  for (let i = 0; i < BOATS.length; i += 1) {
    const r = drawBoat(ctx, cam, BOATS[i]);
    if (r) items.push({ z: r.z, kind: 'boat' });
  }
  // Approach lights: they read at any distance as a chain of warm dots.
  for (let i = 0; i < LIGHTS.length; i += 1) {
    const l = LIGHTS[i];
    const c = cam.toCamera(l.pos);
    if (c.z < 5) continue;
    const p = cam.project(c, { x: 0, y: 0, z: 0 });
    if (p.x < -50 || p.x > cam.width + 50 || p.y < -50 || p.y > cam.height + 50) continue;
    const r = clamp(cam.scaleAt(p.z) * 2.2, 1, 5);
    ctx.fillStyle = 'rgba(255,228,160,0.85)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return items;
}
