// The sky: a gradient dome keyed to the sun, a low band of haze that meets the
// terrain's fog colour exactly, drifting cirrus painted from noise, and the sun
// with its bloom. All of it is drawn behind the island each frame.
import { clamp, fbm, noise2, smoothstep, DEG } from './math.js';

export const SUN = {
  azimuth: 246, // degrees, the sun sits in the south-west
  elevation: 16, // degrees above the horizon: late afternoon, long shadows
  color: [255, 226, 176],
};

const PALETTE = {
  zenith: [28, 74, 128],
  upper: [86, 140, 186],
  mid: [168, 196, 214],
  horizon: [226, 214, 196],
  below: [122, 120, 112],
};

/**
 * Draws sky, sun and clouds. `pitch` is the camera's pitch in radians (positive
 * looks up) and `heading` its yaw in degrees, so the gradient and the clouds move
 * with the aircraft instead of sitting still on the glass.
 */
export function drawSky(ctx, w, h, cam, time) {
  const pitch = Math.asin(clamp(cam.forward.y, -1, 1));
  const horizonY = h / 2 + pitch * cam.focal;
  const g = ctx.createLinearGradient(0, Math.min(0, horizonY - h * 1.1), 0, horizonY + h * 0.1);
  const upness = clamp((horizonY) / h, -1, 2);
  g.addColorStop(0, rgb(PALETTE.zenith));
  g.addColorStop(clamp(0.45 - upness * 0.1, 0.05, 0.6), rgb(PALETTE.upper));
  g.addColorStop(clamp(0.78 - upness * 0.06, 0.2, 0.9), rgb(PALETTE.mid));
  g.addColorStop(1, rgb(PALETTE.horizon));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Sun: position on the dome from azimuth and elevation relative to the camera.
  const sunDir = {
    x: Math.sin(SUN.azimuth * DEG) * Math.cos(SUN.elevation * DEG),
    y: Math.sin(SUN.elevation * DEG),
    z: Math.cos(SUN.azimuth * DEG) * Math.cos(SUN.elevation * DEG),
  };
  const camSun = cam.toCamera({ x: cam.pos.x + sunDir.x * 8000, y: cam.pos.y + sunDir.y * 8000, z: cam.pos.z + sunDir.z * 8000 });
  if (camSun.z > 50) {
    const p = cam.project(camSun, { x: 0, y: 0, z: 0 });
    const r = Math.max(30, cam.focal * 0.09);
    const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 5);
    halo.addColorStop(0, 'rgba(255,248,226,0.95)');
    halo.addColorStop(0.12, 'rgba(255,236,196,0.55)');
    halo.addColorStop(0.4, 'rgba(255,206,150,0.18)');
    halo.addColorStop(1, 'rgba(255,190,140,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,252,240,0.98)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cirrus: a few long streaks whose horizontal offset follows the heading, so
  // turning the aircraft slides the sky past the canopy.
  ctx.save();
  ctx.globalAlpha = 0.45;
  const headingShift = (cam.forward.x * 900 + cam.forward.z * 900);
  for (let i = 0; i < 7; i += 1) {
    const seedX = i * 137.7 + headingShift * 0.9;
    const baseY = horizonY - h * (0.16 + 0.085 * i) - 20;
    const drift = Math.sin(time * 0.02 + i) * 12;
    const alpha = 0.16 + 0.12 * fbm(i * 3.1, 4.4, 2);
    ctx.fillStyle = `rgba(255,250,240,${alpha})`;
    ctx.beginPath();
    const cy = baseY + drift;
    const len = w * (0.4 + 0.3 * noise2(i * 7.3, 2.2));
    const x0 = ((seedX % (w + 800)) + w + 800) % (w + 800) - 400;
    ctx.moveTo(x0, cy);
    ctx.bezierCurveTo(x0 + len * 0.3, cy - 14, x0 + len * 0.7, cy + 10, x0 + len, cy - 4);
    ctx.lineTo(x0 + len, cy + 6);
    ctx.bezierCurveTo(x0 + len * 0.7, cy + 20, x0 + len * 0.3, cy - 2, x0, cy + 10);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // A thin band of haze right at the horizon, matching the terrain's far fog.
  const band = ctx.createLinearGradient(0, horizonY - h * 0.06, 0, horizonY + h * 0.05);
  band.addColorStop(0, 'rgba(196,208,214,0)');
  band.addColorStop(0.55, 'rgba(196,208,214,0.55)');
  band.addColorStop(1, 'rgba(176,192,206,0.0)');
  ctx.fillStyle = band;
  ctx.fillRect(0, horizonY - h * 0.06, w, h * 0.11);
}

function rgb(c) {
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/**
 * The soft cloud deck the aircraft flies over: billboards with a shaded top and
 * a flat warm base, sorted far to near and clipped at the horizon.
 */
export function drawClouds(ctx, cam, clouds, time) {
  const list = [];
  for (const c of clouds) {
    const camC = cam.toCamera({ x: c.x, y: c.y, z: c.z });
    if (camC.z < 60) continue;
    const p = cam.project(camC, { x: 0, y: 0, z: 0 });
    const s = cam.scaleAt(camC.z) * c.radius;
    if (s < 2) continue;
    if (p.x + s < -100 || p.x - s > cam.width + 100) continue;
    list.push({ p, s, z: camC.z, alpha: clamp(1 - (camC.z - 4000) / 16000, 0.15, 0.95), seed: c.seed });
  }
  list.sort((a, b) => b.z - a.z);
  for (const c of list) {
    ctx.save();
    ctx.globalAlpha = c.alpha;
    // A stack of puffs: flat bottom, rounded crown.
    for (let i = 0; i < 5; i += 1) {
      const k = (i + 1) / 5;
      const ox = (noise2(c.seed + i * 3.7, 1.2) - 0.5) * c.s * 1.5;
      const oy = -c.s * 0.22 * k + c.s * 0.1;
      const rx = c.s * (0.55 + 0.4 * k);
      const ry = c.s * (0.22 + 0.2 * k);
      const g = ctx.createRadialGradient(c.p.x + ox, c.p.y + oy - ry * 0.4, 0, c.p.x + ox, c.p.y + oy, rx);
      g.addColorStop(0, 'rgba(255,253,248,0.95)');
      g.addColorStop(0.55, 'rgba(236,238,242,0.75)');
      g.addColorStop(1, 'rgba(196,206,216,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(c.p.x + ox, c.p.y + oy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/** Scatters a cloud deck around the island, seeded so shots repeat. */
export function makeClouds(rand, count = 46) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const a = rand() * Math.PI * 2;
    const r = 1500 + rand() * 9000;
    out.push({
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      y: 900 + rand() * 900,
      radius: 220 + rand() * 420,
      seed: i * 13.7,
    });
  }
  return out;
}
